/** Error for a failed tmux invocation. */
export class TmuxError extends Error {
    exitCode;
    signal;
    stderr;
    constructor(command, result) {
        const stderr = result.stderr.text.trim();
        super(`tmux failed (exit ${result.exitCode ?? `signal ${result.signal ?? '?'}`}): ${command}${stderr === '' ? '' : `\n${stderr}`}`);
        this.name = 'TmuxError';
        this.exitCode = result.exitCode;
        this.signal = result.signal;
        this.stderr = stderr;
    }
    /** True when the failure means the `tmux` binary itself is missing. */
    get binaryMissing() {
        return this.exitCode === 127 || /command not found/i.test(this.stderr) || /ENOENT/i.test(this.stderr);
    }
}
/** True when a tmux failure means "no server is running". */
export function isNoServerError(error) {
    return error instanceof TmuxError && /no server running/i.test(error.stderr);
}
/** Abortable sleep used by the run/watch loops. */
export function abortableSleep(ms, signal) {
    return new Promise((resolve) => {
        if (signal.aborted)
            return resolve();
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            resolve();
        };
        signal.addEventListener('abort', onAbort, { once: true });
    });
}
/** POSIX single-quote escaping — the only shell-safe way to carry arbitrary text. */
export function shq(arg) {
    return `'${arg.replace(/'/g, `'\\''`)}'`;
}
const SESSION_FORMAT = '#{session_name}\t#{session_windows}\t#{session_attached}';
const WINDOW_FORMAT = '#{session_name}\t#{window_index}\t#{window_name}\t#{window_active}\t#{window_panes}\t#{window_layout}';
const PANE_FORMAT = '#{session_name}\t#{window_index}\t#{pane_index}\t#{pane_id}\t#{pane_width}x#{pane_height}\t#{pane_current_command}\t#{pane_active}';
const SPLIT_FORMAT = '#{pane_id}\t#{session_name}:#{window_index}.#{pane_index}';
/** Split a `-F` output line into raw tab-separated fields. */
function fields(line) {
    return line.split('\t');
}
/** Parse `-F` output lines through a row mapper, skipping blank lines. */
function parseRows(out, map) {
    return out
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map(map);
}
/**
 * Thin client over the tmux CLI. Methods build argv, serialize it into a
 * shell-safe command string, run it through the injected executor, and parse
 * the `-F` output into typed rows.
 */
export class TmuxClient {
    execute;
    socket;
    /**
     * @param execute - runs one shell command (production: `ctx.shell.run`).
     * @param socket - `-L` socket name, or `"default"` for the default server.
     */
    constructor(execute, socket) {
        this.execute = execute;
        this.socket = socket.trim() === '' ? 'default' : socket.trim();
    }
    /** Build the shell command for one tmux invocation. */
    command(...args) {
        const head = this.socket === 'default' ? ['tmux'] : ['tmux', '-L', this.socket];
        return [...head, ...args].map(shq).join(' ');
    }
    /** Run one tmux invocation and return stdout; throws {@link TmuxError} on failure. */
    async run(args, signal) {
        const command = this.command(...args);
        const result = await this.execute(command, signal === undefined ? undefined : { signal });
        if (result.exitCode !== 0) {
            throw new TmuxError(command, result);
        }
        return result.stdout.text;
    }
    /**
     * Run one tmux invocation; returns `undefined` only for a missing server
     * (the empty-tmux-world case lists render as empty). A missing `tmux`
     * binary or any other failure throws.
     */
    async tryRun(args, signal) {
        try {
            return await this.run(args, signal);
        }
        catch (error) {
            if (isNoServerError(error))
                return undefined;
            throw error;
        }
    }
    /** Whether a tmux server is reachable. */
    async serverRunning(signal) {
        return (await this.tryRun(['list-sessions'], signal)) !== undefined;
    }
    /** `tmux list-sessions -F …` → typed rows. */
    async listSessions(signal) {
        const out = await this.tryRun(['list-sessions', '-F', SESSION_FORMAT], signal);
        if (out === undefined)
            return [];
        return parseRows(out, (line) => {
            const [name, windows, attached] = fields(line);
            return {
                name: name ?? '',
                windows: Number(windows ?? 0),
                attached: (attached ?? '0') === '1',
            };
        });
    }
    /** `tmux list-windows -a -F …` → typed rows, layout included. */
    async listWindows(signal) {
        const out = await this.tryRun(['list-windows', '-a', '-F', WINDOW_FORMAT], signal);
        if (out === undefined)
            return [];
        return parseRows(out, (line) => {
            const [session, index, name, active, panes, layout] = fields(line);
            return {
                target: `${session}:${index}`,
                name: name ?? '',
                active: (active ?? '0') === '1',
                panes: Number(panes ?? 0),
                layout: layout ?? '',
            };
        });
    }
    /** `tmux list-panes -a -F …` → typed rows. */
    async listPanes(signal) {
        const out = await this.tryRun(['list-panes', '-a', '-F', PANE_FORMAT], signal);
        if (out === undefined)
            return [];
        return parseRows(out, (line) => {
            const [session, windowIndex, paneIndex, paneId, size, command, active] = fields(line);
            return {
                target: `${session}:${windowIndex}.${paneIndex}`,
                paneId: paneId ?? '',
                size: size ?? '',
                command: command ?? '',
                active: (active ?? '0') === '1',
                createdByUs: false,
            };
        });
    }
    /** The full list: sessions + windows (with layout) + panes. */
    async listAll(signal) {
        const [sessions, windows, panes] = await Promise.all([
            this.listSessions(signal),
            this.listWindows(signal),
            this.listPanes(signal),
        ]);
        return { sessions, windows, panes };
    }
    /** `tmux capture-pane -p -t <target> [-S -<lines>]` → raw text. */
    async capturePane(target, lines, signal) {
        const args = ['capture-pane', '-p', '-t', target];
        if (typeof lines === 'number' && lines > 0)
            args.push('-S', `-${lines}`);
        return this.run(args, signal);
    }
    /**
     * `tmux send-keys -t <target> -l -- <text>` then optionally
     * `tmux send-keys -t <target> Enter`. Text is ALWAYS passed with `-l --`
     * so no argument is ever interpreted as a tmux key-name or command.
     */
    async sendKeys(target, text, enter, signal) {
        await this.run(['send-keys', '-t', target, '-l', '--', text], signal);
        if (enter) {
            await this.run(['send-keys', '-t', target, 'Enter'], signal);
        }
    }
    /**
     * `tmux split-window -t <target> -[hv] [-p <percent>] -P -F …` → the new
     * pane's id and address.
     */
    async splitWindow(target, direction, percent, signal) {
        const args = ['split-window', '-t', target, direction === 'h' ? '-h' : '-v'];
        if (typeof percent === 'number' && percent > 0 && percent < 100) {
            args.push('-p', String(Math.round(percent)));
        }
        args.push('-P', '-F', SPLIT_FORMAT);
        const out = await this.run(args, signal);
        const [paneId, newTarget] = fields(out.trim().split('\n')[0] ?? '');
        if (paneId === undefined || paneId === '') {
            throw new TmuxError(this.command(...args), { exitCode: 0, signal: null, stderr: { text: 'split-window returned no pane id', truncated: false } });
        }
        return { paneId, target: newTarget ?? paneId };
    }
    /** `tmux swap-pane -s <src> -t <dst>` — structural only, no keystrokes. */
    async swapPane(src, dst, signal) {
        await this.run(['swap-pane', '-s', src, '-t', dst], signal);
    }
    /** Kill a server, session, window, or pane. */
    async kill(scope, target, signal) {
        switch (scope) {
            case 'server':
                await this.run(['kill-server'], signal);
                break;
            case 'session':
                await this.run(['kill-session', '-t', target ?? ''], signal);
                break;
            case 'window':
                await this.run(['kill-window', '-t', target ?? ''], signal);
                break;
            case 'pane':
                await this.run(['kill-pane', '-t', target ?? ''], signal);
                break;
        }
    }
    /** Whether a pane (by `%paneId`) still exists. */
    async paneExists(paneId, signal) {
        return (await this.tryRun(['display-message', '-p', '-t', paneId, '#{pane_id}'], signal)) !== undefined;
    }
    /**
     * Resolve a pane's `%paneId` from any target form (`session`, `session:0`,
     * `session:0.1`, or a `%paneId` itself). `undefined` when the pane is gone.
     */
    async resolvePaneId(target, signal) {
        const out = await this.tryRun(['display-message', '-p', '-t', target, '#{pane_id}'], signal);
        return out?.trim() || undefined;
    }
    /** `#{pane_current_command}` for one pane, or `undefined` when it is gone. */
    async currentCommand(paneId, signal) {
        const out = await this.tryRun(['display-message', '-p', '-t', paneId, '#{pane_current_command}'], signal);
        return out?.trim();
    }
    /** `#{pane_dead}` for one pane: `'1'` when the pane's process exited. */
    async paneDead(paneId, signal) {
        const out = await this.tryRun(['display-message', '-p', '-t', paneId, '#{pane_dead}'], signal);
        if (out === undefined)
            return undefined;
        return out.trim() === '1';
    }
    /**
     * Create the pane a run/watch command will live in:
     * - with a target → `split-window` beside it (the pane is marked created-by-us);
     * - without a target → `new-window` in the default session, or a brand-new
     *   session when no server exists yet. Never touches an existing pane's
     *   content without a named target.
     */
    async createPane(target, signal) {
        if (target !== undefined) {
            const created = await this.splitWindow(target, 'v', undefined, signal);
            return { ...created, mode: 'split' };
        }
        const serverRunning = await this.serverRunning(signal);
        if (serverRunning) {
            const out = await this.run(['new-window', '-P', '-F', SPLIT_FORMAT], signal);
            const [paneId, newTarget] = fields(out.trim().split('\n')[0] ?? '');
            if (paneId === undefined || paneId === '') {
                throw new TmuxError(this.command('new-window', '-P', '-F', SPLIT_FORMAT), {
                    exitCode: 0,
                    signal: null,
                    stderr: { text: 'new-window returned no pane id', truncated: false },
                });
            }
            return { paneId, target: newTarget ?? paneId, mode: 'window' };
        }
        const name = `dsh-tmuxctl-${Date.now().toString(36)}`;
        const out = await this.run(['new-session', '-d', '-s', name, '-P', '-F', SPLIT_FORMAT], signal);
        const [paneId, newTarget] = fields(out.trim().split('\n')[0] ?? '');
        if (paneId === undefined || paneId === '') {
            throw new TmuxError(this.command('new-session', '-d', '-s', name, '-P', '-F', SPLIT_FORMAT), {
                exitCode: 0,
                signal: null,
                stderr: { text: 'new-session returned no pane id', truncated: false },
            });
        }
        return { paneId, target: newTarget ?? paneId, mode: 'session' };
    }
}
//# sourceMappingURL=tmux.js.map
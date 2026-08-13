/**
 * The eight model-facing tools. Args are validated against the schema before
 * `execute`; hand-checks cover what the schema DSL cannot express (non-blank
 * strings, positive numbers, cross-field rules). Canonical outputs are
 * structured JSON; human prose lives in `output.render`.
 *
 * @module dsh-tmuxctl/tools
 */
import { HarnessError } from '@deepseek-ai/dsh-llm';
import { defineTool, TOOL_ABORTED } from '@deepseek-ai/dsh-tools';
import { abortableSleep, TmuxError } from "./tmux.js";
import { buildPreview, lineCount, truncateText } from "./preview.js";
import { CreatedByUs, qualifierOf, resolveTarget, validateTarget } from "./safety.js";
import { startWatchJob } from "./watch.js";
/** The abort error foreground tools throw when `exec.signal` fires. */
export function abortError() {
    const error = new HarnessError('tool call aborted', TOOL_ABORTED);
    error.name = 'AbortError';
    return error;
}
function nonBlank(value, label) {
    if (typeof value !== 'string' || value.trim() === '') {
        throw new Error(`${label} must be a non-blank string`);
    }
    return value.trim();
}
function boundedCapture(client, paneId, maxBytes, signal) {
    return client.capturePane(paneId, undefined, signal).then((text) => truncateText(text, maxBytes));
}
/** Build the eight tool definitions against injected dependencies. */
export function buildToolDefinitions(deps) {
    const { client, created, config } = deps;
    function emit(agent, data) {
        deps.emitCapture?.(agent, data);
    }
    const tools = [
        // ── tmux_list ──────────────────────────────────────────────────────────
        defineTool({
            name: 'tmux_list',
            description: 'List tmux sessions, windows (with layout), and panes (target address, %paneId, size, current command, active flag, created-by-us flag). Use it to discover what panes exist before acting on them.',
            parameters: {
                scope: { type: 'string', enum: ['sessions', 'windows', 'panes'], description: 'What to list; defaults to panes (the full picture).' },
            },
            output: {
                schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        sessions: {
                            type: 'array',
                            required: true,
                            items: {
                                type: 'object',
                                additionalProperties: false,
                                properties: {
                                    name: { type: 'string', required: true },
                                    windows: { type: 'integer', required: true },
                                    attached: { type: 'boolean', required: true },
                                },
                            },
                        },
                        windows: {
                            type: 'array',
                            required: true,
                            items: {
                                type: 'object',
                                additionalProperties: false,
                                properties: {
                                    target: { type: 'string', required: true },
                                    name: { type: 'string', required: true },
                                    active: { type: 'boolean', required: true },
                                    panes: { type: 'integer', required: true },
                                    layout: { type: 'string', required: true },
                                },
                            },
                        },
                        panes: {
                            type: 'array',
                            required: true,
                            items: {
                                type: 'object',
                                additionalProperties: false,
                                properties: {
                                    target: { type: 'string', required: true },
                                    paneId: { type: 'string', required: true },
                                    size: { type: 'string', required: true },
                                    command: { type: 'string', required: true },
                                    active: { type: 'boolean', required: true },
                                    createdByUs: { type: 'boolean', required: true },
                                },
                            },
                        },
                    },
                },
                render: (_args, value) => [{ type: 'text', text: renderList(value) }],
            },
            isConcurrencySafe: () => true,
            async execute(args, exec) {
                const scope = (args.scope ?? 'panes');
                if (scope === 'sessions') {
                    const sessions = await client.listSessions(exec.signal);
                    return { sessions, windows: [], panes: [] };
                }
                if (scope === 'windows') {
                    const [sessions, windows] = await Promise.all([client.listSessions(exec.signal), client.listWindows(exec.signal)]);
                    return { sessions, windows, panes: [] };
                }
                const listed = await client.listAll(exec.signal);
                return {
                    ...listed,
                    panes: listed.panes.map((pane) => ({ ...pane, createdByUs: created.has(pane.paneId) })),
                };
            },
            presentCall(args) {
                return { card: 'generic', title: `List tmux ${args.scope ?? 'panes'}`, kind: 'search' };
            },
        }),
        // ── tmux_send_keys ─────────────────────────────────────────────────────
        defineTool({
            name: 'tmux_send_keys',
            description: 'Send literal text to a pane via `tmux send-keys -l` — the text is never interpreted as tmux key-names or commands. Set enter: true to press Enter afterwards. Requires an explicit target: never a default.',
            parameters: {
                target: { type: 'string', required: true, description: 'Pane address: session, session:window, session:window.pane, or %paneId.' },
                keys: { type: 'string', required: true, description: 'Literal text to type into the pane.' },
                enter: { type: 'boolean', description: 'Press Enter after the text (default false).' },
            },
            output: {
                schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        target: { type: 'string', required: true },
                        sent: { type: 'string', required: true },
                        enter: { type: 'boolean', required: true },
                    },
                },
                render: (_args, value) => {
                    const v = value;
                    return [{ type: 'text', text: `sent ${JSON.stringify(v.sent)} to ${v.target}${v.enter ? ' + Enter' : ''}` }];
                },
            },
            async execute(args, exec) {
                const target = validateTarget(args.target);
                const keys = typeof args.keys === 'string' ? args.keys : '';
                if (keys.trim() === '' && args.enter !== true) {
                    throw new Error('keys must not be blank (or set enter: true to just press Enter)');
                }
                await client.sendKeys(target, keys, args.enter === true, exec.signal);
                return { target, sent: keys, enter: args.enter === true };
            },
            presentCall(args) {
                return { card: 'generic', title: `Send keys to ${String(args.target)}`, kind: 'execute' };
            },
        }),
        // ── tmux_capture ───────────────────────────────────────────────────────
        defineTool({
            name: 'tmux_capture',
            description: 'Capture a pane\'s visible text (`tmux capture-pane -p`). Pass lines to also include that many scrollback lines above the visible screen (-S). Emits a durable snapshot card.',
            parameters: {
                target: { type: 'string', required: true, description: 'Pane address: session, session:window, session:window.pane, or %paneId.' },
                lines: { type: 'integer', description: 'Include this many scrollback lines above the visible screen (-S -N).' },
            },
            output: {
                schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        target: { type: 'string', required: true },
                        text: { type: 'string', required: true },
                        lineCount: { type: 'integer', required: true },
                        truncated: { type: 'boolean', required: true },
                    },
                },
                render: (_args, value) => {
                    const v = value;
                    const note = v.truncated ? '\n> (truncated to the capture byte budget)' : '';
                    return [{ type: 'text', text: `--- tmux_capture: ${v.target} (${v.lineCount} lines) ---\n${v.text}${note}` }];
                },
                presentationMeta: (_args, value) => {
                    const v = value;
                    return { target: v.target, lineCount: v.lineCount, truncated: v.truncated };
                },
            },
            isConcurrencySafe: () => true,
            async execute(args, exec) {
                const target = validateTarget(args.target);
                const lines = typeof args.lines === 'number' ? Math.max(0, Math.round(args.lines)) : undefined;
                const raw = await client.capturePane(target, lines, exec.signal);
                const bounded = truncateText(raw, config.captureMaxBytes);
                const output = {
                    target,
                    text: bounded.text,
                    lineCount: lineCount(bounded.text),
                    truncated: bounded.truncated,
                };
                const paneId = (await client.resolvePaneId(target, exec.signal)) ?? target;
                emit(exec.agent, {
                    paneId,
                    target,
                    lineCount: output.lineCount,
                    truncated: output.truncated,
                    preview: buildPreview(bounded.text),
                    fullText: bounded.text,
                });
                return output;
            },
            presentCall(args) {
                return { card: 'generic', title: `Capture pane ${String(args.target)}`, kind: 'read' };
            },
        }),
        // ── tmux_split ─────────────────────────────────────────────────────────
        defineTool({
            name: 'tmux_split',
            description: 'Split a window beside the given target pane and return the new pane\'s %paneId and address. The new pane is marked created-by-us.',
            parameters: {
                target: { type: 'string', required: true, description: 'Pane/window to split beside: session:window.pane, session:window, or %paneId.' },
                direction: { type: 'string', enum: ['h', 'v'], required: true, description: '"h" splits horizontally (left/right), "v" splits vertically (top/bottom).' },
                percent: { type: 'integer', description: 'Size of the new pane as a percentage of the original (1-99).' },
            },
            output: {
                schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        paneId: { type: 'string', required: true },
                        target: { type: 'string', required: true },
                    },
                },
                render: (_args, value) => {
                    const v = value;
                    return [{ type: 'text', text: `split → new pane ${v.paneId} at ${v.target}` }];
                },
            },
            async execute(args, exec) {
                const target = validateTarget(args.target);
                const direction = args.direction;
                let percent;
                if (typeof args.percent === 'number') {
                    if (args.percent < 1 || args.percent > 99) {
                        throw new Error('percent must be between 1 and 99');
                    }
                    percent = Math.round(args.percent);
                }
                const createdPane = await client.splitWindow(target, direction, percent, exec.signal);
                created.add(createdPane.paneId);
                return createdPane;
            },
            presentCall(args) {
                return { card: 'generic', title: `Split ${String(args.target)} ${String(args.direction)}`, kind: 'execute' };
            },
        }),
        // ── tmux_swap ──────────────────────────────────────────────────────────
        defineTool({
            name: 'tmux_swap',
            description: 'Swap two panes structurally (`tmux swap-pane -s <src> -t <dst>`). No keystrokes are sent.',
            parameters: {
                src: { type: 'string', required: true, description: 'Source pane address.' },
                dst: { type: 'string', required: true, description: 'Destination pane address.' },
            },
            output: {
                schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        src: { type: 'string', required: true },
                        dst: { type: 'string', required: true },
                    },
                },
                render: (_args, value) => {
                    const v = value;
                    return [{ type: 'text', text: `swapped ${v.src} ↔ ${v.dst}` }];
                },
            },
            async execute(args, exec) {
                const src = validateTarget(args.src, 'src');
                const dst = validateTarget(args.dst, 'dst');
                await client.swapPane(src, dst, exec.signal);
                return { src, dst };
            },
            presentCall(args) {
                return { card: 'generic', title: `Swap panes ${String(args.src)} ↔ ${String(args.dst)}`, kind: 'move' };
            },
        }),
        // ── tmux_run ───────────────────────────────────────────────────────────
        defineTool({
            name: 'tmux_run',
            description: 'Run a command in a fresh pane (split beside target, or a new window/session when no target is given) and wait until its output stops changing (two identical polls) or the timeout elapses. Cancelling the call kills the created pane. The pane survives afterwards for further capture.',
            parameters: {
                command: { type: 'string', required: true, description: 'The command to run in the new pane.' },
                target: { type: 'string', description: 'Optional pane/window to split beside; omit for a fresh window (new session when none exists).' },
                stabilizeMs: { type: 'integer', description: 'Minimum quiet period before output counts as stable (default from config).' },
                timeoutMs: { type: 'integer', description: 'Hard wait budget in ms (default from config).' },
            },
            output: {
                schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        paneId: { type: 'string', required: true },
                        text: { type: 'string', required: true },
                        stabilized: { type: 'boolean', required: true },
                        elapsedMs: { type: 'integer', required: true },
                    },
                },
                render: (_args, value) => {
                    const v = value;
                    const state = v.stabilized ? 'stabilized' : 'timed out';
                    return [
                        {
                            type: 'text',
                            text: `--- tmux_run: ${v.paneId} (${state}, ${v.elapsedMs}ms) ---\n${v.text}`,
                        },
                    ];
                },
                presentationMeta: (_args, value) => {
                    const v = value;
                    return { paneId: v.paneId, stabilized: v.stabilized, elapsedMs: v.elapsedMs };
                },
            },
            async execute(args, exec) {
                const command = nonBlank(args.command, 'command');
                let target;
                if (typeof args.target === 'string' && args.target.trim() !== '') {
                    target = validateTarget(args.target);
                }
                const stabilizeMs = typeof args.stabilizeMs === 'number' ? Math.max(0, args.stabilizeMs) : config.stabilizeMs;
                const timeoutMs = typeof args.timeoutMs === 'number' ? Math.max(50, args.timeoutMs) : config.runTimeoutMs;
                const createdPane = await client.createPane(target, exec.signal);
                const paneId = createdPane.paneId;
                created.add(paneId);
                let text = '';
                try {
                    await client.sendKeys(paneId, command, true, exec.signal);
                    const deadline = Date.now() + timeoutMs;
                    const pollMs = config.panePollMs;
                    let previous = '';
                    let stabilized = false;
                    while (!exec.signal.aborted) {
                        const captured = await boundedCapture(client, paneId, config.captureMaxBytes, exec.signal);
                        text = captured.text;
                        if (previous !== '' && text === previous) {
                            stabilized = true;
                            break;
                        }
                        previous = text;
                        if (Date.now() >= deadline)
                            break;
                        await abortableSleep(pollMs, exec.signal);
                    }
                    if (exec.signal.aborted)
                        throw abortError();
                    const output = {
                        paneId,
                        text,
                        stabilized,
                        elapsedMs: Date.now() - (deadline - timeoutMs),
                    };
                    emit(exec.agent, {
                        paneId,
                        target: createdPane.target,
                        lineCount: lineCount(text),
                        truncated: text.length > config.captureMaxBytes,
                        preview: buildPreview(text),
                        fullText: text,
                    });
                    return output;
                }
                catch (error) {
                    if (exec.signal.aborted) {
                        // We created the pane — dispose it on cancel.
                        try {
                            await client.kill('pane', paneId);
                        }
                        catch {
                            // Already gone or not killable; the pane is tmux-owned either way.
                        }
                        throw abortError();
                    }
                    throw error;
                }
            },
            presentCall(args) {
                return { card: 'generic', title: `Run in pane: ${String(args.command)}`, kind: 'execute' };
            },
        }),
        // ── tmux_watch ─────────────────────────────────────────────────────────
        defineTool({
            name: 'tmux_watch',
            description: 'Run a command in a fresh pane in the background and get a job id. The job finishes when the command returns to the shell, when doneRegex matches the captured output, or when the timeout elapses; the result is injected as durable context for your next turn and emitted as a snapshot card. tmux owns the pane, so it survives restarts. Cancel stops polling but never kills the pane.',
            parameters: {
                command: { type: 'string', required: true, description: 'The command to run in the new pane.' },
                target: { type: 'string', description: 'Optional pane/window to split beside; omit for a fresh window (new session when none exists).' },
                doneRegex: { type: 'string', description: 'Optional regex; the watch finishes as soon as it matches the captured output.' },
                timeoutMin: { type: 'integer', description: 'Watch timeout in minutes (default from config).' },
            },
            output: {
                schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        kind: { type: 'string', const: 'background', required: true },
                        jobId: { type: 'string', required: true },
                    },
                },
                render: (_args, value) => {
                    const v = value;
                    return [{ type: 'text', text: `started background job ${v.jobId} (tmux-watch)` }];
                },
                presentationMeta: (_args, value) => {
                    const v = value;
                    return { jobId: v.jobId };
                },
            },
            async execute(args, exec) {
                const jobs = deps.getJobs?.();
                if (jobs === undefined) {
                    throw new Error('tmux_watch: background jobs unavailable — load @deepseek-ai/dsh-jobs (and @deepseek-ai/dsh-tool-jobs) in this profile');
                }
                const command = nonBlank(args.command, 'command');
                let target;
                if (typeof args.target === 'string' && args.target.trim() !== '') {
                    target = validateTarget(args.target);
                }
                let doneRegex;
                if (typeof args.doneRegex === 'string' && args.doneRegex.trim() !== '') {
                    try {
                        doneRegex = new RegExp(args.doneRegex);
                    }
                    catch (error) {
                        throw new Error(`doneRegex is not a valid regular expression: ${error instanceof Error ? error.message : String(error)}`);
                    }
                }
                if (exec.signal.aborted)
                    throw abortError();
                const timeoutMin = typeof args.timeoutMin === 'number' ? Math.max(0.05, args.timeoutMin) : config.watchTimeoutMin;
                const createdPane = await client.createPane(target, exec.signal);
                const paneId = createdPane.paneId;
                created.add(paneId);
                await client.sendKeys(paneId, command, true, exec.signal);
                const jobId = startWatchJob(jobs, {
                    client,
                    paneId,
                    target: createdPane.target,
                    command,
                    doneRegex,
                    timeoutMs: Math.round(timeoutMin * 60_000),
                    pollMs: config.panePollMs,
                    shells: new Set(config.shells),
                    shellBasename: typeof process.env.SHELL === 'string' ? process.env.SHELL.split('/').filter(Boolean).at(-1) : undefined,
                    captureMaxBytes: config.captureMaxBytes,
                    captureText: (id) => boundedCapture(client, id, config.captureMaxBytes).then((b) => b.text),
                    emitCapture: (data) => emit(exec.agent, data),
                    injectNotice: (text, summary) => deps.injectNotice?.(exec.agent, text, summary),
                    crosstalkSend: deps.crosstalkSend,
                });
                return { kind: 'background', jobId };
            },
            presentCall(args) {
                return { card: 'generic', title: `Watch pane: ${String(args.command)}`, kind: 'execute' };
            },
        }),
        // ── tmux_kill ──────────────────────────────────────────────────────────
        defineTool({
            name: 'tmux_kill',
            description: 'Kill a tmux server, session, window, or pane. Requires confirm: true (enforced again by a monotonic guard) and, for ops listed in config.approval, routes through the approval seam — absence fails closed.',
            parameters: {
                scope: { type: 'string', enum: ['server', 'session', 'window', 'pane'], required: true, description: 'What to kill.' },
                target: { type: 'string', description: 'Target address for session/window/pane kills (required for those scopes).' },
                confirm: { type: 'boolean', const: true, required: true, description: 'Must be literally true.' },
            },
            output: {
                schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        scope: { type: 'string', required: true },
                        target: { type: 'string' },
                        killed: { type: 'boolean', const: true, required: true },
                    },
                },
                render: (_args, value) => {
                    const v = value;
                    return [{ type: 'text', text: `killed ${v.scope}${v.target === undefined ? '' : ` ${v.target}`}` }];
                },
            },
            async execute(args, exec) {
                if (args.confirm !== true) {
                    throw new Error('tmux_kill requires confirm: true — destructive tmux ops need an explicit confirm flag');
                }
                const scope = args.scope;
                let target;
                if (scope !== 'server') {
                    target = resolveTarget({
                        target: args.target,
                        requireExplicitTarget: config.requireExplicitTarget,
                        created,
                        label: 'target',
                    });
                }
                await client.kill(scope, target, exec.signal);
                return target === undefined ? { scope, killed: true } : { scope, killed: true, target };
            },
            presentCall(args) {
                return { card: 'generic', title: `Kill tmux ${String(args.scope)}${args.target === undefined ? '' : ` ${String(args.target)}`}`, kind: 'delete' };
            },
        }),
    ];
    return { tools };
}
/** Human rendering of a `tmux_list` canonical value. */
export function renderList(value) {
    const lines = [];
    if (value.sessions.length === 0 && value.windows.length === 0 && value.panes.length === 0) {
        return 'no tmux server running (start one with `tmux new -d -s <name>`)';
    }
    if (value.sessions.length > 0) {
        lines.push('sessions:');
        for (const s of value.sessions) {
            lines.push(`  ${s.name} (${s.windows} window${s.windows === 1 ? '' : 's'}${s.attached ? ', attached' : ''})`);
        }
    }
    if (value.windows.length > 0) {
        lines.push('windows:');
        for (const w of value.windows) {
            lines.push(`  ${w.target} ${w.name}${w.active ? '*' : ''} (${w.panes} pane${w.panes === 1 ? '' : 's'}, layout ${w.layout})`);
        }
    }
    if (value.panes.length > 0) {
        lines.push('panes:');
        for (const p of value.panes) {
            lines.push(`  ${p.target} ${p.paneId} ${p.size} ${p.command === '' ? '(idle)' : p.command}${p.active ? ' (active)' : ''}${p.createdByUs ? ' (created by us)' : ''}`);
        }
    }
    return lines.join('\n');
}
export { TmuxError };
//# sourceMappingURL=tools.js.map
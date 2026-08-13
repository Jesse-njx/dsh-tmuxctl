/**
 * The pure CLI wrapper over the `tmux` binary. Every operation shells out to
 * `tmux -L <socket>` (or the default server) through the harness shell seam,
 * using `-F` format strings for machine-readable output — never
 * human-formatted tables. No daemon, no long-lived process of our own: tmux
 * is the source of truth for panes.
 *
 * @module dsh-tmuxctl/tmux
 */
import type { ShellRunResult } from '@deepseek-ai/dsh-shell';
import type { TmuxKillScope, TmuxListOutput, TmuxPaneRow, TmuxSessionRow, TmuxSplitDirection, TmuxWindowRow } from './types.ts';
/** How one tmux command is executed (the harness shell seam in production). */
export type ShellExecutor = (command: string, options?: {
    signal?: AbortSignal;
}) => Promise<ShellRunResult>;
/** Error for a failed tmux invocation. */
export declare class TmuxError extends Error {
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stderr: string;
    constructor(command: string, result: Pick<ShellRunResult, 'exitCode' | 'signal' | 'stderr'>);
    /** True when the failure means the `tmux` binary itself is missing. */
    get binaryMissing(): boolean;
}
/** True when a tmux failure means "no server is running". */
export declare function isNoServerError(error: unknown): boolean;
/** Abortable sleep used by the run/watch loops. */
export declare function abortableSleep(ms: number, signal: AbortSignal): Promise<void>;
/** POSIX single-quote escaping — the only shell-safe way to carry arbitrary text. */
export declare function shq(arg: string): string;
/**
 * Thin client over the tmux CLI. Methods build argv, serialize it into a
 * shell-safe command string, run it through the injected executor, and parse
 * the `-F` output into typed rows.
 */
export declare class TmuxClient {
    private readonly execute;
    private readonly socket;
    /**
     * @param execute - runs one shell command (production: `ctx.shell.run`).
     * @param socket - `-L` socket name, or `"default"` for the default server.
     */
    constructor(execute: ShellExecutor, socket: string);
    /** Build the shell command for one tmux invocation. */
    command(...args: string[]): string;
    /** Run one tmux invocation and return stdout; throws {@link TmuxError} on failure. */
    run(args: string[], signal?: AbortSignal): Promise<string>;
    /**
     * Run one tmux invocation; returns `undefined` only for a missing server
     * (the empty-tmux-world case lists render as empty). A missing `tmux`
     * binary or any other failure throws.
     */
    tryRun(args: string[], signal?: AbortSignal): Promise<string | undefined>;
    /** Whether a tmux server is reachable. */
    serverRunning(signal?: AbortSignal): Promise<boolean>;
    /** `tmux list-sessions -F …` → typed rows. */
    listSessions(signal?: AbortSignal): Promise<TmuxSessionRow[]>;
    /** `tmux list-windows -a -F …` → typed rows, layout included. */
    listWindows(signal?: AbortSignal): Promise<TmuxWindowRow[]>;
    /** `tmux list-panes -a -F …` → typed rows. */
    listPanes(signal?: AbortSignal): Promise<TmuxPaneRow[]>;
    /** The full list: sessions + windows (with layout) + panes. */
    listAll(signal?: AbortSignal): Promise<TmuxListOutput>;
    /** `tmux capture-pane -p -t <target> [-S -<lines>]` → raw text. */
    capturePane(target: string, lines?: number, signal?: AbortSignal): Promise<string>;
    /**
     * `tmux send-keys -t <target> -l -- <text>` then optionally
     * `tmux send-keys -t <target> Enter`. Text is ALWAYS passed with `-l --`
     * so no argument is ever interpreted as a tmux key-name or command.
     */
    sendKeys(target: string, text: string, enter: boolean, signal?: AbortSignal): Promise<void>;
    /**
     * `tmux split-window -t <target> -[hv] [-p <percent>] -P -F …` → the new
     * pane's id and address.
     */
    splitWindow(target: string, direction: TmuxSplitDirection, percent: number | undefined, signal?: AbortSignal): Promise<{
        paneId: string;
        target: string;
    }>;
    /** `tmux swap-pane -s <src> -t <dst>` — structural only, no keystrokes. */
    swapPane(src: string, dst: string, signal?: AbortSignal): Promise<void>;
    /** Kill a server, session, window, or pane. */
    kill(scope: TmuxKillScope, target: string | undefined, signal?: AbortSignal): Promise<void>;
    /** Whether a pane (by `%paneId`) still exists. */
    paneExists(paneId: string, signal?: AbortSignal): Promise<boolean>;
    /**
     * Resolve a pane's `%paneId` from any target form (`session`, `session:0`,
     * `session:0.1`, or a `%paneId` itself). `undefined` when the pane is gone.
     */
    resolvePaneId(target: string, signal?: AbortSignal): Promise<string | undefined>;
    /** `#{pane_current_command}` for one pane, or `undefined` when it is gone. */
    currentCommand(paneId: string, signal?: AbortSignal): Promise<string | undefined>;
    /** `#{pane_dead}` for one pane: `'1'` when the pane's process exited. */
    paneDead(paneId: string, signal?: AbortSignal): Promise<boolean | undefined>;
    /**
     * Create the pane a run/watch command will live in:
     * - with a target → `split-window` beside it (the pane is marked created-by-us);
     * - without a target → `new-window` in the default session, or a brand-new
     *   session when no server exists yet. Never touches an existing pane's
     *   content without a named target.
     */
    createPane(target: string | undefined, signal?: AbortSignal): Promise<{
        paneId: string;
        target: string;
        mode: 'split' | 'window' | 'session';
    }>;
}
//# sourceMappingURL=tmux.d.ts.map
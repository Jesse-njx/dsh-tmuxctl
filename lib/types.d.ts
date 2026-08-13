/**
 * Shared domain types for dsh-tmuxctl.
 *
 * Canonical tool outputs are structured JSON (handles + fields) so Code Mode
 * gets a real API; human prose lives in each tool's `output.render`.
 *
 * @module dsh-tmuxctl/types
 */
/** What a `tmux_list` call lists. */
export type TmuxListScope = 'sessions' | 'windows' | 'panes';
/** What a `tmux_kill` call kills. */
export type TmuxKillScope = 'server' | 'session' | 'window' | 'pane';
/** Split direction for `tmux_split`. */
export type TmuxSplitDirection = 'h' | 'v';
/** One session row from `tmux list-sessions -F …`. */
export interface TmuxSessionRow {
    /** Session name — also its address (`s` in `s:0.1`). */
    name: string;
    /** Number of windows in the session. */
    windows: number;
    /** Whether any client is attached. */
    attached: boolean;
}
/** One window row from `tmux list-windows -F …` (layout included). */
export interface TmuxWindowRow {
    /** `session:index` address. */
    target: string;
    /** Window name. */
    name: string;
    /** Whether this is the session's active window. */
    active: boolean;
    /** Number of panes in the window. */
    panes: number;
    /** The window layout string (e.g. `tiled`). */
    layout: string;
}
/** One pane row from `tmux list-panes -a -F …`. */
export interface TmuxPaneRow {
    /** `session:window.pane` address — the target form every tool accepts. */
    target: string;
    /** `%<number>` pane id — the address that survives harness restarts. */
    paneId: string;
    /** `WxH` size string. */
    size: string;
    /** `#{pane_current_command}` — the foreground command, if any. */
    command: string;
    /** Whether this pane is the active pane of its window. */
    active: boolean;
    /** Whether this plugin created the pane in this process. */
    createdByUs: boolean;
}
/** Canonical `tmux_list` output. */
export interface TmuxListOutput {
    sessions: TmuxSessionRow[];
    windows: TmuxWindowRow[];
    panes: TmuxPaneRow[];
}
/** Canonical `tmux_capture` output. */
export interface TmuxCaptureOutput {
    /** The pane that was captured. */
    target: string;
    /** The captured text (bounded by `captureMaxBytes`). */
    text: string;
    /** Number of lines in `text`. */
    lineCount: number;
    /** True when `text` was truncated to the byte budget. */
    truncated: boolean;
}
/** Canonical `tmux_send_keys` output. */
export interface TmuxSendKeysOutput {
    /** The pane the keys were sent to. */
    target: string;
    /** The literal text that was sent. */
    sent: string;
    /** Whether an `Enter` key was sent after the text. */
    enter: boolean;
}
/** Canonical `tmux_split` output. */
export interface TmuxSplitOutput {
    /** `%<number>` id of the freshly created pane. */
    paneId: string;
    /** `session:window.pane` address of the freshly created pane. */
    target: string;
}
/** Canonical `tmux_swap` output. */
export interface TmuxSwapOutput {
    /** The source pane moved. */
    src: string;
    /** The destination pane swapped. */
    dst: string;
}
/** Canonical `tmux_run` output. */
export interface TmuxRunOutput {
    /** `%<number>` id of the pane the command ran in. */
    paneId: string;
    /** The captured pane text when the run settled (stabilized or timed out). */
    text: string;
    /** Whether output was unchanged across two consecutive polls. */
    stabilized: boolean;
    /** Wall-clock time the wait took, in milliseconds. */
    elapsedMs: number;
}
/** Canonical `tmux_kill` output. */
export interface TmuxKillOutput {
    /** The scope that was killed. */
    scope: TmuxKillScope;
    /** The named target killed, when one applied. */
    target?: string;
    /** Always true on success. */
    killed: true;
}
/** Canonical `tmux_watch` background handle. */
export interface TmuxWatchOutput {
    kind: 'background';
    /** The registry-issued job id (Code Mode reads this, never prose). */
    jobId: string;
}
//# sourceMappingURL=types.d.ts.map
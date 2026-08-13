/**
 * Plugin configuration for dsh-tmuxctl. Every field has a documented default;
 * the schema applies defaults before `apply` runs, and {@link resolveConfig}
 * normalizes the few values the schema cannot express (blank socket, empty
 * approval list).
 *
 * @module dsh-tmuxctl/config
 */
import z from '@deepseek-ai/schemastery';
/**
 * Shell names treated as "the pane returned to its shell" by watch mode.
 * `#{pane_current_command}` shows the foreground command; when it is one of
 * these (or the basename of `$SHELL`), the pane is idle and the watched
 * command has finished.
 */
export declare const DEFAULT_SHELLS: readonly ["bash", "zsh", "fish", "sh", "dash", "ksh", "tcsh", "csh", "nu", "elvish", "xonsh", "pwsh", "powershell"];
/** The documented defaults, single source for schema and normalization. */
export declare const CONFIG_DEFAULTS: {
    readonly enabled: true;
    readonly socket: "default";
    readonly requireExplicitTarget: true;
    readonly approval: readonly ["kill-server", "kill-session", "kill-window"];
    readonly panePollMs: 2000;
    readonly watchTimeoutMin: 120;
    readonly runTimeoutMs: 120000;
    readonly stabilizeMs: 2000;
    readonly captureMaxBytes: 100000;
    readonly shells: readonly ["bash", "zsh", "fish", "sh", "dash", "ksh", "tcsh", "csh", "nu", "elvish", "xonsh", "pwsh", "powershell"];
    readonly crosstalkPeer: "";
};
/** Plugin config — all fields optional, defaults match the documented behavior. */
export interface Config {
    /** Master switch. */
    enabled: boolean;
    /**
     * tmux socket name passed as `tmux -L <socket>`, or `"default"` to use the
     * default server (`$TMUX`/`/tmp/tmux-<uid>/default`).
     */
    socket: string;
    /**
     * When true (default), every pane-acting tool needs an explicit, non-blank
     * target — the plugin never guesses a pane. When false, a pane-acting tool
     * with a missing target falls back to the most recent pane this plugin
     * created in this process (never a foreign pane).
     */
    requireExplicitTarget: boolean;
    /**
     * Op globs routed through the approval seam before dispatch. Default routes
     * the three kills; `"send-keys:*"` additionally routes every keystroke send.
     */
    approval: string[];
    /** Poll interval for `tmux_run` stabilization and `tmux_watch`, in ms. */
    panePollMs: number;
    /** Default `timeoutMin` for `tmux_watch`. */
    watchTimeoutMin: number;
    /** Default `timeoutMs` for `tmux_run`. */
    runTimeoutMs: number;
    /** Default `stabilizeMs` for `tmux_run`. */
    stabilizeMs: number;
    /** Byte budget for `tmux_capture` text; beyond it the text is truncated. */
    captureMaxBytes: number;
    /** Shell names that count as "returned to the shell" in watch mode. */
    shells: string[];
    /**
     * Optional crosstalk peer session name: on watch completion the captured
     * tail is also sent there (requires dsh-crosstalk; absent → local inject only).
     */
    crosstalkPeer: string;
}
export declare const Config: z<Config>;
/** Normalize a config object into the effective runtime config. */
export declare function resolveConfig(config: Config): Config;
//# sourceMappingURL=config.d.ts.map
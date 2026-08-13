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
export const DEFAULT_SHELLS = ['bash', 'zsh', 'fish', 'sh', 'dash', 'ksh', 'tcsh', 'csh', 'nu', 'elvish', 'xonsh', 'pwsh', 'powershell'] as const;

/** The documented defaults, single source for schema and normalization. */
export const CONFIG_DEFAULTS = {
  enabled: true,
  socket: 'default',
  requireExplicitTarget: true,
  approval: ['kill-server', 'kill-session', 'kill-window'],
  panePollMs: 2000,
  watchTimeoutMin: 120,
  runTimeoutMs: 120_000,
  stabilizeMs: 2000,
  captureMaxBytes: 100_000,
  shells: [...DEFAULT_SHELLS],
  crosstalkPeer: '',
} as const;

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

export const Config: z<Config> = z.object({
  enabled: z.boolean().default(CONFIG_DEFAULTS.enabled),
  socket: z.string().default(CONFIG_DEFAULTS.socket),
  requireExplicitTarget: z.boolean().default(CONFIG_DEFAULTS.requireExplicitTarget),
  approval: z.array(z.string()).default([...CONFIG_DEFAULTS.approval]),
  panePollMs: z.number().default(CONFIG_DEFAULTS.panePollMs),
  watchTimeoutMin: z.number().default(CONFIG_DEFAULTS.watchTimeoutMin),
  runTimeoutMs: z.number().default(CONFIG_DEFAULTS.runTimeoutMs),
  stabilizeMs: z.number().default(CONFIG_DEFAULTS.stabilizeMs),
  captureMaxBytes: z.number().default(CONFIG_DEFAULTS.captureMaxBytes),
  shells: z.array(z.string()).default([...CONFIG_DEFAULTS.shells]),
  crosstalkPeer: z.string().default(CONFIG_DEFAULTS.crosstalkPeer),
});

/** Normalize a config object into the effective runtime config. */
export function resolveConfig(config: Config): Config {
  return {
    ...config,
    socket: config.socket.trim() === '' ? 'default' : config.socket.trim(),
    approval: config.approval.length === 0 ? [...CONFIG_DEFAULTS.approval] : config.approval,
    panePollMs: Math.max(50, Math.round(config.panePollMs)),
    watchTimeoutMin: Math.max(0.05, config.watchTimeoutMin),
    runTimeoutMs: Math.max(50, Math.round(config.runTimeoutMs)),
    stabilizeMs: Math.max(0, Math.round(config.stabilizeMs)),
    captureMaxBytes: Math.max(1024, Math.round(config.captureMaxBytes)),
    shells: config.shells.length === 0 ? [...CONFIG_DEFAULTS.shells] : config.shells,
    crosstalkPeer: config.crosstalkPeer.trim(),
  };
}

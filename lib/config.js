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
export const DEFAULT_SHELLS = ['bash', 'zsh', 'fish', 'sh', 'dash', 'ksh', 'tcsh', 'csh', 'nu', 'elvish', 'xonsh', 'pwsh', 'powershell'];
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
};
export const Config = z.object({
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
export function resolveConfig(config) {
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
//# sourceMappingURL=config.js.map
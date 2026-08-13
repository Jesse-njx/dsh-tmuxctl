import z from '@deepseek-ai/schemastery';
import { Config as configSchema, resolveConfig } from "./config.js";
import { TmuxClient } from "./tmux.js";
import { CreatedByUs } from "./safety.js";
import { buildToolDefinitions } from "./tools.js";
import { applyKillGate } from "./gate.js";
import { makeNotifier } from "./notify.js";
export { TmuxClient, TmuxError, shq } from "./tmux.js";
export { CreatedByUs, TargetError, validateTarget, TARGET_PATTERN, opKey, qualifierOf, globMatches, requiresApproval } from "./safety.js";
export { buildPreview, lineCount, truncateText } from "./preview.js";
export { captureEventData } from "./events.js";
export { runWatchPoller, startWatchJob } from "./watch.js";
/** Cordis plugin name used by loader diagnostics. */
export const name = 'dsh-tmuxctl';
/** Services required to load: the tool registry and the shell seam. */
export const inject = ['tools', 'shell'];
/** Plugin config (schema applies defaults; `resolveConfig` normalizes). */
export const Config = configSchema;
/**
 * Register the plugin: tools, the kill gate, the notification plumbing, and a
 * short model-guidance section when the system-prompt registry is present.
 */
export function apply(ctx, rawConfig) {
    const config = resolveConfig(rawConfig);
    if (!config.enabled)
        return;
    const client = new TmuxClient((command, options) => ctx.shell.run(ctx.shell.resolve({
        command,
        signal: options?.signal,
        stdoutMaxBytes: 4_000_000,
    })), config.socket);
    const created = new CreatedByUs();
    const notifier = makeNotifier(ctx, config);
    const { tools } = buildToolDefinitions({
        client,
        created,
        config,
        getJobs: () => ctx.get('jobs'),
        emitCapture: notifier.emitCapture,
        injectNotice: notifier.injectNotice,
        crosstalkSend: notifier.crosstalkSend,
    });
    for (const tool of tools) {
        ctx.tools.register(tool);
    }
    const disposeGate = applyKillGate(ctx, config);
    ctx.effect(() => disposeGate);
    const systemPrompt = ctx.get('systemPrompt');
    systemPrompt?.section({
        name: 'tool:tmux',
        order: 110,
        text: 'tmux control (dsh-tmuxctl): tmux_list discovers the panes you already have open; tmux_capture reads one; tmux_send_keys types literal text into one (never key-names — use enter: true for Enter); tmux_run/tmux_watch run a command in a fresh pane, foreground or background; tmux_split/tmux_swap rearrange panes; tmux_kill destroys one (requires confirm: true and may route through approval). For long-running work prefer tmux_watch — it finishes when the command returns to the shell or matches doneRegex, and injects the result as context for your next turn.',
    });
}
//# sourceMappingURL=index.js.map
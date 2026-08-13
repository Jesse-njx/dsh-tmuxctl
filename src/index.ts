/**
 * dsh-tmuxctl — the control plane for tmux: list, drive, capture, split, swap,
 * run, and watch the panes you already have open, with safety by default.
 *
 * One plugin, two halves:
 * - the host half registers the eight tools, the destructive-op gate, and the
 *   `tmux/capture` snapshot events;
 * - the client half (`@dsh-tmuxctl/bundle/client`) renders those events as
 *   collapsed-by-default, expandable snapshot cards in the web chat.
 *
 * @module @dsh-tmuxctl/bundle
 */
import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type {} from '@deepseek-ai/dsh-shell';
import type {} from '@deepseek-ai/dsh-tools';
import type {} from '@deepseek-ai/dsh-agent';
import type {} from '@deepseek-ai/dsh-jobs';
import type {} from '@deepseek-ai/dsh-session';
import { Config as configSchema, resolveConfig } from './config.ts';
import type { Config as ConfigType } from './config.ts';
import { TmuxClient } from './tmux.ts';
import { CreatedByUs } from './safety.ts';
import { buildToolDefinitions } from './tools.ts';
import type { JobsLike } from './tools.ts';
import { applyKillGate } from './gate.ts';
import { makeNotifier } from './notify.ts';

export type { Config as TmuxctlConfig } from './config.ts';
export { TmuxClient, TmuxError, shq } from './tmux.ts';
export { CreatedByUs, TargetError, validateTarget, TARGET_PATTERN, opKey, qualifierOf, globMatches, requiresApproval } from './safety.ts';
export { buildPreview, lineCount, truncateText } from './preview.ts';
export { captureEventData } from './events.ts';
export type { TmuxCaptureEventData } from './events.ts';
export type {
  TmuxSessionRow,
  TmuxWindowRow,
  TmuxPaneRow,
  TmuxListOutput,
  TmuxCaptureOutput,
  TmuxSendKeysOutput,
  TmuxSplitOutput,
  TmuxSwapOutput,
  TmuxRunOutput,
  TmuxKillOutput,
  TmuxWatchOutput,
  TmuxListScope,
  TmuxKillScope,
  TmuxSplitDirection,
} from './types.ts';
export { runWatchPoller, startWatchJob } from './watch.ts';
export type { WatchSettle, WatchSettleReason, WatchReadouts, WatchPollerOptions, CrosstalkLike } from './watch.ts';

/** Cordis plugin name used by loader diagnostics. */
export const name = 'dsh-tmuxctl';

/** Services required to load: the tool registry and the shell seam. */
export const inject = ['tools', 'shell'];

/** Plugin config (schema applies defaults; `resolveConfig` normalizes). */
export const Config: z<ConfigType> = configSchema;

/**
 * Register the plugin: tools, the kill gate, the notification plumbing, and a
 * short model-guidance section when the system-prompt registry is present.
 */
export function apply(ctx: Context, rawConfig: ConfigType): void {
  const config = resolveConfig(rawConfig);
  if (!config.enabled) return;

  const client = new TmuxClient(
    (command, options) =>
      ctx.shell.run(
        ctx.shell.resolve({
          command,
          signal: options?.signal,
          stdoutMaxBytes: 4_000_000,
        }),
      ),
    config.socket,
  );

  const created = new CreatedByUs();
  const notifier = makeNotifier(ctx, config);

  const { tools } = buildToolDefinitions({
    client,
    created,
    config,
    getJobs: () => ctx.get('jobs') as JobsLike | undefined,
    emitCapture: notifier.emitCapture,
    injectNotice: notifier.injectNotice,
    crosstalkSend: notifier.crosstalkSend,
  });
  for (const tool of tools) {
    ctx.tools.register(tool);
  }

  const disposeGate = applyKillGate(ctx, config);
  ctx.effect(() => disposeGate);

  const systemPrompt = ctx.get('systemPrompt') as { section(options: { name: string; order: number; text: string }): unknown } | undefined;
  systemPrompt?.section({
    name: 'tool:tmux',
    order: 110,
    text: 'tmux control (dsh-tmuxctl): tmux_list discovers the panes you already have open; tmux_capture reads one; tmux_send_keys types literal text into one (never key-names — use enter: true for Enter); tmux_run/tmux_watch run a command in a fresh pane, foreground or background; tmux_split/tmux_swap rearrange panes; tmux_kill destroys one (requires confirm: true and may route through approval). For long-running work prefer tmux_watch — it finishes when the command returns to the shell or matches doneRegex, and injects the result as context for your next turn.',
  });
}

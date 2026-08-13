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
import type { Config as ConfigType } from './config.ts';
export type { Config as TmuxctlConfig } from './config.ts';
export { TmuxClient, TmuxError, shq } from './tmux.ts';
export { CreatedByUs, TargetError, validateTarget, TARGET_PATTERN, opKey, qualifierOf, globMatches, requiresApproval } from './safety.ts';
export { buildPreview, lineCount, truncateText } from './preview.ts';
export { captureEventData } from './events.ts';
export type { TmuxCaptureEventData } from './events.ts';
export type { TmuxSessionRow, TmuxWindowRow, TmuxPaneRow, TmuxListOutput, TmuxCaptureOutput, TmuxSendKeysOutput, TmuxSplitOutput, TmuxSwapOutput, TmuxRunOutput, TmuxKillOutput, TmuxWatchOutput, TmuxListScope, TmuxKillScope, TmuxSplitDirection, } from './types.ts';
export { runWatchPoller, startWatchJob } from './watch.ts';
export type { WatchSettle, WatchSettleReason, WatchReadouts, WatchPollerOptions, CrosstalkLike } from './watch.ts';
/** Cordis plugin name used by loader diagnostics. */
export declare const name = "dsh-tmuxctl";
/** Services required to load: the tool registry and the shell seam. */
export declare const inject: string[];
/** Plugin config (schema applies defaults; `resolveConfig` normalizes). */
export declare const Config: z<ConfigType>;
/**
 * Register the plugin: tools, the kill gate, the notification plumbing, and a
 * short model-guidance section when the system-prompt registry is present.
 */
export declare function apply(ctx: Context, rawConfig: ConfigType): void;
//# sourceMappingURL=index.d.ts.map
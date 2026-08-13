/**
 * Durable notification plumbing: `tmux/capture` session events and the
 * watch-completion inject. Both are strictly best-effort — a disposed agent or
 * a rejected append is contained, never allowed to fail the tool call that
 * produced the snapshot.
 *
 * @module dsh-tmuxctl/notify
 */
import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Config } from './config.ts';
import type { TmuxCaptureEventData } from './events.ts';
/** The notification face handed to the tool set. */
export interface Notifier {
    /** Append a durable `tmux/capture` snapshot to the agent's session log. */
    emitCapture(agent: Agent | undefined, data: TmuxCaptureEventData): void;
    /** Inject a durable notice the next model request sees (not a wake-up). */
    injectNotice(agent: Agent | undefined, text: string, summary: string): void;
    /** Optional crosstalk peer send (only when configured and dsh-crosstalk is loaded). */
    crosstalkSend?: (text: string, summary: string) => Promise<unknown>;
}
/** Build the notifier for one plugin context. */
export declare function makeNotifier(ctx: Context, config: Config): Notifier;
//# sourceMappingURL=notify.d.ts.map
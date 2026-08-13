/**
 * Durable notification plumbing: `tmux/capture` session events and the
 * watch-completion inject. Both are strictly best-effort — a disposed agent or
 * a rejected append is contained, never allowed to fail the tool call that
 * produced the snapshot.
 *
 * @module dsh-tmuxctl/notify
 */
import type { Context } from '@deepseek-ai/cordis';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Config } from './config.ts';
import type { TmuxCaptureEventData } from './events.ts';
import type { CrosstalkLike } from './watch.ts';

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
export function makeNotifier(ctx: Context, config: Config): Notifier {
  const crosstalk =
    config.crosstalkPeer === '' ? undefined : (ctx.get('crosstalk') as CrosstalkLike | undefined);

  return {
    emitCapture(agent, data) {
      if (agent === undefined) return;
      try {
        agent.session.append('tmux/capture', data);
      } catch {
        // Contained: the agent may be mid-disposal, or the event was rejected.
      }
    },
    injectNotice(agent, text, summary) {
      if (agent === undefined) return;
      try {
        agent.inject(
          createUserMessage({
            content: [{ type: 'text', text }],
            source: { kind: 'plugin', plugin: 'dsh-tmuxctl', form: 'notice', summary },
          }),
        );
      } catch {
        // Contained: the agent may be disposed; the pane is tmux-owned either way.
      }
    },
    ...(crosstalk === undefined
      ? {}
      : {
          crosstalkSend: (text: string, summary: string) =>
            crosstalk.send(config.crosstalkPeer, { text, summary }),
        }),
  };
}

/**
 * The client half of dsh-tmuxctl: registers the `tmux-capture` conversation
 * node (Definition + keyed chat renderer). Composed into the web bundle by the
 * harness client-modules system when this package is installed in a web
 * profile; the host half emits the `tmux/capture` session events this node
 * renders.
 *
 * @module @dsh-tmuxctl/bundle/client
 */
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client';
import { tmuxCaptureDefinition } from './definition.ts';
import { TmuxCaptureNodeView } from './node-view.ts';

export { tmuxCaptureDefinition } from './definition.ts';
export type { TmuxCaptureChatData, TmuxCaptureState } from './definition.ts';
export { TmuxCaptureNodeView } from './node-view.ts';

/** Client services required to load. */
export const inject = ['conversationEvents', 'slots'];

/** Register the Definition and the keyed chat renderer. */
export function apply(ctx: ClientContext): void {
  ctx.conversationEvents.register(tmuxCaptureDefinition);
  ctx.slots.inject('conversation.chat.node', () =>
    ctx.slots.register(
      {
        name: 'conversation.chat.node',
        key: 'tmux-capture',
      },
      TmuxCaptureNodeView,
    ),
  );
}

/**
 * The `tmux-capture` conversation-node Definition (target `chat`): each
 * durable `tmux/capture` session event becomes its own collapsed-by-default,
 * expandable snapshot card. The Definition is pure — on replay the preview
 * and full text come from the durable payload, never a re-capture, and the
 * renderer consumes `node.data` only.
 *
 * @module @dsh-tmuxctl/bundle/client/definition
 */
import type { SessionEvent } from '@deepseek-ai/dsh-session/types';
import type {
  ChatConversationViewNode,
  ConversationLocation,
  ConversationNodeContext,
  ConversationNodeDefinition,
} from '@deepseek-ai/dsh-client-runtime/client';
import type { TmuxCaptureEventData } from '../src/events.ts';

/** The renderer payload of one snapshot card (declaration-merged into the chat node map). */
export interface TmuxCaptureChatData {
  /** `%<number>` pane id the snapshot came from. */
  readonly paneId: string;
  /** `session:window.pane` address of the pane. */
  readonly target: string;
  /** Number of lines in `fullText`. */
  readonly lineCount: number;
  /** True when `fullText` was truncated to the byte budget. */
  readonly truncated: boolean;
  /** First + last few lines — what the collapsed card shows. */
  readonly preview: string;
  /** The complete captured text, revealed on expand. */
  readonly fullText: string;
}

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface ChatNodeDataMap {
    'tmux-capture': TmuxCaptureChatData;
  }
}

/** Definition state is the durable event payload itself. */
export type TmuxCaptureState = TmuxCaptureEventData;

function locationOf(context: ConversationNodeContext): ConversationLocation {
  return context.start?.location ?? context.matches[0]?.location ?? { kind: 'unresolved' };
}

function viewData(state: TmuxCaptureState): TmuxCaptureChatData {
  return {
    paneId: state.paneId,
    target: state.target,
    lineCount: state.lineCount,
    truncated: state.truncated,
    preview: state.preview,
    fullText: state.fullText,
  };
}

/** One snapshot card per `tmux/capture` event (id = `event.seq`). */
export const tmuxCaptureDefinition: ConversationNodeDefinition<TmuxCaptureState> = {
  kind: 'tmux-capture',
  target: 'chat',
  match: (event: SessionEvent) => {
    if (event.type === 'tmux/capture') {
      return { id: String(event.seq), role: 'start' };
    }
    return null;
  },
  start: (_context, match) => {
    if (match.event.type !== 'tmux/capture') {
      throw new Error('tmux-capture requires a tmux/capture event');
    }
    return { ...match.event.data };
  },
  update: (context) => context.state,
  buildViewNode: (context): ChatConversationViewNode | null => {
    if (context.state === undefined) return null;
    return {
      key: context.key,
      kind: 'tmux-capture',
      id: context.id,
      target: 'chat',
      anchorSeq: context.start?.event.seq ?? context.matches[0]?.event.seq ?? 0,
      location: locationOf(context),
      visibility: 'visible',
      data: viewData(context.state),
    };
  },
};

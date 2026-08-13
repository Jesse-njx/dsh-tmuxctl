import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-runtime/client';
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
/** One snapshot card per `tmux/capture` event (id = `event.seq`). */
export declare const tmuxCaptureDefinition: ConversationNodeDefinition<TmuxCaptureState>;

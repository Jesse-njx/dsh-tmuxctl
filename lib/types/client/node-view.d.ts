import type { ReactNode } from 'react';
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-conversation/client';
/**
 * One snapshot card. Collapsed it shows the header (pane id, address, line
 * count, truncation badge) plus the preview; expanded it reveals the full
 * text in a bounded scroll region.
 */
export declare function TmuxCaptureNodeView({ node }: {
    node: ChatNode<'tmux-capture'>;
}): ReactNode;

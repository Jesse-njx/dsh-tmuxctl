/**
 * Pure preview builder for pane snapshots: the first `head` and last `tail`
 * lines of a capture, with a marker for what is hidden. The same function
 * shapes the durable `tmux/capture` payload and is re-derived verbatim on
 * replay — the renderer never re-captures.
 *
 * @module dsh-tmuxctl/preview
 */
export interface PreviewOptions {
    /** Lines shown from the top of the capture. */
    head?: number;
    /** Lines shown from the bottom of the capture. */
    tail?: number;
}
/** Number of lines in `text` (empty text counts as one blank line). */
export declare function lineCount(text: string): number;
/**
 * Build the preview string: the full text when it fits within `head + tail`
 * lines, otherwise the first `head` and last `tail` lines joined by a marker
 * line stating how many lines are hidden.
 */
export declare function buildPreview(text: string, options?: PreviewOptions): string;
/**
 * Truncate `text` to `maxBytes` UTF-8 bytes, cutting at a line boundary when
 * possible. Returns the bounded text and whether truncation happened.
 */
export declare function truncateText(text: string, maxBytes: number): {
    text: string;
    truncated: boolean;
};
//# sourceMappingURL=preview.d.ts.map
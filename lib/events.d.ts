/** Durable payload of one `tmux/capture` event. */
export interface TmuxCaptureEventData {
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
declare module '@deepseek-ai/dsh-session/types' {
    interface SessionEventMap {
        /**
         * One durable pane snapshot.
         * @mode emit
         * @param data - pane identity, line count, truncation, preview, and full text.
         */
        'tmux/capture': TmuxCaptureEventData;
    }
}
/** Build the durable payload for a `tmux/capture` event. */
export declare function captureEventData(input: {
    paneId: string;
    target: string;
    text: string;
    lineCount: number;
    truncated: boolean;
    preview: string;
}): TmuxCaptureEventData;
//# sourceMappingURL=events.d.ts.map
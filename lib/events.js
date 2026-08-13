/** Build the durable payload for a `tmux/capture` event. */
export function captureEventData(input) {
    return {
        paneId: input.paneId,
        target: input.target,
        lineCount: input.lineCount,
        truncated: input.truncated,
        preview: input.preview,
        fullText: input.text,
    };
}
//# sourceMappingURL=events.js.map
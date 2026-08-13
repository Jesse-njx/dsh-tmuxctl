/**
 * The `tmux/capture` session event family: one durable event per pane
 * snapshot, carrying the preview the conversation node renders collapsed plus
 * the full text it reveals on expand. Purity holds on replay — the preview is
 * derived from the durable payload, never re-captured.
 *
 * The host emits these from `tmux_capture`, `tmux_run`, and `tmux_watch`
 * completions; the client conversation node (`@dsh-tmuxctl/bundle/client`)
 * turns each into a collapsed-by-default, expandable snapshot card.
 *
 * @module dsh-tmuxctl/events
 */
import type { SessionEventMap } from '@deepseek-ai/dsh-session/types';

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
export function captureEventData(input: {
  paneId: string;
  target: string;
  text: string;
  lineCount: number;
  truncated: boolean;
  preview: string;
}): TmuxCaptureEventData {
  return {
    paneId: input.paneId,
    target: input.target,
    lineCount: input.lineCount,
    truncated: input.truncated,
    preview: input.preview,
    fullText: input.text,
  };
}

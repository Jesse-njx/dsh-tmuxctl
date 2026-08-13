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

const DEFAULTS: Required<PreviewOptions> = { head: 8, tail: 8 };

/** Number of lines in `text` (empty text counts as one blank line). */
export function lineCount(text: string): number {
  return text === '' ? 1 : text.split('\n').length;
}

/**
 * Build the preview string: the full text when it fits within `head + tail`
 * lines, otherwise the first `head` and last `tail` lines joined by a marker
 * line stating how many lines are hidden.
 */
export function buildPreview(text: string, options: PreviewOptions = {}): string {
  const head = options.head ?? DEFAULTS.head;
  const tail = options.tail ?? DEFAULTS.tail;
  const lines = text.split('\n');
  if (lines.length <= head + tail) return text;
  const first = lines.slice(0, head);
  const last = lines.slice(-tail);
  return [...first, `… (${lines.length - head - tail} lines hidden)`, ...last].join('\n');
}

/**
 * Truncate `text` to `maxBytes` UTF-8 bytes, cutting at a line boundary when
 * possible. Returns the bounded text and whether truncation happened.
 */
export function truncateText(text: string, maxBytes: number): { text: string; truncated: boolean } {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return { text, truncated: false };
  let end = text.length;
  while (end > 0 && Buffer.byteLength(text.slice(0, end), 'utf8') > maxBytes) {
    // Binary-search the largest prefix that fits.
    let lo = 0;
    let hi = end;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (Buffer.byteLength(text.slice(0, mid), 'utf8') <= maxBytes) lo = mid;
      else hi = mid - 1;
    }
    end = lo;
    break;
  }
  // Prefer a line boundary: back up to the last newline before `end`.
  const newline = text.lastIndexOf('\n', end - 1);
  const cut = newline > end - 4096 ? newline + 1 : end;
  return { text: `${text.slice(0, cut)}\n… (truncated to ${maxBytes} bytes)`, truncated: true };
}

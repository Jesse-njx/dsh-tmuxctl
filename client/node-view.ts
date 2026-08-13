/**
 * The snapshot-card renderer: a collapsed-by-default, expandable row so pane
 * logs never flood the transcript. Reads `node.data` only — no session scan,
 * no re-capture — so it renders identically on live streaming and replay.
 *
 * The props type is the keyed-slot owner share (`node`); the full
 * `ChatNodeViewProps` seat additionally carries the conversation locale, which
 * this card does not use.
 *
 * @module @dsh-tmuxctl/bundle/client/node-view
 */
import { createElement, useState } from 'react';
import type { ReactNode } from 'react';
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-conversation/client';

const styles = {
  row: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '10px 12px',
    margin: '4px 0',
    borderRadius: '8px',
    background: 'rgba(127, 148, 183, 0.08)',
    border: '1px solid rgba(127, 148, 183, 0.22)',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: '12px',
    lineHeight: '1.45',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    cursor: 'pointer',
    userSelect: 'none' as const,
    color: '#9FB0CC',
    fontWeight: 600,
  },
  caret: {
    display: 'inline-block',
    width: '12px',
    color: '#59C9FF',
  },
  meta: {
    color: '#6E82A3',
    fontWeight: 400,
  },
  badge: {
    padding: '1px 6px',
    borderRadius: '4px',
    fontSize: '10px',
    fontWeight: 700,
    letterSpacing: '0.04em',
    textTransform: 'uppercase' as const,
    background: 'rgba(255, 180, 92, 0.16)',
    color: '#FFB45C',
  },
  pre: {
    margin: 0,
    whiteSpace: 'pre-wrap' as const,
    wordBreak: 'break-word' as const,
    color: '#D7E3F5',
    maxHeight: '340px',
    overflowY: 'auto' as const,
  },
  truncated: {
    color: '#FFB45C',
  },
};

/**
 * One snapshot card. Collapsed it shows the header (pane id, address, line
 * count, truncation badge) plus the preview; expanded it reveals the full
 * text in a bounded scroll region.
 */
export function TmuxCaptureNodeView({ node }: { node: ChatNode<'tmux-capture'> }): ReactNode {
  const data = node.data;
  const [expanded, setExpanded] = useState(false);
  const lines = expanded ? data.fullText : data.preview;
  return createElement(
    'div',
    { style: styles.row },
    createElement(
      'button',
      {
        type: 'button',
        style: styles.header,
        onClick: () => setExpanded((value) => !value),
        'aria-expanded': expanded,
      },
      createElement('span', { style: styles.caret }, expanded ? '▾' : '▸'),
      createElement('span', null, `tmux ${data.paneId}`),
      createElement('span', { style: styles.meta }, `${data.target} · ${data.lineCount} line${data.lineCount === 1 ? '' : 's'}`),
      data.truncated ? createElement('span', { style: styles.badge }, 'truncated') : null,
      createElement('span', { style: styles.meta }, expanded ? 'collapse' : 'expand'),
    ),
    createElement('pre', { style: styles.pre }, lines),
  );
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import type { SessionEvent } from '@deepseek-ai/dsh-session/types';
import type {
  ChatConversationViewNode,
  ConversationMatch,
  ConversationNodeContext,
} from '@deepseek-ai/dsh-client-runtime/client';
import { tmuxCaptureDefinition } from '../client/definition.ts';
import type { TmuxCaptureChatData, TmuxCaptureState } from '../client/definition.ts';
import { TmuxCaptureNodeView } from '../client/node-view.ts';
import type { TmuxCaptureEventData } from '../src/events.ts';

function makeEvent(seq: number, overrides: Partial<TmuxCaptureEventData> = {}): SessionEvent<'tmux/capture'> {
  return {
    type: 'tmux/capture',
    seq,
    time: seq * 1000,
    ignorable: true,
    data: {
      paneId: '%1',
      target: 's:0.1',
      lineCount: 3,
      truncated: false,
      preview: 'a\n… (1 lines hidden)\nc',
      fullText: 'a\nb\nc',
      ...overrides,
    },
  };
}

function matchOf(event: SessionEvent<'tmux/capture'>): ConversationMatch {
  return { event: event as SessionEvent, role: 'start', location: { kind: 'unresolved' } };
}

/** The engine's per-event assembly for this single-event family: one Context per event. */
function assemble(events: SessionEvent<'tmux/capture'>[]): Array<{ key: string; node: ChatConversationViewNode | null }> {
  const contexts: Array<ConversationNodeContext<TmuxCaptureState>> = [];
  for (const event of events) {
    const match = matchOf(event);
    const key = `tmux-capture:${event.seq}`;
    const context: ConversationNodeContext<TmuxCaptureState> = {
      key,
      kind: 'tmux-capture',
      id: String(event.seq),
      matches: [match],
      start: match,
      state: tmuxCaptureDefinition.start({} as ConversationNodeContext<TmuxCaptureState>, match, undefined as never),
      current: new Map(),
    };
    contexts.push(context);
  }
  return contexts.map((context) => ({ key: context.key, node: tmuxCaptureDefinition.buildViewNode?.(context) ?? null }));
}

test('replace: a complete window produces one keyed node per event with full payload data', () => {
  const events = [makeEvent(1), makeEvent(2, { paneId: '%9', target: 'other:3.1' }), makeEvent(3, { truncated: true })];
  const nodes = assemble(events);
  assert.equal(nodes.length, 3);
  const [n1, n2, n3] = nodes.map((n) => n.node) as ChatConversationViewNode[];
  for (const node of [n1, n2, n3]) {
    assert.equal(node.kind, 'tmux-capture');
    assert.equal(node.target, 'chat');
    assert.equal(node.visibility, 'visible');
  }
  assert.deepEqual(n1.data, makeEvent(1).data);
  assert.equal((n1.data as TmuxCaptureChatData).fullText, 'a\nb\nc');
  assert.equal(n1.anchorSeq, 1);
  assert.equal(nodes[0]!.key, 'tmux-capture:1');
  assert.equal((n2.data as TmuxCaptureChatData).paneId, '%9');
  assert.equal((n3.data as TmuxCaptureChatData).truncated, true);
  assert.equal(n3.anchorSeq, 3);
});

test('prepend: an older page adds its own node and leaves existing node data unchanged', () => {
  const later = assemble([makeEvent(2), makeEvent(3)]);
  const laterData = later.map((entry) => JSON.stringify((entry.node as ChatConversationViewNode).data));
  const combined = assemble([makeEvent(1), makeEvent(2), makeEvent(3)]);
  assert.equal(combined.length, 3);
  // Nodes 2 and 3 are byte-identical to the update-only window's nodes.
  assert.equal(JSON.stringify((combined[1]!.node as ChatConversationViewNode).data), laterData[0]);
  assert.equal(JSON.stringify((combined[2]!.node as ChatConversationViewNode).data), laterData[1]);
  assert.equal(combined[0]!.key, 'tmux-capture:1');
  assert.equal((combined[0]!.node as ChatConversationViewNode).anchorSeq, 1);
});

test('live append produces the same node as replaying the combined window', () => {
  const combined = assemble([makeEvent(1), makeEvent(2), makeEvent(3)]);
  const expected = combined[2]!.node as ChatConversationViewNode;

  // Simulate the live append: match the fresh event, start its context, publish.
  const fresh = makeEvent(3);
  const match = matchOf(fresh);
  const context: ConversationNodeContext<TmuxCaptureState> = {
    key: `tmux-capture:${fresh.seq}`,
    kind: 'tmux-capture',
    id: String(fresh.seq),
    matches: [match],
    start: match,
    state: tmuxCaptureDefinition.start({} as ConversationNodeContext<TmuxCaptureState>, match, undefined as never),
    current: new Map(),
  };
  const live = tmuxCaptureDefinition.buildViewNode?.(context) as ChatConversationViewNode;
  assert.deepEqual(live, expected);
});

test('purity: the node data is exactly the durable payload — never re-captured or re-derived', () => {
  const event = makeEvent(7, { preview: 'custom preview', fullText: 'the whole log' });
  const node = assemble([event])[0]!.node as ChatConversationViewNode;
  const data = node.data as TmuxCaptureChatData;
  assert.equal(data.preview, 'custom preview');
  assert.equal(data.fullText, 'the whole log');
  assert.equal(data.lineCount, 3);
});

test('match ignores unrelated events', () => {
  const unrelated = { type: 'user/message', seq: 5, time: 5000, data: { content: [{ type: 'text', text: 'hi' }] } } as unknown as SessionEvent;
  assert.equal(tmuxCaptureDefinition.match(unrelated), null);
  const own = makeEvent(1);
  assert.deepEqual(tmuxCaptureDefinition.match(own), { id: '1', role: 'start' });
});

test('start rejects a non-tmux/capture match loudly', () => {
  const badMatch = { event: { type: 'user/message' } as unknown as SessionEvent, role: 'start', location: { kind: 'unresolved' } };
  assert.throws(() => tmuxCaptureDefinition.start({} as ConversationNodeContext<TmuxCaptureState>, badMatch, undefined as never), /requires a tmux\/capture event/);
});

test('buildViewNode returns null without state (pending Context)', () => {
  const context = {
    key: 'tmux-capture:1',
    kind: 'tmux-capture',
    id: '1',
    matches: [],
    start: undefined,
    state: undefined,
    current: new Map(),
  } as unknown as ConversationNodeContext<TmuxCaptureState>;
  assert.equal(tmuxCaptureDefinition.buildViewNode?.(context), null);
});

// ── renderer ───────────────────────────────────────────────────────────────

function nodeFixture(data: TmuxCaptureChatData): ChatConversationViewNode {
  return {
    key: 'tmux-capture:1',
    kind: 'tmux-capture',
    id: '1',
    target: 'chat',
    anchorSeq: 1,
    location: { kind: 'unresolved' },
    visibility: 'visible',
    data,
  };
}

test('renderer reads node.data only and shows the collapsed preview, not the full text', () => {
  const data: TmuxCaptureChatData = {
    paneId: '%42',
    target: 'build:0.1',
    lineCount: 3,
    truncated: false,
    preview: 'FIRST-LINE\n… (1 lines hidden)\nLAST-LINE',
    fullText: 'SECRET-FULL-LOG',
  };
  const markup = renderToStaticMarkup(
    createElement(TmuxCaptureNodeView, { node: nodeFixture(data) } as never),
  );
  assert.match(markup, /%42/);
  assert.match(markup, /build:0\.1/);
  assert.match(markup, /FIRST-LINE/);
  assert.match(markup, /LAST-LINE/);
  assert.ok(!markup.includes('SECRET-FULL-LOG'), 'full text stays hidden while collapsed');
});

test('renderer shows the truncation badge only when data says so', () => {
  const truncated = renderToStaticMarkup(
    createElement(TmuxCaptureNodeView, { node: nodeFixture({ ...nodeFixture({} as TmuxCaptureChatData).data, paneId: '%1', target: 's:0', lineCount: 1, truncated: true, preview: 'x', fullText: 'x' }) } as never),
  );
  assert.match(truncated, /truncated/);
  const clean = renderToStaticMarkup(
    createElement(TmuxCaptureNodeView, { node: nodeFixture({ ...nodeFixture({} as TmuxCaptureChatData).data, paneId: '%1', target: 's:0', lineCount: 1, truncated: false, preview: 'x', fullText: 'x' }) } as never),
  );
  assert.ok(!clean.includes('truncated'));
});

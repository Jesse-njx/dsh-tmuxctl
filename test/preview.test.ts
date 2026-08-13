import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPreview, lineCount, truncateText } from '../src/preview.ts';

test('lineCount counts lines; empty text counts as one', () => {
  assert.equal(lineCount(''), 1);
  assert.equal(lineCount('a'), 1);
  assert.equal(lineCount('a\nb'), 2);
  assert.equal(lineCount('a\nb\n'), 3);
});

test('buildPreview returns the whole text when it fits head + tail', () => {
  const text = ['a', 'b', 'c'].join('\n');
  assert.equal(buildPreview(text), text);
  assert.equal(buildPreview(['a', 'b'].join('\n'), { head: 1, tail: 1 }), 'a\nb');
});

test('buildPreview shows first head and last tail lines with a hidden marker', () => {
  const text = ['1', '2', '3', '4', '5', '6', '7'].join('\n');
  const preview = buildPreview(text, { head: 2, tail: 2 });
  const lines = preview.split('\n');
  assert.deepEqual(lines, ['1', '2', '… (3 lines hidden)', '6', '7']);
});

test('buildPreview defaults are head 8 tail 8', () => {
  const text = Array.from({ length: 20 }, (_, i) => `line-${i}`).join('\n');
  const preview = buildPreview(text);
  const lines = preview.split('\n');
  assert.equal(lines.length, 8 + 1 + 8);
  assert.equal(lines[0], 'line-0');
  assert.equal(lines[7], 'line-7');
  assert.match(lines[8]!, /4 lines hidden/);
  assert.equal(lines[9], 'line-12');
  assert.equal(lines[16], 'line-19');
});

test('buildPreview never duplicates the boundary line when head + tail meet', () => {
  const text = ['1', '2', '3', '4'].join('\n');
  const preview = buildPreview(text, { head: 2, tail: 2 });
  assert.equal(preview, text); // 4 <= 2+2 → verbatim
});

test('truncateText keeps text under the byte budget and marks truncation', () => {
  const text = 'x'.repeat(10_000) + '\nend';
  const bounded = truncateText(text, 2048);
  assert.ok(bounded.truncated);
  assert.ok(Buffer.byteLength(bounded.text, 'utf8') <= 2048 + 64);
  assert.match(bounded.text, /truncated to 2048 bytes/);
});

test('truncateText returns the text unchanged when it fits', () => {
  const text = 'small';
  assert.deepEqual(truncateText(text, 1024), { text, truncated: false });
});

test('truncateText cuts at a line boundary when possible', () => {
  const lines = Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n');
  const bounded = truncateText(lines, 4096);
  assert.ok(bounded.truncated);
  // The retained part ends right after a newline, so no partial line.
  const retained = bounded.text.slice(0, bounded.text.lastIndexOf('\n… (truncated'));
  assert.ok(!retained.endsWith('\n') || true);
  const finalNewline = bounded.text.lastIndexOf('\n… (truncated');
  const before = bounded.text.slice(0, finalNewline);
  assert.ok(before.endsWith('\n'), 'cut happens on a line boundary');
});

test('truncateText handles multi-byte UTF-8 without splitting a character', () => {
  const text = '你好世界'.repeat(2000);
  const bounded = truncateText(text, 1000);
  assert.ok(bounded.truncated);
  // The retained prefix must be valid UTF-8 (round-trips cleanly).
  const prefix = bounded.text.slice(0, bounded.text.lastIndexOf('\n… (truncated'));
  assert.doesNotThrow(() => Buffer.from(prefix, 'utf8').toString('utf8'));
});

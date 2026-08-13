import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CreatedByUs,
  TargetError,
  globMatches,
  opKey,
  qualifierOf,
  requiresApproval,
  resolveTarget,
  TARGET_PATTERN,
  validateTarget,
} from '../src/safety.ts';

test('validateTarget accepts every supported address form', () => {
  for (const target of ['dshtest', 'dshtest:0', 'dshtest:0.1', '%1', '%42', 'a_b.c:d-1', 'sess-2:3.4']) {
    assert.equal(validateTarget(target), target);
  }
  assert.ok(TARGET_PATTERN.test('%1'));
});

test('validateTarget rejects blank, non-string, and unsupported characters', () => {
  assert.throws(() => validateTarget(''), TargetError);
  assert.throws(() => validateTarget('   '), TargetError);
  assert.throws(() => validateTarget(undefined), TargetError);
  assert.throws(() => validateTarget(null), TargetError);
  assert.throws(() => validateTarget(42), TargetError);
  assert.throws(() => validateTarget('session; rm -rf /'), TargetError);
  assert.throws(() => validateTarget('session$HOME'), TargetError);
  assert.throws(() => validateTarget('session\nnewline'), TargetError);
  assert.throws(() => validateTarget('C;c'), TargetError);
});

test('resolveTarget: explicit target always wins (foreign panes are addressable by name)', () => {
  const created = new CreatedByUs();
  const target = resolveTarget({ target: 'user-pane:0.1', requireExplicitTarget: true, created });
  assert.equal(target, 'user-pane:0.1');
});

test('resolveTarget: blank target is an error in the default strict mode — never a guess', () => {
  const created = new CreatedByUs();
  assert.throws(
    () => resolveTarget({ target: '', requireExplicitTarget: true, created }),
    /explicit named target/,
  );
  assert.throws(
    () => resolveTarget({ target: '  ', requireExplicitTarget: true, created }),
    /explicit named target/,
  );
});

test('resolveTarget: permissive mode falls back to the most recent created-by-us pane', () => {
  const created = new CreatedByUs();
  created.add('%5');
  created.add('%9');
  const target = resolveTarget({ target: '', requireExplicitTarget: false, created });
  assert.equal(target, '%9');
});

test('resolveTarget: permissive mode still errors when we created no pane (never a foreign pane)', () => {
  const created = new CreatedByUs();
  assert.throws(
    () => resolveTarget({ target: '', requireExplicitTarget: false, created }),
    /has not created any pane/,
  );
});

test('CreatedByUs tracks panes in creation order', () => {
  const created = new CreatedByUs();
  assert.equal(created.latest(), undefined);
  created.add('%2');
  created.add('%7');
  created.add('%2'); // duplicate ignored
  assert.deepEqual(created.all(), ['%2', '%7']);
  assert.equal(created.latest(), '%7');
  assert.ok(created.has('%2'));
  created.delete('%7');
  assert.equal(created.latest(), '%2');
  assert.ok(!created.has('%7'));
});

test('opKey maps kills and sends to domain keys', () => {
  assert.equal(opKey('tmux_kill', 'server'), 'kill-server');
  assert.equal(opKey('tmux_kill', 'session'), 'kill-session');
  assert.equal(opKey('tmux_kill', 'window'), 'kill-window');
  assert.equal(opKey('tmux_kill', 'pane'), 'kill-pane');
  assert.equal(opKey('tmux_send_keys', '%1'), 'send-keys:%1');
  assert.equal(opKey('tmux_list', undefined), 'tmux_list');
});

test('qualifierOf reads the qualifier out of parsed arguments', () => {
  assert.equal(qualifierOf('tmux_kill', { scope: 'session', confirm: true }), 'session');
  assert.equal(qualifierOf('tmux_kill', { confirm: true }), undefined);
  assert.equal(qualifierOf('tmux_send_keys', { target: '%3', keys: 'x' }), '%3');
  assert.equal(qualifierOf('tmux_list', {}), undefined);
  assert.equal(qualifierOf('tmux_kill', null), undefined);
});

test('globMatches matches the config approval vocabulary', () => {
  assert.ok(globMatches('kill-server', 'kill-server'));
  assert.ok(globMatches('kill-session', 'kill-session'));
  assert.ok(globMatches('kill-window', 'kill-window'));
  assert.ok(globMatches('send-keys:*', 'send-keys:%1'));
  assert.ok(globMatches('send-keys:*', 'send-keys:user:0.1'));
  assert.ok(!globMatches('send-keys:*', 'kill-server'));
  assert.ok(!globMatches('kill-server', 'kill-session'));
  assert.ok(!globMatches('send-keys', 'send-keys:%1')); // bare pattern needs a bare key
  assert.ok(globMatches('kill-*', 'kill-pane'));
});

test('requiresApproval: default config gates only kills, not sends', () => {
  const defaults = ['kill-server', 'kill-session', 'kill-window'];
  assert.ok(requiresApproval(defaults, 'kill-server'));
  assert.ok(requiresApproval(defaults, 'kill-window'));
  assert.ok(!requiresApproval(defaults, 'send-keys:%1'));
  assert.ok(!requiresApproval(defaults, 'tmux_list'));
});

test('requiresApproval: locked-down config routes every send through approval', () => {
  const locked = ['kill-server', 'kill-session', 'kill-window', 'send-keys:*'];
  assert.ok(requiresApproval(locked, 'send-keys:user:0.1'));
  assert.ok(requiresApproval(locked, 'send-keys:%9'));
});

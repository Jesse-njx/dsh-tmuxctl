import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvalGateDecision, killConfirmGuardReason } from '../src/gate.ts';
import { testConfig } from './stubs.ts';

test('approval gate: default config routes the three kills, not sends', () => {
  const config = testConfig();
  assert.deepEqual(approvalGateDecision(config, { name: 'tmux_kill', arguments: { scope: 'server', confirm: true } }), {
    kind: 'ask',
    key: 'kill-server',
  });
  assert.deepEqual(approvalGateDecision(config, { name: 'tmux_kill', arguments: { scope: 'session', confirm: true } }), {
    kind: 'ask',
    key: 'kill-session',
  });
  assert.deepEqual(approvalGateDecision(config, { name: 'tmux_kill', arguments: { scope: 'window', confirm: true } }), {
    kind: 'ask',
    key: 'kill-window',
  });
  assert.deepEqual(approvalGateDecision(config, { name: 'tmux_send_keys', arguments: { target: '%1', keys: 'x' } }), {
    kind: 'pass',
  });
  assert.deepEqual(approvalGateDecision(config, { name: 'tmux_list', arguments: {} }), { kind: 'pass' });
});

test('approval gate: locked-down config routes every send through approval', () => {
  const config = testConfig({ approval: ['kill-server', 'kill-session', 'kill-window', 'send-keys:*'] });
  assert.deepEqual(approvalGateDecision(config, { name: 'tmux_send_keys', arguments: { target: '%1', keys: 'x' } }), {
    kind: 'ask',
    key: 'send-keys:%1',
  });
  assert.deepEqual(approvalGateDecision(config, { name: 'tmux_send_keys', arguments: { target: 'user:0.1', keys: 'x' } }), {
    kind: 'ask',
    key: 'send-keys:user:0.1',
  });
});

test('approval gate: kill-pane is NOT gated by the default config (confirm is the floor)', () => {
  const config = testConfig();
  assert.deepEqual(approvalGateDecision(config, { name: 'tmux_kill', arguments: { scope: 'pane', confirm: true } }), {
    kind: 'pass',
  });
});

test('confirm guard: tmux_kill without literally-true confirm is denied — even after other listeners allowed', () => {
  assert.match(killConfirmGuardReason({ name: 'tmux_kill', arguments: { scope: 'session' } }) ?? '', /confirm: true/);
  assert.match(killConfirmGuardReason({ name: 'tmux_kill', arguments: { scope: 'session', confirm: false } }) ?? '', /confirm: true/);
  assert.match(killConfirmGuardReason({ name: 'tmux_kill', arguments: { scope: 'session', confirm: 'true' } }) ?? '', /confirm: true/);
  assert.match(killConfirmGuardReason({ name: 'tmux_kill', arguments: null }) ?? '', /confirm: true/);
});

test('confirm guard: tmux_kill with confirm: true passes, and other tools are untouched', () => {
  assert.equal(killConfirmGuardReason({ name: 'tmux_kill', arguments: { scope: 'server', confirm: true } }), undefined);
  assert.equal(killConfirmGuardReason({ name: 'tmux_kill', arguments: { scope: 'pane', target: '%1', confirm: true } }), undefined);
  assert.equal(killConfirmGuardReason({ name: 'tmux_send_keys', arguments: { target: '%1', keys: 'rm -rf /' } }), undefined);
  assert.equal(killConfirmGuardReason({ name: 'tmux_list', arguments: {} }), undefined);
});

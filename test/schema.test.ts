import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateJsonSchemaValue } from '@deepseek-ai/dsh-tools';
import type { JsonSchemaNode } from '@deepseek-ai/dsh-tools';
import { stubTools, stubToolsWithJobs } from './stubs.ts';
import { runMock } from './mock-tmux.ts';

/** Validate `args` against one tool's compiled parameter schema. */
function violations(tools: ReturnType<typeof stubTools>['tools'], name: string, args: unknown): string[] {
  const tool = tools.find((t) => t.name === name);
  assert.ok(tool, `tool ${name} exists`);
  return validateJsonSchemaValue(tool!.parameters as unknown as JsonSchemaNode, args);
}

test('every tool compiles a valid parameter schema', () => {
  const { tools } = stubTools();
  assert.equal(tools.length, 8);
  const names = tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    'tmux_capture',
    'tmux_kill',
    'tmux_list',
    'tmux_run',
    'tmux_send_keys',
    'tmux_split',
    'tmux_swap',
    'tmux_watch',
  ]);
  for (const tool of tools) {
    assert.doesNotThrow(() => validateJsonSchemaValue(tool.parameters as unknown as JsonSchemaNode, {}));
  }
});

test('tmux_send_keys: target and keys are required strings', () => {
  const { tools } = stubTools();
  assert.equal(violations(tools, 'tmux_send_keys', {}).length, 2); // target + keys missing
  assert.equal(violations(tools, 'tmux_send_keys', { target: '%1' }).length, 1);
  assert.equal(violations(tools, 'tmux_send_keys', { target: 42, keys: 'x' }).length, 1);
  assert.equal(violations(tools, 'tmux_send_keys', { target: '%1', keys: 'x' }).length, 0);
  assert.equal(violations(tools, 'tmux_send_keys', { target: '%1', keys: 'x', enter: 'yes' }).length, 1);
  assert.equal(violations(tools, 'tmux_send_keys', { target: '%1', keys: 'x', enter: true }).length, 0);
});

test('tmux_kill: confirm must be literally true', () => {
  const { tools } = stubTools();
  assert.ok(violations(tools, 'tmux_kill', { scope: 'session', target: 's' }).length > 0); // confirm missing
  assert.ok(violations(tools, 'tmux_kill', { scope: 'session', target: 's', confirm: false }).length > 0);
  assert.ok(violations(tools, 'tmux_kill', { scope: 'session', target: 's', confirm: 'true' }).length > 0);
  assert.equal(violations(tools, 'tmux_kill', { scope: 'session', target: 's', confirm: true }).length, 0);
});

test('tmux_kill: scope is a closed enum', () => {
  const { tools } = stubTools();
  for (const scope of ['server', 'session', 'window', 'pane']) {
    assert.equal(violations(tools, 'tmux_kill', { scope, confirm: true }).length, 0);
  }
  assert.ok(violations(tools, 'tmux_kill', { scope: 'computer', confirm: true }).length > 0);
});

test('tmux_split: direction is a closed enum and percent is an integer', () => {
  const { tools } = stubTools();
  assert.equal(violations(tools, 'tmux_split', { target: '%1', direction: 'h' }).length, 0);
  assert.equal(violations(tools, 'tmux_split', { target: '%1', direction: 'v' }).length, 0);
  assert.ok(violations(tools, 'tmux_split', { target: '%1', direction: 'diagonal' }).length > 0);
  assert.ok(violations(tools, 'tmux_split', { target: '%1' }).length > 0); // direction required
  assert.ok(violations(tools, 'tmux_split', { target: '%1', direction: 'h', percent: 2.5 }).length > 0);
  assert.equal(violations(tools, 'tmux_split', { target: '%1', direction: 'h', percent: 40 }).length, 0);
});

test('tmux_list: scope is a closed enum, optional', () => {
  const { tools } = stubTools();
  assert.equal(violations(tools, 'tmux_list', {}).length, 0);
  for (const scope of ['sessions', 'windows', 'panes']) {
    assert.equal(violations(tools, 'tmux_list', { scope }).length, 0);
  }
  assert.ok(violations(tools, 'tmux_list', { scope: 'everything' }).length > 0);
});

test('tmux_run/tmux_watch: command is required; target/doneRegex/timeouts optional', () => {
  const { tools } = stubTools();
  assert.ok(violations(tools, 'tmux_run', {}).length > 0);
  assert.equal(violations(tools, 'tmux_run', { command: 'npm test' }).length, 0);
  assert.equal(violations(tools, 'tmux_run', { command: 'npm test', target: 's:0.1', stabilizeMs: 100, timeoutMs: 500 }).length, 0);
  assert.equal(violations(tools, 'tmux_watch', { command: 'npm test' }).length, 0);
  assert.equal(violations(tools, 'tmux_watch', { command: 'npm test', doneRegex: 'done', timeoutMin: 5 }).length, 0);
});

test('tmux_swap: src and dst required; tmux_capture: target required', () => {
  const { tools } = stubTools();
  assert.ok(violations(tools, 'tmux_swap', { src: '%1' }).length > 0);
  assert.equal(violations(tools, 'tmux_swap', { src: '%1', dst: '%2' }).length, 0);
  assert.ok(violations(tools, 'tmux_capture', {}).length > 0);
  assert.equal(violations(tools, 'tmux_capture', { target: '%1' }).length, 0);
  assert.equal(violations(tools, 'tmux_capture', { target: '%1', lines: 200 }).length, 0);
});

test('execute-level hand-checks: blank targets and out-of-range values are rejected', async () => {
  const { tools } = stubTools();
  const exec = { signal: new AbortController().signal };

  const sendKeys = tools.find((t) => t.name === 'tmux_send_keys')!;
  await assert.rejects(() => sendKeys.execute({ target: '   ', keys: 'x' }, exec as never), /not be blank/);
  await assert.rejects(() => sendKeys.execute({ target: '%1', keys: '' }, exec as never), /keys must not be blank/);
  await assert.rejects(() => sendKeys.execute({ target: 'bad target!', keys: 'x' }, exec as never), /unsupported characters/);

  const split = tools.find((t) => t.name === 'tmux_split')!;
  await assert.rejects(() => split.execute({ target: '%1', direction: 'h', percent: 0 }, exec as never), /between 1 and 99/);
  await assert.rejects(() => split.execute({ target: '%1', direction: 'h', percent: 100 }, exec as never), /between 1 and 99/);

  const run = tools.find((t) => t.name === 'tmux_run')!;
  await assert.rejects(() => run.execute({ command: '' }, exec as never), /non-blank/);

  // The watch tool needs a jobs registry to get past admission; a throwing stub
  // proves the doneRegex validation happens before any tmux command.
  const { tools: withJobs } = stubToolsWithJobs({}, () => ({
    start: () => {
      throw new Error('should not start');
    },
  }));
  const watch = withJobs.find((t) => t.name === 'tmux_watch')!;
  await assert.rejects(() => watch.execute({ command: 'x', doneRegex: '(' }, exec as never), /not a valid regular expression/);

  const kill = tools.find((t) => t.name === 'tmux_kill')!;
  // confirm:false is rejected by the schema before execute (const true).
  await assert.rejects(() => kill.execute({ scope: 'session', confirm: false }, exec as never), /must be true/);
});

test('tmux_kill: non-server scopes require a target', async () => {
  const { tools } = stubTools();
  const kill = tools.find((t) => t.name === 'tmux_kill')!;
  const exec = { signal: new AbortController().signal };
  await assert.rejects(() => kill.execute({ scope: 'session', confirm: true }, exec as never), /explicit named target/);
  await assert.rejects(() => kill.execute({ scope: 'window', confirm: true }, exec as never), /explicit named target/);
  await assert.rejects(() => kill.execute({ scope: 'pane', confirm: true }, exec as never), /explicit named target/);
  // server scope needs no target
  const out = await kill.execute({ scope: 'server', confirm: true }, exec as never);
  assert.deepEqual(out, { scope: 'server', killed: true });
  const invocations = runMock('true', {}).argv; // no-op; just confirm the mock works standalone
  assert.ok(Array.isArray(invocations));
});

test('tmux_kill: confirm is also enforced inside execute (defense in depth)', async () => {
  const { tools } = stubTools();
  const kill = tools.find((t) => t.name === 'tmux_kill')!;
  const exec = { signal: new AbortController().signal };
  // A non-literal confirm is rejected by the schema before the body runs.
  await assert.rejects(() => kill.execute({ scope: 'server', confirm: 'true' as unknown as true }, exec as never), /must be (a boolean|true)/);
});

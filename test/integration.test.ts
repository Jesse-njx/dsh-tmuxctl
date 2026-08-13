/**
 * Integration tests against a REAL tmux (feature-detected; skipped when the
 * binary is absent). They spawn their own server on a private socket, drive a
 * send/capture round-trip, assert list/layout output, run the run/watch
 * paths end-to-end, and tear the server down with `tmux_kill` (confirm: true).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { TmuxClient } from '../src/tmux.ts';
import type { ShellExecutor } from '../src/tmux.ts';
import { CONFIG_DEFAULTS, resolveConfig } from '../src/config.ts';
import { CreatedByUs } from '../src/safety.ts';
import { buildToolDefinitions } from '../src/tools.ts';
import type { ToolDeps } from '../src/tools.ts';
import { startWatchJob } from '../src/watch.ts';
import type { WatchJobContext } from '../src/watch.ts';
import type { JobOutcome } from '@deepseek-ai/dsh-jobs';

const SOCKET = `dsh-tmuxctl-int-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

function realExecutor(): ShellExecutor {
  return (command, options) =>
    new Promise((resolve) => {
      execFile(
        '/bin/sh',
        ['-c', command],
        { signal: options?.signal, timeout: 60_000 },
        (error, stdout, stderr) => {
          const err = error as { code?: number | string; signal?: NodeJS.Signals } | null;
          resolve({
            exitCode: err === null ? 0 : typeof err.code === 'number' ? err.code : null,
            signal: err?.signal ?? null,
            timedOut: false,
            aborted: options?.signal?.aborted ?? false,
            timeoutMs: 60_000,
            stdout: { text: String(stdout), truncated: false },
            stderr: { text: String(stderr), truncated: false },
          });
        },
      );
    });
}

let tmuxAvailable = false;
let skipReason = 'tmux is not installed — skipping integration tests';
try {
  execFileSync('tmux', ['-V'], { stdio: 'ignore' });
  // Probe that a real session can be created: tmux forks a server + shell, which
  // sandboxed environments may deny. When it cannot, skip rather than fail.
  execFileSync('tmux', ['-L', SOCKET, 'new', '-d', '-s', 'dshtest'], { stdio: 'ignore' });
  tmuxAvailable = true;
} catch (error) {
  if (error instanceof Error && /fork failed/i.test(error.message)) {
    skipReason = 'tmux cannot fork in this environment (sandboxed) — skipping integration tests';
  } else {
    skipReason = `tmux is not usable here — skipping integration tests (${error instanceof Error ? error.message : String(error)})`;
  }
}

const client = new TmuxClient(realExecutor(), SOCKET);
const created = new CreatedByUs();
const config = resolveConfig({
  ...CONFIG_DEFAULTS,
  panePollMs: 100,
  stabilizeMs: 100,
  runTimeoutMs: 8000,
  captureMaxBytes: 200_000,
} as typeof CONFIG_DEFAULTS);
const deps: ToolDeps = {
  client,
  created,
  config,
  getJobs: () => undefined,
  emitCapture: () => undefined,
  injectNotice: () => undefined,
};
const { tools } = buildToolDefinitions(deps);
const tool = (name: string) => tools.find((t) => t.name === name)!;
const exec = { signal: new AbortController().signal, agent: undefined };

const skip = tmuxAvailable ? false : skipReason;

before(
  { skip: !tmuxAvailable },
  async () => {
    // The probe already created the session; just confirm it is there.
    const sessions = await client.listSessions();
    if (!sessions.some((s) => s.name === 'dshtest')) {
      await client.run(['new', '-d', '-s', 'dshtest']);
    }
  },
);

after(
  { skip: !tmuxAvailable },
  async () => {
    try {
      await client.kill('server', undefined);
    } catch {
      // already gone
    }
  },
);

test('list: sessions, windows (with layout), and panes', { skip }, async () => {
  const listed = await tool('tmux_list').execute({ scope: 'panes' }, exec as never);
  assert.ok((listed.sessions as Array<{ name: string }>).some((s) => s.name === 'dshtest'));
  const windows = listed.windows as Array<{ target: string; layout: string }>;
  assert.ok(windows.some((w) => w.target === 'dshtest:0' && w.layout !== ''));
  const panes = listed.panes as Array<{ paneId: string; command: string; createdByUs: boolean }>;
  assert.ok(panes.length >= 1);
  const pane = panes.find((p) => p.paneId.startsWith('%'))!;
  assert.ok(pane.command !== undefined);
  assert.equal(pane.createdByUs, false);
});

test('send_keys + capture round-trip drives the real pane', { skip }, async () => {
  const target = 'dshtest:0.0';
  await tool('tmux_send_keys').execute({ target, keys: 'echo TMUXCTL_OK', enter: true }, exec as never);
  await new Promise((resolve) => setTimeout(resolve, 400));
  const captured = await tool('tmux_capture').execute({ target, lines: 20 }, exec as never);
  assert.match((captured as { text: string }).text, /TMUXCTL_OK/);
});

test('split creates a pane and marks it created-by-us; swap moves it', { skip }, async () => {
  const split = await tool('tmux_split').execute({ target: 'dshtest:0.0', direction: 'v' }, exec as never);
  const paneId = (split as { paneId: string }).paneId;
  assert.match(paneId, /^%\d+$/);
  assert.ok(created.has(paneId));
  const listed = await tool('tmux_list').execute({ scope: 'panes' }, exec as never);
  const mine = (listed.panes as Array<{ paneId: string; createdByUs: boolean }>).find((p) => p.paneId === paneId);
  assert.ok(mine, 'the created pane shows up in the list');
  assert.equal(mine!.createdByUs, true);
  // Swap it with the original pane.
  const other = (listed.panes as Array<{ paneId: string }>).find((p) => p.paneId !== paneId)!;
  await tool('tmux_swap').execute({ src: paneId, dst: other.paneId }, exec as never);
  assert.ok(created.has(paneId)); // swap is structural; our tracking survives
});

test('run executes a command in a fresh pane and stabilizes', { skip }, async () => {
  const output = await tool('tmux_run').execute({ command: 'echo TMUXCTL_RUN', target: 'dshtest:0.0' }, exec as never);
  const run = output as { paneId: string; text: string; stabilized: boolean; elapsedMs: number };
  assert.match(run.paneId, /^%\d+$/);
  assert.equal(run.stabilized, true);
  assert.match(run.text, /TMUXCTL_RUN/);
  assert.ok(run.elapsedMs >= 0);
});

test('watch resolves done via doneRegex against the real pane', { skip }, async () => {
  let installed: { cancel(reason?: string): void; done: Promise<JobOutcome>; readOutput(): string } | undefined;
  const jobs = {
    start(spec: { kind: 'tmux-watch'; label: string; run(): typeof installed }) {
      installed = spec.run();
      return 'tmux-watch-int-1';
    },
  } as never;
  const notices: string[] = [];
  const context: WatchJobContext = {
    client,
    paneId: '%0', // replaced below after creation
    target: 'dshtest:0.0',
    command: 'sleep 1 && echo TMUXCTL_WATCH_DONE',
    doneRegex: /TMUXCTL_WATCH_DONE/,
    timeoutMs: 15_000,
    pollMs: 100,
    shells: new Set(config.shells),
    shellBasename: 'bash',
    captureMaxBytes: config.captureMaxBytes,
    captureText: (paneId) => client.capturePane(paneId, undefined).then((t) => t),
    emitCapture: () => undefined,
    injectNotice: (text) => notices.push(text),
  };

  // Create the pane the same way the tool does, then watch it.
  const createdPane = await client.createPane('dshtest:0.0');
  context.paneId = createdPane.paneId;
  await client.sendKeys(createdPane.paneId, 'sleep 1 && echo TMUXCTL_WATCH_DONE', true);

  startWatchJob(jobs as never, context);
  const outcome = await installed!.done;
  assert.equal(outcome.status, 'completed');
  assert.equal(outcome.detail, 'done-regex');
  assert.ok(notices.length === 1);
  assert.match(notices[0]!, /TMUXCTL_WATCH_DONE/);
  assert.match(installed!.readOutput(), /TMUXCTL_WATCH_DONE/);
});

test('kill destroys the pane and the session with confirm: true', { skip }, async () => {
  // Kill the created pane from the split test (if any) plus the session.
  if (created.all().length > 0) {
    const paneId = created.all()[created.all().length - 1]!;
    const killed = await tool('tmux_kill').execute({ scope: 'pane', target: paneId, confirm: true }, exec as never);
    assert.equal((killed as { killed: boolean }).killed, true);
  }
  await tool('tmux_kill').execute({ scope: 'session', target: 'dshtest', confirm: true }, exec as never);
  const listed = await client.listSessions();
  assert.ok(!listed.some((s) => s.name === 'dshtest'));
});

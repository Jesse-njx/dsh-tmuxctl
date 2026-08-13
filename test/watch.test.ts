import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWatchPoller, startWatchJob } from '../src/watch.ts';
import type { WatchJobContext, WatchReadouts, WatchSettle } from '../src/watch.ts';
import type { TmuxClient } from '../src/tmux.ts';
import type { JobOutcome } from '@deepseek-ai/dsh-jobs';

// ── runWatchPoller (pure loop, fake readouts) ──────────────────────────────

function makeReadouts(overrides: Partial<WatchReadouts> = {}): WatchReadouts & { clock: { now: () => number } } {
  let now = 0;
  const clock = {
    now: () => now,
  };
  return {
    capture: async () => 'pane output\nline two',
    currentCommand: async () => 'sleep',
    paneDead: async () => false,
    now: clock.now,
    sleep: async (ms) => {
      now += ms;
    },
    ...overrides,
  };
}

async function settle(readouts: WatchReadouts, options: Partial<Parameters<typeof runWatchPoller>[0]> = {}): Promise<{ settle: WatchSettle; calls: number }> {
  let calls = 0;
  const settles: WatchSettle[] = [];
  await runWatchPoller({
    readouts,
    deadlineMs: 100,
    pollMs: 10,
    shells: new Set(['bash', 'zsh']),
    signal: new AbortController().signal,
    onSettled: (s) => {
      calls += 1;
      settles.push(s);
    },
    ...options,
  });
  return { settle: settles[0]!, calls };
}

test('watch settles via doneRegex when captured output matches', async () => {
  const { settle: result, calls } = await settle(makeReadouts({ capture: async () => 'build complete' }), {
    doneRegex: /build complete/,
  });
  assert.equal(result.reason, 'done-regex');
  assert.match(result.text, /build complete/);
  assert.equal(calls, 1);
});

test('watch settles via shell-return when the pane returns to a known shell', async () => {
  const { settle: result } = await settle(makeReadouts({ currentCommand: async () => 'bash' }));
  assert.equal(result.reason, 'shell-return');
});

test('watch settles via shell-return when the pane returns to $SHELL basename', async () => {
  const { settle: result } = await settle(makeReadouts({ currentCommand: async () => 'zsh' }), {
    shells: new Set(['bash']),
    shellBasename: 'zsh',
  });
  assert.equal(result.reason, 'shell-return');
});

test('watch settles via timeout when the deadline passes with output still changing', async () => {
  let ticks = 0;
  const readouts = makeReadouts({
    capture: async () => `tick ${ticks++}`,
    currentCommand: async () => 'sleep',
  });
  const { settle: result } = await settle(readouts, { deadlineMs: 45, pollMs: 10 });
  assert.equal(result.reason, 'timeout');
  assert.ok(ticks >= 4);
});

test('watch settles pane-gone when the pane vanishes (currentCommand undefined)', async () => {
  const { settle: result } = await settle(makeReadouts({ currentCommand: async () => undefined }));
  assert.equal(result.reason, 'pane-gone');
});

test('watch settles pane-gone when capture fails', async () => {
  const { settle: result } = await settle(makeReadouts({ capture: async () => { throw new Error('can\'t find pane'); } }));
  assert.equal(result.reason, 'pane-gone');
});

test('watch settles cancelled when the task signal aborts', async () => {
  const controller = new AbortController();
  const readouts = makeReadouts({ capture: async () => 'still running' });
  const promise = settle(readouts, { signal: controller.signal });
  controller.abort();
  const { settle: result } = await promise;
  assert.equal(result.reason, 'cancelled');
});

test('watch never calls onSettled more than once', async () => {
  const readouts = makeReadouts({ currentCommand: async () => 'bash' });
  const { calls } = await settle(readouts);
  assert.equal(calls, 1);
});

// ── startWatchJob (registry-shaped fake, outcome mapping) ──────────────────

interface FakeJobs {
  start(spec: {
    kind: 'tmux-watch';
    label: string;
    owner?: unknown;
    outputLimitBytes?: number;
    run(): {
      cancel(reason?: string): void;
      done: Promise<JobOutcome>;
      readOutput(): string;
    };
  }): string;
  hooks(): { cancel(reason?: string): void; done: Promise<JobOutcome>; readOutput(): string } | undefined;
}

function makeJobs(): FakeJobs {
  let installed: { cancel(reason?: string): void; done: Promise<JobOutcome>; readOutput(): string } | undefined;
  return {
    start(spec) {
      installed = spec.run();
      return 'tmux-watch-1';
    },
    hooks() {
      return installed;
    },
  };
}

function makeContext(overrides: Partial<WatchJobContext> = {}) {
  const client = {
    currentCommand: async () => 'sleep',
    paneDead: async () => false,
  } as unknown as TmuxClient;
  const emits: Array<Record<string, unknown>> = [];
  const notices: string[] = [];
  const crosstalk: Array<{ text: string; summary: string }> = [];
  const context: WatchJobContext = {
    client,
    paneId: '%1',
    target: 's:0.1',
    command: 'npm test',
    timeoutMs: 120_000,
    pollMs: 10,
    shells: new Set(['bash', 'zsh']),
    shellBasename: 'bash',
    captureMaxBytes: 100_000,
    captureText: async () => 'pane output',
    emitCapture: (data) => emits.push(data as unknown as Record<string, unknown>),
    injectNotice: (text) => notices.push(text),
    crosstalkSend: async (text, summary) => {
      crosstalk.push({ text, summary });
    },
    ...overrides,
  };
  return { context, emits, notices, crosstalk };
}

test('startWatchJob resolves completed/done-regex and injects a notice with the tail', async () => {
  const jobs = makeJobs();
  const { context, notices, emits } = makeContext({ captureText: async () => 'WATCHDONE\nall green', doneRegex: /WATCHDONE/ });
  const id = startWatchJob(jobs, context);
  assert.equal(id, 'tmux-watch-1');
  const hooks = jobs.hooks()!;
  const outcome = await hooks.done;
  assert.deepEqual(outcome, { status: 'completed', detail: 'done-regex' });
  assert.ok(notices.length === 1);
  assert.match(notices[0]!, /<tmux-watch: pane %1 finished \(matched done pattern\)>/);
  assert.match(notices[0]!, /all green/);
  assert.equal(emits.length, 1);
  assert.equal(emits[0]!.paneId, '%1');
  assert.equal(emits[0]!.target, 's:0.1');
  assert.equal(emits[0]!.fullText, 'WATCHDONE\nall green');
  assert.equal(emits[0]!.preview, 'WATCHDONE\nall green');
  // readOutput drains the tail exactly once
  assert.match(hooks.readOutput(), /WATCHDONE/);
  assert.equal(hooks.readOutput(), '');
});

test('startWatchJob resolves completed/shell-return via shellBasename', async () => {
  const jobs = makeJobs();
  const { context, notices } = makeContext({
    captureText: async () => 'finished work',
    client: { currentCommand: async () => 'zsh', paneDead: async () => false } as unknown as TmuxClient,
    shellBasename: 'zsh',
  });
  startWatchJob(jobs, context);
  const outcome = await jobs.hooks()!.done;
  assert.deepEqual(outcome, { status: 'completed', detail: 'shell-return' });
  assert.match(notices[0]!, /returned to the shell/);
});

test('startWatchJob timeout leaves the pane alive and injects a timeout notice', async () => {
  const jobs = makeJobs();
  const { context, notices } = makeContext({ timeoutMs: 60, pollMs: 20 });
  startWatchJob(jobs, context);
  const outcome = await jobs.hooks()!.done;
  assert.deepEqual(outcome, { status: 'completed', detail: 'timeout' });
  assert.match(notices[0]!, /still running \(watch timed out — pane left alive\)/);
});

test('startWatchJob pane-gone resolves failed/pane-gone', async () => {
  const jobs = makeJobs();
  const { context } = makeContext({
    client: { currentCommand: async () => undefined, paneDead: async () => undefined } as unknown as TmuxClient,
  });
  startWatchJob(jobs, context);
  const outcome = await jobs.hooks()!.done;
  assert.deepEqual(outcome, { status: 'failed', detail: 'pane-gone' });
});

test('startWatchJob cancel stops polling, kills nothing, and resolves killed', async () => {
  const jobs = makeJobs();
  const { context } = makeContext({ timeoutMs: 60_000, pollMs: 5 });
  startWatchJob(jobs, context);
  const hooks = jobs.hooks()!;
  hooks.cancel('user asked');
  const outcome = await hooks.done;
  assert.deepEqual(outcome, { status: 'killed', detail: 'user asked' });
});

test('startWatchJob sends the tail to crosstalk when configured', async () => {
  const jobs = makeJobs();
  const { context, crosstalk } = makeContext({ captureText: async () => 'WATCHDONE\nship it', doneRegex: /WATCHDONE/ });
  startWatchJob(jobs, context);
  await jobs.hooks()!.done;
  assert.equal(crosstalk.length, 1);
  assert.match(crosstalk[0]!.text, /ship it/);
  assert.match(crosstalk[0]!.summary, /pane %1 finished/);
});

test('startWatchJob does not call crosstalk when none is wired', async () => {
  const jobs = makeJobs();
  const { context, crosstalk } = makeContext({
    captureText: async () => 'WATCHDONE',
    doneRegex: /WATCHDONE/,
    crosstalkSend: undefined,
  });
  startWatchJob(jobs, context);
  await jobs.hooks()!.done;
  assert.equal(crosstalk.length, 0);
});

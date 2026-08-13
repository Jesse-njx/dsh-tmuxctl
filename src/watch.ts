/**
 * Watch mode — the durable "run this and tell me when it's done" primitive.
 *
 * `tmux_watch` registers a background job through `ctx.jobs`; the producer
 * polls `capture-pane` until the command returns to the shell, `doneRegex`
 * matches, the timeout elapses, or the pane vanishes. On done it injects a
 * durable notice the next model request sees (inject is not a wake-up), emits
 * a `tmux/capture` snapshot event, and — when configured and dsh-crosstalk is
 * present — sends the tail to a named peer session.
 *
 * tmux owns the pane, so the watched process survives harness restarts; the
 * poller itself is process-local per the background-job contract, and the
 * model re-attaches to the pane by `%paneId` (listed in `tmux_list` as
 * created-by-us) after a restart.
 *
 * @module dsh-tmuxctl/watch
 */
import type { JobOutcome } from '@deepseek-ai/dsh-jobs';
import { abortableSleep } from './tmux.ts';
import type { TmuxClient } from './tmux.ts';
import type { TmuxCaptureEventData } from './events.ts';
import { captureEventData } from './events.ts';

declare module '@deepseek-ai/dsh-jobs' {
  interface JobKindMap {
    /** A tmux watch job: poll a created pane until its command finishes. */
    'tmux-watch': 'tmux-watch';
  }
}

/** How a watched command settled. */
export type WatchSettleReason = 'done-regex' | 'shell-return' | 'timeout' | 'pane-gone' | 'cancelled';

/** One settled watch: the reason, the final bounded text, and the elapsed ms. */
export interface WatchSettle {
  readonly reason: WatchSettleReason;
  /** Bounded captured text (tail) at settle time. */
  readonly text: string;
  readonly elapsedMs: number;
}

/** Readouts the poller needs — the seam tests inject fakes into. */
export interface WatchReadouts {
  /** Capture the pane's text (bounded). */
  capture(): Promise<string>;
  /** `#{pane_current_command}`; `undefined` when the pane is gone. */
  currentCommand(): Promise<string | undefined>;
  /** `#{pane_dead}`; `undefined` when the pane is gone. */
  paneDead(): Promise<boolean | undefined>;
  now(): number;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
}

export interface WatchPollerOptions {
  readouts: WatchReadouts;
  /** Regex whose match on captured output finishes the watch. */
  doneRegex?: RegExp;
  /** Absolute deadline (epoch ms). */
  deadlineMs: number;
  pollMs: number;
  /** Shell names that count as "returned to the shell". */
  shells: ReadonlySet<string>;
  /** Basename of `$SHELL`, also counted as returned to the shell. */
  shellBasename?: string;
  /** Task-owned cancellation: cancel() aborts this. */
  signal: AbortSignal;
  /** Called once when the watch settles. */
  onSettled(settle: WatchSettle): void;
}

/** Tail budget for the final text handed to notices and readOutput. */
const TAIL_BUDGET = 16_000;

function tailOf(text: string, budget: number): string {
  if (text.length <= budget) return text;
  return `… (${text.length - budget} chars hidden)\n${text.slice(-budget)}`;
}

/** The polling loop. Resolves with the settle reason; never rejects. */
export async function runWatchPoller(options: WatchPollerOptions): Promise<WatchSettle> {
  const { readouts } = options;
  const started = readouts.now();
  let lastText = '';

  for (;;) {
    if (options.signal.aborted) {
      const settle: WatchSettle = { reason: 'cancelled', text: lastText, elapsedMs: readouts.now() - started };
      options.onSettled(settle);
      return settle;
    }

    let text: string;
    try {
      text = await readouts.capture();
    } catch (error) {
      // A capture failure on a pane we own means the pane is gone.
      const settle: WatchSettle = { reason: 'pane-gone', text: lastText, elapsedMs: readouts.now() - started };
      options.onSettled(settle);
      return settle;
    }
    lastText = text;

    if (options.doneRegex !== undefined && options.doneRegex.test(text)) {
      const settle: WatchSettle = { reason: 'done-regex', text, elapsedMs: readouts.now() - started };
      options.onSettled(settle);
      return settle;
    }

    const dead = await readouts.paneDead();
    if (dead === true) {
      const settle: WatchSettle = { reason: 'shell-return', text, elapsedMs: readouts.now() - started };
      options.onSettled(settle);
      return settle;
    }

    const command = await readouts.currentCommand();
    if (command === undefined) {
      const settle: WatchSettle = { reason: 'pane-gone', text, elapsedMs: readouts.now() - started };
      options.onSettled(settle);
      return settle;
    }
    if (options.shells.has(command) || (options.shellBasename !== undefined && command === options.shellBasename)) {
      const settle: WatchSettle = { reason: 'shell-return', text, elapsedMs: readouts.now() - started };
      options.onSettled(settle);
      return settle;
    }

    if (readouts.now() >= options.deadlineMs) {
      const settle: WatchSettle = { reason: 'timeout', text, elapsedMs: readouts.now() - started };
      options.onSettled(settle);
      return settle;
    }

    await readouts.sleep(options.pollMs, options.signal);
  }
}

/** The crosstalk seam, detected at runtime; absent → local inject only. */
export interface CrosstalkLike {
  send(to: string, input: { text: string; summary?: string }): Promise<unknown>;
}

export interface WatchJobContext {
  client: TmuxClient;
  paneId: string;
  target: string;
  command: string;
  doneRegex?: RegExp;
  timeoutMs: number;
  pollMs: number;
  shells: ReadonlySet<string>;
  shellBasename?: string;
  captureMaxBytes: number;
  /** Bounded capture via the real client (respects captureMaxBytes). */
  captureText(paneId: string): Promise<string>;
  /** Emit a durable `tmux/capture` snapshot (guarded; no-op when unavailable). */
  emitCapture(data: TmuxCaptureEventData): void;
  /** Inject a durable notice the next model request sees (guarded). */
  injectNotice(text: string, summary: string): void;
  /** Optional crosstalk peer send (guarded). */
  crosstalkSend?(text: string, summary: string): Promise<unknown>;
}

function noticeText(settle: WatchSettle, paneId: string, command: string): { text: string; summary: string } {
  const when =
    settle.reason === 'done-regex' ? 'finished (matched done pattern)' :
    settle.reason === 'shell-return' ? 'finished (command returned to the shell)' :
    settle.reason === 'timeout' ? 'still running (watch timed out — pane left alive)' :
    settle.reason === 'pane-gone' ? 'pane is gone' :
    'cancelled';
  const summary = `<tmux-watch: pane ${paneId} ${when}>`;
  const tail = tailOf(settle.text, TAIL_BUDGET);
  const text = `${summary}\n${tail === '' ? '(empty pane)' : tail}`;
  return { text, summary };
}

/**
 * Start one watch job through the jobs registry. Returns the registry-issued
 * job id; the caller returns it as the typed background handle. The pane is
 * NEVER killed by cancel — tmux owns it.
 */
export function startWatchJob(
  jobs: { start(spec: {
    kind: 'tmux-watch';
    label: string;
    owner?: unknown;
    outputLimitBytes?: number;
    run(): {
      cancel(reason?: string): void;
      done: Promise<JobOutcome>;
      readOutput(): string;
    };
  }): string },
  context: WatchJobContext,
): string {
  return jobs.start({
    kind: 'tmux-watch',
    label: context.command,
    outputLimitBytes: 32_000,
    run: () => {
      const controller = new AbortController();
      let cancelledReason: string | undefined;
      let tailBuffer = '';
      let settled = false;

      const readouts: WatchReadouts = {
        capture: () => context.captureText(context.paneId),
        currentCommand: () => context.client.currentCommand(context.paneId, controller.signal),
        paneDead: () => context.client.paneDead(context.paneId, controller.signal),
        now: () => Date.now(),
        sleep: (ms, signal) => abortableSleep(ms, signal),
      };

      const done = new Promise<JobOutcome>((resolve) => {
        void runWatchPoller({
          readouts,
          doneRegex: context.doneRegex,
          deadlineMs: Date.now() + context.timeoutMs,
          pollMs: context.pollMs,
          shells: context.shells,
          shellBasename: context.shellBasename,
          signal: controller.signal,
          onSettled: (settle) => {
            if (settled) return;
            settled = true;
            tailBuffer = tailOf(settle.text, TAIL_BUDGET);
            const outcome = settleOutcome(settle, cancelledReason);
            if (settle.reason !== 'cancelled') {
              const { text, summary } = noticeText(settle, context.paneId, context.command);
              context.injectNotice(text, summary);
              if (context.crosstalkSend !== undefined) {
                void context.crosstalkSend(tailBuffer, summary).catch(() => undefined);
              }
              context.emitCapture({
                paneId: context.paneId,
                target: context.target,
                lineCount: settle.text === '' ? 1 : settle.text.split('\n').length,
                truncated: settle.text.length > context.captureMaxBytes,
                preview: settle.text,
                fullText: settle.text,
              });
            }
            resolve(outcome);
          },
        }).catch(() => {
          // The poller never rejects; this is a defensive net for readout bugs.
          resolve({ status: 'failed', detail: 'watch-poller-error' });
        });
      });

      return {
        cancel: (reason) => {
          cancelledReason = reason ?? 'cancelled';
          controller.abort();
        },
        done,
        readOutput: () => {
          const delta = tailBuffer;
          tailBuffer = '';
          return delta;
        },
      };
    },
  });
}

function settleOutcome(settle: WatchSettle, cancelReason: string | undefined): JobOutcome {
  switch (settle.reason) {
    case 'cancelled':
      return { status: 'killed', detail: cancelReason ?? 'cancelled' };
    case 'pane-gone':
      return { status: 'failed', detail: 'pane-gone' };
    case 'timeout':
      return { status: 'completed', detail: 'timeout' };
    case 'done-regex':
      return { status: 'completed', detail: 'done-regex' };
    case 'shell-return':
      return { status: 'completed', detail: 'shell-return' };
  }
}

/** Build the durable event payload for a watch settle. */
export function watchCaptureEvent(
  paneId: string,
  target: string,
  text: string,
  maxBytes: number,
): TmuxCaptureEventData {
  return captureEventData({
    paneId,
    target,
    text,
    lineCount: text === '' ? 1 : text.split('\n').length,
    truncated: text.length > maxBytes,
    preview: text,
  });
}

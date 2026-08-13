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
import type { TmuxClient } from './tmux.ts';
import type { TmuxCaptureEventData } from './events.ts';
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
/** The polling loop. Resolves with the settle reason; never rejects. */
export declare function runWatchPoller(options: WatchPollerOptions): Promise<WatchSettle>;
/** The crosstalk seam, detected at runtime; absent → local inject only. */
export interface CrosstalkLike {
    send(to: string, input: {
        text: string;
        summary?: string;
    }): Promise<unknown>;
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
/**
 * Start one watch job through the jobs registry. Returns the registry-issued
 * job id; the caller returns it as the typed background handle. The pane is
 * NEVER killed by cancel — tmux owns it.
 */
export declare function startWatchJob(jobs: {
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
}, context: WatchJobContext): string;
/** Build the durable event payload for a watch settle. */
export declare function watchCaptureEvent(paneId: string, target: string, text: string, maxBytes: number): TmuxCaptureEventData;
//# sourceMappingURL=watch.d.ts.map
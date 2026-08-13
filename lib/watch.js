import { abortableSleep } from "./tmux.js";
import { captureEventData } from "./events.js";
/** Tail budget for the final text handed to notices and readOutput. */
const TAIL_BUDGET = 16_000;
function tailOf(text, budget) {
    if (text.length <= budget)
        return text;
    return `… (${text.length - budget} chars hidden)\n${text.slice(-budget)}`;
}
/** The polling loop. Resolves with the settle reason; never rejects. */
export async function runWatchPoller(options) {
    const { readouts } = options;
    const started = readouts.now();
    let lastText = '';
    for (;;) {
        if (options.signal.aborted) {
            const settle = { reason: 'cancelled', text: lastText, elapsedMs: readouts.now() - started };
            options.onSettled(settle);
            return settle;
        }
        let text;
        try {
            text = await readouts.capture();
        }
        catch (error) {
            // A capture failure on a pane we own means the pane is gone.
            const settle = { reason: 'pane-gone', text: lastText, elapsedMs: readouts.now() - started };
            options.onSettled(settle);
            return settle;
        }
        lastText = text;
        if (options.doneRegex !== undefined && options.doneRegex.test(text)) {
            const settle = { reason: 'done-regex', text, elapsedMs: readouts.now() - started };
            options.onSettled(settle);
            return settle;
        }
        const dead = await readouts.paneDead();
        if (dead === true) {
            const settle = { reason: 'shell-return', text, elapsedMs: readouts.now() - started };
            options.onSettled(settle);
            return settle;
        }
        const command = await readouts.currentCommand();
        if (command === undefined) {
            const settle = { reason: 'pane-gone', text, elapsedMs: readouts.now() - started };
            options.onSettled(settle);
            return settle;
        }
        if (options.shells.has(command) || (options.shellBasename !== undefined && command === options.shellBasename)) {
            const settle = { reason: 'shell-return', text, elapsedMs: readouts.now() - started };
            options.onSettled(settle);
            return settle;
        }
        if (readouts.now() >= options.deadlineMs) {
            const settle = { reason: 'timeout', text, elapsedMs: readouts.now() - started };
            options.onSettled(settle);
            return settle;
        }
        await readouts.sleep(options.pollMs, options.signal);
    }
}
function noticeText(settle, paneId, command) {
    const when = settle.reason === 'done-regex' ? 'finished (matched done pattern)' :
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
export function startWatchJob(jobs, context) {
    return jobs.start({
        kind: 'tmux-watch',
        label: context.command,
        outputLimitBytes: 32_000,
        run: () => {
            const controller = new AbortController();
            let cancelledReason;
            let tailBuffer = '';
            let settled = false;
            const readouts = {
                capture: () => context.captureText(context.paneId),
                currentCommand: () => context.client.currentCommand(context.paneId, controller.signal),
                paneDead: () => context.client.paneDead(context.paneId, controller.signal),
                now: () => Date.now(),
                sleep: (ms, signal) => abortableSleep(ms, signal),
            };
            const done = new Promise((resolve) => {
                void runWatchPoller({
                    readouts,
                    doneRegex: context.doneRegex,
                    deadlineMs: Date.now() + context.timeoutMs,
                    pollMs: context.pollMs,
                    shells: context.shells,
                    shellBasename: context.shellBasename,
                    signal: controller.signal,
                    onSettled: (settle) => {
                        if (settled)
                            return;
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
function settleOutcome(settle, cancelReason) {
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
export function watchCaptureEvent(paneId, target, text, maxBytes) {
    return captureEventData({
        paneId,
        target,
        text,
        lineCount: text === '' ? 1 : text.split('\n').length,
        truncated: text.length > maxBytes,
        preview: text,
    });
}
//# sourceMappingURL=watch.js.map
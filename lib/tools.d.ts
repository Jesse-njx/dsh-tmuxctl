import { type GenericCallView } from '@deepseek-ai/dsh-tools';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { TmuxError, type TmuxClient } from './tmux.ts';
import type { Config } from './config.ts';
import { CreatedByUs } from './safety.ts';
import type { TmuxListOutput } from './types.ts';
import type { TmuxCaptureEventData } from './events.ts';
/** The jobs registry face the watch tool needs (injected lazily). */
export interface JobsLike {
    start(spec: {
        kind: 'tmux-watch';
        label: string;
        owner?: Agent;
        outputLimitBytes?: number;
        run(): {
            cancel(reason?: string): void;
            done: Promise<{
                status: 'completed' | 'killed' | 'failed';
                detail?: string;
                output?: string;
            }>;
            readOutput(): string;
        };
    }): string;
}
/** Everything the tool set needs from the plugin shell. */
export interface ToolDeps {
    client: TmuxClient;
    created: CreatedByUs;
    config: Config;
    /** Lazily resolve the background-job registry; absent → `tmux_watch` errors with guidance. */
    getJobs?(): JobsLike | undefined;
    /** Emit a durable `tmux/capture` snapshot (guarded; no-op when unavailable). */
    emitCapture?(agent: Agent | undefined, data: TmuxCaptureEventData): void;
    /** Inject a durable notice the next model request sees (guarded). */
    injectNotice?(agent: Agent | undefined, text: string, summary: string): void;
    /** Optional crosstalk peer send (guarded). */
    crosstalkSend?(text: string, summary: string): Promise<unknown>;
}
/** The abort error foreground tools throw when `exec.signal` fires. */
export declare function abortError(): Error;
/** Build the eight tool definitions against injected dependencies. */
export declare function buildToolDefinitions(deps: ToolDeps): {
    tools: import("@deepseek-ai/dsh-tools").ToolDefinition[];
};
/** Human rendering of a `tmux_list` canonical value. */
export declare function renderList(value: TmuxListOutput): string;
export type { GenericCallView };
export { TmuxError };
//# sourceMappingURL=tools.d.ts.map
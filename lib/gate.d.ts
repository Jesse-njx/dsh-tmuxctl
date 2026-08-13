/**
 * The destructive-op gate: `tools/pre-execute` routing plus a monotonic
 * `ctx.tools.guard()` final deny.
 *
 * - `config.approval` globs route matching ops through the approval seam by
 *   returning `kind: 'ask'` — the registry runs an approval/request when
 *   `dsh-tool-approval` is installed and denies otherwise (absence fails
 *   closed).
 * - The guard is the final floor: a `tmux_kill` whose `confirm` is not
 *   literally `true` is denied after every pre-execute listener has run, and
 *   no later listener can turn that denial back into permission.
 *
 * Both decisions are pure functions of the call (name + parsed arguments), so
 * they are unit-tested without a live cordis context.
 *
 * @module dsh-tmuxctl/gate
 */
import type { Context } from '@deepseek-ai/cordis';
import type { Config } from './config.ts';
/** The shape the gate needs from a pending call. */
export interface GateCall {
    readonly name: string;
    readonly arguments: unknown;
}
/**
 * Pre-execute decision for one call: `ask` routes the op through the approval
 * seam (per `config.approval`), `pass` defers to the next listener.
 */
export declare function approvalGateDecision(config: Config, call: GateCall): {
    kind: 'ask';
    key: string;
} | {
    kind: 'pass';
};
/**
 * Monotonic guard reason: denies any `tmux_kill` whose `confirm` is not
 * literally `true`. Returns `undefined` to leave every other call unchanged.
 */
export declare function killConfirmGuardReason(call: GateCall): string | undefined;
/** Install the kill gate on a context; returns the exact disposer. */
export declare function applyKillGate(ctx: Context, config: Config): () => void;
//# sourceMappingURL=gate.d.ts.map
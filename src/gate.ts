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
import { opKey, qualifierOf, requiresApproval } from './safety.ts';

/** The shape the gate needs from a pending call. */
export interface GateCall {
  readonly name: string;
  readonly arguments: unknown;
}

/**
 * Pre-execute decision for one call: `ask` routes the op through the approval
 * seam (per `config.approval`), `pass` defers to the next listener.
 */
export function approvalGateDecision(config: Config, call: GateCall): { kind: 'ask'; key: string } | { kind: 'pass' } {
  const key = opKey(call.name, qualifierOf(call.name, call.arguments));
  if (requiresApproval(config.approval, key)) {
    return { kind: 'ask', key };
  }
  return { kind: 'pass' };
}

/**
 * Monotonic guard reason: denies any `tmux_kill` whose `confirm` is not
 * literally `true`. Returns `undefined` to leave every other call unchanged.
 */
export function killConfirmGuardReason(call: GateCall): string | undefined {
  if (call.name !== 'tmux_kill') return undefined;
  const confirm =
    call.arguments !== null && typeof call.arguments === 'object'
      ? (call.arguments as Record<string, unknown>).confirm
      : undefined;
  if (confirm !== true) {
    return 'tmux_kill requires confirm: true — destructive tmux ops need an explicit confirm flag, and this denial cannot be undone by later listeners';
  }
  return undefined;
}

/** Install the kill gate on a context; returns the exact disposer. */
export function applyKillGate(ctx: Context, config: Config): () => void {
  const offPreExecute = ctx.on('tools/pre-execute', async (exec, next) => {
    const decision = approvalGateDecision(config, exec);
    if (decision.kind === 'ask') {
      return {
        kind: 'ask',
        reason: `dsh-tmuxctl routes "${decision.key}" through approval (listed in config.approval); without an approval channel this op is denied`,
      };
    }
    return next();
  });

  const offGuard = ctx.tools.guard((execution) => killConfirmGuardReason(execution));

  return () => {
    offPreExecute();
    offGuard();
  };
}

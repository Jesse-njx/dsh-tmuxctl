import { opKey, qualifierOf, requiresApproval } from "./safety.js";
/**
 * Pre-execute decision for one call: `ask` routes the op through the approval
 * seam (per `config.approval`), `pass` defers to the next listener.
 */
export function approvalGateDecision(config, call) {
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
export function killConfirmGuardReason(call) {
    if (call.name !== 'tmux_kill')
        return undefined;
    const confirm = call.arguments !== null && typeof call.arguments === 'object'
        ? call.arguments.confirm
        : undefined;
    if (confirm !== true) {
        return 'tmux_kill requires confirm: true — destructive tmux ops need an explicit confirm flag, and this denial cannot be undone by later listeners';
    }
    return undefined;
}
/** Install the kill gate on a context; returns the exact disposer. */
export function applyKillGate(ctx, config) {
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
//# sourceMappingURL=gate.js.map
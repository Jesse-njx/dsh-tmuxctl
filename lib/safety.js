/**
 * The safety-by-default policy layer: target validation, the created-by-us
 * pane set, and the approval glob matcher that routes destructive ops.
 *
 * Three hard rules, enforced here and re-enforced through the pre-execute
 * waterfall / monotonic guard registered in `apply`:
 *
 * 1. Never touch a pane we did not create without an explicit named target.
 * 2. Destructive ops require `confirm: true` AND (per config) route through
 *    the approval seam; absence fails closed.
 * 3. Never send free-form text as tmux commands — `send-keys` always uses
 *    `-l -- <text>` so model text can never be reinterpreted as a key-name
 *    or command.
 *
 * @module dsh-tmuxctl/safety
 */
/** Targets are validated against this pattern before interpolation. */
export const TARGET_PATTERN = /^[%A-Za-z0-9_.:-]+$/;
/** Error thrown for a target that fails validation. */
export class TargetError extends Error {
    constructor(message) {
        super(message);
        this.name = 'TargetError';
    }
}
/** Validate a caller-supplied target; throws {@link TargetError} when invalid. */
export function validateTarget(target, label = 'target') {
    if (typeof target !== 'string') {
        throw new TargetError(`${label} must be a string (got ${typeof target})`);
    }
    const value = target.trim();
    if (value === '') {
        throw new TargetError(`${label} must not be blank`);
    }
    if (!TARGET_PATTERN.test(value)) {
        throw new TargetError(`${label} "${value}" contains unsupported characters — expected a tmux address like "session", "session:0", "session:0.1", or "%1"`);
    }
    return value;
}
/**
 * The in-memory set of panes this plugin created in this process, keyed by
 * `%paneId`. tmux (not the harness) owns the panes themselves; this set only
 * remembers which panes are "ours" so permissive configs can fall back to
 * them and `tmux_list` can flag them.
 */
export class CreatedByUs {
    ids = new Set();
    order = [];
    /** Record a freshly created pane. */
    add(paneId) {
        if (!this.ids.has(paneId)) {
            this.ids.add(paneId);
            this.order.push(paneId);
        }
    }
    /** Forget a pane (pane-gone, explicit forget, …). */
    delete(paneId) {
        this.ids.delete(paneId);
        this.order = this.order.filter((id) => id !== paneId);
    }
    has(paneId) {
        return this.ids.has(paneId);
    }
    /** The most recently created pane, or undefined when we created none. */
    latest() {
        return this.order[this.order.length - 1];
    }
    /** All created pane ids, creation order. */
    all() {
        return [...this.order];
    }
}
/**
 * Resolve the effective target for a pane-acting call.
 *
 * - Non-blank target → validated and returned.
 * - Blank target with `requireExplicitTarget` → error (never guess).
 * - Blank target in permissive mode → the most recent created-by-us pane,
 *   or an error when we have created none (still never a foreign pane).
 */
export function resolveTarget(input) {
    const label = input.label ?? 'target';
    if (typeof input.target === 'string' && input.target.trim() !== '') {
        return validateTarget(input.target, label);
    }
    if (input.requireExplicitTarget) {
        throw new TargetError(`${label} is required — dsh-tmuxctl never acts on a pane without an explicit named target`);
    }
    const latest = input.created.latest();
    if (latest === undefined) {
        throw new TargetError(`${label} is blank and this plugin has not created any pane in this process to fall back to`);
    }
    return latest;
}
/**
 * Derive the domain op key for approval matching. Patterns in `config.approval`
 * are matched against these, e.g. `kill-server`, `kill-session`, `send-keys:%1`.
 */
export function opKey(toolName, qualifier) {
    switch (toolName) {
        case 'tmux_kill':
            return `kill-${qualifier ?? 'server'}`;
        case 'tmux_send_keys':
            return `send-keys:${qualifier ?? '*'}`;
        default:
            return toolName;
    }
}
/** Derive the approval qualifier from one call's parsed arguments. */
export function qualifierOf(toolName, args) {
    if (args === null || typeof args !== 'object')
        return undefined;
    const record = args;
    switch (toolName) {
        case 'tmux_kill':
            return typeof record.scope === 'string' ? record.scope : undefined;
        case 'tmux_send_keys':
            return typeof record.target === 'string' ? record.target : undefined;
        default:
            return undefined;
    }
}
/**
 * Match one op key against one config glob. `*` matches any run of characters
 * within a segment; a pattern without a qualifier matches only keys without
 * one (so `send-keys` does not match `send-keys:%1`, but `send-keys:*` does).
 */
export function globMatches(pattern, key) {
    const regex = new RegExp(`^${pattern
        .split('')
        .map((ch) => (ch === '*' ? '.*' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
        .join('')}$`);
    return regex.test(key);
}
/** Whether any configured approval pattern matches this call's op key. */
export function requiresApproval(patterns, key) {
    return patterns.some((pattern) => globMatches(pattern, key));
}
//# sourceMappingURL=safety.js.map
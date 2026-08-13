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
export declare const TARGET_PATTERN: RegExp;
/** A target address: `session`, `session:window`, `session:window.pane`, or `%paneId`. */
export type Target = string;
/** Error thrown for a target that fails validation. */
export declare class TargetError extends Error {
    constructor(message: string);
}
/** Validate a caller-supplied target; throws {@link TargetError} when invalid. */
export declare function validateTarget(target: unknown, label?: string): Target;
/**
 * The in-memory set of panes this plugin created in this process, keyed by
 * `%paneId`. tmux (not the harness) owns the panes themselves; this set only
 * remembers which panes are "ours" so permissive configs can fall back to
 * them and `tmux_list` can flag them.
 */
export declare class CreatedByUs {
    private readonly ids;
    private order;
    /** Record a freshly created pane. */
    add(paneId: string): void;
    /** Forget a pane (pane-gone, explicit forget, …). */
    delete(paneId: string): void;
    has(paneId: string): boolean;
    /** The most recently created pane, or undefined when we created none. */
    latest(): string | undefined;
    /** All created pane ids, creation order. */
    all(): readonly string[];
}
/**
 * Resolve the effective target for a pane-acting call.
 *
 * - Non-blank target → validated and returned.
 * - Blank target with `requireExplicitTarget` → error (never guess).
 * - Blank target in permissive mode → the most recent created-by-us pane,
 *   or an error when we have created none (still never a foreign pane).
 */
export declare function resolveTarget(input: {
    target: unknown;
    requireExplicitTarget: boolean;
    created: CreatedByUs;
    label?: string;
}): Target;
/**
 * Derive the domain op key for approval matching. Patterns in `config.approval`
 * are matched against these, e.g. `kill-server`, `kill-session`, `send-keys:%1`.
 */
export declare function opKey(toolName: string, qualifier: string | undefined): string;
/** Derive the approval qualifier from one call's parsed arguments. */
export declare function qualifierOf(toolName: string, args: unknown): string | undefined;
/**
 * Match one op key against one config glob. `*` matches any run of characters
 * within a segment; a pattern without a qualifier matches only keys without
 * one (so `send-keys` does not match `send-keys:%1`, but `send-keys:*` does).
 */
export declare function globMatches(pattern: string, key: string): boolean;
/** Whether any configured approval pattern matches this call's op key. */
export declare function requiresApproval(patterns: readonly string[], key: string): boolean;
//# sourceMappingURL=safety.d.ts.map
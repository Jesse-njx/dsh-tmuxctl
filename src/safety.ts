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

/** A target address: `session`, `session:window`, `session:window.pane`, or `%paneId`. */
export type Target = string;

/** Error thrown for a target that fails validation. */
export class TargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TargetError';
  }
}

/** Validate a caller-supplied target; throws {@link TargetError} when invalid. */
export function validateTarget(target: unknown, label = 'target'): Target {
  if (typeof target !== 'string') {
    throw new TargetError(`${label} must be a string (got ${typeof target})`);
  }
  const value = target.trim();
  if (value === '') {
    throw new TargetError(`${label} must not be blank`);
  }
  if (!TARGET_PATTERN.test(value)) {
    throw new TargetError(
      `${label} "${value}" contains unsupported characters — expected a tmux address like "session", "session:0", "session:0.1", or "%1"`,
    );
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
  private readonly ids = new Set<string>();
  private order: string[] = [];

  /** Record a freshly created pane. */
  add(paneId: string): void {
    if (!this.ids.has(paneId)) {
      this.ids.add(paneId);
      this.order.push(paneId);
    }
  }

  /** Forget a pane (pane-gone, explicit forget, …). */
  delete(paneId: string): void {
    this.ids.delete(paneId);
    this.order = this.order.filter((id) => id !== paneId);
  }

  has(paneId: string): boolean {
    return this.ids.has(paneId);
  }

  /** The most recently created pane, or undefined when we created none. */
  latest(): string | undefined {
    return this.order[this.order.length - 1];
  }

  /** All created pane ids, creation order. */
  all(): readonly string[] {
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
export function resolveTarget(input: {
  target: unknown;
  requireExplicitTarget: boolean;
  created: CreatedByUs;
  label?: string;
}): Target {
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
export function opKey(toolName: string, qualifier: string | undefined): string {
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
export function qualifierOf(toolName: string, args: unknown): string | undefined {
  if (args === null || typeof args !== 'object') return undefined;
  const record = args as Record<string, unknown>;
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
export function globMatches(pattern: string, key: string): boolean {
  const regex = new RegExp(
    `^${pattern
      .split('')
      .map((ch) => (ch === '*' ? '.*' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
      .join('')}$`,
  );
  return regex.test(key);
}

/** Whether any configured approval pattern matches this call's op key. */
export function requiresApproval(patterns: readonly string[], key: string): boolean {
  return patterns.some((pattern) => globMatches(pattern, key));
}

/**
 * The Back path for screens that switch views in place (the installed
 * Academia app): the same rule as the site's Back path. Back retraces the
 * views the learner opened, a loop (a tab, a quick switch, going back to a
 * view by its own button) is erased, and it always ends at the home view.
 */
export function pushView<V>(trail: V[], next: V, keyOf: (v: V) => string): V[] {
  const key = keyOf(next);
  const top = trail[trail.length - 1];
  if (top !== undefined && keyOf(top) === key) return top === next ? trail : [...trail.slice(0, -1), next];
  const seen = trail.findIndex((v) => keyOf(v) === key);
  if (seen >= 0) return [...trail.slice(0, seen), next];
  return [...trail, next];
}

/** One press of Back. `parentOf` is used when the view was reached with no path behind it. */
export function popView<V>(trail: V[], parentOf: (v: V) => V | null): V[] {
  if (trail.length > 1) return trail.slice(0, -1);
  const top = trail[0];
  const up = top === undefined ? null : parentOf(top);
  return up ? [up] : trail;
}

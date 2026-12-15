/**
 * Merges sets of props so that a handler named in more than one set runs
 * every one of them, in order, instead of the last spread replacing the rest.
 *
 * For an element that takes the same events from two places: a launcher host
 * row has both the status-bar hint (useHint) and the details card
 * (useDetailCard) on its pointer and focus events, and spreading one after
 * the other silently switched the first off. Anything that is not a function
 * is taken from the last set that has it.
 */
export function chainHandlers(
  ...sets: Record<string, unknown>[]
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const set of sets) {
    for (const [key, value] of Object.entries(set)) {
      const prev = out[key];
      if (typeof prev === "function" && typeof value === "function") {
        out[key] = (...args: unknown[]) => {
          prev(...args);
          value(...args);
        };
      } else {
        out[key] = value;
      }
    }
  }
  return out;
}

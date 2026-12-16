/**
 * The text filter on a long section of the Terminals "+" launcher. Pure, so it
 * can be checked in plain Node (scripts/terminals-test); the box itself is in
 * pages/terminals/LauncherFilter.
 *
 * **A section gets the box once it holds more than {@link FILTER_MIN_ITEMS}.**
 * Ten rows still fit on screen and read at a glance; past that you are
 * scrolling to find a name you already know.
 *
 * **Every word has to match, in any order, anywhere in the row's details.**
 * The details are more than the name: a profile's folder and startup command,
 * a host's address and tag, what a template opens. So "prod 22" finds the
 * host on port 22 whose name says prod, and "npm" finds every profile that
 * starts with an npm command. Case is ignored.
 */

/** A section shows the filter box when it has more than this many rows. */
export const FILTER_MIN_ITEMS = 10;

/** The words of a query, lower-cased, empty ones dropped. */
export function queryWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Whether every word of `query` appears somewhere in `fields`. An empty
 * query matches everything. */
export function matchesQuery(
  query: string,
  fields: readonly (string | number | null | undefined)[],
): boolean {
  const words = queryWords(query);
  if (words.length === 0) return true;
  const haystack = fields
    .filter((f) => f !== null && f !== undefined && f !== "")
    .join("\n")
    .toLowerCase();
  return words.every((w) => haystack.includes(w));
}

/** The items whose fields match `query`, in their own order. */
export function filterItems<T>(
  items: readonly T[],
  query: string,
  fields: (item: T) => readonly (string | number | null | undefined)[],
): T[] {
  if (queryWords(query).length === 0) return [...items];
  return items.filter((item) => matchesQuery(query, fields(item)));
}

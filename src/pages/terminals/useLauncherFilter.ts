import { useState } from "react";

import { FILTER_MIN_ITEMS, filterItems } from "@/lib/launcherFilter";
import { useAdvancedSearch } from "@/lib/launcherSearchMode";

/**
 * A launcher section's filter: the query, the rows that match it, and whether
 * the box is shown at all (only past {@link FILTER_MIN_ITEMS} rows; see
 * lib/launcherFilter). Held by the section, so it goes when the menu closes
 * and the next open starts with every row showing.
 *
 * A list that drops back to ten or fewer while a query is typed shows every
 * row again: the box has gone, and a filter you cannot see must not be hiding
 * anything.
 *
 * `name` is the text the row shows; `details` is what else advanced search
 * looks in (lib/launcherSearchMode). Off, only the name is matched.
 */
export function useLauncherFilter<T>(
  items: readonly T[],
  name: (item: T) => string,
  details: (item: T) => readonly (string | number | null | undefined)[],
) {
  const [query, setQuery] = useState("");
  const [advanced, setAdvanced] = useAdvancedSearch();
  const enabled = items.length > FILTER_MIN_ITEMS;
  const effective = enabled ? query : "";
  const shown = filterItems(items, effective, (item) =>
    advanced ? [name(item), ...details(item)] : [name(item)],
  );
  return {
    query,
    setQuery,
    /** Whether the details are searched as well as the names. */
    advanced,
    setAdvanced,
    /** Whether the section draws the box. */
    enabled,
    /** Whether rows are being hidden by it. */
    active: effective.trim() !== "",
    shown,
  };
}

/** The ring that marks the row Enter will open. */
export const TOP_MATCH_CLASS = "ring-1 ring-inset ring-primary/50";

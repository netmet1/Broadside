import type { KeyboardEvent } from "react";
import { SearchIcon, XIcon } from "lucide-react";

import { useHint } from "@/lib/status";

/**
 * The filter box under a long section's header. Typing narrows the list on
 * every word; Enter opens the top match (drawn with a ring, so it is not a
 * surprise); Escape clears the box first and closes the menu only once it is
 * empty.
 */
export function LauncherFilterBox({
  query,
  onQuery,
  shownCount,
  totalCount,
  noun,
  onEnter,
}: {
  query: string;
  onQuery: (q: string) => void;
  shownCount: number;
  totalCount: number;
  /** What the section lists, plural: "profiles", "hosts". */
  noun: string;
  /** Opens the top match. */
  onEnter?: () => void;
}) {
  const hint = useHint();
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && query !== "") {
      // The menu closes on Escape from a listener on the window; a box with
      // something in it takes this one for itself.
      e.stopPropagation();
      onQuery("");
    } else if (e.key === "Enter" && query.trim() !== "" && shownCount > 0) {
      e.preventDefault();
      onEnter?.();
    }
  };
  return (
    <div className="mx-1.5 mb-1 flex shrink-0 items-center gap-1 rounded-md border border-input bg-background px-1.5 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/40">
      <SearchIcon className="h-3 w-3 shrink-0 text-muted-foreground" />
      <input
        type="text"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={`Filter ${totalCount} ${noun}`}
        aria-label={`Filter the ${noun}`}
        spellCheck={false}
        autoComplete="off"
        {...hint(
          `Type to narrow the ${noun}: every word must match, in the name or the details. Enter opens the top match; Escape clears`,
        )}
        className="min-w-0 flex-1 bg-transparent py-0.5 text-xs outline-none placeholder:text-muted-foreground/70"
      />
      {query.trim() !== "" && (
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
          {shownCount}/{totalCount}
        </span>
      )}
      {query !== "" && (
        <button
          type="button"
          onClick={() => onQuery("")}
          aria-label="Clear the filter"
          className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <XIcon className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

/** What a filtered section says when nothing matches. */
export function NoMatches({ noun }: { noun: string }) {
  return (
    <p className="px-2 py-1 text-xs text-muted-foreground">
      No {noun} match. Escape clears the filter.
    </p>
  );
}

import type { KeyboardEvent } from "react";
import { SearchIcon, TextSearchIcon, XIcon } from "lucide-react";

import { useHint } from "@/lib/status";
import { cn } from "@/lib/utils";

/**
 * The filter box under a long section's header. Typing narrows the list on
 * every word; Enter opens the top match (drawn with a ring, so it is not a
 * surprise); Escape clears the box first and closes the menu only once it is
 * empty.
 *
 * The button at its right end is advanced search (lib/launcherSearchMode):
 * off, only names are matched; on, the details too. One setting for every
 * box, also in Settings > Appearance.
 *
 * Focus looks like the broadcast rail's "Find by label" box: the border turns
 * a little brighter, nothing more. The input is marked `data-own-focus` so the
 * Terminals controls' loud keyboard ring (index.css) leaves it alone: a text
 * box is always `:focus-visible`, even after a click, so that ring drew a
 * hard white square round it on every click.
 */
export function LauncherFilterBox({
  query,
  onQuery,
  shownCount,
  totalCount,
  noun,
  onEnter,
  advanced,
  onAdvanced,
  details,
}: {
  query: string;
  onQuery: (q: string) => void;
  shownCount: number;
  totalCount: number;
  /** What the section lists, plural: "profiles", "hosts". */
  noun: string;
  /** Opens the top match. */
  onEnter?: () => void;
  /** Whether advanced search is on: the details count as well as names. */
  advanced: boolean;
  onAdvanced: (on: boolean) => void;
  /** What advanced search adds for this section, for the hint:
   * "each host's address, tag, Linux flavor and notes". */
  details: string;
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
    <div className="mx-1.5 mb-1 flex shrink-0 items-center gap-1 rounded-md border border-input bg-background pl-1.5 pr-0.5 focus-within:border-ring">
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
        data-own-focus=""
        {...hint(
          advanced
            ? `Type to narrow the ${noun}: every word must match, in the name or in ${details}. Enter opens the top match; Escape clears`
            : `Type to narrow the ${noun} by name: every word must match. Enter opens the top match; Escape clears`,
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
      <button
        type="button"
        onClick={() => onAdvanced(!advanced)}
        aria-pressed={advanced}
        aria-label="Advanced search"
        {...hint(
          advanced
            ? `Advanced search is on: ${details} count too. Click to match names only`
            : `Advanced search is off: only names are matched. Click to search ${details} too`,
        )}
        className={cn(
          "shrink-0 rounded p-0.5 transition-colors",
          // On is blue, not the theme's primary: primary is plain grey in
          // both themes, and a grey tint on a 12px icon read as no change.
          advanced
            ? "bg-sky-500/20 text-sky-600 ring-1 ring-sky-500/50 hover:bg-sky-500/30 dark:text-sky-400"
            : "text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
      >
        <TextSearchIcon className="h-3 w-3" />
      </button>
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

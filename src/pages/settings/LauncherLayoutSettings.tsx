import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  MAX_LAUNCHER_COLUMNS,
  MIN_LAUNCHER_COLUMNS,
} from "@/lib/launcherColumns";
import {
  LAUNCHER_LAYOUT_EVENT,
  SECTION_HEIGHTS_EVENT,
  hasLauncherLayoutChanges,
  loadColumnCount,
  resetLauncherLayout,
  setLauncherColumnCount,
} from "@/lib/launcherSections";
import { useAdvancedSearch } from "@/lib/launcherSearchMode";
import { useHint } from "@/lib/status";

const COUNTS = Array.from(
  { length: MAX_LAUNCHER_COLUMNS - MIN_LAUNCHER_COLUMNS + 1 },
  (_, i) => MIN_LAUNCHER_COLUMNS + i,
);

/** Settings > Appearance: how many columns the Terminals + menu may use,
 * putting every section back in its default column at its own height, and
 * advanced search in its filter boxes (the same setting as the button in each
 * box, lib/launcherSearchMode). */
export function LauncherLayoutSettings() {
  const hint = useHint();
  const [advanced, setAdvanced] = useAdvancedSearch();
  const [count, setCount] = useState(loadColumnCount);
  const [changed, setChanged] = useState(hasLauncherLayoutChanges);
  useEffect(() => {
    const read = () => {
      setCount(loadColumnCount());
      setChanged(hasLauncherLayoutChanges());
    };
    window.addEventListener(SECTION_HEIGHTS_EVENT, read);
    window.addEventListener(LAUNCHER_LAYOUT_EVENT, read);
    return () => {
      window.removeEventListener(SECTION_HEIGHTS_EVENT, read);
      window.removeEventListener(LAUNCHER_LAYOUT_EVENT, read);
    };
  }, []);
  return (
    <div className="grid gap-1.5">
      <Label>Launcher layout</Label>
      <p className="text-xs text-muted-foreground">
        How many columns the Terminals + menu may use. Drag a section by the
        grip on its heading to move it, into another column too, and drag its
        bottom edge to make it taller or shorter. Columns with nothing in them
        are not shown, and a window too narrow for them shows fewer. All of it
        is kept across restarts.
      </p>
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <div
          role="radiogroup"
          aria-label="Columns in the launcher"
          className="flex items-center gap-1"
        >
          <span className="mr-1 text-sm">Columns</span>
          {COUNTS.map((n) => (
            <Button
              key={n}
              type="button"
              role="radio"
              aria-checked={count === n}
              variant={count === n ? "default" : "outline"}
              size="sm"
              className="w-8"
              onClick={() => setLauncherColumnCount(n)}
              {...hint(
                n === 1
                  ? "One column: the + menu as a single list"
                  : `Up to ${n} columns side by side in the + menu`,
              )}
            >
              {n}
            </Button>
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!changed}
          onClick={resetLauncherLayout}
          {...hint(
            changed
              ? "Put every section of the + menu back in its default column, at its own height"
              : "Every section of the + menu is already in its default place and size",
          )}
        >
          Reset launcher layout
        </Button>
      </div>
      <label
        className="flex max-w-md cursor-pointer items-start gap-2 pt-2 text-sm"
        {...hint(
          advanced
            ? "On: the filter boxes in the + menu match names and details"
            : "Off: the filter boxes in the + menu match names only",
        )}
      >
        <input
          type="checkbox"
          className="mt-0.5 accent-primary"
          checked={advanced}
          onChange={(e) => setAdvanced(e.target.checked)}
        />
        <span>
          <span className="font-medium">Advanced search in the filter boxes</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Off (the default), a filter box matches names only. On, it also
            matches the details: a profile&apos;s folder and startup command, a
            host&apos;s address, tag and notes, the sessions a template opens.
            The button at the right end of every filter box turns it on and
            off too.
          </span>
        </span>
      </label>
    </div>
  );
}

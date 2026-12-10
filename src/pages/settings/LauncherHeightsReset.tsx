import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  SECTION_HEIGHTS_EVENT,
  hasSectionHeights,
  resetSectionHeights,
} from "@/lib/launcherSections";
import { useHint } from "@/lib/status";

/** Settings > Appearance: put every + launcher section back to its own
 * height. Greyed while none has been dragged. */
export function LauncherHeightsReset() {
  const hint = useHint();
  const [any, setAny] = useState(hasSectionHeights);
  useEffect(() => {
    const read = () => setAny(hasSectionHeights());
    window.addEventListener(SECTION_HEIGHTS_EVENT, read);
    return () => window.removeEventListener(SECTION_HEIGHTS_EVENT, read);
  }, []);
  return (
    <div className="grid gap-1.5">
      <Label>Section heights in the launcher</Label>
      <p className="text-xs text-muted-foreground">
        Drag the bottom edge of a section in the Terminals + menu to make it
        taller or shorter. The heights are kept across restarts.
      </p>
      <div className="pt-1">
        <Button
          variant="outline"
          size="sm"
          disabled={!any}
          onClick={resetSectionHeights}
          {...hint(
            any
              ? "Give every section of the + menu back its own height"
              : "No section of the + menu has been resized",
          )}
        >
          Reset section heights
        </Button>
      </div>
    </div>
  );
}

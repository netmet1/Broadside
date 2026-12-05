import { useState } from "react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";

import { GridFields } from "@/components/GridControls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseField, useGridFields } from "@/lib/gridFields";
import { useHint } from "@/lib/status";
import { SectionHeading } from "@/pages/settings/shared";
import {
  GRID_COLS_MAX,
  GRID_COLS_MIN,
  GRID_ITEM_COLS_MAX,
  GRID_ITEM_COLS_MIN,
  GRID_ITEM_ROWS_MAX,
  GRID_ITEM_ROWS_MIN,
  GRID_MIN_HEIGHT_MAX,
  GRID_MIN_HEIGHT_MIN,
  GRID_MIN_WIDTH_MAX,
  GRID_MIN_WIDTH_MIN,
  loadGridFitRows,
  loadGridMinHeight,
  loadGridMinWidth,
  loadGridSeeds,
  resetGridSeeds,
  saveGridSeedCols,
  saveGridSeedItemCols,
  saveGridFitRows,
  saveGridMinHeight,
  saveGridMinWidth,
  saveGridSeedItemRows,
} from "@/lib/gridPrefs";

/**
 * Settings -> Grid, in two parts. **Starting layout**: how many tiles sit
 * across and each tile's size in characters (columns x rows), where a grid
 * nobody has dragged starts. Each field is either "auto" (fit to the window)
 * or a number. **Resizing**: the limits and behaviour of a drag in the grid.
 * localStorage UI prefs, applied as they are written, so there is no Save
 * button.
 *
 * The four starting-layout fields live in `components/GridControls`, because
 * the Templates editor offers the same four in a popover beside the preview
 * they lay out. What is only here is the Resizing part, which is about
 * dragging in the grid, and the Advanced defaults.
 */
export function GridSection({ id }: { id: string }) {
  const f = useGridFields();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [minWidth, setMinWidth] = useState(loadGridMinWidth);
  const [minHeight, setMinHeight] = useState(loadGridMinHeight);
  const [fitRows, setFitRows] = useState(loadGridFitRows);
  const hint = useHint();

  return (
    <section id={id} className="space-y-4">
      <SectionHeading
        title="Grid"
        hint="How the Terminals grid starts out, and how dragging in it behaves. Auto keeps the fit-to-window layout."
      />
      <div className="grid max-w-md gap-4">
        <div>
          <h3 className="text-sm font-semibold">Starting layout</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            How a grid opens. Dragging a tile or a line in the grid changes
            that workspace only, and View &gt; Reset grid comes back here. One
            terminal always fills the grid and two always split it, whatever
            these say. The Templates editor's preview uses the same four.
          </p>
        </div>
        <GridFields f={f} />
        <div className="border-t border-border/50 pt-3">
          <h3 className="text-sm font-semibold">Resizing</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            What a drag in the grid can do. With View &gt; Resize tiles together
            ticked, dragging a tile's edge sizes every tile; unticked, you drag
            the lines between tiles, and a tile's corner sizes that tile alone.
          </p>
        </div>
        <div {...hint(
          "Drag the line between two tiles so the right one would be this narrow, and it moves down to the next row instead",
        )}>
          <SeedField
            label="Minimum tile width"
            unit="% of the grid"
            min={GRID_MIN_WIDTH_MIN}
            max={GRID_MIN_WIDTH_MAX}
            value={minWidth}
            onCommit={(v) => {
              setMinWidth(v);
              saveGridMinWidth(v);
            }}
          />
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            Dragging the line between two tiles stops a tile on the right this
            narrow: it moves down to the next row, and the tile on the left
            keeps the width you gave it. Default 15.
          </p>
        </div>
        <div
          {...hint(
            "The shortest the grid makes a tile before it scrolls instead of squeezing more tiles in",
          )}
        >
          <SeedField
            label="Minimum tile height"
            unit="lines"
            min={GRID_MIN_HEIGHT_MIN}
            max={GRID_MIN_HEIGHT_MAX}
            value={minHeight}
            onCommit={(v) => {
              setMinHeight(v);
              saveGridMinHeight(v);
            }}
          />
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            Tiles share the window's height while they fit. Once that would
            make them shorter than this, they stay this tall and the grid
            scrolls. A tile you drag shorter can go below it. Default 13.
          </p>
        </div>
        <label
          className="flex max-w-md cursor-pointer items-start gap-2 text-sm"
          {...hint(
            fitRows
              ? "On: dragging the line between two rows gives one the height the other loses, and the grid always fits the window"
              : "Off: dragging a row's edge sets that row's height, the rows below move, and the grid scrolls when they do not fit",
          )}
        >
          <input
            type="checkbox"
            className="mt-0.5 accent-primary"
            checked={fitRows}
            onChange={(e) => {
              setFitRows(e.target.checked);
              saveGridFitRows(e.target.checked);
            }}
          />
          <span>
            <span className="font-medium">Fit rows to the window</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              Off (the default), dragging a row's edge makes that row taller or
              shorter and moves the rows below it; when they no longer fit, the
              grid scrolls and no other tile gets shorter. On, the rows always
              fit the window: dragging the line between two rows gives one the
              height the other loses.
            </span>
          </span>
        </label>
        <div className="border-t border-border/50 pt-3">
          <button
            type="button"
            onClick={() => setAdvancedOpen((o) => !o)}
            className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
            aria-expanded={advancedOpen}
            {...hint(
              "The number each field above lands on the moment its Auto box is unchecked",
            )}
          >
            {advancedOpen ? (
              <ChevronDownIcon className="h-4 w-4 shrink-0" />
            ) : (
              <ChevronRightIcon className="h-4 w-4 shrink-0" />
            )}
            Advanced
          </button>
          {advancedOpen && (
            <div className="mt-3 space-y-4">
              <p className="max-w-md text-xs text-muted-foreground">
                Columns across, Item width and Item height each start at one of
                these numbers the moment their own Auto box above is unchecked.
                Change them to make unchecking Auto land on your own numbers
                instead of the factory 3 columns / 80x24 (the classic terminal
                size).
              </p>
              <SeedField
                label="Columns across, default"
                unit="tiles"
                min={GRID_COLS_MIN}
                max={GRID_COLS_MAX}
                value={f.seeds.cols}
                onCommit={(v) => {
                  f.setSeeds((s) => ({ ...s, cols: v }));
                  saveGridSeedCols(v);
                }}
              />
              <SeedField
                label="Item width, default"
                unit="columns"
                min={GRID_ITEM_COLS_MIN}
                max={GRID_ITEM_COLS_MAX}
                value={f.seeds.itemCols}
                onCommit={(v) => {
                  f.setSeeds((s) => ({ ...s, itemCols: v }));
                  saveGridSeedItemCols(v);
                }}
              />
              <SeedField
                label="Item height, default"
                unit="rows"
                min={GRID_ITEM_ROWS_MIN}
                max={GRID_ITEM_ROWS_MAX}
                value={f.seeds.itemRows}
                onCommit={(v) => {
                  f.setSeeds((s) => ({ ...s, itemRows: v }));
                  saveGridSeedItemRows(v);
                }}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  resetGridSeeds();
                  f.setSeeds(loadGridSeeds());
                }}
                {...hint(
                  "Reset just the three defaults above, back to 3 columns / 80x24. Does not touch Columns across, Item width or Item height themselves.",
                )}
              >
                Reset defaults
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** An Advanced field: always a pinned number (no Auto toggle), edited as free
 * text so a value mid-edit (or briefly out of range) doesn't fight the input,
 * same invalid-border treatment as GridField. */
function SeedField({
  label,
  unit,
  min,
  max,
  value,
  onCommit,
}: {
  label: string;
  unit: string;
  min: number;
  max: number;
  value: number;
  onCommit: (v: number) => void;
}) {
  const [text, setText] = useState(String(value));
  // Adjusted during render rather than in an effect (React's documented way to
  // reset state derived from a prop): an external change (the reload listener,
  // or the Reset button) has to overwrite whatever is mid-edit here, and a
  // render-phase update converges in the same pass rather than flashing the
  // stale text for a frame first.
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setText(String(value));
  }
  const invalid = parseField(text, min, max) === null;

  const onText = (t: string) => {
    setText(t);
    const parsed = parseField(t, min, max);
    if (parsed !== null) onCommit(parsed);
  };

  return (
    <div className="grid gap-1.5">
      <Label>{label}</Label>
      <div className="flex items-center gap-3">
        <Input
          type="number"
          inputMode="numeric"
          value={text}
          min={min}
          max={max}
          onChange={(e) => onText(e.target.value)}
          aria-label={label}
          className={`w-28 font-mono text-sm ${invalid ? "border-destructive" : ""}`}
        />
        <span className="text-xs text-muted-foreground">{unit}</span>
        <span className="text-xs text-muted-foreground">
          {min}-{max}
        </span>
      </div>
    </div>
  );
}

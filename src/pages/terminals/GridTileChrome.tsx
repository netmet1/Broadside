import { flowPlace, flowPlaceBlank, type Flow } from "@/lib/gridShape";
import type { ResizeAxis } from "@/pages/terminals/useGridResize";
import type { SplitLine } from "@/pages/terminals/useGridSplitters";

/**
 * The grid's drag handles that sit on a tile, and the shading for the blank
 * space the tiles leave. The lines between tiles are SplitHandles.
 */

/**
 * Resize tiles together: the right edge, the bottom edge and the corner of a
 * tile, each of which sizes every tile in the grid. Invisible until hovered so
 * they don't clutter a wall of terminals.
 */
export function TogetherGrips({
  onBegin,
}: {
  onBegin: (e: React.MouseEvent, axis: ResizeAxis) => void;
}) {
  return (
    <>
      <div
        onMouseDown={(e) => onBegin(e, "x")}
        role="separator"
        aria-orientation="vertical"
        aria-label="Drag to set the width of every grid tile"
        title="Drag to set the width of every tile"
        data-resize-handle=""
        className="absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize hover:bg-primary/40"
      />
      <div
        onMouseDown={(e) => onBegin(e, "y")}
        role="separator"
        aria-orientation="horizontal"
        aria-label="Drag to set the height of every grid tile"
        title="Drag to set the height of every tile"
        data-resize-handle=""
        className="absolute inset-x-0 bottom-0 z-20 h-1.5 cursor-row-resize hover:bg-primary/40"
      />
      <div
        onMouseDown={(e) => onBegin(e, "both")}
        role="separator"
        aria-label="Drag to set the size of every grid tile"
        title="Drag to set the size of every tile"
        data-resize-handle=""
        className="absolute bottom-0 right-0 z-20 h-3 w-3 cursor-nwse-resize hover:bg-primary/50"
      />
    </>
  );
}

/**
 * Resize tiles together off: a grip in the tile's bottom-right corner that
 * sizes this tile alone. Narrower or shorter than its place in the row leaves
 * blank space beside or under it. A visible notch rather than a bare hover
 * area, since nothing else says a tile can be shorter than its row.
 */
export function CornerGrip({
  slot,
  onBegin,
}: {
  slot: number;
  onBegin: (e: React.MouseEvent, line: SplitLine) => void;
}) {
  const label =
    "Drag to set this tile's own width and height. What it leaves is blank space";
  return (
    <div
      onMouseDown={(e) => onBegin(e, { axis: "tile", slot })}
      role="separator"
      aria-label={label}
      title={label}
      data-resize-handle=""
      className="absolute bottom-0 right-0 z-20 h-3.5 w-3.5 cursor-nwse-resize rounded-tl-sm border-l border-t border-border/60 hover:bg-primary/50"
    />
  );
}

/**
 * Blank space, shaded so it reads as room the tiles have left rather than a
 * tile that failed to draw: at the end of each row that is not full, and
 * behind each tile shorter than its row (the tile covers the top of it).
 * Painted before the tiles (`order: -1`) and never in the way of a press,
 * which goes to the grid and its lines.
 */
export function GridBlanks({
  flow,
  shortSlots,
}: {
  flow: Flow;
  /** The slots of the tiles shorter than their row. */
  shortSlots: number[];
}) {
  const cls =
    "pointer-events-none rounded-md border border-dashed border-border/40 bg-foreground/[0.03]";
  return (
    <>
      {flow.blanks.map((b) => (
        <div
          key={`row-${b.row}`}
          aria-hidden
          className={cls}
          style={{ ...flowPlaceBlank(flow, b), order: -1 }}
        />
      ))}
      {shortSlots.map((slot) => (
        <div
          key={`tile-${slot}`}
          aria-hidden
          className={cls}
          style={{ ...flowPlace(flow, slot), order: -1 }}
        />
      ))}
    </>
  );
}

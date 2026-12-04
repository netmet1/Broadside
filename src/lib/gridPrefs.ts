/** Terminal grid layout preferences (Settings -> Grid). A UI pref in
 * localStorage, per-machine and view-only (no backend/DB), mirroring
 * hostColumns / localShellPrefs. Each value is either `null` (== "auto", keep
 * today's fit-to-viewport behavior) or a clamped integer.
 *
 *  - `cols`:     how many tiles sit across (auto = responsive 1 / lg:2).
 *  - `itemCols`: tile WIDTH in characters (columns).
 *  - `itemRows`: tile HEIGHT in characters (rows / lines).
 *
 * "Character" units are converted to pixels at render time from the current
 * terminal cell metrics (see terminalCell.ts). When every value is auto the grid
 * is exactly as it shipped; the moment any value is set, the grid switches to a
 * uniform settings-driven layout. */

import { GRID_MIN_TILE_ROWS, type TwoUpSplit } from "@/lib/gridShape";

const COLS_KEY = "terminal-grid-cols";
const ITEM_COLS_KEY = "terminal-grid-item-cols";
const ITEM_ROWS_KEY = "terminal-grid-item-rows";
const STRICT_KEY = "terminal-grid-strict";
const ROW_FILL_KEY = "terminal-grid-row-fill";
const MIN_WIDTH_KEY = "terminal-grid-min-width";
const MIN_HEIGHT_KEY = "terminal-grid-min-height";
const FIT_ROWS_KEY = "terminal-grid-fit-rows";
const SEED_COLS_KEY = "terminal-grid-seed-cols";
const SEED_ITEM_COLS_KEY = "terminal-grid-seed-item-cols";
const SEED_ITEM_ROWS_KEY = "terminal-grid-seed-item-rows";
/** What a drag last wrote into Item width / Item height with Strict off, so
 * unticking View > Resize tiles together can take back a size that came from a
 * drag and leave one that was typed. Any other write to the field drops it. */
const DRAGGED_ITEM_COLS_KEY = "terminal-grid-dragged-item-cols";
const DRAGGED_ITEM_ROWS_KEY = "terminal-grid-dragged-item-rows";

/** Fired on this window whenever any grid pref is written.
 *
 * The browser's own `storage` event only reaches *other* documents, so a write
 * made here is invisible to the rest of this one. Settings and Terminals both
 * hold their own copy of these values, and with strict mode off a drag in the
 * grid changes what Settings should be showing: this is how the other copy
 * finds out, rather than each screen re-reading on a timer or on focus. */
export const GRID_PREFS_EVENT = "broadside:grid-prefs";

function announce(): void {
  window.dispatchEvent(new Event(GRID_PREFS_EVENT));
}

/** Clamp bounds. Deliberately conservative: the max column count and the
 * character extents keep a fixed grid from being pathological, and the minimums
 * keep a tile usable. */
export const GRID_COLS_MIN = 1;
export const GRID_COLS_MAX = 12;
export const GRID_ITEM_COLS_MIN = 20;
export const GRID_ITEM_COLS_MAX = 400;
export const GRID_ITEM_ROWS_MIN = 4;
export const GRID_ITEM_ROWS_MAX = 200;

/** `null` on any field means "auto" (keep the default behavior for that axis). */
export type GridPrefs = {
  cols: number | null;
  itemCols: number | null;
  itemRows: number | null;
};

export const AUTO_GRID_PREFS: GridPrefs = {
  cols: null,
  itemCols: null,
  itemRows: null,
};

/** True when nothing is pinned; the grid should use the shipped fit-to-viewport
 * behavior (1 fills, 2-up split + flip, 3+ tile two-across and scroll). */
export function isAutoGrid(p: GridPrefs): boolean {
  return p.cols === null && p.itemCols === null && p.itemRows === null;
}

function clampOrNull(raw: string | null, min: number, max: number): number | null {
  if (raw === null) return null;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return null;
  return Math.min(Math.max(n, min), max);
}

export function loadGridPrefs(): GridPrefs {
  return {
    cols: clampOrNull(
      localStorage.getItem(COLS_KEY),
      GRID_COLS_MIN,
      GRID_COLS_MAX,
    ),
    itemCols: clampOrNull(
      localStorage.getItem(ITEM_COLS_KEY),
      GRID_ITEM_COLS_MIN,
      GRID_ITEM_COLS_MAX,
    ),
    itemRows: clampOrNull(
      localStorage.getItem(ITEM_ROWS_KEY),
      GRID_ITEM_ROWS_MIN,
      GRID_ITEM_ROWS_MAX,
    ),
  };
}

/** Persist one field. `null` clears it back to auto. Values are clamped so a
 * stored pref is always in range regardless of how it got there. */
export function saveGridCols(v: number | null): void {
  writeField(COLS_KEY, v, GRID_COLS_MIN, GRID_COLS_MAX);
}
export function saveGridItemCols(v: number | null): void {
  localStorage.removeItem(DRAGGED_ITEM_COLS_KEY);
  writeField(ITEM_COLS_KEY, v, GRID_ITEM_COLS_MIN, GRID_ITEM_COLS_MAX);
}
export function saveGridItemRows(v: number | null): void {
  localStorage.removeItem(DRAGGED_ITEM_ROWS_KEY);
  writeField(ITEM_ROWS_KEY, v, GRID_ITEM_ROWS_MIN, GRID_ITEM_ROWS_MAX);
}

/** The same two writes, from a tile drag in the Terminals grid (Strict off).
 * The value is also noted as dragged; see `forgetDraggedGridSize`. */
export function saveDraggedGridItemCols(v: number): void {
  const stored = writeField(ITEM_COLS_KEY, v, GRID_ITEM_COLS_MIN, GRID_ITEM_COLS_MAX);
  localStorage.setItem(DRAGGED_ITEM_COLS_KEY, stored ?? "");
}
export function saveDraggedGridItemRows(v: number): void {
  const stored = writeField(ITEM_ROWS_KEY, v, GRID_ITEM_ROWS_MIN, GRID_ITEM_ROWS_MAX);
  localStorage.setItem(DRAGGED_ITEM_ROWS_KEY, stored ?? "");
}

/**
 * Clear Item width and Item height where they still hold what a drag wrote,
 * and leave them where someone typed a value in Settings since. Called when
 * View > Resize tiles together is unticked: a size dragged with it ticked pins
 * the whole grid, which is what kept the lines between tiles from appearing.
 * Survives a restart, because with Strict off the dragged size does too.
 */
export function forgetDraggedGridSize(): void {
  let changed = false;
  for (const [key, mark] of [
    [ITEM_COLS_KEY, DRAGGED_ITEM_COLS_KEY],
    [ITEM_ROWS_KEY, DRAGGED_ITEM_ROWS_KEY],
  ] as const) {
    const dragged = localStorage.getItem(mark);
    if (dragged !== null && localStorage.getItem(key) === dragged) {
      localStorage.removeItem(key);
      changed = true;
    }
    localStorage.removeItem(mark);
  }
  if (changed) announce();
}

/** Writes one field and returns what was stored (null when cleared). */
function writeField(
  key: string,
  v: number | null,
  min: number,
  max: number,
): string | null {
  let stored: string | null = null;
  if (v === null) {
    localStorage.removeItem(key);
  } else {
    stored = String(Math.min(Math.max(Math.round(v), min), max));
    localStorage.setItem(key, stored);
  }
  announce();
  return stored;
}

/* ------------------------------------------------------------------ *
 * How the grid behaves, as opposed to what shape it is. Kept apart from
 * `GridPrefs` on purpose: `isAutoGrid` asks whether the *layout* is pinned, and
 * neither of these two is a layout dimension.
 * ------------------------------------------------------------------ */

/** What to do with a last row that isn't full: three tiles in two columns
 * leaves a tile-shaped hole, and this decides what fills it.
 *
 *  - `stretch`: the tiles on the short row widen to take the whole width.
 *  - `tall`:    when exactly one space is left, the tile above it grows down
 *               into the gap, giving a full-height tile in the last column.
 *  - `gaps`:    leave the hole. Every tile keeps the same shape.
 */
export type RowFill = "stretch" | "tall" | "gaps";

export const DEFAULT_ROW_FILL: RowFill = "stretch";

export function loadRowFill(): RowFill {
  const raw = localStorage.getItem(ROW_FILL_KEY);
  return raw === "tall" || raw === "gaps" || raw === "stretch"
    ? raw
    : DEFAULT_ROW_FILL;
}

export function saveRowFill(v: RowFill): void {
  localStorage.setItem(ROW_FILL_KEY, v);
  announce();
}

/** How narrow a tile may be dragged with the tiles unlocked, as a percentage
 * of the grid's width. Dragging the line between two tiles so the one on the
 * right would be at or under this moves it down to the next row instead, and
 * the tile on the left keeps the width it was given. */
export const GRID_MIN_WIDTH_MIN = 10;
export const GRID_MIN_WIDTH_MAX = 50;
export const DEFAULT_GRID_MIN_WIDTH = 15;

export function loadGridMinWidth(): number {
  return clampInt(
    localStorage.getItem(MIN_WIDTH_KEY),
    DEFAULT_GRID_MIN_WIDTH,
    GRID_MIN_WIDTH_MIN,
    GRID_MIN_WIDTH_MAX,
  );
}

export function saveGridMinWidth(v: number): void {
  writeSeed(MIN_WIDTH_KEY, v, GRID_MIN_WIDTH_MIN, GRID_MIN_WIDTH_MAX);
}

/** The shortest the grid makes a row on its own, in lines of the terminal
 * font. Rows share the pane's height while they fit; once that would make
 * them shorter than this, they stay this tall and the grid scrolls. A row you
 * drag can go shorter (see GRID_SPLIT_MIN_ROWS). */
export const GRID_MIN_HEIGHT_MIN = 6;
export const GRID_MIN_HEIGHT_MAX = 60;
export const DEFAULT_GRID_MIN_HEIGHT = GRID_MIN_TILE_ROWS;

export function loadGridMinHeight(): number {
  return clampInt(
    localStorage.getItem(MIN_HEIGHT_KEY),
    DEFAULT_GRID_MIN_HEIGHT,
    GRID_MIN_HEIGHT_MIN,
    GRID_MIN_HEIGHT_MAX,
  );
}

export function saveGridMinHeight(v: number): void {
  writeSeed(MIN_HEIGHT_KEY, v, GRID_MIN_HEIGHT_MIN, GRID_MIN_HEIGHT_MAX);
}

/** What dragging the line between two rows does, with the tiles unlocked.
 *
 * Off (the default): each row keeps its own height. Dragging a row's edge
 * makes that row taller or shorter and moves the rows below it, and when the
 * rows no longer fit the pane the grid scrolls. Nothing else gets shorter.
 *
 * On: the rows always fit the pane. Dragging the line between two rows gives
 * one the height the other loses. */
export function loadGridFitRows(): boolean {
  return localStorage.getItem(FIT_ROWS_KEY) === "1";
}

export function saveGridFitRows(v: boolean): void {
  localStorage.setItem(FIT_ROWS_KEY, v ? "1" : "0");
  announce();
}

/**
 * Whether the Grid settings are the last word (`true`, the default).
 *
 * Strict: a tile size dragged out in the Terminals grid is an adjustment to the
 * wall you are looking at right now. It lasts while Broadside runs and is then
 * forgotten, and the numbers in Settings never move, so what you set here is
 * what you get back on every restart.
 *
 * Not strict: a drag is a decision. It writes the tile width and height straight
 * into these settings, Settings shows the new numbers, and the size comes back
 * after a restart. Nothing else about the grid follows the drag either way; the
 * column count, the layout, the tile headers and the two-up flip are unchanged.
 */
export function loadGridStrict(): boolean {
  // Absent means never set, and the default is on, so only an explicit "0"
  // turns it off. Written this way round so a fresh install is strict.
  return localStorage.getItem(STRICT_KEY) !== "0";
}

export function saveGridStrict(v: boolean): void {
  localStorage.setItem(STRICT_KEY, v ? "1" : "0");
  announce();
}

/* ------------------------------------------------------------------ *
 * Seed defaults (Settings -> Grid -> Advanced): what a field starts at
 * the moment its own Auto checkbox is unchecked and it needs a first
 * number to show. Factory-shipped these are 3 / 80 / 24 (80x24 is the
 * classic terminal size); Advanced lets an operator change what "first
 * number" means without touching the pinned values themselves, which
 * keep their own per-field Auto toggle in the main section.
 * ------------------------------------------------------------------ */

export const FACTORY_SEED_COLS = 3;
export const FACTORY_SEED_ITEM_COLS = 80;
export const FACTORY_SEED_ITEM_ROWS = 24;

export type GridSeeds = {
  cols: number;
  itemCols: number;
  itemRows: number;
};

function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

export function loadGridSeeds(): GridSeeds {
  return {
    cols: clampInt(
      localStorage.getItem(SEED_COLS_KEY),
      FACTORY_SEED_COLS,
      GRID_COLS_MIN,
      GRID_COLS_MAX,
    ),
    itemCols: clampInt(
      localStorage.getItem(SEED_ITEM_COLS_KEY),
      FACTORY_SEED_ITEM_COLS,
      GRID_ITEM_COLS_MIN,
      GRID_ITEM_COLS_MAX,
    ),
    itemRows: clampInt(
      localStorage.getItem(SEED_ITEM_ROWS_KEY),
      FACTORY_SEED_ITEM_ROWS,
      GRID_ITEM_ROWS_MIN,
      GRID_ITEM_ROWS_MAX,
    ),
  };
}

export function saveGridSeedCols(v: number): void {
  writeSeed(SEED_COLS_KEY, v, GRID_COLS_MIN, GRID_COLS_MAX);
}
export function saveGridSeedItemCols(v: number): void {
  writeSeed(SEED_ITEM_COLS_KEY, v, GRID_ITEM_COLS_MIN, GRID_ITEM_COLS_MAX);
}
export function saveGridSeedItemRows(v: number): void {
  writeSeed(SEED_ITEM_ROWS_KEY, v, GRID_ITEM_ROWS_MIN, GRID_ITEM_ROWS_MAX);
}

function writeSeed(key: string, v: number, min: number, max: number): void {
  const clamped = Math.min(Math.max(Math.round(v), min), max);
  localStorage.setItem(key, String(clamped));
  announce();
}

/** Back to the factory 3 / 80 / 24, Advanced's own reset button. Does not
 * touch anything else in Grid settings: strict, row fill, or a value
 * already pinned in the main section. */
export function resetGridSeeds(): void {
  localStorage.removeItem(SEED_COLS_KEY);
  localStorage.removeItem(SEED_ITEM_COLS_KEY);
  localStorage.removeItem(SEED_ITEM_ROWS_KEY);
  announce();
}

/** View > Stack top / bottom: how two tiles split the pane. Remembered across
 * restarts; the Templates preview reads it too, so it draws what the grid
 * will. */
const TWO_UP_SPLIT_KEY = "terminal-grid-two-up-split";

export function loadTwoUpSplit(): TwoUpSplit {
  try {
    return localStorage.getItem(TWO_UP_SPLIT_KEY) === "rows" ? "rows" : "cols";
  } catch {
    return "cols";
  }
}

export function saveTwoUpSplit(v: TwoUpSplit): void {
  try {
    localStorage.setItem(TWO_UP_SPLIT_KEY, v);
  } catch {
    // Not remembered; the choice still holds for this run.
  }
}

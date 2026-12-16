/**
 * Everything the Terminals **Grid** view needs to decide how it looks: which
 * layout is active, which tiles are in it, what order they sit in, and the CSS
 * that lays them out.
 *
 * Extracted from `TerminalsPage`, which was carrying the whole page. Nothing
 * here touches a PTY or a session's lifetime; it is layout only, so it can be
 * reasoned about (and changed) without risk to a live terminal.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import {
  GRID_PREFS_EVENT,
  loadGridFitRows,
  loadGridMinHeight,
  loadGridMinWidth,
  loadGridPrefs,
  loadRowFill,
  loadTwoUpSplit,
  saveTwoUpSplit,
  type GridPrefs,
  type RowFill,
} from "@/lib/gridPrefs";
import {
  isGridLocked,
  setGridLocked,
  setGridShown,
  subscribeGridLock,
} from "@/lib/gridLock";
import {
  GRID_SPLIT_MIN_ROWS,
  TILE_BORDER_X,
  TILE_BORDER_Y,
  fitsTwoUp,
  twoUpCols,
  flowGridStyle,
  flowLayout,
  flowPlace,
  flowRowTracks,
  gridHeaderH,
  linesToPx,
  tileWidthPx,
  twoUpThresholdPx,
  uniformTileFraction,
  type Flow,
  type GridSizes,
  type TileSize,
  type TwoUpSplit,
} from "@/lib/gridShape";
import { useGridCell, type GridCell } from "@/lib/terminalCell";
import { useUiPrefs } from "@/lib/uiPrefs";
import type { TermSession } from "@/pages/terminals/session";

const LAYOUT_KEY = "terminal-layout";
/** Grid tile chrome: "1" hides every tile's title bar. Persisted so the cleaner
 * look survives a restart. */
const GRID_HIDE_HEADERS_KEY = "terminal-grid-hide-headers";
/** Whether grid tiles resize together ("1", the default and the behaviour
 * before this setting existed) or by the lines between them ("0"). */
const GRID_LOCKED_KEY = "terminal-grid-locked";

/* The tile geometry these two use (minimum widths, the border allowance, the
 * two-up threshold and the hysteresis on it) lives in lib/gridShape, because
 * the Templates editor draws a preview of the same grid and a second copy of
 * this arithmetic would eventually disagree with this one. Re-exported here so
 * useGridResize, which converts a dragged pixel size back into characters, has
 * not had to learn a new import. */
export { TILE_BORDER_X, TILE_BORDER_Y };


/** How the open terminals are laid out below the tab strip: one pane at a time
 * (the default) or every pane tiled at once, mirroring the skill run panel.
 * Each workspace has its own (see useWorkspaces). */
export type TermLayout = "tabs" | "grid";

/** The last layout chosen, which the first workspace starts in at launch, so
 * a restart comes back to the layout that was in use. Workspaces themselves
 * last only while Broadside runs. */
export function loadLastLayout(): TermLayout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "grid" ? "grid" : "tabs";
  } catch {
    return "tabs";
  }
}

export type GridLayout = {
  layout: TermLayout;
  chooseLayout: (next: TermLayout) => void;
  /** Grid is actually showing: the layout is grid AND nothing is maximized. */
  gridMode: boolean;

  /** Panes in stable creation order, the DOM order they are rendered in. */
  paneOrder: TermSession[];
  /** Tiles the grid actually lays out (creation order, with the tiles hidden
   * from the grid and the kinds hidden by the Filter removed). */
  gridTiles: TermSession[];
  /** How many tiles the grid shows. Drives the 1 / 2 / 3+ layout. */
  gridCount: number;
  /** Each session's position in the tab strip, for the CSS `order` property. */
  displayIndex: Map<string, number>;

  excludedFromGrid: Set<string>;
  toggleGridExcluded: (id: string) => void;
  /** Put every hidden terminal back in the grid at once. The per-tab eye button
   * is fine for one; it is not a way out of a grid you have emptied. */
  clearGridExcluded: () => void;

  hideGridHeaders: boolean;
  toggleGridHeaders: () => void;

  /** View > Lock grid: no tile edge or line between tiles can be dragged, in
   * any workspace. Off by default, remembered across restarts. */
  gridLock: boolean;
  toggleGridLock: () => void;

  twoUpSplit: "cols" | "rows";
  toggleTwoUpSplit: () => void;

  /** Settings -> Grid's starting layout: where a grid nobody has dragged
   * starts. A workspace's own sizes go over the top of it. */
  gridPrefs: GridPrefs;

  /** The uniform tile size in force at three or more tiles: the shown
   * workspace's from a drag with the tiles resized together, else Settings ->
   * Grid's Item width and Item height. Null on an axis left to the grid. */
  uniformTile: TileSize;

  /** Put the shown workspace's sizes back to Settings -> Grid's starting
   * layout (Reset grid). Settings itself is not touched. */
  resetTileSize: () => void;

  /** True (the default): dragging one tile resizes them all. False: a drag
   * moves the line between two rows or tiles. Remembered across restarts.
   * Only what a drag does: flipping it never changes the layout. */
  lockedTiles: boolean;
  toggleLockedTiles: () => void;
  /** The lines between tiles are what a drag moves: unlocked with two or more
   * tiles, and at exactly two either way (there is nothing for "together" to
   * keep in step at two). */
  splitGrid: boolean;
  /** The shown workspace's own sizes are in force (see GridSizes). */
  hasSizes: boolean;
  /** How the grid lays its tiles out, by slot; null in Tabs. */
  flow: Flow | null;
  /** The grid's tiles by slot: the session id in each. */
  slotIds: string[];
  /** Settings -> Grid's minimum tile width, as a fraction of the grid. */
  minWidth: number;
  /** Settings -> Grid's "Fit rows to the window": a row line trades height
   * between two rows (true) rather than setting one row's height and letting
   * the grid scroll (false, the default). */
  fitRows: boolean;
  /** The cell a pane is laid out in, for the current terminal font and
   * renderer, and a tile's width besides its columns: for char <-> px maths. */
  cell: GridCell;
  /** A tile's title bar in px, for the char <-> px maths that has to allow for
   * it. Zero when the titles are hidden, and it grows with the app font. */
  headerH: number;
  /** A tile's legible minimum height in px. The row track's floor and the tile's
   * own `min-height` are handed this same number (`tileFloorH` while the
   * workspace's own sizes are in force), so they cannot disagree. */
  tileMinH: number;
  /** How short a row may be dragged with the tiles unlocked, in px. */
  splitMinH: number;
  /** The floor actually in force for a tile of the grid: `splitMinH` once the
   * lines have been dragged or a uniform height is set, `tileMinH` otherwise. */
  tileFloorH: number;

  /** Each grid tile's rank in the laid-out order, keyed by session id. Not the
   * same as `displayIndex`: tiles hidden from the grid are skipped, so these
   * are the contiguous slots the CSS grid actually fills. */
  gridSlot: Map<string, number>;
  /** Where the tile in slot `n` goes: its row and columns in the flow. */
  tileSpan: (slot: number) => React.CSSProperties | undefined;

  gridStyle: React.CSSProperties | undefined;
};

export function useGridLayout({
  layout,
  onLayout,
  sessions,
  filteredOut,
  visible,
  maximized,
  paneRef,
  sizes,
  clearSizes,
  setSplit,
}: {
  /** The shown workspace's layout. */
  layout: TermLayout;
  /** Change it, for the shown workspace. */
  onLayout: (next: TermLayout) => void;
  sessions: TermSession[];
  /** Sessions the View menu's Filter is hiding. They claim no tile, exactly as
   * a tab hidden from the grid does, so the count, the slots and the short-row
   * fill all agree with what is on screen and the grid has no holes. */
  filteredOut: ReadonlySet<string>;
  visible: boolean;
  maximized: boolean;
  /** The element the tiles are laid out in. Measured rather than assumed: how
   * much room the grid has is not the window's width, it is what the sidebar
   * and the broadcast rail have left of it. */
  paneRef: React.RefObject<HTMLDivElement | null>;
  /** The shown workspace's sizes, or null for an even split. */
  sizes: GridSizes | null;
  /** Put the shown workspace's sizes back to even (Reset grid). */
  clearSizes: () => void;
  /** Set the shown workspace's own two-tile split. */
  setSplit: (split: TwoUpSplit) => void;
}): GridLayout {
  // Pane layout: one tab at a time or every pane tiled like the skill run
  // panel. The shown workspace's own, kept with the workspace. The last one
  // chosen is also remembered here, for the first workspace after a restart.
  // Maximizing always collapses to the single fullscreen pane, so grid only
  // applies when not maximized.
  const chooseLayout = useCallback(
    (next: TermLayout) => {
      onLayout(next);
      try {
        localStorage.setItem(LAYOUT_KEY, next);
      } catch {
        // Only the next launch's starting layout is lost.
      }
    },
    [onLayout],
  );
  const gridMode = layout === "grid" && !maximized;
  // Tell the status bar whether a grid is on screen, for its "Grid locked".
  useEffect(() => {
    setGridShown(visible && gridMode);
    return () => setGridShown(false);
  }, [visible, gridMode]);

  // Hide every grid tile's title bar for a denser, chrome-free wall of
  // terminals. The choice persists across restarts.
  const [hideGridHeaders, setHideGridHeaders] = useState(
    () => localStorage.getItem(GRID_HIDE_HEADERS_KEY) === "1",
  );
  const toggleGridHeaders = useCallback(() => {
    setHideGridHeaders((h) => {
      localStorage.setItem(GRID_HIDE_HEADERS_KEY, h ? "0" : "1");
      return !h;
    });
  }, []);

  // Lock grid: the sizes stay as they are, so a stray press on a tile's edge
  // can't move anything. Only the handles go; the layout is untouched. Shared
  // with the status bar, which shows a lock and can undo it (see lib/gridLock).
  // Not the same thing as `GRID_LOCKED_KEY`, which only decides what a drag
  // resizes.
  const gridLock = useSyncExternalStore(subscribeGridLock, isGridLocked);
  const toggleGridLock = useCallback(() => setGridLocked(!isGridLocked()), []);

  // How the special two-terminal grid is split: side-by-side columns (default)
  // or stacked top/bottom rows. Remembered across restarts. A workspace opened
  // from a template that says which way keeps its own, and flipping it there
  // flips that workspace alone.
  const [globalSplit, setGlobalSplit] = useState<TwoUpSplit>(loadTwoUpSplit);
  const ownSplit = sizes?.split;
  const twoUpSplit: TwoUpSplit = ownSplit ?? globalSplit;
  const toggleTwoUpSplit = useCallback(() => {
    if (ownSplit) {
      setSplit(ownSplit === "cols" ? "rows" : "cols");
      return;
    }
    setGlobalSplit((s) => {
      const next = s === "cols" ? "rows" : "cols";
      saveTwoUpSplit(next);
      return next;
    });
  }, [ownSplit, setSplit]);

  // Terminal panes are rendered in stable creation order, decoupled from the
  // (drag-reorderable) tab order. The active pane is shown via CSS regardless of
  // its position, so pane order is invisible to the user -- and keeping it stable
  // means dragging a tab never moves a pane's DOM node, so the live xterm/PTY is
  // never torn down or remounted by a reorder.
  const paneOrder = useMemo(
    () => [...sessions].sort((a, b) => a.seq - b.seq),
    [sessions],
  );

  // Where each pane sits *visually* in the grid: its position in the tab strip.
  // Applied as the CSS `order` property rather than by sorting the rendered
  // list, so the pane DOM stays in creation order (see paneOrder above) and a
  // tab drag reflows the grid without moving a single node or remounting a
  // live terminal. CSS grid auto-placement follows order-modified order.
  const displayIndex = useMemo(() => {
    const m = new Map<string, number>();
    sessions.forEach((s, i) => m.set(s.id, i));
    return m;
  }, [sessions]);

  // Terminals the operator has taken out of the grid via the tab's grid toggle.
  // The shell keeps running and its tab still selects it in Tabs layout; it
  // just doesn't claim a tile. Session-lifetime only: session ids are fresh UUIDs each run, so a persisted set would have nothing
  // to reattach to on the next launch.
  const [excludedFromGrid, setExcludedFromGrid] = useState<Set<string>>(
    () => new Set(),
  );
  const toggleGridExcluded = useCallback((id: string) => {
    setExcludedFromGrid((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  // Returns the same set when it is already empty, so a menu that offers this
  // unconditionally can't cause a re-render by being clicked with nothing hidden.
  const clearGridExcluded = useCallback(() => {
    setExcludedFromGrid((prev) => (prev.size === 0 ? prev : new Set()));
  }, []);
  // Drop ids whose session has closed so the set can't grow without bound.
  // Guarded on the outcome: the very same set comes back unless something was
  // actually dropped, so the write cannot repeat and a render-phase update
  // cannot loop.
  const liveExcluded = (() => {
    if (excludedFromGrid.size === 0) return excludedFromGrid;
    const live = new Set(sessions.map((s) => s.id));
    const next = new Set([...excludedFromGrid].filter((id) => live.has(id)));
    return next.size === excludedFromGrid.size ? excludedFromGrid : next;
  })();
  if (liveExcluded !== excludedFromGrid) setExcludedFromGrid(liveExcluded);

  const gridTiles = useMemo(
    () =>
      paneOrder.filter(
        (s) => !excludedFromGrid.has(s.id) && !filteredOut.has(s.id),
      ),
    [paneOrder, excludedFromGrid, filteredOut],
  );
  // How many tiles the grid shows, drives the fill/split/scroll layout (B3).
  // Excluded and filtered panes don't count, so hiding one of three tiles gives
  // the real two-up split rather than a two-up-shaped hole.
  const gridCount = gridTiles.length;

  // Grid layout prefs (Settings -> Grid): pinned column count and character-based
  // tile size, or auto. Re-read whenever the page is shown so a change made in
  // Settings (this page stays mounted) takes effect on return, like disabledShells.
  const [gridPrefs, setGridPrefs] = useState<GridPrefs>(loadGridPrefs);
  const [rowFill, setRowFill] = useState<RowFill>(loadRowFill);
  const [minWidthPct, setMinWidthPct] = useState<number>(loadGridMinWidth);
  const [minHeightLines, setMinHeightLines] = useState<number>(loadGridMinHeight);
  const [fitRows, setFitRows] = useState<boolean>(loadGridFitRows);
  const reloadPrefs = useCallback(() => {
    setGridPrefs(loadGridPrefs());
    setRowFill(loadRowFill());
    setMinWidthPct(loadGridMinWidth());
    setMinHeightLines(loadGridMinHeight());
    setFitRows(loadGridFitRows());
  }, []);
  // Adjusted on the visibility transition during render rather than in an
  // effect. `reloadPrefs` is synchronous (it reads localStorage), so in an
  // effect it renders the stale prefs once and then corrects them, which on a
  // return to a pinned grid is a visible reflow. This is React's documented
  // way to reset state derived from a prop, and it converges: the guard is
  // false again the moment `wasVisible` catches up.
  const [wasVisible, setWasVisible] = useState(visible);
  if (wasVisible !== visible) {
    setWasVisible(visible);
    if (visible) reloadPrefs();
  }
  // Also whenever anything writes a grid pref, from either screen: the
  // Templates editor offers the same fields beside its preview.
  useEffect(() => {
    window.addEventListener(GRID_PREFS_EVENT, reloadPrefs);
    return () => window.removeEventListener(GRID_PREFS_EVENT, reloadPrefs);
  }, [reloadPrefs]);

  // How wide the pane laying the tiles out actually is. The default grid used
  // to say `lg:grid-cols-2`, a media query on the *window*, which cannot see
  // that the sidebar (up to 225px) and the broadcast rail (224px) come out of
  // this same pane: at the minimum window with both open it still laid two
  // columns into 575px and handed back 35-character terminals. Rows have had a
  // legible floor and a scroll to overflow into since the start; this is the
  // other half of that, on the axis that was missing it.
  const [paneW, setPaneW] = useState(0);
  // And how tall, for the even share a new row gets once the rows have
  // heights of their own (see flowRowTracks).
  const [paneH, setPaneH] = useState(0);
  useEffect(() => {
    const el = paneRef.current;
    if (!el) return;
    const measure = () => {
      setPaneW(el.clientWidth);
      setPaneH(el.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [paneRef]);

  // Resize tiles together: whether a drag on a tile's edge sizes every tile
  // (ticked, the default) or a drag on the line between two tiles moves it
  // (unticked, see useGridSplitters). Either way the sizes belong to the
  // workspace, so flipping it changes what the next drag does and nothing on
  // screen. The choice itself is a preference, so it is remembered.
  const [lockedTiles, setLockedTiles] = useState(
    () => localStorage.getItem(GRID_LOCKED_KEY) !== "0",
  );
  const toggleLockedTiles = useCallback(() => {
    setLockedTiles((on) => {
      localStorage.setItem(GRID_LOCKED_KEY, on ? "0" : "1");
      return !on;
    });
  }, []);
  // Reset grid: back to the starting layout Settings -> Grid describes. The
  // workspace's own sizes go; Settings is left as it is, since that is where
  // the grid is being reset to.
  const resetTileSize = clearSizes;

  // One cell serves every tile (all terminals share the app font). The cell
  // the panes are laid out in, not the font's: see lib/terminalCell.
  const { prefs: uiPrefs } = useUiPrefs();
  const cell = useGridCell();

  // The two pieces of per-tile chrome the layout has to pay for, both derived
  // rather than written down (see gridHeaderH). Everything that needs a tile's
  // minimum height takes `tileMinH`, so the row track and the tile itself are
  // always the same number and a tile can never outgrow the row holding it.
  const headerH = gridHeaderH(uiPrefs.appFontSize, hideGridHeaders);
  const tileMinH = linesToPx(minHeightLines, cell.cellH, headerH + TILE_BORDER_Y);
  const splitMinH = linesToPx(
    GRID_SPLIT_MIN_ROWS,
    cell.cellH,
    headerH + TILE_BORDER_Y,
  );
  /** The pane's `gap-2` in pixels. Another rem, so another thing that is not a
   * constant once the app font moves off 16px. */
  const gapPx = Math.round(0.5 * uiPrefs.appFontSize);

  // A column count pinned in Settings -> Grid, trimmed to the number of tiles
  // (D3): six columns with three terminals open used half the window and left
  // the rest empty. It only ever shrinks the count, so it cannot fight a
  // deliberately wide setting.
  //
  // One and two tiles take none of Settings -> Grid's starting layout: a single
  // terminal fills the whole area and two split it (with the top/bottom flip),
  // because those are the two cases where the point is to see one or two
  // machines as large as the window allows.
  const many = gridCount > 2;
  const pinnedCols =
    many && gridPrefs.cols != null ? Math.min(gridPrefs.cols, gridCount) : null;

  // Whether the pane can hold two legible columns, hysteresis included. Two
  // tiles at the floor, the gap between them, and the pane's own `p-2` on both
  // sides, because `clientWidth` counts padding in.
  const [twoUpFits, setTwoUpFits] = useState(true);
  const twoUpThreshold = twoUpThresholdPx(cell, gapPx);
  // Adjusted during render rather than in an effect: the pane's measured width
  // arrives from a ResizeObserver, and deciding the column count a frame later
  // means laying the grid out once at the old count and then again, which is a
  // visible flash of two-up before it drops to one. The hysteresis is what
  // stops it oscillating when dropping a column removes the pane's scrollbar
  // and widens the content box back over the threshold.
  //
  // The verdict is computed first and the state is only written when it has
  // actually changed. That guard is not an optimization, it is the difference
  // between working and an infinite render loop: React's bail-out on an
  // unchanged value applies to updates dispatched *outside* render, and a
  // render-phase dispatch instead re-runs the component unconditionally, caps
  // at 25 passes and throws "Too many re-renders". A functional updater that
  // returns the same boolean does not save you; it is never consulted in time.
  const wantsTwoUp = fitsTwoUp(paneW, twoUpThreshold, twoUpFits);
  if (paneW !== 0 && wantsTwoUp !== twoUpFits) setTwoUpFits(wantsTwoUp);

  // Where each tile sits in the laid-out order. `displayIndex` is a position in
  // the tab strip and skips nothing, but a tile hidden from the grid is
  // `display: none` and claims no cell, so the slots the grid fills are the
  // visible tiles renumbered from zero. The fill maths below counts in slots.
  const slotIds = useMemo(
    () =>
      [...gridTiles]
        .sort(
          (a, b) => (displayIndex.get(a.id) ?? 0) - (displayIndex.get(b.id) ?? 0),
        )
        .map((s) => s.id),
    [gridTiles, displayIndex],
  );
  const gridSlot = useMemo(() => {
    const m = new Map<string, number>();
    slotIds.forEach((id, i) => m.set(id, i));
    return m;
  }, [slotIds]);

  // The uniform tile size at three or more tiles: the shown workspace's own,
  // from a drag with the tiles resized together, else the starting size in
  // Settings -> Grid. An axis with neither is left to the grid.
  const uniformTile = useMemo<TileSize>(
    () => ({
      cols: many ? (sizes?.tile?.cols ?? gridPrefs.itemCols) : null,
      rows: many ? (sizes?.tile?.rows ?? gridPrefs.itemRows) : null,
    }),
    [many, sizes, gridPrefs],
  );

  // The grid, as rows of tiles (see lib/gridShape's flowLayout): one tile
  // fills the pane, two split it (side by side unless flipped or the pane is
  // too narrow), and three or more go two to a row, or as many as Settings ->
  // Grid's Columns across says. A uniform tile width takes the place of the
  // even share: tiles of that width wrap where the next one no longer fits,
  // which uniformTileFraction works out with the fraction, since the one
  // depends on the other. The shown workspace's own widths go over the top.
  const minWidth = minWidthPct / 100;
  const uniform =
    uniformTile.cols != null
      ? uniformTileFraction(
          tileWidthPx(uniformTile.cols, cell),
          paneW - 2 * gapPx,
          gapPx,
          pinnedCols ?? gridCount,
        )
      : null;
  const defaultW = uniform?.w ?? null;
  const flowCols =
    gridCount <= 1
      ? 1
      : gridCount === 2
        ? twoUpCols(twoUpSplit, twoUpFits, gridPrefs.cols)
        : (uniform?.perRow ?? pinnedCols ?? (twoUpFits ? 2 : 1));
  // A pinned column count is honoured even where it makes tiles narrower than
  // the minimum width, which otherwise moves a tile to the next row.
  const flowMin =
    pinnedCols != null ? Math.min(minWidth, 1 / pinnedCols - 0.001) : minWidth;
  const flow = useMemo<Flow | null>(
    () =>
      gridMode
        ? flowLayout({
            widths: slotIds.map((id) => sizes?.widths[id] ?? null),
            cols: flowCols,
            min: flowMin,
            rowFill,
            defaultW,
          })
        : null,
    [gridMode, slotIds, sizes, flowCols, flowMin, rowFill, defaultW],
  );
  const hasSizes =
    flow !== null &&
    sizes !== null &&
    (sizes.heights.length > 0 ||
      (sizes.rows?.length ?? 0) > 0 ||
      slotIds.some((id) => id in sizes.widths) ||
      slotIds.some((id) => id in (sizes.tileHeights ?? {})) ||
      sizes.tile?.cols != null ||
      sizes.tile?.rows != null);
  const tileFloorH = hasSizes || uniformTile.rows != null ? splitMinH : tileMinH;
  const splitGrid = gridMode && gridCount >= 2 && (!lockedTiles || gridCount === 2);

  const gridStyle = useMemo<React.CSSProperties | undefined>(() => {
    // Its columns used to be a Tailwind class (`grid-cols-1 lg:grid-cols-2`)
    // and so a media query on the *window*, which could not see the pane it
    // was actually laying out. They come off the measured pane instead.
    //
    // The tracks themselves are in lib/gridShape, so the Templates editor's
    // preview of a launch is laid out by the same arithmetic as the launch.
    if (!flow) return undefined;
    const chrome = headerH + TILE_BORDER_Y;
    const minPx = gridCount <= 2 ? 0 : tileFloorH;
    // The pane less its padding (`p-2`, the same rem as the gap) and the
    // gaps between the rows.
    const inner = paneH - 2 * gapPx - (flow.rows - 1) * gapPx;
    return flowGridStyle(
      flow,
      flowRowTracks({
        n: flow.rows,
        heightsPx: (sizes?.heights ?? []).map((l) =>
          linesToPx(l, cell.cellH, chrome),
        ),
        rows: sizes?.rows,
        fit: fitRows,
        minPx,
        newMinPx: gridCount <= 2 ? 0 : tileMinH,
        evenPx: inner / Math.max(flow.rows, 1),
        defaultPx:
          uniformTile.rows != null
            ? linesToPx(uniformTile.rows, cell.cellH, chrome)
            : null,
      }),
    );
  }, [
    flow,
    sizes,
    fitRows,
    paneH,
    gapPx,
    gridCount,
    uniformTile,
    cell,
    headerH,
    tileMinH,
    tileFloorH,
  ]);

  const tileSpan = useCallback(
    (slot: number): React.CSSProperties | undefined =>
      flow ? flowPlace(flow, slot) : undefined,
    [flow],
  );

  return {
    layout,
    chooseLayout,
    gridMode,
    paneOrder,
    gridTiles,
    gridCount,
    displayIndex,
    excludedFromGrid,
    toggleGridExcluded,
    clearGridExcluded,
    hideGridHeaders,
    toggleGridHeaders,
    gridLock,
    toggleGridLock,
    twoUpSplit,
    toggleTwoUpSplit,
    gridPrefs,
    uniformTile,
    resetTileSize,
    lockedTiles,
    toggleLockedTiles,
    splitGrid,
    hasSizes,
    flow,
    slotIds,
    minWidth,
    fitRows,
    cell,
    headerH,
    tileMinH,
    splitMinH,
    tileFloorH,
    gridSlot,
    tileSpan,
    gridStyle,
  };
}

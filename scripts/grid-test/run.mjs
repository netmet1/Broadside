/**
 * Checks for the grid's layout arithmetic (`src/lib/gridShape.ts`), which
 * the Terminals grid and the Templates preview both lay out with.
 *
 *   npm run test:grid
 *
 * Pure functions, so Node runs the TypeScript itself (type stripping, Node
 * 22.18 or later). Nothing is built or installed for it.
 */

import {
  flowLayout,
  flowRowTracks,
  tileCols,
  tileWidthPx,
  uniformTileFraction,
} from "../../src/lib/gridShape.ts";
import {
  layoutAfterItems,
  layoutFromSizes,
  layoutHasSizes,
  layoutWithTile,
  sameItems,
  sameLayout,
  sizesFromLayout,
} from "../../src/pages/terminals/gridTemplate.ts";

let failed = 0;
let passed = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passed++;
  } else {
    failed++;
    console.log(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}
const near = (a, b) => Math.abs(a - b) < 1e-6;
const rowsOf = (flow) => flow.tiles.map((t) => t.row);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const none = (n) => new Array(n).fill(null);

// ---- the default grid, nothing set --------------------------------------

{
  const f = flowLayout({ widths: none(4), cols: 2, min: 0.15, rowFill: "stretch" });
  check("4 tiles, 2 across: two rows", f.rows === 2 && same(rowsOf(f), [0, 0, 1, 1]));
  check("4 tiles, 2 across: no blank space", f.blanks.length === 0);
  check("4 tiles: lines between pairs", f.rightLine[0]?.kind === "pair" && f.rightLine[2]?.kind === "pair");
}
{
  const f = flowLayout({ widths: none(3), cols: 2, min: 0.15, rowFill: "stretch" });
  check("3 tiles stretch: last tile full width", near(f.tiles[2].w, 1) && f.blanks.length === 0);
}
{
  const f = flowLayout({ widths: none(3), cols: 2, min: 0.15, rowFill: "gaps" });
  check("3 tiles gaps: half-width last tile", near(f.tiles[2].w, 0.5));
  check(
    "3 tiles gaps: blank space beside it",
    f.blanks.length === 1 && f.blanks[0].row === 1 && near(f.blanks[0].x, 0.5),
  );
}
{
  const f = flowLayout({ widths: none(3), cols: 2, min: 0.15, rowFill: "tall" });
  check("3 tiles tall: tile 2 spans two rows", f.tiles[1].rowSpan === 2);
  check("3 tiles tall: no blank space", f.blanks.length === 0, JSON.stringify(f.blanks));
}

// ---- a uniform tile width (Settings Item width, or Resize together) -----

{
  // A third of the grid each: three to a row, whatever `cols` would share.
  const f = flowLayout({
    widths: none(5),
    cols: Infinity,
    min: 0.15,
    rowFill: "stretch",
    defaultW: 1 / 3,
  });
  check("uniform 1/3: three to a row", same(rowsOf(f), [0, 0, 0, 1, 1]));
  check("uniform 1/3: no stretch on the short row", near(f.tiles[4].w, 1 / 3));
  check(
    "uniform 1/3: blank space after the short row",
    f.blanks.length === 1 && f.blanks[0].row === 1 && near(f.blanks[0].x, 2 / 3),
  );
  check("uniform 1/3: no tall fill", f.tiles.every((t) => t.rowSpan === 1));
}
{
  // Pinned Columns across caps a uniform width too.
  const f = flowLayout({
    widths: none(4),
    cols: 2,
    min: 0.15,
    rowFill: "stretch",
    defaultW: 0.3,
  });
  check("uniform 0.3, 2 across: two to a row", same(rowsOf(f), [0, 0, 1, 1]));
  check("uniform 0.3: blank 0.4 at each row end", f.blanks.length === 2 && near(f.blanks[0].w, 0.4));
}
{
  // Wider than the pane: clamped, one to a row, never past the right side.
  const f = flowLayout({
    widths: none(2),
    cols: Infinity,
    min: 0.15,
    rowFill: "stretch",
    defaultW: 1.4,
  });
  check("too wide: one per row at full width", same(rowsOf(f), [0, 1]) && near(f.tiles[0].w, 1));
}
{
  // Pinned to one column, a uniform width still holds (blank beside it).
  const f = flowLayout({ widths: none(2), cols: 1, min: 0.15, rowFill: "stretch", defaultW: 0.5 });
  check("one column + width: half wide", near(f.tiles[0].w, 0.5) && f.blanks.length === 2);
}

// ---- free arrangement: the owner's drawing ---------------------------------
// Row 1: GS1 | GS2 (GS2 shorter, blank under it). Row 2: GS3 | GS4 (GS3
// shorter). The widths are what the flow decides; the shorter tiles are
// heights, not part of the flow, so the flow is a plain 2x2 with GS1 and GS4
// at their dragged widths.
{
  const f = flowLayout({
    widths: [0.35, null, 0.55, null],
    cols: 2,
    min: 0.15,
    rowFill: "stretch",
  });
  check("drawing: 2x2", same(rowsOf(f), [0, 0, 1, 1]));
  check("drawing: GS1 0.35, GS2 the rest", near(f.tiles[0].w, 0.35) && near(f.tiles[1].w, 0.65));
  check("drawing: GS3 0.55, GS4 the rest", near(f.tiles[2].w, 0.55) && near(f.tiles[3].w, 0.45));
}

// ---- a tick changes what a drag does, never the layout ----------------------
// The flow has no input for the Resize together tick at all; this pins that
// down: the same sizes give the same flow, whichever way the tick is.
{
  const input = () => ({
    widths: [0.4, null, null],
    cols: Infinity,
    min: 0.15,
    rowFill: "stretch",
    defaultW: 0.35,
  });
  check("flow is a function of sizes only", same(flowLayout(input()), flowLayout(input())));
  const f = flowLayout(input());
  check("own width beats the uniform one", near(f.tiles[0].w, 0.4) && near(f.tiles[1].w, 0.35));
  check("then wrap by fit", same(rowsOf(f), [0, 0, 1]));
}

// ---- row tracks ----------------------------------------------------------------

check(
  "tracks: shared rows",
  flowRowTracks({ n: 2, heightsPx: [], fit: false, minPx: 100, evenPx: 300 }) ===
    "minmax(100px, 1fr) minmax(100px, 1fr)",
);
check(
  "tracks: uniform height is fixed",
  flowRowTracks({ n: 2, heightsPx: [], fit: true, minPx: 100, evenPx: 300, defaultPx: 250 }) ===
    "250px 250px",
);
check(
  "tracks: a dragged row beats the uniform height",
  flowRowTracks({ n: 2, heightsPx: [400], fit: false, minPx: 100, evenPx: 300, defaultPx: 250 }) ===
    "400px 250px",
);
check(
  "tracks: dragged heights alone, as before",
  flowRowTracks({ n: 2, heightsPx: [400], fit: false, minPx: 100, newMinPx: 200, evenPx: 300 }) ===
    "400px 300px",
);

// ---- characters to a fraction ----------------------------------------------------

{
  // 80 columns of a 9px cell, with 16px of chrome (border and scrollbar strip)
  // and 8px gaps. uniformTileFraction says how many tiles go to a row and how
  // wide each is as a fraction of the grid.
  const cell = { cellW: 9, cellH: 18, chromeX: 16 };
  const tile = tileWidthPx(80, cell);
  const gap = 8;
  check("80 cols is 80 and a half cells plus chrome", tile === 741, `tile=${tile}`);
  check("and reads back as 80", tileCols(tile, cell) === 80);

  // Room for three tiles, a gap after each, and a good third of a tile to
  // spare as blank space: three to a row.
  const roomy = 3 * (tile + gap) + 250;
  const u = uniformTileFraction(tile, roomy, gap, 3);
  check("room for three and some: three to a row", u?.perRow === 3, JSON.stringify(u));
  const f = flowLayout({
    widths: none(3),
    cols: u.perRow,
    min: 0.15,
    rowFill: "stretch",
    defaultW: u.w,
  });
  check("those three fit one row", f.rows === 1);
  check("and leave blank space after it", 1 - 3 * u.w > 0.004, `w=${u.w}`);

  // Room for exactly three and no blank: a row takes one fewer rather than
  // widen every tile by a gap's share.
  const exact = uniformTileFraction(tile, 3 * (tile + gap), gap, 3);
  check("no room for a blank: one tile fewer", exact?.perRow === 2, JSON.stringify(exact));

  check("the count is capped", uniformTileFraction(tile, roomy, gap, 2)?.perRow === 2);
  const narrow = uniformTileFraction(tile, tile - 1, gap, 3);
  check("narrower than one tile: one a row, full width", narrow?.perRow === 1 && narrow.w === 1);
  check("unmeasured pane: no fraction", uniformTileFraction(tile, 0, gap, 3) === null);
}

// ---- templates and snapshots keep the tile sizes -----------------------------

{
  const ids = ["a", "b", "c", "d"];
  const sizes = {
    heights: [],
    widths: { a: 0.35, c: 0.55 },
    tileHeights: { b: 12, c: 9.5 },
    tile: { cols: 80, rows: null },
  };
  const layout = layoutFromSizes(sizes, ids);
  check(
    "saved: tile heights by position",
    same(layout.tileHeights, [0, 12, 9.5, 0]) && layout.tileCols === 80 && !("tileRows" in layout),
  );
  const back = sizesFromLayout(layout, ids, true);
  check(
    "reopened: the same sizes",
    same(back.tileHeights, sizes.tileHeights) &&
      same(back.widths, sizes.widths) &&
      same(back.tile, { cols: 80, rows: null }),
  );
  const partial = sizesFromLayout(layout, ["x", "y"], false);
  check(
    "reopened short: uniform size kept, per-tile sizes dropped",
    same(partial.widths, {}) && partial.tileHeights === undefined && partial.tile?.cols === 80,
  );
  check("only a uniform size is still a layout", layoutFromSizes({ heights: [], widths: {}, tile: { cols: null, rows: 30 } }, ids)?.tileRows === 30);
  check("nothing dragged: no layout", layoutFromSizes({ heights: [], widths: {} }, ids) === null);

  // Moving a session in the editor takes its tile height with it.
  const moved = layoutAfterItems(layout, 4, (v) => [v[1], v[0], v[2], v[3]]);
  check("reorder: tile height moves with its session", same(moved.tileHeights, [12, 0, 9.5, 0]));

  // A corner drag in the editor's preview.
  const cornered = layoutWithTile(layout, 4, 3, { width: 0.3, height: 8 });
  check(
    "corner: one tile's width and height, the rest kept",
    near(cornered.widths[3], 0.3) && cornered.tileHeights[3] === 8 && cornered.tileCols === 80,
  );
  const frozen = layoutWithTile(null, 2, 1, { width: 0.3, row: [[0, 0.5]] });
  check("corner narrower: the row's other tile keeps its width", same(frozen.widths, [0.5, 0.3]));
  {
    const f = flowLayout({ widths: frozen.widths, cols: 2, min: 0.15, rowFill: "stretch" });
    check("corner narrower: blank space, not a wider neighbour", f.blanks.length === 1 && near(f.blanks[0].w, 0.2));
  }
  const grown = layoutWithTile(layout, 4, 1, { height: null, rows: [30, 20] });
  check("corner past the row: row grows, tile full", same(grown.heights, [30, 20]) && grown.tileHeights[1] === 0);

  check("same layout", sameLayout(layout, layoutFromSizes(sizes, ids), 4));
  check(
    "a tile height is a different layout",
    !sameLayout(layout, layoutWithTile(layout, 4, 0, { height: 6 }), 4),
  );
  check(
    "a uniform size is a different layout",
    !sameLayout(layout, { ...layout, tileCols: 100 }, 4),
  );
}

// Two-session split, and what the Terminals tab compares a snapshot by: a
// layout opened into a workspace and read back off it must be the same
// layout, or the snapshot button would offer Update the moment it opened.
{
  const ids = ["a", "b"];
  const stacked = { rows: [], cols: [], widths: [0, 0], split: "rows" };
  const sizes = sizesFromLayout(stacked, ids, true);
  check("a split reaches the workspace", sizes?.split === "rows");
  const back = layoutFromSizes(sizes, ids);
  check("a split-only layout survives a round trip", sameLayout(stacked, back, 2), JSON.stringify(back));
  check("a split is not a size", !layoutHasSizes(stacked));
  check("the other split is a different layout", !sameLayout(stacked, { ...stacked, split: "cols" }, 2));
  check("a split is not the same as none", !sameLayout(stacked, null, 2));
  check("an empty layout is the same as none", sameLayout({ rows: [], cols: [], widths: [0, 0] }, null, 2));
  check("no sizes and no split saves as none", layoutFromSizes({ heights: [], widths: {} }, ids) === null);

  const sized = { rows: [], cols: [], widths: [0.7, 0], heights: [20], tileHeights: [0, 8] };
  const s2 = sizesFromLayout(sized, ids, true);
  check("sizes survive a round trip", sameLayout(sized, layoutFromSizes(s2, ids), 2));
  check("sizes are sizes", layoutHasSizes(sized));

  const host = (id) => ({ kind: "host", hostId: id, ref: { label: "x", hostname: "h", port: 22, username: "u" } });
  const shell = { kind: "shell", shellId: "pwsh", label: "PowerShell" };
  check("same sessions in order", sameItems([host(1), shell], [{ ...host(1), ref: { ...host(1).ref, label: "renamed" } }, shell]));
  check("order matters", !sameItems([host(1), shell], [shell, host(1)]));
  check("count matters", !sameItems([host(1)], [host(1), host(1)]));
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

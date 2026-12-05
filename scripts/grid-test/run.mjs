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
  colsToFraction,
  flowLayout,
  flowRowTracks,
} from "../../src/lib/gridShape.ts";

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
  // 80 columns at 9px = 720 + 2 border = 722; a pane of 3 * 722 + 2 gaps of 8
  // holds exactly three.
  const inner = 3 * 722 + 2 * 8;
  const w = colsToFraction(80, 9, inner, 8);
  const f = flowLayout({ widths: none(3), cols: Infinity, min: 0.15, rowFill: "stretch", defaultW: w });
  check("80 cols x3 fit a pane made for three", f.rows === 1, `w=${w}`);
  const g = flowLayout({
    widths: none(3),
    cols: Infinity,
    min: 0.15,
    rowFill: "stretch",
    defaultW: colsToFraction(80, 9, inner - 2, 8),
  });
  check("2px narrower: the third wraps", g.rows === 2);
  check("unmeasured pane: no fraction", colsToFraction(80, 9, 0, 8) === null);
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

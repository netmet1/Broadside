/** The size of one terminal character cell, so the Grid layout can translate
 * character-based tile sizes (cols x rows) into pixels and back. All open
 * terminals share one global font (the Appearance settings), so one
 * measurement serves the whole grid.
 *
 * Two different cells, and the grid needs the second:
 *
 *  - The **font's** cell (`measureTerminalCell`): the advance of a "W" and the
 *    font's ascent plus descent, measured the way xterm's own CharSizeService
 *    measures them (canvas text metrics), so the two agree.
 *  - The cell a pane is **laid out** in (`layoutCell`), which is what the fit
 *    addon divides a pane by and so what decides how many columns a tile
 *    gets. The GPU renderer draws on whole device pixels and floors the width
 *    to them: at Consolas 18px the font's 9.9px cell is drawn 9px wide. Sizing
 *    tiles from the font's cell is how Item width 60 opened tiles 64 columns
 *    wide (smoke 97, E2). */

import { useMemo, useSyncExternalStore } from "react";

import { TILE_BORDER_X } from "@/lib/gridShape";
import {
  isGpuRenderingEnabled,
  isGpuRenderingSupported,
  subscribeGpuStatus,
} from "@/lib/terminalWebgl";
import { useUiPrefs } from "@/lib/uiPrefs";

export type CellMetrics = { cellW: number; cellH: number };

/** The cell the grid sizes tiles in, plus the width a tile has that is not
 * columns (`chromeX`): its border and the strip the fit addon keeps for
 * xterm's scrollbar. */
export type GridCell = CellMetrics & { chromeX: number };

/** The strip the fit addon takes off a pane's width for xterm's scrollbar
 * (xterm's DEFAULT_SCROLL_BAR_WIDTH) before dividing the rest into columns.
 * None without scrollback, the one case where the addon leaves it alone. */
export const TERMINAL_SCROLLBAR_PX = 14;

/** Chars measured in one go, then divided, for sub-pixel width accuracy (the
 * DOM fallback only). */
const SAMPLE = 32;

const cache = new Map<string, CellMetrics>();

/** A safe fallback if measurement ever yields a degenerate value (e.g. called
 * before fonts load): roughly a 13px monospace cell. */
const FALLBACK: CellMetrics = { cellW: 8, cellH: 17 };

function measureWithCanvas(
  fontFamily: string,
  fontSize: number,
): CellMetrics | null {
  if (typeof OffscreenCanvas === "undefined") return null;
  const ctx = new OffscreenCanvas(100, 100).getContext("2d");
  if (!ctx) return null;
  ctx.font = `${fontSize}px ${fontFamily}`;
  const m = ctx.measureText("W");
  if (!("fontBoundingBoxAscent" in m)) return null;
  const h = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
  return m.width > 0 && h > 0 ? { cellW: m.width, cellH: h } : null;
}

function measureWithSpan(fontFamily: string, fontSize: number): CellMetrics | null {
  const span = document.createElement("span");
  // Match how xterm's DOM fallback sizes a cell: natural line box, no
  // wrapping, the terminal font at its px size.
  Object.assign(span.style, {
    position: "absolute",
    top: "-9999px",
    left: "-9999px",
    visibility: "hidden",
    whiteSpace: "pre",
    fontFamily,
    fontSize: `${fontSize}px`,
    lineHeight: "normal",
    padding: "0",
    margin: "0",
    border: "0",
  } satisfies Partial<CSSStyleDeclaration>);
  span.textContent = "W".repeat(SAMPLE);
  document.body.appendChild(span);
  const rect = span.getBoundingClientRect();
  document.body.removeChild(span);
  return rect.width > 0 && rect.height > 0
    ? { cellW: rect.width / SAMPLE, cellH: rect.height }
    : null;
}

/** The font's own cell, measured as xterm measures it: canvas text metrics
 * where the browser has them, a hidden span where it does not (xterm falls
 * back the same way). */
export function measureTerminalCell(
  fontFamily: string,
  fontSize: number,
): CellMetrics {
  const key = `${fontFamily}|${fontSize}`;
  const hit = cache.get(key);
  if (hit) return hit;

  let result = FALLBACK;
  try {
    result =
      measureWithCanvas(fontFamily, fontSize) ??
      measureWithSpan(fontFamily, fontSize) ??
      FALLBACK;
  } catch {
    // Non-browser / detached document, keep the fallback.
  }

  cache.set(key, result);
  return result;
}

/** The cell a pane is divided into, from the font's cell, the display's
 * device pixel ratio, and which renderer draws it. The same arithmetic as
 * xterm's renderers (`_updateDimensions` in each): the height is the font's
 * rounded up to whole device pixels for both, and the width is floored to
 * them by the GPU renderer and left as it is by the DOM one. */
export function layoutCell(
  font: CellMetrics,
  dpr: number,
  gpu: boolean,
): CellMetrics {
  const r = dpr > 0 ? dpr : 1;
  return {
    cellW: gpu ? Math.max(Math.floor(font.cellW * r), 1) / r : font.cellW,
    cellH: Math.ceil(font.cellH * r) / r,
  };
}

function subscribeDpr(onChange: () => void): () => void {
  // A media query on the current ratio fires once when it stops matching
  // (the window moved to a screen with another scale, or the scale changed),
  // so it is re-armed for the new ratio each time.
  let mq: MediaQueryList | null = null;
  const arm = () => {
    mq?.removeEventListener("change", fire);
    mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener("change", fire);
  };
  const fire = () => {
    arm();
    onChange();
  };
  arm();
  return () => mq?.removeEventListener("change", fire);
}

const dprSnapshot = () => window.devicePixelRatio || 1;

/** Whether the panes are drawn by the GPU renderer: the setting, and this
 * computer being able to. A pane past the budget of WebGL contexts (more than
 * MAX_GPU_PANES open) or one waiting out a lost context is on the DOM
 * renderer meanwhile, with the font's wider cell, so it gets fewer columns
 * than the grid sized it for; the grid follows the setting rather than that
 * pane, since every other pane is on the GPU. */
const gpuSnapshot = () => isGpuRenderingEnabled() && isGpuRenderingSupported();

/** The grid's cell for the terminal font in Settings, the scrollback (which
 * decides the scrollbar strip), the display's scale and the renderer. */
export function useGridCell(): GridCell {
  const { prefs } = useUiPrefs();
  const dpr = useSyncExternalStore(subscribeDpr, dprSnapshot);
  const gpu = useSyncExternalStore(subscribeGpuStatus, gpuSnapshot);
  const { terminalFontFamily, terminalFontSize, terminalScrollback } = prefs;
  return useMemo(() => {
    const cell = layoutCell(
      measureTerminalCell(terminalFontFamily, terminalFontSize),
      dpr,
      gpu,
    );
    return {
      ...cell,
      chromeX:
        TILE_BORDER_X + (terminalScrollback > 0 ? TERMINAL_SCROLLBAR_PX : 0),
    };
  }, [terminalFontFamily, terminalFontSize, terminalScrollback, dpr, gpu]);
}

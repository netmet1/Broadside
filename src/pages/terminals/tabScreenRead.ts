/**
 * Reading a terminal's own screen for a tab's "Save as profile": the xterm
 * side of ./tabScrape, which does the reading itself and stays pure.
 */
import type { IMarker, Terminal } from "@xterm/xterm";

import { isPromptLine, type EnteredLine, type ScreenLines } from "./tabScrape";

/** The prompt line Enter was last typed on: a marker that follows the line
 * as the buffer scrolls (and is disposed when it scrolls out of it), and the
 * line's text and the one above it as they read at that moment. */
export type EnteredMark = { marker: IMarker; text: string; above: string };

type Buf = Terminal["buffer"]["normal"];

/** The logical line (wrapped rows joined) that starts at buffer row `start`,
 * and the row after it. */
function lineFrom(buf: Buf, start: number): { text: string; next: number } {
  let text = buf.getLine(start)?.translateToString(true) ?? "";
  let y = start + 1;
  while (y < buf.length && buf.getLine(y)?.isWrapped) {
    text += buf.getLine(y)?.translateToString(true) ?? "";
    y++;
  }
  return { text: text.trimEnd(), next: y };
}

/** The first row of the logical line that holds row `y`. */
function lineStart(buf: Buf, y: number): number {
  while (y > 0 && buf.getLine(y)?.isWrapped) y--;
  return y;
}

/**
 * Called on a typed Enter. When the shell's own screen is up and the cursor's
 * line reads as a prompt, that line is remembered in place of `prev` (which
 * is disposed); otherwise `prev` stands. Only a typed Enter counts: a paste
 * arrives before its text is echoed, so the line would read as an empty
 * prompt.
 */
export function rememberEnter(
  term: Terminal,
  prev: EnteredMark | null,
): EnteredMark | null {
  if (term.buffer.active.type !== "normal") return prev;
  const buf = term.buffer.normal;
  const cursorRow = buf.baseY + buf.cursorY;
  const start = lineStart(buf, cursorRow);
  const text = lineFrom(buf, start).text;
  const above = start > 0 ? lineFrom(buf, lineStart(buf, start - 1)).text : "";
  if (!isPromptLine([above, text], 1)) return prev;
  const marker = term.registerMarker(start - cursorRow);
  if (!marker) return prev;
  prev?.marker.dispose();
  return { marker, text, above };
}

/**
 * The shell's own screen (the normal buffer, even while a full-screen program
 * has the alternate one up) as logical lines, wrapped rows joined, up to the
 * cursor's line, with the remembered Enter line placed among them.
 */
export function readScreenLines(
  term: Terminal,
  mark: EnteredMark | null,
): ScreenLines {
  const buf = term.buffer.normal;
  const cursorRow = buf.baseY + buf.cursorY;
  const markRow =
    mark && !mark.marker.isDisposed && mark.marker.line >= 0
      ? mark.marker.line
      : -1;
  const lines: string[] = [];
  let cursor = 0;
  let entered: EnteredLine | null = null;
  let y = 0;
  while (y < buf.length && y <= cursorRow) {
    const { text, next } = lineFrom(buf, y);
    if (mark && y === markRow) {
      entered = { line: lines.length, text: mark.text, above: mark.above };
    }
    lines.push(text);
    if (cursorRow >= y && cursorRow < next) cursor = lines.length - 1;
    y = next;
  }
  return { lines, cursor, entered };
}

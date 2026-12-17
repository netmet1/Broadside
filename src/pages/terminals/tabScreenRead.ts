/**
 * Reading a terminal's own screen for a tab's "Save as profile": the xterm
 * side of ./tabScrape, which does the reading itself and stays pure.
 */
import type { IDisposable, IMarker, Terminal } from "@xterm/xterm";

import { isCommandLine, type EnteredLine, type ScreenLines } from "./tabScrape";

/**
 * The prompt line Enter was last typed on, as it read at that moment, and
 * where it sits now.
 *
 * While the line is in the buffer, `marker` follows it as the buffer
 * scrolls. xterm disposes a marker when its line is erased: a program that
 * clears the screen without a screen of its own (`top` on Debian sends
 * ESC[H ESC[2J) wipes the prompt it was started from. From then on the line's
 * place is `fence`, a marker on the top row of the screen as it was just
 * after the wipe: everything at or below it was drawn after the Enter, and
 * everything above it before. A later wipe moves the fence down the same way.
 *
 * Not every wipe erases the screen. Windows' console layer (ConPTY) sends
 * PowerShell's `cls` as a cursor home and each line blanked on its own
 * (ESC[H, then ESC[K row by row), which leaves markers in place, so the line
 * is also watched: once the shell has answered the Enter, a change to its text
 * means something has drawn over it, and that counts as a wipe too.
 */
export type EnteredMark = {
  text: string;
  above: string;
  marker: IMarker | null;
  fence: IMarker | null;
  dispose: () => void;
};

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

/** Track `text` (typed on the logical line starting at `start`) through the
 * buffer, as described on EnteredMark. */
function track(
  term: Terminal,
  start: number,
  text: string,
  above: string,
): EnteredMark | null {
  const buf = term.buffer.normal;
  const marker = term.registerMarker(start - (buf.baseY + buf.cursorY));
  if (!marker) return null;
  let done = false;
  let wiped = false;
  // The shell's first answer to the Enter may redraw the line once (PSReadLine
  // drops an inline prediction), so the text is taken again from that first
  // answer before changes count.
  let settled = false;
  const subs: IDisposable[] = [];
  const mark: EnteredMark = {
    text,
    above,
    marker,
    fence: null,
    dispose: () => {
      done = true;
      mark.marker?.dispose();
      mark.fence?.dispose();
      for (const s of subs) s.dispose();
    },
  };
  const onWiped = () => {
    if (done) return;
    wiped = true;
  };
  subs.push(marker.onDispose(() => {
    mark.marker = null;
    onWiped();
  }));
  // The fence goes down once the write that wiped the line has been parsed
  // (a marker made inside the erase would be erased with the rest), and on
  // the shell's own screen: a program may wipe it and switch screens in one
  // write, and the fence waits until it switches back.
  subs.push(term.onWriteParsed(() => {
    if (done || term.buffer.active.type !== "normal") return;
    const m = mark.marker;
    if (m && !m.isDisposed && m.line >= 0) {
      const nb = term.buffer.normal;
      const row = lineStart(nb, m.line);
      const now = lineFrom(nb, row).text;
      const prev = row > 0 ? lineFrom(nb, lineStart(nb, row - 1)).text : "";
      if (!settled && isCommandLine([prev, now], 1)) {
        mark.text = now;
      } else if (!settled || now !== mark.text) {
        mark.marker = null;
        wiped = true;
        m.dispose();
      }
      settled = true;
    }
    if (!wiped) return;
    wiped = false;
    mark.fence?.dispose();
    const fence = term.registerMarker(-term.buffer.normal.cursorY) ?? null;
    mark.fence = fence;
    if (fence) subs.push(fence.onDispose(() => {
      if (mark.fence === fence) mark.fence = null;
      onWiped();
    }));
  }));
  return mark;
}

/**
 * Called on a typed Enter. When the shell's own screen is up and the cursor's
 * line is a prompt with a command on it (not a cd or clear, see
 * isCommandLine), that line is remembered in place of `prev` (which is
 * disposed); otherwise `prev` stands. Only a typed Enter counts: a paste
 * arrives before its text is echoed, so the line would read as an empty
 * prompt.
 */
export function rememberEnter(
  term: Terminal,
  prev: EnteredMark | null,
): EnteredMark | null {
  if (term.buffer.active.type !== "normal") return prev;
  const buf = term.buffer.normal;
  const start = lineStart(buf, buf.baseY + buf.cursorY);
  const text = lineFrom(buf, start).text;
  const above = start > 0 ? lineFrom(buf, lineStart(buf, start - 1)).text : "";
  if (!isCommandLine([above, text], 1)) return prev;
  const mark = track(term, start, text, above);
  if (!mark) return prev;
  prev?.dispose();
  return mark;
}

/**
 * The shell's own screen (the normal buffer, even while a full-screen program
 * has the alternate one up) as logical lines, wrapped rows joined, up to the
 * cursor's line, with where the remembered Enter line belongs among them.
 */
export function readScreenLines(
  term: Terminal,
  mark: EnteredMark | null,
): ScreenLines {
  const buf = term.buffer.normal;
  const cursorRow = buf.baseY + buf.cursorY;
  const live = (m: IMarker | null) =>
    m && !m.isDisposed && m.line >= 0 ? m.line : -1;
  const lineRow = live(mark?.marker ?? null);
  const fenceRow = lineRow < 0 ? live(mark?.fence ?? null) : -1;
  const lines: string[] = [];
  let cursor = 0;
  let entered: EnteredLine | null = null;
  let y = 0;
  while (y < buf.length && y <= cursorRow) {
    const { text, next } = lineFrom(buf, y);
    if (mark && !entered) {
      if (lineRow >= y && lineRow < next) {
        entered = { line: lines.length, text: mark.text, above: mark.above, wiped: false };
      } else if (fenceRow >= y && fenceRow < next) {
        entered = { line: lines.length, text: mark.text, above: mark.above, wiped: true };
      }
    }
    lines.push(text);
    if (cursorRow >= y && cursorRow < next) cursor = lines.length - 1;
    y = next;
  }
  return { lines, cursor, entered };
}

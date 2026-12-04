/**
 * Reset display's redraw: clear a garbled screen without losing anything.
 *
 * xterm's own `reset()` clears the scrollback too, and under a full-screen
 * program that is still running (Claude Code, vim, htop) it also drops the
 * alternate screen and the modes the program turned on, so the program goes
 * on drawing into the shell's screen with no mouse or focus reporting. This
 * leaves all of that alone. The caller then sends Ctrl-L, and the program or
 * the shell draws the screen again.
 */

import type { Terminal } from "@xterm/xterm";

/** Written to `term` (locally, never to the session) to clear its screen. */
export function redrawSequence(term: Terminal): string {
  const buffer = term.buffer.active;
  // A full-screen program: blank its screen and let it repaint. Its modes,
  // attributes and scroll region are its own and stay as they are.
  if (buffer.type === "alternate") return "\x1b[H\x1b[2J";

  // The shell's screen: move it up into the scrollback rather than erase it,
  // as far as its last line with anything on it, so nothing printed is lost.
  let last = -1;
  for (let y = term.rows - 1; y >= 0 && last < 0; y--) {
    if (buffer.getLine(buffer.baseY + y)?.translateToString(true).trim()) last = y;
  }
  // Whole-screen scroll region first: inside a stray one, lines scrolled off
  // its top are dropped instead of kept. Default attributes, so the screen it
  // leaves is not painted with a colour a program left set.
  return (
    "\x1b[r\x1b[0m" +
    `\x1b[${term.rows};1H` +
    "\n".repeat(last + 1) +
    "\x1b[H"
  );
}

/**
 * Slow wheel detents in programs that take the mouse (Copilot, Claude Code,
 * vim with `mouse=a`, tmux) or that run on the alternate screen.
 *
 * xterm (6.0.0) turns a pixel wheel event into rows by the cell height, and
 * scales any event under 50px by 0.3 on the guess that it came from a
 * trackpad. It keeps the fraction and sends one report (or one arrow key) only
 * once a whole row has built up. A Logitech MX Master on macOS sends 12-13px
 * per detent, and macOS marks those events as precise too, so with a 15px cell
 * a slow detent is worth 0.26 rows: four or five detents before the program
 * sees anything. The fraction also outlives a change of direction, so turning
 * back first has to pay off what was left the other way.
 *
 * No field of the event tells that mouse from a trackpad. Timing does: a
 * trackpad, and its momentum, deliver a stream of events a frame apart, while
 * a detent turned slowly stands on its own. So an event that starts a gesture
 * (none for `GESTURE_GAP_MS`, or the direction changed) is one step and is
 * reported at once, and the events that follow it inside the same stream
 * build up at xterm's own trackpad rate. Events of 50px or more, and line or
 * page deltas, are left to xterm, which already handles them at full rate.
 *
 * Only those two paths are touched: in a shell's own scrollback the hook
 * steps aside, so it scrolls exactly as before.
 */

import type { IDisposable, Terminal } from "@xterm/xterm";

/** A gap longer than this ends a gesture. A trackpad stream runs at 8-17ms an
 * event; a slowly turned detent is far apart from the next one. Not yet
 * measured on real hardware: scripts/wheel-test/record.html records the gaps
 * a real mouse and trackpad send. */
export const GESTURE_GAP_MS = 60;
/** xterm's own reduction for small pixel events, kept inside a stream. */
export const STREAM_RATE = 0.3;
/** At this size and above xterm skips its reduction; leave those to it. */
export const FULL_RATE_PX = 50;

const DOM_DELTA_PIXEL = 0;

export type WheelStep = "xterm" | "swallow" | "report";

export interface WheelSample {
  deltaY: number;
  deltaMode: number;
  timeStamp: number;
}

/** The decision for each event, kept apart from the DOM so it can be tested
 * on its own. `cellHeight` is in CSS pixels. */
export function createWheelSteps() {
  let partial = 0;
  let lastTime = Number.NEGATIVE_INFINITY;
  let lastSign = 0;

  return {
    next(ev: WheelSample, cellHeight: number, sensitivity = 1): WheelStep {
      if (ev.deltaY === 0) return "xterm";
      const sign = Math.sign(ev.deltaY);
      const gap = ev.timeStamp - lastTime;
      const fresh = gap > GESTURE_GAP_MS || sign !== lastSign;
      lastTime = ev.timeStamp;
      lastSign = sign;

      if (
        ev.deltaMode !== DOM_DELTA_PIXEL ||
        Math.abs(ev.deltaY) >= FULL_RATE_PX ||
        !(cellHeight > 0)
      ) {
        partial = 0;
        return "xterm";
      }
      if (fresh) {
        partial = 0;
        return "report";
      }
      partial += (Math.abs(ev.deltaY) / cellHeight) * sensitivity * STREAM_RATE;
      if (partial < 1) return "swallow";
      partial %= 1;
      return "report";
    },
    reset() {
      partial = 0;
      lastTime = Number.NEGATIVE_INFINITY;
      lastSign = 0;
    },
  };
}

/** Whether xterm would hand this wheel event to the program rather than
 * scroll its own history. X10 mode reports presses only, never the wheel. */
function programTakesWheel(term: Terminal): boolean {
  const mode = term.modes.mouseTrackingMode;
  return (
    (mode !== "none" && mode !== "x10") ||
    term.buffer.active.type === "alternate"
  );
}

/**
 * Report slow detents at once in `term`. Call before or after `term.open()`:
 * the element is looked up at each event.
 *
 * A step is handed back to xterm as a copy of the event, sized so xterm sends
 * exactly one report for it, so the mouse protocol, encoding, position and
 * modifiers all stay xterm's own. The copy does not bubble, so nothing above
 * the terminal sees a second wheel.
 */
export function attachWheelSteps(term: Terminal): IDisposable {
  const steps = createWheelSteps();
  const ours = new WeakSet<Event>();
  let disposed = false;

  term.attachCustomWheelEventHandler((ev) => {
    if (disposed || ours.has(ev)) return true;
    // Shift is xterm's own (no report), Ctrl/Command is the font zoom.
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey || !programTakesWheel(term)) {
      steps.reset();
      return true;
    }
    const screen = term.element?.querySelector<HTMLElement>(".xterm-screen");
    const cellHeight = screen && term.rows > 0 ? screen.clientHeight / term.rows : 0;
    // xterm's own rate: Alt multiplies it, as it does for xterm.
    const sensitivity =
      (term.options.scrollSensitivity ?? 1) *
      (ev.altKey ? (term.options.fastScrollSensitivity ?? 5) : 1);

    const step = steps.next(ev, cellHeight, sensitivity);
    if (step === "xterm") return true;
    // Ours now, so cancel it the way xterm cancels a wheel it hands to the
    // program. Returning false skips that on the alternate screen, and the
    // event would bubble on and could scroll whatever holds the terminal.
    ev.preventDefault();
    ev.stopPropagation();
    if (step === "swallow" || !term.element) return false;

    // Over a full row and over xterm's 50px line, whatever fraction xterm
    // still holds, so xterm's own count can only come out non-zero.
    const size = Math.max(FULL_RATE_PX, (3 * cellHeight) / Math.min(1, sensitivity));
    const copy = new WheelEvent("wheel", {
      deltaY: Math.sign(ev.deltaY) * size,
      deltaMode: DOM_DELTA_PIXEL,
      clientX: ev.clientX,
      clientY: ev.clientY,
      screenX: ev.screenX,
      screenY: ev.screenY,
      altKey: ev.altKey,
      buttons: ev.buttons,
      bubbles: false,
      cancelable: true,
    });
    ours.add(copy);
    term.element.dispatchEvent(copy);
    return false;
  });

  return {
    dispose() {
      disposed = true;
      steps.reset();
    },
  };
}

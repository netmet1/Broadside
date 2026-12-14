/**
 * The page the wheel test drives: the real xterm from node_modules, with and
 * without `attachWheelSteps`, fed wheel events the way the browser delivers
 * them. Every scenario builds a fresh terminal, so nothing carries over.
 */

import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";

import { attachWheelSteps } from "@/lib/terminalWheel";

export type WheelInput = {
  deltaY: number;
  deltaX?: number;
  deltaMode?: number;
  /** Wait this long before the event, in ms. */
  gap: number;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  /** Write this to the terminal before the event (a mode change). */
  write?: string;
};

export type Scenario = {
  fix: boolean;
  fontSize?: number;
  /** Sequences the program would send first: mouse modes, the alt screen. */
  setup: string;
  /** Lines of output first, so the normal screen has scrollback. */
  lines?: number;
  events: WheelInput[];
  /** Dispose the helper before the events. */
  disposeFirst?: boolean;
};

export type Result = {
  text: string[];
  binary: string[];
  viewportY: number;
  /** The bottom of the scrollback, where viewportY starts. */
  baseY: number;
  /** Events that bubbled out of the terminal to the page around it. */
  escaped: number;
  /** Events the terminal left uncancelled, free to scroll the page. */
  uncancelled: number;
  cellHeight: number;
  dpr: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function write(term: Terminal, data: string) {
  await new Promise<void>((r) => term.write(data, r));
}

async function run(s: Scenario): Promise<Result> {
  const host = document.createElement("div");
  host.style.cssText = "width:800px;height:400px;position:absolute;left:0;top:0";
  document.body.replaceChildren(host);
  const term = new Terminal({ fontSize: s.fontSize ?? 15, rows: 20, cols: 80 });
  term.open(host);
  const helper = s.fix ? attachWheelSteps(term) : null;
  if (s.disposeFirst) helper?.dispose();

  const text: string[] = [];
  const binary: string[] = [];
  term.onData((d) => text.push(d));
  term.onBinary((d) => binary.push(d));

  for (let i = 0; i < (s.lines ?? 0); i++) await write(term, `line ${i}\r\n`);
  await write(term, s.setup);
  await sleep(50);

  let escaped = 0;
  let uncancelled = 0;
  host.addEventListener("wheel", () => escaped++);

  // Aimed at the screen, as a real wheel is, so the event passes xterm's
  // scrollable viewport on its way up to the terminal element.
  const screen = host.querySelector<HTMLElement>(".xterm-screen")!;
  const box = screen.getBoundingClientRect();
  for (const ev of s.events) {
    await sleep(ev.gap);
    if (ev.write) await write(term, ev.write);
    const wheel = new WheelEvent("wheel", {
      deltaY: ev.deltaY,
      deltaX: ev.deltaX ?? 0,
      deltaMode: ev.deltaMode ?? 0,
      clientX: box.left + 100,
      clientY: box.top + 60,
      shiftKey: ev.shiftKey,
      ctrlKey: ev.ctrlKey,
      altKey: ev.altKey,
      bubbles: true,
      cancelable: true,
    });
    // The viewport reads the legacy wheelDelta, which a constructed event
    // leaves at 0. Chromium's own: 120 for a 100px notch, sign flipped.
    Object.defineProperty(wheel, "wheelDeltaY", { value: -ev.deltaY * 1.2 });
    Object.defineProperty(wheel, "wheelDeltaX", { value: -(ev.deltaX ?? 0) * 1.2 });
    if (screen.dispatchEvent(wheel)) uncancelled++;
  }
  await sleep(50);
  const result: Result = {
    text,
    binary,
    viewportY: term.buffer.active.viewportY,
    baseY: term.buffer.active.baseY,
    escaped,
    uncancelled,
    cellHeight: screen.clientHeight / term.rows,
    dpr: window.devicePixelRatio,
  };
  helper?.dispose();
  term.dispose();
  return result;
}

(window as unknown as { __run: typeof run }).__run = run;
(window as unknown as { __ready: boolean }).__ready = true;

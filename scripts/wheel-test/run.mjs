/**
 * Regression test for slow wheel detents in programs that take the mouse
 * (`src/lib/terminalWheel.ts`).
 *
 *   node scripts/wheel-test/run.mjs            the checks, with the helper
 *   node scripts/wheel-test/run.mjs --control  the same checks without it,
 *                                              which must fail (v1.6.0)
 *
 * The real xterm runs in a headless Edge or Chrome (the one the help PDF
 * uses), fed wheel events with real gaps between them, and every check
 * compares what reached the program. Nothing is installed for it.
 */

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const here = fileURLToPath(new URL(".", import.meta.url));
const outDir = fileURLToPath(new URL("../../node_modules/.cache/wheel-test", import.meta.url));
const control = process.argv.includes("--control");

const BROWSERS = [
  process.env.BROADSIDE_CHROME,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the page and the browser ------------------------------------------

await build({ configFile: join(here, "vite.config.mjs") });

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer((req, res) => {
  const path = join(outDir, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!path.startsWith(outDir) || !existsSync(path)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" });
  res.end(readFileSync(path));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const pageUrl = `http://127.0.0.1:${server.address().port}/index.html`;

const exe = BROWSERS.find((p) => existsSync(p));
if (!exe) throw new Error("No Edge or Chrome found; set BROADSIDE_CHROME.");
const profile = mkdtempSync(join(tmpdir(), "broadside-wheel-test-"));
const browser = spawn(
  exe,
  [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--disable-extensions",
    "about:blank",
  ],
  { stdio: "ignore", windowsHide: true },
);

let ws;
let nextId = 1;
const pending = new Map();
function send(method, params = {}, sessionId) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params, sessionId }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

let session;
async function evaluate(expression) {
  const r = await send(
    "Runtime.evaluate",
    { expression, awaitPromise: true, returnByValue: true },
    session,
  );
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "page error");
  return r.result.value;
}

async function setDpr(dpr) {
  await send(
    "Emulation.setDeviceMetricsOverride",
    { width: 1000, height: 700, deviceScaleFactor: dpr, mobile: false },
    session,
  );
}

// ---- reading what reached the program ------------------------------------

/** Wheel reports, as "up"/"down", from either encoding. */
function wheelReports(r) {
  const out = [];
  for (const d of r.text) {
    for (const m of d.matchAll(/\x1b\[<(\d+);(\d+);(\d+)M/g)) {
      const b = Number(m[1]);
      if (b & 64) out.push({ dir: b & 1 ? "down" : "up", code: m[0] });
    }
  }
  for (const d of r.binary) {
    for (let i = 0; i + 5 < d.length + 1; i++) {
      if (d.startsWith("\x1b[M", i)) {
        const b = d.charCodeAt(i + 3) - 32;
        if (b & 64) out.push({ dir: b & 1 ? "down" : "up", code: d.slice(i, i + 6) });
        i += 5;
      }
    }
  }
  return out;
}

function arrows(r) {
  return r.text.join("").match(/\x1b[[O][AB]/g)?.map((s) => (s.endsWith("A") ? "up" : "down")) ?? [];
}

// ---- scenarios ------------------------------------------------------------

const SGR = "\x1b[?1000h\x1b[?1006h";
const VT200 = "\x1b[?1000h"; // presses, releases and the wheel, original encoding
const X10 = "\x1b[?9h"; // presses only: never the wheel
const ALT = "\x1b[?1049h";
const DETENT_GAP = 140; // a slowly turned detent
const STREAM_GAP = 10; // a trackpad, a frame apart

const detents = (n, deltaY, gap = DETENT_GAP) => Array.from({ length: n }, () => ({ deltaY, gap }));

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok, detail });

async function both(scenario) {
  const json = JSON.stringify(scenario);
  const fixed = await evaluate(`__run(${json.replace('"fix":true', `"fix":${!control}`)})`);
  const before = await evaluate(`__run(${json.replace('"fix":true', '"fix":false')})`);
  return { fixed, before };
}

async function runAll() {
  await setDpr(1);

  // 1. The measured case: 13px and 12px slow detents, both directions.
  for (const [px, n] of [[13, 13], [12, 5], [-13, 13], [-12, 5]]) {
    const { fixed, before } = await both({ fix: true, setup: SGR, events: detents(n, px) });
    const got = wheelReports(fixed);
    const dir = px > 0 ? "down" : "up";
    check(
      `slow ${px}px detents: one report each`,
      got.length === n && got.every((g) => g.dir === dir),
      `${got.length}/${n} reports (v1.6.0: ${wheelReports(before).length}), cell ${fixed.cellHeight.toFixed(1)}px`,
    );
  }

  // 2. Reversal with a remainder left over: the first event back counts.
  {
    const events = [...detents(2, 13), ...detents(2, 13, STREAM_GAP), ...detents(1, -13, STREAM_GAP), ...detents(2, -13)];
    const { fixed } = await both({ fix: true, setup: SGR, events });
    const dirs = wheelReports(fixed).map((g) => g.dir);
    check(
      "reversal mid-stream reports at once, no dead zone",
      dirs.indexOf("up") === dirs.filter((d) => d === "down").length && dirs.filter((d) => d === "up").length === 3,
      dirs.join(","),
    );
  }

  // 3. Separate gestures after a pause each start fresh.
  {
    const events = [...detents(3, 4, STREAM_GAP), ...detents(3, 4, STREAM_GAP).map((e, i) => (i === 0 ? { ...e, gap: 300 } : e))];
    const { fixed } = await both({ fix: true, setup: SGR, events });
    check("a pause starts a new gesture", wheelReports(fixed).length === 2, `${wheelReports(fixed).length} reports`);
  }

  // 4. A trackpad stream keeps xterm's damping: one step to start, then the
  //    same build-up xterm has.
  {
    const events = detents(60, 2, STREAM_GAP);
    const { fixed, before } = await both({ fix: true, setup: SGR, events });
    const f = wheelReports(fixed).length;
    const b = wheelReports(before).length;
    check("trackpad stream stays damped", f >= 1 && f <= b + 1, `${f} reports for 60 events (v1.6.0: ${b})`);
  }

  // 5. Fast spins and line/page deltas are xterm's, unchanged.
  for (const [name, events] of [
    ["fast spin (120-400px)", [120, 250, 412, 300, 180, 90].map((deltaY) => ({ deltaY, gap: STREAM_GAP }))],
    ["line mode", detents(5, 3).map((e) => ({ ...e, deltaMode: 1 }))],
    ["page mode", detents(3, 1).map((e) => ({ ...e, deltaMode: 2 }))],
  ]) {
    const { fixed, before } = await both({ fix: true, setup: SGR, events });
    const f = wheelReports(fixed).map((g) => g.code).join("");
    const b = wheelReports(before).map((g) => g.code).join("");
    check(`${name}: same reports as v1.6.0`, f === b && f.length > 0, `${wheelReports(fixed).length} vs ${wheelReports(before).length}`);
  }

  // 6. Nothing vertical: nothing sent.
  {
    const events = [{ deltaY: 0, gap: DETENT_GAP }, { deltaY: 0, deltaX: 13, gap: DETENT_GAP }];
    const { fixed } = await both({ fix: true, setup: SGR, events });
    check("zero and horizontal deltas send nothing", wheelReports(fixed).length === 0, `${wheelReports(fixed).length}`);
  }

  // 7. Position and encoding are xterm's: a step reads the same as a full-size
  //    report from the same spot, in SGR and in the original encoding.
  for (const [name, setup] of [["SGR", SGR], ["original encoding", VT200]]) {
    const step = await evaluate(`__run(${JSON.stringify({ fix: !control, setup, events: detents(1, 13) })})`);
    const full = await evaluate(`__run(${JSON.stringify({ fix: false, setup, events: detents(1, 120) })})`);
    const a = wheelReports(step).map((g) => g.code);
    const b = wheelReports(full).map((g) => g.code);
    check(`${name}: same report bytes and position`, a.length === 1 && a[0] === b[0], JSON.stringify(a));
  }

  // 8. Modifiers. Shift and Ctrl stay xterm's (Ctrl is the font zoom in the
  //    app); Alt reaches the program as Alt.
  {
    const shift = await both({ fix: true, setup: SGR, events: detents(3, 13).map((e) => ({ ...e, shiftKey: true })) });
    check("shift: same as v1.6.0", wheelReports(shift.fixed).length === wheelReports(shift.before).length, `${wheelReports(shift.fixed).length}`);
    const ctrl = await both({ fix: true, setup: SGR, events: detents(3, 13).map((e) => ({ ...e, ctrlKey: true })) });
    check("ctrl: same as v1.6.0", wheelReports(ctrl.fixed).map((g) => g.code).join() === wheelReports(ctrl.before).map((g) => g.code).join(), "");
    const alt = await both({ fix: true, setup: SGR, events: detents(2, 13).map((e) => ({ ...e, altKey: true })) });
    const codes = wheelReports(alt.fixed);
    check("alt: one report each, with the Alt bit", codes.length === 2 && codes.every((g) => /\x1b\[<73;/.test(g.code)), JSON.stringify(codes.map((g) => g.code)));
  }

  // 9. Alternate screen without mouse reporting (less, vim without mouse):
  //    one arrow per detent.
  {
    const { fixed, before } = await both({ fix: true, setup: ALT, events: detents(6, 13) });
    const a = arrows(fixed);
    check("alt screen: one arrow per slow detent", a.length === 6 && a.every((d) => d === "down"), `${a.length} (v1.6.0: ${arrows(before).length})`);
  }

  // 10. A shell's own scrollback: untouched.
  {
    const { fixed, before } = await both({ fix: true, setup: "", lines: 200, events: detents(6, -13) });
    check(
      "shell scrollback: nothing sent, same scrolling as v1.6.0",
      fixed.text.length === 0 &&
        fixed.viewportY === before.viewportY &&
        fixed.viewportY < fixed.baseY &&
        fixed.escaped === before.escaped &&
        fixed.uncancelled === before.uncancelled,
      `viewportY ${fixed.viewportY} vs ${before.viewportY}, bottom ${fixed.baseY}`,
    );
  }

  // 11. Mode changes: the program turning the mouse off mid-way, and a
  //     disposed helper, are both plain xterm again.
  {
    const events = [...detents(2, 13), { deltaY: 13, gap: DETENT_GAP, write: "\x1b[?1000l\x1b[?1006l" }, ...detents(2, 13)];
    const { fixed } = await both({ fix: true, setup: SGR, events });
    check("mouse turned off mid-way: no reports after", wheelReports(fixed).length === 2, `${wheelReports(fixed).length}`);
    const gone = await evaluate(`__run(${JSON.stringify({ fix: true, disposeFirst: true, setup: SGR, events: detents(6, 13) })})`);
    const plain = await evaluate(`__run(${JSON.stringify({ fix: false, setup: SGR, events: detents(6, 13) })})`);
    check("disposed helper: same as v1.6.0", wheelReports(gone).length === wheelReports(plain).length, `${wheelReports(gone).length}`);
  }

  // 12. Other cell heights and display scales.
  for (const [fontSize, dpr] of [[10, 1], [24, 1], [15, 2], [18, 1.5]]) {
    await setDpr(dpr);
    const { fixed, before } = await both({ fix: true, fontSize, setup: SGR, events: detents(6, 13) });
    check(
      `font ${fontSize}px at ${dpr}x: one report per detent`,
      wheelReports(fixed).length === 6,
      `${wheelReports(fixed).length} (v1.6.0: ${wheelReports(before).length}), cell ${fixed.cellHeight.toFixed(1)}px, dpr ${fixed.dpr}`,
    );
  }
  await setDpr(1);

  // 13. Windows' wheel: 100px a notch. Unchanged.
  {
    const { fixed, before } = await both({ fix: true, setup: SGR, events: detents(5, 100) });
    check("Windows notches (100px): same as v1.6.0", wheelReports(fixed).length === wheelReports(before).length && wheelReports(fixed).length === 5, `${wheelReports(fixed).length}`);
  }

  // 14. A wheel the program gets stays in the terminal, cancelled, as in
  //     v1.6.0: otherwise it bubbles on and can scroll the page around it.
  for (const [name, setup, events] of [
    ["alt screen, slow detents", ALT, detents(4, 13)],
    ["alt screen, trackpad stream", ALT, detents(20, 2, STREAM_GAP)],
    ["mouse reporting, slow detents", SGR, detents(4, 13)],
    ["mouse reporting, trackpad stream", SGR, detents(20, 2, STREAM_GAP)],
  ]) {
    const { fixed, before } = await both({ fix: true, setup, events });
    check(
      `${name}: kept in the terminal`,
      fixed.escaped === 0 && fixed.uncancelled === 0 && before.escaped === 0 && before.uncancelled === 0,
      `escaped ${fixed.escaped}, uncancelled ${fixed.uncancelled} (v1.6.0: ${before.escaped}, ${before.uncancelled})`,
    );
  }

  // 15. X10 reports presses only, never the wheel, so on the normal screen the
  //     wheel is the scrollback's: up, back down, then on past the bottom.
  {
    const events = [...detents(3, -13), ...detents(3, 13), ...detents(3, 13)];
    const { fixed, before } = await both({ fix: true, setup: X10, lines: 200, events });
    check(
      "X10 (presses only): the wheel scrolls history as in v1.6.0",
      wheelReports(fixed).length === 0 &&
        fixed.text.length === 0 &&
        fixed.viewportY === before.viewportY &&
        fixed.escaped === before.escaped &&
        fixed.uncancelled === before.uncancelled,
      `viewportY ${fixed.viewportY} vs ${before.viewportY}, escaped ${fixed.escaped} vs ${before.escaped}, uncancelled ${fixed.uncancelled} vs ${before.uncancelled}`,
    );
  }

  // 16. Alt multiplies xterm's rate (fastScrollSensitivity); a stream with it
  //     held builds up at that rate, not the plain one.
  {
    const events = detents(60, 2, STREAM_GAP).map((e) => ({ ...e, altKey: true }));
    const { fixed, before } = await both({ fix: true, setup: SGR, events });
    const f = wheelReports(fixed).length;
    const b = wheelReports(before).length;
    check("alt trackpad stream: xterm's fast rate", b > 3 && Math.abs(f - b) <= 1, `${f} reports for 60 events (v1.6.0: ${b})`);
  }
}

// ---- go -------------------------------------------------------------------

let failed = 0;
try {
  const deadline = Date.now() + 25_000;
  let port;
  while (!port && Date.now() < deadline) {
    const f = join(profile, "DevToolsActivePort");
    if (existsSync(f)) port = Number(readFileSync(f, "utf8").split("\n")[0]);
    else await sleep(100);
  }
  if (!port) throw new Error("The browser did not start a devtools port.");
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.addEventListener("open", r, { once: true });
    ws.addEventListener("error", j, { once: true });
  });
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  });
  const { targetId } = await send("Target.createTarget", { url: pageUrl });
  ({ sessionId: session } = await send("Target.attachToTarget", { targetId, flatten: true }));
  while (!(await evaluate("window.__ready === true"))) await sleep(100);

  await runAll();
  for (const c of checks) {
    if (!c.ok) failed++;
    console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}  ${c.detail ?? ""}`);
  }
  console.log(`\n${checks.length - failed}/${checks.length} passed${control ? " (control: v1.6.0, failures expected)" : ""}`);
} finally {
  ws?.close();
  browser.kill();
  server.close();
  await sleep(300);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // The browser may still hold a file for a moment; the OS temp cleanup has it.
  }
}
process.exit(failed && !control ? 1 : 0);

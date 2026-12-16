/**
 * Checks for the Terminals tab's pure helpers: how tabs are numbered, and
 * anything else under `src/pages/terminals/` that needs no DOM.
 *
 *   npm run test:terminals
 *
 * Runs every `*.check.mjs` beside this file, so a new area adds a file and
 * touches nothing else. Node runs the TypeScript itself (type stripping, Node
 * 22.18 or later). Nothing is built or installed for it.
 */

import { readdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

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

for (const file of readdirSync(here).filter((f) => f.endsWith(".check.mjs")).sort()) {
  const mod = await import(pathToFileURL(`${here}/${file}`).href);
  mod.default(check);
}

console.log(`${passed} passed, ${failed} failed`);
// exitCode, not process.exit(): exiting at once tripped a libuv assertion on
// Node 24 for Windows now and then, and the run reported 127 for a pass.
process.exitCode = failed ? 1 : 0;

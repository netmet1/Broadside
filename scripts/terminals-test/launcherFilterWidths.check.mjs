// The + launcher's filter (src/lib/launcherFilter.ts) and column widths
// (src/lib/launcherWidths.ts).

import {
  FILTER_MIN_ITEMS,
  filterItems,
  matchesQuery,
  queryWords,
} from "../../src/lib/launcherFilter.ts";
import { MAX_WINDOW_SHARE, shareWidths } from "../../src/lib/launcherWidths.ts";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const show = (x) => JSON.stringify(x);

export default function (check) {
  // Filter.
  check("the box shows past ten", FILTER_MIN_ITEMS === 10);
  check("words split on any space, lower-cased", same(queryWords("  Prod\tDB  "), ["prod", "db"]));
  check("empty query matches everything", matchesQuery("   ", ["x"]));
  check("case is ignored", matchesQuery("PROD", ["prod-db"]));
  check("every word must match", !matchesQuery("prod web", ["prod-db"]));
  check("words match in any order, in any field", matchesQuery("22 prod", ["prod-db", "root@10.0.0.1:22"]));
  check("null and empty fields are skipped", matchesQuery("a", [null, undefined, "", "a"]));
  check("no fields, no match", !matchesQuery("a", [null, ""]));
  check(
    "a word cannot span two fields",
    !matchesQuery("ab", ["a", "b"]),
  );
  const items = [
    { n: "alpha", c: "npm run dev" },
    { n: "beta", c: "" },
    { n: "gamma", c: "npm test" },
  ];
  check(
    "filter keeps the list's order",
    same(filterItems(items, "npm", (i) => [i.n, i.c]).map((i) => i.n), ["alpha", "gamma"]),
  );
  const all = filterItems(items, "", (i) => [i.n]);
  check("empty query returns a copy of the whole list", same(all, items) && all !== items);

  // Widths.
  check("no room past the base: every column at base", same(shareWidths([500, 300], 256, 400), [256, 256]));
  check("all fit: each gets what it needs", same(shareWidths([300, 200], 256, 1000), [300, 256]));
  check("never below base", same(shareWidths([0, 100], 256, 1000), [256, 256]));
  check("a single column is capped by the budget", same(shareWidths([900], 224, 600), [600]));
  const w = shareWidths([300, 900], 256, 800);
  check(
    "the short column takes its need, the long one the rest",
    same(w, [300, 500]),
    show(w),
  );
  const even = shareWidths([900, 900], 256, 800);
  check("two long columns share evenly", same(even, [400, 400]), show(even));
  const three = shareWidths([260, 900, 900], 200, 900);
  check(
    "what a column leaves goes to the others",
    same(three, [260, 320, 320]),
    show(three),
  );
  check(
    "the total never passes the budget",
    shareWidths([1000, 700, 400], 200, 1100).reduce((a, b) => a + b, 0) <= 1100,
  );
  check("the menu may take three quarters of the window", MAX_WINDOW_SHARE === 0.75);
  // Smoke 99-3 W1: a window 1600 wide, two columns, a long name in each. Half
  // the window cut both; three quarters shows both whole.
  const budget = (share) => 1600 * share - 18;
  const needs = [554, 450];
  check("W1: half the window cut the long names", !same(shareWidths(needs, 256, budget(0.5)), needs));
  const w1 = shareWidths(needs, 256, budget(MAX_WINDOW_SHARE));
  check("W1: three quarters shows them whole", same(w1, needs), show(w1));
}

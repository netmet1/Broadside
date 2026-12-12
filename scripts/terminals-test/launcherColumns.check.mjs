// Where the + launcher's sections sit (src/lib/launcherColumns.ts).

import {
  columnsFromOrder,
  defaultColumns,
  foldColumns,
  moveSection,
  normalizeColumns,
} from "../../src/lib/launcherColumns.ts";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const show = (x) => JSON.stringify(x);
const ALL = ["shells", "hosts", "profiles", "templates", "serial"];
const every = (cols) => same([...cols.flat()].sort(), [...ALL].sort());

export default function (check) {
  // Defaults.
  check("1 column is the old single order", same(defaultColumns(1), [ALL]));
  check(
    "2 columns: shells and hosts left, the rest right",
    same(defaultColumns(2), [
      ["shells", "hosts"],
      ["profiles", "templates", "serial"],
    ]),
  );
  check("3 columns hold every section", every(defaultColumns(3)) && defaultColumns(3).length === 3);
  check("a bad count is the default (2)", same(defaultColumns(7), defaultColumns(2)));
  const d = defaultColumns(2);
  d[0].push("serial");
  check("defaults are fresh copies", same(defaultColumns(2)[0], ["shells", "hosts"]));

  // Folding: lowering the setting, or a narrow window.
  const three = [["serial", "shells"], ["hosts"], ["templates", "profiles"]];
  check(
    "3 to 2 moves column 3 under column 2, in order",
    same(foldColumns(three, 2), [["serial", "shells"], ["hosts", "templates", "profiles"]]),
    show(foldColumns(three, 2)),
  );
  check(
    "3 to 1 stacks everything, in column order",
    same(foldColumns(three, 1), [["serial", "shells", "hosts", "templates", "profiles"]]),
  );
  check("folding to more columns changes nothing", same(foldColumns(three, 3), three));
  check("folding does not touch its input", same(three, [["serial", "shells"], ["hosts"], ["templates", "profiles"]]));

  // Moving.
  const two = defaultColumns(2);
  const serialTop = moveSection(two, "serial", { kind: "beside", of: "shells", side: "before" });
  check(
    "serial to the top of column 1",
    same(serialTop, [["serial", "shells", "hosts"], ["profiles", "templates"]]),
    show(serialTop),
  );
  const toBottom = moveSection(two, "shells", { kind: "beside", of: "serial", side: "after" });
  check(
    "to the bottom of another column",
    same(toBottom, [["hosts"], ["profiles", "templates", "serial", "shells"]]),
    show(toBottom),
  );
  const emptied = moveSection(
    moveSection(two, "shells", { kind: "beside", of: "profiles", side: "before" }),
    "hosts",
    { kind: "beside", of: "profiles", side: "after" },
  );
  check(
    "a column left empty goes away",
    same(emptied, [["shells", "profiles", "hosts", "templates", "serial"]]),
    show(emptied),
  );
  const fresh = moveSection(two, "hosts", { kind: "new" });
  check(
    "the new-column slot adds a column at the right",
    same(fresh, [["shells"], ["profiles", "templates", "serial"], ["hosts"]]),
    show(fresh),
  );
  check(
    "a drop beside itself changes nothing",
    same(moveSection(two, "hosts", { kind: "beside", of: "hosts", side: "after" }), two),
  );
  const within = moveSection(two, "serial", { kind: "beside", of: "profiles", side: "before" });
  check(
    "moving within a column",
    same(within, [["shells", "hosts"], ["serial", "profiles", "templates"]]),
    show(within),
  );
  check(
    "moving the only section into a new column changes nothing that matters",
    same(moveSection([["shells", "hosts"], ["serial"]], "serial", { kind: "new" }), [["shells", "hosts"], ["serial"]]),
  );

  // Reading what was stored.
  check("garbage is the default", same(normalizeColumns("x", 2), defaultColumns(2)));
  check("an empty placement is the default", same(normalizeColumns([[], []], 3), defaultColumns(3)));
  const messy = normalizeColumns([["hosts", "bogus", "hosts"], [], ["shells"]], 3);
  check(
    "unknown and repeated names go, empty columns go, missing sections join the last column",
    same(messy, [["hosts"], ["shells", "profiles", "templates", "serial"]]),
    show(messy),
  );
  check(
    "a stored placement wider than the setting is folded",
    same(normalizeColumns(three, 2), foldColumns(three, 2)),
  );

  // The single order earlier builds kept.
  const old = ["templates", "profiles", "hosts", "shells"];
  check(
    "an old order at 2 columns keeps its order within each default column",
    same(columnsFromOrder(old, 2), [["hosts", "shells"], ["templates", "profiles", "serial"]]),
    show(columnsFromOrder(old, 2)),
  );
  check(
    "an old order at 1 column is that order with serial last",
    same(columnsFromOrder(old, 1), [["templates", "profiles", "hosts", "shells", "serial"]]),
  );
  check(
    "an old order missing a section still places it",
    every(columnsFromOrder(["hosts"], 3)),
  );
}

/**
 * Where the sections of the Terminals "+" launcher sit: which column, and in
 * what order down it. Pure, so the arithmetic can be checked in plain Node
 * (scripts/terminals-test); the storage and the menu are in
 * lib/launcherSections and pages/terminals/useLauncherLayout.
 *
 * **The owner places the sections.** Each one belongs to a column and stays in
 * it until it is dragged somewhere else. Nothing flows from one column to the
 * next on its own: a flowing layout reflowed under the pointer whenever a
 * section rolled up, which is the moment you are aiming at the menu.
 *
 * **A placement never holds an empty column.** The columns drawn are the ones
 * with something in them, so dragging the last section out of a column takes
 * the column away, and the number in Settings is the most the menu will use,
 * not how many it always draws.
 */

/** A section of the launcher. "serial" became one in 1.7.0; before that it
 * was pinned to the bottom of the menu. */
export type LauncherSection =
  | "shells"
  | "hosts"
  | "profiles"
  | "templates"
  | "serial";

/** Every section, in the menu's single-column order. */
export const LAUNCHER_SECTIONS: readonly LauncherSection[] = [
  "shells",
  "hosts",
  "profiles",
  "templates",
  "serial",
];

/** Columns, left to right, each a list of sections top to bottom. */
export type LauncherColumns = LauncherSection[][];

export const MIN_LAUNCHER_COLUMNS = 1;
export const MAX_LAUNCHER_COLUMNS = 3;
export const DEFAULT_LAUNCHER_COLUMNS = 2;

/**
 * Which column each section starts in, for each number of columns. Two: this
 * machine and the machines you saved on the left, the saved ways of opening
 * things on the right. Three: the two short lists of things plugged into or
 * running on this machine, the hosts on their own (the longest list on most
 * machines), then profiles and templates.
 */
const DEFAULT_SPLIT: Record<number, LauncherColumns> = {
  1: [["shells", "hosts", "profiles", "templates", "serial"]],
  2: [
    ["shells", "hosts"],
    ["profiles", "templates", "serial"],
  ],
  3: [["shells", "serial"], ["hosts"], ["profiles", "templates"]],
};

/** A whole number of columns within the allowed range; anything else is the
 * default. */
export function clampColumnCount(n: unknown): number {
  return typeof n === "number" &&
    Number.isInteger(n) &&
    n >= MIN_LAUNCHER_COLUMNS &&
    n <= MAX_LAUNCHER_COLUMNS
    ? n
    : DEFAULT_LAUNCHER_COLUMNS;
}

/** The built-in placement for `count` columns. A fresh copy every time. */
export function defaultColumns(count: number): LauncherColumns {
  return DEFAULT_SPLIT[clampColumnCount(count)]!.map((c) => [...c]);
}

/** `columns` with every column past the `count`th moved, in order, to the
 * bottom of the last one kept. What lowering the setting does to the saved
 * placement, and what a window too narrow for the columns does to the one on
 * screen. Nothing is lost. */
export function foldColumns(
  columns: LauncherColumns,
  count: number,
): LauncherColumns {
  const keep = Math.max(1, count);
  if (columns.length <= keep) return columns.map((c) => [...c]);
  const head = columns.slice(0, keep).map((c) => [...c]);
  head[keep - 1]!.push(...columns.slice(keep).flat());
  return head;
}

/**
 * A stored placement made safe to draw: every known section exactly once,
 * nothing unknown, no empty column, at most `count` columns. A section the
 * stored value does not mention (one a later build added) goes to the bottom
 * of the last column, the way the old single order put it at the end.
 * Anything that is not a placement at all gives the default.
 */
export function normalizeColumns(
  raw: unknown,
  count: number,
): LauncherColumns {
  if (!Array.isArray(raw)) return defaultColumns(count);
  const seen = new Set<LauncherSection>();
  const columns: LauncherColumns = [];
  for (const col of raw) {
    if (!Array.isArray(col)) continue;
    const kept: LauncherSection[] = [];
    for (const s of col) {
      if (
        LAUNCHER_SECTIONS.includes(s as LauncherSection) &&
        !seen.has(s as LauncherSection)
      ) {
        seen.add(s as LauncherSection);
        kept.push(s as LauncherSection);
      }
    }
    if (kept.length > 0) columns.push(kept);
  }
  if (columns.length === 0) return defaultColumns(count);
  const missing = LAUNCHER_SECTIONS.filter((s) => !seen.has(s));
  columns[columns.length - 1]!.push(...missing);
  return foldColumns(columns, clampColumnCount(count));
}

/**
 * The placement for the single order earlier builds kept: each section goes
 * to the column the default split gives it, in the order it was dragged into.
 * So a menu someone arranged keeps its arrangement within each column, and
 * reads as the two (or three) columns everyone else gets. Serial, which the
 * old order never held, comes last, as it always was.
 */
export function columnsFromOrder(
  order: readonly LauncherSection[],
  count: number,
): LauncherColumns {
  const split = defaultColumns(count);
  const full = [
    ...order.filter((s, i) => LAUNCHER_SECTIONS.includes(s) && order.indexOf(s) === i),
    ...LAUNCHER_SECTIONS.filter((s) => !order.includes(s)),
  ];
  return split.map((col) => full.filter((s) => col.includes(s)));
}

/** Where a dragged section lands: beside another one (above or below it), or
 * in a new column at the right. */
export type SectionDropTarget =
  | { kind: "beside"; of: LauncherSection; side: "before" | "after" }
  | { kind: "new" };

/** `columns` with `section` moved to `target`. A column it leaves empty goes
 * away. A drop beside itself changes nothing. */
export function moveSection(
  columns: LauncherColumns,
  section: LauncherSection,
  target: SectionDropTarget,
): LauncherColumns {
  if (target.kind === "beside" && target.of === section) {
    return columns.map((c) => [...c]);
  }
  const without = columns.map((c) => c.filter((s) => s !== section));
  if (target.kind === "new") {
    return [...without.filter((c) => c.length > 0), [section]];
  }
  const col = without.findIndex((c) => c.includes(target.of));
  if (col === -1) return columns.map((c) => [...c]);
  const at = without[col]!.indexOf(target.of);
  without[col]!.splice(target.side === "before" ? at : at + 1, 0, section);
  return without.filter((c) => c.length > 0);
}

/** Whether two placements are the same, column by column. */
export function sameColumns(a: LauncherColumns, b: LauncherColumns): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

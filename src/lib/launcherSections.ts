import { useCallback, useEffect, useRef, useState } from "react";

import {
  LAUNCHER_SECTIONS,
  clampColumnCount,
  columnsFromOrder,
  defaultColumns,
  foldColumns,
  normalizeColumns,
  sameColumns,
  type LauncherColumns,
  type LauncherSection,
} from "@/lib/launcherColumns";

export type { LauncherSection } from "@/lib/launcherColumns";

/** Which sections of the Terminals "+" launcher are rolled up.
 *
 * The menu grew a section at a time: the shells it can spawn, then saved
 * profiles, then serial ports, and now the hosts, and on a machine with a dozen
 * of each it is a long menu to move through when you only ever open one kind of
 * thing. Rolling a section away is a per-machine view preference, so
 * localStorage, alongside the Hosts-tab side and the grid settings.
 *
 * Collapsed is the exception and expanded is the default: a section missing
 * from the stored list is open, so a build that adds another one shows it the
 * first time rather than hiding it behind a preference nobody set. */
const COLLAPSED_KEY = "launcher-collapsed";

const KNOWN = LAUNCHER_SECTIONS;

/** How many columns the menu may use, from Settings > Appearance. */
const COUNT_KEY = "launcher-columns";
/** Which column each section is in, and the order down it. */
const LAYOUT_KEY = "launcher-layout";
/** The single order builds before 1.7.0 kept. Read once, to place the
 * sections the first time, and removed when the placement is first saved. */
const OLD_ORDER_KEY = "launcher-order";

/** Sent whenever the column count or the placement is written, so the
 * Terminals page picks up a change made in Settings at once. */
export const LAUNCHER_LAYOUT_EVENT = "launcher-layout-changed";

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function loadColumnCount(): number {
  return clampColumnCount(readJson(COUNT_KEY));
}

/** The saved placement, made safe to draw (see normalizeColumns). With none
 * saved yet, an order kept by an earlier build is put through the default
 * split; with neither, the default. */
export function loadLauncherColumns(
  count: number = loadColumnCount(),
): LauncherColumns {
  const stored = readJson(LAYOUT_KEY);
  if (stored !== null) return normalizeColumns(stored, count);
  const old = readJson(OLD_ORDER_KEY);
  if (Array.isArray(old)) {
    return columnsFromOrder(
      old.filter((s): s is LauncherSection =>
        KNOWN.includes(s as LauncherSection),
      ),
      count,
    );
  }
  return defaultColumns(count);
}

function announceLayout(): void {
  window.dispatchEvent(new Event(LAUNCHER_LAYOUT_EVENT));
}

export function rememberLauncherColumns(columns: LauncherColumns): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(columns));
    localStorage.removeItem(OLD_ORDER_KEY);
  } catch {
    // The placement lasts until the menu remounts; nothing else depends on it.
  }
  announceLayout();
}

/**
 * Change how many columns the menu may use. Lowering it moves the sections of
 * each column it drops to the bottom of the last one kept, in order. Raising
 * it lays the sections out in that number's default columns, so the new
 * column has something in it: kept as it was, a one-column menu set to three
 * would look exactly the same.
 */
export function setLauncherColumnCount(next: number): void {
  const count = clampColumnCount(next);
  const was = loadColumnCount();
  if (count === was) return;
  const columns =
    count < was ? foldColumns(loadLauncherColumns(was), count) : defaultColumns(count);
  try {
    localStorage.setItem(COUNT_KEY, JSON.stringify(count));
  } catch {
    // As above.
  }
  rememberLauncherColumns(columns);
}

/** The column count and placement as state, kept in step with Settings. */
export function useLauncherColumns() {
  const [count, setCount] = useState(loadColumnCount);
  const [columns, setColumnsState] = useState<LauncherColumns>(() =>
    loadLauncherColumns(),
  );
  useEffect(() => {
    const read = () => {
      const c = loadColumnCount();
      setCount(c);
      setColumnsState(loadLauncherColumns(c));
    };
    window.addEventListener(LAUNCHER_LAYOUT_EVENT, read);
    return () => window.removeEventListener(LAUNCHER_LAYOUT_EVENT, read);
  }, []);
  // The write goes with the change, so it is made from the value handed in
  // rather than inside an updater (an updater must be pure).
  const setColumns = useCallback((next: LauncherColumns) => {
    rememberLauncherColumns(next);
    setColumnsState(next);
  }, []);
  return { count, columns, setColumns };
}

/** The sections rolled up last time. Anything unrecognised in the stored value
 * is dropped rather than kept, so a name this build has never heard of cannot
 * sit in the list forever. */
export function loadCollapsedSections(): Set<LauncherSection> {
  try {
    const raw = localStorage.getItem(COLLAPSED_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((s): s is LauncherSection =>
        KNOWN.includes(s as LauncherSection),
      ),
    );
  } catch {
    // A disabled or corrupt store costs the memory of the preference, never the
    // menu: every section opens.
    return new Set();
  }
}

export function rememberCollapsedSections(
  collapsed: Set<LauncherSection>,
): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
  } catch {
    // Same bargain as above.
  }
}

/** Heights the sections were dragged to, in rem (so they follow the app font),
 * by section. A section missing from it sizes itself as it always has. The
 * menu clamps whatever is stored between the section's floor and its full
 * list when it renders, so a stale value cannot leave a gap or hide a header. */
export type SectionHeights = Partial<Record<LauncherSection, number>>;

const HEIGHTS_KEY = "launcher-heights";

/** Sent whenever the heights are written, so the Terminals page picks up a
 * reset from Settings > Appearance at once, and Settings' reset button knows
 * whether there is anything to reset. */
export const SECTION_HEIGHTS_EVENT = "launcher-heights-changed";

export function loadSectionHeights(): SectionHeights {
  try {
    const raw = localStorage.getItem(HEIGHTS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: SectionHeights = {};
    for (const s of KNOWN) {
      const v = (parsed as Record<string, unknown>)[s];
      if (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 200) {
        out[s] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function rememberSectionHeights(heights: SectionHeights): void {
  try {
    if (Object.keys(heights).length === 0) localStorage.removeItem(HEIGHTS_KEY);
    else localStorage.setItem(HEIGHTS_KEY, JSON.stringify(heights));
  } catch {
    // The heights last until the page remounts; nothing else depends on them.
  }
  window.dispatchEvent(new Event(SECTION_HEIGHTS_EVENT));
}

/** Every section back to its own size, and back in its default column. For
 * Settings. The number of columns is kept: that is a setting of its own. */
export function resetLauncherLayout(): void {
  rememberSectionHeights({});
  rememberLauncherColumns(defaultColumns(loadColumnCount()));
}

/** The remembered heights as state, kept in step with Settings' reset. */
export function useSectionHeights() {
  const [heights, setHeights] = useState<SectionHeights>(loadSectionHeights);
  // The value as last written, read by `setHeight` rather than the rendered
  // one: one drag can save several sections (growing one in a full column
  // shrinks its neighbours), and each call must build on the one before it.
  const latest = useRef(heights);
  useEffect(() => {
    const read = () => {
      latest.current = loadSectionHeights();
      setHeights(latest.current);
    };
    window.addEventListener(SECTION_HEIGHTS_EVENT, read);
    return () => window.removeEventListener(SECTION_HEIGHTS_EVENT, read);
  }, []);
  // Outside an updater, because the write to localStorage goes with it (an
  // updater must be pure).
  const setHeight = useCallback(
    (section: LauncherSection, rem: number | null) => {
      const next = { ...latest.current };
      if (rem === null) delete next[section];
      else next[section] = rem;
      // After the write: it fires the event, whose reader would put back
      // what is stored if localStorage refused this.
      rememberSectionHeights(next);
      latest.current = next;
      setHeights(next);
    },
    [],
  );
  return { heights, setHeight };
}

/** Whether any section has a dragged height or has been moved from its
 * default column, for Settings' reset button. */
export function hasLauncherLayoutChanges(): boolean {
  return (
    Object.keys(loadSectionHeights()).length > 0 ||
    !sameColumns(loadLauncherColumns(), defaultColumns(loadColumnCount()))
  );
}

import { useCallback, useEffect, useState } from "react";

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
 * first time rather than hiding it behind a preference nobody set.
 *
 * "Serial console" is deliberately not in here. It is the one section that is
 * short on every machine (a COM port or two, usually none), and it carries the
 * explanation of what to do when there are none. */
export type LauncherSection = "shells" | "hosts" | "profiles" | "templates";

const COLLAPSED_KEY = "launcher-collapsed";

const KNOWN: LauncherSection[] = ["shells", "hosts", "profiles", "templates"];

const ORDER_KEY = "launcher-order";

/** The order the sections were dragged into, or the built-in order. Any
 * section the stored value does not mention (one added by a later build) goes
 * on the end, and anything it does not recognise is dropped, so the result is
 * always every known section exactly once. */
export function loadSectionOrder(): LauncherSection[] {
  try {
    const raw = localStorage.getItem(ORDER_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const stored = Array.isArray(parsed)
      ? parsed.filter((s, i): s is LauncherSection =>
          KNOWN.includes(s as LauncherSection) && parsed.indexOf(s) === i,
        )
      : [];
    return [...stored, ...KNOWN.filter((s) => !stored.includes(s))];
  } catch {
    return [...KNOWN];
  }
}

export function rememberSectionOrder(order: LauncherSection[]): void {
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(order));
  } catch {
    // The order lasts until the menu remounts; nothing else depends on it.
  }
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

/** Every section back to its own size. For Settings. */
export function resetSectionHeights(): void {
  rememberSectionHeights({});
}

/** The remembered heights as state, kept in step with Settings' reset. */
export function useSectionHeights() {
  const [heights, setHeights] = useState<SectionHeights>(loadSectionHeights);
  useEffect(() => {
    const read = () => setHeights(loadSectionHeights());
    window.addEventListener(SECTION_HEIGHTS_EVENT, read);
    return () => window.removeEventListener(SECTION_HEIGHTS_EVENT, read);
  }, []);
  // From the current value rather than inside an updater, because the write
  // to localStorage goes with it (an updater must be pure).
  const setHeight = useCallback(
    (section: LauncherSection, rem: number | null) => {
      const next = { ...heights };
      if (rem === null) delete next[section];
      else next[section] = rem;
      rememberSectionHeights(next);
      setHeights(next);
    },
    [heights],
  );
  return { heights, setHeight };
}

/** Whether any section has a dragged height, for Settings' reset button. */
export function hasSectionHeights(): boolean {
  return Object.keys(loadSectionHeights()).length > 0;
}

import {
  useCallback,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type PointerEvent,
} from "react";

/** How many rows a launcher section keeps before it gives up height. */
const FLOOR_ROWS = 3;

function rootFontPx(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

function toRem(px: number): number {
  return Math.round((px / rootFontPx()) * 100) / 100;
}

/** What a drag in one section needs to know about the others in its column. */
type FloorEntry = {
  active: boolean;
  /** Whether it has a dragged height of its own. */
  sized: boolean;
  /** The floor in force now: one of `floors` (fitColumnFloors). */
  floor: number;
  /** Header plus one, two and three rows, as far as the list has them. */
  floors: number[];
  full: number;
  onHeight?: (rem: number | null) => void;
};

/** Every mounted section's entry, by its element, so a drag finds the others
 * in its column from the DOM: the column's children are the sections. */
const floorEntries = new WeakMap<Element, FloorEntry>();

/** Marks a section element, so the menu's height effect can find the columns. */
const SECTION_ATTR = "data-floor-section";

/**
 * Sets every open section in a column to the floor with the most rows that
 * lets the column fit: three, then two, then one. At three-row floors a short
 * window with every section open made the column taller than the menu, and the
 * menu's own scrollbar cut its last list through a row (smoke 97-12-3 F1).
 * Every section drops together, so no list is left with fewer rows than
 * another while one keeps more than it needs. The menu's scrollbar stays the
 * backstop for a column that does not fit even at one row each.
 */
function fitColumnFloors(column: Element | null) {
  if (!column) return;
  const sections = Array.from(column.children).flatMap((el) => {
    const entry = floorEntries.get(el);
    return entry?.active && entry.floors.length > 0 && el instanceof HTMLElement
      ? [{ el, entry }]
      : [];
  });
  const last = column.lastElementChild;
  if (sections.length === 0 || !last) return;
  for (let rows = FLOOR_ROWS; rows >= 1; rows--) {
    for (const { el, entry } of sections) {
      entry.floor = entry.floors[Math.min(rows, entry.floors.length) - 1];
      el.style.minHeight = `${entry.floor}px`;
    }
    const over =
      last.getBoundingClientRect().bottom -
      column.getBoundingClientRect().bottom;
    if (over <= 1) return;
  }
}

/** Fits the floors of every column in the launcher menu, for a change in the
 * menu's own height (a window resize). */
export function fitLauncherFloors(menu: Element) {
  const columns = new Set<Element>();
  for (const el of Array.from(menu.querySelectorAll(`[${SECTION_ATTR}]`))) {
    if (el.parentElement) columns.add(el.parentElement);
  }
  columns.forEach(fitColumnFloors);
}

/**
 * How much taller a section's column can get before something has to give:
 * the space under its last section, when another column makes the menu
 * taller than this one, and what the menu can still grow before its own
 * maximum height.
 */
function columnSpare(column: HTMLElement): number {
  const last = column.lastElementChild;
  const top = column.getBoundingClientRect().top;
  const used = last ? last.getBoundingClientRect().bottom - top : 0;
  const inColumn = Math.max(0, column.getBoundingClientRect().height - used);
  let menu = column.parentElement;
  while (menu && getComputedStyle(menu).maxHeight === "none") {
    menu = menu.parentElement;
  }
  if (!menu) return Infinity;
  const max = parseFloat(getComputedStyle(menu).maxHeight);
  const menuRoom = Number.isFinite(max)
    ? Math.max(0, max - menu.getBoundingClientRect().height)
    : Infinity;
  return inColumn + menuRoom;
}

/**
 * A launcher section's size: its floor, and the height it was dragged to.
 *
 * **The floor** is its header and up to three rows, measured. Every section in
 * the menu's column shrinks by the same share when the menu is too tall, so
 * with one row as the floor a five-profile list showed about two rows under a
 * long host list. Three keeps a short list readable and lets the long one give
 * up the height. Measured rather than written in rem, because the rows are not
 * all one height: a host row has its address under the name, and part of each
 * row's text is set in px, which the app font does not scale. A guessed floor
 * came up short at the minimum window, and the list cut a row through its text
 * (smoke 97-4). Measured, a section at its floor ends on a whole row.
 * When the window is too short for every open section at three rows, the
 * floors in that column drop to two rows, then one (fitColumnFloors).
 *
 * **The dragged height** (`heightRem`, null for none) becomes the section's
 * flex basis: it still shrinks with the others when the window is short, never
 * below the floor, and never grows past its full list, so a height saved when
 * the list was longer does not leave a gap. Kept in rem so it follows the app
 * font. Dragging writes straight onto the element and only reports the end
 * (`onHeight`), so a drag does not re-render the Terminals page every frame.
 *
 * **Growing in a full column** takes the room from the other open sections in
 * that column, each in proportion to what it has above its floor, until they
 * are all at their floors; their new heights are saved with it. Left to flex,
 * the overflow was spread over every section by its basis, the dragged one
 * included, so it grew far less than the pointer moved (smoke 97-8 R3).
 *
 * **Whole rows when squeezed.** A short window shrinks a section to anywhere
 * between its floor and its height, which cut a row in half (Mac smoke
 * 97-12-2: a saved five-row list showed four and a half). So whenever the list
 * cannot show every row, it is capped at the last row that fits whole, and the
 * part of a row left over stays blank under it. The cap is on the list, not
 * the section, so the section's size is still the column's to decide and a
 * taller window gives the rows back. That only holds while the section's flex
 * basis does not follow its content, so a section with no dragged height has
 * its basis pinned at its full height in px: the same size `auto` gave it.
 *
 * `active` is whether the list is showing; with it off the floor and the
 * dragged height are both set aside, so a rolled-up section shrinks to its
 * header.
 */
export function useSectionFloor(
  active: boolean,
  rowCount: number,
  heightRem: number | null = null,
  onHeight?: (rem: number | null) => void,
) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The floor and the full height in px, as last measured, for the drag clamp,
  // and what the other sections' drags need from this one (floorEntries).
  const entryRef = useRef<FloorEntry>({
    active: false,
    sized: false,
    floor: 0,
    floors: [],
    full: 0,
  });

  useLayoutEffect(() => {
    entryRef.current.active = active;
    entryRef.current.sized = heightRem !== null;
    entryRef.current.onHeight = onHeight;
    const section = sectionRef.current;
    if (section) {
      floorEntries.set(section, entryRef.current);
      section.setAttribute(SECTION_ATTR, "");
    }
  });

  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const list = listRef.current;
    if (!active || !list) {
      section.style.minHeight = "";
      section.style.maxHeight = "";
      if (heightRem === null) section.style.flexBasis = "";
      // Rolled up, it frees room the others may take their rows back into.
      fitColumnFloors(section.parentElement);
      return;
    }
    const rows = Array.from(list.children).slice(0, FLOOR_ROWS);
    const header =
      list.getBoundingClientRect().top - section.getBoundingClientRect().top;
    let rowsHeight = 0;
    const floors = rows.map((r) => {
      rowsHeight += r.getBoundingClientRect().height;
      return Math.ceil(header + rowsHeight);
    });
    // The rows' own extent, not the list's scrollHeight: that is never less
    // than the list's height, so a section held at its full size measured the
    // rounding pixel too and grew by one with every drag past its end.
    const last = list.lastElementChild;
    const content = last
      ? last.getBoundingClientRect().bottom -
        list.getBoundingClientRect().top +
        list.scrollTop
      : list.scrollHeight;
    const full = Math.ceil(header + content);
    entryRef.current.floors = floors;
    entryRef.current.full = full;
    section.style.maxHeight = heightRem === null ? "" : `${full}px`;
    // With a dragged height React writes the basis (sectionStyle); without
    // one it is pinned here, so the list's whole-row cap below does not
    // shrink the section with it.
    if (heightRem === null) section.style.flexBasis = `${full}px`;
    // The floor itself, for every section in the column at once.
    fitColumnFloors(section.parentElement);
  }, [active, rowCount, heightRem]);

  // The whole-row cap, again whenever the section changes size: a window
  // resize, a drag, another section rolled up or down.
  useLayoutEffect(() => {
    const section = sectionRef.current;
    const list = listRef.current;
    if (!active || !section || !list) return;
    const fit = () => {
      const top = list.getBoundingClientRect().top;
      const room = section.getBoundingClientRect().bottom - top;
      let whole = 0;
      let all = true;
      for (const row of Array.from(list.children)) {
        const bottom = row.getBoundingClientRect().bottom - top + list.scrollTop;
        if (bottom > room + 0.5) {
          all = false;
          break;
        }
        whole = bottom;
      }
      list.style.maxHeight = all || whole <= 0 ? "" : `${whole}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(section);
    return () => {
      observer.disconnect();
      list.style.maxHeight = "";
    };
  }, [active, rowCount]);

  // Only while the list shows: a rolled-up section kept its dragged basis and
  // left a gap the height of its list under the header (smoke 97-8 R7).
  const sectionStyle: CSSProperties | undefined =
    !active || heightRem === null
      ? undefined
      : { flexBasis: `${heightRem}rem`, flexGrow: 0 };

  const startResize = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const section = sectionRef.current;
      if (e.button !== 0 || !section || !onHeight) return;
      e.preventDefault();
      e.stopPropagation();
      const handle = e.currentTarget;
      handle.setPointerCapture(e.pointerId);
      // Keeps the edge's line lit while the drag runs (SectionResizeHandle).
      handle.dataset.resizing = "";
      const startY = e.clientY;
      const startH = section.getBoundingClientRect().height;
      const { floor, full } = entryRef.current;
      // The other open sections in the column, as they are now: what each can
      // give up, and its own inline size to put back if it gives nothing.
      const column = section.parentElement;
      const others = column
        ? Array.from(column.children).flatMap((el) => {
            const entry = floorEntries.get(el);
            if (el === section || !entry?.active || !(el instanceof HTMLElement)) {
              return [];
            }
            const h = el.getBoundingClientRect().height;
            return [
              {
                el,
                entry,
                h,
                room: Math.max(0, h - entry.floor),
                basis: el.style.flexBasis,
                grow: el.style.flexGrow,
                taken: 0,
              },
            ];
          })
        : [];
      const room = others.reduce((sum, o) => sum + o.room, 0);
      const spare = column ? columnSpare(column) : Infinity;
      const most = Math.min(full, startH + spare + room);
      let height = startH;
      let squeezed = false;
      let moved = false;
      section.style.maxHeight = `${full}px`;
      const prevCursor = document.body.style.cursor;
      document.body.style.cursor = "row-resize";
      const onMove = (me: globalThis.PointerEvent) => {
        moved = true;
        height = Math.min(most, Math.max(floor, startH + me.clientY - startY));
        // Past the spare room, the rest comes out of the other sections. They
        // are all held at a set size while that is so, the ones at their
        // floor too, or flex would share the overflow out again.
        const need = Math.max(0, height - startH - spare);
        squeezed = need > 0 && room > 0;
        for (const o of others) {
          o.taken = squeezed ? (need * o.room) / room : 0;
          o.el.style.flexBasis = squeezed ? `${o.h - o.taken}px` : o.basis;
          o.el.style.flexGrow = squeezed ? "0" : o.grow;
        }
        section.style.flexBasis = `${height}px`;
        section.style.flexGrow = "0";
      };
      const onUp = () => {
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", onUp);
        handle.removeEventListener("pointercancel", onUp);
        delete handle.dataset.resizing;
        document.body.style.cursor = prevCursor;
        if (!moved) return;
        onHeight(toRem(height));
        // The column is full, so every section held for the squeeze keeps
        // that size; a list already showing whole needs no height saved.
        if (squeezed) {
          for (const o of others) {
            const h = o.h - o.taken;
            if (o.entry.sized || h < o.entry.full - 1) {
              o.entry.onHeight?.(toRem(h));
            } else {
              o.el.style.flexBasis = o.basis;
              o.el.style.flexGrow = o.grow;
            }
          }
        }
      };
      handle.addEventListener("pointermove", onMove);
      handle.addEventListener("pointerup", onUp);
      handle.addEventListener("pointercancel", onUp);
    },
    [onHeight],
  );

  const resetSize = useCallback(() => {
    const section = sectionRef.current;
    if (section) {
      // Back to the pinned full height (see the floor effect); when a dragged
      // height is cleared, the effect runs again after React drops its basis.
      const { active: showing, full } = entryRef.current;
      section.style.flexBasis = showing && full > 0 ? `${full}px` : "";
      section.style.flexGrow = "";
    }
    onHeight?.(null);
  }, [onHeight]);

  return { sectionRef, listRef, sectionStyle, startResize, resetSize };
}

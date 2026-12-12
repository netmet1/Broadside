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
 *
 * **The dragged height** (`heightRem`, null for none) becomes the section's
 * flex basis: it still shrinks with the others when the window is short, never
 * below the floor, and never grows past its full list, so a height saved when
 * the list was longer does not leave a gap. Kept in rem so it follows the app
 * font. Dragging writes straight onto the element and only reports the end
 * (`onHeight`), so a drag does not re-render the Terminals page every frame.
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
  // The floor and the full height in px, as last measured, for the drag clamp.
  const limitsRef = useRef({ floor: 0, full: 0 });

  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const list = listRef.current;
    if (!active || !list) {
      section.style.minHeight = "";
      section.style.maxHeight = "";
      return;
    }
    const rows = Array.from(list.children).slice(0, FLOOR_ROWS);
    const header =
      list.getBoundingClientRect().top - section.getBoundingClientRect().top;
    const rowsHeight = rows.reduce(
      (h, r) => h + r.getBoundingClientRect().height,
      0,
    );
    const floor = Math.ceil(header + rowsHeight);
    const full = Math.ceil(header + list.scrollHeight);
    limitsRef.current = { floor, full };
    section.style.minHeight = `${floor}px`;
    section.style.maxHeight = heightRem === null ? "" : `${full}px`;
  }, [active, rowCount, heightRem]);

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
      const startY = e.clientY;
      const startH = section.getBoundingClientRect().height;
      const { floor, full } = limitsRef.current;
      let height = startH;
      let moved = false;
      section.style.maxHeight = `${full}px`;
      const prevCursor = document.body.style.cursor;
      document.body.style.cursor = "row-resize";
      const onMove = (me: globalThis.PointerEvent) => {
        moved = true;
        height = Math.min(full, Math.max(floor, startH + me.clientY - startY));
        section.style.flexBasis = `${height}px`;
        section.style.flexGrow = "0";
      };
      const onUp = () => {
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", onUp);
        handle.removeEventListener("pointercancel", onUp);
        document.body.style.cursor = prevCursor;
        if (moved) onHeight(Math.round((height / rootFontPx()) * 100) / 100);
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
      section.style.flexBasis = "";
      section.style.flexGrow = "";
    }
    onHeight?.(null);
  }, [onHeight]);

  return { sectionRef, listRef, sectionStyle, startResize, resetSize };
}

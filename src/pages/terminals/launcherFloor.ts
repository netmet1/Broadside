import { useLayoutEffect, useRef } from "react";

/** How many rows a launcher section keeps before it gives up height. */
const FLOOR_ROWS = 3;

/**
 * A launcher section's floor: its header and up to three rows, measured.
 *
 * Every section in the menu's column shrinks by the same share when the menu
 * is too tall, so with one row as the floor a five-profile list showed about
 * two rows under a long host list. Three keeps a short list readable and lets
 * the long one give up the height.
 *
 * Measured rather than written in rem, because the rows are not all one
 * height: a host row has its address under the name, and part of each row's
 * text is set in px, which the app font does not scale. A guessed floor came
 * up short at the minimum window, and the list cut a row through its text
 * (smoke 97-4). Measured, a section at its floor ends on a whole row. Written
 * straight onto the element because it is layout, not state.
 *
 * `active` is whether the list is showing; with it off the floor is cleared,
 * so a rolled-up section shrinks to its header.
 */
export function useSectionFloor(active: boolean, rowCount: number) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const list = listRef.current;
    if (!active || !list) {
      section.style.minHeight = "";
      return;
    }
    const rows = Array.from(list.children).slice(0, FLOOR_ROWS);
    const header =
      list.getBoundingClientRect().top - section.getBoundingClientRect().top;
    const rowsHeight = rows.reduce(
      (h, r) => h + r.getBoundingClientRect().height,
      0,
    );
    section.style.minHeight = `${Math.ceil(header + rowsHeight)}px`;
  }, [active, rowCount]);
  return { sectionRef, listRef };
}

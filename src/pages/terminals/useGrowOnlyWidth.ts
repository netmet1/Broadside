import { useLayoutEffect, type RefObject } from "react";

/**
 * Lets an open menu get wider but never narrower, for as long as it is open.
 *
 * The + launcher is pinned by its right edge and sized to its content, so
 * rolling a section up or down (a different widest row, or the scrollbar going
 * away) moved its left edge under the pointer. Each width it reaches becomes
 * its minimum. The menu is unmounted when it closes, so the next open starts
 * from its own size again.
 *
 * `resetKey` is for a change of width that is meant: when it changes the
 * minimum is let go and the menu takes its new size. The launcher passes how
 * many columns it draws, so a column appearing or going away is not held at
 * the old width.
 */
export function useGrowOnlyWidth(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  resetKey: string | number = 0,
): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    el.style.minWidth = "";
    const observer = new ResizeObserver(() => {
      const width = el.getBoundingClientRect().width;
      if (width > (parseFloat(el.style.minWidth) || 0)) {
        el.style.minWidth = `${width}px`;
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, open, resetKey]);
}

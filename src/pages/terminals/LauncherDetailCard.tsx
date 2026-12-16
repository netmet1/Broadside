import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { CardContext, type CardApi as Api } from "@/pages/terminals/useDetailCard";

/**
 * The details card of the "+" launcher: rest the pointer on a profile, a host,
 * a template or a shell and a card beside the menu says everything about it
 * (the full name, what it opens, where, the startup command), so you no longer
 * open Edit to find out what a row does.
 *
 * **One card for the whole menu,** held here, not one per row. Moving down the
 * list swaps what it shows without waiting again: only the first card waits
 * ({@link OPEN_DELAY_MS}), so sweeping the pointer across the menu on the way
 * to somewhere else does not flash cards at you.
 *
 * **It cannot be pointed at.** The card ignores the pointer entirely, so it
 * never takes a hover or a click from the menu, and a press anywhere is not
 * "outside the menu" because of it. It goes when the pointer leaves the row,
 * on any press, on a scroll or wheel (the row would move out from under it),
 * and when the menu closes.
 *
 * **Beside the row's own column.** Left of the column the row is in, since
 * the menu hangs from the right side of the window: a row in the second
 * column gets its card over the first column, right next to the row, rather
 * than out past the whole menu. To the column's right when there is no room
 * on the left, and at the window's left edge when there is room on neither
 * side. Lined up with the row's top, kept inside the window. A column is
 * marked `data-launcher-column`; a row outside one is placed by the menu.
 */

/** How long the pointer rests on a row before the first card shows. */
const OPEN_DELAY_MS = 450;
/** After a card goes, how long the next one shows at once. */
const WARM_MS = 400;
/** How long a card survives the pointer leaving its row: long enough to reach
 * the next row without the card blinking out and back. */
const LEAVE_MS = 90;
/** The gap between the card and the column, and the window's edges. */
const GAP_PX = 8;

type Shown = { key: string; row: HTMLElement; render: () => ReactNode };

/**
 * Hosts the card for one menu. `menuRef` is the menu the card is placed
 * beside; `children` is the menu's content.
 */
export function LauncherDetailCardHost({
  menuRef,
  children,
}: {
  menuRef: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const [shown, setShown] = useState<Shown | null>(null);
  const openTimer = useRef<number | undefined>(undefined);
  const leaveTimer = useRef<number | undefined>(undefined);
  const hiddenAt = useRef(0);
  const visible = useRef(false);

  const clearTimers = () => {
    window.clearTimeout(openTimer.current);
    window.clearTimeout(leaveTimer.current);
  };

  const hide = useCallback(() => {
    clearTimers();
    if (visible.current) hiddenAt.current = Date.now();
    visible.current = false;
    setShown(null);
  }, []);

  const api = useMemo<Api>(
    () => ({
      enter: (key, row, render) => {
        clearTimers();
        const show = () => {
          visible.current = true;
          setShown({ key, row, render });
        };
        if (visible.current || Date.now() - hiddenAt.current < WARM_MS) show();
        else openTimer.current = window.setTimeout(show, OPEN_DELAY_MS);
      },
      leave: () => {
        window.clearTimeout(openTimer.current);
        window.clearTimeout(leaveTimer.current);
        leaveTimer.current = window.setTimeout(hide, LEAVE_MS);
      },
      hide,
    }),
    [hide],
  );

  // Anything that moves the rows or acts on them takes the card away.
  useEffect(() => {
    const menu = menuRef.current;
    const onPress = () => hide();
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("dragstart", onPress, true);
    menu?.addEventListener("scroll", onPress, true);
    menu?.addEventListener("wheel", onPress, { capture: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("dragstart", onPress, true);
      menu?.removeEventListener("scroll", onPress, true);
      menu?.removeEventListener("wheel", onPress, true);
      clearTimers();
    };
  }, [menuRef, hide]);

  return (
    <CardContext.Provider value={api}>
      {children}
      {shown && <PlacedCard shown={shown} menuRef={menuRef} />}
    </CardContext.Provider>
  );
}

/** The card itself, placed beside the row's column, at its row. */
function PlacedCard({
  shown,
  menuRef,
}: {
  shown: Shown;
  menuRef: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Placed from the DOM after it renders, because its height depends on what
  // it says. Written straight onto the element: it is layout, not state.
  useLayoutEffect(() => {
    const card = ref.current;
    const menu = menuRef.current;
    if (!card || !menu || !shown.row.isConnected) return;
    const m = (
      shown.row.closest<HTMLElement>("[data-launcher-column]") ?? menu
    ).getBoundingClientRect();
    const r = shown.row.getBoundingClientRect();
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = m.left - GAP_PX - w;
    if (left < GAP_PX) {
      left = m.right + GAP_PX + w <= vw - GAP_PX ? m.right + GAP_PX : GAP_PX;
    }
    const top = Math.max(GAP_PX, Math.min(r.top - 4, vh - h - GAP_PX));
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
    card.style.visibility = "visible";
  }, [shown, menuRef]);

  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      // Hidden until placed, so it never draws a frame at the corner.
      style={{ visibility: "hidden" }}
      className="pointer-events-none fixed left-0 top-0 z-[60] w-80 max-w-[calc(100vw-1rem)] select-none"
    >
      {/* Keyed by row, so each new row fades in rather than the text
          changing in place. */}
      <div key={shown.key} className="animate-in fade-in-0 zoom-in-[0.98] duration-150">
        {shown.render()}
      </div>
    </div>,
    document.body,
  );
}

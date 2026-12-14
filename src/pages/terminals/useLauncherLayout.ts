import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
  type DragEvent,
  type RefObject,
} from "react";

import {
  foldColumns,
  moveSection,
  type LauncherColumns,
  type LauncherSection,
  type SectionDropTarget,
} from "@/lib/launcherColumns";
import { useLauncherColumns } from "@/lib/launcherSections";
import type { DropSide } from "@/lib/useRowDrag";
import type { SectionDrag } from "@/pages/terminals/LauncherSection";

/** A column's width when the menu has more than one, in rem: the `w-64` on
 * each column. Fixed, so the menu's width depends only on how many columns it
 * draws, and rolling a section up never moves its edge. */
const COLUMN_REM = 16;
/** The gap between columns (`gap-2`) and the menu's padding and border. */
const GAP_REM = 0.5;
const CHROME_REM = 0.5;
const CHROME_PX = 2;
/** What the menu keeps clear of the page's left edge. */
const MARGIN_PX = 8;

function rootFontPx(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

/** How many fixed-width columns fit in `room` px. At least one. */
function columnsThatFit(room: number): number {
  const rem = rootFontPx();
  const usable = room - CHROME_REM * rem - CHROME_PX + GAP_REM * rem;
  return Math.max(1, Math.floor(usable / ((COLUMN_REM + GAP_REM) * rem)));
}

/**
 * The + launcher's columns: which sections are drawn in each, dragging a
 * section to another place (any column, the top or bottom of one, or a new
 * column at the right), and how many columns the window has room for.
 *
 * **The saved placement and the one on screen can differ.** A window too
 * narrow for the columns shows fewer, folding the ones it drops into the last
 * one shown, the way lowering the setting does. That is display only: the
 * saved placement is kept, and the columns come back when the window widens.
 * A drag is applied to the saved placement, beside the section it was dropped
 * on, so a drag while folded does not save the fold.
 *
 * **Dragging is by the grip,** like the rows inside the sections (and for the
 * same reason: a section is full of buttons). Native drag events, no library.
 *
 * `anchorRef` is the element the menu hangs from: it opens leftward from that
 * element's right edge, so the room is from there to the page's left edge.
 */
export function useLauncherLayout(
  anchorRef: RefObject<HTMLElement | null>,
  open: boolean,
) {
  const { count, columns, setColumns } = useLauncherColumns();

  // How many columns the window has room for, measured while the menu is
  // open. Set from an observer, not in the effect's body: it is a reading of
  // layout, taken whenever the page changes size.
  const [fit, setFit] = useState(count);
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!open || !anchor) return;
    const page = anchor.closest("main") ?? document.documentElement;
    const measure = () => {
      const right = anchor.getBoundingClientRect().right;
      const left = page.getBoundingClientRect().left;
      setFit(columnsThatFit(right - left - MARGIN_PX));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(page);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [anchorRef, open]);

  const shown: LauncherColumns = useMemo(
    () => foldColumns(columns, Math.min(count, fit)),
    [columns, count, fit],
  );
  const folded = shown.length < columns.length;

  const [armed, setArmed] = useState<LauncherSection | null>(null);
  const [dragId, setDragId] = useState<LauncherSection | null>(null);
  const [over, setOver] = useState<SectionDropTarget | null>(null);
  // The new-column slot, shown a moment after a drag starts rather than in
  // dragstart itself: a layout change inside dragstart can cancel the drag.
  const [slotUp, setSlotUp] = useState(false);
  const slotAllowed =
    !folded && columns.length < count && columns.length < fit;

  const endDrag = useCallback(() => {
    setArmed(null);
    setDragId(null);
    setOver(null);
    setSlotUp(false);
  }, []);

  const drop = (e: DragEvent) => {
    if (dragId === null) return;
    e.preventDefault();
    e.stopPropagation();
    if (over) setColumns(moveSection(columns, dragId, over));
    endDrag();
  };

  const setTarget = (target: SectionDropTarget | null) => {
    if (JSON.stringify(target) !== JSON.stringify(over)) setOver(target);
  };

  const sectionDrag = (section: LauncherSection): SectionDrag => ({
    rowProps: {
      draggable: armed === section,
      onDragStart: (e: DragEvent) => {
        // A row inside the section being dragged is that list's own drag.
        if (e.target !== e.currentTarget) return;
        setDragId(section);
        // Down for this render, whatever a drag that ended too quickly for
        // its timer left behind: the slot must not appear inside dragstart.
        setSlotUp(false);
        e.dataTransfer.effectAllowed = "move";
        // Some webviews need drag data set or the drag is rejected.
        e.dataTransfer.setData("text/plain", section);
        window.setTimeout(() => setSlotUp(true), 0);
      },
      onDragOver: (e: DragEvent) => {
        if (dragId === null) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        if (dragId === section) {
          setTarget(null);
          return;
        }
        const box = e.currentTarget.getBoundingClientRect();
        const side: DropSide =
          e.clientY < box.top + box.height / 2 ? "before" : "after";
        setTarget({ kind: "beside", of: section, side });
      },
      onDrop: drop,
      onDragEnd: endDrag,
    },
    gripProps: {
      onPointerDown: () => setArmed(section),
      onPointerUp: () => setArmed(null),
      onPointerCancel: () => setArmed(null),
    },
    dropSide:
      over?.kind === "beside" && over.of === section ? over.side : null,
    dragging: dragId === section,
  });

  /** Spread onto a column: the room under its last section drops there. */
  const columnProps = (index: number) => ({
    onDragOver: (e: DragEvent) => {
      if (dragId === null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      // The gap between two sections is the column's too: keep whatever line
      // is showing until the pointer is below the last section.
      const lastBox = e.currentTarget.lastElementChild?.getBoundingClientRect();
      if (lastBox && e.clientY < lastBox.bottom) return;
      const last = shown[index]?.at(-1);
      setTarget(
        last && last !== dragId ? { kind: "beside", of: last, side: "after" } : null,
      );
    },
    onDrop: drop,
  });

  /** Spread onto the new-column slot. */
  const slotProps = {
    onDragOver: (e: DragEvent) => {
      if (dragId === null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setTarget({ kind: "new" });
    },
    onDrop: drop,
  };

  return {
    /** The columns to draw, left to right. */
    shown,
    sectionDrag,
    columnProps,
    slotProps,
    /** Whether to draw the slot that starts a new column. */
    showSlot: slotUp && dragId !== null && slotAllowed,
    slotActive: over?.kind === "new",
  };
}

import type {
  DragEvent,
  HTMLAttributes,
  PointerEvent,
  ReactNode,
} from "react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  GripVerticalIcon,
} from "lucide-react";

import { useHint } from "@/lib/status";
import type { DropSide } from "@/lib/useRowDrag";
import { cn } from "@/lib/utils";

/**
 * What a launcher section needs to be dragged into another place in the menu:
 * the props for its outer element and for the grip on its header, and where
 * the drop line goes. Built by the page from one `useRowDrag` over the
 * sections, the same hook the rows inside them use.
 */
export type SectionDrag = {
  rowProps: HTMLAttributes<HTMLDivElement> & { draggable?: boolean };
  gripProps: HTMLAttributes<HTMLSpanElement>;
  dropSide: DropSide | null;
  dragging: boolean;
};

/**
 * The height a section was dragged to, in rem, or null for its own size, and
 * how to change it. Built by the page from the remembered heights
 * (lib/launcherSections), like `SectionDrag`.
 */
export type SectionSize = {
  heightRem: number | null;
  onHeight: (rem: number | null) => void;
};

/**
 * The strip on a section's bottom edge that drags it taller or shorter. It sits
 * in the gap above the next section, so it does not cover the last row.
 *
 * What lights up is a thin line in that gap, not the whole strip: a gray
 * rounded bar across the bottom of a list read as a sideways scrollbar that
 * did nothing when dragged (smoke 97-12-1 X1). The line stays lit for the
 * whole drag (`data-resizing`, set by the drag), even when the pointer runs
 * ahead of an edge that has stopped at its list's full height.
 */
export function SectionResizeHandle({
  onPointerDown,
  onDoubleClick,
}: {
  onPointerDown: (e: PointerEvent<HTMLDivElement>) => void;
  onDoubleClick: () => void;
}) {
  const hint = useHint();
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize this section"
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      className="group/edge absolute inset-x-1 -bottom-1.5 z-10 h-2 cursor-row-resize"
      {...hint(
        "Drag to make this section taller or shorter; it is kept across restarts. Double-click to give it back its own size. Settings > Appearance resets every section",
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[3px] h-0.5 rounded-full group-hover/edge:bg-primary/60 group-data-[resizing]/edge:bg-primary/60"
      />
    </div>
  );
}

/** The line a dragged section will land at, drawn on the section's edge. */
export function SectionDropLine({ side }: { side: DropSide | null }) {
  if (!side) return null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-primary",
        side === "before" ? "-top-px" : "-bottom-px",
      )}
    />
  );
}

/**
 * Where a dragged section can start a column of its own, at the right of the
 * menu. Drawn only while a section is being dragged and the menu uses fewer
 * columns than Settings allows.
 */
export function NewColumnSlot({
  active,
  onDragOver,
  onDrop,
}: {
  active: boolean;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
}) {
  return (
    <div
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={cn(
        "mt-1 flex w-16 shrink-0 items-center justify-center rounded-md border-2 border-dashed text-center text-[11px] text-muted-foreground",
        active ? "border-primary bg-primary/10 text-foreground" : "border-border",
      )}
    >
      New column
    </div>
  );
}

/**
 * A section header in the "+" launcher: a twisty, the section's name, how many
 * things are in it, and whatever buttons that section keeps on its header.
 *
 * The count is on the header rather than inside the section because a rolled-up
 * section has to say what is behind it; "PROFILES" alone gives a closed menu no
 * reason to be opened. The header's own buttons stay visible when the section
 * is rolled up: they are how you add to it, and a section you have hidden
 * because it is long is exactly the one you want to import into.
 */
export function LauncherSectionHeader({
  title,
  count,
  open,
  onToggle,
  hintText,
  gripProps,
  children,
}: {
  title: string;
  /** Null while the list is still loading, so the header does not flash a 0. */
  count: number | null;
  open: boolean;
  onToggle: () => void;
  hintText: string;
  /** The grip that drags the whole section to another place in the menu. */
  gripProps?: HTMLAttributes<HTMLSpanElement>;
  children?: ReactNode;
}) {
  const hint = useHint();
  return (
    <div className="group/header flex shrink-0 items-center justify-between gap-1 py-1 pl-0.5 pr-1.5">
      {gripProps && (
        <span
          aria-hidden="true"
          {...gripProps}
          className="shrink-0 cursor-grab rounded p-0.5 text-muted-foreground opacity-0 group-hover/header:opacity-100 active:cursor-grabbing"
          {...hint(
            "Drag to move this whole section to another place in the menu, in any column. Where it goes is kept across restarts",
          )}
        >
          <GripVerticalIcon className="h-3.5 w-3.5" />
        </span>
      )}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        {...hint(hintText)}
        className="flex min-w-0 flex-1 items-center gap-1 rounded-sm px-0.5 py-0.5 text-left hover:bg-accent"
      >
        {open ? (
          <ChevronDownIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRightIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
        <span className="truncate text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {title}
        </span>
        {count !== null && count > 0 && (
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground/70">
            {count}
          </span>
        )}
      </button>
      {children && (
        <div className="flex shrink-0 items-center gap-0.5">{children}</div>
      )}
    </div>
  );
}

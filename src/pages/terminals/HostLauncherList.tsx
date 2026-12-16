import { PlusIcon, ServerIcon } from "lucide-react";

import { chainHandlers } from "@/lib/chainHandlers";
import type { Host } from "@/lib/tauri/hosts";
import { useHint } from "@/lib/status";
import { isTintable } from "@/lib/terminalColors";
import { cn } from "@/lib/utils";
import {
  LauncherSectionHeader,
  SectionDropLine,
  SectionResizeHandle,
  type SectionSize,
  type SectionDrag,
} from "@/pages/terminals/LauncherSection";
import { useSectionFloor } from "@/pages/terminals/launcherFloor";
import { useDetailCard } from "@/pages/terminals/useDetailCard";
import { HostDetails } from "@/pages/terminals/launcherDetails";
import { LauncherFilterBox, NoMatches } from "@/pages/terminals/LauncherFilter";
import {
  TOP_MATCH_CLASS,
  useLauncherFilter,
} from "@/pages/terminals/useLauncherFilter";

type Props = {
  hosts: Host[];
  /** True until the first read lands: the list shows nothing rather than "None
   * yet", which would flash at somebody who has thirty. */
  loading: boolean;
  /** Why the list is empty, when it is empty because something went wrong. */
  error: string | null;
  /** Hosts that already have a tab, so a row can say so. */
  openHostIds: Set<number>;
  /** How many tabs one click will open, for the row's hint. */
  count: number;
  open: boolean;
  onToggle: () => void;
  /** Dragging the whole section to another place in the menu. */
  sectionDrag?: SectionDrag;
  /** The height this section was dragged to, and how to change it. */
  sectionSize?: SectionSize;
  onOpen: (host: Host) => void;
  /** Go and add a host: the Hosts tab, with its form open. */
  onNew: () => void;
};

/**
 * The Hosts section of the Terminals "+" launcher: every saved host, in the
 * Hosts tab's own order, one click from a terminal.
 *
 * It is here because the "+" is where you go when you want another session, and
 * until this build it could only make you a local one: a host meant leaving the
 * page, finding the row, coming back. The list is read when the menu opens, so
 * a host added on the other tab a moment ago is in it.
 *
 * **A host already open is not blocked, and asks nothing.** The Hosts tab does
 * ask, because a row there is the one obvious thing to click and clicking it
 * twice is easy. This menu is a deliberate trip through a count and a section,
 * and it exists to open sessions; the row says "already open" and opens another
 * one if that is what you meant. Serial is the only thing here that refuses a
 * second tab, because a COM port genuinely cannot have one.
 */
export function HostLauncherList({
  hosts,
  loading,
  error,
  openHostIds,
  count,
  open,
  onToggle,
  onOpen,
  onNew,
  sectionDrag,
  sectionSize,
}: Props) {
  const hint = useHint();
  const filter = useLauncherFilter(hosts, (h) => h.label, (h) => [
    `${h.username}@${h.hostname}:${h.port}`,
    h.tag,
    h.linux_flavor,
    h.notes,
  ]);
  const rows = filter.shown;
  const detailCard = useDetailCard();
  const showsRows = open && !loading && !error && rows.length > 0;
  const {
    sectionRef: floorSectionRef,
    listRef: floorListRef,
    sectionStyle,
    startResize,
    resetSize,
  } = useSectionFloor(
    showsRows,
    rows.length,
    sectionSize?.heightRem ?? null,
    sectionSize?.onHeight,
  );
  return (
    // A flex item of the menu's column: it gives up height down to its header
    // and up to three rows (launcherFloor), and the list below is what shrinks.
    <div
      {...sectionDrag?.rowProps}
      className={cn(
        "relative mt-1 flex flex-col border-t border-border/60 pt-1",
        sectionDrag?.dragging && "opacity-40",
      )}
      ref={floorSectionRef}
      style={sectionStyle}
    >
      <SectionDropLine side={sectionDrag?.dropSide ?? null} />
      {showsRows && sectionSize && (
        <SectionResizeHandle
          onPointerDown={startResize}
          onDoubleClick={resetSize}
        />
      )}
      <LauncherSectionHeader
        gripProps={sectionDrag?.gripProps}
        title="Hosts"
        count={loading ? null : hosts.length}
        open={open}
        onToggle={onToggle}
        hintText={
          open
            ? "Roll the host list away. It stays rolled up until you open it again, restarts included"
            : "Show the saved hosts, to open one from here"
        }
      >
        {/* Adding a host needs the full form, which lives on the Hosts tab:
            this goes there with the form already open rather than growing a
            second, smaller form in a menu. */}
        <button
          type="button"
          onClick={onNew}
          className="flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
          {...hint("Add a host: goes to the Library tab with the new-host form open")}
        >
          <PlusIcon className="h-3.5 w-3.5" /> New
        </button>
      </LauncherSectionHeader>
      {open && !loading && !error && filter.enabled && (
        <LauncherFilterBox
          query={filter.query}
          onQuery={filter.setQuery}
          shownCount={rows.length}
          totalCount={hosts.length}
          noun="hosts"
          onEnter={() => rows[0] && onOpen(rows[0])}
          advanced={filter.advanced}
          onAdvanced={filter.setAdvanced}
          details="each host's address, tag, Linux flavor and notes"
        />
      )}
      {!open ? null : loading ? null : error ? (
        <p className="px-2 py-1 text-xs text-muted-foreground">
          Couldn't read the host list. The Library tab will say why.
        </p>
      ) : hosts.length === 0 ? (
        <p className="px-2 py-1 text-xs text-muted-foreground">
          No hosts yet. Add one on the Library tab.
        </p>
      ) : rows.length === 0 ? (
        <NoMatches noun="hosts" />
      ) : (
        // Its own scroller, like the profiles below it: thirty hosts must not
        // push the serial section off the bottom of the window, and the header
        // above stays put so the twisty is always reachable. It takes what
        // room the menu has left rather than a fixed cap, so a taller window
        // shows more of it. `overscroll-contain` keeps a wheel that reaches the
        // end of this list from scrolling whatever is behind it.
        <div
          ref={floorListRef}
          className="min-h-0 flex-auto overflow-y-auto overflow-x-hidden overscroll-contain"
        >
          {rows.map((h, index) => {
            const already = openHostIds.has(h.id);
            const where = `${h.username}@${h.hostname}:${h.port}`;
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => onOpen(h)}
                // Both on the same pointer and focus events: spread one
                // after the other, the hint's switched the card off.
                {...chainHandlers(
                  detailCard(`host:${h.id}`, () => (
                    <HostDetails host={h} already={already} count={count} />
                  )),
                  hint(
                    count > 1
                      ? `Open ${count} terminals on ${h.label} (${where})`
                      : `Open a terminal on ${h.label} (${where})`,
                  ),
                )}
                className={cn(
                  "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground",
                  filter.active && index === 0 && TOP_MATCH_CLASS,
                )}
              >
                <ServerIcon
                  className={cn(
                    "h-3.5 w-3.5 shrink-0",
                    !isTintable(h.color) && "text-muted-foreground",
                  )}
                  style={isTintable(h.color) ? { color: h.color } : undefined}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {h.label}
                    {already && (
                      <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                        already open
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {where}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

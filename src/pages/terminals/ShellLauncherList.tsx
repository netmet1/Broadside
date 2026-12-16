import { useEffect, useState } from "react";

import {
  listCustomTerminals,
  type CustomTerminal,
  type LocalShell,
} from "@/lib/tauri/local";
import { useShellColors } from "@/lib/useShellColors";
import { cn } from "@/lib/utils";
import {
  LauncherSectionHeader,
  SectionDropLine,
  SectionResizeHandle,
  type SectionDrag,
  type SectionSize,
} from "@/pages/terminals/LauncherSection";
import { useDetailCard } from "@/pages/terminals/useDetailCard";
import { ShellDetails } from "@/pages/terminals/launcherDetails";
import { LauncherFilterBox, NoMatches } from "@/pages/terminals/LauncherFilter";
import {
  TOP_MATCH_CLASS,
  useLauncherFilter,
} from "@/pages/terminals/useLauncherFilter";
import { useSectionFloor } from "@/pages/terminals/launcherFloor";
import { LocalShellIcon } from "@/pages/terminals/LocalShellIcon";

type Props = {
  /** Every shell this machine has, hidden ones included. */
  all: LocalShell[];
  /** The ones not hidden in Settings: what the list shows. */
  shells: LocalShell[];
  /** Why the shells could not be listed, if they could not. */
  error: string | null;
  /** How many copies one click opens, for the details card. */
  count: number;
  onOpen: (shell: LocalShell) => void;
  open: boolean;
  onToggle: () => void;
  sectionDrag?: SectionDrag;
  sectionSize?: SectionSize;
};

/**
 * The Local shells section of the Terminals "+" launcher: the shells this
 * machine has, minus the ones hidden in Settings.
 *
 * Short lists give way last: the proportional shrink would otherwise take
 * eight shells down to one row while sixty profiles kept eight. `shrink-[0.3]`
 * still lets it give up height once the long lists are at theirs.
 */
export function ShellLauncherList({
  all,
  shells,
  error,
  count,
  onOpen,
  open,
  onToggle,
  sectionDrag,
  sectionSize,
}: Props) {
  const shellColors = useShellColors();
  const detailCard = useDetailCard();
  const filter = useLauncherFilter(
    shells,
    (s) => s.label,
    (s) => [s.id, s.kind],
  );
  const rows = filter.shown;

  // Your own terminals, so the details card can name the program behind one.
  // A cheap database read, made while the menu is open (this list is mounted
  // only then).
  const [custom, setCustom] = useState<CustomTerminal[]>([]);
  const hasCustom = shells.some((s) => s.id.startsWith("custom:"));
  useEffect(() => {
    if (!hasCustom) return;
    let cancelled = false;
    listCustomTerminals()
      .then((list) => {
        if (!cancelled) setCustom(list);
      })
      .catch(() => {
        // The card then shows the shell's id instead of its program.
      });
    return () => {
      cancelled = true;
    };
  }, [hasCustom]);

  const showsRows = open && rows.length > 0;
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
    <div
      {...sectionDrag?.rowProps}
      ref={floorSectionRef}
      style={sectionStyle}
      className={cn(
        "relative mt-1 flex shrink-[0.3] flex-col border-t border-border/60 pt-1",
        sectionDrag?.dragging && "opacity-40",
      )}
    >
      <SectionDropLine side={sectionDrag?.dropSide ?? null} />
      {showsRows && sectionSize && (
        <SectionResizeHandle onPointerDown={startResize} onDoubleClick={resetSize} />
      )}
      <LauncherSectionHeader
        title="Local shells"
        count={shells.length}
        open={open}
        onToggle={onToggle}
        gripProps={sectionDrag?.gripProps}
        hintText={
          open
            ? "Roll the local shells away. It stays rolled up until you open it again, restarts included"
            : "Show the local shells"
        }
      />
      {open && filter.enabled && (
        <LauncherFilterBox
          query={filter.query}
          onQuery={filter.setQuery}
          shownCount={rows.length}
          totalCount={shells.length}
          noun="shells"
          onEnter={() => rows[0] && onOpen(rows[0])}
          advanced={filter.advanced}
          onAdvanced={filter.setAdvanced}
          details="each shell's id and kind"
        />
      )}
      {!open ? null : all.length === 0 ? (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          {error
            ? "Couldn't list local shells. Rebuild the app and try again."
            : "No local shells found."}
        </p>
      ) : shells.length === 0 ? (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          All local shells are hidden. Enable them in Settings, Appearance.
        </p>
      ) : rows.length === 0 ? (
        <NoMatches noun="shells" />
      ) : (
        <div
          ref={floorListRef}
          className="min-h-0 flex-auto overflow-y-auto overflow-x-hidden overscroll-contain"
        >
          {rows.map((sh, index) => (
            <button
              key={sh.id}
              type="button"
              onClick={() => onOpen(sh)}
              {...detailCard(`shell:${sh.id}`, () => (
                <ShellDetails
                  shell={sh}
                  custom={custom.find((c) => `custom:${c.id}` === sh.id)}
                  color={shellColors[sh.kind] ?? null}
                  count={count}
                />
              ))}
              className={cn(
                "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground",
                filter.active && index === 0 && TOP_MATCH_CLASS,
              )}
            >
              <LocalShellIcon
                kind={sh.kind}
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              />
              <span className="truncate">{sh.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

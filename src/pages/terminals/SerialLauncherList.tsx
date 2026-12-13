import { IS_MAC } from "@/lib/platform";
import { useHint } from "@/lib/status";
import {
  BAUD_RATES,
  DEFAULT_BAUD,
  portLabel,
  type SerialPort,
} from "@/lib/tauri/serial";
import { cn } from "@/lib/utils";
import {
  LauncherSectionHeader,
  SectionDropLine,
  SectionResizeHandle,
  type SectionDrag,
  type SectionSize,
} from "@/pages/terminals/LauncherSection";
import { LocalShellIcon } from "@/pages/terminals/LocalShellIcon";
import { useSectionFloor } from "@/pages/terminals/launcherFloor";

type Props = {
  ports: SerialPort[];
  /** The line speed each port will open at. */
  bauds: Record<string, number>;
  onBaud: (port: string, baud: number) => void;
  /** Ports that already have a tab: a port belongs to one program at a time. */
  openPorts: Set<string>;
  onOpen: (port: SerialPort) => void;
  open: boolean;
  onToggle: () => void;
  sectionDrag?: SectionDrag;
  sectionSize?: SectionSize;
};

/**
 * The Serial console section of the Terminals "+" launcher.
 *
 * A COM port is not a shell and does not belong in the shells list: nothing is
 * spawned, there is no working directory, and the port is exclusive, so "how
 * many" cannot apply to it. Its own section, listed fresh every time the menu
 * opens. Until 1.7.0 it was pinned to the bottom of the menu; it now moves,
 * rolls up and resizes like the other sections.
 *
 * The speed sits on the row rather than above the list because it belongs to
 * the port, not to the session you are about to start: two cables in the same
 * machine routinely want different speeds, and what each one wanted last time
 * is the answer you want offered.
 */
export function SerialLauncherList({
  ports,
  bauds,
  onBaud,
  openPorts,
  onOpen,
  open,
  onToggle,
  sectionDrag,
  sectionSize,
}: Props) {
  const hint = useHint();
  const showsRows = open && ports.length > 0;
  const {
    sectionRef: floorSectionRef,
    listRef: floorListRef,
    sectionStyle,
    startResize,
    resetSize,
  } = useSectionFloor(
    showsRows,
    ports.length,
    sectionSize?.heightRem ?? null,
    sectionSize?.onHeight,
  );
  const portWord = IS_MAC ? "serial" : "COM";
  return (
    // Short on every machine (a port or two, usually none), so like the local
    // shells it gives up height last.
    <div
      {...sectionDrag?.rowProps}
      className={cn(
        "relative mt-1 flex shrink-[0.3] flex-col border-t border-border/60 pt-1",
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
        title="Serial console"
        count={ports.length}
        open={open}
        onToggle={onToggle}
        hintText={
          open
            ? "Roll the serial ports away. It stays rolled up until you open it again, restarts included"
            : `Show the ${portWord} ports, to open a console on one`
        }
      />
      {!open ? null : ports.length === 0 ? (
        <p className="px-2 py-1 text-xs text-muted-foreground">
          No {portWord} ports found. Plug in a console cable or USB serial
          adapter and open this menu again.
        </p>
      ) : (
        <div
          ref={floorListRef}
          className="min-h-0 flex-auto overflow-y-auto overflow-x-hidden overscroll-contain"
        >
          {ports.map((p) => {
            const alreadyOpen = openPorts.has(p.name);
            const baud = bauds[p.name] ?? DEFAULT_BAUD;
            return (
              <div
                key={p.name}
                className="group flex items-center gap-1 rounded-sm px-2 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground"
              >
                <button
                  type="button"
                  disabled={alreadyOpen}
                  onClick={() => onOpen(p)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-not-allowed disabled:opacity-50"
                  {...hint(
                    alreadyOpen
                      ? `${portLabel(p.name)} is already open in a tab. A ${portWord} port belongs to one program at a time, so close that tab before opening it again.`
                      : `Open a terminal on ${portLabel(p.name)} at ${baud} baud, 8N1. Nothing appears until the device says something, so press Enter if the pane looks empty.`,
                  )}
                >
                  <LocalShellIcon
                    kind="serial"
                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                  />
                  <span className="min-w-0">
                    <span className="block truncate">
                      {portLabel(p.name)}
                      {alreadyOpen && (
                        <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                          already open
                        </span>
                      )}
                    </span>
                    {p.description && (
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {p.description}
                      </span>
                    )}
                  </span>
                </button>
                {/* A native select: this menu is a hand-rolled div rather
                    than a portalled one, so there is no focus or layering to
                    fight. */}
                <select
                  value={baud}
                  disabled={alreadyOpen}
                  onChange={(e) => onBaud(p.name, Number(e.target.value))}
                  aria-label={`Line speed for ${p.name}`}
                  title="Line speed (baud)"
                  className="shrink-0 rounded border border-input bg-background px-1 py-0.5 font-mono text-xs disabled:opacity-50"
                >
                  {BAUD_RATES.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

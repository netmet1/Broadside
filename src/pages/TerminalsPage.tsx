import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ChevronDownIcon,
  BookmarkPlusIcon,
  CopyPlusIcon,
  Grid2x2Icon,
  Grid2x2XIcon,
  ArrowRightLeftIcon,
  LayersIcon,
  ListFilterIcon,
  Maximize2Icon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DEFAULT_BAUD,
  listSerialPorts,
  loadBaud,
  saveBaud,
  serialAsShell,
  serialPortOf,
  type SerialPort,
} from "@/lib/tauri/serial";

import {
  TerminalView,
  type ConnectionGate,
  type TerminalPhaseKind,
  type TerminalSearchHandle,
} from "@/components/TerminalView";
import { TofuKeyDialog } from "@/components/TofuKeyDialog";
import { KeyMismatchDialog } from "@/components/KeyMismatchDialog";
import { SearchBar } from "@/components/SearchBar";
import { SerialLeftOutConfirm } from "@/components/SerialLeftOutNote";
import { ptyClose, ptyWrite } from "@/lib/tauri/pty";
import { errorMessage, listHosts, type Host } from "@/lib/tauri/hosts";
import { type LocalShell, listLocalShells } from "@/lib/tauri/local";
import {
  duplicateSuffixes,
  labelInitials,
  sessionColor,
  sessionLabel,
  sessionScope,
  type LocalShellOpenOpts,
  type TermSession,
} from "@/pages/terminals/session";
import {
  loadDisabledShells,
  reconcileDisabledShells,
} from "@/lib/localShellPrefs";
import { IS_MAC, isModKey, keyLabel, SHORTCUTS } from "@/lib/platform";
import { isTintable } from "@/lib/terminalColors";
import { useShellColors } from "@/lib/useShellColors";
import {
  isSshProfile,
  missingShellNote,
  sshHostId,
  type ShellProfile,
} from "@/lib/localShellProfiles";
import { sshStartupLine } from "@/lib/sshStartupLine";
import { isGuardHeld, sshStartupHits, startupConfirmOn } from "@/lib/startupGuard";
import { useGrowOnlyWidth } from "@/pages/terminals/useGrowOnlyWidth";
import { useTerminalBackgrounds } from "@/pages/terminals/useTerminalBackgrounds";
import type { GuardHit } from "@/lib/tauri/broadcast";
import { dismissWarning } from "@/lib/dismissedWarnings";
import { isCloseGuardEnabled } from "@/lib/closeGuard";
import { CloseSessionDialog } from "@/pages/terminals/CloseSessionDialog";
import { ConfirmDestructiveDialog } from "@/components/ConfirmDestructiveDialog";
import { profileOpenOpts } from "@/pages/templates/launch";
import { ShellProfileDialog } from "@/components/ShellProfileDialog";
import { SaveTabProfileGuard } from "./terminals/SaveTabProfileGuard";
import {
  canSaveAsProfile,
  useSaveTabAsProfile,
  type ProfileDraft,
} from "./terminals/useSaveTabAsProfile";
import { ShellProfileImportDialog } from "@/components/ShellProfileImportDialog";
import { HostLauncherList } from "@/pages/terminals/HostLauncherList";
import { fitLauncherFloors } from "@/pages/terminals/launcherFloor";
import { SaveSizesConfirm } from "@/pages/terminals/SaveSizesConfirm";
import { describeSessionCount } from "@/pages/terminals/sessionCount";
import { DownElsewhere } from "@/pages/terminals/DownElsewhere";
import { NewColumnSlot, type SectionSize } from "@/pages/terminals/LauncherSection";
import { LauncherDetailCardHost } from "@/pages/terminals/LauncherDetailCard";
import { ShellLauncherList } from "@/pages/terminals/ShellLauncherList";
import { useSectionNeeds } from "@/pages/terminals/useSectionNeeds";
import { SerialLauncherList } from "@/pages/terminals/SerialLauncherList";
import { useLauncherLayout } from "@/pages/terminals/useLauncherLayout";
import { ProfileLauncherList } from "@/pages/terminals/ProfileLauncherList";
import { TemplateLauncherList } from "@/pages/terminals/TemplateLauncherList";
import { WorkspaceStrip } from "@/pages/terminals/WorkspaceStrip";
import { useControlsAutoHide } from "@/pages/terminals/useControlsAutoHide";
import type { Workspace } from "@/pages/terminals/useWorkspaces";
import { SplitHandles } from "@/pages/terminals/SplitHandles";
import {
  CornerGrip,
  GridBlanks,
  TogetherGrips,
} from "@/pages/terminals/GridTileChrome";
import { HeldWorkspace } from "@/pages/terminals/HeldWorkspace";
import { usePacedConnect } from "@/pages/terminals/usePacedConnect";
import {
  useGridSplitters,
  type SlotWidths,
  type TileChange,
} from "@/pages/terminals/useGridSplitters";
import {
  GRID_FLOOR_COLS,
  TILE_BORDER_Y,
  linesToPx,
  pxToLines,
  tileWidthPx,
  type GridSizes,
  type TwoUpSplit,
} from "@/lib/gridShape";
import { useLauncherTemplates } from "@/pages/terminals/useLauncherTemplates";
import { copyName } from "@/pages/templates/copyName";
import { useProfileActions } from "@/lib/useProfileActions";
import {
  useGridLayout,
  type TermLayout,
} from "@/pages/terminals/useGridLayout";
import {
  useGridResize,
} from "@/pages/terminals/useGridResize";
import { useGridTemplate } from "@/pages/terminals/useGridTemplate";
import {
  updateTemplate,
  type Template,
  type TemplateItem,
  type TemplateLayout,
} from "@/lib/tauri/templates";
import { BroadcastRail } from "@/pages/terminals/BroadcastRail";
import { LocalShellIcon } from "@/pages/terminals/LocalShellIcon";
import { TerminalRail, type SnapshotButton } from "@/pages/terminals/TerminalRail";
import { useGridFocus } from "@/pages/terminals/useGridFocus";
import {
  closeOthersOptions,
  kindPlural,
  kindsPresent,
} from "@/pages/terminals/sessionKinds";
import { useKindFilter } from "@/pages/terminals/useKindFilter";
import { useRefusedFolderNotice } from "@/pages/terminals/useRefusedFolderNotice";
import { useCloseOthers } from "@/pages/terminals/useCloseOthers";
import { CloseOthersDialog } from "@/pages/terminals/CloseOthersDialog";
import type { SearchOptions } from "@/lib/search";
import {
  DEFAULT_BULK_CONFIRM_OVER,
  getAppSettings,
} from "@/lib/tauri/settings";
import {
  loadCollapsedSections,
  rememberCollapsedSections,
  useSectionHeights,
  type LauncherSection,
} from "@/lib/launcherSections";
import { useMirroredSessions } from "@/lib/mirroredSessions";
import { useHint, usePageStatus } from "@/lib/status";
import { useDismissOnOutside } from "@/lib/useDismissOnOutside";
import { useShortcuts } from "@/lib/useShortcuts";
import { cn } from "@/lib/utils";
import { useWindowSize } from "@/lib/useWindowSize";

const TABS_COMPACT_KEY = "terminal-tabs-compact";
/** "1" shows the broadcast rail beside the panes. Persisted so the choice
 * survives a restart, like the layout and grid-title prefs. */
const BROADCAST_RAIL_KEY = "terminal-broadcast-rail";
/** "1" rolls the tab strip away in Grid, giving its row to the tiles. */
const TAB_BAR_HIDDEN_KEY = "terminal-tab-bar-hidden";

/** How long a lone click on a profile's bin waits before it explains itself.
 *
 * A double-click delivers its first `click` before the `dblclick`, so the hint
 * has to hang back long enough not to flash on the way past. Windows' own
 * double-click threshold is 500ms and can be set higher, so this is not a
 * guarantee on its own: opening the dialog also dismisses the hint outright,
 * which covers the slow double-click this delay does not. */
const DELETE_HINT_DELAY_MS = 400;

/** A profile with a startup command gets a far stricter threshold than the
 * configured one: every copy runs that command again, and two accidental runs
 * of a deploy script are a different kind of accident than two idle prompts.
 * Anything past one asks, whatever the setting says.
 *
 * Not configurable for that reason. The setting exists so an operator who opens
 * eight shells at a time stops being asked about eight shells; it was never
 * about how many times a deploy script should silently run. */
const BULK_STARTUP_WARN = 1;

/** Fallback cap on the bulk-open count when the settings probe hasn't answered
 * yet (the real cap is the configured/suggested max concurrent sessions). */
const DEFAULT_MAX_SHELLS = 32;

/** Everything in the controls strip the keyboard can land on, in the order Tab
 * walks them. Ctrl+Shift+T focuses the first, and Tab wraps at the last: with
 * no wrap it walks off the end into the grid, where the next stops are per-tab
 * buttons that only appear on hover and then a terminal, and focusing a
 * terminal scrolls the grid under it. Hidden controls are skipped: the "+"
 * launcher's menu items are not in the DOM until it opens, but a disabled or
 * display:none control would otherwise be a stop with nothing to see. So is
 * anything holding tabindex="-1", which is how the tab strip keeps itself to a
 * single stop: a button is focusable by default, so asking for buttons and
 * leaving it there counted the per-tab controls of every session, including the
 * ones Tab itself walks straight past. */
function focusablesIn(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  const found = root.querySelectorAll<HTMLElement>(
    "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]",
  );
  return [...found].filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
}

/** Is a point inside an element's box? Measured, not hit-tested.
 *
 * getBoundingClientRect gives the rectangle the element is painted in, transform
 * and all, and it does not care what pointer-events has been set to: a box that
 * has been made inert is still exactly where it was. That is the whole reason
 * this exists rather than :hover or elementFromPoint. See the fullscreen strip's
 * pointer tracker for what makes the difference. */
function pointInBox(el: HTMLElement | null, x: number, y: number): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** Nothing hanging from the top of the window reaches this far down, so a
 * pointer below this line cannot be on the fullscreen strip and does not need
 * measuring. Only here to keep the tracker from reading layout on every mouse
 * move across a wall of terminals; the answer above the line is still measured.
 * A generous multiple of the tallest the strip gets at the largest app font. */
const STRIP_REACH_PX = 400;

/** Session shapes and naming live in ./terminals/session, so anything that only
 * needs "what is this tab called" can have it without importing this page.
 * Re-exported here because App and the broadcast pages already import the types
 * from this module. */
export type {
  SshTermSession,
  LocalTermSession,
  TermSession,
  LocalShellOpenOpts,
} from "@/pages/terminals/session";

/** Re-exported for the broadcast panels, which already import it from here. */
export { LocalShellIcon };

type Props = {
  /** Every open session, in every workspace. Only the ones in the workspace
   * on screen are shown; the rest stay mounted and hidden, so their shells
   * keep running. See pages/terminals/useWorkspaces. */
  sessions: TermSession[];
  workspaces: Workspace[];
  activeWorkspaceId: string;
  onSwitchWorkspace: (id: string) => void;
  onNewWorkspace: () => void;
  onRenameWorkspace: (id: string, name: string) => void;
  onRecolorWorkspace: (id: string, color: string) => void;
  /** Set how a workspace's grid shares the pane (null: evenly), outright or
   * from what it has now. */
  onSetWorkspaceSizes: (
    id: string,
    sizes: GridSizes | null | ((prev: GridSizes | null) => GridSizes | null),
  ) => void;
  /** A held workspace's Connect was pressed (see useSnapshots). */
  onReleaseWorkspace: (id: string) => void;
  /** Tabs or Grid, for one workspace. */
  onSetWorkspaceView: (id: string, view: TermLayout) => void;
  /** Ask for a name and save every open workspace as a snapshot. */
  onSaveSnapshot: () => void;
  canSaveSnapshot: boolean;
  /** The controls row's snapshot button: update the snapshot the open
   * workspaces came from, or save them as a new one (see useSnapshots). */
  snapshotButton: SnapshotButton | null;
  /** Move a workspace to where another one is in the row. */
  onReorderWorkspace: (sourceId: string, targetId: string) => void;
  /** Close every tab in a workspace, and the workspace. Asked about here
   * first when it has tabs. */
  onCloseWorkspace: (id: string) => void;
  /** Move a tab to another workspace, or a new one (null). */
  onMoveToWorkspace: (sessionId: string, workspaceId: string | null) => void;
  activeId: string | null;
  visible: boolean;
  /** Session ids with a live connection, a disconnected SSH tab shows a red label. */
  connectedSessions: Set<string>;
  onConnectionChange: (sessionId: string, connected: boolean) => void;
  onManageShortcuts: () => void;
  /** Open Settings at the session section. The link on the amber line a pane
   * shows when the idle timeout closed it, so the answer to "why did that
   * happen" is one click from where it happened. */
  onOpenSessionSettings: () => void;
  onActivate: (id: string) => void;
  onCloseSession: (id: string) => void;
  /** Reorder tabs: drop the dragged session in front of the target. */
  onReorder: (sourceId: string, targetId: string) => void;
  /** Rename a local shell tab for the rest of this session. An empty title
   * clears the override and falls back to the derived shell/profile label. */
  onRenameSession: (id: string, title: string) => void;
  /** A second tab on the same target, landing directly after this one. */
  onDuplicateSession: (id: string) => void;
  /** Maximize the given terminal to fill the whole window. */
  onMaximize: (id: string) => void;
  /** Whether the terminal is currently maximized (hides the page chrome). */
  maximized: boolean;
  /** Whether the grid is filling the screen. Owned by App because it hides the
   * app chrome, driven from here because this is where the layout is known. */
  gridFullscreen: boolean;
  onGridFullscreen: (on: boolean) => void;
  /** Open a local shell (PowerShell / pwsh / Command Prompt / WSL) as a tab.
   * `opts` carries a saved profile's cwd / startup command / name when the open
   * came from a profile rather than a plain shell pick. */
  onOpenLocalShell: (shell: LocalShell, opts?: LocalShellOpenOpts) => void;
  /** Open an SSH tab per host, from the "+" launcher's Hosts section. Takes a
   * list rather than one host because the launcher's count can ask for several
   * copies of the same one, and App makes a session per entry. */
  onOpenHosts: (hosts: Host[], opts?: LocalShellOpenOpts) => void;
  /** Go to the Hosts tab with the new-host form open (the launcher's Hosts
   * section's New). */
  onNewHost: () => void;
  /** Hand the grid on screen to the Templates tab as a new template, to be
   * named and saved there, with its sizes when its lines were dragged. */
  onSaveAsTemplate: (items: TemplateItem[], layout: TemplateLayout | null) => void;
  /** Open a saved template from the launcher's Templates section. App asks
   * where the tabs go when some are open already. */
  onOpenTemplate: (template: Template) => void;
  /** Put a template in the Templates tab's editor: the saved one for Edit, an
   * unsaved copy for Duplicate, an empty one for New (null). */
  onEditTemplate: (template: Template | null) => void;
  onDuplicateTemplate: (template: Template) => void;
};

/** Whether this session's shell treats a form feed (Ctrl-L) as "redraw the
 * prompt", which is what Reset display leans on to bring the prompt back
 * without running anything.
 *
 * True for readline/zle shells (SSH hosts, WSL, Git Bash and friends) and for
 * PowerShell, where PSReadLine binds Ctrl-L to ClearScreen. False for Command
 * Prompt, whose console line editor has no binding for it and would leave the
 * character sitting on the command line. Unknown kinds are treated as Command
 * Prompt: a stray glyph on someone's prompt is a worse failure than a pane that
 * needs one press of Enter. */
function redrawsOnFormFeed(session: TermSession | undefined): boolean {
  if (!session) return false;
  if (session.type === "ssh") return true;
  return ["wsl", "posix", "powershell", "pwsh"].includes(session.shell.kind);
}

export function TerminalsPage({
  sessions: allSessions,
  workspaces,
  activeWorkspaceId,
  onSwitchWorkspace,
  onNewWorkspace,
  onRenameWorkspace,
  onRecolorWorkspace,
  onSetWorkspaceSizes,
  onReleaseWorkspace,
  onSetWorkspaceView,
  onSaveSnapshot,
  canSaveSnapshot,
  snapshotButton,
  onReorderWorkspace,
  onCloseWorkspace,
  onMoveToWorkspace,
  activeId,
  visible,
  connectedSessions,
  onConnectionChange,
  onManageShortcuts,
  onOpenSessionSettings,
  onActivate,
  onCloseSession,
  onReorder,
  onRenameSession,
  onDuplicateSession,
  onMaximize,
  maximized,
  gridFullscreen,
  onGridFullscreen,
  onOpenLocalShell,
  onOpenHosts,
  onNewHost,
  onSaveAsTemplate,
  onOpenTemplate,
  onEditTemplate,
  onDuplicateTemplate,
}: Props) {
  // The workspace on screen. Everything on this page that is about "the tabs"
  // (the strip, the grid, the filter, Close others, the broadcast rail, Save
  // as template) works on these. The few things that must see every session
  // (keeping panes mounted, connection phases, which COM ports are held, tab
  // numbering) use `allSessions`.
  const sessions = useMemo(
    () => allSessions.filter((s) => s.workspaceId === activeWorkspaceId),
    [allSessions, activeWorkspaceId],
  );
  const workspaceCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of allSessions) {
      m.set(s.workspaceId, (m.get(s.workspaceId) ?? 0) + 1);
    }
    return m;
  }, [allSessions]);
  const [workspaceClosing, setWorkspaceClosing] = useState<Workspace | null>(
    null,
  );
  const requestCloseWorkspace = (id: string) => {
    const w = workspaces.find((x) => x.id === id);
    if (!w) return;
    if ((workspaceCounts.get(id) ?? 0) === 0) onCloseWorkspace(id);
    else setWorkspaceClosing(w);
  };
  const shortcuts = useShortcuts(visible);
  // Local shells available on this machine, for the "+" launcher menu.
  const [localShells, setLocalShells] = useState<LocalShell[]>([]);
  const [shellsError, setShellsError] = useState<string | null>(null);
  // Shells the user hid in Settings -> Appearance (stored by id).
  const [disabledShells, setDisabledShells] = useState<Set<string>>(new Set());
  // Re-read on every visit rather than once at mount, so a custom terminal
  // added in Settings shows up in the launcher straight away. The detected
  // shells behind this are cached in the backend, so the repeat calls only cost
  // a database read for the custom ones.
  // Re-read the hide list on every visit, so a change made in Settings takes
  // effect on return: this page stays mounted, so nothing else would notice.
  // Adjusted during render rather than inside the effect below, so the launcher
  // never paints the previous visit's list for a frame. It still lands before
  // the fetch's own prune, because render runs before the effect does.
  const [wasVisibleForShells, setWasVisibleForShells] = useState(visible);
  if (wasVisibleForShells !== visible) {
    setWasVisibleForShells(visible);
    if (visible) setDisabledShells(loadDisabledShells());
  }
  useEffect(() => {
    if (!visible) return;
    listLocalShells()
      .then((s) => {
        setLocalShells(s);
        setShellsError(null);
        // Pruning happens here, against the list that has just arrived, and not
        // in an effect of its own keyed on `localShells`. That is what this was,
        // and such an effect also runs the moment `visible` flips, when
        // `localShells` is still the empty array it starts as. Reconciling
        // against an empty list reads as "none of these shells exist any more",
        // so it deleted the whole hide list and saved the deletion, on the first
        // visit to this page in every run of the app. The setting looked like it
        // did not survive a restart because it did not.
        setDisabledShells(reconcileDisabledShells(s.map((x) => x.id)));
      })
      .catch((e) => {
        // Surface the failure (e.g. a stale build missing the command) instead
        // of silently hiding the launcher.
        console.error("[TerminalsPage] listLocalShells failed", e);
        setShellsError(errorMessage(e));
      });
  }, [visible]);
  const enabledShells = useMemo(
    () => localShells.filter((s) => !disabledShells.has(s.id)),
    [localShells, disabledShells],
  );
  // The local-shell launcher menu (a self-contained dropdown, robust in the
  // webview, unlike a Select used as an action menu).
  const [shellMenuOpen, setShellMenuOpen] = useState(false);
  const launcherRef = useRef<HTMLDivElement>(null);
  const closeShellMenu = useCallback(() => setShellMenuOpen(false), []);

  // The menu is as tall as the room between its top and the bottom of the
  // page, measured, and measured again whenever the window changes size
  // (smoke test 69-6, O9). A fixed `100vh - 5rem` did not know where the
  // menu starts, so with enough hosts the serial section hung below the
  // window and the page scrolled to reach it. Inside that height the sections
  // share the room (see the flex classes on each): every header stays, every
  // open list keeps up to three whole rows, and the lists scroll within
  // themselves.
  // Written straight onto the element because it is layout, not state.
  const shellMenuRef = useRef<HTMLDivElement>(null);
  const windowSize = useWindowSize();
  useLayoutEffect(() => {
    const menu = shellMenuRef.current;
    if (!shellMenuOpen || !menu) return;
    const page = menu.closest("main")?.getBoundingClientRect().bottom;
    const floor = Math.min(page ?? window.innerHeight, window.innerHeight);
    const room = Math.floor(floor - menu.getBoundingClientRect().top - 8);
    menu.style.maxHeight = `${Math.max(room, 160)}px`;
    // A shorter menu may no longer hold every open list at three rows.
    fitLauncherFloors(menu);
  }, [shellMenuOpen, windowSize]);

  // Sessions whose hand-typed commands MultiTerminal is copying into its log
  // (Show Manual Activity, for the hosts checked there). Marked on the tab,
  // because the toggle lives on a page you may not be looking at and the shell
  // in front of you gives nothing away. See lib/mirroredSessions.
  const mirroredSessions = useMirroredSessions();

  // COM ports, for the launcher's serial section. Re-read every time the menu
  // opens rather than once at startup like the shell list: a USB serial adapter
  // is a thing you plug in, and a list fixed at launch would mean restarting the
  // app to see a dongle you have just connected. The enumeration is a registry
  // read, so asking again costs nothing.
  const [serialPorts, setSerialPorts] = useState<SerialPort[]>([]);
  // The line speed each port will open at. Seeded from what that port was last
  // opened at, so the second console session on the same cable is one click.
  const [serialBauds, setSerialBauds] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!shellMenuOpen) return;
    let cancelled = false;
    listSerialPorts()
      .then((ports) => {
        if (cancelled) return;
        setSerialPorts(ports);
        setSerialBauds((prev) => {
          const next = { ...prev };
          // Only fill gaps: a speed the operator has already changed in this
          // open menu must not be reset by the list refreshing under them.
          for (const p of ports) {
            if (next[p.name] === undefined) next[p.name] = loadBaud(p.name);
          }
          return next;
        });
      })
      .catch(() => {
        // No serial hardware, or an enumeration that failed: the section says
        // "no ports" either way, and nothing else in the menu is affected.
        if (!cancelled) setSerialPorts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [shellMenuOpen]);

  // Which of the launcher's three lists are rolled up. One preference for all
  // of them, held here rather than in each section, because the sections are
  // written as separate components and the menu is what remembers. Loaded once
  // at mount: nothing else in the app writes this key, so re-reading it on
  // every visit would only cost a parse.
  const [collapsed, setCollapsed] = useState<Set<LauncherSection>>(
    loadCollapsedSections,
  );
  // Built from the current value rather than inside a state updater, because
  // the write to localStorage goes with it and an updater that touches the
  // outside world is not a pure function of its argument: React is entitled to
  // call one twice. A twisty is a click, so there is nothing to batch against.
  const toggleSection = useCallback(
    (section: LauncherSection) => {
      const next = new Set(collapsed);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      rememberCollapsedSections(next);
      setCollapsed(next);
    },
    [collapsed],
  );
  // The heights the sections were dragged to (Settings > Appearance resets
  // them), handed to each section with how to change its own.
  const { heights: sectionHeights, setHeight: setSectionHeight } =
    useSectionHeights();
  const sectionSize = (section: LauncherSection): SectionSize => ({
    heightRem: sectionHeights[section] ?? null,
    onHeight: (rem) => setSectionHeight(section, rem),
  });

  // Saved hosts, for the launcher's Hosts section. Read every time the menu
  // opens, like the COM ports and unlike the shells: hosts are added and edited
  // on another tab, this page stays mounted for the life of the app, and a list
  // fixed at startup would mean a host you added five minutes ago is missing
  // from the one menu whose job is to open it.
  const [launcherHosts, setLauncherHosts] = useState<Host[]>([]);
  const [launcherHostsLoading, setLauncherHostsLoading] = useState(true);
  const [launcherHostsError, setLauncherHostsError] = useState<string | null>(
    null,
  );
  useEffect(() => {
    if (!shellMenuOpen) return;
    let cancelled = false;
    listHosts()
      .then((list) => {
        if (cancelled) return;
        setLauncherHosts(list);
        setLauncherHostsError(null);
        setLauncherHostsLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        // The section says so and the rest of the menu is unaffected: a database
        // that will not answer is the Hosts tab's problem to explain.
        console.error("[TerminalsPage] listHosts failed", e);
        setLauncherHostsError(errorMessage(e));
        setLauncherHostsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shellMenuOpen]);

  // Hosts that already have a tab, so the launcher can say so on the row. Not a
  // guard: see HostLauncherList for why a second session is allowed to happen
  // without a question.
  const openHostIds = useMemo(() => {
    const ids = new Set<number>();
    for (const sn of allSessions) if (sn.type === "ssh") ids.add(sn.host.id);
    return ids;
  }, [allSessions]);

  // Open one serial console. Deliberately not routed through requestOpenShells:
  // that exists to open N copies of a shell, and a COM port is exclusive, so the
  // second copy could only ever fail. One cable, one tab.
  const openSerial = useCallback(
    (port: SerialPort) => {
      const baud = serialBauds[port.name] ?? DEFAULT_BAUD;
      saveBaud(port.name, baud);
      setShellMenuOpen(false);
      onOpenLocalShell(serialAsShell(port, baud));
    },
    [serialBauds, onOpenLocalShell],
  );

  // Bulk-open: how many copies of a chosen shell the "+" launcher opens at once,
  // and the cap on that count (the configured max concurrent sessions, or the
  // machine's suggested max, whichever the settings expose). Kept as a string so
  // the input can be cleared while typing; parsed/clamped at open time.
  const [shellCount, setShellCount] = useState("1");
  const [maxShells, setMaxShells] = useState(DEFAULT_MAX_SHELLS);
  // Above how many at once every bulk action on this page asks first. Read from
  // the same settings fetch as the cap above, and re-read on every visit, which
  // is what makes a change in Settings apply without a restart: leaving that
  // page to come back here is the only route to using it.
  const [bulkConfirmOver, setBulkConfirmOver] = useState(
    DEFAULT_BULK_CONFIRM_OVER,
  );
  useEffect(() => {
    if (!visible) return;
    getAppSettings()
      .then((s) => {
        const cap =
          s.max_concurrent_sessions ??
          s.local_probe?.suggested_max_sessions ??
          DEFAULT_MAX_SHELLS;
        setMaxShells(Math.max(1, cap));
        setBulkConfirmOver(s.bulk_confirm_over);
      })
      .catch(() => {});
  }, [visible]);
  // A pending bulk open awaiting the "that's a lot of shells" confirmation. Holds
  // the profile opts (cwd / startup / name) when the open came from a profile.
  const [bulkConfirm, setBulkConfirm] = useState<{
    shell: LocalShell;
    count: number;
    opts?: LocalShellOpenOpts;
  } | null>(null);

  // Open `count` copies of a shell (each append is a functional state update in
  // App, so N calls accumulate N distinct sessions). `opts` carries a profile's
  // cwd / startup command / name, applied identically to every copy.
  const openShells = useCallback(
    (shell: LocalShell, count: number, opts?: LocalShellOpenOpts) => {
      for (let i = 0; i < count; i++) onOpenLocalShell(shell, opts);
    },
    [onOpenLocalShell],
  );
  // What the "How many" box is actually asking for: the typed value, clamped to
  // [1, maxShells], with anything unreadable (an empty box mid-edit) counting as
  // one. One number for the whole menu, because one box governs the whole menu:
  // the shells, the profiles and now the hosts.
  const launchCount = useMemo(() => {
    const parsed = Number.parseInt(shellCount, 10);
    return Math.min(
      Math.max(Number.isFinite(parsed) ? parsed : 1, 1),
      maxShells,
    );
  }, [shellCount, maxShells]);

  // Launcher pick: if it's an excessive batch, confirm first, otherwise open
  // immediately. Shared by the plain shell rows and the profile rows (the latter
  // pass `opts`). A profile that types a startup command confirms past a single
  // copy, not past 7.
  const requestOpenShells = useCallback(
    (shell: LocalShell, opts?: LocalShellOpenOpts) => {
      setShellMenuOpen(false);
      const warnAt = opts?.startupCommand
        ? BULK_STARTUP_WARN
        : bulkConfirmOver;
      if (launchCount > warnAt) {
        setBulkConfirm({ shell, count: launchCount, opts });
      } else {
        openShells(shell, launchCount, opts);
      }
    },
    [launchCount, openShells, bulkConfirmOver],
  );

  // A pending batch of SSH tabs awaiting the "that's a lot" confirmation. Its
  // own state and its own dialog rather than a shape bolted onto `bulkConfirm`:
  // what the question has to say is different (a connection to a machine, not a
  // process on this one), and the two can never be open at once anyway.
  const [hostBulkConfirm, setHostBulkConfirm] = useState<{
    host: Host;
    count: number;
    opts?: LocalShellOpenOpts;
  } | null>(null);
  // `count` copies of the same host, as one call: App makes a session per entry,
  // each with its own id, so the same host object appearing N times is N tabs.
  // `opts` is a profile that names the host.
  const openHostTabs = useCallback(
    (host: Host, count: number, opts?: LocalShellOpenOpts) => {
      onOpenHosts(
        Array.from({ length: count }, () => host),
        opts,
      );
    },
    [onOpenHosts],
  );
  // The Hosts section's click, and an SSH profile's. Past the bulk threshold
  // it asks first, the same way the shells do, and a profile with a startup
  // command asks past one copy, as a local one does; a host that already has a
  // tab does not ask, which HostLauncherList explains.
  const requestOpenHost = useCallback(
    (host: Host, opts?: LocalShellOpenOpts) => {
      setShellMenuOpen(false);
      const open = () => {
        const warnAt = opts?.startupCommand ? BULK_STARTUP_WARN : bulkConfirmOver;
        if (launchCount > warnAt) {
          setHostBulkConfirm({ host, count: launchCount, opts });
        } else {
          openHostTabs(host, launchCount, opts);
        }
      };
      if (!opts?.startupCommand && !opts?.cwd) {
        open();
        return;
      }
      // An SSH profile whose startup line matches a destructive-command rule
      // asks for CONFIRM first, as broadcasting that line would. A folder-only
      // profile types a line too (its `cd`), so it is checked the same way, as
      // guardLaunch does for the unattended opens.
      void sshStartupHits(opts.cwd, opts.startupCommand).then((hits) => {
        if (hits.length === 0 || !startupConfirmOn()) open();
        else
          setGuardConfirm({
            command: sshStartupLine(opts.cwd, opts.startupCommand),
            hits,
            hostLabels: [host.label],
            proceed: open,
          });
      });
    },
    [launchCount, bulkConfirmOver, openHostTabs],
  );

  // A destructive SSH startup line waiting on typed CONFIRM: from the launcher
  // (above) or the re-run icon on a tab. See lib/startupGuard.
  const [guardConfirm, setGuardConfirm] = useState<{
    command: string;
    hits: GuardHit[];
    hostLabels: string[];
    proceed: () => void;
  } | null>(null);

  // A duplicate that would re-run a profile's startup command, held for the
  // confirmation. Null the rest of the time, which is almost always: an SSH tab
  // and a plain shell both duplicate on the spot.
  const [dupConfirm, setDupConfirm] = useState<TermSession | null>(null);

  // Another tab on the same target. The guard is the same one the launcher's
  // "how many" box uses, for the same reason and at the same threshold of one:
  // a profile's startup command runs again in the copy, and a second `terraform
  // apply` is a different kind of accident from a second shell. Everything else
  // goes straight through, because a second shell on a box is the thing being
  // made cheap here and asking about it would undo that.
  const requestDuplicate = useCallback(
    (s: TermSession) => {
      if (!s.startupCommand?.trim()) {
        onDuplicateSession(s.id);
        return;
      }
      if (s.type !== "ssh") {
        setDupConfirm(s);
        return;
      }
      // A destructive SSH startup line asks for CONFIRM instead of the plain
      // "it runs again" question. See lib/startupGuard.
      void sshStartupHits(s.cwd, s.startupCommand).then((hits) => {
        if (hits.length === 0 || !startupConfirmOn()) setDupConfirm(s);
        else
          setGuardConfirm({
            command: sshStartupLine(s.cwd, s.startupCommand),
            hits,
            hostLabels: [s.host.label],
            proceed: () => onDuplicateSession(s.id),
          });
      });
    },
    [onDuplicateSession],
  );

  // Saved launch profiles: in the database since build 69, re-read whenever the
  // page is shown, and managed inline from the "+" launcher. Every write and
  // the import preview live in useProfileActions.
  const {
    profiles,
    loading: profilesLoading,
    saveProfile,
    deleteProfile,
    duplicateProfile,
    reorderProfiles,
    exportProfiles,
    importRows,
    importing,
    startImport,
    cancelImport,
    confirmImport,
  } = useProfileActions(visible);
  // Each tab's own terminal background (profile, then host, then the theme).
  const paneBackground = useTerminalBackgrounds(visible, profiles);
  // The profile editor: null = closed; { profile: null } = new; else edit.
  // A new one made from a tab ("Save as profile") carries its draft.
  const [profileEdit, setProfileEdit] = useState<{
    profile: ShellProfile | null;
    draft?: ProfileDraft;
  } | null>(null);

  /**
   * Deleting a profile takes a double-click and then an answer.
   *
   * Delete used to go on the first click, with a saved profile and no undo
   * behind it, sitting one row from Edit in a menu you are moving through
   * quickly. Two deliberate gestures now stand between the pointer and the
   * loss: the double-click, which no sweep of the mouse produces by accident,
   * and a dialog that names the profile and has to be answered. That is more
   * work per delete, on purpose. This is the one button here that destroys
   * something.
   *
   * The profile is held rather than its id, so the dialog can name it even
   * after the list underneath has changed.
   */
  const [profileDelete, setProfileDelete] = useState<ShellProfile | null>(null);
  /** The same guard for a template in the launcher's Templates section. */
  const [templateDelete, setTemplateDelete] = useState<Template | null>(null);
  const launcherTemplates = useLauncherTemplates(shellMenuOpen);

  // Which column each section is in and the order down it, dragged by the
  // grip on each header and remembered like the rolled-up ones; how many
  // columns, from Settings > Appearance; and how wide each column is, from
  // the longest name in it (at most half the window). See
  // ./terminals/useLauncherLayout and ./terminals/useSectionNeeds.
  const sectionNeeds = useSectionNeeds(shellMenuOpen, {
    shells: enabledShells,
    hosts: launcherHosts,
    openHostIds,
    profiles,
    templates: launcherTemplates.templates,
  });
  const launcherLayout = useLauncherLayout(
    launcherRef,
    shellMenuOpen,
    sectionNeeds,
  );
  const { sectionDrag } = launcherLayout;
  // Rolling a section up or down must not move the menu's left edge; a column
  // appearing or going away, or changing width, does, on purpose.
  useGrowOnlyWidth(
    shellMenuRef,
    shellMenuOpen,
    `${launcherLayout.widths.join(",")}:${launcherLayout.showSlot}`,
  );
  /**
   * The pending "double-click to delete" hint, and the toast it becomes.
   *
   * A single click on the bin is a reasonable thing to try, and doing nothing
   * at all in reply teaches nobody the gesture. So it says so, in a toast and
   * in the tooltip. Both handles are kept because the hint has to be
   * retractable in two states: still pending, and already on screen.
   */
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hintToast = useRef<string | number | null>(null);
  const cancelDeleteHint = useCallback(() => {
    if (hintTimer.current) {
      clearTimeout(hintTimer.current);
      hintTimer.current = null;
    }
    if (hintToast.current !== null) {
      toast.dismiss(hintToast.current);
      hintToast.current = null;
    }
  }, []);
  const hintDeleteGesture = useCallback(() => {
    cancelDeleteHint();
    hintTimer.current = setTimeout(() => {
      hintTimer.current = null;
      hintToast.current = toast("Double-click to delete");
    }, DELETE_HINT_DELAY_MS);
  }, [cancelDeleteHint]);
  useEffect(() => cancelDeleteHint, [cancelDeleteHint]);
  /**
   * The launcher's outside-press dismissal, switched off while the delete
   * dialog is up.
   *
   * The dialog is portalled, so every press inside it (Cancel, Delete, the
   * overlay) lands outside `launcherRef` and would take the menu down mid
   * answer, leaving you looking at a dialog about a list that is no longer
   * there. Suspending it instead keeps the list behind the dialog, so deleting
   * a second profile does not mean reopening the menu. The dialog is modal and
   * brings its own Escape, so nothing is left undismissable.
   */
  useDismissOnOutside(
    launcherRef,
    shellMenuOpen && !profileDelete && !templateDelete,
    closeShellMenu,
  );

  // Launch a saved profile: resolve its shell among the detected ones (a profile
  // can outlive a removed WSL distro), then open with its cwd / startup / name.
  const openProfile = useCallback(
    (profile: ShellProfile) => {
      if (isSshProfile(profile)) {
        const id = sshHostId(profile.shellId);
        const host = launcherHosts.find((h) => h.id === id);
        if (host) {
          requestOpenHost(host, profileOpenOpts(profile));
          return;
        }
        // The menu reads the hosts as it opens, so a quick click can land
        // before they do. Asked once more before saying the host is gone.
        void listHosts()
          .then((all) => {
            const fresh = all.find((h) => h.id === id);
            if (fresh) requestOpenHost(fresh, profileOpenOpts(profile));
            else toast.error(missingShellNote(profile, true));
          })
          .catch((e) => toast.error(errorMessage(e)));
        return;
      }
      const shell = localShells.find((s) => s.id === profile.shellId);
      if (!shell) {
        // A profile left pointing at nothing knows which custom shell it
        // wanted (a restore deletes them all), and the shared note says which:
        // clicking the struck-through profile is the first thing anybody tries.
        toast.error(missingShellNote(profile, true));
        return;
      }
      requestOpenShells(shell, profileOpenOpts(profile));
    },
    [localShells, requestOpenShells, launcherHosts, requestOpenHost],
  );

  const hint = useHint();
  // Per-kind tab colors, live: Settings and this page are mounted at the same
  // time, so a color changed there has to arrive here without a restart.
  const shellColors = useShellColors();
  // Suffix for duplicate terminals to the same target: the 2nd+ get " 02", " 03",
  // … so the tabs are distinguishable (T3). Shared with the broadcast lists, so
  // a tab and the row that broadcasts to it carry the same name; see
  // ./terminals/session for why the numbering works the way it does.
  // Numbered across every workspace, so "PowerShell 02" is the same tab
  // whichever workspace it is in.
  const tabSuffix = useMemo(
    () => duplicateSuffixes(allSessions),
    [allSessions],
  );

  // The View menu's Filter: which kinds of session are on screen. Up here
  // because the grid layout below counts its tiles without the kinds it hides.
  // Hidden panes stay mounted; see ./terminals/useKindFilter.
  const kindFilter = useKindFilter({ sessions, activeId, onActivate });
  const { visibleSessions } = kindFilter;
  // An SSH profile tab whose folder can't be typed says so, once.
  useRefusedFolderNotice(sessions);
  // What the grid leaves out: the kinds the Filter hides, and every session in
  // another workspace. The grid is handed every session so that each pane
  // stays mounted, and this is what keeps the hidden ones from claiming tiles.
  const gridFilteredOut = useMemo(() => {
    const out = new Set(kindFilter.hiddenIds);
    for (const s of allSessions) {
      if (s.workspaceId !== activeWorkspaceId) out.add(s.id);
    }
    return out;
  }, [kindFilter.hiddenIds, allSessions, activeWorkspaceId]);
  // The kinds open, in launcher order. All of them for the Filter's list, which
  // has to offer a hidden kind back; only the visible ones for Close others,
  // which never reaches behind the filter.
  const allKinds = useMemo(
    () => kindsPresent(sessions, localShells),
    [sessions, localShells],
  );
  const visibleKinds = useMemo(
    () => kindsPresent(visibleSessions, localShells),
    [visibleSessions, localShells],
  );

  // The scrolling grid container. Declared up here rather than beside the other
  // element refs below, because the layout hook measures it: how many columns
  // the grid can hold is a question about this pane's width, not the window's.
  const gridScrollRef = useRef<HTMLDivElement>(null);

  // How the workspace on screen shares its grid, once a line between tiles has
  // been dragged (or a template brought sizes). Kept on the workspace, so each
  // one keeps its own and a template or snapshot can hand them over.
  const shownWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);
  const shownSizes = shownWorkspace?.sizes ?? null;
  // Tabs or Grid is the shown workspace's own.
  const shownView: TermLayout = shownWorkspace?.view ?? "tabs";
  const setShownView = useCallback(
    (view: TermLayout) => onSetWorkspaceView(activeWorkspaceId, view),
    [onSetWorkspaceView, activeWorkspaceId],
  );
  // Opened from a snapshot with its sessions held: they were made without
  // connecting, and this workspace waits behind one Connect button until it is
  // pressed. Pressing it connects these tabs and no others.
  // A pane connected some other way (Reconnect all, its own Reconnect) ends
  // the hold too, so the cover never sits over a live shell.
  const held =
    shownWorkspace?.held === true &&
    sessions.length > 0 &&
    !sessions.some((s) => connectedSessions.has(s.id));
  // Not a tab the startup guard held: that one waits for its own Reconnect.
  // SSH tabs start a few at a time (usePacedConnect).
  const connectHeld = () => {
    paced.connect(sessions.filter((s) => !isGuardHeld(s)).map((s) => s.id));
    onReleaseWorkspace(activeWorkspaceId);
  };
  // Every workspace still behind its Connect button, this one included: the
  // Sessions menu's Connect all workspaces, and the cover's second button.
  const heldWorkspaces = workspaces.filter((w) => {
    const tabs = allSessions.filter((s) => s.workspaceId === w.id);
    return (
      w.held && tabs.length > 0 && !tabs.some((s) => connectedSessions.has(s.id))
    );
  });
  const heldTabCount = allSessions.filter((s) =>
    heldWorkspaces.some((w) => w.id === s.workspaceId),
  ).length;
  const connectAllHeld = () => {
    const ids = new Set(heldWorkspaces.map((w) => w.id));
    paced.connect(
      allSessions
        .filter((s) => ids.has(s.workspaceId) && !isGuardHeld(s))
        .map((s) => s.id),
    );
    for (const id of ids) onReleaseWorkspace(id);
  };
  const clearSizes = useCallback(
    () => onSetWorkspaceSizes(activeWorkspaceId, null),
    [onSetWorkspaceSizes, activeWorkspaceId],
  );
  // A workspace opened from a template that says which way two sessions
  // split keeps that split, and Stack top / bottom flips it there.
  const setSplit = useCallback(
    (split: TwoUpSplit) =>
      onSetWorkspaceSizes(activeWorkspaceId, (prev) => ({
        heights: [],
        widths: {},
        ...prev,
        split,
      })),
    [onSetWorkspaceSizes, activeWorkspaceId],
  );

  // Grid layout: which tiles, in what order, laid out how. See ./terminals/
  // useGridLayout, pure layout, nothing in it touches a PTY.
  const {
    layout,
    chooseLayout,
    gridMode,
    paneOrder,
    gridCount,
    displayIndex,
    excludedFromGrid,
    toggleGridExcluded,
    clearGridExcluded,
    hideGridHeaders,
    toggleGridHeaders,
    gridLock,
    toggleGridLock,
    twoUpSplit,
    toggleTwoUpSplit,
    gridPrefs,
    resetTileSize,
    lockedTiles,
    toggleLockedTiles,
    splitGrid,
    hasSizes,
    flow,
    slotIds,
    minWidth,
    fitRows,
    cell,
    headerH,
    splitMinH,
    tileFloorH,
    gridSlot,
    tileSpan,
    gridStyle,
  } = useGridLayout({
    layout: shownView,
    onLayout: setShownView,
    sessions: allSessions,
    filteredOut: gridFilteredOut,
    visible,
    maximized,
    paneRef: gridScrollRef,
    sizes: shownSizes,
    clearSizes,
    setSplit,
  });

  // Save as template: the tiles on screen, offered as a new template unless a
  // saved one already opens exactly these. See ./terminals/useGridTemplate.
  const isLaidOut = useCallback(
    (s: TermSession) => !excludedFromGrid.has(s.id) && !kindFilter.isHidden(s),
    [excludedFromGrid, kindFilter],
  );
  const gridTemplate = useGridTemplate({
    visible,
    gridMode,
    sessions,
    isLaidOut,
    sizes: hasSizes ? shownSizes : null,
    ownSplit: shownSizes?.split ?? null,
    split: twoUpSplit,
  });
  // Serial tiles on the grid are left out of a new template, so the button
  // asks first when there are any: this is how many, while it is asking.
  const [serialConfirm, setSerialConfirm] = useState<number | null>(null);
  const saveGridAsTemplate = () =>
    onSaveAsTemplate(gridTemplate.items, gridTemplate.layout);

  // The grid is a saved template's sessions with new sizes: the same button
  // writes the sizes to that template once the user says yes, and says so.
  // What it would save is held while it asks.
  const [sizesConfirm, setSizesConfirm] = useState<{
    t: Template;
    layout: TemplateLayout | null;
  } | null>(null);
  const saveSizesTo = useCallback(
    async (t: Template, layout: TemplateLayout | null) => {
      try {
        await updateTemplate(t.id, {
          name: t.name,
          color: t.color,
          items: t.items,
          startup: t.startup,
          layout,
        });
        toast.success(`Saved these sizes to "${t.name}"`);
        gridTemplate.reload();
      } catch (e) {
        toast.error(errorMessage(e));
      }
    },
    [gridTemplate],
  );

  // Resize tiles together: a drag on a tile's edge gives every tile the size
  // of the one being dragged. The size is the shown workspace's, like the
  // lines between tiles, and replaces their sizes on the axis being dragged:
  // a width drag drops the tiles' own widths, a height drag the row heights
  // and the shorter tiles. Settings -> Grid is not touched; it is where Reset
  // grid goes back to.
  const onResizeCols = useCallback(
    (cols: number) =>
      onSetWorkspaceSizes(activeWorkspaceId, (prev) => ({
        ...prev,
        heights: prev?.heights ?? [],
        widths: {},
        tile: { cols, rows: prev?.tile?.rows ?? null },
      })),
    [onSetWorkspaceSizes, activeWorkspaceId],
  );
  const onResizeRows = useCallback(
    (rows: number) =>
      onSetWorkspaceSizes(activeWorkspaceId, (prev) => ({
        widths: prev?.widths ?? {},
        heights: [],
        tile: { cols: prev?.tile?.cols ?? null, rows },
        split: prev?.split,
      })),
    [onSetWorkspaceSizes, activeWorkspaceId],
  );
  const { resizing: resizingTiles, begin: beginResize } = useGridResize({
    cell,
    headerH,
    onCols: onResizeCols,
    onRows: onResizeRows,
  });
  // Unlocked, the edges between tiles are lines to drag instead, and the sizes
  // belong to the workspace on screen. See ./terminals/useGridSplitters.
  // Every row's height, in lines. A drag replaces any relative heights a
  // template from before rows had heights brought.
  const onRows = useCallback(
    (heights: number[]) =>
      onSetWorkspaceSizes(activeWorkspaceId, (prev) => ({
        widths: prev?.widths ?? {},
        tile: prev?.tile,
        tileHeights: prev?.tileHeights,
        heights,
        split: prev?.split,
      })),
    [onSetWorkspaceSizes, activeWorkspaceId],
  );
  const toLines = useCallback(
    (px: number) => pxToLines(px, cell.cellH, headerH + TILE_BORDER_Y),
    [cell, headerH],
  );
  // Widths are kept by tab. A closed tab's width goes when the next one is
  // set, so the map holds this workspace's open tabs and nothing else.
  const onWidths = useCallback(
    (changes: SlotWidths) =>
      onSetWorkspaceSizes(activeWorkspaceId, (prev) => {
        const open = new Set(sessions.map((s) => s.id));
        const widths: Record<string, number> = {};
        for (const [id, w] of Object.entries(prev?.widths ?? {})) {
          if (open.has(id)) widths[id] = w;
        }
        for (const [slot, w] of changes) {
          const id = slotIds[slot];
          if (!id) continue;
          if (w == null) delete widths[id];
          else widths[id] = w;
        }
        return { ...prev, heights: prev?.heights ?? [], widths };
      }),
    [onSetWorkspaceSizes, activeWorkspaceId, sessions, slotIds],
  );
  // One tile's own size, from its corner (tiles not resized together). Its
  // height is kept by tab like its width, and a closed tab's goes the same way.
  const onTile = useCallback(
    (slot: number, change: TileChange) =>
      onSetWorkspaceSizes(activeWorkspaceId, (prev) => {
        const id = slotIds[slot];
        if (!id) return prev;
        const open = new Set(sessions.map((s) => s.id));
        const live = (m: Record<string, number> | undefined) =>
          Object.fromEntries(Object.entries(m ?? {}).filter(([k]) => open.has(k)));
        const widths = live(prev?.widths);
        const tileHeights = live(prev?.tileHeights);
        if (change.width !== undefined) widths[id] = change.width;
        for (const [slot2, w] of change.row ?? []) {
          const other = slotIds[slot2];
          if (other) widths[other] = w;
        }
        if (change.height === null) delete tileHeights[id];
        else if (change.height !== undefined) tileHeights[id] = change.height;
        return change.rows
          ? {
              widths,
              tileHeights,
              tile: prev?.tile,
              heights: change.rows,
              split: prev?.split,
            }
          : { ...prev, heights: prev?.heights ?? [], widths, tileHeights };
      }),
    [onSetWorkspaceSizes, activeWorkspaceId, sessions, slotIds],
  );
  const {
    dragging: draggingLine,
    begin: beginSplit,
    gapProps: splitGapProps,
  } = useGridSplitters({
    gridRef: gridScrollRef,
    flow,
    cell,
    minRowPx: splitMinH,
    minColPx: tileWidthPx(GRID_FLOOR_COLS, cell),
    minWidth,
    fitRows,
    toLines,
    onRows,
    onWidths,
    onTile,
  });
  const resizing = resizingTiles || draggingLine;
  // Resize tiles together puts a handle on every tile's edge, from three
  // tiles: one or two always take the full window, and at two the line
  // between them is the handle either way (see splitGrid). View > Lock grid
  // takes every handle away.
  const canResizeTiles = gridMode && gridCount > 2 && lockedTiles && !gridLock;
  const splitHandles = splitGrid && !gridLock;
  // Reset grid has something to do: the shown workspace has sizes of its own.
  const sizeIsPinned = hasSizes;
  // Tiles shorter than their row (dragged by the corner), by tab: their height
  // in px, and their slots for the blank space shaded under them. Only on a
  // grid of two or more; a lone tile always fills the pane.
  const chromePx = headerH + TILE_BORDER_Y;
  const ownHeightPx = (id: string): number | null => {
    const lines = gridCount >= 2 ? shownSizes?.tileHeights?.[id] : undefined;
    return lines == null ? null : linesToPx(lines, cell.cellH, chromePx);
  };
  const shortSlots = slotIds.flatMap((id, i) =>
    ownHeightPx(id) != null ? [i] : [],
  );

  // Broadcast rail: pick targets and type a command without leaving the page,
  // so the panes you are watching are the ones that answer. Off by default;
  // the choice persists across restarts.
  const [broadcastRail, setBroadcastRail] = useState(
    () => localStorage.getItem(BROADCAST_RAIL_KEY) === "1",
  );
  const toggleBroadcastRail = useCallback(() => {
    setBroadcastRail((on) => {
      localStorage.setItem(BROADCAST_RAIL_KEY, on ? "0" : "1");
      return !on;
    });
  }, []);

  // Tab label mode: full label (default) vs color-dot + initials. Persisted
  // like the sidebar-collapse pref (localStorage, UI-only).
  const [tabsCompact, setTabsCompact] = useState(
    () => localStorage.getItem(TABS_COMPACT_KEY) === "1",
  );
  // Whether the tab strip is rolled up, giving its row to the tiles. Grid only:
  // in Tabs layout the strip is the only way to change session, so hiding it
  // there is a way to get stuck.
  //
  // Persisted, like every other view preference on this page. It shipped as
  // plain per-run state on the argument that it is asked for when the screen is
  // full and wanted back the moment it is not, and that a cold app opening on a
  // grid with no strip would be a puzzle nobody would connect to something they
  // did last week. The second half of that was the real reason, and it stopped
  // being true when the "+" launcher moved into the controls row above: rolled
  // up on a cold start, that row still carries the layout toggle, the View menu
  // with the Tab bar entry in it, and the only control that opens anything. So
  // nothing is unreachable, and being the one view preference that quietly
  // reset itself every morning was its own small surprise.
  const [tabBarHidden, setTabBarHidden] = useState(
    () => localStorage.getItem(TAB_BAR_HIDDEN_KEY) === "1",
  );
  const toggleTabBar = useCallback(
    () =>
      setTabBarHidden((v) => {
        localStorage.setItem(TAB_BAR_HIDDEN_KEY, v ? "0" : "1");
        return !v;
      }),
    [],
  );
  // Whether it is actually rolled up right now. Switching to Tabs brings the
  // strip back without clearing the choice, so switching back to a grid rolls
  // it up again: the same shape as the broadcast rail, which also comes back on
  // its own when there is something to broadcast to.
  const tabsRolledUp = gridMode && tabBarHidden;

  const toggleTabsCompact = useCallback(() => {
    setTabsCompact((prev) => {
      const next = !prev;
      localStorage.setItem(TABS_COMPACT_KEY, next ? "1" : "0");
      return next;
    });
  }, []);

  // The controls + tab strip, and whether the keyboard is currently driving
  // them. See the Ctrl+Shift+T effect below for what the flag is for.
  const chromeRef = useRef<HTMLDivElement | null>(null);
  const [chromeKeyboard, setChromeKeyboard] = useState(false);
  // Fullscreen only: a click in the strip has been acted on, so the strip is
  // done and should go even though the pointer is still sitting on it. This is
  // the one thing that can beat hover, and it is deliberately short-lived: the
  // pointer leaving clears it, so moving back to the strip always brings it
  // down again. See the click and mouse-leave handlers on the strip itself.
  const [stripDismissed, setStripDismissed] = useState(false);
  // Fullscreen only: is the pointer on the strip, or on the tab hanging off it?
  // Taken from the pointer's own coordinates rather than asked of :hover, and
  // that is the entire point of it.
  //
  // A Radix menu is modal, so opening one puts pointer-events:none on the body,
  // and nothing under an inert body can be hovered: while a menu from the strip
  // is up, the browser answers "no" to :hover wherever the pointer really is.
  // The menu's own data-state holds the strip down meanwhile, so that stayed
  // invisible, and the two do not end together. DismissableLayer puts the body
  // back in a *passive* effect cleanup, which React runs after the browser has
  // painted, so there is a painted frame with the hold gone and the body still
  // inert. Nothing held the strip for that frame. It set off up the screen and
  // came back when the style went: the bounce.
  //
  // A delay only hid that, and could never be better than a guess at how long
  // the frame is. This is not a guess. pointer-events decides what a mouse event
  // *hits*, not whether it is dispatched (Radix's own click-outside dismissal
  // rides on exactly that), so the moves still arrive while the body is inert,
  // and a point inside a rectangle is inside it whatever the hit-tester has been
  // told to ignore. The answer survives the frame because it was never the
  // hit-tester's to give.
  //
  // :hover stays on as a second holder, for the one thing coordinates cannot
  // see: a strip that arrives under a pointer which has not moved (Ctrl+Shift+T,
  // or a menu opening) is being hovered with no mouse move to notice it. Either
  // holder is enough on its own, and the same click drops both.
  const [stripHover, setStripHover] = useState(false);
  const stripHoverRef = useRef(false);
  const stripTabRef = useRef<HTMLDivElement | null>(null);
  // Outside fullscreen the same machinery can tuck away the controls row alone
  // (Settings -> Sessions, on by default), leaving the tab strip where it is.
  // Never while the workspace on screen has no terminal: the row holds the "+"
  // that opens one, and an empty page with its only way forward hidden gives
  // no sign of what to do next. Fullscreen gives the chrome back in that case
  // for the same reason.
  const controlsAutoHide = useControlsAutoHide();
  const railTucked = controlsAutoHide && !gridFullscreen && sessions.length > 0;
  const railRef = useRef<HTMLDivElement | null>(null);
  // Whichever is sliding: the whole chrome in fullscreen, the controls row
  // when tucked. Everything below that says "in fullscreen" about the strip
  // holds for the tucked row too.
  const stripSlides = gridFullscreen || railTucked;
  useEffect(() => {
    if (!gridFullscreen && !railTucked) return;
    const onMove = (e: MouseEvent) => {
      const strip = gridFullscreen ? chromeRef.current : railRef.current;
      const inside =
        e.clientY <= STRIP_REACH_PX &&
        (pointInBox(strip, e.clientX, e.clientY) ||
          pointInBox(stripTabRef.current, e.clientX, e.clientY));
      if (inside === stripHoverRef.current) return;
      stripHoverRef.current = inside;
      setStripHover(inside);
      // Arriving is a fresh visit, so it outranks a click that sent the strip
      // away. On the way in rather than on the way out, because the way in is
      // the edge that always comes: a pointer can be left sitting where the
      // strip never reaches, or on the tab it just clicked, and from either
      // place the next thing it does is arrive.
      if (inside) setStripDismissed(false);
    };
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("mousemove", onMove);
      stripHoverRef.current = false;
      setStripHover(false);
    };
  }, [gridFullscreen, railTucked]);
  const chromeHasFocus = useCallback(
    () =>
      document.activeElement !== null &&
      chromeRef.current !== null &&
      chromeRef.current.contains(document.activeElement),
    [],
  );

  // Grid fullscreen: the tiles take the whole window and every bit of chrome
  // collapses to a hover strip at the top.
  //
  // Ctrl+Shift+G rather than a function key. Anything a terminal program might
  // use is a key we would be taking away from it: F10 quits mc and opens nano's
  // menu, and those are exactly the programs you run in a wall of terminals.
  // Ctrl+Shift+<letter> is safe because a terminal cannot see the Shift at all
  // (Ctrl+Shift+G and Ctrl+G arrive at the shell as the same byte), so taking
  // it costs a program nothing it could have told apart from plain Ctrl+G.
  //
  // Ctrl+Shift+G is the whole of it, in and out. Esc used to come back out too
  // and no longer does, on purpose: a fullscreen grid is a wall of terminals,
  // the program most likely to be running in one of them is vi, and Esc is the
  // key vi is built around. Claiming it meant the first Esc of every editing
  // session left fullscreen instead of leaving insert mode, in the layout where
  // the most terminals are on screen to be caught by it. The ways out that cost
  // a program nothing are Ctrl+Shift+G and the strip's own button.
  //
  // Esc does still do one thing on this page, further down: with the keyboard
  // in the controls strip it hands focus back to the terminal. That case is
  // safe by construction, because the keyboard is not in a terminal at all.
  //
  // Registered here rather than in App (where F11 lives) so it can be gated on
  // this page being visible AND the grid being the active layout, which is
  // state App doesn't have. Capture phase, like F11, so xterm doesn't swallow
  // it first.
  useEffect(() => {
    if (!visible || !gridMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (isModKey(e) && e.shiftKey && !e.altKey && (e.key === "G" || e.key === "g")) {
        e.preventDefault();
        e.stopPropagation();
        onGridFullscreen(!gridFullscreen);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [visible, gridMode, gridFullscreen, onGridFullscreen]);

  // Ctrl+Shift+T puts keyboard focus into the controls. In grid fullscreen they
  // are slid up out of the way and the mouse was the only way back to them:
  // pressing Tab cannot do it, because Tab belongs to whatever has focus, and
  // in a grid that is a terminal, where Tab is the shell's own completion key.
  // Setting chromeKeyboard is what slides the strip down, so this is the whole
  // of the way in; Tab and Shift+Tab then walk it, and Esc hands the
  // keyboard back to the terminal. Same reasoning as Ctrl+Shift+G for the
  // letter: a terminal cannot see the Shift, so nothing is taken from the
  // program.
  //
  // `chromeKeyboard` says the keyboard got here by this shortcut, and it does
  // two things nothing else can:
  //
  //  - It paints the ring, and in grid fullscreen it is also what holds the
  //    strip on screen. Programmatic focus does not reliably satisfy
  //    :focus-visible, so the first press moved focus with nothing on screen to
  //    show for it and the ring only appeared after a Tab. A flag we set
  //    ourselves does not guess, which matters twice as much now that the strip
  //    no longer comes down for focus alone.
  //  - It keeps Tab in the strip. Walking off the end used to fall into the
  //    grid, first through per-tab buttons that are invisible until hovered and
  //    then into a tile, where focusing a terminal scrolls the grid and leaves
  //    the tile looking broken. Tab wraps within the strip instead; Esc is the
  //    way out, and ordinary Tab from elsewhere in the app is untouched.
  useEffect(() => {
    if (!visible || maximized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && chromeHasFocus()) {
        // Not from a text field in the strip: Esc in the tab-rename box means
        // "abandon the rename", and this listener is on the capture phase, so
        // without this it would take that key before the box ever saw it.
        const el = document.activeElement;
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          return;
        }
        // Nor while the launcher is open. Escape belongs to whatever is on
        // top, and a menu is on top of the strip it hangs off: clicking [+]
        // leaves the button focused, which is inside the strip, so this
        // listener took the key on the capture phase and stopped it dead
        // before useDismissOnOutside's window listener could see it. The menu
        // stayed open and the keyboard was quietly thrown back at the terminal
        // instead (smoke 60-4 A5). One Escape closes the menu; the next one
        // does this.
        if (shellMenuOpen) return;
        e.preventDefault();
        e.stopPropagation();
        setChromeKeyboard(false);
        searchHandles.current.get(activeId ?? "")?.focusTerminal();
        return;
      }
      if (!isModKey(e) || !e.shiftKey || e.altKey) return;
      if (e.key !== "T" && e.key !== "t") return;
      const first = focusablesIn(chromeRef.current)[0];
      if (!first) return;
      e.preventDefault();
      e.stopPropagation();
      setChromeKeyboard(true);
      // Asking for the strip out loud outranks a click that dismissed it.
      setStripDismissed(false);
      first.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [visible, maximized, activeId, chromeHasFocus, shellMenuOpen]);

  // Tab and Shift+Tab while the strip has the keyboard: wrap at both ends
  // rather than let focus escape into the grid.
  const onChromeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== "Tab") return;
      if (!chromeKeyboard) {
        // Reaching for Tab in here is the keyboard taking over, whether or not
        // Ctrl+Shift+T was what got focus in. Worth saying so only in
        // fullscreen, where the strip stays on screen for exactly as long as
        // this flag is set: click a control with the mouse, move the pointer
        // off, then press Tab, and without this focus would walk along a strip
        // that had already slid away. Outside fullscreen the chrome is always
        // visible and ordinary Tab should stay ordinary, so nothing changes.
        if (!stripSlides) return;
        setChromeKeyboard(true);
        setStripDismissed(false);
      }
      // The tucked row alone when it is the thing that slid down: the tabs
      // below it are under the row while it is out, so walking on into them
      // put the focus ring on controls nobody could see (smoke 77-1).
      const items = focusablesIn(
        railTucked ? railRef.current : chromeRef.current,
      );
      if (items.length === 0) return;
      const here = items.indexOf(document.activeElement as HTMLElement);
      if (here === -1) return;
      const next = e.shiftKey ? here - 1 : here + 1;
      // Anywhere in the middle is the browser's job; only the two ends are ours.
      if (next >= 0 && next < items.length) return;
      e.preventDefault();
      items[e.shiftKey ? items.length - 1 : 0]?.focus();
    },
    [chromeKeyboard, stripSlides, railTucked],
  );


  // Leaving Grid (or maximizing a pane) has to give the chrome back, or it
  // would be missing with nothing on screen able to restore it. So does closing
  // the last terminal, whether one tab at a time or with Close all: fullscreen
  // is for filling the screen with something, and an empty black screen with
  // the chrome hidden gives no sign that the app is still there.
  //
  // Deliberately "no sessions" rather than "nothing in the grid". Every tile
  // hidden while tabs are still open is a state the grid supports and explains
  // in words, and the tabs to undo it with are in the strip a hover away.
  useEffect(() => {
    if (!gridFullscreen) return;
    if (!gridMode || sessions.length === 0) onGridFullscreen(false);
  }, [gridFullscreen, gridMode, sessions.length, onGridFullscreen]);

  // Entering fullscreen starts with the strip in play, whatever the last thing
  // clicked before it was. Outside fullscreen the flag does nothing, so it can
  // sit set for as long as it likes; this is only so it cannot be found still
  // set on the way back in.
  if (!stripSlides && stripDismissed) setStripDismissed(false);


  // Drag-to-reorder tab state: the session being dragged and the tab it's
  // currently hovering over (drives the drop-indicator border).
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  // Inline tab rename (local shells only): which tab is being edited and the
  // draft text. Committing calls onRenameSession; an empty draft clears the
  // override and the tab falls back to its shell name.
  //
  // The box opens holding the name as the tab shows it, number included, and
  // a draft left as it opened changes nothing. Opening with the bare shell
  // name meant Enter on "PowerShell 03" saved "PowerShell" as a set name,
  // which drops the number, and two tabs then read the same (smoke 97-11 S5).
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameFrom, setRenameFrom] = useState("");
  // Rename tab chosen from the tab's right-click menu: the menu hands the
  // keyboard back to the tab as it closes, after the name field has taken it,
  // and the field's blur ended the rename before a key was typed. Read once by
  // the menu's onCloseAutoFocus, the same as WorkspaceStrip's rename.
  const renameFromMenu = useRef(false);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const startRename = useCallback(
    (s: TermSession) => {
      const shown = sessionLabel(s) + (tabSuffix.get(s.id) ?? "");
      setRenamingId(s.id);
      setRenameDraft(shown);
      setRenameFrom(shown);
    },
    [tabSuffix],
  );
  const commitRename = useCallback(() => {
    setRenamingId((id) => {
      if (id !== null && renameDraft.trim() !== renameFrom.trim()) {
        onRenameSession(id, renameDraft);
      }
      return null;
    });
  }, [onRenameSession, renameDraft, renameFrom]);

  // The horizontally-scrolling tab list + a live map of each tab's element, so
  // activating a session (e.g. via the "Go to session" picker) can scroll its
  // tab into view when it's off-screen.
  const tabScrollRef = useRef<HTMLDivElement>(null);
  const tabElRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Which tab the strip's single Tab stop is currently sitting on. Null means
  // the active one, which is where the strip always starts and where it goes
  // back to when the keyboard leaves it.
  //
  // The strip being *one* stop is the whole point, and the tabindex on the tabs
  // was only half of it. A button is focusable whether or not anyone says so,
  // so the rename, hide, maximize and close buttons inside every tab were four
  // more stops each: Tab walked past the tabs themselves (they are divs, and
  // only the active one carried a tabindex) straight into the next session's
  // little buttons, which is four presses per session to get anywhere and no
  // way to see which tab you were on. Now the tab that holds the stop is the
  // only one whose buttons are in the tab order, so Tab lands on a tab, the
  // arrows walk between them, and Tab again reaches that tab's own controls.
  const [tabStopId, setTabStopId] = useState<string | null>(null);
  // Only tabs on screen can hold it: a stop on a tab the Filter hid would be a
  // Tab press that lands nowhere.
  const rovingTabId =
    tabStopId !== null && visibleSessions.some((s) => s.id === tabStopId)
      ? tabStopId
      : activeId !== null && visibleSessions.some((s) => s.id === activeId)
        ? activeId
        : (visibleSessions[0]?.id ?? null);

  // Arrow keys walk the tab strip, Enter or Space picks one (see the tab's own
  // key handler). Deliberately not the other pattern, where arrowing switches
  // session as it goes: activating a session re-points the shortcut bar, Find
  // and every keystroke at another host, and walking past four of them on the
  // way to the fifth is not four decisions.
  const onTabStripKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (
        e.key !== "ArrowLeft" &&
        e.key !== "ArrowRight" &&
        e.key !== "Home" &&
        e.key !== "End"
      ) {
        return;
      }
      // Only while the keyboard is on a tab. A rename box in one of them wants
      // Home and the arrows for editing text.
      const el = document.activeElement;
      if (!(el instanceof HTMLElement) || el.getAttribute("role") !== "tab") {
        return;
      }
      const tabs = visibleSessions
        .map((s) => ({ id: s.id, el: tabElRefs.current.get(s.id) }))
        .filter((t): t is { id: string; el: HTMLDivElement } => t.el !== undefined);
      const here = tabs.findIndex((t) => t.el === el);
      if (here === -1) return;
      e.preventDefault();
      const last = tabs.length - 1;
      const next =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? last
            : e.key === "ArrowLeft"
              ? (here - 1 + tabs.length) % tabs.length
              : (here + 1) % tabs.length;
      const target = tabs[next];
      if (!target) return;
      // The stop moves with the keyboard, so Tab from here reaches this tab's
      // own buttons rather than the active tab's.
      setTabStopId(target.id);
      target.el.focus();
    },
    [visibleSessions],
  );

  // A live map of each tile's element, so selecting a tab/session while in Grid
  // can bring its tile fully into view when it's scrolled off (only >2 tiles
  // ever scroll; otherwise this no-ops). The container itself is gridScrollRef,
  // declared above the layout hook because that hook measures it.
  const paneElRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  // Per-pane imperative handles (find, and focusing the terminal itself).
  // Declared up here with the refs it sits beside, because the scroll effects
  // below read `gridFocus` in their dependency arrays, which is evaluated
  // during render rather than inside the closure.
  const searchHandles = useRef<Map<string, TerminalSearchHandle>>(new Map());
  // A tab's right-click "Save as profile": opens the profile form filled in
  // from the tab, or first asks when the tab already is a saved profile.
  // The saved hosts are read only as the launcher opens, so a tab opened from
  // the Hosts tab or a snapshot, with the launcher not opened since the app
  // started, found the list empty: its own host read as one that isn't saved,
  // and no other host could be picked. Read them first, then open the form, so
  // it never paints a frame with the host missing.
  const openProfileDraft = useCallback((draft: ProfileDraft) => {
    listHosts()
      .then((list) => {
        setLauncherHosts(list);
        setLauncherHostsError(null);
        setLauncherHostsLoading(false);
      })
      .catch((e) => console.error("[TerminalsPage] listHosts failed", e))
      .finally(() => setProfileEdit({ profile: null, draft }));
  }, []);
  const saveTabAsProfile = useSaveTabAsProfile({
    profiles,
    handles: searchHandles,
    openEditor: openProfileDraft,
  });

  /**
   * Scroll the grid the minimum needed to show all of one tile, and leave it
   * alone when the tile is already whole.
   */
  const revealTile = useCallback((id: string) => {
    const container = gridScrollRef.current;
    const target = paneElRefs.current.get(id);
    if (!container || !target) return;
    const c = container.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    if (t.top >= c.top && t.bottom <= c.bottom) return; // already fully visible
    // A tile taller than the pane can never be shown whole, so show its top and
    // stop. Without the height test it alternates: top-aligned, its bottom is
    // still past the fold, so the next call scrolls to align the bottom instead
    // and puts the header back out of reach.
    const delta =
      t.height > c.height || t.top < c.top ? t.top - c.top : t.bottom - c.bottom;
    if (delta === 0) return;
    container.scrollTo({ top: container.scrollTop + delta, behavior: "smooth" });
  }, []);

  // Focus follows the mouse across grid tiles, so the ring that marks the
  // active tile is also where a paste, a keystroke and Find will land.
  const gridFocus = useGridFocus({
    gridMode,
    activeId,
    resizing,
    onActivate,
    // Whether the keyboard actually arrived, which is not the same question as
    // whether it was asked for: a pane taken out of the grid is display:none,
    // and focus does not stick to something that is not being displayed.
    focusTerminal: useCallback((id: string) => {
      searchHandles.current.get(id)?.focusTerminal();
      const pane = paneElRefs.current.get(id);
      return pane !== undefined && pane.contains(document.activeElement);
    }, []),
    chromeKeyboard,
    releaseChrome: useCallback(() => setChromeKeyboard(false), []),
  });

  // When the active session changes, bring its tab into the strip, and leave
  // the strip alone when the tab is already whole.
  //
  // The pointer counts. The strip used to sit out an activation that came from
  // the mouse, on the grounds that it would slide about as the mouse swept the
  // grid; but the strip is the one place that names the session you are about
  // to type into, and with more tabs than fit, hovering a tile could leave its
  // name off the end of the strip entirely. It corrects itself now.
  //
  // How far it moves is what stops the sliding being a nuisance. A deliberate
  // pick centres its tab, so there is context either side, which is what
  // clicking a tab has always done. The pointer gets the least scroll that
  // makes the tab whole: a sweep across a wall of tiles is a run of
  // activations, and centring each one in turn would have the strip travelling
  // its own length for every tile the mouse passes over.
  useEffect(() => {
    if (activeId === null) return;
    const container = tabScrollRef.current;
    const target = tabElRefs.current.get(activeId);
    if (!container || !target) return;
    const c = container.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    if (t.left >= c.left && t.right <= c.right) return; // already visible
    let delta: number;
    if (gridFocus.pointerActivated.current === activeId) {
      // Nearest edge, and the left one for a tab too wide to fit at all, which
      // otherwise alternates between its two ends on every hover.
      delta =
        t.width > c.width || t.left < c.left ? t.left - c.left : t.right - c.right;
    } else {
      delta = t.left + t.width / 2 - (c.left + c.width / 2);
    }
    if (delta === 0) return;
    container.scrollTo({ left: container.scrollLeft + delta, behavior: "smooth" });
  }, [activeId, sessions, gridFocus.pointerActivated]);

  // In Grid, when the active session changes, scroll its tile just enough to be
  // fully visible in the pane area, but leave it alone if it already is.
  //
  // Unlike the strip above, this still sits out an activation that came from
  // the pointer. The strip is an index, small and off to one side, and moving
  // it to name the tile you are pointing at costs nothing; the grid is the work
  // itself, and sliding a wall of live terminals about because the mouse
  // crossed one of them is a different proposition. The tile is under the
  // cursor either way, so nothing is hidden that you cannot see by looking.
  useEffect(() => {
    if (!gridMode || activeId === null) return;
    if (gridFocus.pointerActivated.current === activeId) return;
    revealTile(activeId);
  }, [activeId, sessions, gridMode, revealTile, gridFocus.pointerActivated]);

  const [gates, setGates] = useState<Map<string, ConnectionGate>>(new Map());
  const [retryNonces, setRetryNonces] = useState<Map<string, number>>(
    new Map(),
  );
  // Reconnect a closed/failed session: bump its retry nonce so TerminalView's
  // connect effect re-runs and re-opens the PTY on the same session id (the
  // backend id is free again once the old session ended).
  const reconnectSession = (id: string) => {
    setRetryNonces((prev) => new Map(prev).set(id, (prev.get(id) ?? 0) + 1));
  };

  // How far along each pane's connection is. The tab strip only needs "is it
  // up", which `connectedSessions` already answers, but Retry all needs to know
  // *why* a pane is down: a connect still in flight would be torn down by a
  // retry, and one parked at a host-key gate is waiting on a dialog the
  // operator has to answer whether or not anything is retried around it. Only
  // `failed` and `closed` are the panes actually offering a Try again button,
  // which is the set the menu acts on.
  const [phases, setPhases] = useState<Map<string, TerminalPhaseKind>>(
    () => new Map(),
  );
  // Held workspaces connect through this: SSH logins a few at a time.
  const paced = usePacedConnect({
    sessions: allSessions,
    phases,
    reconnect: reconnectSession,
  });
  const notePhase = paced.notePhase;
  const onPhaseChange = useCallback(
    (id: string, phase: TerminalPhaseKind) => {
      setPhases((prev) =>
        prev.get(id) === phase ? prev : new Map(prev).set(id, phase),
      );
      notePhase(id, phase);
    },
    [notePhase],
  );
  // Drop entries whose session has closed, so the map can't grow without bound
  // (the same housekeeping the grid's exclusion set does).
  // Guarded on the outcome, like the grid's exclusion set: the same map comes
  // back unless an entry was actually dropped, so this cannot write twice and a
  // render-phase update cannot loop.
  const livePhases = (() => {
    if (phases.size === 0) return phases;
    const live = new Set(allSessions.map((s) => s.id));
    const next = new Map([...phases].filter(([id]) => live.has(id)));
    return next.size === phases.size ? phases : next;
  })();
  if (livePhases !== phases) setPhases(livePhases);

  /**
   * Whether a session's tab and tile read as down, which is the red.
   *
   * A remote tab is down whenever it is not connected. Connecting, dropped and
   * failed are all "the host is not there", and all three are worth the color.
   *
   * A local shell used to be excluded outright, on the reasoning that a local
   * tab is either running or gone. The unplug button made that untrue: a
   * PowerShell tab can now sit on a Reconnect banner with nothing behind it,
   * and it wore exactly the same color as the live ones beside it (smoke 54
   * B9). So it is down too, but read from the phase rather than from the
   * connected set, because those are not the same question for a local shell:
   * `connecting` is a real state a remote sits in for seconds and a local
   * passes through in a frame, and asking the connected set would paint every
   * local tab red for that frame on the way up.
   */
  const isDown = useCallback(
    (s: TermSession) => {
      if (s.type === "ssh") return !connectedSessions.has(s.id);
      const phase = livePhases.get(s.id);
      return phase === "closed" || phase === "failed";
    },
    [connectedSessions, livePhases],
  );

  // How many of the open tabs are actually up. Same rule the tab strip paints
  // red with, for the same reason: twenty tabs of which four are red is not
  // twenty sessions, and a count that says it is hides the only number worth
  // reading in a wall of terminals.
  const liveCount = useMemo(
    () => sessions.filter((s) => !isDown(s)).length,
    [sessions, isDown],
  );
  // "2 of 17" once other workspaces hold sessions too (./terminals/sessionCount).
  const sessionCount = describeSessionCount(
    sessions.length,
    liveCount,
    allSessions.length,
  );
  // Still counted over every session, hidden or not, and the hidden ones named
  // after it: a count that dropped when the Filter hid a kind would read as
  // sessions that had closed.
  // Sessions down in the other workspaces, as a red count after the rest (see
  // ./terminals/DownElsewhere). A workspace still behind its Connect button is
  // left out: its tabs were opened without connecting on purpose.
  const downElsewhere = useMemo(() => {
    const held = new Set(heldWorkspaces.map((w) => w.id));
    let count = 0;
    const where = new Set<string>();
    for (const s of allSessions) {
      if (s.workspaceId === activeWorkspaceId) continue;
      if (held.has(s.workspaceId) || !isDown(s)) continue;
      count += 1;
      where.add(s.workspaceId);
    }
    const names = workspaces.filter((w) => where.has(w.id));
    return { count, names: names.map((w) => w.name), firstId: names[0]?.id };
  }, [allSessions, activeWorkspaceId, heldWorkspaces, isDown, workspaces]);
  const statusText =
    kindFilter.hiddenCount > 0
      ? `${sessionCount} · ${kindFilter.hiddenCount} hidden by filter`
      : sessionCount;
  // Kept to plain values for the memo below: `heldWorkspaces` is a new array
  // every render, so the object above is too, and a status node rebuilt every
  // render would be set on the bar every render.
  const downNamesKey = JSON.stringify(downElsewhere.names);
  const downFirstId = downElsewhere.firstId;
  const pageStatus = useMemo(
    () =>
      downElsewhere.count > 0 && downFirstId ? (
        <>
          {statusText}
          <DownElsewhere
            count={downElsewhere.count}
            workspaceNames={JSON.parse(downNamesKey) as string[]}
            onGo={() => onSwitchWorkspace(downFirstId)}
          />
        </>
      ) : (
        statusText
      ),
    [
      statusText,
      downElsewhere.count,
      downNamesKey,
      downFirstId,
      onSwitchWorkspace,
    ],
  );
  usePageStatus(pageStatus, visible);

  // COM ports this app already has a live tab on.
  //
  // A serial port belongs to one program at a time, so a second tab on the same
  // cable can only fail, and Windows refuses it with "Access is denied", which
  // reads as a permissions problem rather than as "you already have that open".
  // Saying so in the launcher is better than explaining it in a banner
  // afterwards. Nothing has to be kept in step: an open session already carries
  // its port in its shell id.
  //
  // A pane sitting on a Try again or Reconnect banner is holding nothing, so it
  // does not count. That is the same dead-pane test Retry all uses, for the same
  // reason: the phase is what says whether a session exists as more than a tab.
  const openSerialPorts = useMemo(() => {
    const held = new Set<string>();
    for (const s of allSessions) {
      if (s.type !== "local") continue;
      const phase = phases.get(s.id);
      if (phase === "failed" || phase === "closed") continue;
      const port = serialPortOf(s.shell.id);
      if (port) held.add(port);
    }
    return held;
  }, [allSessions, phases]);

  /** Per-session counter for the Reset display control. Bumping one redraws
   * that terminal's view without touching the session behind it; `full` resets
   * the view outright, scrollback and all (see TerminalView). */
  const [resetNonces, setResetNonces] = useState<
    Map<string, { n: number; full: boolean }>
  >(new Map());
  const requestReset = useCallback(
    (id: string, full: boolean) => {
      setResetNonces((prev) =>
        new Map(prev).set(id, { n: (prev.get(id)?.n ?? 0) + 1, full }),
      );
      // Clearing our own view leaves nothing on screen until the shell prints
      // something, so the pane sits blank and you have to press Enter to get a
      // prompt back. Ctrl-L is the fix: a shell's line editor redraws the
      // prompt (and anything half-typed on it) and nothing is executed.
      //
      // Deliberately NOT Ctrl-C, which is the obvious thing to reach for and
      // the wrong one: it would turn a display-only button into one that can
      // kill a running upgrade. This one cannot. A program that has the
      // terminal treats ^L as "redraw" or ignores it; one that isn't reading
      // the tty at all (the case that put a stuck prompt on screen in the first
      // place) leaves the byte queued for the shell, which redraws its prompt
      // when it gets it. In that second case the tty also echoes the keystroke
      // as a literal `^L`, which TerminalView drops on the way in so it is
      // never drawn, and takes the queued form feed back off the line buffer,
      // because a redraw that lands minutes later clears away whatever the
      // command printed in the meantime.
      //
      // Except on Command Prompt, whose console line editor has no such
      // binding: it takes the form feed as a literal character and leaves a
      // stray glyph sitting on the command line. There the clear stands on its
      // own, which is what this button did everywhere until now.
      if (!redrawsOnFormFeed(sessions.find((s) => s.id === id))) return;
      ptyWrite(id, "\x0c").catch(() => {
        // A closed session has nothing to redraw; the local clear still stands.
      });
    },
    [sessions],
  );
  // The redraw keeps the scrollback; the full reset that clears it is offered
  // here, said plainly, for a pane the redraw did not put right.
  const resetDisplay = useCallback(
    (id: string) => {
      requestReset(id, false);
      toast(
        "Pane redrawn, scrollback kept. Still garbled? Full reset clears the pane and its scrollback.",
        {
          id: "reset-display",
          duration: 8000,
          action: { label: "Full reset", onClick: () => requestReset(id, true) },
        },
      );
    },
    [requestReset],
  );

  /** Per-session counter for "end this session, keep the tab". The pane does the
   * work (see TerminalView's end effect); this only says which one and when. */
  const [endNonces, setEndNonces] = useState<Map<string, number>>(new Map());
  const endSession = useCallback((id: string) => {
    setEndNonces((prev) => new Map(prev).set(id, (prev.get(id) ?? 0) + 1));
  }, []);

  // PTY Find (D-015, Find only; filtering live interactive output is
  // incoherent).
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState<{
    pattern: string;
    options: SearchOptions;
  } | null>(null);
  const [searchResults, setSearchResults] = useState<{
    index: number;
    count: number;
  } | null>(null);

  const activeHandle = useCallback(
    () => (activeId !== null ? searchHandles.current.get(activeId) : undefined),
    [activeId],
  );

  // The pane Find last painted matches into. Now that the search highlights
  // them, a pane has to be told when the bar has moved on: otherwise the tab
  // you searched keeps its matches lit, and its addon keeps re-sweeping the
  // buffer for them every time the shell there goes quiet.
  const searchedPane = useRef<string | null>(null);
  const clearLastSearched = useCallback(() => {
    const id = searchedPane.current;
    if (id === null) return;
    searchedPane.current = null;
    searchHandles.current.get(id)?.clearSearch();
  }, []);

  // Ctrl+F while the Terminals page is visible. Presses with the terminal
  // focused arrive via onSearchRequest instead (xterm swallows them).
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (isModKey(e) && (e.key === "f" || e.key === "F") && !e.shiftKey) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible]);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchQuery(null);
    setSearchResults(null);
    clearLastSearched();
    activeHandle()?.clearSearch();
    activeHandle()?.focusTerminal();
  }, [activeHandle, clearLastSearched]);

  // Switching tabs while searching: re-run the query against the new pane, and
  // take the highlights off the one being left.
  //
  // The count is dropped during render, so the effect below is left doing only
  // what an effect is for here, which is reaching into the terminals. Without
  // it the bar reads "3 of 17" against a pane those hits do not belong to until
  // the new search answers.
  const [prevActiveForSearch, setPrevActiveForSearch] = useState(activeId);
  if (prevActiveForSearch !== activeId) {
    setPrevActiveForSearch(activeId);
    if (searchOpen && searchQuery) setSearchResults(null);
  }
  useEffect(() => {
    if (!searchOpen || !searchQuery) return;
    clearLastSearched();
    if (searchQuery.pattern && activeId !== null) {
      activeHandle()?.findNext(searchQuery.pattern, searchQuery.options, true);
      searchedPane.current = activeId;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const handleQueryChange = (pattern: string, options: SearchOptions) => {
    setSearchQuery({ pattern, options });
    if (pattern && activeId !== null) {
      activeHandle()?.findNext(pattern, options, true);
      searchedPane.current = activeId;
    } else {
      clearLastSearched();
      activeHandle()?.clearSearch();
      setSearchResults(null);
    }
  };

  const handleNavigate = (direction: 1 | -1) => {
    if (!searchQuery?.pattern) return;
    if (direction === 1) {
      activeHandle()?.findNext(searchQuery.pattern, searchQuery.options, false);
    } else {
      activeHandle()?.findPrevious(searchQuery.pattern, searchQuery.options);
    }
  };

  const searchFailed = searchResults !== null && searchResults.count < 0;
  const searchStatus = (() => {
    if (!searchQuery?.pattern || !searchResults) return "";
    // -1 is TerminalView's sentinel for "the search threw", which is a different
    // thing from finding nothing and has to read as one.
    if (searchFailed) return "Search failed";
    if (searchResults.count === 0) return "No matches";
    // "3 of 17", so Up and Down have somewhere to count from. The index is -1
    // when the active match is not one of the ones the addon is tracking, which
    // is what happens past its 1000-match highlight limit; there is no honest
    // position to report then, only the total.
    return searchResults.index >= 0
      ? `${searchResults.index + 1} of ${searchResults.count}`
      : `${searchResults.count} matches`;
  })();

  const handleGate = (sessionId: string, gate: ConnectionGate) => {
    setGates((prev) => new Map(prev).set(sessionId, gate));
  };

  const resolveGate = (sessionId: string) => {
    setGates((prev) => {
      const next = new Map(prev);
      next.delete(sessionId);
      return next;
    });
    setRetryNonces((prev) =>
      new Map(prev).set(sessionId, (prev.get(sessionId) ?? 0) + 1),
    );
  };

  // Clearing the gate on dialog close (cancel OR accept, the dialogs close
  // themselves before onTrusted fires) leaves the session in its waiting
  // overlay; the overlay's own Close-tab button is the cancel path.
  const clearGate = (sessionId: string) => {
    setGates((prev) => {
      const next = new Map(prev);
      next.delete(sessionId);
      return next;
    });
  };

  const closeSession = (id: string) => {
    ptyClose(id).catch(() => {});
    onCloseSession(id);
  };

  // One tab closing by itself: a tab's x, a grid tile's x, the tab menu's Close
  // tab, and Close others when it closes just one. While the tab's shell is
  // connected this asks first (lib/closeGuard, a Settings tick box). A tab
  // still connecting, or already dropped, closes at once: nothing is running
  // in it. `then` runs once the tab has gone, never on Cancel.
  const [closeAsk, setCloseAsk] = useState<{
    id: string;
    then?: () => void;
  } | null>(null);
  const requestCloseSession = (id: string, then?: () => void) => {
    if (phases.get(id) === "open" && isCloseGuardEnabled()) {
      setCloseAsk({ id, then });
      return;
    }
    closeSession(id);
    then?.();
  };
  // A tab that closed by itself while the question was up takes it down too.
  const closeAskSession = closeAsk
    ? allSessions.find((s) => s.id === closeAsk.id)
    : undefined;
  const confirmCloseAsk = () => {
    if (!closeAsk) return;
    setCloseAsk(null);
    closeSession(closeAsk.id);
    closeAsk.then?.();
  };

  // Close others, from a tab's right-click menu or the Sessions menu. Declared
  // here, below closeSession, because it closes through it. One target is the
  // same as pressing its x, so it goes through the same question.
  const closeOthers = useCloseOthers({
    sessions,
    visibleSessions,
    closeSession,
    closeOne: requestCloseSession,
    activateDeliberately: gridFocus.activateDeliberately,
  });

  // Every pane currently showing a Try again / Reconnect button: a connect that
  // was refused, and a session whose shell went away. Both have the same remedy
  // and the same button on the pane, so "retry everything that is offering a
  // retry" is one idea rather than two.
  //
  // Deliberately NOT "everything the tab strip paints red". That set also holds
  // panes mid-connect, which a retry would abort and start over, and panes
  // holding a host-key dialog, which are not waiting on a retry but on an
  // answer. Both would look like the button had done nothing, or worse.
  // The sessions with a shell actually behind them right now, which is the only
  // set "end this session" applies to. Not the complement of `retryableIds`:
  // that leaves out panes mid-connect and panes holding a host-key dialog, and
  // neither has a shell to end yet.
  const openIds = useMemo(
    () =>
      new Set(
        sessions.filter((s) => phases.get(s.id) === "open").map((s) => s.id),
      ),
    [sessions, phases],
  );

  const retryableIds = useMemo(
    () =>
      sessions
        .filter((s) => {
          // A tab the startup guard held waits for its own Reconnect.
          if (isGuardHeld(s)) return false;
          const p = phases.get(s.id);
          return p === "failed" || p === "closed";
        })
        .map((s) => s.id),
    [sessions, phases],
  );
  // Past the configured threshold, Reconnect all asks first, for the same
  // reason as opening that many local shells: this is the one bulk repair that
  // *starts* something, and a full grid that dropped when a VPN did is a lot of
  // tabs wearing a Reconnect button. One click on the wrong row would put that
  // many handshakes on the wire at once. The threshold is shared with the
  // launcher deliberately, so "how many is a lot" is one answer on this page
  // rather than several that can drift apart, and it is a setting rather than a
  // constant because the right answer differs per operator: it used to be a
  // hardcoded 7, which was too low for anyone with a rack and too high for
  // anyone with three machines.
  const [reconnectAllOpen, setReconnectAllOpen] = useState(false);
  // One pass, no stagger. Each retry is a state bump that React batches, and the
  // connects that follow are no heavier than the launcher's own "open N at
  // once", which the same operator can already fire from the + menu.
  const reconnectAll = () => {
    for (const id of retryableIds) reconnectSession(id);
    setReconnectAllOpen(false);
  };
  const requestReconnectAll = () => {
    if (retryableIds.length > bulkConfirmOver) setReconnectAllOpen(true);
    else reconnectAll();
  };
  // The other answer to the same set, and it is on the same threshold now
  // rather than acting immediately.
  //
  // It used to ask nothing at all, on the grounds that every tab it touches has
  // already lost its shell, so there is nothing running to interrupt. That is
  // still true, and it is still the mildest thing in this menu. What is also
  // true is that the tabs carry scrollback, and the last thing twenty panes
  // printed before they dropped is often the only record of why -- which is
  // exactly what somebody wants five seconds after clearing them away. At two
  // or three tabs that does not need a dialog; at twenty it does, and twenty is
  // what this number is for.
  const [closeFailedOpen, setCloseFailedOpen] = useState(false);
  const closeFailed = () => {
    for (const id of retryableIds) closeSession(id);
    setCloseFailedOpen(false);
  };
  const requestCloseFailed = () => {
    if (retryableIds.length > bulkConfirmOver) setCloseFailedOpen(true);
    else closeFailed();
  };

  // End every live shell and keep every tab: the bulk form of the unplug button
  // on each row of the Sessions menu. Reversible in the way that matters, since
  // the scrollback stays and each pane offers Reconnect, which is why it sits
  // above Close all rather than beside it.
  //
  // Guarded on the same threshold, and it is the member of the family that most
  // needs one: unlike Close failed it takes away shells that are working, and a
  // shell that is working may well be running something.
  const [disconnectAllOpen, setDisconnectAllOpen] = useState(false);
  const disconnectAll = () => {
    for (const id of openIds) endSession(id);
    setDisconnectAllOpen(false);
  };
  const requestDisconnectAll = () => {
    if (openIds.size > bulkConfirmOver) setDisconnectAllOpen(true);
    else disconnectAll();
  };

  // Close-all guard rail (T-…): confirm before tearing down every session.
  const [closeAllOpen, setCloseAllOpen] = useState(false);
  const closeAll = () => {
    for (const s of sessions) {
      ptyClose(s.id).catch(() => {});
      onCloseSession(s.id);
    }
    setCloseAllOpen(false);
  };
  // And the same across every workspace, offered once there are two. Always
  // asks: it reaches tabs that are not on screen.
  const [closeEverywhereOpen, setCloseEverywhereOpen] = useState(false);
  const closeEverywhere = () => {
    for (const s of allSessions) {
      ptyClose(s.id).catch(() => {});
      onCloseSession(s.id);
    }
    setCloseEverywhereOpen(false);
  };

  // Alt+Left/Right cycle through the open tabs (wrapping around the ends),
  // following the displayed tab order. The tabs on screen only: stepping onto a
  // tab the Filter hid would show it again, which is not what walking the strip
  // asked for.
  const navTab = useCallback(
    (dir: "prev" | "next") => {
      if (visibleSessions.length < 2 || activeId === null) return;
      const idx = visibleSessions.findIndex((s) => s.id === activeId);
      if (idx < 0) return;
      const n = visibleSessions.length;
      const nextIdx = dir === "next" ? (idx + 1) % n : (idx - 1 + n) % n;
      // Not the page's own onActivate: keyboard navigation outranks a resting
      // cursor (without that, Alt+Left lands on the right tab and the next
      // nudge of the mouse takes it back) and in a grid it has to carry the
      // keyboard with it, since every pane is on screen and none of them will
      // take it by itself.
      gridFocus.activateDeliberately(visibleSessions[nextIdx]!.id);
    },
    [visibleSessions, activeId, gridFocus],
  );

  // Alt+Left/Right (⌘⌥←/→ on a Mac) while the Terminals page is visible but a
  // terminal pane is NOT focused (e.g. focus on the tab strip/chrome). Presses with a terminal
  // focused route through TerminalView's key handler (onTabNav) instead, since
  // xterm swallows window-level keydowns while it has focus.
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.altKey &&
        !e.ctrlKey &&
        e.metaKey === IS_MAC &&
        !e.shiftKey &&
        (e.key === "ArrowLeft" || e.key === "ArrowRight")
      ) {
        e.preventDefault();
        navTab(e.key === "ArrowRight" ? "next" : "prev");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, navTab]);

  // Show the gate dialog for the active session only, switching tabs while
  // a gate is pending leaves that session in its waiting state.
  const activeGateSession =
    activeId !== null && gates.has(activeId)
      ? sessions.find((s) => s.id === activeId) ?? null
      : null;
  const activeGate = activeGateSession ? gates.get(activeGateSession.id)! : null;

  // Scope of the active tab, so the shortcut dropdown can enable only the
  // matching shortcuts (SSH/WSL run Linux; cmd/PowerShell run Windows commands).
  const activeSession = sessions.find((s) => s.id === activeId) ?? null;
  const activeScope = activeSession ? sessionScope(activeSession) : null;

  /** Shortcut Go: type the command into the active terminal and press Enter.
   * PTY tabs bypass the guard by design (D-014): the operator is
   * interactive here, same as if they typed it themselves. */
  /** What a profile tab types to start itself: the local startup command, or an
   * SSH profile's `cd` and command as one line. Empty for a tab with nothing to
   * re-run, and while the session is not up (nothing to type into). */
  const rerunLine = (s: TermSession): string => {
    if (!s.profileId || isDown(s)) return "";
    if (s.type === "ssh") return sshStartupLine(s.cwd, s.startupCommand);
    if (livePhases.get(s.id) !== "open") return "";
    return s.startupCommand?.trim() ?? "";
  };

  /** Type a profile tab's startup line again, with an Enter, and hand that tab
   * the keyboard so the operator can follow what it prints. */
  const rerunStartup = (s: TermSession) => {
    const line = rerunLine(s);
    if (!line) return;
    const run = () => {
      ptyWrite(s.id, line + "\r").catch((e) => {
        toast.error(errorMessage(e));
      });
      gridFocus.activateDeliberately(s.id);
      searchHandles.current.get(s.id)?.focusTerminal();
    };
    if (s.type !== "ssh") {
      run();
      return;
    }
    // An SSH profile's line that matches a destructive-command rule asks for
    // CONFIRM first, as it does from the launcher. See lib/startupGuard.
    void sshStartupHits(s.cwd, s.startupCommand).then((hits) => {
      if (hits.length === 0 || !startupConfirmOn()) run();
      else
        setGuardConfirm({
          command: line,
          hits,
          hostLabels: [s.host.label],
          proceed: run,
        });
    });
  };

  const runShortcut = (cmd: string) => {
    if (activeId === null) return;
    const target = activeId;
    // Submit with a carriage return (\r), the byte a real Enter keypress sends.
    // Windows ConPTY shells (PowerShell/cmd) need \r to execute; \n leaves the
    // line at a ">>" continuation prompt. \r is also correct for SSH/WSL.
    ptyWrite(target, cmd + "\r").catch((e) => {
      toast.error(errorMessage(e));
    });
    // The command has gone to a terminal, so the keyboard goes with it. Go is
    // not somewhere to stay: pressing it leaves DOM focus on the button, and
    // the next thing anyone does is read or answer what the command printed.
    // Without this the keyboard sat in the strip and the only way back into
    // the pane was to click it, which is a poor reward for using the toolbar.
    setChromeKeyboard(false);
    searchHandles.current.get(target)?.focusTerminal();
  };

  return (
    <div className="relative flex h-full flex-col">
      {/* Chrome (controls + tab strip) is hidden while a terminal is maximized:
          only the terminal pane and the AppShell banner remain.

          In grid fullscreen the same chrome stays, but slides up out of the way
          until only a small tab shows at the top centre, and slides back down
          when the pointer reaches that tab (or clicks it), or Ctrl+Shift+T asks
          for it.
          Anything clicked in it sends it away again: it is somewhere to go and
          do one thing, not a bar that waits to be dismissed. It is positioned
          out of flow, so the tiles get the whole window.
          Deliberately a transform rather than a height animation with
          overflow-hidden: the "+" launcher's dropdown has to be able to escape
          the strip. */}
      {!maximized && (
        <div
          ref={chromeRef}
          onKeyDown={onChromeKeyDown}
          // A click is the mouse taking over: drop the keyboard mark so the
          // ring goes away and Tab stops wrapping.
          onPointerDown={() => setChromeKeyboard(false)}
          // And so does focus leaving the strip by any other route (a dialog,
          // a click into a tile, navigating away).
          onBlur={(e) => {
            const to = e.relatedTarget as Element | null;
            if (e.currentTarget.contains(to)) return;
            // Except into a menu opened from here. That menu is portalled to
            // the body, so focus entering it reads as focus leaving the strip,
            // and it is not: the same person is still working these controls.
            // In fullscreen this flag is what holds the strip on screen, so
            // clearing it here would take the strip away the instant a
            // keyboard user picked something out of the menu, leaving the
            // focus ring on a control that had slid off the top.
            if (to?.closest("[role=menu],[role=listbox]")) return;
            setChromeKeyboard(false);
          }}
          // A click in here has been acted on, so in fullscreen the strip has
          // done its job and goes, even though the pointer is still on it.
          //
          // On click rather than pointerdown, so that dragging a tab to reorder
          // it does not count: a drag ends without a click. Text fields are the
          // one exception, because clicking into the tab-rename box is the
          // start of typing rather than the end of a job, and the strip has to
          // still be there to type into. The reveal tab is the other, and for
          // the opposite reason: it is not in the strip to be used, it is how
          // you got here, and clicking it rather than hovering it would take
          // the strip straight back up again. Menus need no exception:
          // clicking a trigger marks the strip dismissed, but data-state holds
          // it open until the menu closes, which is exactly when it should go.
          //
          // What puts it back in play is the pointer arriving from outside, in
          // the tracker above. There is deliberately no mouse-leave handler
          // here: leaving is the edge an inert body can invent, and this latch
          // is the one thing in here that can beat every holder at once.
          onClick={(e) => {
            const el = e.target as Element | null;
            if (el?.closest("input,textarea,[contenteditable],[data-strip-tab]"))
              return;
            setStripDismissed(true);
          }}
          data-chrome-keyboard={chromeKeyboard ? "1" : undefined}
          data-strip-hover={
            gridFullscreen && stripHover && !stripDismissed ? "1" : undefined
          }
          className={cn(
            // `terminal-chrome` is the hook for the loud focus ring (index.css).
            // Ctrl+Shift+T is the only way into these controls from a terminal,
            // so where it landed has to be obvious; the default ring is a grey
            // at half opacity on a grey strip, and it was not.
            "terminal-chrome",
            // Room at the top for the tucked controls row's tab, so it hangs
            // in a gap of its own rather than over the first tab.
            railTucked && "pt-2.5",
            // There used to be a `!gridFullscreen && "relative"` here, to give
            // the floating "+" something to hang its `top-full` on when the tab
            // strip was rolled up. The "+" is in the rail now and the rolled-up
            // row does not exist, so the only thing left that positions itself
            // against this element is the fullscreen reveal tab, and in
            // fullscreen the strip is `absolute` and already a containing block
            // of its own.
            gridFullscreen &&
              // has-[[data-state=open]] is what keeps the strip down while a
              // menu opened from it is up, and it is not a nicety: without it
              // the strip slid away the moment a menu opened and took the menu
              // with it, half off the top of the screen.
              //
              // Neither of the other two triggers can hold it. A Radix menu is
              // modal, so opening one puts pointer-events:none on the body and
              // :hover goes false even with the mouse sitting still; and its
              // content is portalled to the body, so focus moving into it is
              // focus leaving this element and :focus-within goes false too.
              // The trigger keeps data-state="open" for exactly as long as the
              // menu is up, which is the one signal that survives both. Written
              // against the attribute rather than a piece of React state so it
              // covers every menu and select in the strip, including the "+"
              // launcher in the tab row below, with nothing to keep in sync.
              //
              // Note what is NOT a holder: focus. It used to be, as a plain
              // focus-within, and that is what made the strip blink after a
              // menu selection. Picking an item ends the data-state hold at
              // once, the mouse is down where the menu was rather than on the
              // strip, and focus is briefly on nothing at all, because Radix
              // hands it back to the trigger from inside a setTimeout(0)
              // (react-focus-scope, dodging a React 16 unmount bug). So the
              // strip set off up the screen and focus-within dragged it back.
              //
              // Focus is the wrong thing to ask anyway. Radix returning focus
              // to a trigger is tidying up, not the operator asking to see the
              // controls, and treating it as a request is what kept the strip
              // on screen after the work was done. The two real requests are
              // the pointer being here and the keyboard having been sent here
              // by Ctrl+Shift+T, and data-chrome-keyboard is set by that
              // shortcut itself rather than inferred: see the effect that
              // handles it for why :focus-visible cannot be trusted to notice
              // programmatic focus.
              //
              // The strip goes all the way off the top, plus a pixel. It used
              // to stop 6px short so a sliver stayed on screen to hover, which
              // made the entire width of the top edge a live target in the one
              // mode whose whole point is to give the screen to the terminals:
              // any flick of the mouse towards the top pulled the controls
              // down over the top row of tiles. What reaches over the edge now
              // is the tab below, and only the tab. The extra pixel is because
              // a box whose bottom edge lands exactly on y=0 can still be hit
              // at y=0 once display scaling has rounded it; a pixel of clear
              // air is cheaper than finding that out on a 125% display.
              //
              // There is no transition-delay in here, and for a while there
              // was, which is worth saying out loud. It was a debounce over the
              // painted frame in which a closing menu has given up its
              // data-state hold and has not yet given the body back, leaving
              // :hover false with the pointer sitting on the strip. Being a
              // guess at the length of a frame it did not reliably cover it,
              // and it made everyone wait on the way out for a case that only
              // arises when a menu closes. `data-strip-hover` measures the
              // pointer instead and answers straight through that frame, so
              // there is nothing left to wait for.
              "absolute inset-x-0 top-0 z-40 -translate-y-[calc(100%+1px)] border-b border-border bg-background shadow-lg transition-transform duration-150 data-chrome-keyboard:translate-y-0 has-[[data-state=open]]:translate-y-0 data-strip-hover:translate-y-0",
            // The pointer being here is the holder a click switches off, and
            // both of the ways of knowing it are switched off together: the
            // measured one loses its attribute below, and :hover is dropped
            // from the class list rather than fought with a more specific rule,
            // because "is the pointer still a reason to be here" is a question
            // React already knows the answer to. The other two survive a click
            // on purpose: an open menu still has to be attached to something,
            // and a keyboard sent here by Ctrl+Shift+T is not finished just
            // because it pressed Enter on a button.
            gridFullscreen && !stripDismissed && "hover:translate-y-0",
          )}
        >
      {/* The controls row, tucked away when Settings asks for it: the
          fullscreen strip's slide, its three holders (the measured pointer,
          an open menu, the keyboard sent here by Ctrl+Shift+T) and its click
          latch, applied to this row alone, so the tabs below stay put. See
          the chrome above for why each holder is what it is. Out of the flow
          while tucked, so the terminals get its height; it comes down over
          the top of them. The page's scroll container clips it on the way up. */}
      <div
        ref={railRef}
        data-chrome-keyboard={railTucked && chromeKeyboard ? "1" : undefined}
        data-strip-hover={
          railTucked && stripHover && !stripDismissed ? "1" : undefined
        }
        className={cn(
          railTucked &&
            "absolute inset-x-0 top-0 z-40 -translate-y-[calc(100%+1px)] bg-background shadow-lg transition-transform duration-150 data-chrome-keyboard:translate-y-0 has-[[data-state=open]]:translate-y-0 data-strip-hover:translate-y-0",
          railTucked && !stripDismissed && "hover:translate-y-0",
        )}
      >
      <TerminalRail
        tabsCompact={tabsCompact}
        toggleTabsCompact={toggleTabsCompact}
        layout={layout}
        chooseLayout={chooseLayout}
        broadcastRail={broadcastRail}
        toggleBroadcastRail={toggleBroadcastRail}
        gridMode={gridMode}
        sizeIsPinned={sizeIsPinned}
        resetTileSize={resetTileSize}
        lockedTiles={lockedTiles}
        toggleLockedTiles={toggleLockedTiles}
        gridFullscreen={gridFullscreen}
        onGridFullscreen={onGridFullscreen}
        maximizeActive={() => {
          if (activeId !== null) onMaximize(activeId);
        }}
        hideGridHeaders={hideGridHeaders}
        toggleGridHeaders={toggleGridHeaders}
        gridLock={gridLock}
        toggleGridLock={toggleGridLock}
        saveAsTemplate={
          gridTemplate.offered
            ? {
                count: gridTemplate.items.length,
                sizesTo: null,
                onSave: () => {
                  if (gridTemplate.serialLeftOut > 0) {
                    setSerialConfirm(gridTemplate.serialLeftOut);
                  } else {
                    saveGridAsTemplate();
                  }
                },
              }
            : gridTemplate.sizesTo
              ? {
                  count: gridTemplate.items.length,
                  sizesTo: gridTemplate.sizesTo.name,
                  onSave: () => {
                    const t = gridTemplate.sizesTo;
                    if (t) setSizesConfirm({ t, layout: gridTemplate.layout });
                  },
                }
              : null
        }
        tabBarHidden={tabBarHidden}
        toggleTabBar={toggleTabBar}
        gridCount={gridCount}
        oneColPinned={gridPrefs.cols === 1}
        twoUpSplit={twoUpSplit}
        toggleTwoUpSplit={toggleTwoUpSplit}
        activeId={activeId}
        resetDisplay={resetDisplay}
        shortcuts={shortcuts}
        activeScope={activeScope}
        runShortcut={runShortcut}
        onManageShortcuts={onManageShortcuts}
        sessions={sessions}
        tabSuffix={tabSuffix}
        // Picking from the Sessions menu is as deliberate as clicking a tab,
        // and as much a request to work there.
        onActivate={gridFocus.activateDeliberately}
        openIds={openIds}
        onEndSession={endSession}
        onDisconnectAll={requestDisconnectAll}
        onCloseAll={() => setCloseAllOpen(true)}
        onNewWorkspace={onNewWorkspace}
        onSaveSnapshot={onSaveSnapshot}
        canSaveSnapshot={canSaveSnapshot}
        snapshotButton={snapshotButton}
        workspaceCount={workspaces.length}
        allSessionCount={allSessions.length}
        onCloseAllWorkspaces={() => setCloseEverywhereOpen(true)}
        retryableCount={retryableIds.length}
        onReconnectAll={requestReconnectAll}
        heldWorkspaceCount={heldWorkspaces.length}
        heldTabCount={heldTabCount}
        onConnectAllHeld={connectAllHeld}
        onCloseFailed={requestCloseFailed}
        hiddenCount={excludedFromGrid.size}
        onUnhideAll={clearGridExcluded}
        filterKinds={allKinds}
        hiddenKinds={kindFilter.hiddenKinds}
        filterHiddenCount={kindFilter.hiddenCount}
        onToggleKind={kindFilter.toggle}
        onShowAllKinds={kindFilter.showAll}
        onHideAllKinds={kindFilter.hideAll}
        closeOthers={
          activeSession && !kindFilter.isHidden(activeSession)
            ? closeOthersOptions(visibleKinds, activeSession)
            : null
        }
        onCloseOthers={(kind) => {
          if (activeId !== null) closeOthers.request({ keepId: activeId, kind });
        }}
        // The "+" that opens a local shell, a saved profile or a serial
        // console. It lives here, at the end of the controls row, rather than
        // at the end of the tab strip where a terminal app usually puts it.
        //
        // It moved because the tab strip can be rolled away. When it was down
        // there, rolling the strip up left the "+" with nowhere to be, so it
        // was cut out of the flow and floated over the top-right tile on an
        // opaque plate, covering a corner of somebody's terminal for as long as
        // the strip stayed up. That was a real cost paid in every grid, to keep
        // a button next to tabs that were not on screen.
        //
        // Up here it is in one place whatever the layout is doing, and it has
        // better neighbours: Sessions lists the sessions that exist, and this
        // makes another one. What it opens is local, which the strip used to
        // say by adjacency and the hint now says in words.
        //
        // Hand-rolled as a plain div rather than a Select or a Radix menu, and
        // staying that way: it opens reliably, it needs no portal, and the
        // fullscreen chrome strip reads its data-state like any other trigger.
        launcher={
          <div ref={launcherRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                // A hint about a bin in this menu has nothing to say once the
                // menu itself is going away.
                cancelDeleteHint();
                setShellMenuOpen((v) => !v);
              }}
              aria-label="New local shell"
              aria-expanded={shellMenuOpen}
              // Hand-rolled, so it has to say what Radix's triggers say for
              // itself: the fullscreen chrome strip stays down for as long as
              // anything inside it reports data-state="open". Hovering already
              // held the strip for this one (the menu is a child of the strip
              // rather than a portal, so the mouse never leaves it), but the
              // keyboard did not, and one rule for every menu beats two.
              data-state={shellMenuOpen ? "open" : "closed"}
              {...hint(
                IS_MAC
                  ? "Open a local shell (zsh, bash and the other shells on this Mac)"
                  : "Open a local shell (PowerShell, Command Prompt, WSL)",
              )}
              // Dressed as the outline buttons it now stands next to, rather
              // than as the tab-strip control it used to be: same height, same
              // corner, same border and ground in both themes. It is still a
              // hand-rolled button for the reason above, so the styling has to
              // be copied rather than inherited from a variant. The glyphs stay
              // muted, which is what tells it apart from the labelled buttons
              // beside it.
              className="flex h-7 items-center gap-0.5 rounded-[min(var(--radius-md),12px)] border border-border bg-background px-1.5 text-muted-foreground hover:bg-muted hover:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50"
            >
              <PlusIcon className="h-4 w-4" />
              <ChevronDownIcon className="h-3 w-3" />
            </button>
            {shellMenuOpen && (
              // A column whose height is measured above. Each section is a
              // flex item that gives up height down to its header plus up
              // to three rows; its list is the part that shrinks and
              // scrolls. The menu's own scrollbar is the backstop for a
              // window too short even for that.
              <div
                ref={shellMenuRef}
                className="absolute right-0 top-full z-50 mt-1 flex max-h-[calc(100vh-5rem)] min-w-56 flex-col overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
              >
                {/* Rest the pointer on a row for its details card, beside
                    the row's column (./terminals/LauncherDetailCard). */}
                <LauncherDetailCardHost menuRef={shellMenuRef}>
                {/* How many to open at once. Picking a shell, a host or a
                    profile below opens this many; a large batch confirms first.
                    Capped at the max concurrent sessions from Settings.

                    Its own row above the sections rather than one section's
                    header, because it governs the shells, the hosts and the
                    profiles alike, and the sections can be dragged into any
                    order: it stays on top whichever comes first. */}
                <div className="flex shrink-0 items-center gap-1.5 px-1.5 py-1.5">
                  <label
                    htmlFor="shell-count"
                    className="text-xs text-muted-foreground"
                  >
                    How many
                  </label>
                  {/* The box is sized for the widest count it will ever hold
                      (three digits plus the spinner), and the reset sits
                      against it rather than out by the cap, so the pair reads
                      as one control. */}
                  <input
                    id="shell-count"
                    type="number"
                    min={1}
                    max={maxShells}
                    value={shellCount}
                    onChange={(e) => setShellCount(e.target.value)}
                    className="w-14 rounded border border-input bg-background px-1.5 py-0.5 text-center font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShellCount("1")}
                    disabled={shellCount === "1"}
                    aria-label="Reset the count to 1"
                    title="Back to 1"
                    {...hint("Set the number of copies to open back to 1")}
                    className="-ml-1 rounded p-0.5 text-muted-foreground not-disabled:hover:bg-accent not-disabled:hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <RotateCcwIcon className="h-3 w-3" />
                  </button>
                  <span className="ml-auto text-[11px] text-muted-foreground">
                    max {maxShells}
                  </span>
                </div>

                {/* The sections, in the columns they were placed in (a grip on
                    each header drags one anywhere; see ./terminals/useLauncherLayout).
                    One column draws as the single list it always was; more than one
                    are a fixed width each, so the menu's edge never moves when a
                    section rolls up. The bottom padding holds the resize strip of
                    the last section in a column, which hangs just below it and
                    otherwise gave the whole menu a scrollbar for two pixels. */}
                <div className="flex min-h-0 items-stretch gap-2 pb-1">
                  {launcherLayout.shown.map((column, ci) => (
                    <div
                      key={ci}
                      {...launcherLayout.columnProps(ci)}
                      // The details card is placed beside this
                      // (./terminals/LauncherDetailCard).
                      data-launcher-column=""
                      // As wide as its longest name needs (useLauncherLayout).
                      // A lone column still fills the menu, which the How many
                      // row can make wider than its names.
                      style={
                        launcherLayout.shown.length > 1
                          ? { width: launcherLayout.widths[ci] }
                          : { minWidth: launcherLayout.widths[ci] }
                      }
                      className={cn(
                        "flex min-h-0 flex-col",
                        launcherLayout.shown.length > 1 ? "shrink-0" : "flex-1",
                      )}
                    >
                      {column.map((section) => (
                        <Fragment key={section}>
                          {section === "shells" && (
                            <ShellLauncherList
                              all={localShells}
                              shells={enabledShells}
                              error={shellsError}
                              count={launchCount}
                              onOpen={requestOpenShells}
                              open={!collapsed.has("shells")}
                              onToggle={() => toggleSection("shells")}
                              sectionDrag={sectionDrag("shells")}
                              sectionSize={sectionSize("shells")}
                            />
                          )}
                          {section === "hosts" && (
                            <>
                              {/* Saved hosts. Second by default, between the shells and
                                  the profiles: this machine, then a machine you have
                                  saved, then a saved way of opening this machine. */}
                              <HostLauncherList
                                sectionDrag={sectionDrag("hosts")}
                                sectionSize={sectionSize("hosts")}
                                hosts={launcherHosts}
                                loading={launcherHostsLoading}
                                error={launcherHostsError}
                                openHostIds={openHostIds}
                                count={launchCount}
                                open={!collapsed.has("hosts")}
                                onToggle={() => toggleSection("hosts")}
                                onOpen={requestOpenHost}
                                onNew={() => {
                                  setShellMenuOpen(false);
                                  onNewHost();
                                }}
                              />
                            </>
                          )}
                          {section === "profiles" && (
                            <>
                              {/* Saved launch profiles: a named shell + folder + optional
                                  startup command. Shown regardless of the hide-list (a
                                  profile may launch a shell hidden from the plain list) and
                                  managed inline: edit, duplicate, delete, drag to reorder,
                                  import and export. Import and export close the menu, since
                                  each opens a file dialog and the import preview. */}
                              <ProfileLauncherList
                                sectionDrag={sectionDrag("profiles")}
                                sectionSize={sectionSize("profiles")}
                                open={!collapsed.has("profiles")}
                                onToggle={() => toggleSection("profiles")}
                                profiles={profiles}
                                loading={profilesLoading}
                                shells={localShells}
                                hosts={launcherHostsLoading ? null : launcherHosts}
                                count={launchCount}
                                onNew={() => {
                                  setShellMenuOpen(false);
                                  setProfileEdit({ profile: null });
                                }}
                                onImport={() => {
                                  setShellMenuOpen(false);
                                  void startImport();
                                }}
                                onExport={() => {
                                  setShellMenuOpen(false);
                                  void exportProfiles();
                                }}
                                onOpen={openProfile}
                                onEdit={(p) => {
                                  cancelDeleteHint();
                                  setShellMenuOpen(false);
                                  setProfileEdit({ profile: p });
                                }}
                                onDuplicate={(p) => {
                                  cancelDeleteHint();
                                  duplicateProfile(p);
                                }}
                                onDeleteClick={hintDeleteGesture}
                                onDeleteRequest={(p) => {
                                  cancelDeleteHint();
                                  setProfileDelete(p);
                                }}
                                onReorder={reorderProfiles}
                              />
                            </>
                          )}
                          {section === "templates" && (
                            <>
                              {/* Saved templates: a set of hosts, shells and profiles opened
                                  together. Opening one asks where the tabs go when some are
                                  open already. Edit and Duplicate go to the Templates tab,
                                  so they close the menu. */}
                              <TemplateLauncherList
                                sectionDrag={sectionDrag("templates")}
                                sectionSize={sectionSize("templates")}
                                open={!collapsed.has("templates")}
                                onToggle={() => toggleSection("templates")}
                                templates={launcherTemplates.templates}
                                loading={launcherTemplates.loading}
                                profiles={profiles}
                                onNew={() => {
                                  setShellMenuOpen(false);
                                  onEditTemplate(null);
                                }}
                                onOpen={(t) => {
                                  cancelDeleteHint();
                                  setShellMenuOpen(false);
                                  onOpenTemplate(t);
                                }}
                                onEdit={(t) => {
                                  cancelDeleteHint();
                                  setShellMenuOpen(false);
                                  onEditTemplate(t);
                                }}
                                onDuplicate={(t) => {
                                  cancelDeleteHint();
                                  setShellMenuOpen(false);
                                  // Named as it will be saved ("Name 02"), from the
                                  // list this menu has just read, so the editor does
                                  // not show the original's name on a copy.
                                  onDuplicateTemplate({
                                    ...t,
                                    name: copyName(
                                      t.name,
                                      launcherTemplates.templates.map((x) => x.name),
                                    ),
                                  });
                                }}

                                onDeleteClick={hintDeleteGesture}
                                onDeleteRequest={(t) => {
                                  cancelDeleteHint();
                                  setTemplateDelete(t);
                                }}
                                onReorder={launcherTemplates.reorder}
                              />
                            </>
                          )}
                        {section === "serial" && (
                          <SerialLauncherList
                            sectionDrag={sectionDrag("serial")}
                            sectionSize={sectionSize("serial")}
                            open={!collapsed.has("serial")}
                            onToggle={() => toggleSection("serial")}
                            ports={serialPorts}
                            bauds={serialBauds}
                            onBaud={(port, baud) =>
                              setSerialBauds((prev) => ({ ...prev, [port]: baud }))
                            }
                            openPorts={openSerialPorts}
                            onOpen={openSerial}
                          />
                        )}
                        </Fragment>
                      ))}
                    </div>
                  ))}
                  {launcherLayout.showSlot && (
                    <NewColumnSlot
                      {...launcherLayout.slotProps}
                      active={launcherLayout.slotActive}
                    />
                  )}
                </div>
                </LauncherDetailCardHost>
              </div>
            )}
          </div>
        }
      />
      {/* The tucked row's tab: the fullscreen one below, a little shorter,
          because here it sits in a gap above the tabs rather than over a
          terminal. Same click rule, for the same reason. */}
      {railTucked && (
        <div
          ref={stripTabRef}
          data-strip-tab=""
          onClick={() => {
            stripHoverRef.current = true;
            setStripHover(true);
            setStripDismissed(false);
          }}
          className="absolute left-1/2 top-full flex h-3 w-48 -translate-x-1/2 cursor-pointer items-center justify-center rounded-b-md border border-t-0 border-border bg-background/50 shadow-md transition-colors hover:bg-accent"
          title={`Hover or click here to show the controls, or press ${keyLabel(SHORTCUTS.focusControls)} to put the keyboard in them`}
        >
          <div className="h-1 w-24 rounded-full bg-muted-foreground/70" />
        </div>
      )}
      </div>

      {/* Tab strip on its own line below the controls. The row itself does NOT

          scroll/clip, only the inner tab list does, so nothing opening
          downward out of a tab is clipped by an overflow container.
          (overflow-x:auto forces overflow-y to compute to auto too, which
          silently cropped a menu and made its trigger look dead.) */}
      {/* Rolled up, the row goes entirely: not hidden, not emptied, gone. A row
          still in the flow with its contents hidden is a row still taking its
          height, and the height is the whole point of rolling it away.
          It used to leave the "+" behind, floating over the top-right tile on
          an opaque plate. That button is in the controls row above now, so
          there is nothing left down here that has to survive, and the row can
          simply stop existing. */}
      {/* Workspaces, only once there are two. Kept when the tab row is rolled
          up, because it is then the only way to reach the others. */}
      {workspaces.length > 1 && (
        <WorkspaceStrip
          workspaces={workspaces}
          activeId={activeWorkspaceId}
          counts={workspaceCounts}
          onSwitch={onSwitchWorkspace}
          onNew={onNewWorkspace}
          onRename={onRenameWorkspace}
          onRecolor={onRecolorWorkspace}
          onReorder={onReorderWorkspace}
          onClose={requestCloseWorkspace}
          draggingTabId={dragId}
          onDropTab={(tabId, wsId) => {
            onMoveToWorkspace(tabId, wsId);
            setDragId(null);
          }}
        />
      )}
      {!tabsRolledUp && (
        <div className="flex items-center gap-1 border-b border-border/50 px-2 pt-2">
        <div
          ref={tabScrollRef}
          role="tablist"
          onKeyDown={onTabStripKeyDown}
          onBlur={(e) => {
            // Coming back to the strip later should land on the active tab
            // again, not wherever the arrows were last left pointing.
            if (!e.currentTarget.contains(e.relatedTarget)) setTabStopId(null);
          }}
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
        >
        {visibleSessions.map((s) => {
          const isActive = s.id === activeId;
          // Whether this tab holds the strip's one Tab stop, for itself and for
          // the little buttons inside it.
          const isTabStop = s.id === rovingTabId;
          const stopIndex = isTabStop ? 0 : -1;
          const disconnected = isDown(s);
          // A profile tab that is up can type its startup command again.
          const rerun = rerunLine(s);
          // What Close others offers from this tab's right-click menu.
          const others = closeOthersOptions(visibleKinds, s);
          // The color this tab wears: a host's, a shell kind's, or a profile's.
          // Local tabs used to have none of these and were all the same grey,
          // which is fine with two open and no help at all with ten.
          const tabColor = sessionColor(s, shellColors);
          // The active tab tints with that color when it has a usable one and
          // is not a remote session that has lost its connection. Anything left
          // over falls back to a theme-aware fill (bg-accent) with the
          // foreground color as the bar.
          const hostTint = isActive && !disconnected && isTintable(tabColor);
          // ~20% alpha body fill + a full-strength top bar in the tab color;
          // the theme-aware fallback just paints the 2px top bar. The top bar
          // rides the reserved transparent top border so nothing shifts. Set
          // inline (not via a border-t-* class) so it beats border-border/60.
          const activeStyle: React.CSSProperties | undefined = !isActive
            ? undefined
            : hostTint
              ? { backgroundColor: `${tabColor}33`, borderTopColor: tabColor! }
              : { borderTopColor: "var(--foreground)" };
          return (
          // Right-click offers the same actions the tab's own little buttons do,
          // plus Close others. The buttons appear on hover, so on a strip of ten
          // tabs they are findable only by sweeping the mouse along it, and the
          // menu is where you go when you know what you want. Close others is
          // the one entry with no button, because it is not about this tab but
          // about the rest of them, and a tab has no room to say so. It is not
          // only here, though: the Sessions menu offers it for the active tab.
          <ContextMenu key={s.id}>
          <ContextMenuTrigger asChild>
          <div
            ref={(el) => {
              if (el) tabElRefs.current.set(s.id, el);
              else tabElRefs.current.delete(s.id);
            }}
            style={activeStyle}
            // A draggable ancestor swallows text selection inside the rename
            // input, so drag is switched off for the tab being renamed.
            draggable={renamingId !== s.id}
            onDragStart={(e) => {
              setDragId(s.id);
              e.dataTransfer.effectAllowed = "move";
              // Some webviews need drag data set or the drag is rejected.
              e.dataTransfer.setData("text/plain", s.id);
            }}
            onDragOver={(e) => {
              if (!dragId || dragId === s.id) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (dragOverId !== s.id) setDragOverId(s.id);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragId && dragId !== s.id) onReorder(dragId, s.id);
              setDragId(null);
              setDragOverId(null);
            }}
            onDragEnd={() => {
              setDragId(null);
              setDragOverId(null);
            }}
            className={cn(
              // border-t-2/transparent is reserved on every tab so the active
              // top bar (painted via inline borderTopColor) never nudges layout.
              "group flex shrink-0 cursor-pointer items-center gap-2 rounded-t-md border border-b-0 border-t-2 border-t-transparent px-3 py-1.5 text-sm",
              isActive
                ? cn(
                    "border-border/60 font-semibold text-foreground",
                    // Theme-aware fill for local/disconnected tabs; the host-
                    // tinted case paints its background via inline style.
                    !hostTint && "bg-accent",
                  )
                : "border-transparent text-muted-foreground hover:bg-accent/20 hover:text-foreground",
              dragId === s.id && "opacity-40",
              dragOverId === s.id && "border-l-2 border-l-primary",
            )}
            onClick={() => {
              // A tab click is a deliberate choice, and the mouse is over the
              // strip rather than the grid. It holds until the pointer moves
              // off whichever tile it happens to be resting on, and the
              // keyboard goes to the tile it names: in Tabs the pane that
              // becomes visible takes it anyway, so this is the grid catching
              // up with what clicking a tab has always done.
              gridFocus.activateDeliberately(s.id);
            }}
            onKeyDown={(e) => {
              // The tab itself, not the rename box or one of the little buttons
              // that live inside it: those have their own use for Enter.
              if (e.target !== e.currentTarget) return;
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              gridFocus.activateDeliberately(s.id);
            }}
            role="tab"
            // One Tab stop for the whole strip, walked with the arrow keys from
            // there. Without this the tabs were the one thing in the row the
            // keyboard could not reach at all: they are divs, so Tab went
            // straight past them into the per-tab buttons, and the only ways to
            // change session without a mouse were Alt+arrow and the Sessions
            // menu. It also puts the case this page is built around within
            // reach of a test: choosing a session while the pointer sits still
            // over a different tile.
            tabIndex={stopIndex}
            aria-selected={s.id === activeId}
            title={tabsCompact ? `${sessionLabel(s)}${tabSuffix.get(s.id)}` : undefined}
          >
            {s.type === "ssh" ? (
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: s.host.color }}
              />
            ) : (
              // The icon carries the color on a local tab, rather than a dot
              // beside it: the icon is already there and already says which
              // shell this is, so coloring it costs no width in a strip that
              // has none to give, and an inactive tab still shows its color
              // where the tint (active tabs only) cannot.
              <LocalShellIcon
                kind={s.shell.kind}
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  !isTintable(tabColor) && "text-muted-foreground",
                )}
                style={isTintable(tabColor) ? { color: tabColor } : undefined}
              />
            )}
            {(() => {
              if (renamingId === s.id) {
                return (
                  <input
                    ref={renameInputRef}
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") commitRename();
                      else if (e.key === "Escape") setRenamingId(null);
                    }}
                    className="w-32 rounded border border-input bg-background px-1 py-0 text-sm outline-none focus-visible:border-ring"
                    aria-label="Tab name"
                    spellCheck={false}
                    autoComplete="off"
                  />
                );
              }
              // Disconnected (connecting/dropped/failed) SSH tabs show their
              // label in red; when active it inherits the tab's bold weight, so
              // the active-disconnected tab reads as bold red on the theme tint.
              return tabsCompact ? (
                <span
                  className={cn("font-mono", disconnected && "text-red-500 dark:text-red-400")}
                >
                  {labelInitials(sessionLabel(s))}
                  {tabSuffix.get(s.id)}
                </span>
              ) : (
                <span
                  className={cn("max-w-40 truncate", disconnected && "text-red-500 dark:text-red-400")}
                >
                  {sessionLabel(s)}
                  {tabSuffix.get(s.id)}
                </span>
              );
            })()}
            {/* This tab's hand-typed work is being copied into MultiTerminal's
                log. Always on show, like the hidden-from-grid marker beside it
                and unlike the hover buttons: the point of it is to be seen
                without being looked for, by someone who never opened the page
                the toggle lives on. MultiTerminal's own nav icon, so the two
                read as the same thing. */}
            {mirroredSessions.has(s.id) && renamingId !== s.id && (
              <span
                role="img"
                className="shrink-0 text-sky-600 dark:text-sky-400"
                aria-label={`${sessionLabel(s)}: commands typed here are copied to MultiTerminal`}
                title="Show Manual Activity is on in MultiTerminal and this host is checked there, so commands typed in this tab are copied into its log."
                {...hint(
                  "Commands typed by hand in this tab are also being recorded in MultiTerminal (Show Manual Activity)",
                )}
              >
                <LayersIcon className="h-3.5 w-3.5" />
              </span>
            )}
            {/* Rename a plain local shell tab for the rest of the session.
                Profile tabs already carry the profile's name, so they're left
                alone; SSH tabs are named by their host. */}
            {s.type === "local" && !s.profileLabel && renamingId !== s.id && (
              <button
                type="button"
                // group-focus-within, not just group-hover: these buttons are in
                // the tab order, and a ring around something invisible tells you
                // nothing about where the keyboard is.
                className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-focus-within:opacity-100 group-hover:opacity-100"
                // Only for the tab holding the strip's stop. The mouse can
                // still reach every one of them.
                tabIndex={stopIndex}
                onClick={(e) => {
                  e.stopPropagation();
                  startRename(s);
                }}
                aria-label={`Rename ${sessionLabel(s)}`}
                title="Rename this tab for this session"
              >
                <PencilIcon className="h-3.5 w-3.5" />
              </button>
            )}
            {/* Type the profile's startup command again: the program it starts
                was quit, or the shell was reused for something else. Hover-only
                like its neighbours; only on a profile tab that is up. */}
            {rerun && renamingId !== s.id && (
              <button
                type="button"
                className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-focus-within:opacity-100 group-hover:opacity-100"
                tabIndex={stopIndex}
                onClick={(e) => {
                  e.stopPropagation();
                  rerunStartup(s);
                }}
                aria-label={`Run the startup command of ${sessionLabel(s)} again`}
                title={`Run the startup command again: ${rerun}`}
                {...hint(
                  "Types this profile's startup command into the shell again and presses Enter",
                )}
              >
                <PlayIcon className="h-3.5 w-3.5" />
              </button>
            )}
            {/* Take this terminal out of the grid, or put it back. Grid-only:
                in Tabs layout every tab shows its own pane anyway. The shell
                keeps running either way. */}
            {gridMode && (
              <button
                type="button"
                className={cn(
                  "rounded p-0.5 transition-opacity hover:bg-accent hover:text-foreground",
                  // An excluded tab keeps its icon visible without a hover, so
                  // you can find the hidden ones at a glance.
                  excludedFromGrid.has(s.id)
                    ? "text-amber-600 opacity-100 dark:text-amber-500"
                    : "text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
                )}
                tabIndex={stopIndex}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleGridExcluded(s.id);
                }}
                aria-pressed={excludedFromGrid.has(s.id)}
                aria-label={
                  excludedFromGrid.has(s.id)
                    ? `Show ${sessionLabel(s)} in the grid`
                    : `Hide ${sessionLabel(s)} from the grid`
                }
                title={
                  excludedFromGrid.has(s.id)
                    ? "Hidden from the grid. Click to put it back."
                    : "Hide this terminal from the grid (it keeps running)"
                }
              >
                {excludedFromGrid.has(s.id) ? (
                  <Grid2x2XIcon className="h-3.5 w-3.5" />
                ) : (
                  <Grid2x2Icon className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <button
              type="button"
              className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-focus-within:opacity-100 group-hover:opacity-100"
              tabIndex={stopIndex}
              onClick={(e) => {
                e.stopPropagation();
                onMaximize(s.id);
              }}
              aria-label={`Maximize ${sessionLabel(s)}`}
              title={`Maximize this terminal to fill the window (${keyLabel(SHORTCUTS.maximize)})`}
            >
              <Maximize2Icon className="h-3.5 w-3.5" />
            </button>
            {/* A second session on the same target, without the trip back to
                the Hosts page and the hunt for a host that is already open in
                front of you. Hidden until hover like its neighbours: the strip
                is the one row on this page with no width to spare, and this is
                a convenience rather than something anyone needs to see. */}
            <button
              type="button"
              className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-focus-within:opacity-100 group-hover:opacity-100"
              tabIndex={stopIndex}
              onClick={(e) => {
                e.stopPropagation();
                requestDuplicate(s);
              }}
              aria-label={`Open another ${sessionLabel(s)}`}
              title={
                s.type === "ssh"
                  ? "Open a second session on this host"
                  : "Open another of this shell"
              }
            >
              <CopyPlusIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-focus-within:opacity-100 group-hover:opacity-100"
              tabIndex={stopIndex}
              onClick={(e) => {
                e.stopPropagation();
                requestCloseSession(s.id);
              }}
              aria-label={`Close ${sessionLabel(s)}`}
            >
              <XIcon className="h-3.5 w-3.5" />
            </button>
          </div>
          </ContextMenuTrigger>
          <ContextMenuContent
            onCloseAutoFocus={(e) => {
              if (!renameFromMenu.current) return;
              renameFromMenu.current = false;
              e.preventDefault();
              renameInputRef.current?.focus();
              renameInputRef.current?.select();
            }}
          >
            <ContextMenuLabel className="max-w-56 truncate">
              {sessionLabel(s)}
              {tabSuffix.get(s.id)}
            </ContextMenuLabel>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => requestDuplicate(s)}>
              <CopyPlusIcon />
              {s.type === "ssh" ? "Open another session" : "Open another"}
            </ContextMenuItem>
            {rerun && (
              <ContextMenuItem onSelect={() => rerunStartup(s)}>
                <PlayIcon />
                Run startup command again
              </ContextMenuItem>
            )}
            {s.type === "local" && !s.profileLabel && (
              <ContextMenuItem
                onSelect={() => {
                  renameFromMenu.current = true;
                  startRename(s);
                }}
              >
                <PencilIcon />
                Rename tab
              </ContextMenuItem>
            )}
            {canSaveAsProfile(s) && (
              <ContextMenuItem onSelect={() => saveTabAsProfile.request(s)}>
                <BookmarkPlusIcon />
                Save as profile
              </ContextMenuItem>
            )}
            {gridMode && (
              <ContextMenuItem onSelect={() => toggleGridExcluded(s.id)}>
                {excludedFromGrid.has(s.id) ? (
                  <Grid2x2XIcon />
                ) : (
                  <Grid2x2Icon />
                )}
                {excludedFromGrid.has(s.id)
                  ? "Show in the grid"
                  : "Hide from the grid"}
              </ContextMenuItem>
            )}
            <ContextMenuItem onSelect={() => onMaximize(s.id)}>
              <Maximize2Icon />
              Maximize
              <ContextMenuShortcut>{keyLabel(SHORTCUTS.maximize)}</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuSeparator />
            {workspaces
              .filter((w) => w.id !== s.workspaceId)
              .map((w) => (
                <ContextMenuItem
                  key={w.id}
                  onSelect={() => onMoveToWorkspace(s.id, w.id)}
                >
                  <ArrowRightLeftIcon />
                  <span className="max-w-48 truncate">Move to {w.name}</span>
                </ContextMenuItem>
              ))}
            <ContextMenuItem onSelect={() => onMoveToWorkspace(s.id, null)}>
              <LayersIcon />
              Move to a new workspace
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              onSelect={() => requestCloseSession(s.id)}
              className="text-destructive focus:text-destructive"
            >
              <XIcon />
              Close tab
            </ContextMenuItem>
            {/* The entries grow with what is open. Close others whenever there
                is another tab on screen; one entry per kind only when the
                others are mixed, since with one kind it would say the same
                thing as Close others. Two or more ask first. */}
            {others.total > 0 && (
              <ContextMenuItem
                onSelect={() =>
                  closeOthers.request({ keepId: s.id, kind: null })
                }
                className="text-destructive focus:text-destructive"
              >
                <XIcon />
                Close others
                <ContextMenuShortcut>{others.total}</ContextMenuShortcut>
              </ContextMenuItem>
            )}
            {others.perKind.map((k) => (
              <ContextMenuItem
                key={k.kind}
                onSelect={() =>
                  closeOthers.request({ keepId: s.id, kind: k.kind })
                }
                className="text-destructive focus:text-destructive"
              >
                <XIcon />
                <span className="max-w-56 truncate">
                  Close other {kindPlural(k)}
                </span>
                <ContextMenuShortcut>{k.count}</ContextMenuShortcut>
              </ContextMenuItem>
            ))}
          </ContextMenuContent>
          </ContextMenu>
          );
        })}
        {sessions.length === 0 && (
          <p className="px-3 py-2 text-sm text-muted-foreground">
            No open terminals. Open an SSH host from the Library tab, or a local
            shell with the + button.
          </p>
        )}
        {sessions.length > 0 && visibleSessions.length === 0 && (
          <p className="px-3 py-2 text-sm text-muted-foreground">
            Every session is hidden by the filter. They are still running; View,
            then Filter, brings them back.
          </p>
        )}
        </div>
        </div>
      )}
      {/* The tab: the only part of the strip left on screen when it is slid
          up, and the only part of it a pointer can reach. It hangs off the
          strip's bottom edge rather than sitting inside it, so when the strip
          is up the tab is what pokes out below the top of the window.

          A child of the strip, not a sibling, and that is the whole trick.
          Hovering the tab is hovering the strip, so `hover:translate-y-0`
          above needs nothing added to it; and the pointer crossing from tab to
          strip and back is movement within one element, so it fires no
          mouse-leave and cannot flicker at the seam. The dismissal latch gets
          the same for free: after a click sends the strip away, a pointer left
          sitting on the tab has never left the strip, so the latch stays set
          and the strip stays up until the pointer actually goes somewhere
          else. That is what "does not come back unless you move back to it"
          means when the pointer never moved.

          Big enough to aim at, and no bigger: every pixel of it is a pixel of
          the top tile covered. It sits on the top edge of the window, so there
          is no vertical aim to get wrong; only the horizontal, and 192px in
          the middle of the screen is a target you can find without looking.
          The full width of the edge is not needed for that and cost too much
          (see the strip's own class list).

          20px tall for 18 on screen, three times the 6px sliver it replaces.
          Two go missing: `top-full` is the strip's padding box, so the tab
          starts a border inside it, and the strip itself is lifted by the
          pixel of clear air described above.

          Part-transparent, because it is parked over the top of a terminal for
          as long as fullscreen lasts and there is no reason for it to take
          those characters away. The border and the grabber are what carry the
          shape, so the fill can afford to be thin: they stay at full strength
          and it is only the panel behind them that lets the text through.
          Hover fills it in, which doubles as the acknowledgement that the
          pointer arrived.

          The same at rest whether the strip is up or down, rather than solid
          while the strip is out. It could be told apart, but only by naming
          all three of the things that hold the strip down a second time over
          here, and a copy of that list is a copy that can fall out of step
          with the original. The tab is 20px of flap under a bar that is
          already covering a hundred, so there is nothing under it worth
          reading at that moment anyway.

          It takes clicks as well as hovers, and the click is not just there to
          be obliging. A click in the strip latches it away until the pointer
          arrives from somewhere else, and the one place a pointer can be left
          that it never has to arrive at is this tab, because the tab follows
          the strip up and parks itself under the pointer that clicked it. From
          there hovering is a no-op and clicking is what the hand does next, so
          that is what clears the latch. Kept a div rather than a button on
          purpose: it would otherwise become a Tab stop in a strip whose tab
          order is walked deliberately, and it is the one control here with a
          keyboard equivalent that needs no aim at all. */}
      {gridFullscreen && (
        <div
          ref={stripTabRef}
          data-strip-tab=""
          onClick={() => {
            stripHoverRef.current = true;
            setStripHover(true);
            setStripDismissed(false);
          }}
          className="absolute left-1/2 top-full flex h-5 w-48 -translate-x-1/2 cursor-pointer items-center justify-center rounded-b-md border border-t-0 border-border bg-background/50 shadow-md transition-colors hover:bg-accent"
          title={`Hover or click here to show the controls, or press ${keyLabel(SHORTCUTS.focusControls)} to put the keyboard in them`}
        >
          <div className="h-1 w-24 rounded-full bg-muted-foreground/70" />
        </div>
      )}
        </div>
      )}

      {searchOpen && (
        <SearchBar
          modes={["find"]}
          mode="find"
          onModeChange={() => {}}
          status={searchStatus}
          statusTone={searchFailed ? "error" : "normal"}
          onQueryChange={handleQueryChange}
          onNavigate={handleNavigate}
          onClose={closeSearch}
        />
      )}

      {/* In tabs mode one pane fills the area and the rest are display:none.
          In grid mode every pane tiles at once, mirroring the skill run panel.
          The pane wrappers keep the same key and structure in both modes (the
          header is present-but-hidden in tabs), so switching layout only
          restyles them, it never remounts a TerminalView, which would tear
          down its live PTY. */}
      {/* The rail sits beside the panes rather than above them, so turning it on
          costs width (of which there is plenty) and not the vertical space the
          terminals want. */}
      <div className="flex min-h-0 flex-1">
      {/* The stored preference AND something to broadcast to. Below two
          sessions the rail's button is greyed, so a rail left open would be one
          the operator could not put away; and a column of window given over to
          picking targets is not worth it when there is one target. The choice
          itself is untouched, so the rail comes back by itself the moment a
          second terminal opens. */}
      {broadcastRail && sessions.length >= 2 && (
        <div className="w-56 shrink-0">
          <BroadcastRail
            sessions={sessions}
            connectedSessions={connectedSessions}
            visible={visible}
          />
        </div>
      )}
      <div className="relative flex min-h-0 min-w-0 flex-1">
      {held && (
        <HeldWorkspace
          name={shownWorkspace?.name ?? ""}
          count={sessions.length}
          onConnect={connectHeld}
          heldWorkspaces={heldWorkspaces.length}
          heldTabs={heldTabCount}
          onConnectAll={connectAllHeld}
        />
      )}
      <div
        ref={gridScrollRef}
        className={cn(
          "min-h-0 min-w-0 flex-1 bg-[var(--terminal-bg)] p-2",
          // overflow-hidden: the pane must exactly fill this area, so clip any
          // transient xterm mis-size (e.g. a font change applied while the page
          // was hidden restyles .xterm-screen before a fit can run) instead of
          // letting it push AppShell's overflow-auto <main> into scrolling the
          // controls row + tab strip off screen.
          !gridMode && "relative overflow-hidden",
          // Default fit-to-viewport grid, sized to the number of open terminals:
          //  1 tile  → fills the whole area,
          //  2 tiles → split full-height (two columns wide, stacked when the
          //            pane is too narrow for two readable ones),
          //  3+ tiles → two across (or Settings -> Grid's starting layout),
          //             rows sharing the height until they reach a
          //             comfortable minimum, then scrolling.
          // Every track comes from gridStyle rather than a class. The classes
          // said `lg:grid-cols-2`, a media query on the window, which cannot
          // see that the sidebar and the broadcast rail come out of this pane.
          gridMode && gridCount <= 2 && "grid gap-2",
          gridMode && gridCount > 2 && "grid content-start gap-2 overflow-auto",
        )}
        // In tabs mode the padding round the one pane takes its background
        // too, so a colored pane reads as the whole area and not as a framed
        // box. The grid's gaps keep the theme's, between tiles of any color.
        style={
          !gridMode && activeSession && paneBackground(activeSession)
            ? { ...gridStyle, backgroundColor: paneBackground(activeSession)! }
            : gridStyle
        }
        {...(splitHandles ? splitGapProps : {})}
      >
        {/* Every tile hidden but terminals still open: say so, or the grid
            reads as broken. The way out is offered here rather than only
            described, because the tabs this text sends you to are precisely the
            ones whose eye buttons you would have to find one at a time, and
            this is the state where that is most tedious.

            Centred in the empty area, and stacked, rather than a row along the
            top edge. This is the only thing on screen in this state, so the
            eye has nothing else to land on and no reason to be sent to a
            corner; and read as one line the sentence, the button and the
            second sentence ran together into something that looked like prose
            with a control stuck in the middle of it. Three lines make the
            button the middle of the three rather than an interruption. */}
        {/* The same state reached by the Filter instead, in either layout: the
            tabs are gone from the strip too, so the way back has to be here. */}
        {sessions.length > 0 && visibleSessions.length === 0 && (
          <div className="col-span-full flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted-foreground">
            <span>Every session is hidden by the filter.</span>
            <Button size="sm" variant="outline" onClick={kindFilter.showAll}>
              <ListFilterIcon className="h-3.5 w-3.5" />
              Show all ({kindFilter.hiddenCount})
            </Button>
            <span>They are all still running. The Filter is in the View menu.</span>
          </div>
        )}
        {gridMode && gridCount === 0 && visibleSessions.length > 0 && (
          <div className="col-span-full flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted-foreground">
            <span>Every terminal is hidden from the grid.</span>
            <Button size="sm" variant="outline" onClick={clearGridExcluded}>
              <Grid2x2Icon className="h-3.5 w-3.5" />
              Unhide all ({excludedFromGrid.size})
            </Button>
            <span>Or use the grid button on a tab to bring back just one.</span>
          </div>
        )}
        {paneOrder.map((s) => {
          const isActive = s.id === activeId;
          // Taken out of the grid from its tab. The pane stays mounted (and its
          // shell alive); it is simply not laid out.
          const excluded = gridMode && excludedFromGrid.has(s.id);
          // Hidden by the Filter, in either layout. Laid out as display:none
          // and never unmounted: unmounting a TerminalView closes its shell.
          // Or in another workspace, which hides it the same way.
          const filtered =
            kindFilter.isHidden(s) || s.workspaceId !== activeWorkspaceId;
          const disconnected = isDown(s);
          // The active tile's header mirrors the tab tint: a ~20% fill in the
          // tab's color and a top bar in it, falling back to the theme accent
          // (with a foreground top bar) for tiles with no usable hue, which now
          // means a dropped remote or a shell whose color has been cleared.
          const tabColor = sessionColor(s, shellColors);
          const hostTint = isActive && !disconnected && isTintable(tabColor);
          const headerStyle: React.CSSProperties | undefined = !isActive
            ? undefined
            : hostTint
              ? { backgroundColor: `${tabColor}33`, borderTopColor: tabColor! }
              : { borderTopColor: "var(--foreground)" };
          // Selected tile outlined in its own identifying color (border + a
          // matching soft ring) instead of the theme primary. Only where there
          // is a usable hue; a dropped remote, or a shell whose color has been
          // cleared, falls back to the primary classes below.
          const ownH = gridMode ? ownHeightPx(s.id) : null;
          const tileStyle: React.CSSProperties | undefined = !gridMode
            ? undefined
            : {
                // Visual position in the grid = position in the tab strip, so
                // dragging a tab rearranges the grid. See displayIndex.
                order: displayIndex.get(s.id) ?? 0,
                // The legible floor for the default grid at 3+ tiles, the same
                // number its row track is floored at (see tileMinH). Inline
                // rather than a `min-h-[16rem]` class on purpose: rem follows
                // the app font and the track is in px, so as a class the two
                // drifted apart and the tiles overlapped. One or two tiles
                // always fill the pane, so neither takes a floor.
                ...(gridCount > 2
                  ? { minHeight: tileFloorH }
                  : {}),
                // Filling a short last row (Settings -> Grid). Nothing for most
                // tiles; a span for the ones that take up the slack.
                ...(excluded || filtered
                  ? {}
                  : tileSpan(gridSlot.get(s.id) ?? 0)),
                // Shorter than its row: its own height from the top of the
                // row, never past the row's bottom, and the blank space under
                // it shaded by GridBlanks.
                ...(ownH != null
                  ? {
                      alignSelf: "start",
                      height: ownH,
                      maxHeight: "100%",
                      minHeight: splitMinH,
                    }
                  : {}),
                ...(hostTint
                  ? {
                      borderColor: tabColor!,
                      boxShadow: `0 0 0 1px ${tabColor}66`,
                    }
                  : {}),
              };
          return (
            <div
              key={s.id}
              ref={(el) => {
                if (el) paneElRefs.current.set(s.id, el);
                else paneElRefs.current.delete(s.id);
              }}
              style={tileStyle}
              // The one hook the stylesheet has on "this is the live tile".
              // A host-tinted tile takes its ring from tileStyle above, as
              // inline colors no class can name, so muting it while the window
              // is asleep has nothing else to aim at. See the
              // [data-window-blurred] rules in index.css.
              data-grid-tile=""
              data-tile-active={
                gridMode && isActive && !filtered ? "" : undefined
              }
              className={cn(
                gridMode
                  ? excluded || filtered
                    ? "hidden"
                    : cn(
                      // relative: anchors the resize handles below. Its own
                      // background, so the blank-space shading behind a tile
                      // shorter than its row never shows through the strip
                      // under its terminal.
                      "relative flex min-w-0 flex-col overflow-hidden rounded-md border bg-[var(--terminal-bg)]",
                      // Row height comes from the row track (a pinned
                      // item-height, or minmax(floor, 1fr) when auto), so the
                      // tile just fills it. The default grid's legible floor
                      // for 3+ tiles rides in tileStyle instead, in the same
                      // pixels the track was floored with.
                      "min-h-0",
                      isActive
                        ? // host-tinted tiles take their border+ring from tileStyle
                          hostTint
                          ? ""
                          : "border-primary/70 ring-1 ring-primary/40"
                        : "border-border/50",
                    )
                  : cn(
                      "h-full w-full",
                      isActive && !filtered ? "block" : "hidden",
                    ),
              )}
              onClick={gridMode ? () => onActivate(s.id) : undefined}
              {...(gridMode ? gridFocus.tileProps(s.id) : {})}
            >
              {/* Grid-only pane header: identifies the tile and carries the
                  same maximize/close affordances the tab has. Rendered (hidden)
                  in tabs mode so the TerminalView below never shifts position,
                  and hidden outright when the toolbar's 'Grid Titles' toggle is off.
                  border-t-2/transparent reserves the active top bar so tinting
                  never nudges the layout. */}
              <div
                style={headerStyle}
                className={cn(
                  "shrink-0 items-center gap-2 border-b border-t-2 border-border/40 border-t-transparent px-2 py-1",
                  gridMode && !hideGridHeaders ? "flex" : "hidden",
                  isActive
                    ? !hostTint && "bg-accent"
                    : "bg-muted/30",
                )}
              >
                {s.type === "ssh" ? (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: s.host.color }}
                  />
                ) : (
                  <LocalShellIcon
                    kind={s.shell.kind}
                    className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      !isTintable(tabColor) && "text-muted-foreground",
                    )}
                    style={
                      isTintable(tabColor) ? { color: tabColor } : undefined
                    }
                  />
                )}
                <span
                  className={cn(
                    "min-w-0 truncate text-sm font-medium",
                    disconnected
                      ? "text-red-500 dark:text-red-400"
                      : isActive
                        ? "text-foreground"
                        : "text-muted-foreground",
                  )}
                  title={`${sessionLabel(s)}${tabSuffix.get(s.id) ?? ""}`}
                >
                  {sessionLabel(s)}
                  {tabSuffix.get(s.id)}
                </span>
                <button
                  type="button"
                  className="ml-auto shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMaximize(s.id);
                  }}
                  aria-label={`Maximize ${sessionLabel(s)}`}
                  title={`Maximize this terminal to fill the window (${keyLabel(SHORTCUTS.maximize)})`}
                >
                  <Maximize2Icon className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={(e) => {
                    e.stopPropagation();
                    requestCloseSession(s.id);
                  }}
                  aria-label={`Close ${sessionLabel(s)}`}
                >
                  <XIcon className="h-3.5 w-3.5" />
                </button>
              </div>

              <div
                // The pane's own background behind the terminal, for the gutter
                // and scrollbar strip xterm does not paint. Here and not on the
                // tile, so the grid header keeps the theme's colors it was made
                // to be read on.
                style={
                  paneBackground(s)
                    ? { backgroundColor: paneBackground(s)! }
                    : undefined
                }
                className={cn(
                  "min-w-0",
                  gridMode ? "min-h-0 flex-1" : "h-full w-full",
                  // While a tile edge is being dragged the pointer sweeps across
                  // other terminals; without this xterm would take those events
                  // and start selecting text (or feed them to a mouse-aware TUI).
                  resizing && "pointer-events-none",
                )}
              >
                <TerminalView
                  ref={(handle) => {
                    if (handle) {
                      searchHandles.current.set(s.id, handle);
                    } else {
                      searchHandles.current.delete(s.id);
                    }
                  }}
                  sessionId={s.id}
                  background={paneBackground(s)}
                  source={
                    s.type === "ssh"
                      ? {
                          type: "ssh",
                          hostId: s.host.id,
                          startupLine: sshStartupLine(s.cwd, s.startupCommand),
                        }
                      : {
                          type: "local",
                          shellId: s.shell.id,
                          cwd: s.cwd,
                          startupCommand: s.startupCommand,
                        }
                  }
                  // A pane taken out of the grid is display:none, so it has no
                  // box to fit to, tell it so, exactly as a background tab in
                  // tabs mode is told, or it would fit against a zero size. The
                  // same goes for a pane the Filter is hiding.
                  visible={
                    visible && !filtered && (gridMode ? !excluded : isActive)
                  }
                  retryNonce={retryNonces.get(s.id) ?? 0}
                  resetNonce={resetNonces.get(s.id)?.n ?? 0}
                  resetFull={resetNonces.get(s.id)?.full ?? false}
                  endNonce={endNonces.get(s.id) ?? 0}
                  onGate={handleGate}
                  onClosed={closeSession}
                  onReconnect={reconnectSession}
                  onSearchRequest={() => setSearchOpen(true)}
                  onTabNav={navTab}
                  onSearchResults={(index, count) =>
                    setSearchResults({ index, count })
                  }
                  onConnectionChange={onConnectionChange}
                  onPhaseChange={onPhaseChange}
                  onOpenSessionSettings={onOpenSessionSettings}
                  adoptExisting={s.type === "ssh" && s.adopted === true}
                  adoptSnapshot={s.type === "ssh" ? s.adoptSnapshot : undefined}
                  startClosed={s.startClosed === true}
                  startClosedReason={
                    s.type === "ssh" && s.startupGuard
                      ? `held: the startup command matches ${s.startupGuard.join("; ")}. Reconnect runs it.`
                      : undefined
                  }
                />
              </div>

              {/* Resize handles. Dragging any tile's edge sets the tile size for
                  the WHOLE grid (the workspace's uniform tile size), so the
                  tiles stay uniform and overflow scrolls, rather than one tile
                  growing out of step with the rest. Invisible until hovered so
                  they don't clutter a wall of terminals. */}
              {canResizeTiles && !excluded && !filtered && (
                <TogetherGrips
                  onBegin={(e, axis) =>
                    beginResize(e, axis, paneElRefs.current.get(s.id) ?? null, s.id)
                  }
                />
              )}
              {splitHandles && !lockedTiles && !excluded && !filtered && (
                <CornerGrip slot={gridSlot.get(s.id) ?? 0} onBegin={beginSplit} />
              )}
            </div>
          );
        })}
        {/* Unlocked: every line between tiles is a handle to drag, one per
            line, centred on the gap. So is the right edge of a tile with
            blank space beside it, or alone in its row, which sets its width.
            Laid out by the grid beside the tiles, not inside them. */}
        {gridMode && flow && <GridBlanks flow={flow} shortSlots={shortSlots} />}
        {splitHandles && flow && (
          <SplitHandles flow={flow} fitRows={fitRows} onBegin={beginSplit} />
        )}
      </div>
      </div>
      </div>

      {/* The second half of the delete guard: the double-click opens this, and
          this is what actually removes the profile. It names the profile,
          because "are you sure" about an unnamed thing in a list of similar
          names is not a question anybody can answer. */}
      <AlertDialog
        open={!!profileDelete}
        onOpenChange={(open) => {
          if (!open) setProfileDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this profile?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-semibold text-foreground">
                {profileDelete?.label}
              </span>{" "}
              will be removed from the launcher. Saved profiles have no undo, so
              this cannot be taken back. Terminals already open from it keep
              running.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (profileDelete) deleteProfile(profileDelete.id);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SerialLeftOutConfirm
        count={serialConfirm}
        onCancel={() => setSerialConfirm(null)}
        onContinue={() => {
          setSerialConfirm(null);
          saveGridAsTemplate();
        }}
      />

      <SaveSizesConfirm
        name={sizesConfirm?.t.name ?? null}
        onCancel={() => setSizesConfirm(null)}
        onSave={() => {
          if (sizesConfirm)
            void saveSizesTo(sizesConfirm.t, sizesConfirm.layout);
          setSizesConfirm(null);
        }}
      />

      <AlertDialog
        open={!!workspaceClosing}
        onOpenChange={(open) => {
          if (!open) setWorkspaceClosing(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close this workspace?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-semibold text-foreground">
                {workspaceClosing?.name}
              </span>{" "}
              and its{" "}
              {workspaceCounts.get(workspaceClosing?.id ?? "") ?? 0}{" "}
              {(workspaceCounts.get(workspaceClosing?.id ?? "") ?? 0) === 1
                ? "terminal close"
                : "terminals close"}
              . Anything still running in them stops. Other workspaces are not
              touched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (workspaceClosing) onCloseWorkspace(workspaceClosing.id);
              }}
            >
              Close workspace
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!templateDelete}
        onOpenChange={(open) => {
          if (!open) setTemplateDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this template?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-semibold text-foreground">
                {templateDelete?.name}
              </span>{" "}
              will be removed. Templates have no undo, so this cannot be taken
              back. The hosts and shells it names are untouched, and terminals
              already open from it keep running.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (templateDelete) void launcherTemplates.remove(templateDelete);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={closeAllOpen} onOpenChange={setCloseAllOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close all terminals?</AlertDialogTitle>
            <AlertDialogDescription>
              This closes{" "}
              <span className="font-semibold text-foreground">
                all {sessions.length}
              </span>{" "}
              open terminal {sessions.length === 1 ? "session" : "sessions"}
              {workspaces.length > 1 ? " in this workspace" : ""} and
              disconnects them. Any unsaved work in those shells is lost.
              {workspaces.length > 1 ? " Other workspaces are not touched." : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={closeAll}>
              Close all
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={closeEverywhereOpen}
        onOpenChange={setCloseEverywhereOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close all workspaces?</AlertDialogTitle>
            <AlertDialogDescription>
              This closes{" "}
              <span className="font-semibold text-foreground">
                all {allSessions.length}
              </span>{" "}
              open terminal {allSessions.length === 1 ? "session" : "sessions"}{" "}
              in all {workspaces.length} workspaces, including the ones not on
              screen, and disconnects them. Any unsaved work in those shells is
              lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={closeEverywhere}>
              Close all workspaces
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CloseOthersDialog closeOthers={closeOthers} shells={localShells} />
      <CloseSessionDialog
        label={
          closeAskSession
            ? sessionLabel(closeAskSession) +
              (tabSuffix.get(closeAskSession.id) ?? "")
            : null
        }
        onConfirm={confirmCloseAsk}
        onCancel={() => setCloseAsk(null)}
        onClosed={(e) => {
          // Back to the terminal on screen, not to the x that asked (gone, or
          // invisible until hovered): typing carries on where it was.
          e.preventDefault();
          searchHandles.current.get(activeId ?? "")?.focusTerminal();
        }}
      />


      {/* Not destructive, unlike the two dialogs either side of it: nothing is
          lost by saying yes, the cost is the size of the burst. So it is worded
          as a question about the number and its action button carries that
          number, which is the thing the operator is really agreeing to. */}
      <AlertDialog open={reconnectAllOpen} onOpenChange={setReconnectAllOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reconnect that many sessions?</AlertDialogTitle>
            <AlertDialogDescription>
              This reconnects{" "}
              <span className="font-semibold text-foreground">
                all {retryableIds.length}
              </span>{" "}
              sessions that dropped or were refused, and every one of them opens
              a connection at once. A host that is refusing connections may
              refuse a burst this size again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={reconnectAll}>
              Reconnect {retryableIds.length}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Destructive, though it is the mildest thing in the menu that is: no
          shell is interrupted, because every one of these is already gone. What
          goes is the scrollback, and on a batch this size that is usually the
          only surviving account of why they all dropped at once. */}
      <AlertDialog open={closeFailedOpen} onOpenChange={setCloseFailedOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close that many tabs?</AlertDialogTitle>
            <AlertDialogDescription>
              This closes{" "}
              <span className="font-semibold text-foreground">
                all {retryableIds.length}
              </span>{" "}
              tabs that dropped or were refused. Nothing is running in them, so
              nothing is interrupted, but what each printed before it went goes
              with it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={closeFailed}>
              Close {retryableIds.length}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Destructive in the sense that matters here: these shells are alive and
          may be running something, and ending them does not ask the program
          inside first. The tabs and their scrollback all survive, which is what
          separates this from Close all and what the wording leans on. */}
      <AlertDialog
        open={disconnectAllOpen}
        onOpenChange={setDisconnectAllOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect that many sessions?</AlertDialogTitle>
            <AlertDialogDescription>
              This ends the shell on{" "}
              <span className="font-semibold text-foreground">
                all {openIds.size}
              </span>{" "}
              connected sessions. Anything still running in them stops. The tabs
              stay, everything they printed stays on screen, and each pane
              offers Reconnect.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={disconnectAll}>
              Disconnect {openIds.size}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={bulkConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setBulkConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {bulkConfirm?.opts?.startupCommand
                ? "Run the startup command in every copy?"
                : "Open that many shells?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              You're about to open{" "}
              <span className="font-semibold text-foreground">
                {bulkConfirm?.count}{" "}
                {bulkConfirm?.opts?.profileLabel ?? bulkConfirm?.shell.label}
              </span>{" "}
              {bulkConfirm?.opts?.startupCommand ? (
                <>
                  terminals, and this profile types its startup command into
                  each one. That command will run{" "}
                  <span className="font-semibold text-foreground">
                    {bulkConfirm?.count} times
                  </span>
                  . Continue?
                </>
              ) : (
                <>
                  terminals at once. That's a lot of shells, and each one is a
                  live process. Continue?
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                // Pass the stored opts through: a confirmed profile batch must
                // keep its cwd / startup command / name, same as an unconfirmed
                // one.
                if (bulkConfirm)
                  openShells(
                    bulkConfirm.shell,
                    bulkConfirm.count,
                    bulkConfirm.opts,
                  );
                setBulkConfirm(null);
              }}
            >
              Open {bulkConfirm?.count}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* The same guard for the launcher's Hosts section, asking about the
          thing that is actually expensive there. Copies of a local shell cost
          processes on this machine; copies of a host cost logins on somebody
          else's, which a server may well be counting. */}
      <AlertDialog
        open={hostBulkConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setHostBulkConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Open that many sessions?</AlertDialogTitle>
            <AlertDialogDescription>
              You're about to open{" "}
              <span className="font-semibold text-foreground">
                {hostBulkConfirm?.count} terminals on{" "}
                {hostBulkConfirm?.host.label}
              </span>
              . Each one is a separate SSH connection to that machine, and it
              will see every one of them.
              {hostBulkConfirm?.opts?.startupCommand && (
                <>
                  {" "}
                  The profile{" "}
                  <span className="font-semibold text-foreground">
                    {hostBulkConfirm.opts.profileLabel}
                  </span>{" "}
                  types its startup command into every one:
                  <span className="mt-2 block truncate rounded bg-muted px-2 py-1 font-mono text-xs text-foreground">
                    {hostBulkConfirm.opts.startupCommand}
                  </span>
                </>
              )}{" "}
              Continue?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (hostBulkConfirm)
                  openHostTabs(
                    hostBulkConfirm.host,
                    hostBulkConfirm.count,
                    hostBulkConfirm.opts,
                  );
                setHostBulkConfirm(null);
              }}
            >
              Open {hostBulkConfirm?.count}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* The only time duplicating a tab asks anything. A copy of a profile tab
          types the profile's startup command again, and the operator reaching
          for the duplicate button is thinking about the shell, not about what
          the profile does on the way in. */}
      <AlertDialog
        open={dupConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setDupConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Run the startup command again?</AlertDialogTitle>
            <AlertDialogDescription>
              Another{" "}
              <span className="font-semibold text-foreground">
                {dupConfirm ? sessionLabel(dupConfirm) : ""}
              </span>{" "}
              runs this profile's startup command in the new tab, the same as
              opening it from the launcher would:
              <span className="mt-2 block truncate rounded bg-muted px-2 py-1 font-mono text-xs text-foreground">
                {dupConfirm?.startupCommand ?? ""}
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (dupConfirm) onDuplicateSession(dupConfirm.id);
                setDupConfirm(null);
              }}
            >
              Open another
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <TofuKeyDialog
        open={activeGate?.status === "unknown_key"}
        onOpenChange={(open) => {
          if (!open && activeGateSession) clearGate(activeGateSession.id);
        }}
        host={activeGateSession?.type === "ssh" ? activeGateSession.host : null}
        presentedKey={
          activeGate?.status === "unknown_key" ? activeGate.key : null
        }
        onTrusted={() => {
          if (activeGateSession) resolveGate(activeGateSession.id);
        }}
      />

      <KeyMismatchDialog
        open={activeGate?.status === "key_mismatch"}
        onOpenChange={(open) => {
          if (!open && activeGateSession) clearGate(activeGateSession.id);
        }}
        host={activeGateSession?.type === "ssh" ? activeGateSession.host : null}
        storedFingerprint={
          activeGate?.status === "key_mismatch"
            ? activeGate.stored_fingerprint
            : null
        }
        presented={
          activeGate?.status === "key_mismatch" ? activeGate.presented : null
        }
        onTrusted={() => {
          if (activeGateSession) resolveGate(activeGateSession.id);
        }}
      />

      {/* The import preview. Every profile in the file, startup commands in
          full, before anything is saved. */}
      <ShellProfileImportDialog
        rows={importRows}
        shells={localShells}
        hosts={launcherHosts}
        busy={importing}
        onCancel={cancelImport}
        onConfirm={() => void confirmImport()}
      />
      <ShellProfileDialog
        open={profileEdit !== null}
        onOpenChange={(open) => {
          if (!open) setProfileEdit(null);
        }}
        shells={enabledShells}
        hosts={launcherHosts}
        initial={profileEdit?.profile ?? null}
        draft={profileEdit?.draft ?? null}
        onSave={saveProfile}
        profiles={profiles}
      />
      <SaveTabProfileGuard
        name={saveTabAsProfile.guardName}
        onDuplicate={saveTabAsProfile.duplicate}
        onCancel={saveTabAsProfile.cancel}
      />
      <ConfirmDestructiveDialog
        open={guardConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setGuardConfirm(null);
        }}
        command={guardConfirm?.command ?? ""}
        hits={guardConfirm?.hits ?? []}
        hostLabels={guardConfirm?.hostLabels ?? []}
        onConfirmed={() => guardConfirm?.proceed()}
        onDontAskAgain={() => dismissWarning("ssh-startup-confirm")}
      />
    </div>
  );
}

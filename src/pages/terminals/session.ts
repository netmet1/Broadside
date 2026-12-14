/**
 * What an open terminal tab *is*, and how it is named.
 *
 * Split out of `TerminalsPage` so the pieces that only need "what is this
 * session called" (the maximize banner in App, the broadcast rails) can have it
 * without importing the page component, and so every one of them names a tab
 * the same way. `TerminalsPage` re-exports the types for existing importers.
 */

import type { Host } from "@/lib/tauri/hosts";
import type { LocalShell } from "@/lib/tauri/local";
import type { ShortcutScope } from "@/lib/tauri/settings";

/** An SSH terminal (bound to a saved host) or a local shell (PowerShell / pwsh /
 * Command Prompt / WSL) hosted over ConPTY. Both share the same session id /
 * pty plumbing; only the source and tab affordances differ.
 *
 * `seq` is the monotonic creation order, assigned when the tab opens. It drives
 * the terminal-pane render order so that does not depend on the
 * (drag-reorderable) display order.
 *
 * `dupNo` is the tab's number among the open tabs on the same target (1 for
 * the first), given once when it opens by {@link numberNewSessions} and never
 * changed: see {@link duplicateSuffixes}. */
export type SshTermSession = {
  id: string;
  type: "ssh";
  seq: number;
  dupNo: number;
  /** The workspace the tab belongs to. See lib/useWorkspaces. */
  workspaceId: string;
  /** Snapshot of the host at open time (rename/recolor mid-session is fine). */
  host: Host;
  /** This tab adopted a PTY a skill run already had open (its `id` is that
   * backend session id). The first mount skips `pty_open`; a later Reconnect
   * opens a fresh shell to the host. */
  adopted?: boolean;
  /** The skill pane's scrollback as an ANSI string, seeded into the terminal on
   * its first (adopting) mount so the run's history carries over. */
  adoptSnapshot?: string;
  /** Open the tab but not the shell: the pane mounts straight onto its closed
   * banner, waiting on Reconnect. What a template set to "open the tabs at
   * startup" produces, so an unattended launch makes no connections. First
   * mount only; pressing Reconnect opens for real. */
  startClosed?: boolean;
  /** Opened from a saved profile that names this host: the folder it `cd`s to
   * and the command it types once the login screen is drawn, and the
   * profile's name, id and color, which work as they do on a local tab.
   * Absent for a plain host open. */
  cwd?: string;
  startupCommand?: string;
  profileLabel?: string;
  profileId?: string;
  profileColor?: string;
  /** Its profile's startup line matches these destructive-command rules (by
   * description), so it opened held and only its own Reconnect connects it.
   * Connect-the-workspace and Reconnect all pass it by. See lib/startupGuard. */
  startupGuard?: string[];
};

export type LocalTermSession = {
  id: string;
  type: "local";
  seq: number;
  dupNo: number;
  /** The workspace the tab belongs to. See lib/useWorkspaces. */
  workspaceId: string;
  shell: LocalShell;
  /** Opened from a saved profile: its working directory, startup command, and
   * name (shown as the tab label so a profile tab is distinguishable from a
   * plain shell tab). Absent for a plain "+" shell open. */
  cwd?: string;
  startupCommand?: string;
  profileLabel?: string;
  /** The saved profile this tab was opened from, so the grid can be saved
   * back as a template that names the profile rather than its bare shell.
   * Absent for a plain "+" shell open. */
  profileId?: string;
  /** The launching profile's own color, `#rrggbb`, when it set one. Overrides
   * the color the shell's kind would give this tab; empty or absent means the
   * kind's color applies. See {@link sessionColor}. */
  profileColor?: string;
  /** Operator-set tab name, replacing the derived profile/shell label for the
   * rest of this session. Deliberately not persisted: session ids are fresh
   * UUIDs every run, so a stored name would have nothing to reattach to. */
  title?: string;
  /** Open the tab but not the shell. See {@link SshTermSession.startClosed}. */
  startClosed?: boolean;
};

export type TermSession = SshTermSession | LocalTermSession;

/** A tab built but not yet added: everything but its number, which only the
 * tabs already open can decide. {@link numberNewSessions} turns these into
 * {@link TermSession}s, inside the `setSessions` updater, so two opens in quick
 * succession cannot both see the same free number. */
export type NewTermSession =
  | Omit<SshTermSession, "dupNo">
  | Omit<LocalTermSession, "dupNo">;

/** How a profile open is described to the App layer when spawning a session,
 * local or SSH. */
export type LocalShellOpenOpts = {
  cwd?: string;
  startupCommand?: string;
  profileLabel?: string;
  profileId?: string;
  profileColor?: string;
};

/** Display label for a tab, regardless of session kind. A renamed local tab
 * shows its operator-set name; a profile-launched one shows the profile's name;
 * a plain one shows the shell name. */
export function sessionLabel(s: TermSession): string {
  if (s.type === "ssh") return s.profileLabel || s.host.label;
  return s.title || s.profileLabel || s.shell.label;
}

/** What two tabs have to share before one of them is a duplicate of the other:
 * the host for an SSH tab, and for a local one the shell *and* the profile that
 * opened it.
 *
 * The profile is in the key because the suffix exists to tell apart tabs that
 * would otherwise read the same, and two profiles on one shell do not: keyed on
 * the shell alone, opening "BroadSide Dev" and "AI Usage Widget" together named
 * the second one "AI Usage Widget 02" when there was no other tab of that name
 * anywhere. Opening the same profile twice still numbers, because then the
 * names really do collide, and two plain PowerShell tabs are unchanged: they
 * share an empty profile and so share a key. */
function dedupKey(s: TermSession | NewTermSession): string {
  return s.type === "ssh"
    ? `ssh:${s.host.id}:${s.profileLabel ?? ""}`
    : `local:${s.shell.id}:${s.profileLabel ?? ""}`;
}

/**
 * Give each new tab its number: the lowest one not already held by an open tab
 * on the same target (see {@link dedupKey}), counting the new tabs before it in
 * the same batch, so two new tabs on one host come out 02 and 03.
 *
 * Lowest free rather than one past the highest, so closing "PowerShell 02"
 * leaves a gap the next PowerShell tab fills, instead of the numbers climbing
 * for as long as the app is open. A renamed local tab still holds its number.
 *
 * Pure: a function of the tabs passed in, which is what lets it run inside a
 * `setSessions` updater.
 */
export function numberNewSessions(
  open: readonly TermSession[],
  fresh: readonly NewTermSession[],
): TermSession[] {
  const taken = new Map<string, Set<number>>();
  const hold = (key: string, n: number) => {
    let set = taken.get(key);
    if (!set) taken.set(key, (set = new Set()));
    set.add(n);
  };
  for (const s of open) hold(dedupKey(s), s.dupNo);
  return fresh.map((s) => {
    const key = dedupKey(s);
    const used = taken.get(key);
    let n = 1;
    while (used?.has(n)) n++;
    hold(key, n);
    return { ...s, dupNo: n } as TermSession;
  });
}

/**
 * The " 02", " 03" a tab picks up when it is not the first on its target.
 * Returns a suffix per session id, empty string for the ones that take none.
 *
 * Here rather than in the tab strip because the strip is not the only place
 * duplicates need telling apart, and it turned out to be the least important
 * one: a broadcast list showing `web-01` twice with no way to tell which is
 * which is how a command goes to one machine twice while its operator counts
 * five. The tab strip, a broadcast rail and the MultiTerminal picker all number
 * them the same way, from here.
 *
 * Reads the number each tab was given when it opened ({@link
 * numberNewSessions}), so neither dragging a tab somewhere else nor closing
 * another one ever renames a tab that is already on screen. Counting the open
 * tabs here instead, as it once did, turned "PowerShell 03" into "PowerShell
 * 02" the moment the real 02 closed.
 *
 * A renamed tab holds its number but shows none: the operator gave it an
 * explicit name, and "Build box 02" would read as a duplicate of a tab that
 * does not exist.
 */
export function duplicateSuffixes(
  sessions: readonly TermSession[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const s of sessions) {
    const renamed = s.type === "local" && !!s.title;
    map.set(
      s.id,
      !renamed && s.dupNo > 1 ? ` ${String(s.dupNo).padStart(2, "0")}` : "",
    );
  }
  return map;
}

/** How many of these sessions are on a host that another one of them is also
 * on. Zero when every session has a machine to itself.
 *
 * Used to say so, quietly, above a broadcast Send button, because the count on
 * that button is sessions and the number in the operator's head is usually
 * machines. Not to block it: two shells on one box is a normal way to work (a
 * tail in one, the work in the other), and a dialog that fired every time would
 * be one nobody reads by the second week.
 *
 * SSH only, and that is not an oversight. Two local PowerShell tabs are not two
 * ways into one thing, they are two processes with their own working
 * directories; a command sent to both runs once in each and has been sent to
 * exactly as many shells as the button said. Counting them here would raise a
 * warning about the ordinary case of having two shells open. */
export function sessionsSharingAHost(sessions: readonly TermSession[]): number {
  const counts = new Map<number, number>();
  for (const s of sessions) {
    if (s.type !== "ssh") continue;
    counts.set(s.host.id, (counts.get(s.host.id) ?? 0) + 1);
  }
  let shared = 0;
  for (const n of counts.values()) if (n > 1) shared += n;
  return shared;
}

/** Which shortcut scope a tab belongs to. SSH hosts, local WSL tabs and custom
 * POSIX terminals (Git Bash and the like) run Linux commands (ssh); local
 * Command Prompt / PowerShell run Windows ones (local); a serial console has
 * its own scope.
 *
 * Serial used to borrow the `ssh` scope, on the grounds that of two wrong
 * answers the one that never offers a Windows command down a console cable is
 * the better wrong answer. It was still a wrong answer: `ls -la` is no more use
 * to a switch than `dir` is. A cable gets its own scope, no built-in commands,
 * and a picker that greys out until the operator has said what belongs there. */
export function sessionScope(s: TermSession): ShortcutScope {
  if (s.type === "ssh") return "ssh";
  const k = s.shell.kind;
  if (k === "serial") return "serial";
  return k === "wsl" || k === "posix" ? "ssh" : "local";
}

/** The color a tab wears, or null for the theme's own.
 *
 * One function for both kinds of session so the tab strip, the grid tile header
 * and anything else that tints never have to ask what sort of tab this is. An
 * SSH tab wears its host's color, which names a machine; a local tab wears its
 * shell's, which names a language; a profile-launched one wears the profile's,
 * because a profile is a purpose and wants telling apart from another profile on
 * the same shell.
 *
 * The colors map is passed in rather than read here: it lives in localStorage
 * and is watched by a hook, and a function the render path calls per tab has no
 * business touching storage. */
export function sessionColor(
  s: TermSession,
  shellColors: Record<string, string | null | undefined>,
): string | null {
  if (s.type === "ssh") return s.profileColor || s.host.color;
  return s.profileColor || shellColors[s.shell.kind] || null;
}

/** Most initials we ever show. Camel/word splitting can produce a long run
 * (e.g. "aVeryLongCamelCaseName" → 6), which defeats the point of the compact
 * mode, so the result is trimmed to keep tabs tight. */
const MAX_INITIALS = 4;

/** Break a single word into its parts on camelCase / digit boundaries, keeping
 * runs of capitals together so acronyms stay one part:
 *   "webServer"      → ["web", "Server"]
 *   "XMLHttpRequest" → ["XML", "Http", "Request"]
 *   "SERVER"         → ["SERVER"]   (all-caps: one part → one initial)
 *   "server"         → ["server"]   (all-lowercase: one part → one initial)
 *   "box01"          → ["box", "01"] */
function splitWordParts(word: string): string[] {
  return word.match(/[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|[0-9]+/g) ?? [];
}

/** Compact-tab initials. Words are separated by spaces, underscores and dashes,
 * and each word is further split on camelCase and letter/digit boundaries; the
 * first character of every part becomes an initial. All-caps, all-lowercase or
 * otherwise single-part words collapse to a single letter (so "PRODSERVER" and
 * "prodserver" both give "P"), and an over-eager camelCase run is trimmed to
 * MAX_INITIALS so a tab never sprouts a long acronym. Examples:
 *   "This is a test"  → "TIAT"      "web-server-01"        → "WS0"
 *   "prod_db_east"    → "PDE"       "myProdBox"            → "MPB"
 *   "aVeryLongName…"  → capped      "PRODSERVER"           → "P" */
export function labelInitials(label: string): string {
  const parts = label
    .split(/[\s_-]+/)
    .filter(Boolean)
    .flatMap(splitWordParts);
  const initials = parts.map((p) => p[0]!.toUpperCase()).join("");
  const trimmed = initials.slice(0, MAX_INITIALS);
  return trimmed || label.slice(0, 2).toUpperCase();
}

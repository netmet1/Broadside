/**
 * The destructive-command guard, applied to an SSH profile's startup command.
 *
 * A profile on a host types its `cd` and command into that host's shell as soon
 * as the login screen is drawn. When that line matches a guard rule (the same
 * core and user rules Broadcast checks), opening the profile is treated like
 * broadcasting it:
 *
 * - opened by a click (the + launcher, the re-run icon, one profile from
 *   Library > Profiles): typed CONFIRM first;
 * - opened in bulk with nobody looking at the line (a template, a snapshot,
 *   several profiles from the Hosts tab): the tab opens but does not connect,
 *   and only its own Reconnect starts it. Connect-the-workspace and Reconnect
 *   all pass it by.
 *
 * Local profiles are not checked: the command runs on this machine, under the
 * operator's own account, as if they had typed it.
 */

import { checkDestructive, type GuardHit } from "@/lib/tauri/broadcast";
import { sshStartupLine } from "@/lib/sshStartupLine";
import { isWarningDismissed } from "@/lib/dismissedWarnings";

/** The rules an SSH profile's startup line matches, empty when it types
 * nothing or matches none. The whole line is checked, a folder-only `cd`
 * included. A check that fails counts as a match: the point is to stop and
 * ask, and not being able to tell is a reason to ask. */
export async function sshStartupHits(
  cwd: string | undefined,
  startupCommand: string | undefined,
): Promise<GuardHit[]> {
  const line = sshStartupLine(cwd, startupCommand);
  if (!line) return [];
  try {
    return await checkDestructive(line);
  } catch {
    return [
      {
        rule_id: "unchecked",
        description: "the guard could not check this command",
      },
    ];
  }
}

/** Something with an SSH profile's startup command on it, as a launch plan or
 * a tab carries it. */
type Guardable = {
  type: "ssh" | "local";
  opts?: { cwd?: string; startupCommand?: string };
  guard?: string[];
};

/** The same sessions, each SSH one whose startup line matches a rule carrying
 * the matched rules' descriptions in `guard`. */
export async function guardLaunch<T extends Guardable>(sessions: T[]): Promise<T[]> {
  return Promise.all(
    sessions.map(async (s) => {
      if (s.type !== "ssh" || !(s.opts?.startupCommand || s.opts?.cwd)) return s;
      const hits = await sshStartupHits(s.opts.cwd, s.opts.startupCommand);
      return hits.length > 0
        ? { ...s, guard: hits.map((h) => h.description) }
        : s;
    }),
  );
}

/** How many of a launch's sessions were held by the guard. */
export function heldCount(sessions: Guardable[]): number {
  return sessions.filter((s) => s.type === "ssh" && (s.guard?.length ?? 0) > 0)
    .length;
}

/** The toast for a launch that held some tabs, or null when it held none. */
export function heldMessage(n: number): string | null {
  if (n === 0) return null;
  return n === 1
    ? "One SSH tab is waiting for Reconnect: its profile's startup command matches a destructive-command rule."
    : `${n} SSH tabs are waiting for Reconnect: their profiles' startup commands match destructive-command rules.`;
}

/** A tab the startup guard held: it connects only by its own Reconnect. */
export function isGuardHeld(s: { type: string; startupGuard?: string[] }): boolean {
  return s.type === "ssh" && (s.startupGuard?.length ?? 0) > 0;
}

/** Whether a clicked launch of a matching SSH profile asks for CONFIRM. Off
 * once "Don't ask me again" was ticked (Settings > Security puts it back).
 * Never affects the hold on unattended opens. */
export function startupConfirmOn(): boolean {
  return !isWarningDismissed("ssh-startup-confirm");
}

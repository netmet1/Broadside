/**
 * Turning a saved template into the sessions a launch opens.
 *
 * A template holds references, and a reference is resolved **at launch**, not
 * when it was saved: a host renamed last week opens under its new name, and a
 * WSL distro uninstalled since is reported rather than silently skipped. The
 * three sources are read fresh every time for exactly that reason.
 *
 * What this does not do is open anything. It returns a plan, and the App layer
 * turns that into tabs through the same path the Hosts tab and the "+" launcher
 * already use. There is one way to open a session in this application and a
 * template is not a second one.
 *
 * Beside the editor rather than in `lib/`, because it resolves items the way
 * the canvas draws them and describes a session the way the Terminals page
 * opens one. Nothing under `lib/` reaches into `pages/`, and this would have
 * been the first thing to.
 */

import { listHosts, type Host } from "@/lib/tauri/hosts";
import { listLocalShells, type LocalShell } from "@/lib/tauri/local";
import { loadShellProfiles } from "@/lib/useShellProfiles";
import type { ShellProfile } from "@/lib/localShellProfiles";
import type { TemplateItem } from "@/lib/tauri/templates";
import { resolveItem } from "@/pages/templates/items";
import { loadShellColors } from "@/lib/terminalColors";
import { guardLaunch } from "@/lib/startupGuard";
import type {
  LocalShellOpenOpts,
  NewTermSession,
} from "@/pages/terminals/session";

export type LaunchSession =
  | {
      type: "ssh";
      host: Host;
      opts?: LocalShellOpenOpts;
      /** The guard rules its profile's startup line matches (see
       * lib/startupGuard). Such a tab opens held, whatever `connect` says. */
      guard?: string[];
    }
  | { type: "local"; shell: LocalShell; opts: LocalShellOpenOpts };

/** What a profile carries into the tab it opens, local or SSH. */
export function profileOpenOpts(p: ShellProfile): LocalShellOpenOpts {
  return {
    cwd: p.cwd || undefined,
    startupCommand: p.startupCommand || undefined,
    profileLabel: p.label,
    profileId: p.id,
    profileColor: p.color || undefined,
  };
}

export type LaunchPlan = {
  /** What will open, in the template's own order. */
  sessions: LaunchSession[];
  /** One line per item that will not, saying why. Reported rather than thrown:
   * a template that names five things and can open four should open four and
   * say so, which is more use than refusing the lot. */
  skipped: string[];
};

/** The tabs a plan's sessions become, in `workspaceId`. `connect` false makes
 * every pane mount onto its Reconnect button instead of opening a shell. The
 * one place a launched session is built, for a template and a snapshot alike. */
export function termSessionsFor(
  sessions: LaunchSession[],
  workspaceId: string,
  connect: boolean,
  nextSeq: () => number,
): NewTermSession[] {
  return sessions.map((s) =>
    s.type === "ssh"
      ? {
          id: crypto.randomUUID(),
          type: "ssh" as const,
          seq: nextSeq(),
          workspaceId,
          host: s.host,
          ...s.opts,
          startClosed: !connect || (s.guard?.length ?? 0) > 0,
          startupGuard: s.guard?.length ? s.guard : undefined,
        }
      : {
          id: crypto.randomUUID(),
          type: "local" as const,
          seq: nextSeq(),
          workspaceId,
          shell: s.shell,
          cwd: s.opts.cwd,
          startupCommand: s.opts.startupCommand,
          profileLabel: s.opts.profileLabel,
          profileId: s.opts.profileId,
          profileColor: s.opts.profileColor,
          startClosed: !connect,
        },
  );
}

export async function planTemplateLaunch(
  items: TemplateItem[],
): Promise<LaunchPlan> {
  const [hosts, shells, profiles] = await Promise.all([
    listHosts(),
    // Losing the shells must not cost the hosts: the SSH sessions in this
    // template can still open, and the local ones will say they could not.
    listLocalShells().catch(() => [] as LocalShell[]),
    // The same for profiles: a profile item that can't be resolved is
    // reported as missing, and everything else still opens.
    loadShellProfiles().catch(() => [] as ShellProfile[]),
  ]);
  const sources = {
    hostsById: new Map(hosts.map((h) => [h.id, h] as const)),
    shellsById: new Map(shells.map((s) => [s.id, s] as const)),
    profilesById: new Map(profiles.map((p) => [p.id, p] as const)),
    shellColors: loadShellColors() as Record<string, string | null | undefined>,
  };

  const sessions: LaunchSession[] = [];
  const skipped: string[] = [];
  for (const item of items) {
    const r = resolveItem(item, sources);
    if (r.missing) {
      skipped.push(r.missing);
      continue;
    }
    if (r.host) {
      sessions.push({
        type: "ssh",
        host: r.host,
        // A profile on a host carries its folder, startup command and name
        // into the SSH tab, as it does into a local one.
        opts: r.profile ? profileOpenOpts(r.profile) : undefined,
      });
      continue;
    }
    if (r.shell) {
      sessions.push({
        type: "local",
        shell: r.shell,
        // A profile carries its folder, its startup command and its name; a
        // bare shell carries none of those and opens exactly as the "+"
        // launcher would open it.
        opts: r.profile ? profileOpenOpts(r.profile) : {},
      });
    }
  }
  return { sessions: await guardLaunch(sessions), skipped };
}

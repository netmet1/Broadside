/**
 * A warning when an SSH tab opens from a profile whose folder can't be typed.
 *
 * Such a tab connects but types nothing, neither the `cd` nor the startup
 * command (see lib/sshStartupLine), and with no word about it that reads as a
 * profile that silently stopped working. The form refuses such a folder and a
 * backup restore empties one, so the rows that reach here are older ones,
 * saved before the folder had its allow-list.
 *
 * Said once per tab, for every way a tab opens (the + launcher, the Hosts tab,
 * a template, a snapshot, a duplicate), by watching the session list rather
 * than each of those paths.
 */

import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { sshFolderProblem } from "@/lib/sshStartupLine";
import type { TermSession } from "@/pages/terminals/session";

export function useRefusedFolderNotice(sessions: TermSession[]): void {
  const told = useRef(new Set<string>());
  useEffect(() => {
    const fresh = sessions.filter((s) => {
      if (s.type !== "ssh" || told.current.has(s.id)) return false;
      const folder = s.cwd?.trim();
      return !!folder && sshFolderProblem(folder) !== null;
    });
    if (fresh.length === 0) return;
    for (const s of fresh) told.current.add(s.id);
    const label = fresh[0].profileLabel;
    toast.warning(
      fresh.length === 1
        ? `${label ? `"${label}"` : "An SSH profile"} opened without its folder or startup command: its folder has characters a profile can't type on a host. Change the folder in Edit.`
        : `${fresh.length} SSH tabs opened without their profile's folder or startup command: the folder has characters a profile can't type on a host. Change it in Edit.`,
      // Kept until closed, like the restore warnings: it asks for a change,
      // and at the default four seconds it was gone before the tab had even
      // finished connecting.
      { duration: Infinity, closeButton: true },
    );
  }, [sessions]);
}

import { useCallback, useEffect, useMemo, useState } from "react";

import type { ShellProfile } from "@/lib/localShellProfiles";
import { HOSTS_CHANGED_EVENT, listHosts } from "@/lib/tauri/hosts";
import { isTerminalBg } from "@/lib/terminalTheme";
import type { TermSession } from "@/pages/terminals/session";

/**
 * Each tab's own terminal background: its profile's, else (for an SSH tab) its
 * host's, else none, which means the app theme's.
 *
 * Looked up live rather than copied into the tab when it opens, so a color set
 * on the Hosts tab reaches the panes already open. The hosts are read again
 * whenever the page is shown and whenever a host is saved; the profiles come in
 * from the page, which already re-reads them on show and after every save.
 * Until the first read lands, an SSH tab uses the copy of its host it was
 * opened with.
 */
export function useTerminalBackgrounds(
  visible: boolean,
  profiles: ShellProfile[] | null,
): (s: TermSession) => string | null {
  const [hostBgs, setHostBgs] = useState<Map<number, string | null> | null>(
    null,
  );

  const read = useCallback(() => {
    listHosts()
      .then((hosts) =>
        setHostBgs(new Map(hosts.map((h) => [h.id, h.terminal_bg] as const))),
      )
      // Only colors: a database that will not answer is said elsewhere, and
      // the panes keep whatever they were painting.
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (visible) read();
  }, [visible, read]);

  useEffect(() => {
    window.addEventListener(HOSTS_CHANGED_EVENT, read);
    return () => window.removeEventListener(HOSTS_CHANGED_EVENT, read);
  }, [read]);

  const profileBgs = useMemo(
    () => new Map((profiles ?? []).map((p) => [p.id, p.terminalBg] as const)),
    [profiles],
  );

  return useCallback(
    (s: TermSession) => {
      const own = s.profileId ? profileBgs.get(s.profileId) : undefined;
      if (isTerminalBg(own)) return own;
      if (s.type !== "ssh") return null;
      const host = hostBgs ? hostBgs.get(s.host.id) : s.host.terminal_bg;
      return isTerminalBg(host) ? host : null;
    },
    [profileBgs, hostBgs],
  );
}

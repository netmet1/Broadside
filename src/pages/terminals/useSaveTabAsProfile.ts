import { useCallback, useState, type RefObject } from "react";

import type { TerminalSearchHandle } from "@/components/TerminalView";
import { copyLabel, type ShellProfile } from "@/lib/localShellProfiles";
import { randomUnusedColor } from "@/lib/palette";
import { IS_MAC } from "@/lib/platform";
import { sessionLabel, type TermSession } from "./session";
import { localProfileFolder, readTabScreen } from "./tabScrape";

export type ProfileDraft = Omit<ShellProfile, "id">;

/** Whether a tab can become a profile. A serial console is a cable, not a
 * shell a profile can open. */
export function canSaveAsProfile(s: TermSession): boolean {
  return s.type === "ssh" || s.shell.kind !== "serial";
}

/**
 * The new profile a tab makes: its name, its shell or host, the folder and
 * last command read off its screen (see ./tabScrape), and a color no other
 * profile has. When the screen shows no folder or command, the ones the tab
 * was opened with stand in. `from` is the profile the tab was opened from,
 * when it is being duplicated: the copy keeps its background and is named
 * the way the launcher's Duplicate names one, `X (copy)`.
 */
function draftFromTab(
  s: TermSession,
  handle: TerminalSearchHandle | undefined,
  from: ShellProfile | null,
  profiles: ShellProfile[],
): ProfileDraft {
  const screen = handle?.readScreen();
  const read = screen ? readTabScreen(screen) : { cwd: "", lastCommand: "" };
  const folder =
    s.type === "ssh" ? read.cwd : localProfileFolder(read.cwd, !IS_MAC);
  return {
    label: from ? copyLabel(profiles, from.label) : sessionLabel(s),
    shellId: s.type === "ssh" ? `ssh:${s.host.id}` : s.shell.id,
    cwd: folder || s.cwd || "",
    startupCommand: read.lastCommand || s.startupCommand || "",
    color: randomUnusedColor(profiles.map((p) => p.color)),
    terminalBg: from?.terminalBg ?? "",
    wantedShell: "",
  };
}

/**
 * "Save as profile" on a tab's right-click menu. A tab that is already a
 * saved profile asks first, offering a duplicate, so the operator does not end
 * up with two profiles of the same name by accident.
 */
export function useSaveTabAsProfile({
  profiles,
  handles,
  openEditor,
}: {
  profiles: ShellProfile[];
  handles: RefObject<Map<string, TerminalSearchHandle>>;
  openEditor: (draft: ProfileDraft) => void;
}) {
  const [guard, setGuard] = useState<{
    session: TermSession;
    profile: ShellProfile;
  } | null>(null);

  const request = useCallback(
    (s: TermSession) => {
      // Only a profile that still exists: one deleted since the tab opened
      // is nothing to duplicate.
      const profile = s.profileId
        ? profiles.find((p) => p.id === s.profileId)
        : undefined;
      if (profile) {
        setGuard({ session: s, profile });
        return;
      }
      openEditor(draftFromTab(s, handles.current.get(s.id), null, profiles));
    },
    [profiles, handles, openEditor],
  );

  const duplicate = useCallback(() => {
    if (!guard) return;
    const { session, profile } = guard;
    setGuard(null);
    openEditor(
      draftFromTab(session, handles.current.get(session.id), profile, profiles),
    );
  }, [guard, handles, openEditor, profiles]);

  return {
    request,
    guardName: guard?.profile.label ?? null,
    duplicate,
    cancel: () => setGuard(null),
  };
}

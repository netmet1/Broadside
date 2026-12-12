import { useCallback, useState, type ReactNode } from "react";

import { ConfirmDestructiveDialog } from "@/components/ConfirmDestructiveDialog";
import { dismissWarning } from "@/lib/dismissedWarnings";
import { sshStartupLine } from "@/lib/sshStartupLine";
import { sshStartupHits, startupConfirmOn } from "@/lib/startupGuard";
import type { GuardHit } from "@/lib/tauri/broadcast";

type Pending = {
  command: string;
  hits: GuardHit[];
  hostLabels: string[];
  proceed: () => void;
};

/**
 * The typed-CONFIRM step for one SSH profile opened by a click, outside the
 * Terminals tab (Library > Profiles). The same check and dialog the + launcher
 * uses: a startup line that matches a destructive-command rule asks first, and
 * "Don't ask me again" turns the question off. A clicked profile is never held;
 * holding is for opens nobody is watching (see lib/startupGuard).
 *
 * Returns the function to call and the dialog to render.
 */
export function useStartupConfirm(): {
  confirmStartup: (
    cwd: string | undefined,
    startupCommand: string | undefined,
    hostLabels: string[],
    proceed: () => void,
  ) => void;
  startupConfirmDialog: ReactNode;
} {
  const [pending, setPending] = useState<Pending | null>(null);

  const confirmStartup = useCallback(
    (
      cwd: string | undefined,
      startupCommand: string | undefined,
      hostLabels: string[],
      proceed: () => void,
    ) => {
      if (!cwd && !startupCommand) {
        proceed();
        return;
      }
      void sshStartupHits(cwd, startupCommand).then((hits) => {
        if (hits.length === 0 || !startupConfirmOn()) proceed();
        else
          setPending({
            command: sshStartupLine(cwd, startupCommand),
            hits,
            hostLabels,
            proceed,
          });
      });
    },
    [],
  );

  const startupConfirmDialog = (
    <ConfirmDestructiveDialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) setPending(null);
      }}
      command={pending?.command ?? ""}
      hits={pending?.hits ?? []}
      hostLabels={pending?.hostLabels ?? []}
      onConfirmed={() => pending?.proceed()}
      onDontAskAgain={() => dismissWarning("ssh-startup-confirm")}
    />
  );

  return { confirmStartup, startupConfirmDialog };
}

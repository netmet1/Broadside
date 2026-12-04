import { useState } from "react";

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
import { setCloseGuardEnabled } from "@/lib/closeGuard";

/**
 * The question closing one connected tab asks (see lib/closeGuard).
 *
 * Cancel holds the keyboard when it opens (Radix's choice for an alert
 * dialog), so the clicks and the Enter that follow a stray x land on the
 * dialog and close nothing.
 */
export function CloseSessionDialog({
  label,
  onConfirm,
  onCancel,
  onClosed,
}: {
  /** The tab waiting on the answer, by its label; null keeps the dialog shut. */
  label: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  /** For `onCloseAutoFocus`: where the keyboard goes once the dialog has gone. */
  onClosed: (e: Event) => void;
}) {
  const [dontAsk, setDontAsk] = useState(false);
  // What the dialog names is the last tab it was opened for, kept while it
  // fades out after the answer has emptied `label`.
  const [shown, setShown] = useState(label);
  if (label !== null && label !== shown) setShown(label);
  // A fresh question starts unticked.
  const [wasOpen, setWasOpen] = useState(label !== null);
  if (wasOpen !== (label !== null)) {
    setWasOpen(label !== null);
    if (label !== null) setDontAsk(false);
  }

  return (
    <AlertDialog
      open={label !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <AlertDialogContent onCloseAutoFocus={onClosed}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-all">Close {shown}?</AlertDialogTitle>
          <AlertDialogDescription>
            This terminal is still connected. Closing the tab ends the session,
            and anything running in it stops.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-primary"
            checked={dontAsk}
            onChange={(e) => setDontAsk(e.target.checked)}
          />
          Don&apos;t ask me again
        </label>
        <p className="-mt-2 text-xs text-muted-foreground">
          Settings &gt; Performance &gt; &quot;Ask before closing a connected
          terminal&quot; turns it back on.
        </p>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              if (dontAsk) setCloseGuardEnabled(false);
              onConfirm();
            }}
          >
            Close tab
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

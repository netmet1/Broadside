import { useState } from "react";
import { TriangleAlertIcon } from "lucide-react";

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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { GuardHit } from "@/lib/tauri/broadcast";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  command: string;
  hits: GuardHit[];
  hostLabels: string[];
  onConfirmed: () => void;
  /** Offer a "Don't ask me again" box. Ticked when Run is pressed, this is
   * called before `onConfirmed`. Absent (Broadcast) means no box: that guard
   * cannot be silenced. */
  onDontAskAgain?: () => void;
};

/** Typed-CONFIRM gate for destructive broadcasts (D-014). */
export function ConfirmDestructiveDialog({
  open,
  onOpenChange,
  command,
  hits,
  hostLabels,
  onConfirmed,
  onDontAskAgain,
}: Props) {
  const [typed, setTyped] = useState("");
  const [dontAsk, setDontAsk] = useState(false);
  const armed = typed === "CONFIRM";

  // Clear the confirmation box as the dialog closes, so the next destructive
  // command does not arrive pre-armed. Adjusted during render rather than in an
  // effect: this is state derived from a prop, React's documented way to reset
  // it, and an effect would render the stale value once before correcting it.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setTyped("");
      setDontAsk(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-destructive">
            <TriangleAlertIcon className="h-5 w-5" />
            DESTRUCTIVE COMMAND
          </AlertDialogTitle>
          <AlertDialogDescription>
            This command matches{" "}
            {hits.length === 1 ? "a destructive rule" : "destructive rules"}{" "}
            and will run on{" "}
            <span className="font-semibold text-foreground">
              {hostLabels.length}{" "}
              {hostLabels.length === 1 ? "host" : "hosts"}
            </span>
            .
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-3 text-xs">
          <pre className="overflow-x-auto rounded-md bg-muted/40 p-3 font-mono whitespace-pre-wrap break-all">
            {command}
          </pre>
          <ul className="space-y-1">
            {hits.map((h) => (
              <li key={h.rule_id} className="flex items-start gap-2">
                <span className="mt-0.5 text-destructive">⚠</span>
                <span className="text-muted-foreground">{h.description}</span>
              </li>
            ))}
          </ul>
          <div className="break-words text-muted-foreground">
            Targets: {hostLabels.join(", ")}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirm-input" className="text-xs font-normal">
            Type <span className="font-mono font-semibold">CONFIRM</span> to
            enable Run (case-sensitive)
          </Label>
          <Input
            id="confirm-input"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
          />
        </div>

        {onDontAskAgain && (
          <div className="space-y-1">
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                className="accent-primary"
                checked={dontAsk}
                onChange={(e) => setDontAsk(e.target.checked)}
              />
              Don&apos;t ask me again
            </label>
            <p className="text-xs text-muted-foreground">
              Skips this for SSH profile startup commands. Turn it back on in
              Settings, under Security.
            </p>
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogAction
            variant="destructive"
            disabled={!armed}
            onClick={() => {
              onOpenChange(false);
              if (dontAsk) onDontAskAgain?.();
              onConfirmed();
            }}
          >
            Run
          </AlertDialogAction>
          <AlertDialogCancel autoFocus>Cancel</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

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

/** The question a tab opened from a saved profile asks before it becomes
 * another one. Open while `name` is set. */
export function SaveTabProfileGuard({
  name,
  onDuplicate,
  onCancel,
}: {
  name: string | null;
  onDuplicate: () => void;
  onCancel: () => void;
}) {
  return (
    <AlertDialog
      open={name !== null}
      onOpenChange={(o) => {
        if (!o) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            This tab is already the profile &quot;{name}&quot;
          </AlertDialogTitle>
          <AlertDialogDescription>
            It was opened from that saved profile. Duplicate makes a new
            profile from this tab, with its current folder and last command,
            and leaves &quot;{name}&quot; as it is.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onDuplicate}>Duplicate</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

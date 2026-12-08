import { DicesIcon } from "lucide-react";

import { randomUnusedColor } from "@/lib/palette";
import { useHint } from "@/lib/status";
import { cn } from "@/lib/utils";

/**
 * The dice beside a colour picker: picks a random colour that no other item of
 * the same kind already has. `used` is the other items' colours; `current` is
 * this one's, which a pick keeps well away from so each click looks new.
 */
export function RandomColorButton({
  used,
  current,
  onPick,
  what,
  others,
  className,
}: {
  used: string[];
  current: string;
  onPick: (color: string) => void;
  /** The item, as the hint names it: "host", "template". */
  what: string;
  /** The items it must not match, plural, when that is not just `what` + "s". */
  others?: string;
  className?: string;
}) {
  const hint = useHint();
  const text = `Give this ${what} a random colour that no ${others ?? `other ${what}`} uses`;
  return (
    <button
      type="button"
      onClick={() => onPick(randomUnusedColor(used, current))}
      aria-label={text}
      title={text}
      {...hint(text)}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-md border-2 border-dashed border-border text-muted-foreground hover:border-foreground hover:text-foreground",
        className ?? "h-7 w-7",
      )}
    >
      <DicesIcon className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

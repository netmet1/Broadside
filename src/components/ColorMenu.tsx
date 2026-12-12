import { ChevronDownIcon } from "lucide-react";

import { RandomColorButton } from "@/components/RandomColorButton";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PALETTE } from "@/lib/palette";
import { useHint } from "@/lib/status";
import { cn } from "@/lib/utils";

/**
 * A color button that opens the palette, None, any color from the system
 * picker, and the random-color dice. For a row that has no room for the
 * twelve swatches laid out (the snapshot editor on the Library).
 */
export function ColorMenu({
  color,
  onChange,
  used,
  what,
}: {
  /** `#rrggbb`, or empty for none. */
  color: string;
  onChange: (color: string) => void;
  /** The other items' colors, for the dice. */
  used: string[];
  /** The item, as the hints name it: "snapshot". */
  what: string;
}) {
  const hint = useHint();
  return (
    // Not modal: a modal menu eats the first click outside it, so the check
    // beside it took two clicks (one to close this, one to save).
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7"
          aria-label={`${what[0].toUpperCase()}${what.slice(1)} color`}
          {...hint(`The color dot this ${what} wears in the list`)}
        >
          <span
            className={cn(
              "h-3.5 w-3.5 rounded-full border border-border",
              !color && "border-dashed",
            )}
            style={color ? { backgroundColor: color } : undefined}
            aria-hidden="true"
          />
          <ChevronDownIcon className="-mr-1 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto p-2">
        <div className="grid grid-cols-6 gap-1.5">
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => onChange(c)}
              aria-label={`Pick color ${c}`}
              {...hint(`Give this ${what} the color ${c}`)}
              className={cn(
                "h-6 w-6 rounded-md border-2",
                color.toLowerCase() === c.toLowerCase()
                  ? "border-foreground"
                  : "border-transparent",
              )}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChange("")}
            {...hint(`No color: the ${what} shows a dashed outline in the list`)}
            className={cn(
              "flex h-6 items-center gap-1.5 rounded-md border-2 px-1.5 text-xs",
              color === "" ? "border-foreground" : "border-transparent",
            )}
          >
            <span
              className="h-3.5 w-3.5 rounded-full border border-dashed border-border"
              aria-hidden="true"
            />
            None
          </button>
          <span className="relative h-6 w-6 shrink-0">
            <span
              className="block h-full w-full rounded-md border-2 border-dashed border-border"
              style={color ? { backgroundColor: color } : undefined}
              aria-hidden="true"
            />
            <input
              type="color"
              value={color || "#3b82f6"}
              onChange={(e) => onChange(e.target.value)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              aria-label="Pick any color"
              title="Pick any color"
              {...hint("Open the system color picker for anything not in the twelve")}
            />
          </span>
          <RandomColorButton
            what={what}
            className="h-6 w-6"
            current={color}
            used={used}
            onPick={onChange}
          />
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

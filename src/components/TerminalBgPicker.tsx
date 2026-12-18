import { useEffect, useRef } from "react";

import { ansiFor, foregroundFor, isTerminalBg } from "@/lib/terminalTheme";

/**
 * Backgrounds offered as one click. Dark ones first, then light, each a hue
 * the tab colors also use, deep or pale enough that text on it reads at full
 * strength. Red and amber are first on purpose: "this one is production" is
 * what most people set a background for.
 */
export const TERMINAL_BG_PRESETS = [
  "#2b0b0e",
  "#2b1d05",
  "#0b2414",
  "#0a1f33",
  "#1f1233",
  "#1c1f24",
  "#fde8e8",
  "#fbf0d4",
  "#e4f3e8",
  "#e4edf9",
] as const;

type Props = {
  /** `#rrggbb`, or "" to follow. */
  value: string;
  onChange: (value: string) => void;
  /** What "follow" means here, as the button says it. */
  followLabel: string;
  /** The background "follow" gives, for its swatch and the preview. Null when
   * that is the app theme's own. */
  inherited: string | null;
  /** The native color popup opened, and closed again. A dialog uses these to
   * keep the click that dismisses it off its own buttons. */
  onPickerOpen?: () => void;
  onPickerClose?: () => void;
};

/**
 * The terminal background field, on the Hosts form and the profile dialog.
 * A "follow" button, the presets, any color from the native picker, and a
 * preview of a prompt and the program colors on the chosen background, because
 * the text and palette switch with its lightness and that is easier seen than
 * explained.
 */
export function TerminalBgPicker({
  value,
  onChange,
  followLabel,
  inherited,
  onPickerOpen,
  onPickerClose,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef(onPickerClose);
  useEffect(() => {
    closeRef.current = onPickerClose;
  }, [onPickerClose]);

  // `change` on a color input fires once, when the popup closes and commits.
  // React's onChange is the `input` event, which fires while it is still up.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const done = () => closeRef.current?.();
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  }, []);

  const effective = isTerminalBg(value) ? value : inherited;
  const swatch = (c: string, selected: boolean, label: string) => (
    <button
      key={c}
      type="button"
      onClick={() => onChange(c)}
      aria-label={label}
      title={label}
      // A ring outside the swatch, not its border: a dark border is lost
      // on a dark swatch, and half of these are dark.
      className={`h-7 w-7 rounded-md border border-border/60 ${
        selected
          ? "ring-2 ring-foreground ring-offset-2 ring-offset-background"
          : ""
      }`}
      style={{ backgroundColor: c }}
    />
  );

  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={followLabel}
          title={followLabel}
          className={`flex h-7 items-center gap-1.5 rounded-md border-2 px-2 text-xs ${
            value === "" ? "border-foreground" : "border-transparent"
          }`}
        >
          <span
            className="h-3.5 w-3.5 rounded-sm border border-border bg-[var(--terminal-bg)]"
            style={inherited ? { backgroundColor: inherited } : undefined}
            aria-hidden="true"
          />
          {followLabel}
        </button>
        {TERMINAL_BG_PRESETS.map((c) =>
          swatch(c, value.toLowerCase() === c, `Terminal background ${c}`),
        )}
        {/* The preview doubles as the button for the native picker, the same
            arrangement the tab color uses. */}
        <span className="relative h-7 w-7 shrink-0">
          <span
            className="block h-full w-full rounded-md border-2 border-dashed border-border"
            style={
              isTerminalBg(value) &&
              !TERMINAL_BG_PRESETS.includes(
                value.toLowerCase() as (typeof TERMINAL_BG_PRESETS)[number],
              )
                ? {
                    backgroundColor: value,
                    borderStyle: "solid",
                    borderColor: "var(--foreground)",
                  }
                : undefined
            }
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="color"
            value={effective ?? "#1c1f24"}
            onChange={(e) => onChange(e.target.value.toLowerCase())}
            onClick={() => onPickerOpen?.()}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            aria-label="Pick any terminal background"
            title="Pick any terminal background"
          />
        </span>
      </div>
      <BgPreview background={effective} />
    </div>
  );
}

/** A two-line sample of a terminal on this background: a prompt, then a few
 * words in the program colors that are hardest to read when they go wrong. */
function BgPreview({ background }: { background: string | null }) {
  // With no background of its own the pane follows the theme, whose colors
  // live in CSS variables; read through the same helpers the pane uses.
  const probe =
    background ??
    (getComputedStyle(document.documentElement)
      .getPropertyValue("--terminal-bg")
      .trim() ||
      "#0a0a0a");
  const bg = isTerminalBg(probe) ? probe : "#0a0a0a";
  const ansi = ansiFor(bg);
  const fg = foregroundFor(bg);
  return (
    <div
      className="rounded-md border border-border px-2 py-1.5 font-mono text-xs leading-5"
      style={{ backgroundColor: bg, color: fg }}
      aria-hidden="true"
    >
      <div>
        <span style={{ color: ansi.green }}>deploy@web-01</span>:
        <span style={{ color: ansi.blue }}>~/app</span>$ make test
      </div>
      <div>
        <span style={{ color: ansi.red }}>error</span>{" "}
        <span style={{ color: ansi.yellow }}>warning</span>{" "}
        <span style={{ color: ansi.cyan }}>info</span>{" "}
        <span style={{ color: ansi.magenta }}>debug</span>{" "}
        <span style={{ color: ansi.white }}>quiet</span>{" "}
        <span style={{ color: ansi.brightYellow }}>bright</span>
      </div>
    </div>
  );
}

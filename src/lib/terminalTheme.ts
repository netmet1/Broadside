/**
 * The colors an xterm pane paints with: the app theme's terminal variables,
 * optionally under a background of the pane's own (a host's or a profile's).
 *
 * Everything else follows from the background's lightness. A light background
 * gets dark text and {@link LIGHT_ANSI}, the 16 program colors tuned for paper;
 * a dark one gets light text and xterm's own palette, which was made for black.
 * The same rule decides both the themes and an override, so a dark red "prod"
 * background in the Light theme reads exactly as it would in Dark, and a pale
 * one in Dark is as legible as the Light theme itself.
 */

import type { ITheme } from "@xterm/xterm";

/** `#rrggbb` only: the shape the database holds a terminal background to. */
export function isTerminalBg(c: string | null | undefined): c is string {
  return typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c);
}

/** WCAG relative luminance of a `#rrggbb` color, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Light or dark, by which of black and white text reads better on it. The
 * crossover is a luminance of about 0.18, where the two contrasts are equal. */
export function bgTone(hex: string): "light" | "dark" {
  return luminance(hex) > 0.179 ? "light" : "dark";
}

/**
 * The 16 program colors on a light background.
 *
 * xterm's defaults were made for black: its yellow and white are near-white and
 * vanish on paper, and its bright greens and cyans are not much better. These
 * keep each hue but darken it until every normal color clears 4.7:1 and every
 * bright one 3.8:1 on the lightest light background Broadside paints. "White"
 * becomes a mid grey, which is what a light terminal has to do with it: output
 * a program paints white meant "the quiet color", not "invisible".
 */
export const LIGHT_ANSI = {
  black: "#24292f",
  red: "#c4161c",
  green: "#1a7531",
  yellow: "#8a5a00",
  blue: "#0b5cc4",
  magenta: "#8a3fc7",
  cyan: "#0f7380",
  white: "#5c6670",
  brightBlack: "#57606a",
  brightRed: "#d1242f",
  brightGreen: "#1f8a3d",
  brightYellow: "#9a6700",
  brightBlue: "#1f6fde",
  brightMagenta: "#9c52d9",
  brightCyan: "#16838f",
  brightWhite: "#6e7781",
} as const;

/** Text, cursor and Find colors for a background of the other tone from the
 * theme's own. The Light and Dark themes' values, so an override looks like a
 * tinted copy of one of them. */
const TONE_DEFAULTS = {
  light: {
    foreground: "#1f2328",
    searchMatch: "#ffe9a3",
    searchActive: "#ffc046",
    searchActiveBorder: "#b45309",
  },
  dark: {
    foreground: "#e5e5e5",
    searchMatch: "#4a3a00",
    searchActive: "#7a5f00",
    searchActiveBorder: "#fbbf24",
  },
} as const;

function cssVars() {
  const cs = getComputedStyle(document.documentElement);
  return (name: string, fallback: string) =>
    cs.getPropertyValue(name).trim() || fallback;
}

/** The theme's own terminal background, as a hex color when it is one. */
function themeBg(v: ReturnType<typeof cssVars>): string {
  return v("--terminal-bg", "#0a0a0a");
}

/** Which tone a pane is painting in, with or without its own background. */
function paneTone(
  v: ReturnType<typeof cssVars>,
  background: string | null | undefined,
): { tone: "light" | "dark"; sameAsTheme: boolean } {
  const base = themeBg(v);
  const baseTone = isTerminalBg(base) ? bgTone(base) : "dark";
  if (!isTerminalBg(background)) return { tone: baseTone, sameAsTheme: true };
  const tone = bgTone(background);
  return { tone, sameAsTheme: tone === baseTone };
}

/**
 * The xterm theme for a pane. `background` is the pane's own (`#rrggbb`), or
 * nothing to take the app theme's. Text keeps the theme's color while the
 * background is the theme's tone, and switches to the other tone's when it is
 * not, so it can never be dark on dark or light on light.
 */
export function readTerminalTheme(background?: string | null): ITheme {
  const v = cssVars();
  const { tone, sameAsTheme } = paneTone(v, background);
  const fg = sameAsTheme
    ? v("--terminal-fg", TONE_DEFAULTS[tone].foreground)
    : TONE_DEFAULTS[tone].foreground;
  const theme: ITheme = {
    background: isTerminalBg(background) ? background : themeBg(v),
    foreground: fg,
    cursor: sameAsTheme ? v("--terminal-cursor", fg) : fg,
    selectionBackground: v("--terminal-selection", "#3b82f680"),
  };
  // Every color must be named: xterm keeps an option it is not given, so a
  // pane moving from a light background to a dark one would hold on to the
  // light palette if the dark side simply left these out.
  return tone === "light" ? { ...theme, ...LIGHT_ANSI } : { ...theme, ...DARK_ANSI };
}

/**
 * xterm's own 16 colors, spelled out (see the note in readTerminalTheme).
 * Copied from xterm's defaults, which are what every dark pane has always
 * shown.
 */
const DARK_ANSI = {
  black: "#2e3436",
  red: "#cc0000",
  green: "#4e9a06",
  yellow: "#c4a000",
  blue: "#3465a4",
  magenta: "#75507b",
  cyan: "#06989a",
  white: "#d3d7cf",
  brightBlack: "#555753",
  brightRed: "#ef2929",
  brightGreen: "#8ae234",
  brightYellow: "#fce94f",
  brightBlue: "#729fcf",
  brightMagenta: "#ad7fa8",
  brightCyan: "#34e2e2",
  brightWhite: "#eeeeec",
} as const;

/** The program colors a pane on this background uses, for the form preview. */
export function ansiFor(background: string): typeof LIGHT_ANSI | typeof DARK_ANSI {
  return bgTone(background) === "light" ? LIGHT_ANSI : DARK_ANSI;
}

/** The text color a pane on this background uses, for the form preview. */
export function foregroundFor(background: string): string {
  const v = cssVars();
  const { tone, sameAsTheme } = paneTone(v, background);
  return sameAsTheme
    ? v("--terminal-fg", TONE_DEFAULTS[tone].foreground)
    : TONE_DEFAULTS[tone].foreground;
}

/**
 * How Find paints its matches, from the same theme-aware variables, or the
 * other tone's values when the pane's own background is not the theme's tone.
 *
 * These are opaque on purpose. xterm's DOM renderer applies a decoration by
 * overriding the cell's background color and drops the alpha channel doing it,
 * so a translucent value would be silently flattened against black.
 *
 * The overview-ruler colors are required by the addon's type but land nowhere:
 * the ruler is only built when the `overviewRuler` terminal option carries a
 * width, and nothing here sets one.
 */
export function readSearchDecorations(background?: string | null) {
  const v = cssVars();
  const { tone, sameAsTheme } = paneTone(v, background);
  const d = TONE_DEFAULTS[tone];
  const match = sameAsTheme ? v("--terminal-search-match", d.searchMatch) : d.searchMatch;
  const activeMatch = sameAsTheme
    ? v("--terminal-search-active", d.searchActive)
    : d.searchActive;
  return {
    matchBackground: match,
    matchOverviewRuler: match,
    activeMatchBackground: activeMatch,
    activeMatchBorder: sameAsTheme
      ? v("--terminal-search-active-border", d.searchActiveBorder)
      : d.searchActiveBorder,
    activeMatchColorOverviewRuler: activeMatch,
  };
}

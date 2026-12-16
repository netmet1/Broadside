// The app's themes. Each name is also the class next-themes puts on <html>,
// and index.css holds one block of color variables per name (":root" for
// light). Only "dark" is a dark theme: the rest are light, so Tailwind's
// `dark:` variant stays off for them.
export const THEMES = ["light", "light-contrast", "dark", "cream"] as const;

export type ThemeName = (typeof THEMES)[number];

/** The Settings picker, in the order it shows, with "system" last. */
export const THEME_CHOICES: { value: ThemeName | "system"; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "light-contrast", label: "Light contrast" },
  { value: "dark", label: "Dark" },
  { value: "cream", label: "Cream" },
  { value: "system", label: "System" },
];

/** Light or dark, for things that only know those two (Sonner toasts). Every
 * theme but "dark" is light, which also matches what an unknown name in
 * localStorage looks like: no class block of its own, so the light colors. */
export function themeTone(theme: string | undefined): "light" | "dark" {
  return theme === "dark" || theme === undefined ? "dark" : "light";
}

import { useMemo } from "react";

import type { LauncherSection } from "@/lib/launcherColumns";
import type { Host } from "@/lib/tauri/hosts";
import type { LocalShell } from "@/lib/tauri/local";
import type { ShellProfile } from "@/lib/localShellProfiles";
import type { Template } from "@/lib/tauri/templates";

/**
 * How wide each section of the "+" launcher would like to be, in px, so that
 * its longest name is shown whole. Read by useLauncherLayout, which shares the
 * room out between the columns (lib/launcherWidths).
 *
 * Measured with a canvas from the lists themselves rather than from the rows
 * on screen, so a rolled-up section or a filtered list still counts and the
 * menu's edge does not move while you type or roll a section up. The row
 * chrome around each name (padding, icons, the hover buttons) is written here
 * in rem, from the classes on each section's rows: change a row's padding or
 * buttons and change its number here.
 */

/** Room for a list's scrollbar, and a little slack for rounding. */
const SLACK_PX = 14;

/** Row chrome around the name, in rem, for each section's rows. */
const CHROME_REM = {
  // px-2 either side, a 0.875 icon, gap-2.
  shells: 0.5 + 0.875 + 0.5 + 0.5,
  // As the shells.
  hosts: 0.5 + 0.875 + 0.5 + 0.5,
  // pl-0.5, the grip (p-0.5 round a 0.875 icon), gap-1, the icon and gap-2
  // inside the button, three hover buttons each gap-1 + 1.125, pr-2.
  profiles: 0.125 + 1.125 + 0.25 + 0.875 + 0.5 + 3 * (0.25 + 1.125) + 0.5,
  // As the profiles, with a 0.625 dot for the icon, and gap-2 before the count.
  templates: 0.125 + 1.125 + 0.25 + 0.625 + 0.5 + 0.5 + 3 * (0.25 + 1.125) + 0.5,
} as const;

let canvas: HTMLCanvasElement | null = null;

/** A function that measures a string in the app's own font, at a size. */
function textMeasurer(): (text: string, sizePx: number) => number {
  canvas ??= document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";
  return (text, sizePx) => {
    if (!ctx || !text) return 0;
    ctx.font = `400 ${sizePx}px ${family}`;
    return ctx.measureText(text).width;
  };
}

export function useSectionNeeds(
  open: boolean,
  lists: {
    shells: LocalShell[];
    hosts: Host[];
    openHostIds: Set<number>;
    profiles: ShellProfile[];
    templates: Template[];
  },
): Partial<Record<LauncherSection, number>> {
  const { shells, hosts, openHostIds, profiles, templates } = lists;
  return useMemo(() => {
    if (!open) return {};
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const measure = textMeasurer();
    const sm = 0.875 * rem;
    const xs = 0.75 * rem;
    const longest = (widths: number[]) => (widths.length ? Math.max(...widths) : 0);
    const need = (chromeRem: number, text: number) =>
      text > 0 ? Math.ceil(chromeRem * rem + text + SLACK_PX) : 0;

    return {
      shells: need(
        CHROME_REM.shells,
        longest(shells.map((s) => measure(s.label, sm))),
      ),
      hosts: need(
        CHROME_REM.hosts,
        longest(
          hosts.map((h) =>
            Math.max(
              measure(h.label, sm) +
                (openHostIds.has(h.id) ? 0.375 * rem + measure("already open", 11) : 0),
              measure(`${h.username}@${h.hostname}:${h.port}`, 11),
            ),
          ),
        ),
      ),
      profiles: need(
        CHROME_REM.profiles,
        longest(profiles.map((p) => measure(p.label, sm))),
      ),
      templates: need(
        CHROME_REM.templates,
        longest(
          templates.map(
            (t) => measure(t.name, sm) + measure(String(t.items.length), xs),
          ),
        ),
      ),
    };
  }, [open, shells, hosts, openHostIds, profiles, templates]);
}

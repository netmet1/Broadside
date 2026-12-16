"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

import { useToastLift } from "@/lib/toastLift"
import { themeTone } from "@/lib/themes"

// Sonner's own default distance from the window edge.
const EDGE_OFFSET = 24

const Toaster = ({ ...props }: ToasterProps) => {
  // Sonner knows only light and dark; the resolved theme already has "system"
  // worked out, and the two extra light themes count as light.
  const { resolvedTheme } = useTheme()
  // Raised clear of anything a page has pinned to the bottom edge (the SFTP
  // transfer rail), never lower than the default.
  const lift = useToastLift()

  return (
    <Sonner
      theme={themeTone(resolvedTheme)}
      className="toaster group"
      offset={{ bottom: Math.max(EDGE_OFFSET, lift) }}
      icons={{
        success: (
          <CircleCheckIcon className="size-4" />
        ),
        info: (
          <InfoIcon className="size-4" />
        ),
        warning: (
          <TriangleAlertIcon className="size-4" />
        ),
        error: (
          <OctagonXIcon className="size-4" />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      // Color the text by outcome, so a toast reads at a glance without being
      // parsed: red went wrong, green worked, amber is a caveat, and anything
      // that is just telling you something stays the plain popover color. The
      // icons inherit it, since they are drawn with currentColor.
      toastOptions={{
        classNames: {
          toast: "cn-toast",
          error: "text-red-600! dark:text-red-400!",
          success: "text-emerald-600! dark:text-emerald-400!",
          warning: "text-amber-600! dark:text-amber-400!",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }

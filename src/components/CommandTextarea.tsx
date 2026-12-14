import { useLayoutEffect, useRef } from "react";

import { cn } from "@/lib/utils";

/** Tallest the box grows on its own, in lines; past this it scrolls (and the
 *  operator can still drag it taller with the corner handle). */
const MAX_AUTO_LINES = 8;

/**
 * A one-line command that wraps instead of scrolling sideways, so a long
 * command can be read whole. It grows with its text up to MAX_AUTO_LINES and
 * can be dragged taller. The value stays ONE line: Enter does not add a line
 * break and a pasted break becomes a space, because the command is typed into a
 * shell followed by a single Enter.
 */
export function CommandTextarea({
  id,
  value,
  onChange,
  placeholder,
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // The height the auto-fit last set, and whether the operator has since
  // dragged the box to another size (then it never shrinks below that).
  const autoHeight = useRef(0);
  const dragged = useRef(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const style = getComputedStyle(el);
    const line = parseFloat(style.lineHeight) || 20;
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const border =
      parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    // Border-box sizing: scrollHeight covers the padding, not the border.
    el.style.height = "auto";
    const fit = Math.min(
      el.scrollHeight + border,
      line * MAX_AUTO_LINES + padding + border,
    );
    const height = Math.max(fit, dragged.current);
    el.style.height = `${height}px`;
    autoHeight.current = height;
  }, [value]);

  return (
    <textarea
      ref={ref}
      id={id}
      rows={1}
      value={value}
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="off"
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value.replace(/\r\n|\r|\n/g, " "))}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
      onPointerUp={(e) => {
        const h = e.currentTarget.offsetHeight;
        if (Math.abs(h - autoHeight.current) > 1) {
          dragged.current = h;
          autoHeight.current = h;
        }
      }}
      className={cn(
        "min-h-8 w-full min-w-0 resize-y rounded-lg border border-input bg-transparent px-2.5 py-1 text-base break-all transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30",
        className,
      )}
    />
  );
}

import {
  createContext,
  useCallback,
  useContext,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

/** What a row asks of the launcher's details card (LauncherDetailCard). */
export type CardApi = {
  enter: (key: string, row: HTMLElement, render: () => ReactNode) => void;
  leave: () => void;
  hide: () => void;
};

export const CardContext = createContext<CardApi | null>(null);

/**
 * The props that give a row its card: spread onto the row's outer element.
 * `render` is called when the card shows, so it reads the row's current data.
 * Keyboard focus shows it too, but only focus from the keyboard: a click also
 * focuses the row, and the click is already acting on it.
 */
export function useDetailCard() {
  const api = useContext(CardContext);
  return useCallback(
    (key: string, render: () => ReactNode) =>
      api
        ? {
            onPointerEnter: (e: PointerEvent<HTMLElement>) => {
              // A pen or a finger has no hover to rest on.
              if (e.pointerType === "mouse") api.enter(key, e.currentTarget, render);
            },
            onPointerLeave: () => api.leave(),
            onFocus: (e: FocusEvent<HTMLElement>) => {
              if (e.target.matches(":focus-visible")) {
                api.enter(key, e.currentTarget, render);
              }
            },
            onBlur: () => api.leave(),
          }
        : {},
    [api],
  );
}

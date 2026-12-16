import { useEffect, useState } from "react";

/**
 * Advanced search in the Terminals "+" launcher's filter boxes.
 *
 * **Off, the default:** a row stays when every word typed is in its name, the
 * text you can see. **On:** the details count too (a profile's folder and
 * startup command, a host's address, tag and notes, what a template opens),
 * which is what the filter always did before this setting.
 *
 * One setting for every section, kept per machine in localStorage with the
 * rest of the launcher's layout. It is flipped from the button in any filter
 * box and from Settings > Appearance; both send {@link ADVANCED_SEARCH_EVENT},
 * so every open box and the Settings tick box follow at once.
 */
const KEY = "launcher-advanced-search";

/** Sent whenever the setting is written. */
export const ADVANCED_SEARCH_EVENT = "launcher-advanced-search-changed";

export function loadAdvancedSearch(): boolean {
  try {
    return localStorage.getItem(KEY) === "true";
  } catch {
    return false;
  }
}

export function setAdvancedSearch(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, "true");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage refused (private mode, quota): the setting lasts for this
    // session only, which is all the event below needs.
  }
  window.dispatchEvent(new CustomEvent(ADVANCED_SEARCH_EVENT, { detail: on }));
}

/** The setting as state, kept in step wherever it is changed. */
export function useAdvancedSearch(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(loadAdvancedSearch);
  useEffect(() => {
    const read = (e: Event) =>
      setOn(
        e instanceof CustomEvent && typeof e.detail === "boolean"
          ? e.detail
          : loadAdvancedSearch(),
      );
    window.addEventListener(ADVANCED_SEARCH_EVENT, read);
    return () => window.removeEventListener(ADVANCED_SEARCH_EVENT, read);
  }, []);
  return [on, setAdvancedSearch];
}

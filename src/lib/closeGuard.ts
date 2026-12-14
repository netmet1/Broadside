// Ask before closing one terminal tab whose shell is still connected.
//
// The closes that already asked before this existed (Close all, Close all
// workspaces, closing a workspace with tabs in it, Close others on two or more,
// and the bulk entries past "Ask before acting on more than") always ask and
// are not covered here. This is for the ones that did not: a tab's x, the grid
// tile's x, the tab menu's Close tab, and Close others when it closes just one.
// Clicking an x a few times in a row used to close a tab per click, because the
// next tab slides under the pointer.
//
// A UI preference of this computer (localStorage), like the exit guard. On by
// default: absent reads as on, only an explicit "0" turns it off. The dialog's
// "Don't ask me again" box and the Settings tick box both write it, and both
// are mounted at once, so a change is announced on the window as well.
export const CLOSE_GUARD_KEY = "close-guard-connected";
export const CLOSE_GUARD_EVENT = "broadside:close-guard";

/** Whether closing a connected tab asks first. Read live at the click. */
export function isCloseGuardEnabled(): boolean {
  try {
    return localStorage.getItem(CLOSE_GUARD_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setCloseGuardEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(CLOSE_GUARD_KEY, enabled ? "1" : "0");
  } catch {
    // Storage refused: the choice does not stick, and an unreadable key reads
    // as on, so this fails towards asking.
  }
  window.dispatchEvent(new Event(CLOSE_GUARD_EVENT));
}

/** For `useSyncExternalStore`: Settings follows a tick in the dialog live. */
export function subscribeCloseGuard(onChange: () => void): () => void {
  window.addEventListener(CLOSE_GUARD_EVENT, onChange);
  return () => window.removeEventListener(CLOSE_GUARD_EVENT, onChange);
}

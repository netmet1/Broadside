// View > Lock grid: no tile edge, corner or line between tiles can be dragged,
// in any workspace, so a stray press cannot knock the arrangement out of
// place. Only the handles go; the layout itself is untouched.
//
// A UI preference of this computer (localStorage), off by default. Kept here
// rather than in the grid's own hook because the status bar shows a lock while
// it is on, and the status bar is not on the Terminals page: both read the
// same value and follow a change live through the window event.
export const GRID_LOCK_KEY = "terminal-grid-lock";
export const GRID_LOCK_EVENT = "broadside:grid-lock";

export function isGridLocked(): boolean {
  try {
    return localStorage.getItem(GRID_LOCK_KEY) === "1";
  } catch {
    return false;
  }
}

export function setGridLocked(locked: boolean): void {
  try {
    localStorage.setItem(GRID_LOCK_KEY, locked ? "1" : "0");
  } catch {
    // Not remembered past this run; the event below still applies it now.
  }
  window.dispatchEvent(new Event(GRID_LOCK_EVENT));
}

/** Whether a grid is on screen: the Terminals page, showing, in Grid. The
 * status bar's lock is about the grid in front of you, so it is not shown
 * over Hosts or Settings, or in Tabs. Set by the Terminals page. */
let gridShown = false;

export function setGridShown(shown: boolean): void {
  if (gridShown === shown) return;
  gridShown = shown;
  window.dispatchEvent(new Event(GRID_LOCK_EVENT));
}

/** Locked, with a grid on screen to be locked: what the status bar shows. */
export function isGridLockShowing(): boolean {
  return gridShown && isGridLocked();
}

/** For `useSyncExternalStore`. */
export function subscribeGridLock(onChange: () => void): () => void {
  window.addEventListener(GRID_LOCK_EVENT, onChange);
  return () => window.removeEventListener(GRID_LOCK_EVENT, onChange);
}

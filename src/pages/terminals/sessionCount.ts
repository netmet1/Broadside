/**
 * The session count at the right-hand end of the status bar on Terminals.
 *
 * - Everything in one workspace: `17 sessions open`, or `16/17 sessions
 *   connected` when one is down. The slash only appears when something is
 *   down, so the ordinary case reads as a plain count.
 * - Other workspaces holding sessions too: `2 of 17 sessions open`, where 17
 *   is the number beside Terminals in the left rail. A count of the workspace
 *   on screen alone read as the rail being wrong. With one of these two down:
 *   `1/2 connected · 2 of 17 sessions open`, so the "of 17" part stays where
 *   it was.
 *
 * `here` is the workspace on screen, `live` how many of those are up, `total`
 * every session in every workspace.
 */
export function describeSessionCount(
  here: number,
  live: number,
  total: number,
): string {
  if (here === total) {
    return live === here
      ? `${here} ${here === 1 ? "session" : "sessions"} open`
      : `${live}/${here} sessions connected`;
  }
  const down = live === here ? "" : `${live}/${here} connected · `;
  return `${down}${here} of ${total} sessions open`;
}

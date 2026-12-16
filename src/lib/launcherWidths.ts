/**
 * How wide each column of the Terminals "+" launcher is drawn. Pure, so the
 * arithmetic can be checked in plain Node (scripts/terminals-test); the
 * measuring is in pages/terminals/useLauncherWidths.
 *
 * **A column is as wide as its longest name needs,** so a profile called
 * "this is a long profile name" is shown whole rather than cut to "this is a
 * long pro...". It is never narrower than the fixed width it always had.
 *
 * **The whole menu stops at three quarters of the window** (and at the room it
 * has to the left of the "+"). It only grows past its fixed widths when a name
 * does not fit, and only as far as that name needs; a name too long even for
 * three quarters is cut with "..." as before. Half the window was tried first
 * and was not enough: two columns each with one long name, on a window 1600
 * wide, still cut both.
 *
 * **What a column needs comes from the lists, not from what is on screen.** A
 * rolled-up section and a filtered list still count, so rolling a section up
 * or typing in a filter never moves the menu's edge under the pointer.
 */

/** The most of the app window the whole menu may take, however long a name. */
export const MAX_WINDOW_SHARE = 0.75;

/**
 * The width of each column, given what each needs, the width it never goes
 * below, and how much room the columns may take between them.
 *
 * When there is not room for every column to have what it needs, the room
 * left over after the base widths is shared out evenly: a column that needs
 * less than its share takes what it needs, and what it leaves goes to the
 * others. So one long name does not starve a column of short ones, and a
 * column of short ones does not hold room it will not use.
 */
export function shareWidths(
  needs: readonly number[],
  base: number,
  budget: number,
): number[] {
  const extra = needs.map((n) => Math.max(0, n - base));
  let spare = budget - base * needs.length;
  const widths = needs.map(() => base);
  if (spare <= 0) return widths;
  // Smallest wants first: each takes what it asks for or an even share of
  // what is left, whichever is less.
  const order = extra
    .map((want, i) => ({ want, i }))
    .sort((a, b) => a.want - b.want);
  let left = order.length;
  for (const { want, i } of order) {
    const take = Math.min(want, spare / left);
    widths[i] = base + take;
    spare -= take;
    left -= 1;
  }
  return widths.map((w) => Math.floor(w));
}

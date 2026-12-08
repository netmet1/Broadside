/**
 * A launcher section's floor: its header and up to three rows (a row is 2rem).
 * Every section in the menu's column shrinks by the same share when the menu
 * is too tall, so with one row as the floor a five-profile list showed about
 * two rows under a long host list. Three keeps a short list readable and lets
 * the long one give up the height.
 */
export function sectionFloor(oneRowRem: number, rows: number) {
  const extra = Math.max(0, Math.min(rows, 3) - 1);
  return { minHeight: `${oneRowRem + extra * 2}rem` };
}

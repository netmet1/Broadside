export const PALETTE = [
  "#ef4444", "#f97316", "#f59e0b", "#eab308",
  "#84cc16", "#22c55e", "#14b8a6", "#06b6d4",
  "#3b82f6", "#6366f1", "#a855f7", "#ec4899",
];

function hslToHex(h: number, s: number, l: number): string {
  const sn = s / 100;
  const ln = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n: number) =>
    ln - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

/** Random hue in the palette's vibrance range (D-051 exhaustion fallback). */
function randomVibrantColor(): string {
  const h = Math.floor(Math.random() * 360);
  const s = 60 + Math.floor(Math.random() * 21); // 60–80
  const l = 45 + Math.floor(Math.random() * 21); // 45–65
  return hslToHex(h, s, l);
}

/**
 * Color for an auto-assignment: first unused palette hue or, once every
 * palette hue is in use, a random vibrant color not already taken. Auto
 * never duplicates an in-use color; explicit user picks may (D-051).
 */
export function nextColor(usedColors: string[]): string {
  const used = new Set(usedColors.map((c) => c.toLowerCase()));
  const free = PALETTE.find((c) => !used.has(c.toLowerCase()));
  if (free) return free;
  for (;;) {
    const candidate = randomVibrantColor();
    if (!used.has(candidate)) return candidate;
  }
}

/** Perceptual-ish distance between two `#rrggbb` colours ("redmean"). */
function colorDistance(a: string, b: string): number {
  const p = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [r1, g1, b1] = p(a);
  const [r2, g2, b2] = p(b);
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(
    (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db,
  );
}

/** Long or short hex to lower-case `#rrggbb`, or null for anything else. */
function normalHex(c: string): string | null {
  const t = c.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  if (/^#[0-9a-f]{3}$/.test(t)) return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`;
  return null;
}

/** How far a pick must sit from the item's current colour, in
 * [`colorDistance`] units (about 765 at most): far enough that a second click
 * reads as a different colour, not a shade of the last one. */
const FAR_FROM_CURRENT = 220;

/**
 * The random-colour button's pick: a vibrant colour that no colour in `used`
 * matches, and that is not `current`, the item's own colour.
 *
 * Of a batch of random candidates it keeps those reasonably far from every
 * colour in use (at least half the best distance on offer) and well away from
 * `current`, then picks one of them at random. Always taking the single
 * farthest one sent every click into the same free gap of the hue wheel, so a
 * second click looked like the first.
 */
export function randomUnusedColor(used: string[], current = ""): string {
  const taken = used.map(normalHex).filter((c): c is string => c !== null);
  const cur = normalHex(current);
  const avoid = new Set(cur ? [...taken, cur] : taken);
  const scored: { c: string; d: number; fromCur: number }[] = [];
  for (let i = 0; i < 96; i++) {
    const c = randomVibrantColor();
    if (avoid.has(c)) continue;
    scored.push({
      c,
      d: taken.length ? Math.min(...taken.map((t) => colorDistance(c, t))) : 765,
      fromCur: cur ? colorDistance(c, cur) : 765,
    });
  }
  if (scored.length > 0) {
    const best = Math.max(...scored.map((x) => x.d));
    const clear = scored.filter((x) => x.d >= best / 2);
    const fresh = clear.filter((x) => x.fromCur >= FAR_FROM_CURRENT);
    const pool = fresh.length > 0 ? fresh : clear;
    return pool[Math.floor(Math.random() * pool.length)].c;
  }
  // Every candidate was taken, which takes thousands of colours in use.
  for (;;) {
    const c = randomVibrantColor();
    if (!avoid.has(c)) return c;
  }
}

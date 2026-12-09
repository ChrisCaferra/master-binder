/* Master Binder scanner: settings for finding a Pokémon card's edges with Scanic, and a check that a shape is card-like. */
export const CARD_OPTS = { maxProcessingDimension: 480, minDetectionConfidence: 0.45 };
const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// a card is 63 x 88 mm (1.40 long side to short side); allow for tilt, and for a card at least a tenth of the picture
export function cardLike(c, w, h) {
  if (!c) return false;
  const { topLeft: a, topRight: b, bottomRight: e, bottomLeft: f } = c;
  const top = d(a, b), bot = d(f, e), left = d(a, f), right = d(b, e);
  const long = Math.max(left + right, top + bot) / 2, short = Math.min(left + right, top + bot) / 2;
  const area = Math.abs((a.x * b.y - b.x * a.y) + (b.x * e.y - e.x * b.y) + (e.x * f.y - f.x * e.y) + (f.x * a.y - a.x * f.y)) / 2;
  const ratio = long / short;
  return ratio > 1.15 && ratio < 1.75 && area > 0.06 * w * h && Math.min(top, bot) / Math.max(top, bot) > 0.6 && Math.min(left, right) / Math.max(left, right) > 0.6;
}
// the four ways a card can sit in a found shape: upright, upside down, and on either side when the shape is wider than tall
export function orientations(c) {
  const p = [c.topLeft, c.topRight, c.bottomRight, c.bottomLeft];
  const wide = d(p[0], p[1]) + d(p[3], p[2]) > d(p[0], p[3]) + d(p[1], p[2]);
  return (wide ? [1, 3] : [0, 2]).map(s => ({ topLeft: p[s % 4], topRight: p[(s + 1) % 4], bottomRight: p[(s + 2) % 4], bottomLeft: p[(s + 3) % 4] }));
}

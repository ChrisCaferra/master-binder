/* Master Binder scanner: from a photo to the most likely cards. Finds card-shaped outlines, flattens each one both
   ways up, fingerprints it and looks it up; the outline whose best match is strongest wins. */
import { findCards, orientations, warp } from './detect.js';
import { fingerprint, search } from './print.js';
export { findCards, warp };
// rgba/w/h: the photo. index: from makeIndex. Returns { corners, hits: [{ i, score }], found } (found: false when no outline was seen and the middle of the photo was used)
export function identify(rgba, w, h, index, { quads = 6, k = 30, outlines } = {}) {
  const tries = (outlines || findCards(rgba, w, h, { max: quads })).flatMap(q => orientations(q.corners));
  let found = tries.length > 0;
  if (!found) { // nothing card-shaped: assume the card fills the middle of the picture
    let cw = w * 0.9, ch = cw * 88 / 63; if (ch > h * 0.9) { ch = h * 0.9; cw = ch * 63 / 88; }
    const x0 = (w - cw) / 2, y0 = (h - ch) / 2;
    tries.push({ topLeft: { x: x0, y: y0 }, topRight: { x: x0 + cw, y: y0 }, bottomRight: { x: x0 + cw, y: y0 + ch }, bottomLeft: { x: x0, y: y0 + ch } });
  }
  let best = null;
  for (const c of tries) {
    const f = warp(rgba, w, h, c, 252, 352), hits = search(index, fingerprint(f.data, f.width, f.height), k);
    if (!best || hits[0].score > best.hits[0].score) best = { corners: c, hits, found };
  }
  return best;
}

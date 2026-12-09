// End-to-end scanner test on out/e2e photos: find the card's edges (Scanic), flatten it, fingerprint it, look it up.
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { Canvas, ImageData as ID } from '@napi-rs/canvas';
globalThis.OffscreenCanvas = class extends Canvas {}; globalThis.ImageData = ID;
const { scanDocument, extractDocument } = await import('../../scan/scanic.js');
import { fingerprint, makeIndex, search } from '../../scan/print.js';
import { CARD_OPTS, cardLike } from '../../scan/detect.js';
const truth = JSON.parse(await readFile('out/e2e/truth.json', 'utf8'));
const idx = JSON.parse(await readFile('scan/cards.json', 'utf8')), ids = idx.sets.flatMap(([sid, , , cs]) => cs.map(c => c[3] || `${sid}-${c[0]}`));
const index = makeIndex(new Int8Array(await readFile('scan/index.bin')));
const r = { found: 0, top1: 0, top5: 0, top20: 0, centreTop1: 0, ms: 0, err: [] };
for (const t of truth) {
  const { data, info } = await sharp(`out/e2e/${t.file}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const img = new ImageData(new Uint8ClampedArray(data), info.width, info.height);
  const t0 = performance.now();
  const d = await scanDocument(img, CARD_OPTS);
  let flat = null;
  if (d.success && cardLike(d.corners, info.width, info.height)) {
    r.found++; const tc = t.corners, dc = [d.corners.topLeft, d.corners.topRight, d.corners.bottomRight, d.corners.bottomLeft];
    // corner error as % of card height, matching corners in either order (a card upside down is fine)
    r.err.push(Math.min(...[0, 1, 2, 3].map(s => Math.max(...dc.map((p, i) => Math.hypot(p.x - tc[(i + s) % 4][0], p.y - tc[(i + s) % 4][1]))))) / Math.hypot(tc[0][0] - tc[3][0], tc[0][1] - tc[3][1]) * 100);
    const e = await extractDocument(img, d.corners, { output: 'imagedata' }); flat = e.output;
  }
  const fpOf = im => fingerprint(im.data, im.width, im.height);
  let hits = flat ? search(index, fpOf(flat), 20) : [];
  r.ms += performance.now() - t0;
  const rank = hits.findIndex(h => ids[h.i] === t.id);
  if (rank === 0) r.top1++; if (rank >= 0 && rank < 5) r.top5++; if (rank >= 0) r.top20++;
}
const n = truth.length, p = v => (v / n * 100).toFixed(1) + '%';
r.err.sort((a, b) => a - b);
console.log(`${n} photos: card found ${p(r.found)}, right card first ${p(r.top1)}, in top 5 ${p(r.top5)}, in top 20 ${p(r.top20)}`);
console.log(`corner error (% of card height): median ${r.err[r.err.length >> 1]?.toFixed(1)}, 90th pct ${r.err[Math.floor(r.err.length * .9)]?.toFixed(1)}; ${(r.ms / n).toFixed(0)} ms a photo`);

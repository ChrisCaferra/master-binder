// End-to-end scanner test on out/e2e photos (made by photos.py): find the card, flatten it, fingerprint it, look it up.
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { makeIndex } from '../../scan/print.js';
import { identify } from '../../scan/identify.js';
const truth = JSON.parse(await readFile('out/e2e/truth.json', 'utf8'));
const idx = JSON.parse(await readFile('scan/cards.json', 'utf8')), ids = idx.cards ? idx.cards.map(c => c[0]) : idx.sets.flatMap(([sid, , , cs]) => cs.map(c => c[3] || `${sid}-${c[0]}`));
const index = makeIndex(new Int8Array(await readFile('scan/index.bin')));
let top1 = 0, top5 = 0, found = 0, ms = 0, confident = 0, confidentRight = 0; const scores = [];
for (const t of truth) {
  const { data, info } = await sharp(`out/e2e/${t.file}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const t0 = performance.now(); const r = identify(data, info.width, info.height, index); ms += performance.now() - t0;
  const rank = r.hits.findIndex(h => ids[h.i] === t.id);
  if (r.found) found++; if (rank === 0) top1++; if (rank >= 0 && rank < 5) top5++;
  if (r.hits[0].score >= 0.85) { confident++; if (rank === 0) confidentRight++; }
}
const n = truth.length, p = v => (v / n * 100).toFixed(1) + '%';
console.log(`${n} photos: card outline found ${p(found)}, right card first ${p(top1)}, in top 5 ${p(top5)}; ${(ms / n).toFixed(0)} ms a photo`);
console.log(`sure matches (score 0.85+): ${p(confident)} of photos, ${(confidentRight / Math.max(1, confident) * 100).toFixed(1)}% of them right`);

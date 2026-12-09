// Scanner index for Master Binder. Runs in GitHub Actions (see .github/workflows/scan-index.yml).
// Downloads the small picture of every English card (TCG Pocket left out) and saves each card's fingerprint (scan/print.js):
//   scan/index.bin   fingerprints back to back, 186 bytes each, in the order of scan/cards.json
//   scan/cards.json  { built, sets: [[set id, set name, picture base, [[number, name, picture or 0 if <base>/<number>, card id or 0 if <set id>-<number>], ...]], ...] }
//                    cards in index order: set by set
// Needs: npm i sharp (to read webp/png/jpg). KEEP=1 also keeps the pictures in out/scan for tests.
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { fingerprint, DIM } from '../scan/print.js';
const API = 'https://api.tcgdex.net/v2/en', KEEP = process.env.KEEP === '1';
globalThis.window = globalThis; eval(await readFile(new URL('../card-images.js', import.meta.url), 'utf8')); // fallback pictures, same as the app
async function get(url, as = 'json', tries = 4) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': 'master-binder-scan-index' } }); if (r.ok) return as === 'json' ? r.json() : Buffer.from(await r.arrayBuffer()); if (r.status === 404) return null; } catch {}
    await new Promise(res => setTimeout(res, 1000 * (i + 1)));
  }
  return null;
}
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } })); }
await mkdir('scan', { recursive: true }); if (KEEP) await mkdir('out/scan/img', { recursive: true });
const pocket = new Set(((await get(`${API}/series/tcgp`))?.sets || []).map(s => s.id));
const sets = (await get(`${API}/sets`)).filter(s => !pocket.has(s.id));
const cards = [], setInfo = {};
await pool(sets, 6, async s => {
  const full = await get(`${API}/sets/${encodeURIComponent(s.id)}`); if (!full) return;
  const base = full.cards?.find(c => c.image)?.image?.replace(/\/[^/]+$/, '') || '';
  setInfo[s.id] = [full.name, base]; CardImages.patch(full);
  for (const c of full.cards || []) if (c.image) cards.push({ id: c.id, localId: c.localId, name: c.name, set: s.id, image: c.image });
});
let done = 0, failed = 0;
await pool(cards, 12, async c => {
  const url = CardImages.url(c.image, 'low');
  const b = await get(url, 'buf'); if (!b) { failed++; return; }
  try {
    const { data, info } = await sharp(b).removeAlpha().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    c.fp = fingerprint(data, info.width, info.height);
    if (KEEP) { c.file = c.id.replace(/[^A-Za-z0-9._-]/g, '_') + '.png'; await sharp(b).png().toFile(`out/scan/img/${c.file}`); }
  } catch { failed++; return; }
  if (++done % 2000 === 0) console.log(done, 'cards');
});
// stable order (sets as listed, then card number) so a re-run only changes what changed
const so = new Map(sets.map((s, i) => [s.id, i]));
const ok = cards.filter(c => c.fp).sort((a, b) => so.get(a.set) - so.get(b.set) || String(a.localId).localeCompare(String(b.localId), 'en', { numeric: true }) || a.id.localeCompare(b.id));
const bin = new Int8Array(ok.length * DIM); ok.forEach((c, i) => bin.set(c.fp, i * DIM));
await writeFile('scan/index.bin', bin);
const groups = [];
for (const c of ok) {
  let g = groups[groups.length - 1]; if (!g || g[0] !== c.set) groups.push(g = [c.set, setInfo[c.set][0], setInfo[c.set][1], []]);
  g[3].push([c.localId, c.name, c.image === `${g[2]}/${c.localId}` ? 0 : c.image, c.id === `${c.set}-${c.localId}` ? 0 : c.id]);
}
await writeFile('scan/cards.json', JSON.stringify({ built: new Date().toISOString().slice(0, 10), sets: groups }));
if (KEEP) await writeFile('out/scan/cards.json', JSON.stringify(ok.map(c => ({ id: c.id, localId: c.localId, name: c.name, set: c.set, file: c.file }))));
console.log(`${ok.length} cards in the index (${(bin.length / 1e6).toFixed(1)} MB), ${failed} pictures failed`);

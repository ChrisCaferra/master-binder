// Scanner data: downloads the small picture of every English card (TCG Pocket left out), for building the scan index.
// Writes out/scan/cards.json ([{id, localId, name, set, file}]) and out/scan/img/<file>. No npm packages.
import { mkdir, writeFile, readFile } from 'node:fs/promises';
const API = 'https://api.tcgdex.net/v2/en', OUT = 'out/scan';
globalThis.window = globalThis; eval(await readFile(new URL('../card-images.js', import.meta.url), 'utf8')); // fallback pictures, same as the app
async function get(url, as = 'json', tries = 4) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': 'master-binder-scan-index' } }); if (r.ok) return as === 'json' ? r.json() : Buffer.from(await r.arrayBuffer()); if (r.status === 404) return null; } catch {}
    await new Promise(res => setTimeout(res, 1000 * (i + 1)));
  }
  return null;
}
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } })); }
await mkdir(OUT + '/img', { recursive: true });
const pocket = new Set(((await get(`${API}/series/tcgp`))?.sets || []).map(s => s.id));
const sets = (await get(`${API}/sets`)).filter(s => !pocket.has(s.id));
const cards = [];
await pool(sets, 6, async s => { const full = await get(`${API}/sets/${encodeURIComponent(s.id)}`); if (!full) return; CardImages.patch(full); for (const c of full.cards || []) cards.push({ id: c.id, localId: c.localId, name: c.name, set: s.id, image: c.image || '' }); });
console.log(sets.length, 'sets,', cards.length, 'cards,', cards.filter(c => !c.image).length, 'with no picture');
let done = 0, failed = 0;
await pool(cards.filter(c => c.image), 12, async c => {
  const url = CardImages.url(c.image, 'low'), ext = url.match(/\.(webp|png|jpg)$/)?.[1] || 'img';
  const b = await get(url, 'buf'); if (!b) { failed++; return; }
  c.file = c.id.replace(/[^A-Za-z0-9._-]/g, '_') + '.' + ext; await writeFile(`${OUT}/img/${c.file}`, b);
  if (++done % 1000 === 0) console.log(done, 'pictures');
});
await writeFile(`${OUT}/cards.json`, JSON.stringify(cards.filter(c => c.file)));
console.log(done, 'pictures saved,', failed, 'failed');

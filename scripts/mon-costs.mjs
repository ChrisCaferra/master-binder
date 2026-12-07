// one-off: what does it cost to collect every card of each Gen 1-2 Pokémon (market prices)
import fs from 'fs';
const B = 'https://api.tcgdex.net/v2/en/';
const get = async (u, tries = 4) => { for (let i = 0; ; i++) { try { const r = await fetch(B + u); if (r.status === 404) return null; if (!r.ok) throw new Error(r.status); return await r.json(); } catch (e) { if (i >= tries) return null; await new Promise(r => setTimeout(r, 800 * (i + 1))); } } };
const pool = async (items, n, fn) => { let i = 0; const out = []; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; };
const fx = await fetch('https://api.frankfurter.dev/v1/latest?base=USD&symbols=AUD,EUR').then(r => r.json()).catch(() => ({ rates: { AUD: 1.52, EUR: 0.86 } }));
const AUD = fx.rates.AUD, EUR = fx.rates.EUR;
const names = JSON.parse(fs.readFileSync('pokedex.json', 'utf8'));
const tcgp = await get('series/tcgp'); const hide = new Set((tcgp?.sets || []).map(s => s.id));
const N = 251;
const mons = await pool(Array.from({ length: N }, (_, i) => i + 1), 12, n => get('dex-ids/' + n));
const ids = [...new Set(mons.flatMap(m => (m?.cards || []).map(c => c.id)))];
const setIdOf = c => c.localId && c.id.endsWith('-' + c.localId) ? c.id.slice(0, -(c.localId.length + 1)) : c.id.replace(/-[^-]+$/, '');
console.log('cards to fetch', ids.length);
const det = {}; let done = 0;
await pool(ids, 16, async id => { det[id] = await get('cards/' + encodeURIComponent(id)); if (++done % 1000 === 0) console.log(done); });
const priceOf = d => {
  // USD per version from TCGplayer; Cardmarket trend as a fallback when TCGplayer has nothing
  const tp = d?.pricing?.tcgplayer, vs = [];
  if (tp) for (const [, v] of Object.entries(tp)) if (v && typeof v === 'object') { const p = v.marketPrice ?? v.midPrice; if (p) vs.push(p); }
  if (!vs.length) { const cm = d?.pricing?.cardmarket; const p = cm?.trend || cm?.avg; if (p) vs.push(p / EUR); }
  return vs;
};
const rows = [];
for (let n = 1; n <= N; n++) {
  const m = mons[n - 1]; const cards = (m?.cards || []).filter(c => !hide.has(setIdOf(c)));
  let one = 0, all = 0, priced = 0, maxc = 0, maxn = '';
  for (const c of cards) { const vs = priceOf(det[c.id]); if (!vs.length) continue; priced++; one += Math.min(...vs); all += vs.reduce((a, b) => a + b, 0); const mx = Math.max(...vs); if (mx > maxc) { maxc = mx; maxn = `${c.name} (${setIdOf(c)} ${c.localId})`; } }
  rows.push({ n, name: names[n - 1], cards: cards.length, priced, oneAUD: +(one * AUD).toFixed(2), allAUD: +(all * AUD).toFixed(2), perCardAUD: priced ? +(one * AUD / priced).toFixed(2) : null, priciest: maxn, priciestAUD: +(maxc * AUD).toFixed(2) });
}
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/mon-costs.json', JSON.stringify({ at: new Date().toISOString(), AUD, rows }, null, 1));
const cov = r => r.cards ? r.priced / r.cards : 0;
const fmt = r => `${r.n} ${r.name}: ${r.cards} cards (${r.priced} priced) one-each $${r.oneAUD} all-versions $${r.allAUD} priciest ${r.priciest} $${r.priciestAUD}`;
const good = rows.filter(r => r.cards >= 5 && cov(r) >= 0.85);
const byOne = [...good].sort((a, b) => a.oneAUD - b.oneAUD);
console.log(`::notice title=cheapest one-each::${byOne.slice(0, 25).map(fmt).join(' || ')}`);
console.log(`::notice title=cheapest all-versions::${[...good].sort((a, b) => a.allAUD - b.allAUD).slice(0, 15).map(fmt).join(' || ')}`);
console.log(`::notice title=dearest one-each::${byOne.slice(-8).map(fmt).join(' || ')}`);
console.log(`::notice title=low coverage::${rows.filter(r => r.cards && cov(r) < 0.85).map(r => `${r.name} ${r.priced}/${r.cards}`).join(', ')}`);
console.log(`::notice title=meta::AUD ${AUD} cards ${ids.length} good ${good.length}`);

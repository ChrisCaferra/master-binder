// Daily price job for Master Binder. Runs in GitHub Actions (see .github/workflows/daily-prices.yml).
// Prices every English card from TCGdex once a day: stores them per set in market_prices (kept 12 months),
// plus the owned-card rows and each collection's value. Each run also keeps the free project active.
// Needs env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (GitHub secrets). No npm packages.

const URL_ = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!URL_ || !KEY) { console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY secret.'); process.exit(1); }
const API = 'https://api.tcgdex.net/v2/en';
if (KEY.startsWith('sb_publishable_')) { console.error('SUPABASE_SERVICE_ROLE_KEY holds the publishable key. Replace it with the secret key (sb_secret_...) from Supabase > Project Settings > API Keys.'); process.exit(1); }
// New sb_secret_ keys go on the apikey header only (they are not JWTs). Legacy service_role JWTs also need Bearer.
const H = { apikey: KEY, 'Content-Type': 'application/json', ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}) };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' }); // YYYY-MM-DD

const DRY = process.env.DRY === '1'; // test run: read and fetch everything, write nothing
async function db(path, opts = {}) {
  if (DRY && opts.method && opts.method !== 'GET') { console.log(`[dry run] would ${opts.method} ${path.split('?')[0]} (${(opts.body || '').length} bytes)`); return null; }
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...opts, headers: { ...H, ...(opts.headers || {}) } });
  if (!r.ok) { const t = await r.text(); if (/role anon|TO anon/.test(t)) console.error('Supabase treated this request as the public anon role, so SUPABASE_SERVICE_ROLE_KEY is not the secret/service_role key.'); throw new Error(`${opts.method || 'GET'} ${path}: ${r.status} ${t}`); }
  return r.status === 204 ? null : r.json().catch(() => null);
}
async function getJSON(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': 'master-binder-daily-prices' } }); if (r.ok) return r.json(); if (r.status === 404) return null; } catch {}
    await new Promise(res => setTimeout(res, 1500 * (i + 1)));
  }
  return null;
}
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }

// same mapping as the app (app.js priceFor)
const tcgKey = k => { const n = k.toLowerCase().replace(/[^a-z0-9]/g, ''); if (n.includes('reverse')) return 'reverse'; if (n.includes('1st') || n.includes('first')) return 'firstEdition'; if (n.includes('holo')) return 'holo'; if (n.includes('normal') || n.includes('unlimited')) return 'normal'; return null; };
function prices(card, fx) {
  const out = {}, p = card?.pricing || {};
  for (const [k, o] of Object.entries(p.tcgplayer || {})) {
    const v = tcgKey(k); if (!v || !o || typeof o !== 'object') continue;
    const usd = o.marketPrice ?? o.midPrice ?? o.lowPrice; if (usd == null || out[v]) continue;
    out[v] = { usd, aud: usd * fx.AUD, source: 'TCGplayer' };
  }
  const c = p.cardmarket;
  if (c) for (const v of ['normal', 'holo', 'reverse']) {
    if (out[v]) continue;
    const eur = v === 'reverse' ? (c['trend-holo'] ?? c['avg7-holo'] ?? c['avg-holo']) : (c.trend ?? c.avg7 ?? c.avg);
    if (eur) out[v] = { eur, aud: eur / fx.EUR * fx.AUD, source: 'Cardmarket' };
  }
  return out;
}

const fxj = await getJSON('https://api.frankfurter.dev/v1/latest?base=USD&symbols=AUD,EUR');
if (!fxj?.rates?.AUD) { console.error('Could not get exchange rates; stopping without writing.'); process.exit(1); }
const fx = { AUD: fxj.rates.AUD, EUR: fxj.rates.EUR };
console.log(`FX ${fxj.date}: 1 USD = ${fx.AUD} AUD`);

const cols = await db('collections?select=user_id,data');
console.log(`${cols.length} collection(s)`);
const owned = [...new Set(cols.flatMap(c => Object.keys(c.data?.cards || {})))];

// every set except TCG Pocket (digital)
const pocket = new Set(((await getJSON(`${API}/series/tcgp`))?.sets || []).map(s => s.id));
const setList = ((await getJSON(`${API}/sets`)) || []).filter(s => !pocket.has(s.id));
const sets = (await pool(setList, 6, s => getJSON(`${API}/sets/${encodeURIComponent(s.id)}`))).filter(Boolean);
const all = sets.flatMap(s => (s.cards || []).map(c => ({ id: c.id, localId: c.localId, setId: s.id })));
const listed = new Set(all.map(c => c.id));
for (const id of owned) if (!listed.has(id)) all.push({ id, localId: null, setId: null }); // owned cards the set lists miss
console.log(`${sets.length} sets, ${all.length} cards to price`);

const byCard = {};
let fetched = 0; const t0 = Date.now();
await pool(all, 8, async c => { const card = await getJSON(`${API}/cards/${encodeURIComponent(c.id)}`); if (card) { byCard[c.id] = prices(card, fx); fetched++; if (fetched % 2000 === 0) console.log(`  ${fetched} priced`); } });
console.log(`fetched ${fetched}/${all.length} in ${Math.round((Date.now() - t0) / 1000)}s`);

// market prices: one row per set, card number -> { variant code: AUD cents }
const VCODE = { normal: 'n', holo: 'h', reverse: 'r', firstEdition: 'f', wPromo: 'w' };
const market = [];
for (const s of sets) {
  const data = {};
  for (const c of s.cards || []) { const vs = byCard[c.id]; if (!vs) continue; const o = {}; for (const [v, p] of Object.entries(vs)) if (VCODE[v] && p.aud > 0) o[VCODE[v]] = Math.round(p.aud * 100); if (Object.keys(o).length) data[c.localId] = o; }
  if (Object.keys(data).length) market.push({ set_id: s.id, day: today, data });
}
let mOk = true;
try {
  for (let i = 0; i < market.length; i += 50)
    await db('market_prices?on_conflict=set_id,day', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(market.slice(i, i + 50)) });
  console.log(`saved market prices for ${market.length} sets (${(JSON.stringify(market).length / 1e6).toFixed(2)} MB before compression)`);
  // keep 12 months
  const cutoff = new Date(Date.now() - 365 * 864e5).toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' });
  await db(`market_prices?day=lt.${cutoff}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
} catch (e) { mOk = false; console.error('Market prices not saved (has setup-market-prices.sql been run?): ' + e.message); }

const ids = owned;
const rows = [];
for (const card_id of ids) for (const [variant, p] of Object.entries(byCard[card_id] || {})) 
  rows.push({ card_id, variant, day: today, aud: +p.aud.toFixed(2), usd: p.usd ?? null, eur: p.eur ?? null, source: p.source });
for (let i = 0; i < rows.length; i += 500)
  await db('prices?on_conflict=card_id,variant,day', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows.slice(i, i + 500)) });
console.log(`saved ${rows.length} price rows for ${today}`);

const vals = cols.map(c => {
  let aud = 0, cards = 0; const d = c.data || {};
  for (const [id, vs] of Object.entries(d.cards || {})) for (const [v, q] of Object.entries(vs)) {
    cards += q; const ov = d.priceOverride?.[`${id}|${v}`];
    const p = ov != null && ov !== '' ? +ov : byCard[id]?.[v]?.aud; if (p) aud += p * q;
  }
  return { user_id: c.user_id, day: today, aud: +aud.toFixed(2), cards };
});
if (vals.length) await db('value_history?on_conflict=user_id,day', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(vals) });
console.log(`saved value history: ${vals.map(v => '$' + v.aud).join(', ')}`);
if (!mOk) process.exit(1); // flag the run so a missing table gets noticed

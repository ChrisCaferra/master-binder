// Daily price job for Master Binder. Runs in GitHub Actions (see .github/workflows/daily-prices.yml).
// Reads every saved collection, fetches today's prices for owned cards from TCGdex,
// converts to AUD and stores them in Supabase. Each run also keeps the free project active.
// Needs env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (GitHub secrets). No npm packages.

const URL_ = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!URL_ || !KEY) { console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY secret.'); process.exit(1); }
const API = 'https://api.tcgdex.net/v2/en';
if (KEY.startsWith('sb_publishable_')) { console.error('SUPABASE_SERVICE_ROLE_KEY holds the publishable key. Replace it with the secret key (sb_secret_...) from Supabase > Project Settings > API Keys.'); process.exit(1); }
// New sb_secret_ keys go on the apikey header only (they are not JWTs). Legacy service_role JWTs also need Bearer.
const H = { apikey: KEY, 'Content-Type': 'application/json', ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}) };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' }); // YYYY-MM-DD

async function db(path, opts = {}) {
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
const ids = [...new Set(cols.flatMap(c => Object.keys(c.data?.cards || {})))];
console.log(`${ids.length} owned card(s) to price`);

const byCard = {};
let fetched = 0;
await pool(ids, 4, async id => { const card = await getJSON(`${API}/cards/${encodeURIComponent(id)}`); if (card) { byCard[id] = prices(card, fx); fetched++; } });
console.log(`fetched ${fetched}/${ids.length}`);

const rows = [];
for (const [card_id, vs] of Object.entries(byCard)) for (const [variant, p] of Object.entries(vs))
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

// One-off: fill market_prices with the last year of daily TCGplayer prices from TCGCSV's public archive
// (https://tcgcsv.com, daily since Feb 2024). Cards are matched by their TCGplayer product id, which the card
// database (TCGdex) lists for each version. Prices are converted to AUD at each day's exchange rate.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DAYS (default 365), DRY=1 to write nothing.
import { execFileSync } from 'child_process';
import fs from 'fs';
const URL_ = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const DRY = process.env.DRY === '1', DAYS = +(process.env.DAYS ?? 365);
const API = 'https://api.tcgdex.net/v2/en';
const H = { apikey: KEY, 'Content-Type': 'application/json', ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}) };
async function db(path, opts = {}) {
  if (DRY && opts.method && opts.method !== 'GET') return null;
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...opts, headers: { ...H, ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`${opts.method || 'GET'} ${path.split('?')[0]}: ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json().catch(() => null);
}
const UA = { 'User-Agent': 'MasterBinder/1.0 (personal collection tracker; one-off backfill)' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, tries = 3) { for (let i = 0; i < tries; i++) { try { const r = await fetch(url, { headers: UA }); if (r.ok) return r.json(); if (r.status === 404) return null; } catch {} await new Promise(res => setTimeout(res, 1500 * (i + 1))); } return null; }
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }
const ymd = d => d.toISOString().slice(0, 10);
const brisToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' });

let byPid;
if (process.env.MAP_IN) byPid = new Map(JSON.parse(fs.readFileSync(process.env.MAP_IN, 'utf8')));
else {
// 1. TCGplayer product id -> card (set id + card number), from the card database
const pocket = new Set(((await getJSON(`${API}/series/tcgp`))?.sets || []).map(s => s.id));
const sets = (await pool(((await getJSON(`${API}/sets`)) || []).filter(s => !pocket.has(s.id)), 6, s => getJSON(`${API}/sets/${encodeURIComponent(s.id)}`))).filter(Boolean);
const cards = sets.flatMap(s => (s.cards || []).map(c => ({ id: c.id, localId: c.localId, setId: s.id })));
byPid = new Map(); let withPid = 0;
await pool(cards, 8, async c => {
  const d = await getJSON(`${API}/cards/${encodeURIComponent(c.id)}`); let any = false;
  for (const v of d?.variants_detailed || []) { const pid = v?.thirdParty?.tcgplayer; if (pid && (!v.size || v.size === 'standard') && !v.stamp?.length && !byPid.has(pid)) { byPid.set(pid, c); any = true; } }
  if (any) withPid++;
});
// cards without an id: match TCGplayer's own set (group) names and card numbers
const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
const numOf = x => String(x || '').split('/')[0].replace(/^0+(?=.)/, '').toUpperCase();
const setByName = new Map(); for (const s of sets) { const k = norm(s.name); setByName.set(k, setByName.has(k) ? null : s); }
// TCGplayer names its sets like "SM - Cosmic Eclipse", "SWSH01: Sword & Shield Base Set", "EX Delta Species", "SV: Scarlet & Violet Promo Cards"
const PROMO = { SV: 'SVP', SWSH: 'SWSH', SM: 'SM', XY: 'XY', BW: 'BW', DP: 'DP', HGSS: 'HGSS', ME: 'MEP', MEP: 'MEP' };
function groupSet(name) {
  const raw = String(name || '').replace(/^SM Base Set$/, 'Sun & Moon').replace(/^XY Base Set$/, 'XY').replace(/^Generations: /, ''), pre = (raw.match(/^([A-Z]+)\d*[a-z]?(?:\.\d)?\s*[:\-]/) || raw.match(/^(XY|BW|DP|HGSS|SM|SWSH|SV|ME)\b(?=.*promo)/i) || [])[1]?.toUpperCase();
  const bare = raw.replace(/^[A-Z]+\d*[a-z]?(?:\.\d)?\s*[:\-]\s*/, '');
  if (/promo/i.test(bare) && pre && PROMO[pre]) return setByName.get(norm(PROMO[pre] + ' Black Star Promos')) || null;
  const tries = [bare, bare.replace(/\s*Base Set$/i, ''), bare.replace(/^EX\s+/i, ''), 'EX ' + bare, bare.replace(/^Scarlet & Violet\s+/i, '')];
  for (const t of tries) { const hit = setByName.get(norm(t)); if (hit) return hit; }
  return null;
}
const mappedCards = new Set([...byPid.values()].map(c => c.id));
const groups = (await getJSON('https://tcgcsv.com/tcgplayer/3/groups'))?.results || [];
let byName = 0, gMatched = 0; const gMiss = [];
await pool(groups, 1, async g => { await sleep(150); // TCGCSV asks for about 100 ms between requests
  const s = groupSet(g.name); if (!s) { gMiss.push(g.name); return; } gMatched++;
  const prods = (await getJSON(`https://tcgcsv.com/tcgplayer/3/${g.groupId}/products`))?.results || [];
  for (const pr of prods) {
    if (byPid.has(pr.productId)) continue;
    const no = (pr.extendedData || []).find(e => e.name === 'Number')?.value; if (!no) continue;
    const c = (s.cards || []).find(x => numOf(x.localId) === numOf(no)); if (!c) continue;
    byPid.set(pr.productId, { id: c.id, localId: c.localId, setId: s.id });
    if (!mappedCards.has(c.id)) { mappedCards.add(c.id); byName++; }
  }
});
withPid = mappedCards.size;
console.log(`::notice title=groups::${groups.length} TCGplayer sets, ${gMatched} matched by name. Unmatched sample: ${gMiss.slice(0, 40).join('; ')}`);
const unm = sets.map(s => [s.name, (s.cards || []).filter(c => !mappedCards.has(c.id)).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
console.log(`::notice title=unmatched card sets::${unm.slice(0, 40).map(x => x[0] + ' ' + x[1]).join('; ')}`);
console.log(`::notice title=mapping::${cards.length} cards (${byName} by set name and number), ${withPid} matched to TCGplayer (${Math.round(withPid / cards.length * 100)}%), ${byPid.size} product ids`);

}
if (process.env.MAP_OUT) { fs.writeFileSync(process.env.MAP_OUT, JSON.stringify([...byPid])); console.log(`wrote ${byPid.size} product ids`); process.exit(0); }

// 2. exchange rates for the whole year (weekends carry Friday's rate)
const start = new Date(Date.now() - DAYS * 864e5), end = new Date(Date.now() - 864e5);
const fxj = await getJSON(`https://api.frankfurter.dev/v1/${ymd(new Date(start - 7 * 864e5))}..${ymd(end)}?base=USD&symbols=AUD`);
const fxDays = Object.entries(fxj?.rates || {}).sort();
const fxOn = day => { let r = 1.52; for (const [d, v] of fxDays) { if (d > day) break; r = v.AUD; } return r; };

// 3. each day: download the archive, read Pokémon (category 3) prices, pack per set, save
const VCODE = s => { const n = String(s || '').toLowerCase(); if (n.includes('reverse')) return 'r'; if (n.includes('1st')) return 'f'; if (n.includes('holo')) return 'h'; if (n.includes('normal') || n.includes('unlimited')) return 'n'; return null; };
const days = []; for (let t = +start; t <= +end; t += 864e5) { const d = ymd(new Date(t)); if (d < brisToday && d >= (process.env.FROM || '') && d <= (process.env.TO || '9999')) days.push(d); }
let totalRows = 0, totalBytes = 0, matched = 0, seen = 0, failed = [];
await pool(days, 1, async day => {
  await sleep(2000); // one archive at a time, spaced out, so TCGCSV doesn't throttle us
  const dir = `/tmp/bf/${day}`, arc = `${dir}.7z`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('curl', ['-sfL', '--retry', '5', '--retry-delay', '30', '--retry-all-errors', '-A', UA['User-Agent'], '-o', arc, `https://tcgcsv.com/archive/tcgplayer/prices-${day}.ppmd.7z`]);
    execFileSync('7z', ['x', '-y', `-o${dir}`, arc, `${day}/3/*`, '-r'], { stdio: 'ignore' });
    const root = `${dir}/${day}/3`; const bySet = {};
    for (const g of fs.existsSync(root) ? fs.readdirSync(root) : []) {
      const f = `${root}/${g}/prices`; if (!fs.existsSync(f)) continue;
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      for (const p of j.results || []) {
        seen++; const c = byPid.get(p.productId); const code = VCODE(p.subTypeName); const usd = p.marketPrice ?? p.midPrice;
        if (!c || !code || !usd) continue; matched++;
        ((bySet[c.setId] ||= {})[c.localId] ||= {})[code] ??= Math.round(usd * fxOn(day) * 100);
      }
    }
    const rows = Object.entries(bySet).map(([set_id, data]) => ({ set_id, day, data }));
    totalRows += rows.length; totalBytes += JSON.stringify(rows).length;
    for (let i = 0; i < rows.length; i += 50)
      await db('market_prices?on_conflict=set_id,day', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows.slice(i, i + 50)) });
  } catch (e) { failed.push(day + ': ' + e.message.slice(0, 80)); }
  fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(arc, { force: true });
});
console.log(`::notice title=backfill::${days.length} days (${days[0]} to ${days[days.length - 1]}), ${totalRows} set-day rows, ${(totalBytes / 1e6).toFixed(1)} MB before compression, matched ${matched} of ${seen} Pokémon prices${DRY ? ' (dry run, nothing written)' : ''}`);
if (failed.length) console.log(`::notice title=failed days::${failed.length}: ${failed.slice(0, 8).join(' | ')}`);

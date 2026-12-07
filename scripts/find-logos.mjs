// One-off: find sets whose TCGdex logo is missing or broken, fetch a logo from the
// Pokémon TCG API (matched by name), and save them to out/logos/<setId>.png + out/report.json.
import { mkdir, writeFile } from 'node:fs/promises';
const API = 'https://api.tcgdex.net/v2/en';
const j = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };
const ok = async u => { try { const r = await fetch(u, { method: 'HEAD' }); return r.ok; } catch { return false; } };
const norm = n => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/pokemon|tcg|&|and/g, '').replace(/[^a-z0-9]/g, '');
await mkdir('out/logos', { recursive: true });
const series = await j(`${API}/series`);
const sets = [];
for (const s of series) { const d = await j(`${API}/series/${encodeURIComponent(s.id)}`).catch(() => null); for (const x of d?.sets || []) sets.push({ ...x, serie: s.name }); }
console.log(`${sets.length} sets`);
let alt = null;
for (let i = 0; i < 3 && !alt; i++) alt = await j('https://api.pokemontcg.io/v2/sets?select=id,name,series,releaseDate,images&pageSize=250').then(x => x.data).catch(e => { console.log('API retry', e.message); return null; });
if (!alt) alt = await j('https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/sets/en.json');
console.log(`${alt.length} sets in the second source`);
const byName = new Map(); for (const a of alt) { const k = norm(a.name); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(a); }
const report = [];
for (const s of sets) {
  const has = s.logo && (await ok(`${s.logo}.webp`) || await ok(`${s.logo}.png`));
  if (has) continue;
  const ALIAS = { svp: 'svp', sve: 'sve', wp: 'basep', mep: 'mep', mee: 'mee', '2023sv': 'mcd23', '2024sv': 'mcd24', rc: 'bw11', xya: 'xy0', '30th-c': 'me55', mfb: 'mfb' };
  const cands = (ALIAS[s.id] ? alt.filter(a => a.id === ALIAS[s.id]) : []).concat(byName.get(norm(s.name)) || []);
  const pick = cands.find(a => norm(a.series) === norm(s.serie)) || cands[0];
  let saved = false;
  if (pick?.images?.logo) { const r = await fetch(pick.images.logo); if (r.ok) { await writeFile(`out/logos/${s.id}.png`, Buffer.from(await r.arrayBuffer())); saved = true; } }
  report.push({ id: s.id, name: s.name, serie: s.serie, tcgdexLogo: s.logo || null, match: pick ? `${pick.id} ${pick.name}` : null, saved });
  console.log(`${saved ? 'SAVED ' : 'MISSING'} ${s.id} ${s.name} (${s.serie})${pick ? ' <- ' + pick.id : ''}`);
}
await writeFile('out/report.json', JSON.stringify(report, null, 1));
console.log(`${report.length} sets without a TCGdex logo, ${report.filter(r => r.saved).length} filled`);

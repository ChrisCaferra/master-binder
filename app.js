/* Master Binder: Pokémon TCG master set tracker. Personal use.
   Card data and prices: TCGdex (api.tcgdex.net). FX: Frankfurter (api.frankfurter.dev).
   Collection lives in localStorage; API responses cached in IndexedDB. */
{
const BUILD = 'v41'; // keep in step with the cache name in sw.js
const API = 'https://api.tcgdex.net/v2/en';
const FX_URL = 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=AUD,EUR';
const FX_FALLBACK = { AUD: 1.52, EUR: 0.92 }; // used only if FX fetch fails and nothing cached
const DAY = 864e5;
const TTL = { series: 3 * DAY, set: 3 * DAY, card: 1 * DAY, fx: 0.5 * DAY };
const HIDE_SERIES = new Set(['tcgp']); // TCG Pocket is digital
const BASE_VARIANTS = ['normal', 'holo', 'reverse', 'firstEdition', 'wPromo'];
const VLABEL = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse holo', firstEdition: '1st edition', wPromo: 'W promo' };
const VSHORT = { normal: 'N', holo: 'H', reverse: 'RH', firstEdition: '1st', wPromo: 'WP' };

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
const audFmt = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });
const aud = v => v == null || isNaN(v) ? '–' : audFmt.format(v);
const pct = (a, b) => b ? Math.floor(a / b * 1000) / 10 : 0;
const normNum = s => String(s ?? '').trim().split('/')[0].replace(/^0+(?=.)/, '').toUpperCase();
const normName = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const slug = s => normName(s).replace(/ /g, '-');

/* ---------- icons ---------- */
// two kinds. icon(): a thin line that turns solid when something is on, coloured only by its state ('on', 'good', 'bad').
// ui(): a bolder line, for small controls
const icon = (name, state = '') => `<svg class="icn ${state}" viewBox="0 0 256 256" aria-hidden="true"><g class="l">${MB_ICONS.main[name].l}</g><g class="f">${MB_ICONS.main[name].f}</g></svg>`;
const ui = name => `<svg class="ui" viewBox="0 0 256 256" aria-hidden="true">${MB_ICONS.ui[name]}</svg>`;

/* ---------- toast ---------- */
let toastT;
function toast(msg, undo, label = 'Undo', ms) {
  const t = $('#toast'); t.textContent = msg;
  if (undo) { const b = document.createElement('button'); b.textContent = label; b.className = 'undo'; b.onclick = () => { undo(); t.classList.remove('show'); }; t.append(b); }
  const stay = ms || (undo ? 4500 : 2600);
  // with something to undo, a line along the bottom runs out as the time does
  if (undo) { const l = document.createElement('i'); l.className = 'left'; l.style.animationDuration = stay + 'ms'; t.append(l); }
  t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), stay);
}

/* ---------- small popups: menus and questions ---------- */
// one at a time, on top of everything, with its own history entry so the phone's back button closes it and nothing else
let layer = null;
function openLayer(el, focus) {
  layer?.close();
  const from = document.activeElement, me = layer = { el, close(then) {
    if (layer !== me) return;
    layer = null; el.classList.add('out'); setTimeout(() => el.remove(), 160);
    if (from?.isConnected && from !== document.body) from.focus({ preventScroll: true });
    // what comes next waits until the history entry has gone, so a page it opens isn't stepped back over
    let done = false; const go = () => { if (done) return; done = true; removeEventListener('popstate', go); then && setTimeout(then, 0); };
    if (history.state?.layer) { addEventListener('popstate', go); setTimeout(go, 400); history.back(); } else go();
  } };
  document.body.append(el);
  try { history.pushState({ layer: 1 }, ''); } catch {}
  focus?.focus({ preventScroll: true });
  return me;
}
addEventListener('popstate', e => {
  if (layer && !e.state?.layer) layer.close(layer.dismiss); // back pressed
  else if (!layer && e.state?.layer) history.back(); // landed on a closed popup's old entry: step past it
});
addEventListener('hashchange', () => layer?.close());
addEventListener('resize', () => { if (layer?.el.classList.contains('pop')) layer.close(); });
addEventListener('keydown', e => {
  if (!layer) return;
  const all = [...layer.el.querySelectorAll('button')], i = all.indexOf(document.activeElement), to = n => { e.preventDefault(); all[(n + all.length) % all.length].focus(); };
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); layer.close(layer.dismiss); }
  else if (e.key === 'ArrowDown') to(i + 1); else if (e.key === 'ArrowUp') to(i < 0 ? -1 : i - 1);
  else if (e.key === 'Home') to(0); else if (e.key === 'End') to(-1);
  else if (e.key === 'Tab') to(i + (e.shiftKey ? -1 : 1));
}, true);
// a menu that opens from the thing you tapped. items: [{ v, l, icon }]
function openMenu(anchor, label, items, current, onPick) {
  const el = document.createElement('div'); el.className = 'pop';
  el.innerHTML = `<div class="pop-menu" role="listbox" aria-label="${esc(label)}">${items.map((x, i) => `<button type="button" role="option" data-i="${i}" aria-selected="${x.v === current}">${x.icon ? `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${x.icon}</svg>` : ''}<span>${esc(x.l)}</span></button>`).join('')}</div>`;
  const a = anchor.getBoundingClientRect(), on = el.querySelector('[aria-selected=true]'), me = openLayer(el, on || el.querySelector('button')), m = el.firstElementChild;
  const below = innerHeight - a.bottom - 18, above = a.top - 18, down = below >= Math.min(m.scrollHeight, 260) || below >= above;
  m.style.minWidth = Math.min(Math.max(a.width, 190), innerWidth - 24) + 'px'; m.style.maxHeight = Math.min(down ? below : above, 440) + 'px';
  const w = m.offsetWidth, left = Math.max(12, Math.min(a.left + (a.left + a.width / 2 > innerWidth * .6 ? a.width - w : 0), innerWidth - w - 12));
  m.style.left = left + 'px'; if (down) m.style.top = a.bottom + 6 + 'px'; else m.style.bottom = innerHeight - a.top + 6 + 'px';
  m.style.transformOrigin = `${Math.round(a.left + a.width / 2 - left)}px ${down ? '0' : '100%'}`;
  if (on) m.scrollTop = on.offsetTop - m.clientHeight / 2 + 24;
  el.onclick = e => { const b = e.target.closest('[data-i]'), x = b && items[+b.dataset.i]; if (navigator.vibrate && x) navigator.vibrate(6); me.close(x && x.v !== current ? () => onPick(x.v) : undefined); };
}
// every drop-down opens that menu instead of the phone's own picker. The <select> stays underneath to hold the value
const openPick = sel => openMenu(sel, sel.getAttribute('aria-label') || sel.closest('label')?.firstChild?.textContent.trim() || 'Choose', [...sel.options].map(o => ({ v: o.value, l: o.textContent })), sel.value, v => { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); });
document.addEventListener('click', e => { const sel = e.target.closest('.pk')?.querySelector('select'); if (sel && !sel.disabled) { e.preventDefault(); openPick(sel); } });
document.addEventListener('keydown', e => { if (e.target.matches?.('.pk select') && (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); if (!layer) openPick(e.target); } });
// ask before anything you'd regret. Resolves true only if you tap the action itself
const ask = ({ title, text = '', yes, no = 'Cancel', danger = true }) => new Promise(res => {
  const el = document.createElement('div'); el.className = 'ask';
  el.innerHTML = `<div class="ask-card" role="alertdialog" aria-modal="true" aria-labelledby="ask-t" aria-describedby="ask-d"><h2 id="ask-t">${esc(title)}</h2><p id="ask-d">${esc(text)}</p><div class="ask-row"><button type="button" class="btn" data-no>${esc(no)}</button><button type="button" class="btn ${danger ? 'stop' : 'pri'}" data-yes>${esc(yes)}</button></div></div>`;
  const me = openLayer(el, el.querySelector('[data-no]')); me.dismiss = () => res(false);
  el.onclick = e => { if (e.target.closest('[data-yes]')) me.close(() => res(true)); else if (e.target === el || e.target.closest('[data-no]')) me.close(me.dismiss); };
});

/* ---------- collection store (localStorage) ---------- */
const KEY = 'mb.collection.v1';
function blankStore() { return { v: 1, cards: {}, cardCustom: {}, setRules: {}, priceOverride: {}, summaries: {}, names: {}, pending: [], history: [], ph: {}, want: {}, paid: {}, myShares: [], mons: {}, colls: {}, settings: { source: 'tcgplayer', fxOverride: null } }; }
let S = blankStore();
try { const raw = localStorage.getItem(KEY); if (raw) S = Object.assign(blankStore(), JSON.parse(raw)); } catch (e) { console.warn('storage unavailable', e); }
S.settings = Object.assign(blankStore().settings, S.settings || {});
S.colls ||= {};
let saveT, saveIdle, edits = 0;
// writing the whole collection out is the slowest thing a tap does (tens of milliseconds on a phone with a big
// collection), so it waits until the tick's animations have played and the phone is idle. Leaving the app or
// switching away writes straight away, so nothing is lost
function writeNow() {
  clearTimeout(saveT); saveT = 0; if (saveIdle) { window.cancelIdleCallback?.(saveIdle); saveIdle = 0; }
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save: storage is full or blocked'); }
  cloud.changed();
}
// quiet: a save that doesn't change what the grids show (a price recorded while a card is open)
function save(quiet) {
  if (!quiet) edits++;
  clearTimeout(saveT); if (saveIdle) { window.cancelIdleCallback?.(saveIdle); saveIdle = 0; }
  saveT = setTimeout(() => { saveT = 0; if (window.requestIdleCallback) saveIdle = requestIdleCallback(() => { saveIdle = 0; writeNow(); }, { timeout: 1500 }); else writeNow(); }, 1200);
}
const flushSave = () => { if (saveT || saveIdle) writeNow(); };
addEventListener('pagehide', flushSave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
function qty(cardId, v) { return S.cards[cardId]?.[v] || 0; }
function setQty(cardId, v, n) {
  n = Math.max(0, Math.min(999, n | 0));
  const c = S.cards[cardId] || (S.cards[cardId] = {});
  if (n) c[v] = n; else delete c[v];
  if (!Object.keys(c).length) delete S.cards[cardId];
  // the home screen re-prices this card's set next time it opens (cards ticked off outside the set view, e.g. a Pokémon page)
  { const sid = cardId.replace(/-[^-]+$/, ''), sm = S.summaries[sid]; if (sm) sm.vt = 0; valTried.delete(sid); }
  save();
}
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

/* ---------- custom collections ---------- */
// Your own themed collections, e.g. Pink Pokémon. A copy added to one is a separate card: it never ticks off the card
// in its set, never counts toward a master set or a Pokémon page, and its value is shown apart from the set value.
// S.colls[id] = { name, t, cards: { [cardId]: { at, name, img, set, no, v: { [version]: qty } } } }
const collUI = { adding: null, last: null, sort: 'new' }; // adding: the collection you're filling from Search, Sets or a Pokémon page
const collList = () => Object.entries(S.colls || {}).map(([id, c]) => ({ id, ...c })).sort((a, b) => (b.t || 0) - (a.t || 0));
const newCollId = () => { const a = new Uint8Array(6); crypto.getRandomValues(a); return 'k' + [...a].map(b => b.toString(36).padStart(2, '0')).join(''); };
const collQty = (cid, cardId, v) => S.colls?.[cid]?.cards?.[cardId]?.v?.[v] || 0;
const inAnyColl = (cardId, v) => Object.values(S.colls || {}).some(c => (c.cards?.[cardId]?.v?.[v] || 0) > 0);
const collCount = c => Object.values(c?.cards || {}).reduce((a, e) => a + Object.values(e.v || {}).reduce((x, y) => x + y, 0), 0);
// a quick value from the last known prices, so the Binder can show it without loading every card
const collValue = c => { let t = 0; for (const [id, e] of Object.entries(c?.cards || {})) for (const [v, q] of Object.entries(e.v || {})) { const p = lastPrice(id + '|' + v); if (p != null) t += p * q; } return t; };
function makeColl(name) {
  name = String(name || '').trim().slice(0, 40); if (!name) return null;
  const id = newCollId(); S.colls[id] = { name, t: Date.now(), cards: {} }; save(); return id;
}
function setCollQty(cid, cardId, v, n, meta) {
  const col = S.colls[cid]; if (!col) return;
  n = Math.max(0, Math.min(999, n | 0));
  const cards = col.cards ||= {};
  const e = cards[cardId] || (cards[cardId] = { at: Date.now(), v: {} });
  if (meta) for (const k of ['name', 'img', 'set', 'no']) if (meta[k]) e[k] = meta[k];
  e.v ||= {};
  if (n) e.v[v] = n; else delete e.v[v];
  if (!Object.keys(e.v).length) delete cards[cardId];
  save();
}

/* ---------- IndexedDB cache ---------- */
const idb = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('mb-cache', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('kv', mode); const q = fn(t.objectStore('kv')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };
  return {
    get: k => tx('readonly', s => s.get(k)).catch(() => undefined),
    set: (k, v) => tx('readwrite', s => s.put(v, k)).catch(() => {}),
    clear: () => tx('readwrite', s => s.clear()).catch(() => {}),
  };
})();
const mem = new Map();
// card database answers get fallback pictures for cards it has none for (card-images.js)
const cached = (key, url, ttl, opts) => cachedRaw(key, url, ttl, opts).then(v => url.startsWith(API) ? CardImages.patch(v) : v);
async function cachedRaw(key, url, ttl, { force = false } = {}) {
  const m = mem.get(key);
  if (!force && m && Date.now() - m.t < ttl) return m.v;
  const hit = await idb.get(key);
  if (!force && hit && Date.now() - hit.t < ttl) { mem.set(key, hit); return hit.v; }
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const v = await r.json();
    const rec = { t: Date.now(), v };
    mem.set(key, rec); idb.set(key, rec);
    return v;
  } catch (e) {
    if (hit) { mem.set(key, hit); return hit.v; } // stale is better than nothing offline
    throw e;
  }
}

/* ---------- API ---------- */
async function getSeriesFull() {
  const list = await cached('series', `${API}/series`, TTL.series);
  const series = await pool(list.filter(s => !HIDE_SERIES.has(s.id)), 6, s => cached('serie:' + s.id, `${API}/series/${encodeURIComponent(s.id)}`, TTL.series).catch(() => null));
  return series.filter(Boolean).sort((a, b) => String(b.releaseDate || '').localeCompare(String(a.releaseDate || '')));
}
const getSet = (id, force) => cached('set:' + id, `${API}/sets/${encodeURIComponent(id)}`, TTL.set, { force });
const getCard = (id, force) => cached('card:' + id, `${API}/cards/${encodeURIComponent(id)}`, TTL.card, { force });
async function getFx() {
  if (S.settings.fxOverride) return { AUD: +S.settings.fxOverride, EUR: FX_FALLBACK.EUR * (+S.settings.fxOverride / FX_FALLBACK.AUD), date: 'manual', manual: true };
  try { const j = await cached('fx', FX_URL, TTL.fx); return { AUD: j.rates.AUD, EUR: j.rates.EUR, date: j.date }; }
  catch { return { ...FX_FALLBACK, date: 'offline estimate', fallback: true }; }
}
// how many cards to fetch at once when a whole set loads. Over HTTP/2 (if the card database offers it) more than the
// old 6 at a time go out together; on a connection that can't, the browser simply queues the rest
const CARD_POOL = 12;
async function pool(items, n, fn, onEach) {
  const out = new Array(items.length); let i = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch { out[k] = null; } done++; onEach && onEach(done, items.length); }
  }));
  return out;
}
const imgUrl = (base, q = 'low') => CardImages.url(base, q); // card-images.js: TCGdex, or a fallback host for cards TCGdex has no picture of
const logoUrl = base => base ? `${base}.webp` : '';
// logos the card database lacks, found once and saved into the app (logos/<set id>.webp)
const LOCAL_LOGOS = new Set(["2011bw", "2012bw", "2014xy", "2015xy", "2016xy", "2017sm", "2018sm", "2019sm", "2021swsh", "2022swsh", "30th-c", "30th", "bog", "cel25cc", "me06", "rc", "sm3.5", "sm7.5", "sma", "sv05", "sve", "svp", "swsh10tg", "swsh11tg", "swsh12.5gg", "swsh12tg", "swsh4.5sv", "swsh9tg", "tk-ex-latia", "tk-ex-latio", "tk-ex-m", "tk-ex-p", "wp"]);
const setLogoSrc = (id, logo) => LOCAL_LOGOS.has(id) ? `logos/${id}.webp` : logoUrl(logo);
// some sets have no logo in the card database, or only a PNG: try PNG, then fall back to a name badge
function logoFail(img) {
  const png = img.dataset.png; if (png && !img.dataset.tried) { img.dataset.tried = 1; img.src = png; return; }
  const box = img.parentElement, b = box?.querySelector('.ph');
  if (img.classList.contains('slogo')) { const n = img.dataset.name; img.remove(); if (n && box) { box.insertAdjacentHTML('afterbegin', `<span class="slogo-alt" data-name="${esc(n)}" hidden></span>`); fillAltLogos(box); } return; }
  if (b) b.hidden = false; img.remove(); if (box) fillAltLogos(box);
}
// second logo source for sets the card database has no logo for: the Pokémon TCG API's set list, matched by name
const normSet = n => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/pokemon|tcg|&|and/g, '').replace(/[^a-z0-9]/g, '');
let altLogoP = null;
function altLogoMap() {
  return altLogoP ||= (async () => {
    let list = null;
    try { const j = await cached('altsets', 'https://api.pokemontcg.io/v2/sets?select=name,images&pageSize=250', 7 * DAY); list = j?.data || j; } catch {}
    if (!Array.isArray(list)) try { list = await cached('altsets2', 'https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/sets/en.json', 7 * DAY); } catch {}
    const map = {}; for (const x of Array.isArray(list) ? list : []) if (x?.images?.logo && /^https:\/\/images\.pokemontcg\.io\//.test(x.images.logo)) map[normSet(x.name)] ||= x.images.logo;
    return map;
  })().catch(() => ({}));
}
async function fillAltLogos(root) {
  const els = [...(root || document).querySelectorAll('.logo .ph:not([hidden])[data-name], .slogo-alt[data-name]')]; if (!els.length) return;
  const map = await altLogoMap();
  for (const el of els) {
    const url = map[normSet(el.dataset.name)]; if (!url || !el.isConnected) continue;
    if (el.classList.contains('slogo-alt')) el.outerHTML = `<img class="slogo" src="${esc(url)}" alt="">`;
    else { el.hidden = true; el.insertAdjacentHTML('beforebegin', `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.nextElementSibling.hidden=false;this.remove()">`); }
  }
}
function setBadge(name, logo) {
  const words = String(name || '').replace(/[^\p{L}\p{N}& ]/gu, ' ').split(/\s+/).filter(w => w && !/^(and|the|of|&)$/i.test(w));
  const num = words.find(w => /^\d{2,}$/.test(w));
  const txt = num || (words.length > 1 ? words.slice(0, 3).map(w => /^\d/.test(w) ? w : w[0].toUpperCase()).join('') : (words[0] || '?').slice(0, 4).toUpperCase());
  return `<span class="ph" data-name="${esc(name)}" ${logo ? 'hidden' : ''}>${esc(txt)}</span>`;
}

/* ---------- variants and prices ---------- */
// TCGdex flags a whole set's cards as Normal only when it has no real version data for them
const plainOnly = d => { const v = d?.variants, det = d?.variants_detailed || d?.variantsDetailed;
  return !!v && BASE_VARIANTS.every(k => k === 'normal' || !v[k]) && (!Array.isArray(det) || det.every(x => !x || (x.type === 'normal' && !x.subtype && !x.stamp?.length))); };
// the versions TCGplayer sells for such a card (normal, holo, reverse), or null
function plainVersions(d) {
  if (!plainOnly(d)) return null;
  const ks = [...new Set(Object.entries(d?.pricing?.tcgplayer || {}).filter(([, o]) => o && typeof o === 'object').map(([k]) => tcgKey(k)))].filter(k => ['normal', 'holo', 'reverse'].includes(k));
  return ks.length ? BASE_VARIANTS.filter(k => ks.includes(k)) : null;
}
// for a card TCGplayer doesn't list: the versions at least 80% of same-rarity cards in its set have (learnt in learnVersions)
const VGUESS_KEY = 'mb-vguess';
let VGUESS = (() => { try { return JSON.parse(localStorage.getItem(VGUESS_KEY) || '{}'); } catch { return {}; } })();
function guessVersions(d, setId) {
  if (!plainOnly(d) || !d?.rarity || /◇/.test(d.name || '') || !/^\d+$/.test(d.localId || '')) return null;
  const g = VGUESS[setId]?.[d.rarity]; if (!g?.length) return null;
  return g.includes('normal') || g.includes('holo') ? g : ['normal', ...g];
}
function learnVersions(set, details) {
  // only from a fully loaded set, so a partial load can't overwrite what a full one learnt
  const setId = set.id; if (!set.cards?.length || set.cards.filter(c => details[c.id]).length < set.cards.length * 0.9) return;
  const by = {};
  for (const d of Object.values(details)) { const ks = d && /^\d+$/.test(d.localId || '') && !/◇/.test(d.name || '') && plainVersions(d); if (ks) (by[d.rarity] ||= []).push(ks); }
  const out = {};
  for (const [r, sets] of Object.entries(by)) if (sets.length >= 3) { const ks = BASE_VARIANTS.filter(k => sets.filter(s => s.includes(k)).length >= sets.length * 0.8); if (ks.length) out[r] = ks; }
  if (JSON.stringify(out) === JSON.stringify(VGUESS[setId] || {})) return;
  if (Object.keys(out).length) VGUESS[setId] = out; else delete VGUESS[setId];
  try { localStorage.setItem(VGUESS_KEY, JSON.stringify(VGUESS)); } catch {}
}
function moveVersion(cardId, from, to) {
  setQty(cardId, to, qty(cardId, from)); setQty(cardId, from, 0);
  for (const m of [S.paid, S.priceOverride]) { const a = cardId + '|' + from, b = cardId + '|' + to; if (a in m && !(b in m)) m[b] = m[a]; delete m[a]; }
  delete S.ph[cardId + '|' + from];
  if (S.want[cardId]?.v === from) S.want[cardId].v = to;
  save();
}
// the rarity code collectors use, by the card database's name for the rarity. Where English cards have no accepted code
// (Radiant, Amazing and so on) it's the plain word. Ordinary rarities aren't here: those cards go by version (N, H, RH).
const RARITY = {
  'double rare': ['RR', 'Double Rare'], 'ultra rare': ['UR', 'Ultra Rare'], 'full art trainer': ['UR', 'Ultra Rare'],
  'illustration rare': ['IR', 'Illustration Rare'], 'special illustration rare': ['SIR', 'Special Illustration Rare'],
  'hyper rare': ['HR', 'Hyper Rare'], 'mega hyper rare': ['MHR', 'Mega Hyper Rare'], 'mega attack rare': ['MAR', 'Mega Attack Rare'],
  'black white rare': ['BWR', 'Black White Rare'], 'ace spec rare': ['ACE', 'ACE SPEC Rare'], 'secret rare': ['SR', 'Secret Rare'],
  'holo rare v': ['V', 'Pokémon V'], 'holo rare vmax': ['VMAX', 'Pokémon VMAX'], 'holo rare vstar': ['VSTAR', 'Pokémon VSTAR'],
  'shiny rare': ['Shiny', 'Shiny Rare'], 'shiny rare v': ['Shiny', 'Shiny Rare V'], 'shiny rare vmax': ['Shiny', 'Shiny Rare VMAX'], 'shiny ultra rare': ['SSR', 'Shiny Ultra Rare'],
  'radiant rare': ['Radiant', 'Radiant Rare'], 'amazing rare': ['Amazing', 'Amazing Rare'], 'classic collection': ['CC', 'Classic Collection'],
  'futuristic rare': ['FUR', 'Futuristic Rare'], 'pikachu rare': ['Pika', 'Pikachu Rare'], 'rgb rare': ['RGB', 'RGB Rare'],
  'rare holo lv.x': ['LV.X', 'LV.X'], 'rare prime': ['PRIME', 'Pokémon Prime'], 'legend': ['LEGEND', 'Pokémon LEGEND'],
};
function rarityOf(d) {
  const k = String(d?.rarity || '').toLowerCase(); if (RARITY[k]) return RARITY[k];
  // older sets file their secret rares, ex cards and Gold Stars under plain Rare
  if (k !== 'rare' || /p$/.test(d.set?.id || '')) return null;
  const n = d.name || '', top = d.set?.cardCount?.official;
  if (/ (☆|★|star)( δ)?$/i.test(n)) return ['Star', 'Gold Star'];
  if (top && /^\d+$/.test(d.localId || '') && +d.localId > top) return RARITY['secret rare'];
  return /[ -](EX|GX|ex)( δ)?$/.test(n) ? RARITY['ultra rare'] : null;
}
function variantsFor(cardId, detail, setId) {
  const list = [];
  const add = (key, label, custom) => { if (!list.some(v => v.key === key)) list.push({ key, label, custom: !!custom }); };
  const v = detail?.variants;
  const det = detail?.variants_detailed || detail?.variantsDetailed;
  // some cards list a version that is really a different product (a deck or blister print with its own listing and
  // no market price of its own), e.g. Pitch Black Spiritomb's "normal". The card's main listing is the one the
  // priced versions share; a version tied to a different listing with no price of its own isn't part of the set.
  const tp = d => d?.thirdParty?.tcgplayer;
  const mainIds = Array.isArray(det) ? det.filter(d => tp(d) && d.pricing?.tcgplayer).map(tp) : [];
  const mainId = mainIds.sort((a, b) => mainIds.filter(x => x === b).length - mainIds.filter(x => x === a).length)[0];
  const isExtra = d => !!(mainId && tp(d) && tp(d) !== mainId && !d.pricing?.tcgplayer);
  const onlyExtra = k => Array.isArray(det) && det.some(d => d?.type === k) && det.filter(d => d?.type === k).every(isExtra);
  // the card database marks every card in some sets as Normal only (late EX, all of XY and Sun & Moon), so reverse
  // holos go missing and holo rares show as Normal. When that's all it says, use the versions TCGplayer lists instead,
  // or, for a card TCGplayer has no listing for, what most cards of the same rarity in the set have.
  const fixKeys = plainVersions(detail) || guessVersions(detail, setId);
  if (fixKeys) BASE_VARIANTS.forEach(k => fixKeys.includes(k) && add(k, VLABEL[k]));
  else if (v) BASE_VARIANTS.forEach(k => v[k] && !onlyExtra(k) && add(k, VLABEL[k]));
  // second-generation variant data: pick up stamped / patterned versions as extra slots
  if (Array.isArray(det) && !fixKeys) for (const d of det) {
    if (!d || (d.size && d.size !== 'normal') || isExtra(d)) continue;
    const base = BASE_VARIANTS.includes(d.type) ? d.type : null;
    const extras = [d.subtype, ...(d.stamp || [])].filter(Boolean);
    if (base && !extras.length) { add(base, VLABEL[base]); continue; }
    const label = [...extras.map(x => String(x).replace(/[-_]/g, ' ')), VLABEL[base] || d.type || ''].join(' ').trim();
    if (label) add('d:' + slug(label), label.charAt(0).toUpperCase() + label.slice(1));
  }
  if (!list.length) add('normal', VLABEL.normal);
  // set-level pattern rules (e.g. Poké Ball reverse on commons to rares)
  for (const rule of S.setRules[setId] || []) if (!rule.rarities?.length || rule.rarities.includes(detail?.rarity)) add(rule.key, rule.label, true);
  for (const c of S.cardCustom[cardId] || []) add(c.key, c.label, true);
  // a card that turned out to be holo only: move a Normal tick made before the fix across to Holo
  if (fixKeys && !fixKeys.includes('normal') && fixKeys.includes('holo') && qty(cardId, 'normal') && !qty(cardId, 'holo')) moveVersion(cardId, 'normal', 'holo');
  // never hide something the person owns
  for (const k of Object.keys(S.cards[cardId] || {})) add(k, VLABEL[k] || S.names[k] || k.replace(/^[cd]:/, '').replace(/-/g, ' '), !VLABEL[k]);
  // a special rarity is named on the card's main version. Only the name changes: ticks are still saved under the same key
  const rare = rarityOf(detail), main = rare && (list.find(v => v.key === 'holo') || list.find(v => v.key === 'normal'));
  if (main) [main.code, main.label] = rare;
  return list;
}
const tcgKey = k => { const n = k.toLowerCase().replace(/[^a-z0-9]/g, ''); if (n.includes('reverse')) return 'reverse'; if (n.includes('1st') || n.includes('first')) return 'firstEdition'; if (n.includes('holo')) return 'holo'; if (n.includes('normal') || n.includes('unlimited')) return 'normal'; return null; };
function priceFor(cardId, vkey, detail, fx) {
  const ov = S.priceOverride[cardId + '|' + vkey];
  if (ov != null && ov !== '') return { aud: +ov, src: 'manual' };
  const p = detail?.pricing; if (!p) return null;
  const tp = () => {
    const t = p.tcgplayer; if (!t) return null;
    for (const [k, o] of Object.entries(t)) {
      if (!o || typeof o !== 'object' || tcgKey(k) !== vkey) continue;
      const usd = o.marketPrice ?? o.midPrice ?? o.lowPrice;
      if (usd != null) return { aud: usd * fx.AUD, src: 'TCGplayer', native: usd, unit: 'USD' };
    }
    return null;
  };
  const cm = () => {
    const c = p.cardmarket; if (!c) return null;
    if (!['normal', 'holo', 'reverse'].includes(vkey)) return null;
    const eur = vkey === 'reverse' ? (c['trend-holo'] ?? c['avg7-holo'] ?? c['avg-holo']) : (c.trend ?? c.avg7 ?? c.avg);
    if (eur == null || !eur) return null;
    return { aud: eur / fx.EUR * fx.AUD, src: 'Cardmarket', native: eur, unit: 'EUR' };
  };
  return S.settings.source === 'cardmarket' ? (cm() || tp()) : (tp() || cm());
}

/* ---------- history (daily snapshots kept on this device) ---------- */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function pushPoint(arr, v, max) { const d = today(); v = Math.round(v * 100) / 100; if (arr.length && arr[arr.length - 1][0] === d) arr[arr.length - 1][1] = v; else arr.push([d, v]); while (arr.length > max) arr.shift(); return arr; }
// the phone keeps only recent prices (enough for movers and alerts); longer charts come from the cloud market history.
// A year of daily prices for every card would outgrow the browser's storage (about 5 MB on iPhone).
const PH_DAYS = 45;
function recordPrice(key, v) { if (v == null || isNaN(v)) return; S.ph[key] = pushPoint(S.ph[key] || [], v, PH_DAYS); }
function trimPh() {
  let n = 0;
  for (const k of Object.keys(S.ph || {})) {
    const [id, v] = k.split('|');
    if (!qty(id, v) && !S.want[id] && !(k in S.paid) && !inAnyColl(id, v)) { delete S.ph[k]; n++; continue; }
    if (S.ph[k].length > PH_DAYS) { S.ph[k] = S.ph[k].slice(-PH_DAYS); n++; }
  }
  return n;
}
const CPH = {}; // card|variant -> your own cloud price history, kept in memory only
if (trimPh()) save(); // one-off shrink for collections saved before the cap
function sparkSVG(points, h = 44) {
  if (!points || points.length < 2) return '';
  const vs = points.map(p => p[1]), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1, n = points.length - 1;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${(i / n * 300).toFixed(1)} ${(h - 4 - (p[1] - lo) / span * (h - 8)).toFixed(1)}`).join(' ');
  const id = 'g' + Math.random().toString(36).slice(2, 7);
  return `<svg class="spark" viewBox="0 0 300 ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}
/* ---------- price history chart (card sheet) ---------- */
const RANGES = [['7D', 7], ['1M', 30], ['3M', 91], ['1Y', 365], ['All', 1e5]];
// '2026-12-09' reads as '9 Dec 2026'; words like 'manual' pass through
const niceDate = s => /^\d{4}-\d\d-\d\d/.test(String(s || '')) ? fmtDay(String(s).slice(0, 10), true) : String(s ?? '');
const fmtDay = (s, long) => new Date(s + 'T00:00').toLocaleDateString('en-AU', long ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
function drawPriceChart(box, cardId, priced, d, fx, pc) {
  if (!box) return;
  const cur = priced.find(x => x.v.key === pc.v) || priced[0];
  const series = k => { let a = S.ph[k] || []; if (CPH[k]) a = mergeSeries(a, CPH[k].filter(r => !a.some(p => p[0] === r.day)), 400); if (MKT[k]) a = mergeSeries(a, MKT[k].filter(r => !a.some(p => p[0] === r.day)), 400); return a; };
  const all = series(cardId + '|' + pc.v).filter(p => p[1] != null);
  const days = RANGES.find(r => r[0] === pc.range)[1];
  const cut = new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
  let pts = all.filter(p => p[0] >= cut);
  if (pts.length < 2 && all.length >= 2) pts = all.slice(-2);
  const now = cur?.pr?.aud ?? (all.length ? all[all.length - 1][1] : null);
  const cm = d?.pricing?.cardmarket, eurAud = v => v / fx.EUR * fx.AUD;
  const cmRow = cm && ['normal', 'holo', 'reverse'].includes(pc.v) ? (pc.v === 'reverse' ? [cm['avg7-holo'], cm['avg30-holo']] : [cm.avg7, cm.avg30]) : null;
  const delta = pts.length >= 2 ? { abs: pts[pts.length - 1][1] - pts[0][1], from: pts[0][0] } : null;
  if (delta) delta.pct = pts[0][1] ? delta.abs / pts[0][1] * 100 : 0;
  const dCls = !delta || Math.abs(delta.abs) < 0.005 ? 'flat' : delta.abs > 0 ? 'up' : 'down';
  const deltaTxt = delta ? `${dCls === 'flat' ? '' : dCls === 'up' ? '▲ ' : '▼ '}${aud(Math.abs(delta.abs))} (${Math.abs(delta.pct).toFixed(1)}%) <span>since ${esc(fmtDay(delta.from))}</span>` : '';
  const vals = pts.map(p => p[1]), lo = vals.length ? Math.min(...vals) : null, hi = vals.length ? Math.max(...vals) : null;
  const filling = collUI.adding && S.colls[collUI.adding]; // you're filling a custom collection, so that gets the main button
  const q = qty(cardId, pc.v), k = esc(pc.v), own = S.paid[cardId + '|' + pc.v], graded = own?.grade && own.grade !== 'Raw', gain = own?.paid != null && now != null ? now - own.paid : null;
  const gc = gain == null || Math.abs(gain) < 0.005 ? 'flat' : gain > 0 ? 'up' : 'down', title = cur?.v.label || '';
  box.classList.toggle('own', q > 0); box.classList.toggle('fresh', !!pc.fresh); pc.fresh = false;
  box.innerHTML = `
    <div class="pc-head">
      <div><div class="pc-lbl" id="pc-lbl">${esc(title)}</div>
        <div class="pc-val num" id="pc-val">${now != null ? aud(now) : 'No price'}</div>
        <div class="pc-delta ${dCls}" id="pc-delta">${deltaTxt}</div></div>
      ${q ? `<div class="step"><button data-step="-1" class="${q === 1 ? 'last' : ''}" data-v="${k}" aria-label="One less ${esc(cur.v.label)}">${ui('minus')}</button><output aria-label="You own ${q}">${q}</output><button data-step="1" data-v="${k}" aria-label="One more ${esc(cur.v.label)}">${ui('plus')}</button></div>`
        : `<button class="btn ${filling ? '' : 'pri'} addbtn" data-step="1" data-v="${k}" aria-label="Add ${esc(cur.v.label)} to your binder">${ui('plus')}${filling ? 'Add to set' : 'Add'}</button>`}
    </div>
    ${own && (graded || own.paid != null) ? `<div class="vpl">${graded ? `<span class="grade">${esc(own.grade)}</span>` : ''}${own.paid != null ? `<span>Paid ${aud(own.paid)}</span>` : ''}${gain != null ? `<span class="delta ${gc}">${gc === 'up' ? '▲' : gc === 'down' ? '▼' : ''} ${aud(Math.abs(gain))}${own.paid ? ` (${Math.abs(gain / own.paid * 100).toFixed(0)}%)` : ''}${q > 1 ? ' each' : ''}</span>` : ''}${graded && S.priceOverride[cardId + '|' + pc.v] == null ? '<span class="small">Graded: set your own price for a true value</span>' : ''}</div>` : ''}
    ${all.length >= 2 ? `<div class="pc-plot" id="pc-plot"></div>
    <div class="pc-ranges" role="group" aria-label="Time range">${RANGES.map(([r]) => `<button data-pcr="${r}" aria-pressed="${r === pc.range}">${r}</button>`).join('')}</div>
    <div class="pc-stats"><div><span>Low</span><b class="num">${aud(lo)}</b></div><div><span>High</span><b class="num">${aud(hi)}</b></div>${cmRow && (cmRow[0] || cmRow[1]) ? `<div><span>Cardmarket 30d</span><b class="num">${cmRow[1] ? aud(eurAud(cmRow[1])) : '–'}</b></div>` : `<div><span>Tracked</span><b class="num">${all.length} days</b></div>`}</div>`
    : now == null ? '<p class="pc-note">Nobody lists a price for this version yet. You can set your own under Paid, grade and own price.</p>'
    : cur?.pr?.src === 'manual' ? '' : '<p class="pc-note">The price chart starts tomorrow, once there are two days to compare.</p>'}`;
  box.onclick = e => { const r = e.target.closest('[data-pcr]'); if (r) { pc.range = r.dataset.pcr; pc.fresh = true; drawPriceChart(box, cardId, priced, d, fx, pc); } };
  const plot = $('#pc-plot'); if (!plot || pts.length < 2) return;
  const W = plot.clientWidth || 320, H = 150, pad = 8, t0 = +new Date(pts[0][0]), t1 = +new Date(pts[pts.length - 1][0]) || t0 + 1;
  const span = hi - lo || Math.max(hi * 0.1, 1), ylo = lo - span * 0.12, yhi = hi + span * 0.12;
  const X = p => (t1 === t0 ? 0 : (+new Date(p[0]) - t0) / (t1 - t0)) * W, Y = v => pad + (1 - (v - ylo) / (yhi - ylo)) * (H - pad * 2);
  const xy = pts.map(p => [X(p), Y(p[1])]);
  // smooth line through the points (monotone-ish cubic)
  let path = `M${xy[0][0].toFixed(1)} ${xy[0][1].toFixed(1)}`;
  for (let i = 1; i < xy.length; i++) { const [x0, y0] = xy[i - 1], [x1, y1] = xy[i], mx = (x0 + x1) / 2; path += ` C${mx.toFixed(1)} ${y0.toFixed(1)} ${mx.toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`; }
  const area = `${path} L${W} ${H} L0 ${H} Z`, base = Y(pts[0][1]);
  plot.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="Price chart from ${esc(fmtDay(pts[0][0]))} to ${esc(fmtDay(pts[pts.length - 1][0]))}, low ${aud(lo)}, high ${aud(hi)}" role="img">
      <defs><linearGradient id="pca" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      <line x1="0" x2="${W}" y1="${base.toFixed(1)}" y2="${base.toFixed(1)}" class="pc-base"/>
      <path d="${area}" fill="url(#pca)"/>
      <path d="${path}" class="pc-line" pathLength="1" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${xy[xy.length - 1][0].toFixed(1)}" cy="${xy[xy.length - 1][1].toFixed(1)}" r="4" class="pc-end"/>
      <g id="pc-cross" style="display:none"><line y1="0" y2="${H}" class="pc-xl"/><circle r="5" class="pc-dot"/></g>
    </svg><div class="pc-axis"><span>${esc(fmtDay(pts[0][0]))}</span><span>${esc(fmtDay(pts[pts.length - 1][0]))}</span></div>`;
  const cross = plot.querySelector('#pc-cross'), lbl = $('#pc-lbl'), val = $('#pc-val'), dl = $('#pc-delta');
  const restore = () => { cross.style.display = 'none'; lbl.textContent = title; val.textContent = now != null ? aud(now) : 'No price'; dl.innerHTML = deltaTxt; dl.className = 'pc-delta ' + dCls; };
  const scrub = e => {
    const r = plot.getBoundingClientRect(), x = Math.min(W, Math.max(0, e.clientX - r.left));
    let k = 0; for (let i = 1; i < xy.length; i++) if (Math.abs(xy[i][0] - x) < Math.abs(xy[k][0] - x)) k = i;
    cross.style.display = ''; cross.querySelector('line').setAttribute('x1', xy[k][0]); cross.querySelector('line').setAttribute('x2', xy[k][0]);
    cross.querySelector('circle').setAttribute('cx', xy[k][0]); cross.querySelector('circle').setAttribute('cy', xy[k][1]);
    lbl.textContent = fmtDay(pts[k][0], true); val.textContent = aud(pts[k][1]);
    const ch = pts[k][1] - pts[0][1], c = Math.abs(ch) < 0.005 ? 'flat' : ch > 0 ? 'up' : 'down';
    dl.className = 'pc-delta ' + c; dl.innerHTML = k ? `${c === 'flat' ? '' : c === 'up' ? '▲ ' : '▼ '}${aud(Math.abs(ch))} <span>from ${esc(fmtDay(pts[0][0]))}</span>` : '<span>Start of range</span>';
  };
  plot.onpointerdown = e => { plot.setPointerCapture?.(e.pointerId); scrub(e); };
  plot.onpointermove = scrub;
  plot.onpointerup = plot.onpointerleave = plot.onpointercancel = restore;
}

function deltaSince(points, days) {
  if (!points || points.length < 2) return null;
  const cut = new Date(Date.now() - days * DAY); const cs = `${cut.getFullYear()}-${String(cut.getMonth() + 1).padStart(2, '0')}-${String(cut.getDate()).padStart(2, '0')}`;
  const base = [...points].reverse().find(p => p[0] <= cs) || points[0];
  const now = points[points.length - 1][1];
  return { abs: now - base[1], pct: base[1] ? (now - base[1]) / base[1] * 100 : 0, from: base[0] };
}

/* ---------- set model ---------- */
function isBase(card, set) { return /^\d+$/.test(card.localId) && parseInt(card.localId, 10) <= (set.cardCount?.official || 0); }
function computeSet(set, details, fx) {
  learnVersions(set, details);
  let baseOwned = 0, baseTotal = 0, mOwned = 0, mTotal = 0, value = 0, missingValue = 0;
  const rows = set.cards.map(c => {
    const d = details[c.id];
    const vs = variantsFor(c.id, d, c.setId || set.id);
    let ownedAny = false, ownedAll = true, best = null, ownedBest = null;
    const vrows = vs.map(v => {
      const q = qty(c.id, v.key), pr = priceFor(c.id, v.key, d, fx);
      if (q) { ownedAny = true; if (pr) { value += pr.aud * q; if (ownedBest == null || pr.aud > ownedBest) ownedBest = pr.aud; } } else { ownedAll = false; if (pr) missingValue += pr.aud; }
      if (pr && (best == null || pr.aud > best)) best = pr.aud;
      mTotal++; if (q) mOwned++;
      return { ...v, q, pr };
    });
    if (isBase(c, set)) { baseTotal++; if (ownedAny) baseOwned++; }
    return { c, d, vrows, ownedAny, ownedAll, best, ownedBest };
  });
  if (!baseTotal) { baseTotal = set.cardCount?.official || rows.length; baseOwned = rows.filter(r => r.ownedAny).length; }
  return { rows, baseOwned, baseTotal, mOwned, mTotal, value, missingValue };
}
const topOf = m => m.rows.filter(r => r.ownedAny && r.c.image).sort((a, b) => (b.ownedBest ?? -1) - (a.ownedBest ?? -1)).slice(0, 5)
  .map(r => ({ id: r.c.id, name: r.c.name, image: r.c.image, aud: r.ownedBest }));
function storeSummary(set, m, complete) {
  const top = topOf(m);
  S.summaries[set.id] = { name: set.name, logo: set.logo || '', base: [m.baseOwned, m.baseTotal], master: [m.mOwned, m.mTotal], value: m.value, complete, top, t: Date.now(), vt: complete ? Date.now() : S.summaries[set.id]?.vt };
  if (complete) for (const r of m.rows) for (const v of r.vrows) if (v.q && v.pr && v.pr.src !== 'manual') recordPrice(r.c.id + '|' + v.key, v.pr.aud);
  save();
}

/* ---------- want list, paid prices, movers, share links ---------- */
const GRADES = ['Raw', 'PSA 10', 'PSA 9', 'PSA 8', 'PSA 7', 'BGS 10', 'BGS 9.5', 'BGS 9', 'CGC 10', 'CGC 9.5', 'CGC 9', 'Other graded'];
const setOf = id => id.replace(/-[^-]+$/, '');
const versionOf = (vkey, d) => (d && variantsFor(d.id, d, cardSetId(d)).find(v => v.key === vkey)) || { key: vkey, label: VLABEL[vkey] || S.names?.[vkey] || vkey };
const keyShort = (vkey, d) => vShort(versionOf(vkey, d));
const lastPrice = key => { const ov = S.priceOverride[key]; if (ov != null && ov !== '') return +ov; const h = S.ph[key]; return h?.length ? h[h.length - 1][1] : null; };
function paidSummary() {
  let paid = 0, value = 0, n = 0;
  for (const [k, pd] of Object.entries(S.paid || {})) {
    if (pd?.paid == null) continue; const [id, v] = k.split('|'); const q = qty(id, v); if (!q) continue;
    const pr = lastPrice(k); if (pr == null) continue;
    paid += pd.paid * q; value += pr * q; n += q;
  }
  return n ? { paid, value, pl: value - paid, pct: paid ? (value - paid) / paid * 100 : 0, n } : null;
}
function movers() {
  const out = [];
  for (const [id, vs] of Object.entries(S.cards)) for (const [v, q] of Object.entries(vs)) {
    if (!q) continue; const h = S.ph[id + '|' + v]; if (!h || h.length < 2) continue;
    const dl = deltaSince(h, 7); if (!dl || dl.from === h[h.length - 1][0] || Math.abs(dl.pct) < 0.5 || Math.abs(dl.abs) < 0.05) continue;
    out.push({ id, v, now: h[h.length - 1][1], ...dl });
  }
  out.sort((a, b) => b.pct - a.pct);
  return { up: out.filter(x => x.pct > 0).slice(0, 3), down: out.filter(x => x.pct < 0).reverse().slice(0, 3) };
}
async function wantRows(fx) {
  const ids = Object.keys(S.want || {}); const rows = [];
  await pool(ids, 6, async id => {
    const w = S.want[id]; let d = null; try { d = await getCard(id); } catch {}
    const pr = priceFor(id, w.v, d, fx); if (pr && pr.src !== 'manual') recordPrice(id + '|' + w.v, pr.aud);
    rows.push({ id, w, d, pr, name: d?.name || w.name || id, image: d?.image || w.image || '', set: d?.set?.name || '', hit: w.target != null && pr && pr.aud <= w.target });
  });
  return rows.sort((a, b) => (b.hit - a.hit) || (a.w.at || '').localeCompare(b.w.at || ''));
}
async function fillHomeExtras(fx, tok) {
  const box = $('#extras'); if (!box) return;
  const mv = movers(), want = await wantRows(fx);
  const metaIds = [...new Set([...mv.up, ...mv.down].map(x => x.id))]; const meta = {};
  await pool(metaIds, 6, async id => { try { meta[id] = await getCard(id); } catch {} });
  if (tok !== routeToken) return;
  const hits = want.filter(r => r.hit);
  const mrow = x => { const d = meta[x.id]; const c = x.abs > 0 ? 'up' : 'down'; return `<button class="mover" data-card="${esc(x.id)}"><span class="mthumb">${artImg(d?.image, 'low')}</span><span class="mname">${esc(d?.name || x.id)}<span class="small">${esc(keyShort(x.v, d))} · ${aud(x.now)}</span></span><span class="mchg ${c}">${c === 'up' ? '▲' : '▼'} ${Math.abs(x.pct).toFixed(1)}%</span></button>`; };
  // a price alert sits up top; movers and the want list come after your sets
  const al = $('#alerts');
  if (al) { al.innerHTML = hits.length ? `<button class="alertbar" data-jump="want">${icon('bell-ringing', 'on')}<b>${hits.length} want list ${hits.length === 1 ? 'card is' : 'cards are'} under your price</b><span>${hits.slice(0, 2).map(r => esc(r.name)).join(', ')}${hits.length > 2 ? ' and more' : ''}</span></button>` : ''; al.onclick = e => { if (e.target.closest('[data-jump]')) $('#want')?.scrollIntoView({ behavior: 'smooth' }); }; }
  box.innerHTML = `
    ${mv.up.length || mv.down.length ? `<div class="sec"><h2>Movers this week</h2><span class="small">Your cards</span></div>
      <div class="movers">${mv.up.length ? `<div class="mcol"><div class="mhd up">Up</div>${mv.up.map(mrow).join('')}</div>` : ''}${mv.down.length ? `<div class="mcol"><div class="mhd down">Down</div>${mv.down.map(mrow).join('')}</div>` : ''}</div>` : ''}
    <div class="sec" id="want"><h2>Want list</h2>${want.length ? '<button id="sharewant">Share</button>' : ''}</div>
    ${want.length ? `<div class="wantlist">${want.map(r => `<button class="wrow ${r.hit ? 'hit' : ''}" data-card="${esc(r.id)}"><span class="mthumb">${artImg(r.image, 'low')}</span>
        <span class="mname">${esc(r.name)}<span class="small">${esc(r.set)}${r.set ? ' · ' : ''}${esc(keyShort(r.w.v, r.d))}</span></span>
        <span class="wprice"><b class="num">${r.pr ? aud(r.pr.aud) : '–'}</b><span class="small">${r.w.target != null ? (r.hit ? 'under ' : 'alert under ') + aud(r.w.target) : 'no alert set'}</span></span></button>`).join('')}</div>`
      : `<div class="wempty">Tap <b>Add to want list</b> on any card to track it here. Set a price and the app flags it when the market drops under it.</div>`}`;
  box.onclick = e => {
    const c = e.target.closest('[data-card]'); if (c) { openCard(c.dataset.card, null, null, fx, () => route()); return; }
    if (e.target.closest('[data-jump]')) $('#want')?.scrollIntoView({ behavior: 'smooth' });
    if (e.target.closest('#sharewant')) openShare('want', '', 'Want list');
  };
  // one toast per card per day for new price hits
  const seen = (S.seen ||= {}).alerted ||= {}, t = today(), fresh = hits.filter(r => seen[r.id] !== t);
  if (fresh.length) { fresh.forEach(r => seen[r.id] = t); save(); toast(fresh.length === 1 ? `Price alert: ${fresh[0].name} is ${aud(fresh[0].pr.aud)}` : `Price alert: ${fresh.length} want list cards are under your price`); }
}

// shares: read-only snapshots anyone with the link can open; revoking deletes them
const shareUrl = id => location.origin + location.pathname.replace(/[^/]*$/, '') + 'share.html?s=' + encodeURIComponent(id);
const newShareId = () => { const a = new Uint8Array(12); crypto.getRandomValues(a); return [...a].map(b => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 56]).join(''); };
async function buildShare(kind, scope) {
  const fx = await getFx(), r2 = v => v == null ? null : Math.round(v * 100) / 100;
  const owner = (S.settings.shareName || '').trim();
  if (kind === 'set') {
    const set = await getSet(scope), det = {};
    await pool(set.cards, CARD_POOL, async c => { try { det[c.id] = await getCard(c.id); } catch {} });
    const m = computeSet(set, det, fx);
    return { kind, owner, title: set.name, set: { name: set.name, logo: set.logo || '', logoSrc: LOCAL_LOGOS.has(set.id) ? new URL(`logos/${set.id}.webp`, location.href).href : set.logo ? set.logo + '.webp' : '', serie: set.serie?.name || '' }, at: today(),
      stats: { base: [m.baseOwned, m.baseTotal], master: [m.mOwned, m.mTotal], value: r2(m.value), cards: m.rows.filter(r => r.ownedAny).length },
      cards: m.rows.map(r => ({ id: r.c.id, n: r.c.name, no: r.c.localId, img: r.c.image || '', v: r.vrows.map(v => [vShort(v), v.q, r2(v.pr?.aud)]) })) };
  }
  if (kind === 'want') {
    const rows = await wantRows(fx);
    return { kind, owner, title: 'Want list', at: today(), stats: { cards: rows.length },
      cards: rows.map(r => ({ id: r.id, n: r.name, no: r.d?.localId || '', img: r.image, s: r.set, v: [[keyShort(r.w.v, r.d), 0, r2(r.pr?.aud)]], t: r.w.target })) };
  }
  const ids = Object.keys(S.cards).filter(id => Object.values(S.cards[id]).some(q => q > 0)), det = {};
  await pool(ids, 6, async id => { try { det[id] = await getCard(id); } catch {} });
  let value = 0, count = 0;
  const cards = ids.map(id => {
    const d = det[id], vs = variantsFor(id, d, setOf(id)).filter(v => qty(id, v.key));
    const v = vs.map(x => { const pr = priceFor(id, x.key, d, fx), q = qty(id, x.key); if (pr) value += pr.aud * q; count += q; return [vShort(x), q, r2(pr?.aud)]; });
    return { id, n: d?.name || id, no: d?.localId || '', img: d?.image || '', s: d?.set?.name || '', v, top: Math.max(0, ...v.map(x => x[2] || 0)) };
  }).sort((a, b) => b.top - a.top);
  return { kind, owner, title: 'Collection', at: today(), stats: { cards: count, unique: cards.length, sets: new Set(ids.map(setOf)).size, value: r2(value) }, cards };
}
let shareRefreshT = 0;
async function refreshShares(force) {
  if (!S.myShares?.length || !cloud.status().signedIn) return;
  if (!force && Date.now() - shareRefreshT < 5 * 60e3) return;
  shareRefreshT = Date.now();
  for (const sh of S.myShares) { const data = await buildShare(sh.kind, sh.scope); await cloud.shares.save({ id: sh.id, kind: sh.kind, scope: sh.scope || null, title: data.title, data }); }
}
function openShare(kind, scope, title) {
  const st = cloud.status();
  if (!st.enabled || !st.signedIn) { toast('Sign in to Cloud backup first, then you can share'); location.hash = '#/settings'; return; }
  const existing = (S.myShares || []).find(x => x.kind === kind && (x.scope || '') === (scope || ''));
  const draw = (sh, busy) => {
    sheetBody.innerHTML = `<div class="sharebox"><h2 id="sheet-title" class="title">Share ${esc(title.toLowerCase() === 'collection' ? 'your collection' : title)}</h2>
      <p class="sub">Friends get a read-only page with the cards, versions and values. Nothing else in your account is shared, and you can switch the link off any time.</p>
      <label class="shname">Show my name as<input type="text" id="shname" maxlength="30" placeholder="e.g. Chris" value="${esc(S.settings.shareName || '')}"></label>
      ${sh ? `<div class="shlink"><span>${esc(shareUrl(sh.id))}</span></div>
        <div class="row"><button class="btn pri" id="shgo">${navigator.share ? 'Share link' : 'Copy link'}</button>${navigator.share ? '<button class="btn" id="shcopy">Copy</button>' : ''}<a class="btn ghost" href="${esc(shareUrl(sh.id))}" target="_blank" rel="noopener">Open</a></div>
        <div class="row" style="margin-top:14px"><button class="btn" id="shupd" ${busy ? 'disabled' : ''}>${busy ? 'Updating…' : 'Update now'}</button><button class="btn ghost danger" id="shoff">Turn off link</button></div>
        <p class="small" style="margin-top:10px">It updates on its own when your collection syncs.</p>`
      : `<button class="btn pri" id="shmake" ${busy ? 'disabled' : ''}>${busy ? 'Making your link…' : 'Create share link'}</button>`}</div>`;
  };
  openSheet('', null); let sh = existing; draw(sh);
  const saveName = () => { const v = ($('#shname')?.value || '').trim(); if (v !== (S.settings.shareName || '')) { S.settings.shareName = v; save(); } };
  sheetBody.onclick = async e => {
    const id = e.target.id;
    try {
      if (id === 'shmake' || id === 'shupd') {
        saveName(); draw(sh, true);
        const s2 = sh || { id: newShareId(), kind, scope: scope || '' };
        const data = await buildShare(kind, scope); await cloud.shares.save({ id: s2.id, kind, scope: scope || null, title: data.title, data });
        if (!sh) { (S.myShares ||= []).push(s2); save(); sh = s2; }
        draw(sh); toast(id === 'shmake' ? 'Share link ready' : 'Share updated');
      }
      if (id === 'shgo') {
        const url = shareUrl(sh.id);
        if (!navigator.share) return copyLink(url);
        // the share sheet must start straight from the tap; if the phone refuses it, copy the link instead
        try { await navigator.share({ title: `${S.settings.shareName ? S.settings.shareName + "'s " : ''}${title === 'Collection' ? 'Pokémon collection' : title}`, url }); }
        catch (err) { if (err?.name !== 'AbortError') copyLink(url); }
      }
      if (id === 'shcopy') copyLink(shareUrl(sh.id));
      if (id === 'shoff') { await cloud.shares.remove(sh.id); S.myShares = S.myShares.filter(x => x.id !== sh.id); save(); sh = null; draw(sh); toast('Link turned off. It no longer opens.'); }
    } catch (err) { draw(sh); toast('Sharing failed: ' + err.message); }
  };
  sheetBody.onchange = e => { if (e.target.id === 'shname') saveName(); };
}
// copy a share link; where the clipboard is blocked, select the link on screen so a long press copies it
async function copyLink(url) {
  try { await navigator.clipboard.writeText(url); toast('Link copied'); }
  catch {
    const el = $('.shlink span'); if (el) { const r = document.createRange(); r.selectNodeContents(el); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
    toast('Press and hold the link to copy it');
  }
}
function sharesPanelHTML() {
  const list = S.myShares || [];
  return `<p>Send a read-only link to your collection, a set or your want list. Turn any link off and it stops working straight away.</p>
    ${list.length ? `<ul class="shlist">${list.map(x => `<li><span><b>${esc(x.kind === 'set' ? (S.summaries[x.scope]?.name || x.scope) : x.kind === 'want' ? 'Want list' : 'Collection')}</b><span class="small">${x.kind === 'set' ? 'Set' : 'Link'}</span></span><button class="linkbtn" data-shopen="${esc(x.kind)}|${esc(x.scope || '')}">Manage</button></li>`).join('')}</ul>` : ''}
    <div class="row"><button class="btn" data-shopen="collection|">Share my collection</button><button class="btn" data-shopen="want|">Share want list</button></div>
    <p class="small" style="margin-top:8px">To share one set, open it and tap ⋯.</p>`;
}


/* ---------- the binder itself: a cover you open and pages you turn ---------- */
const POCKETS = { 4: [2, 2], 9: [3, 3], 12: [4, 3] };
const binderUI = (() => { try { return Object.assign({ size: 9, mode: 'master' }, JSON.parse(localStorage.getItem('mb-binder') || '{}')); } catch { return { size: 9, mode: 'master' }; } })();
let binderAt = null; // { id, page }: the binder you have open, so a sync or a closed card brings you back to the same page
// a set's cover: its own card art as the material, the logo stamped on it, and your best card in the front window
function binderCover(id, name, logo, sum, { small, wash } = {}) {
  const src = setLogoSrc(id, logo), art = sum?.top?.[0]?.image, r = sum?.master?.[1] ? sum.master : sum?.base?.[1] ? sum.base : null;
  const p = r ? pct(r[0], r[1]) : 0, done = !!(sum?.master?.[1] && sum.master[0] >= sum.master[1]);
  return `<span class="cover ${done ? 'done' : ''} ${small ? 'sm' : ''}">
    ${art || wash ? `<img class="cv-wash" src="${esc(imgUrl(art || wash, 'low'))}" alt="" onerror="this.remove()">` : ''}
    <span class="logo cv-logo">${src ? `<img src="${esc(src)}" alt="" ${LOCAL_LOGOS.has(id) ? '' : `data-png="${esc(logo)}.png"`} onerror="logoFail(this)">` : ''}<span class="ph" data-name="${esc(name)}" ${src ? 'hidden' : ''}>${esc(name)}</span></span>
    <span class="cv-window">${art ? `<img src="${esc(imgUrl(art, 'high'))}" alt="" onerror="this.remove()">` : ''}</span>
    ${small ? '' : `<span class="cv-label"><span>${r ? `${r[0]}/${r[1]}` : esc(name)}</span>${r ? `<span class="bar"><i style="width:${p}%"></i></span><span>${done ? 'Complete' : Math.floor(p) + '%'}</span>` : ''}</span>`}
  </span>`;
}
// what goes in each pocket, in order, for the layout you've picked
const slotsOf = m => binderUI.mode === 'base'
  ? m.rows.map(r => ({ c: r.c, own: r.ownedAny, tag: r.ownedAny ? r.vrows.filter(v => v.q).map(v => vShort(v)).join(' ') : '', k: r.c.id }))
  : m.rows.flatMap(r => r.vrows.map(v => ({ c: r.c, own: !!v.q, tag: vShort(v), q: v.q, k: r.c.id + '|' + v.key })));
async function viewSetBinder(id, tok) {
  const resume = binderAt?.id === id ? binderAt : null, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sum0 = S.summaries[id], opened = Date.now();
  const blankPage = () => { const [c, r] = POCKETS[binderUI.size]; return `<div class="bv-ph"><span></span><span></span></div><div class="bv-grid">${'<div class="bv-pocket empty"></div>'.repeat(c * r)}</div>`; };
  view.innerHTML = `
    <div class="bv-top">
      <a class="bv-back back" href="#/" aria-label="Back">${ui('caret-left')}</a>
      <div class="bv-ttl"><h1>${esc(sum0?.name || 'Binder')}</h1><span class="small" id="bv-count">Opening…</span></div>
      <a class="iconbtn" href="#/set/${encodeURIComponent(id)}" aria-label="Show as a checklist" title="Checklist">${ui('list-checks')}</a>
      <button class="iconbtn" id="bv-opts" aria-label="Binder layout" title="Layout">${ui('grid-four')}</button>
    </div>
    <div class="book" id="book"><div class="bk-board" id="bk-board"></div><div class="bk-stage" id="bk-stage"></div></div>
    <div class="bk-index" id="bk-index"><button class="iconbtn" id="bv-prev" aria-label="Previous page">${ui('caret-left')}</button><div class="bk-scrub"><div class="bk-ticks" id="bk-ticks" aria-hidden="true"></div><input type="range" id="bk-range" min="0" max="0" step="1" value="0" aria-label="Page"></div><button class="iconbtn" id="bv-next" aria-label="Next page">${ui('caret-right')}</button></div>
    <p class="bk-pg num" id="bv-pg" aria-live="polite"></p>`;
  const book = $('#book'), stage = $('#bk-stage'), range = $('#bk-range');
  let two = false, slots = [], n = 1, page = resume?.page || 0, turn = null, coverEl = null;
  const pages = new Map(); // page number -> its element. Moved between the page lying flat and the one turning, never rebuilt, so pictures don't blink
  const setShape = () => { const [c, r] = POCKETS[binderUI.size]; book.style.setProperty('--cols', c); book.style.setProperty('--rows', r); two = innerWidth >= 760; book.classList.toggle('two', two); };
  const el = (cls, html = '') => { const x = document.createElement('div'); x.className = cls; x.innerHTML = html; return x; };
  const step = () => two ? 2 : 1;
  setShape();
  const board = (name, logo, wash) => { const c = binderCover(id, name, logo, S.summaries[id], { wash }); coverEl = el('bk-face bk-cover', c); const w = coverEl.querySelector('.cv-wash'); $('#bk-board').innerHTML = w ? `<img class="cv-wash" src="${esc(w.getAttribute('src'))}" alt="" onerror="this.remove()">` : ''; };
  // one page, as an element
  const pageEl = p => {
    if (p < 0 || p >= n) return el('bv-page bk-none', blankPage());
    if (pages.has(p)) return pages.get(p);
    const per = binderUI.size, sharp = per === 4 || two, pg = slots.slice(p * per, p * per + per); while (pg.length < per) pg.push(null);
    const done = pg.filter(s => s?.own).length, real = pg.filter(Boolean).length;
    const x = el('bv-page', `<div class="bv-ph"><span>Page ${p + 1}</span><span class="${done === real ? 'full' : ''}">${done}/${real}</span></div>
      <div class="bv-grid">${pg.map(s => !s ? '<div class="bv-pocket empty"></div>' : `<button class="bv-pocket ${s.own ? 'own' : 'miss'}" data-card="${esc(s.c.id)}" aria-label="${esc(s.c.name)} number ${esc(s.c.localId)} ${esc(s.tag || '')}, ${s.own ? 'owned' : 'missing'}">
        <span class="noimg">${esc(s.c.name)}</span>${s.c.image ? `<img src="${esc(imgUrl(s.c.image, sharp ? 'high' : 'low'))}" ${sharp ? `style="background-image:url('${esc(imgUrl(s.c.image, 'low'))}')"` : ''} alt="" draggable="false" decoding="async" onerror="this.remove()">` : ''}
        <span class="bv-no">${esc(s.c.localId)}${binderUI.mode === 'master' && s.tag && s.tag !== 'N' ? ' ' + esc(s.tag) : ''}</span>${s.q > 1 ? `<span class="bv-q">×${s.q}</span>` : ''}</button>`).join('')}</div>`);
    pages.set(p, x);
    return x;
  };
  const label = () => {
    const last = two && page + 1 < n;
    $('#bv-pg').textContent = `${last ? `Pages ${page + 1} and ${page + 2}` : `Page ${page + 1}`} of ${n}`;
    $('#bv-prev').disabled = page === 0; $('#bv-next').disabled = page + step() >= n;
    range.value = page; range.setAttribute('aria-valuetext', $('#bv-pg').textContent);
    [...$('#bk-ticks').children].forEach((t, i) => t.classList.toggle('on', i === page || (last && i === page + 1)));
    if (tok === routeToken) binderAt = { id, page };
  };
  // lay the open page (or pair of pages) flat, and get the pictures on either side ready
  const paint = () => {
    turn = null; book.classList.remove('turning');
    stage.replaceChildren(...(two ? [pageEl(page), pageEl(page + 1)] : [pageEl(page)]));
    label();
    for (const p of two ? [page + 2, page + 3, page - 2, page - 1, page + 4, page + 5] : [page + 1, page - 1, page + 2]) if (p >= 0 && p < n) pageEl(p);
    // keep a few pages either side; a 90 page binder doesn't need them all in memory
    for (const p of pages.keys()) if (Math.abs(p - page) > 6) pages.delete(p);
  };
  // p runs from 0 (lying on the right) to 1 (turned over to the left)
  const setP = p => {
    turn.p = p;
    turn.leaf.style.transform = `rotateY(${(-180 * p).toFixed(2)}deg)`;
    const lift = Math.sin(Math.PI * p);
    turn.leaf.style.setProperty('--shade', (lift * .55).toFixed(3));
    turn.leaf.style.setProperty('--sweep', (p * 200 - 100).toFixed(1) + '%');
    stage.style.setProperty('--cast', (lift * .5).toFixed(3));
    if (!two || turn.cover) turn.back.style.opacity = Math.min(1, (1 - p) / .22).toFixed(3); // on a phone the turned page leaves the screen
  };
  const begin = (dir, cover) => {
    if (turn) finish();
    if (!cover && (dir > 0 ? page + step() >= n : page === 0)) return false;
    const to = cover ? page : page + dir * step();
    const leaf = el('bk-leaf'), front = el('bk-face'), back = el('bk-face bk-back');
    let flat;
    if (cover) { flat = two ? [pageEl(page), pageEl(page + 1)] : [pageEl(page)]; front.append(coverEl); back.append(el('bv-page bk-none', '')); }
    else if (two) { flat = dir > 0 ? [pageEl(page), pageEl(to + 1)] : [pageEl(to), pageEl(page + 1)]; front.append(dir > 0 ? pageEl(page + 1) : pageEl(to + 1)); back.append(dir > 0 ? pageEl(to) : pageEl(page)); }
    else { flat = [pageEl(dir > 0 ? to : page)]; front.append(pageEl(dir > 0 ? page : to)); back.append(el('bv-page bk-none', blankPage())); }
    leaf.append(front, back);
    stage.replaceChildren(...flat, leaf);
    turn = { dir, to, leaf, back, p: 0, raf: 0, cover };
    book.classList.add('turning');
    setP(dir > 0 ? 0 : 1);
    return true;
  };
  const finish = () => { if (!turn) return; cancelAnimationFrame(turn.raf); if (turn.goal !== turn.home) page = turn.to; paint(); };
  // let go: the page falls the rest of the way, or back
  const settle = (over, ms = 520) => {
    const t = turn, from = t.p; t.home = t.dir > 0 ? 0 : 1; t.goal = over ? 1 - t.home : t.home;
    const dur = still ? 0 : Math.max(140, ms * Math.abs(t.goal - from)), t0 = performance.now();
    const ease = x => t.from ? 1 - Math.pow(1 - x, 3) : x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    t.from = from > .02 && from < .98;
    const tick = now => {
      if (turn !== t) return;
      if (tok !== routeToken) return;
      const x = dur ? Math.min(1, Math.max(0, now - t0) / dur) : 1;
      setP(from + (t.goal - from) * ease(x));
      if (x < 1) t.raf = requestAnimationFrame(tick); else finish();
    };
    t.raf = requestAnimationFrame(tick);
  };
  const flip = dir => { if (begin(dir)) { if (navigator.vibrate) navigator.vibrate(6); settle(true); } };

  // opening: the closed binder shows straight away while the cards load behind it, then the cover swings open
  board(sum0?.name || '', sum0?.logo || '');
  if (resume) stage.replaceChildren(el('bv-page', blankPage()));
  else { const under = el('bv-page bk-none', blankPage()); stage.replaceChildren(...(two ? [el('bv-page bk-none', blankPage())] : []), under); coverEl.classList.add('shut'); stage.append(coverEl); }
  const [set, fx] = await Promise.all([getSet(id), getFx()]);
  if (tok !== routeToken) return;
  $('.bv-ttl h1').textContent = set.name;
  if (!sum0) { const had = coverEl.isConnected; const old = coverEl; board(set.name, set.logo, set.cards.find(c => c.image && !isBase(c, set))?.image || set.cards.find(c => c.image)?.image); if (had) { coverEl.classList.add('shut'); old.replaceWith(coverEl); } }
  const details = {};
  await pool(set.cards, CARD_POOL, async c => { try { details[c.id] = await getCard(c.id); } catch {} }, (d, t) => { if (tok === routeToken && Date.now() - opened > 600 && $('#bv-count')) $('#bv-count').textContent = `Getting cards ${d} of ${t}`; });
  if (tok !== routeToken) return;
  let model;
  const load = () => {
    const m = computeSet(set, details, fx);
    slots = slotsOf(m); model = m;
    const per = binderUI.size; n = Math.max(1, Math.ceil(slots.length / per));
    page = Math.min(page, n - 1); if (two) page -= page % 2;
    pages.clear();
    // the binder has every card's versions, so the home screen can show true master progress. Skipped if any failed to load
    if (sum0 && set.cards.every(c => details[c.id])) storeSummary(set, m, true);
    $('#bv-count').textContent = `${slots.filter(s => s.own).length} of ${slots.length} pockets filled`;
    range.max = n - 1; range.step = step();
    $('#bk-ticks').innerHTML = Array.from({ length: n }, (_, p) => { const pg = slots.slice(p * per, p * per + per), f = pg.filter(s => s.own).length / (pg.length || 1); return `<i class="${f >= 1 ? 'full' : ''}" style="--f:${f.toFixed(2)}"></i>`; }).join('');
    $('#bk-index').classList.toggle('dense', n > 45);
  };
  load();
  if (resume || still) paint();
  else {
    label();
    // the first page's pictures get a moment to arrive, so the cover opens onto cards rather than gaps
    const pics = [...pageEl(page).querySelectorAll('img'), ...(two ? pageEl(page + 1).querySelectorAll('img') : [])];
    await Promise.race([Promise.all(pics.map(i => i.decode().catch(() => {}))), new Promise(r => setTimeout(r, 900))]);
    await new Promise(r => setTimeout(r, Math.max(0, 420 - (Date.now() - opened))));
    if (tok !== routeToken) return;
    if (!turn && coverEl.classList.contains('shut')) { coverEl.classList.remove('shut'); begin(1, true); settle(true, 820); }
  }

  // cards you just added drop into their pockets; if that fills the page, foil runs across it pocket by pocket
  const landed = (at, wasDone) => {
    const per = binderUI.size, mine = at.filter(i => { const p = Math.floor(i / per); return p === page || (two && p === page + 1); });
    for (const i of mine) { const pg = pageEl(Math.floor(i / per)), b = pg.querySelectorAll('.bv-pocket')[i % per]; pg.classList.add('slotting'); b.classList.add('slot'); setTimeout(() => { b.classList.remove('slot'); pg.classList.remove('slotting'); }, 1100); }
    if (navigator.vibrate) navigator.vibrate(10);
    const full = [...new Set(mine.map(i => Math.floor(i / per)))].filter(p => slots.slice(p * per, p * per + per).every(s => s.own));
    if (!wasDone && model.mOwned >= model.mTotal) { setTimeout(() => { if (tok === routeToken) celebrate(`${set.name} master set complete`, `Every version of all ${model.rows.length} cards.`, binderCover(id, set.name, set.logo, S.summaries[id])); }, 900); return; }
    if (full.length) setTimeout(() => {
      if (tok !== routeToken) return;
      for (const p of full) { const pg = pageEl(p); pg.querySelectorAll('.bv-pocket').forEach((b, i) => b.style.setProperty('--i', i)); pg.classList.add('filled'); $('#bk-ticks').children[p]?.classList.add('pop'); setTimeout(() => pg.classList.remove('filled'), 2200); }
      if (navigator.vibrate) navigator.vibrate([10, 50, 10, 50, 16]);
      const pl = $('#bv-pg'); pl.textContent = `Page ${full[0] + 1} complete`; pl.classList.add('foiltext'); setTimeout(() => { if (tok === routeToken) { pl.classList.remove('foiltext'); label(); } }, 2600);
    }, 620);
  };

  // drag a page over with a finger
  let drag = null, quiet = 0;
  stage.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button) return;
    if (coverEl.classList.contains('shut')) return;
    if (turn?.cover) finish();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), lx: e.clientX, v: 0, on: false };
  });
  stage.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y, now = performance.now();
    if (!drag.on) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      if (!begin(dx < 0 ? 1 : -1)) { drag = null; return; }
      drag.on = true; drag.x = e.clientX; try { stage.setPointerCapture(e.pointerId); } catch {}
      return;
    }
    drag.v = drag.v * .6 + (e.clientX - drag.lx) / Math.max(1, now - drag.t) * .4; drag.lx = e.clientX; drag.t = now;
    const f = Math.min(1, Math.max(0, (turn.dir > 0 ? -1 : 1) * (e.clientX - drag.x) / (stage.clientWidth * .92)));
    setP(turn.dir > 0 ? f : 1 - f);
  });
  const drop = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null; if (!d.on || !turn) return;
    quiet = performance.now();
    const f = turn.dir > 0 ? turn.p : 1 - turn.p, push = (turn.dir > 0 ? -d.v : d.v);
    settle(e.type === 'pointerup' && push > -.15 && (f > .32 || push > .35), 460);
  };
  stage.addEventListener('pointerup', drop); stage.addEventListener('pointercancel', drop);
  stage.addEventListener('click', e => {
    if (performance.now() - quiet < 350) return;
    const c = e.target.closest('.bv-pocket[data-card]'); if (c && !turn) openCard(c.dataset.card, set, details, fx, () => {
      if (tok !== routeToken) return;
      const had = new Set(slots.filter(s => s.own).map(s => s.k)), wasDone = model.mOwned >= model.mTotal;
      load(); paint();
      const fresh = slots.map((s, i) => [s, i]).filter(([s]) => s.own && !had.has(s.k));
      if (fresh.length) landed(fresh.map(f => f[1]), wasDone);
    });
  });
  $('#bv-prev').onclick = () => flip(-1); $('#bv-next').onclick = () => flip(1);
  range.oninput = () => { if (turn) finish(); const p = Math.min(n - 1, +range.value); page = two ? p - p % 2 : p; paint(); };
  $('#bv-opts').onclick = () => {
    openSheet(`<h2 id="sheet-title" class="title">Binder layout</h2><div class="bv-ctl">
      <div><p class="small">Pockets per page</p><div class="fseg" role="group" aria-label="Pockets per page">${[4, 9, 12].map(k => `<button data-size="${k}" aria-pressed="${binderUI.size === k}">${k}</button>`).join('')}</div></div>
      <div><p class="small">What gets a pocket</p><div class="fseg" role="group" aria-label="What gets a pocket">${[['base', 'One per card'], ['master', 'Every version']].map(([k, l]) => `<button data-mode="${k}" aria-pressed="${binderUI.mode === k}">${l}</button>`).join('')}</div></div></div>`);
    sheetBody.onclick = e => {
      const sz = e.target.closest('[data-size]'), md = e.target.closest('[data-mode]'); if (!sz && !md) return;
      const first = page * binderUI.size; // stay near the same cards when the page size changes
      if (sz) { binderUI.size = +sz.dataset.size; page = Math.floor(first / binderUI.size); } else { binderUI.mode = md.dataset.mode; page = 0; }
      try { localStorage.setItem('mb-binder', JSON.stringify(binderUI)); } catch {}
      sheetBody.querySelectorAll('[data-size]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.size === binderUI.size));
      sheetBody.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === binderUI.mode));
      setShape(); load(); paint();
    };
  };
  const onSize = () => { if (tok !== routeToken) return removeEventListener('resize', onSize); const was = two; setShape(); if (was !== two) { load(); paint(); } };
  addEventListener('resize', onSize);
}

// fill missing set logos from the second source whenever a screen renders
{ let t; new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => fillAltLogos(view), 120); }).observe(view, { childList: true, subtree: true }); }
/* ---------- collect by Pokémon: every card of one Pokémon, across every set ---------- */
// names come from the bundled Pokédex list; cards come from the card database's Pokédex index (dex-ids/<n>)
let dexNames = null;
async function getDex() { if (!dexNames) { try { dexNames = await cached('dexnames:v1', 'pokedex.json', 30 * DAY); } catch { dexNames = []; } } return dexNames; }
const dexName = n => dexNames?.[n - 1] || `Pokémon #${n}`;
const dexNo = n => '#' + String(n).padStart(4, '0');
// which Pokédex numbers a card's name refers to, longest name first so "Porygon-Z" isn't read as Porygon,
// "Mime Jr." isn't Mr. Mime and "Mewtwo" isn't Mew. Handles owners, regions and suffixes ("Blaine's Growlithe",
// "Hisuian Growlithe", "Mega Golisopod ex") because it looks for the whole Pokémon name anywhere in the card name.
const dexKey = s => ' ' + String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/♀/g, ' f ').replace(/♂/g, ' m ').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
let dexKeys = null;
function dexOfName(name) {
  if (!dexNames?.length) return [];
  dexKeys ||= dexNames.map((d, i) => [dexKey(d), i + 1]).sort((a, b) => b[0].length - a[0].length);
  let s = dexKey(name); const out = [];
  for (const [k, n] of dexKeys) if (s.includes(k)) { out.push(n); s = s.split(k).join(' | '); }
  return out;
}
// The card database's Pokédex index (dex-ids/<n>) only holds cards it has tagged with a Pokédex number, and new
// sets often arrive untagged for weeks (Delta Reign landed with none). So also search by name and keep the cards
// whose name is this Pokémon, and drop the odd card the database tagged with the wrong number.
async function getMon(n, force) {
  await getDex();
  const name = dexNames[n - 1];
  const word = name ? name.replace(/[♀♂]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort((a, b) => b.length - a.length)[0] : '';
  const [byDex, byName] = await Promise.all([
    cached('mon:' + n, `${API}/dex-ids/${n}`, TTL.set, { force }).catch(() => null),
    word ? cached('monname:' + word.toLowerCase(), `${API}/cards?name=${encodeURIComponent(word)}`, TTL.set, { force }).catch(() => null) : null
  ]);
  if (!byDex && !byName) throw new Error('offline');
  const seen = new Set(), cards = [];
  for (const c of byDex?.cards || []) {
    const ns = dexOfName(c.name);
    // tagged with the wrong Pokémon, e.g. a Lapras filed under Magikarp (group cards like "Terapagos & Friends" stay)
    if (ns.length === 1 && ns[0] !== n && !c.name.includes('&')) continue;
    seen.add(c.id); cards.push(c);
  }
  for (const c of Array.isArray(byName) ? byName : []) if (!seen.has(c.id) && dexOfName(c.name).includes(n)) { seen.add(c.id); cards.push(c); }
  return { ...(byDex || {}), cards };
}
// a card with great art for each, so there's something to look at before you've collected any
const POPULAR = { 25: 'sv/sv08/238', 6: 'sv/sv03.5/199', 133: 'sv/sv08.5/167', 197: 'sv/sv08.5/161', 94: 'sv/sv05/193', 151: 'sv/sv04.5/232', 384: 'swsh/swsh7/218', 249: 'swsh/swsh12/186', 448: 'me/me01/179', 150: 'sv/sv10/231', 143: 'sv/sv04.5/202', 700: 'sv/sv08.5/156' };
const popularTiles = () => Object.keys(POPULAR).map(Number).filter(n => !isFollowed(n)).map(n => monTile(n)).join('');
const MONSUM = 'mb-monsum';
const monSums = () => { try { return JSON.parse(localStorage.getItem(MONSUM)) || {}; } catch { return {}; } };
function saveMonSum(n, s) { const all = monSums(); all[n] = s; try { localStorage.setItem(MONSUM, JSON.stringify(all)); } catch {} }
// every set in release order (oldest first), so a Pokémon's cards read like its history
async function setIndex() {
  const series = await getSeriesFull(); const idx = {}; let o = 0;
  [...series].reverse().forEach(s => (s.sets || []).forEach(x => { idx[x.id] = { o: o++, name: x.name, serie: s.name, official: x.cardCount?.official }; }));
  return idx;
}
const cardSetId = c => c.localId && c.id.endsWith('-' + c.localId) ? c.id.slice(0, -(c.localId.length + 1)) : setOf(c.id);
const isFollowed = n => !!S.mons?.[n];
// the three ways to browse are the page's heading: the one you're on is lit, the others sit beside it
const monTabs = on => `<h1 class="vh">${{ sets: 'Sets', mons: 'Pokémon', colls: 'Collections' }[on]}</h1><div class="headtabs" role="tablist"><a href="#/sets" role="tab" aria-selected="${on === 'sets'}">Sets</a><a href="#/mons" role="tab" aria-selected="${on === 'mons'}">Pokémon</a><a href="#/colls" role="tab" aria-selected="${on === 'colls'}">Collections</a></div>`;
// the Pokémon's own card, not a Trainer that mentions it (Charizard Spirit Link)
function monPic(name, cards) {
  const own = new RegExp('(^|\\s)' + normName(name) + '( (ex|gx|v|vmax|vstar|star))?$'), pics = [...cards].reverse().filter(c => c.image);
  return (pics.find(c => own.test(normName(c.name))) || pics[0])?.image || '';
}
// a Pokémon is shown by its artwork: the picture from its best card, cropped in past the frame
function monTile(n, sum) {
  const c = sum?.cards?.[1] ? sum.cards : null, img = sum?.img || (POPULAR[n] ? 'https://assets.tcgdex.net/en/' + POPULAR[n] : '');
  return `<a class="montile" href="#/mon/${n}" ${img ? '' : `data-need="${n}"`}><span class="mt-no num" aria-hidden="true">${dexNo(n)}</span>${artImg(img, 'high')}
    <span class="mt-tx"><b>${esc(dexName(n))}</b>${c ? `<span class="num">${c[0]}/${c[1]}${sum.value ? ' · ' + money(sum.value) : ''}</span><span class="bar" aria-hidden="true"><i style="width:${pct(c[0], c[1])}%"></i></span>` : ''}</span></a>`;
}
// Pokémon you haven't opened yet have no picture saved, so find one
function dressMons(box, max = 8) {
  const tok = routeToken;
  return pool([...box.querySelectorAll('[data-need]')].slice(0, max), 3, async a => {
    if (tok !== routeToken || !a.isConnected) return;
    const n = +a.dataset.need, mon = await getMon(n).catch(() => null), idx = mon && await setIndex().catch(() => null);
    const img = idx && monPic(dexName(n), mon.cards.filter(c => idx[cardSetId(c)]));
    if (img && a.isConnected) { a.removeAttribute('data-need'); a.querySelector('.mt-no').insertAdjacentHTML('afterend', artImg(img, 'high')); }
  });
}
async function viewMons(tok) {
  view.innerHTML = `${monTabs('mons')}
    <input class="field" id="q" type="search" placeholder="Name or number, e.g. Gengar" autocomplete="off" aria-label="Find a Pokémon by name or Pokédex number">
    <div id="monlist"><p class="loading">Loading Pokédex…</p></div>`;
  const dex = await getDex();
  if (tok !== routeToken) return;
  const sums = monSums(), box = $('#monlist');
  const followed = Object.keys(S.mons || {}).map(Number).sort((a, b) => (S.mons[b].t || 0) - (S.mons[a].t || 0));
  let dressT;
  const render = raw => {
    clearTimeout(dressT);
    const q = normName(raw), qn = /^#?\d+$/.test(raw.trim()) ? parseInt(raw.replace('#', ''), 10) : null;
    if (!q) {
      box.innerHTML = `${followed.length ? `<div class="sec"><h2>Collecting</h2><span class="small">${followed.length}</span></div><div class="mongrid">${followed.map(n => monTile(n, sums[n])).join('')}</div>` : `<div class="hint"><div><b>Collect one Pokémon</b><br>Pick a Pokémon to see every card it has ever had, across every set and promo, oldest first. Tick what you own just like in a set.</div></div>`}
        <div class="sec"><h2>Popular picks</h2></div>
        <div class="mongrid sm">${popularTiles()}</div>`;
      dressMons(box);
      return;
    }
    const hits = [];
    dex.forEach((name, i) => { const n = i + 1, nn = normName(name); if (qn === n || nn.includes(q)) hits.push([qn === n ? -1 : nn.startsWith(q) ? 0 : 1, n]); });
    hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    box.innerHTML = hits.length ? `<div class="mongrid">${hits.slice(0, 40).map(([, n]) => monTile(n, sums[n])).join('')}</div>` : '<div class="empty" style="margin-top:20px">No Pokémon match that.</div>';
    clearTimeout(dressT); dressT = setTimeout(() => dressMons(box), 400);
  };
  render('');
  $('#q').addEventListener('input', e => render(e.target.value));
}
const monUI = { filter: 'all', sort: 'old', q: '' };
async function viewMon(n, tok) {
  n = parseInt(n, 10);
  if (!(n > 0)) { location.hash = '#/mons'; return; }
  view.innerHTML = skeleton('Finding every card');
  const [mon, idx, fx] = await Promise.all([getMon(n), setIndex(), getFx(), getDex()]);
  if (tok !== routeToken) return;
  const name = dexName(n);
  // the card database also lists TCG Pocket (digital) cards here: keep only sets we show
  const cards = (mon.cards || []).map(c => { const sid = cardSetId(c), si = idx[sid]; return si ? { ...c, setId: sid, setName: si.name, o: si.o } : null; }).filter(Boolean);
  const nsets = new Set(cards.map(c => c.setId)).size;
  const pseudo = { id: 'mon-' + n, name, cards, cardCount: { official: 0, total: cards.length } };
  const details = {};
  await Promise.all(cards.map(async c => { const hit = mem.get('card:' + c.id) || await idb.get('card:' + c.id); if (hit) { details[c.id] = hit.v; if (!mem.has('card:' + c.id)) mem.set('card:' + c.id, hit); } }));
  if (tok !== routeToken) return;
  const stale = cards.filter(c => { const h = mem.get('card:' + c.id); return !details[c.id] || !h || Date.now() - h.t > TTL.card; });
  const hero = monSums()[n]?.img || monPic(name, cards);
  monUI.q = '';
  const followBtn = () => `<button class="binderbtn followbtn" id="follow" aria-pressed="${isFollowed(n)}">${isFollowed(n) ? ui('check') + 'Collecting' : ui('plus') + 'Collect'}</button>`;
  view.innerHTML = `
    <header class="shero covered">
      <div class="wash ${hero ? '' : 'fallback'}" ${hero ? `style="background-image:url('${esc(imgUrl(hero, 'low'))}')"` : ''}></div>
      <a class="back" href="#/mons" aria-label="Back to Pokémon">${ui('caret-left')}</a>
      ${followBtn()}
      <div class="sh-top">
        ${hero ? `<span class="sh-sleeve"><img src="${esc(imgUrl(hero, 'high'))}" alt="" onerror="this.parentElement.remove()"></span>` : ''}
        <div class="sh-head"><h1 class="title">${esc(name)}</h1>
          <p class="sub num">${dexNo(n)}<br>${cards.length} ${cards.length === 1 ? 'card' : 'cards'} across ${nsets} ${nsets === 1 ? 'set' : 'sets'}</p></div>
      </div>
      <div class="meters" id="meters"></div>
    </header>
    <div class="progress" id="prog" ${stale.length ? '' : 'hidden'}><span id="progtxt">Loading versions and prices</span><div class="bar"><i id="progbar" style="width:0"></i></div></div>
    ${toolsHTML({ place: 'Card, number or set', label: 'Find a card by name, number or set', sorts: '<option value="old">Oldest first</option><option value="new">Newest first</option><option value="price">Price, high to low</option><option value="name">Name, A to Z</option>' })}
    <div class="grid v${setUI.view}" id="grid"></div>`;
  if (!cards.length) { $('#tools').hidden = $('.listbar').hidden = true; $('#grid').innerHTML = `<div class="empty" style="grid-column:1/-1">No cards for ${esc(name)} in the card database yet.</div>`; }
  let model;
  const order = (a, b) => a.c.o - b.c.o || (parseInt(a.c.localId, 10) || 0) - (parseInt(b.c.localId, 10) || 0) || String(a.c.localId).localeCompare(String(b.c.localId));
  const draw = () => {
    model = computeSet(pseudo, details, fx);
    $('#meters').innerHTML = metersHTML(model, stale.length > 0, 'Cards', 'Every version');
    $('#grid').className = 'grid v' + setUI.view;
    drawLayout();
    for (const [k, , fn] of FILTERS) { const b = $(`[data-f="${k}"]`); b.setAttribute('aria-pressed', k === monUI.filter); b.querySelector('.cnt').textContent = model.rows.filter(fn).length; }
    const q = normName(monUI.q), qn = normNum(monUI.q);
    let rows = q ? model.rows : model.rows.filter(FILTERS.find(f => f[0] === monUI.filter)[2]);
    if (q) rows = rows.filter(r => normName(r.c.name).includes(q) || normName(r.c.setName).includes(q) || (qn && normNum(r.c.localId) === qn));
    rows = [...rows].sort(order);
    if (monUI.sort === 'new') rows.reverse();
    if (monUI.sort === 'price') rows.sort((a, b) => (b.best ?? -1) - (a.best ?? -1));
    if (monUI.sort === 'name') rows.sort((a, b) => a.c.name.localeCompare(b.c.name));
    $('#lcount').textContent = q ? `${rows.length} found` : '';
    if (cards.length) $('#grid').innerHTML = rows.length ? rows.map(r => cardTile(r)).join('') : `<div class="empty" style="grid-column:1/-1">${q ? `No cards match “${esc(monUI.q)}”.` : EMPTY[monUI.filter]}</div>`;
    const top = model.rows.filter(r => r.ownedAny && r.c.image).sort((a, b) => (b.ownedBest ?? -1) - (a.ownedBest ?? -1))[0];
    if (isFollowed(n) || model.mOwned) saveMonSum(n, { cards: [model.baseOwned, model.baseTotal], vers: [model.mOwned, model.mTotal], value: model.value, total: cards.length, img: top?.c.image || hero || '', t: Date.now() });
  };
  draw();
  $('#sort').value = monUI.sort;
  view.addEventListener('click', e => {
    if (tok !== routeToken) return;
    const f = e.target.closest('[data-f]'); if (f && f.dataset.f !== monUI.filter) { monUI.filter = f.dataset.f; draw(); dealIn(); }
    if (e.target.closest('#follow')) {
      S.mons ||= {};
      if (S.mons[n]) { delete S.mons[n]; toast(`Stopped collecting ${name}`); } else { S.mons[n] = { t: Date.now() }; toast(`Collecting ${name}. Find it under Sets, Pokémon.`); }
      save(); $('#follow').outerHTML = followBtn(); draw();
    }
    if (e.target.closest('#layout')) pickLayout(draw);
  });
  let ft; $('#find').addEventListener('input', e => { clearTimeout(ft); ft = setTimeout(() => { monUI.q = e.target.value.trim(); draw(); toListTop(); }, 150); });
  $('#sort').addEventListener('change', e => { monUI.sort = e.target.value; draw(); });
  $('#grid').addEventListener('click', e => {
    const pip = e.target.closest('.pip');
    if (pip) {
      const { id: cid, v } = pip.dataset, before = qty(cid, v), label = pip.dataset.l, nm = pip.dataset.n, anyBefore = !pip.closest('.tile')?.classList.contains('none');
      setQty(cid, v, before ? 0 : 1); if (navigator.vibrate) navigator.vibrate(8); draw(); popPip(cid, v, anyBefore);
      toast(`${before ? 'Removed' : 'Added'} ${nm} · ${label}`, () => { setQty(cid, v, before); draw(); });
      return;
    }
    const im = e.target.closest('.art'); if (im) openCard(im.dataset.id, null, details, fx, draw);
  });
  if (stale.length) {
    let last = 0;
    await pool(stale, CARD_POOL, async c => { const d = await getCard(c.id); if (d) details[c.id] = d; }, (done, total) => {
      if (tok !== routeToken) return;
      $('#progtxt').textContent = `Loading versions and prices ${done} of ${total}`;
      $('#progbar').style.width = pct(done, total) + '%';
      if (Date.now() - last > 800 || done === total) { last = Date.now(); if (done === total) stale.length = 0; draw(); }
    });
    if (tok === routeToken) { $('#prog').hidden = true; stale.length = 0; draw(); }
  }
}

// tabs: one highlight sits under the active option and slides when it changes. Each tab group remembers where its
// highlight was, so it still slides when the screen redraws (Sets to Pokémon, chart ranges, binder sizes, bottom menu)
const thumbAt = new Map();
const TRACKS = [['.fseg,.ftabs,.headtabs,.pc-ranges,.pc-vtabs', ':scope>[aria-pressed=true],:scope>[aria-selected=true]', 'seg-thumb'], ['.tabbar', ':scope>a.on', 'nav-glow']];
// only touch the class when it changes: setting it again still counts as a change, which woke the watcher below,
// which placed the highlights again, every frame, forever (a forced layout on every frame the app was open)
const mark = (track, on) => { if (track.classList.contains('has-thumb') !== on) track.classList.toggle('has-thumb', on); };
function placeThumbs() {
  for (const [sel, activeSel, cls] of TRACKS) document.querySelectorAll(sel).forEach(track => {
    const on = track.querySelector(activeSel);
    let th = track.querySelector(':scope>.' + cls);
    if (!on || !on.offsetWidth) { if (!on) { th?.remove(); mark(track, false); } return; }
    const key = track.className.replace(/\bhas-thumb\b/, '').trim() + ':' + [...track.children].filter(c => c !== th).map(c => c.textContent.trim()).join('|');
    const to = { x: on.offsetLeft, w: on.offsetWidth }, from = thumbAt.get(key);
    thumbAt.set(key, to);
    const set = (el, r) => { el.style.width = r.w + 'px'; el.style.transform = `translateX(${r.x}px)`; };
    if (!th) {
      th = document.createElement('i'); th.className = cls + ' instant'; th.setAttribute('aria-hidden', 'true'); track.prepend(th);
      set(th, from && (from.x !== to.x || from.w !== to.w) ? from : to);
      mark(track, true);
      th.getBoundingClientRect(); // commit the starting point, then slide
      requestAnimationFrame(() => { th.classList.remove('instant'); set(th, to); });
      return;
    }
    set(th, to); mark(track, true);
  });
}
{ let q = 0; const kick = () => { if (q) return; q = requestAnimationFrame(() => { q = 0; placeThumbs(); }); };
  // only changes that can move a highlight count. Placing the highlights measures the page, and doing that for every
  // tick, toast and scroll-bar fade (they all change a class) cost a forced layout in the middle of their animations
  const ALL = TRACKS.map(t => t[0]).join(','), el = n => n.nodeType === 1;
  const near = n => el(n) && !!n.closest(ALL), holds = n => el(n) && (n.matches(ALL) || !!n.querySelector(ALL));
  new MutationObserver(recs => {
    for (const r of recs) if (near(r.target) || (r.type === 'childList' ? [...r.addedNodes].some(holds) : !r.target.closest('.grid') && holds(r.target))) return kick();
  })
    .observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-selected', 'hidden', 'class'] });
  addEventListener('resize', kick); document.fonts?.ready.then(kick); }
/* ---------- routing ---------- */
let routeToken = 0;
// each history entry remembers how far down you were, so Back lands where you left off
let navDepth = -1, navKey = null, navSeq = 0;
const scrollAt = new Map();
addEventListener('scroll', () => { if (navKey) scrollAt.set(navKey, scrollY); }, { passive: true });
function restoreScroll(y, tok) {
  if (!y) return;
  let stop = false; const quit = () => { stop = true; };
  addEventListener('touchstart', quit, { once: true, passive: true }); addEventListener('wheel', quit, { once: true, passive: true });
  const t0 = Date.now();
  const tick = () => {
    if (stop || tok !== routeToken || Date.now() - t0 > 4000) return;
    if (document.documentElement.scrollHeight >= y + innerHeight - 2) { scrollTo(0, y); return; }
    requestAnimationFrame(tick);
  };
  tick();
}
// the back arrow on a set or Pokémon page goes back to wherever you came from (Binder, Sets, a search)
view.addEventListener('click', e => { const b = e.target.closest('a.back'); if (b && history.state?.d > 0) { e.preventDefault(); history.back(); } });
function route() {
  // returning from an email sign-in link (fresh load or same tab)
  if (cloud.enabled && /access_token=|error_description=/.test(location.hash)) {
    const res = cloud.takeRedirect();
    if (res?.error) toast('Sign-in failed: ' + res.error);
    if (res?.ok) cloud.pull().then(() => toast('Signed in. Your collection is backed up.'));
  }
  const h = location.hash.replace(/^#\/?/, '');
  const [p, a] = h.split('/');
  const tab = ['set', 'mons', 'mon', 'colls', 'coll'].includes(p) ? 'sets' : p === 'binder' ? 'home' : (p || 'home');
  document.querySelectorAll('[data-nav]').forEach(n => n.classList.toggle('on', n.dataset.nav === tab));
  closeSheet(); hold?.close(); document.querySelector('.pdone')?.remove();
  if (p !== 'binder' || binderAt?.id !== decodeURIComponent(a || '')) binderAt = null;
  const tok = ++routeToken;
  let st = history.state;
  if (!st || st.d == null) { st = { ...(st || {}), d: navDepth + 1, k: Date.now() + '-' + navSeq++ }; try { history.replaceState(st, ''); } catch {} }
  navDepth = st.d; navKey = st.k;
  const backTo = scrollAt.get(st.k);
  window.scrollTo(0, 0);
  drawAddBar(p === 'coll' ? decodeURIComponent(a || '') : null);
  const r = p === 'colls' ? viewColls(tok) : p === 'coll' && a ? viewColl(decodeURIComponent(a), tok) : p === 'mon' && a ? viewMon(decodeURIComponent(a), tok) : p === 'mons' ? viewMons(tok) : p === 'binder' && a ? viewSetBinder(decodeURIComponent(a), tok) : p === 'set' && a ? viewSet(decodeURIComponent(a), tok) : p === 'sets' ? viewSets(tok) : p === 'settings' ? viewSettings(tok) : p === 'search' ? viewSearch(tok) : viewBinder(tok);
  restoreScroll(backTo, tok);
  return Promise.resolve(r).catch(e => {
    if (tok !== routeToken) return;
    console.warn(e);
    const off = navigator.onLine === false;
    view.innerHTML = `<div class="empty err"><b>${off ? "You're offline" : "That didn't load"}</b><span>${off ? "Sets and cards you've opened before still work. Reconnect for the rest." : 'The card database might be busy. Give it another go in a moment.'}</span><button class="btn pri" id="retry">Try again</button></div>`;
    $('#retry').onclick = () => route();
  });
}
addEventListener('hashchange', route);
// redraw the current page after a sync brought in someone else's changes, without jumping to the top
// or closing a card that's open (it redraws once that card is closed)
let redrawLater = false;
function redrawInPlace() {
  if (!sheet.hidden) { redrawLater = true; return; }
  if (document.activeElement?.matches('input, textarea, select')) return; // mid-typing: the new data shows on the next page
  const y = scrollY; redrawLater = false;
  route().then(() => requestAnimationFrame(() => scrollTo(0, y)));
}

/* ---------- binder (home) ---------- */
const startedSets = () => Object.entries(S.summaries).filter(([id]) => Object.keys(S.cards).some(c => c.startsWith(id + '-')));
// the big picture in a card's sheet starts as the small one the grid already has (loaded and ready, so it's there
// from the first frame of the slide) and swaps to the sharp one once that has downloaded and decoded off screen
const HI_READY = new Set();
const bigImg = (image, alt) => { if (!image) return ''; const hi = imgUrl(image, 'high'); return HI_READY.has(hi) ? `<img src="${esc(hi)}" alt="${esc(alt)}" onerror="this.remove()">` : `<img src="${esc(imgUrl(image, 'low'))}" data-hi="${esc(hi)}" alt="${esc(alt)}" onerror="this.remove()">`; };
function sharpen(box) {
  const im = box?.querySelector('img[data-hi]'); if (!im) return;
  const hi = im.dataset.hi, pre = new Image(); pre.src = hi;
  pre.decode().then(() => { HI_READY.add(hi); if (im.isConnected) { im.src = hi; im.removeAttribute('data-hi'); } }).catch(() => {});
}
const artImg = (image, q = 'low', alt = '') => image ? `<img src="${esc(imgUrl(image, q))}" alt="${esc(alt)}" loading="lazy" decoding="async" onerror="this.remove()">` : '';
async function viewBinder(tok) {
  const sums = startedSets();
  const totalValue = sums.reduce((a, [, s]) => a + (s.value || 0), 0);
  const cardsOwned = Object.values(S.cards).reduce((a, c) => a + Object.values(c).reduce((x, y) => x + y, 0), 0);
  const done = sums.filter(([, s]) => s.master?.[1] && s.master[0] >= s.master[1]).length;
  if (sums.length) { S.history = pushPoint(S.history || [], totalValue, 400); save(); }
  const wk = deltaSince(S.history, 7);
  const monIds = Object.keys(S.mons || {}).map(Number).sort((a, b) => (S.mons[b].t || 0) - (S.mons[a].t || 0));
  const colls = collList(), collVal = colls.reduce((a, c) => a + collValue(c), 0);
  const fx = await getFx();
  if (monIds.length) await getDex();
  if (tok !== routeToken) return;
  const top = sums.flatMap(([, s]) => s.top || []).sort((a, b) => (b.aud ?? -1) - (a.aud ?? -1)).slice(0, 5);
  const order = [3, 1, 0, 2, 4]; // best card in the middle
  const fanPos = [[-0.5, 0, 0], [-0.86, -8, 1], [-0.14, 8, 1], [-1.18, -15, 2], [0.18, 15, 2]];
  const fan = top.length ? `<div class="fan">${order.map(i => top[i] && (() => { const [x, rot, depth] = fanPos[i]; return `<a href="#/set/${encodeURIComponent(top[i].id.replace(/-[^-]+$/, ''))}" data-card="${esc(top[i].id)}" aria-label="${esc(top[i].name)}, open details" class="${i === 0 ? 'mid' : ''}" style="transform:translateX(${x * 100}%) rotate(${rot}deg) translateY(${depth * 14}px);z-index:${5 - depth}"><span class="art foil ${i === 0 ? 'live' : ''}">${artImg(top[i].image, 'high', top[i].name)}</span><span class="cap"><b>${esc(top[i].name)}</b>${top[i].aud != null ? aud(top[i].aud) : ''}</span></a>`; })()).filter(Boolean).join('')}</div>` : '';
  const nothing = !sums.length && !monIds.length && !colls.length;
  const due = dueSets().some(id => !valTried.has(id));
  // home leads with what you're collecting; value sits in one compact panel above it, the showcase and prices after
  const shelf = [...sums].sort((a, b) => b[1].t - a[1].t).slice(0, 10), wkc = wk && Math.abs(wk.abs) >= 0.01 ? (wk.abs > 0 ? 'up' : 'down') : '';
  const wash = shelf[0]?.[1].top?.[0]?.image, shelfX = $('#shelf')?.scrollLeft || viewBinder.x || 0;
  const valuePanel = !sums.length ? '' : `
    <div class="sec" id="value"><h2>Value</h2></div>
    <section class="value" aria-label="Collection value">
      <div class="vtop"><div>
        <small>Collection value</small>
        <span class="big num">${aud(totalValue)}</span>
        ${wk && Math.abs(wk.abs) >= 0.01 ? `<span class="delta ${wk.abs > 0 ? 'up' : 'down'}">${wk.abs > 0 ? '▲' : '▼'} ${aud(Math.abs(wk.abs))} (${Math.abs(wk.pct).toFixed(1)}%) since ${esc(new Date(wk.from + 'T00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }))}</span>` : `<span class="delta flat">${sums.length ? 'Daily change shows from tomorrow' : 'Tick cards in a set to see their value'}</span>`}
      </div>${(S.history || []).length > 1 ? sparkSVG((S.history || []).slice(-60)) : '<span></span>'}</div>
      ${(() => { const ps = paidSummary(); if (!ps) return ''; const c = Math.abs(ps.pl) < 0.005 ? 'flat' : ps.pl > 0 ? 'up' : 'down'; return `<div class="plrow"><span>Paid ${aud(ps.paid)} for ${ps.n} ${ps.n === 1 ? 'card' : 'cards'}</span><span class="delta ${c}">${c === 'up' ? '▲' : c === 'down' ? '▼' : ''} ${aud(Math.abs(ps.pl))} (${Math.abs(ps.pct).toFixed(1)}%)</span></div>`; })()}
      ${due ? `<p class="small" id="valnote">Working out values for ${dueSets().length} ${dueSets().length === 1 ? 'set' : 'sets'}…</p>` : ''}
      ${collVal >= 0.01 ? `<p class="small cvnote">Plus <b class="num">${aud(collVal)}</b> in your custom collections, kept apart from your sets</p>` : ''}
      <div class="row"><span><b class="num">${cardsOwned.toLocaleString('en-AU')}</b> cards</span><span><b class="num">${sums.length}</b> ${sums.length === 1 ? 'set' : 'sets'}</span><span><b class="num">${done}</b> master ${done === 1 ? 'set' : 'sets'} done</span></div>
    </section>`;
  view.innerHTML = `
    ${wash ? `<div class="homewash" aria-hidden="true"><img src="${esc(imgUrl(wash, 'low'))}" alt="" onerror="this.remove()"></div>` : ''}
    <div class="hdr"><h1 class="title">Binder</h1>${sums.length ? `<button class="valchip num" id="valchip" aria-label="Collection value ${aud(totalValue)}. Show details"><b>${money(totalValue)}</b>${wkc ? `<span class="delta ${wkc}">${wkc === 'up' ? '▲' : '▼'} ${Math.abs(wk.pct).toFixed(1)}%</span>` : ''}</button>` : ''}</div>
    ${shelf.length ? `<section class="shelf" id="shelf" aria-label="Your binders">${shelf.map(([id, s]) => { const m = s.master?.[1] ? s.master : s.base, left = m ? m[1] - m[0] : 0; return `<div class="sh-item"><a class="sh-cover" href="#/binder/${encodeURIComponent(id)}" aria-label="Open the ${esc(s.name)} binder">${binderCover(id, s.name, s.logo, s)}</a>
        <div class="sh-cap"><div><b>${esc(s.name)}</b><span class="num">${left > 0 ? `${left} to go${m === s.base ? ' in base set' : ''}` : m === s.base ? 'Base set complete' : 'Master set complete'}${s.value ? ` · ${money(s.value)}` : ''}</span></div><a class="btn" href="#/set/${encodeURIComponent(id)}" aria-label="${esc(s.name)} checklist">Checklist</a></div></div>`; }).join('')}</section>` : ''}
    ${nothing ? `<div class="empty" style="margin-top:8px"><b>Your binder is empty</b><br>Open a set and tick off the cards you own, or bring your collection over from Collectr.
        <div class="row" style="justify-content:center;margin-top:16px"><a class="btn pri" href="#/sets">Browse sets</a><a class="btn" href="#/settings">Import from Collectr</a></div>
        <p class="small" style="margin:16px 0 0">Already using Master Binder on another phone? Sign in under <a href="#/settings">Settings</a> to bring your collection across.</p></div>` : ''}
    <div id="alerts"></div>
    ${S.pending.length ? `<p class="note">${S.pending.length} imported ${S.pending.length === 1 ? 'row is' : 'rows are'} waiting for ${S.pending.length === 1 ? 'its' : 'their'} set to reach the card database. <a href="#/settings">Review</a></p>` : ''}
    ${sums.length > 4 ? `<div class="sec"><h2>All your sets</h2><a href="#/sets">Every set</a></div>
      <div class="setgrid">${sums.sort((a, b) => b[1].t - a[1].t).map(([id, s]) => setTile(id, s.name, s.logo, s)).join('')}</div>` : ''}
    ${monIds.length ? `<div class="sec"><h2>Pokémon</h2><a href="#/mons">All Pokémon</a></div><div class="mongrid" id="homemons">${monIds.map(n => monTile(n, monSums()[n])).join('')}</div>` : ''}
    ${colls.length ? `<div class="sec"><h2>Your collections</h2><a href="#/colls">All collections</a></div><div class="covergrid">${colls.map(collTile).join('')}</div>` : ''}
    ${top.length ? `<div class="sec"><h2>Most valuable</h2><span class="small">Tap a card for details</span></div>${fan}` : ''}
    ${valuePanel}
    <div id="extras"></div>
    ${nothing ? '' : `<p class="small homefoot">${fx.fallback ? 'Exchange rate offline, using an estimate. ' : ''}US market prices converted at 1 USD = ${fx.AUD.toFixed(3)} AUD (${esc(niceDate(fx.date))}). A guide, not local sale prices.</p>`}`;
  if (monIds.length) dressMons($('#homemons'));
  { const sh = $('#shelf'); if (sh) { sh.scrollLeft = shelfX; sh.addEventListener('scroll', () => { viewBinder.x = sh.scrollLeft; }, { passive: true }); } }
  $('#valchip') && ($('#valchip').onclick = () => $('#value').scrollIntoView({ behavior: 'smooth' }));
  fillHomeExtras(fx, tok);
  if (!viewBinder.cloudTried) { viewBinder.cloudTried = true; cloud.valueHistory().then(rows => { if (!rows?.length) return; const merged = mergeSeries(S.history, rows, 400); if (JSON.stringify(merged) !== JSON.stringify(S.history)) { S.history = merged; save(); if (tok === routeToken) viewBinder(tok); } }); }
  view.querySelector('.fan')?.addEventListener('click', e => { const a = e.target.closest('[data-card]'); if (a) { e.preventDefault(); openCard(a.dataset.card, null, null, fx, () => {}); } });
  // work out the value of every set you own cards in, even ones you haven't opened yet (and refresh prices once a day)
  if (dueSets().some(id => !valTried.has(id)) && !viewBinder.filling) {
    viewBinder.filling = true;
    const changed = await refreshSetValues(fx, (done, total) => { if (tok === routeToken && $('#valnote')) $('#valnote').textContent = `Working out values: ${done} of ${total} sets`; }).catch(() => false);
    viewBinder.filling = false;
    if (changed && tok === routeToken) viewBinder(tok);
  }
}
const ownedIds = () => Object.keys(S.cards).filter(id => Object.values(S.cards[id] || {}).some(q => q > 0));
// sets with owned cards that have no saved value yet, or a value older than a day
const dueSets = () => [...new Set(ownedIds().map(setOf))].filter(id => { const s = S.summaries[id]; return !s || !s.top || Date.now() - (s.vt || s.t || 0) > DAY; });
const valTried = new Set(); // a set that fails (offline, missing from the database) is retried next app open, not in a loop
async function refreshSetValues(fx, onProg) {
  const due = dueSets().filter(id => !valTried.has(id)); if (!due.length) return false;
  due.forEach(id => valTried.add(id));
  const owned = ownedIds();
  let n = 0, ok = 0;
  await pool(due, 3, async id => {
    const set = await getSet(id);
    const mine = set.cards.filter(c => owned.includes(c.id)), det = {};
    // only the cards you own need fetching to price them; other cards come from cache if the set was opened before
    await Promise.all(set.cards.map(async c => { const hit = mem.get('card:' + c.id) || await idb.get('card:' + c.id); if (hit) det[c.id] = hit.v; }));
    await pool(mine, 6, async c => { const d = await getCard(c.id); if (d) det[c.id] = d; });
    const m = computeSet(set, det, fx), old = S.summaries[id];
    const full = set.cards.every(c => det[c.id]);
    S.summaries[id] = { ...(old || {}), name: set.name, logo: set.logo || '', base: [m.baseOwned, m.baseTotal], master: full ? [m.mOwned, m.mTotal] : old?.master || null, value: m.value, top: topOf(m), t: old?.t || Date.now(), vt: Date.now() };
    for (const r of m.rows) for (const v of r.vrows) if (v.q && v.pr && v.pr.src !== 'manual') recordPrice(r.c.id + '|' + v.key, v.pr.aud);
    ok++;
  }, () => onProg && onProg(++n, due.length));
  if (ok) save();
  return ok > 0;
}
// a set to browse: its logo, lit by its own colours
function setTile(id, name, logo, sum, count) {
  // master progress when it's known (the set has been opened once), otherwise the base set count from the background pricing
  const b = sum?.base, m = sum?.master, r = m?.[1] ? m : b?.[1] ? b : null, src = setLogoSrc(id, logo);
  const line = r ? (r === m && r[0] >= r[1] ? '<span class="tick" aria-hidden="true">✓</span>Master complete' : `${r[0]}/${r[1]}${r === b ? ' base' : ''}`)
    : count ? `${count.total || count.official} cards` : esc(id);
  return `<a class="settile" href="#/set/${encodeURIComponent(id)}">
    <span class="logo">${src ? `<img class="st-glow" src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()"><img class="st-logo" src="${esc(src)}" alt="" loading="lazy" ${LOCAL_LOGOS.has(id) ? '' : `data-png="${esc(logo)}.png"`} onerror="logoFail(this)">` : ''}${setBadge(name, src)}</span>
    <span class="st-tx"><b>${esc(name)}</b><span class="num">${line}</span></span>${r ? `<span class="bar" aria-hidden="true"><i style="width:${pct(r[0], r[1])}%"></i></span>` : ''}</a>`;
}
// the sets you're working on, as their binders
const setCovers = list => `<div class="strip">${list.map(([id, s]) => { const m = s.master?.[1] ? s.master : s.base, left = m ? m[1] - m[0] : 0;
  return `<a class="st-item" href="#/set/${encodeURIComponent(id)}"><span class="sh-cover">${binderCover(id, s.name, s.logo, s, { small: true })}</span><b>${esc(s.name)}</b><span class="num">${left > 0 ? left + ' to go' : 'Complete'}${m === s.base ? ', base set' : ''}</span></a>`; }).join('')}</div>`;
/* ---------- all sets ---------- */
const seriesOpen = new Map(); // series you opened or closed, kept while the app is open
async function viewSets(tok) {
  view.innerHTML = `${monTabs('sets')}
    <input class="field" id="q" type="search" placeholder="Find a set, e.g. Surging Sparks" autocomplete="off" aria-label="Find a set">
    <div id="serieslist"><p class="loading">Loading sets…</p></div>`;
  const series = await getSeriesFull();
  if (tok !== routeToken) return;
  const box = $('#serieslist');
  const render = q => {
    q = normName(q);
    // the sets you're collecting come first, so you don't have to dig through every series for them
    const mine = q ? [] : Object.entries(S.summaries).filter(([id]) => Object.keys(S.cards).some(c => c.startsWith(id + '-'))).sort((a, b) => b[1].t - a[1].t);
    box.innerHTML = (mine.length ? `<div class="sec"><h2>Collecting</h2><span class="small">${mine.length}</span></div>${setCovers(mine)}` : '') + series.map((s, i) => {
      const sets = [...(s.sets || [])].reverse().filter(x => !q || normName(x.name).includes(q) || x.id.toLowerCase().includes(q));
      if (!sets.length) return '';
      return `<details class="serie" data-s="${esc(s.id)}" ${q || (seriesOpen.has(s.id) ? seriesOpen.get(s.id) : i < 2) ? 'open' : ''}><summary><h2>${esc(s.name)}</h2><span>${sets.length} ${sets.length === 1 ? 'set' : 'sets'}</span></summary>
        <div class="setgrid">${sets.map(x => setTile(x.id, x.name, x.logo, S.summaries[x.id], x.cardCount)).join('')}</div></details>`;
    }).join('') || '<div class="empty" style="margin-top:20px">No sets match that.</div>';
  };
  render('');
  box.addEventListener('toggle', e => { if (!$('#q').value.trim() && e.target.dataset.s) seriesOpen.set(e.target.dataset.s, e.target.open); }, true);
  $('#q').addEventListener('input', e => render(e.target.value));
}

/* ---------- custom collections ---------- */
// a collection's cover is made from what's in it: the best cards, fanned out in the front window
function collCover(c, small) {
  const worth = ([id, e]) => Object.entries(e.v || {}).reduce((t, [v, q]) => t + (lastPrice(id + '|' + v) || 0) * q, 0);
  const pics = Object.entries(c.cards || {}).filter(([, e]) => e.img).sort((a, b) => worth(b) - worth(a) || (b[1].at || 0) - (a[1].at || 0)).slice(0, 3).map(([, e]) => e.img);
  return `<span class="cover coll ${small ? 'sm' : ''}">${pics[0] ? `<img class="cv-wash" src="${esc(imgUrl(pics[0], 'low'))}" alt="" onerror="this.remove()">` : ''}
    <span class="cv-name">${esc(c.name)}</span>
    <span class="cv-fan n${pics.length}">${pics.map(p => `<span>${artImg(p, 'low')}</span>`).join('') || '<span></span>'}</span></span>`;
}
function collTile(c) {
  const n = collCount(c), v = collValue(c);
  return `<a class="st-item" href="#/coll/${esc(c.id)}" aria-label="${esc(c.name)}, ${n} ${n === 1 ? 'card' : 'cards'}"><span class="sh-cover">${collCover(c, true)}</span><span class="num">${n} ${n === 1 ? 'card' : 'cards'}${v >= 0.01 ? ' · ' + money(v) : ''}</span></a>`;
}
// while you're filling a collection, a bar above the tabs says which one, from any screen
function drawAddBar(here) {
  let bar = $('#addbar');
  const col = collUI.adding && S.colls[collUI.adding];
  if (!col) { collUI.adding = null; bar?.remove(); document.body.classList.remove('adding'); return; }
  if (!bar) { bar = Object.assign(document.createElement('div'), { id: 'addbar', className: 'addbar' }); bar.setAttribute('role', 'status'); document.body.append(bar); bar.onclick = e => { if (!e.target.closest('[data-adddone]')) return; const id = collUI.adding; collUI.adding = null; drawAddBar(); location.hash = '#/coll/' + id; }; }
  if (here === collUI.adding) { bar.hidden = true; document.body.classList.remove('adding'); return; }
  bar.hidden = false; document.body.classList.add('adding');
  bar.innerHTML = `<span>Adding to <b>${esc(col.name)}</b><span class="small">Open any card and tap Add a copy</span></span><button class="btn pri" data-adddone>Done</button>`;
}
async function viewColls(tok) {
  const all = collList();
  view.innerHTML = `${monTabs('colls')}
    <form class="newcoll" id="newcoll"><input class="field plain" name="name" maxlength="40" placeholder="Name it, e.g. Pink Pokémon" aria-label="Name a new collection" autocomplete="off" required><button class="btn pri">Create</button></form>
    ${all.length ? `<div class="sec"><h2>Your collections</h2><span class="small">${all.length}</span></div><div class="covergrid">${all.map(collTile).join('')}</div>`
      : `<div class="hint"><div><b>Make a collection of your own</b><br>Group cards any way you like, such as Pink Pokémon or one artist's work. Copies you add are kept apart from their sets, so they never tick off a card or count toward a master set.</div></div>`}`;
  $('#newcoll').onsubmit = e => { e.preventDefault(); const id = makeColl(new FormData(e.target).get('name')); if (id) location.hash = '#/coll/' + id; };
}
const COLL_SORTS = [['new', 'Recently added'], ['old', 'First added'], ['price', 'Price, high to low'], ['name', 'Name, A to Z'], ['set', 'Set']];
async function viewColl(id, tok) {
  if (!S.colls[id]) {
    view.innerHTML = `<div class="empty err"><b>That collection isn't here</b><span>It may have been deleted, or not synced to this phone yet.</span><a class="btn pri" href="#/colls">All collections</a></div>`; return;
  }
  const fx = await getFx();
  if (tok !== routeToken) return;
  const details = {};
  const ids = () => Object.keys(S.colls[id]?.cards || {});
  await Promise.all(ids().map(async cid => { const hit = mem.get('card:' + cid) || await idb.get('card:' + cid); if (hit) { details[cid] = hit.v; if (!mem.has('card:' + cid)) mem.set('card:' + cid, hit); } }));
  if (tok !== routeToken) return;
  const stale = ids().filter(cid => { const h = mem.get('card:' + cid); return !details[cid] || !h || Date.now() - h.t > TTL.card; });
  let q = '';
  const col0 = S.colls[id], hero = Object.values(col0.cards || {}).sort((a, b) => (b.at || 0) - (a.at || 0)).find(e => e.img)?.img;
  view.innerHTML = `
    <header class="shero covered">
      <div class="wash ${hero ? '' : 'fallback'}" ${hero ? `style="background-image:url('${esc(imgUrl(hero, 'low'))}')"` : ''}></div>
      <a class="back" href="#/colls" aria-label="Back to collections">${ui('caret-left')}</a>
      <button class="binderbtn" id="copts" aria-label="Collection options">Options</button>
      <div class="sh-top"><span class="sh-cover" id="collcover" aria-hidden="true"></span>
        <div class="sh-head"><h1 class="title" id="ctitle">${esc(col0.name)}</h1><p class="sub num" id="csub"></p></div></div>
    </header>
    <div class="collbar"><button class="btn pri" id="addcards">+ Add cards</button><span class="small">Kept apart from your sets</span></div>
    <div class="progress" id="prog" ${stale.length ? '' : 'hidden'}><span id="progtxt">Loading prices</span><div class="bar"><i id="progbar" style="width:0"></i></div></div>
    ${toolsHTML({ place: 'Card, number or set', label: 'Find a card by name, number or set', sorts: COLL_SORTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join(''), filters: false })}
    <div class="grid v${setUI.view}" id="grid"></div>`;
  const draw = () => {
    const col = S.colls[id]; if (!col) { location.hash = '#/colls'; return; }
    $('#ctitle').textContent = col.name;
    { const cover = collCover(col, true), box = $('#collcover'); if (box._cover !== cover) box.innerHTML = box._cover = cover; }
    let value = 0, count = 0;
    let rows = Object.entries(col.cards || {}).map(([cid, e]) => {
      const d = details[cid], vrows = Object.entries(e.v || {}).filter(([, n]) => n > 0).map(([k, n]) => {
        const pr = priceFor(cid, k, d, fx); if (pr && pr.src !== 'manual') recordPrice(cid + '|' + k, pr.aud);
        if (pr) value += pr.aud * n; count += n;
        const known = d && variantsFor(cid, d, cardSetId(d)).find(x => x.key === k);
        return { key: k, code: known?.code, label: known?.label || VLABEL[k] || S.names[k] || k.replace(/^[cd]:/, '').replace(/-/g, ' '), q: n, pr };
      });
      const worth = vrows.reduce((a, v) => a + (v.pr ? v.pr.aud * v.q : 0), 0);
      return { id: cid, e, d, vrows, worth, name: d?.name || e.name || cid, img: d?.image || e.img || '', set: d?.set?.name || e.set || '', no: d?.localId || e.no || '' };
    });
    $('#csub').textContent = `${count} ${count === 1 ? 'card' : 'cards'}${value ? ' · ' + aud(value) : ''}`;
    $('#grid').className = 'grid v' + setUI.view;
    drawLayout();
    const nq = normName(q), qn = normNum(q);
    if (nq) rows = rows.filter(r => normName(r.name).includes(nq) || normName(r.set).includes(nq) || (qn && normNum(r.no) === qn));
    const by = { new: (a, b) => (b.e.at || 0) - (a.e.at || 0), old: (a, b) => (a.e.at || 0) - (b.e.at || 0), price: (a, b) => b.worth - a.worth, name: (a, b) => a.name.localeCompare(b.name), set: (a, b) => a.set.localeCompare(b.set) || (parseInt(a.no, 10) || 0) - (parseInt(b.no, 10) || 0) };
    rows.sort(by[collUI.sort] || by.new);
    $('#tools').hidden = $('.listbar').hidden = !Object.keys(col.cards || {}).length;
    $('#lcount').textContent = nq ? `${rows.length} found` : '';
    $('#grid').innerHTML = !Object.keys(col.cards || {}).length
      ? `<div class="empty" style="grid-column:1/-1"><b>Nothing in here yet</b><br>Tap <b>+ Add cards</b>, find a card in Search, Sets or a Pokémon page, then tap <b>Add a copy</b>.</div>`
      : rows.length ? rows.map(r => `<div class="tile some">
        <button class="art" data-id="${esc(r.id)}" aria-label="${esc(r.name)} number ${esc(r.no)}, open details">${r.img ? artImg(r.img) : ''}<span class="noimg">${esc(r.name)}</span><span class="no">#${esc(r.no)}</span></button>
        <div class="meta"><span class="nm" title="${esc(r.name)}">${esc(r.name)}</span><span class="ln">${esc(r.no)}</span><span class="pr">${r.worth ? aud(r.worth) : ''}</span></div>
        ${r.set ? `<div class="sn" title="${esc(r.set)} #${esc(r.no)}">${esc(r.set)}</div>` : ''}
        <div class="pips">${r.vrows.map(v => `<button class="pip on" data-id="${esc(r.id)}" data-v="${esc(v.key)}" data-l="${esc(vShort(v))}" data-n="${esc(r.name)}" aria-pressed="true" aria-label="${esc(v.label)}, ${v.q} in this collection. Tap to take out">${esc(vShort(v))}${v.q > 1 ? '×' + v.q : ''}</button>`).join('')}</div>
      </div>`).join('') : `<div class="empty" style="grid-column:1/-1">No cards match “${esc(q)}”.</div>`;
  };
  draw();
  $('#sort').value = collUI.sort;
  $('#sort').addEventListener('change', e => { collUI.sort = e.target.value; draw(); });
  let ft; $('#find').addEventListener('input', e => { clearTimeout(ft); ft = setTimeout(() => { q = e.target.value.trim(); draw(); toListTop(); }, 150); });
  view.addEventListener('click', e => {
    if (tok !== routeToken) return;
    if (e.target.closest('#addcards')) { collUI.adding = id; collUI.last = id; location.hash = '#/search'; return; }
    if (e.target.closest('#copts')) { collOptions(id); return; }
    if (e.target.closest('#layout')) pickLayout(draw);
  });
  $('#grid').addEventListener('click', e => {
    const pip = e.target.closest('.pip');
    if (pip) {
      const { id: cid, v, l, n } = pip.dataset, before = collQty(id, cid, v), meta = S.colls[id]?.cards?.[cid];
      const keep = meta ? { name: meta.name, img: meta.img, set: meta.set, no: meta.no, at: meta.at } : null;
      setCollQty(id, cid, v, 0); if (navigator.vibrate) navigator.vibrate(8); draw();
      toast(`Took ${n} · ${l} out`, () => { setCollQty(id, cid, v, before, keep); if (keep?.at && S.colls[id]?.cards?.[cid]) S.colls[id].cards[cid].at = keep.at; save(); draw(); });
      return;
    }
    const im = e.target.closest('.art'); if (im) openCard(im.dataset.id, null, details, fx, draw);
  });
  if (stale.length) {
    let last = 0;
    await pool(stale, CARD_POOL, async cid => { const d = await getCard(cid).catch(() => null); if (d) details[cid] = d; }, (done, total) => {
      if (tok !== routeToken) return;
      $('#progtxt').textContent = `Loading prices ${done} of ${total}`;
      $('#progbar').style.width = pct(done, total) + '%';
      if (Date.now() - last > 800 || done === total) { last = Date.now(); draw(); }
    });
    if (tok === routeToken) { $('#prog').hidden = true; draw(); }
  }
}
function collOptions(id) {
  const col = S.colls[id]; if (!col) return;
  const n = collCount(col);
  openSheet(`<h2 id="sheet-title" class="title">Collection options</h2>
    <form class="form renamer" id="rename"><label>Name<input type="text" name="name" maxlength="40" required value="${esc(col.name)}"></label><button class="btn pri">Save</button></form>
    <div class="sgroup">${actRow('delcoll', TRASH, 'Delete collection', `${n} ${n === 1 ? 'card' : 'cards'}`, 'bad')}</div>`, () => route());
  sheetBody.onsubmit = e => { e.preventDefault(); const name = String(new FormData(e.target).get('name') || '').trim().slice(0, 40); if (!name || !S.colls[id]) return; S.colls[id].name = name; save(); closeSheet(); toast('Renamed'); };
  sheetBody.onclick = async e => {
    if (!e.target.closest('#delcoll') || !await ask({ title: `Delete ${col.name}?`, text: `Takes out ${n === 1 ? 'the 1 card' : `all ${n} cards`} in it. Your sets aren't touched.`, yes: 'Delete' }) || !S.colls[id]) return;
    const prev = S.colls[id]; delete S.colls[id]; if (collUI.adding === id) collUI.adding = null; save(); onSheetClose = null; closeSheetThen(() => { location.hash = '#/colls'; });
    toast(`Deleted ${prev.name}`, () => { S.colls[id] = prev; save(); location.hash = '#/coll/' + id; }, 'Undo', 8000);
  };
}

/* ---------- loading skeleton: the shape of a card page, so the screen doesn't jump when it arrives ---------- */
const skeleton = label => `<div class="skel" role="status" aria-label="${esc(label)}"><div class="sk sk-t"></div><div class="sk sk-s"></div><div class="sk sk-m"></div><div class="sk sk-f"></div>
  <div class="grid v${setUI.view}">${'<div><div class="sk sk-c"></div><div class="sk sk-l"></div><div class="sk sk-p"></div></div>'.repeat(9)}</div></div>`;

/* ---------- shared card list toolbar ---------- */
// filters and find stay pinned while you scroll; sort, layout and options sit in a quiet row above the cards
const ICON_FIND = ui('magnifying-glass');
function toolsHTML({ place, label, sorts, filters = true, more = '' }) {
  return `<div class="tools ${filters ? '' : 'finding'}" id="tools">
      <div class="toolrow">
        ${filters ? `<div class="ftabs" role="group" aria-label="Show">${FILTERS.map(([k, l]) => `<button data-f="${k}"><span class="lb">${l}</span><span class="cnt"></span></button>`).join('')}</div>
        <button class="iconbtn" id="findbtn" aria-expanded="false" aria-controls="find" aria-label="Find a card" title="Find a card">${ICON_FIND}</button>` : ''}
        <div class="findrow"><input class="find" id="find" type="search" placeholder="${esc(place)}" autocomplete="off" enterkeyhint="search" aria-label="${esc(label)}"></div>
      </div>
    </div>
    <div class="listbar"><span class="pk"><select class="sortby" id="sort" aria-label="Sort cards">${sorts}</select></span><span class="small" id="lcount" aria-live="polite"></span><div class="ctl">
      <button class="iconbtn" id="layout"></button>
      ${more ? `<button class="iconbtn" id="more" aria-label="${esc(more)}" title="${esc(more)}">${ui('dots-three')}</button>` : ''}
    </div></div>`;
}
// a new filter starts from its first card, and the cards you can see are dealt in one after another (only those, so it
// costs the same in a 20 card set and a 250 card one)
const toListTop = () => {
  const tools = $('#tools'), grid = $('#grid'); if (!tools || !grid) return;
  const gap = tools.nextElementSibling.offsetHeight + 24, top = grid.getBoundingClientRect().top - tools.offsetHeight - gap;
  if (top < -8) scrollBy(0, top);
};
function dealIn() {
  const grid = $('#grid'); if (!grid) return;
  toListTop();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  [...grid.children].slice(0, 12).forEach((c, i) => c.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: i * 18, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
}
// the find button opens a search box under the filters on phones; closing it clears the search
document.addEventListener('click', e => {
  const b = e.target.closest('#findbtn'); if (!b) return;
  const tools = $('#tools'), f = $('#find'), open = !tools.classList.contains('finding');
  tools.classList.toggle('finding', open); b.setAttribute('aria-expanded', open);
  if (open) f.focus(); else if (f.value) { f.value = ''; f.dispatchEvent(new Event('input')); }
});

/* ---------- set view ---------- */
const VIEWS = ['2', '3', 'list'];
const setUI = { filter: 'all', sort: 'num', q: '', view: (() => { try { const v = localStorage.getItem('mb-view'); return VIEWS.includes(v) ? v : innerWidth < 700 ? '3' : '2'; } catch { return '3'; } })() };
const VIEW_ICONS = {
  '2': '<rect x="3" y="4" width="7" height="16" rx="1.5"/><rect x="14" y="4" width="7" height="16" rx="1.5"/>',
  '3': '<rect x="2" y="5" width="5" height="14" rx="1.2"/><rect x="9.5" y="5" width="5" height="14" rx="1.2"/><rect x="17" y="5" width="5" height="14" rx="1.2"/>',
  list: '<rect x="2" y="4" width="5" height="7" rx="1"/><rect x="2" y="13" width="5" height="7" rx="1"/><path d="M10 6.5h12M10 9h8M10 15.5h12M10 18h8" stroke="currentColor" stroke-width="1.6" fill="none"/>',
};
const VIEW_NAMES = { '2': '2 per row', '3': '3 per row', list: 'List' };
const drawLayout = () => { const lb = $('#layout'); lb.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${VIEW_ICONS[setUI.view]}</svg>`; lb.title = 'Layout'; lb.setAttribute('aria-label', `Layout: ${VIEW_NAMES[setUI.view]}`); lb.setAttribute('aria-haspopup', 'listbox'); };
const pickLayout = draw => openMenu($('#layout'), 'Layout', VIEWS.map(k => ({ v: k, l: VIEW_NAMES[k], icon: VIEW_ICONS[k] })), setUI.view, k => { setUI.view = k; try { localStorage.setItem('mb-view', k); } catch {} draw(); });
const FILTERS = [
  ['all', 'All', () => true],
  ['none', 'Need', r => !r.ownedAny],
  ['partial', 'Partial', r => r.ownedAny && !r.ownedAll],
  ['done', 'Done', r => r.ownedAll],
];
const EMPTY = { all: 'No cards in this set yet.', none: "You've got at least one version of every card. Nice.", partial: 'No half-finished cards.', done: 'No cards complete yet. Tap a version under a card to mark it owned.' };
// short, readable names for the version buttons under each card
// collector shorthand for versions: a special rarity's own code (IR, SIR, UR), otherwise N normal, H holo, RH reverse holo, custom ones by initials (Master Ball reverse = MBR)
function vShort(v) {
  if (v.code) return v.code;
  if (VSHORT[v.key]) return VSHORT[v.key];
  const words = String(v.label || '').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(w => w && !/^holo(foil)?$/i.test(w));
  const ini = words.map(w => /^\d/.test(w) ? w : w[0].toUpperCase()).join('');
  return ini.length > 3 ? ini.slice(0, 3) : ini || '?';
}
function vName(v) {
  if (v.code) return v.code;
  const base = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse', firstEdition: '1st Ed', wPromo: 'W Promo' }[v.key];
  if (base) return base;
  const s = v.label.replace(/\b(reverse holo|reverse|holo|holofoil)\b/gi, '').replace(/\s+/g, ' ').trim();
  return s.length > 10 ? s.slice(0, 9) + '…' : s || v.label;
}
async function viewSet(id, tok) {
  view.innerHTML = skeleton('Loading set');
  const [set, fx] = await Promise.all([getSet(id), getFx()]);
  if (tok !== routeToken) return;
  const details = {};
  await Promise.all(set.cards.map(async c => { const hit = mem.get('card:' + c.id) || await idb.get('card:' + c.id); if (hit) { details[c.id] = hit.v; if (!mem.has('card:' + c.id)) mem.set('card:' + c.id, hit); } }));
  if (tok !== routeToken) return;
  const stale = set.cards.filter(c => { const h = mem.get('card:' + c.id); return !details[c.id] || !h || Date.now() - h.t > TTL.card; });
  const heroCard = S.summaries[set.id]?.top?.[0]?.image || set.cards.find(c => c.image && !isBase(c, set))?.image || set.cards.find(c => c.image)?.image;
  const rel = set.releaseDate ? new Date(set.releaseDate + 'T00:00').toLocaleDateString('en-AU', { month: 'short', year: 'numeric' }) : '';
  const secret = (set.cardCount?.total ?? 0) - (set.cardCount?.official ?? 0);
  setUI.q = '';

  view.innerHTML = `
    <header class="shero covered">
      <div class="wash ${heroCard ? '' : 'fallback'}" ${heroCard ? `style="background-image:url('${esc(imgUrl(heroCard, 'low'))}')"` : ''}></div>
      <a class="back" href="#/sets" aria-label="Back to all sets">${ui('caret-left')}</a>
      <div class="sh-top">
        <a class="sh-cover" id="setcover" href="#/binder/${encodeURIComponent(set.id)}" aria-label="Open the ${esc(set.name)} binder">${binderCover(set.id, set.name, set.logo, S.summaries[set.id], { small: true, wash: heroCard })}</a>
        <div class="sh-head"><h1 class="title">${esc(set.name)}</h1>
          <p class="sub">${esc(set.serie?.name || '')}${rel ? ' · ' + esc(rel) : ''}<br>${set.cardCount?.official ?? '?'} cards${secret > 0 ? ` + ${secret} secret` : ''}</p>
          <a class="btn" href="#/binder/${encodeURIComponent(set.id)}">Open binder</a></div>
      </div>
      <div class="meters" id="meters"></div>
    </header>
    ${S.seen?.setHint ? '' : `<div class="hint" id="hint"><div><b>Tap a version to tick it off.</b> The buttons under each card are its versions: <b>N</b> normal, <b>H</b> holo, <b>RH</b> reverse holo. Special cards show their rarity instead, like <b>IR</b> illustration rare or <b>SIR</b> special illustration rare. Tap the card for prices and more.<span class="small"><b>Master set</b> counts every version, including reverse holos and secret rares. <b>Base set</b> is one of each numbered card.</span></div><button class="btn" id="hintok">Got it</button></div>`}
    <div class="progress" id="prog" ${stale.length ? '' : 'hidden'}><span id="progtxt">Loading versions and prices</span><div class="bar"><i id="progbar" style="width:0"></i></div></div>
    ${toolsHTML({ place: 'Name or number', label: 'Find a card in this set by name or number', sorts: '<option value="num">Card number</option><option value="price">Price, high to low</option><option value="name">Name, A to Z</option>', more: 'Set options' })}
    <div class="grid v${setUI.view}" id="grid"></div>`;

  let model, wasDone = null, dressed = S.summaries[set.id]?.top?.[0]?.image || '';
  // the first time you open a set, its best card is only known once the prices are in: put it in the cover's window then
  const dressCover = () => { const top = topOf(model), art = top[0]?.image || ''; if (art === dressed) return; dressed = art; $('#setcover').innerHTML = binderCover(set.id, set.name, set.logo, { top, master: [model.mOwned, model.mTotal] }, { small: true, wash: heroCard }); if (art) { const w = $('.shero .wash'); w.classList.remove('fallback'); w.style.backgroundImage = `url('${imgUrl(art, 'low')}')`; } };
  const checkDone = () => {
    const done = { base: model.baseOwned >= model.baseTotal && model.baseTotal > 0, master: model.mOwned >= model.mTotal && model.mTotal > 0 };
    if (!stale.length) { if (wasDone && !wasDone.master && done.master) celebrate(`${set.name} master set complete`, `Every version of all ${model.rows.length} cards.`, binderCover(set.id, set.name, set.logo, { top: topOf(model), master: [model.mOwned, model.mTotal] })); else if (wasDone && !wasDone.base && done.base) celebrate(`${set.name} base set complete`, `All ${model.baseTotal} numbered cards. On to the master set.`); wasDone = done; }
  };
  const draw = () => {
    model = computeSet(set, details, fx);
    $('#meters').innerHTML = metersHTML(model, stale.length > 0);
    if (!stale.length) dressCover();
    checkDone();
    $('#grid').className = 'grid v' + setUI.view;
    drawLayout();
    for (const [k, , fn] of FILTERS) { const b = $(`[data-f="${k}"]`); b.setAttribute('aria-pressed', k === setUI.filter); b.querySelector('.cnt').textContent = model.rows.filter(fn).length; }
    const q = normName(setUI.q), qn = normNum(setUI.q);
    // a search looks through the whole set, whatever filter is on
    let rows = q ? model.rows : model.rows.filter(FILTERS.find(f => f[0] === setUI.filter)[2]);
    if (q) rows = rows.filter(r => normName(r.c.name).includes(q) || (qn && normNum(r.c.localId) === qn));
    if (setUI.sort === 'price') rows = [...rows].sort((a, b) => (b.best ?? -1) - (a.best ?? -1));
    if (setUI.sort === 'name') rows = [...rows].sort((a, b) => a.c.name.localeCompare(b.c.name));
    $('#lcount').textContent = q ? `${rows.length} found` : '';
    $('#grid').innerHTML = rows.length ? rows.map(r => cardTile(r)).join('') : `<div class="empty" style="grid-column:1/-1">${q ? `No cards match “${esc(setUI.q)}”.` : EMPTY[setUI.filter]}</div>`;
    if (Object.keys(S.cards).some(k => k.startsWith(set.id + '-')) || S.summaries[set.id]) storeSummary(set, model, !stale.length);
  };
  // after a tick only the tapped card, the stat tiles and the filter counts change: redrawing the whole grid of a
  // 250 card set took a quarter of a second on a mid-range phone. The card stays put even if it no longer matches
  // the filter, so the grid doesn't shift under your thumb; it tidies up on the next filter, sort or search.
  const refresh = cid => {
    document.querySelector('.pdone')?.remove(); // an undo takes the page back below full
    const tile = $('#grid').querySelector(`.pip[data-id="${CSS.escape(cid)}"]`)?.closest('.tile');
    if (!tile) return draw();
    const old = stale.length ? null : slotsOf(model), had = model.rows.find(r => r.c.id === cid)?.ownedAny;
    model = computeSet(set, details, fx);
    $('#meters').innerHTML = metersHTML(model, stale.length > 0);
    for (const [k, , fn] of FILTERS) $(`[data-f="${k}"] .cnt`).textContent = model.rows.filter(fn).length;
    const row = model.rows.find(r => r.c.id === cid); if (row) tile.outerHTML = cardTile(row);
    if (row?.ownedAny && !had) $('#grid').querySelector(`.pip[data-id="${CSS.escape(cid)}"]`)?.closest('.tile')?.classList.add('just');
    $('#setcover .cover')?.classList.toggle('done', model.mTotal > 0 && model.mOwned >= model.mTotal);
    if (old && model.mOwned < model.mTotal) { // the finished set has its own, bigger moment
      const now = slotsOf(model), per = binderUI.size, full = (l, p) => l.slice(p * per, p * per + per).every(x => x.own);
      const p = now.findIndex((x, i) => x.c.id === cid && x.own && !old[i]?.own && full(now, Math.floor(i / per)) && !full(old, Math.floor(i / per)));
      if (p >= 0) pageDone(set, now, Math.floor(p / per));
    }
    checkDone();
    if (Object.keys(S.cards).some(k => k.startsWith(set.id + '-')) || S.summaries[set.id]) storeSummary(set, model, !stale.length);
  };
  draw();
  $('#sort').value = setUI.sort;
  $('#hintok') && ($('#hintok').onclick = () => { (S.seen ||= {}).setHint = 1; save(); $('#hint').remove(); });
  view.addEventListener('click', e => {
    const f = e.target.closest('[data-f]'); if (f && f.dataset.f !== setUI.filter) { setUI.filter = f.dataset.f; draw(); dealIn(); }
    if (e.target.closest('#more')) setMenu(set, () => model, draw);
    if (e.target.closest('#layout')) pickLayout(draw);
  });
  let ft; $('#find').addEventListener('input', e => { clearTimeout(ft); ft = setTimeout(() => { setUI.q = e.target.value.trim(); draw(); toListTop(); }, 150); });
  $('#sort').addEventListener('change', e => { setUI.sort = e.target.value; draw(); });
  $('#grid').addEventListener('click', e => {
    const pip = e.target.closest('.pip');
    if (pip) {
      const { id: cid, v } = pip.dataset, before = qty(cid, v), label = pip.dataset.l, name = pip.dataset.n, anyBefore = !pip.closest('.tile')?.classList.contains('none');
      setQty(cid, v, before ? 0 : 1); if (navigator.vibrate) navigator.vibrate(8); refresh(cid); popPip(cid, v, anyBefore);
      toast(`${before ? 'Removed' : 'Added'} ${name} · ${label}`, () => { setQty(cid, v, before); refresh(cid); });
      return;
    }
    const im = e.target.closest('.art'); if (im) openCard(im.dataset.id, set, details, fx, () => refresh(im.dataset.id));
  });

  if (stale.length) {
    let last = 0;
    await pool(stale, CARD_POOL, async c => { const d = await getCard(c.id); if (d) details[c.id] = d; }, (done, total) => {
      if (tok !== routeToken) return;
      $('#progtxt').textContent = `Loading versions and prices ${done} of ${total}`;
      $('#progbar').style.width = pct(done, total) + '%';
      if (Date.now() - last > 800 || done === total) { last = Date.now(); if (done === total) stale.length = 0; draw(); }
    });
    if (tok === routeToken) { $('#prog').hidden = true; stale.length = 0; draw(); }
  }
}
// the three stat tiles on a set or Pokémon page. Until every card's versions and prices are in, the numbers that depend on them shimmer instead of jumping about
const money = v => v >= 1000 ? '$' + Math.round(v).toLocaleString('en-AU') : aud(v);
const shim = w => `<i class="shim" style="width:${w}" aria-hidden="true"></i>`;
function metersHTML(model, loading, l1 = 'Base set', l2 = 'Master set') {
  // master progress leads: it's what the app is for. The base set and the value sit beside it
  const bp = pct(model.baseOwned, model.baseTotal), mp = pct(model.mOwned, model.mTotal), pc = p => p >= 100 ? '100%' : Math.floor(p) + '%';
  const go = model.missingValue >= 100 ? '$' + Math.round(model.missingValue).toLocaleString('en-AU') : aud(model.missingValue);
  return `
      <div class="mx-top">
        <div class="mx-main" ${loading ? 'aria-busy="true"' : ''}><span class="lbl">${l2}</span><b>${loading ? shim('2.2em') : pc(mp)}</b><span class="of">${loading ? shim('5em') : `${model.mOwned}/${model.mTotal}`}</span></div>
        <div class="mx-side" ${loading ? 'aria-busy="true"' : ''}><span class="lbl">You own</span><b class="num">${loading ? shim('4.5em') : money(model.value)}</b><span class="small num">${loading ? shim('5em') : `${go} to go`}</span></div>
      </div>
      <div class="bar" role="progressbar" aria-label="${esc(l2)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${loading ? 0 : Math.floor(mp)}"><i style="width:${loading ? 0 : mp}%"></i></div>
      <div class="mx-foot"><span>${l1} <b>${model.baseOwned}/${model.baseTotal}</b>${bp >= 100 ? ' <span class="done">complete</span>' : ` · ${pc(bp)}`}</span>${loading ? '<span>Counting versions…</span>' : ''}</div>`;
}
// after a tick the grid is redrawn, so find the new button and play the small pop on it
function popPip(cid, v, wasOwnedAny) {
  const pip = document.querySelector(`.pip[data-id="${CSS.escape(cid)}"][data-v="${CSS.escape(v)}"]`); if (!pip) return;
  pip.classList.add(pip.classList.contains('on') ? 'pop' : 'unpop');
  const tile = pip.closest('.tile'); if (tile && !wasOwnedAny && !tile.classList.contains('none')) tile.classList.add('just');
}
// a short moment when a base or master set is finished
function celebrate(title, sub, cover) {
  document.querySelector('.cele')?.remove();
  const el = document.createElement('div'); el.className = 'cele'; el.setAttribute('role', 'status');
  el.innerHTML = cover ? `<div class="cele-set"><div class="cele-cover">${cover}</div><b>${esc(title)}</b><span>${esc(sub)}</span></div>` : `<div class="cele-card"><svg class="cele-ring" viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="celeg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8fd2"/><stop offset=".3" stop-color="#c7a4ff"/><stop offset=".55" stop-color="#88ebff"/><stop offset="1" stop-color="#ffe07a"/></linearGradient></defs><circle cx="60" cy="60" r="50" pathLength="100"/><path d="M40 61l14 14 27-29" pathLength="100"/></svg><b>${esc(title)}</b><span>${esc(sub)}</span></div>`;
  document.body.append(el);
  if (navigator.vibrate) navigator.vibrate([12, 60, 18]);
  const bye = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300); };
  el.addEventListener('click', bye); setTimeout(bye, cover ? 4600 : 3200);
}
// a binder page you just filled from the checklist: a small copy of the page, foil running across it, and a way to go and see it
function pageDone(set, slots, p) {
  document.querySelector('.pdone')?.remove();
  const per = binderUI.size, a = document.createElement('a'); a.className = 'pdone'; a.href = '#/binder/' + encodeURIComponent(set.id); a.setAttribute('role', 'status');
  a.innerHTML = `<span class="pd-page" style="--cols:${POCKETS[per][0]}">${slots.slice(p * per, p * per + per).map((s, i) => `<i style="--i:${i}">${s.c.image ? `<img src="${esc(imgUrl(s.c.image, 'low'))}" alt="" onerror="this.remove()">` : ''}</i>`).join('')}</span><span class="pd-tx"><b>Page ${p + 1} complete</b><span>See it in your binder</span></span>`;
  document.body.append(a);
  if (navigator.vibrate) navigator.vibrate([10, 50, 10, 50, 16]);
  const bye = () => { a.classList.add('out'); setTimeout(() => a.remove(), 300); }, t = setTimeout(bye, 4600);
  a.addEventListener('click', () => { clearTimeout(t); a.remove(); $('#toast').classList.remove('show'); /* its Undo belongs to the checklist */ binderAt = { id: set.id, page: p }; });
}
function cardTile(r) {
  const { c, vrows } = r;
  const cls = r.ownedAll ? 'full' : r.ownedAny ? 'some' : 'none';
  const have = vrows.filter(v => v.q).length;
  const badge = r.ownedAll ? '<span class="st done" title="Every version owned">✓ All</span>' : r.ownedAny ? `<span class="st" title="${have} of ${vrows.length} versions owned">${have}/${vrows.length}</span>` : '';
  return `<div class="tile ${cls}">
    <button class="art" data-id="${esc(c.id)}" aria-label="${esc(c.name)} number ${esc(c.localId)}, open details">${c.image ? artImg(c.image) : ''}<span class="noimg">${esc(c.name)}</span><span class="no">#${esc(c.localId)}</span>${badge}</button>
    <div class="meta"><span class="nm" title="${esc(c.name)}">${esc(c.name)}</span><span class="ln">${esc(c.localId)}</span><span class="pr" ${r.best != null && r.vrows.length > 1 ? 'title="Highest priced version"' : ''}>${r.best != null ? aud(r.best) : ''}</span></div>
    ${c.setName ? `<div class="sn" title="${esc(c.setName)} #${esc(c.localId)}">${esc(c.setName)}</div>` : ''}
    <div class="pips">${vrows.map(v => `<button class="pip ${v.q ? 'on' : ''} ${v.custom ? 'cus' : ''}" data-id="${esc(c.id)}" data-v="${esc(v.key)}" data-l="${esc(vShort(v))}" data-n="${esc(c.name)}" aria-pressed="${!!v.q}" aria-label="${esc(v.label)}: ${v.q ? 'owned, tap to remove' : 'not owned, tap to add'}">${esc(vShort(v))}${v.q > 1 ? '×' + v.q : ''}</button>`).join('')}</div>
  </div>`;
}

/* ---------- sheets ---------- */
const settingsOpen = new Set(); // rows you've opened, kept while the app is open
// a row that opens in place: what it is on the left, how it's set now on the right
const row = (id, ico, title, now, body, open) => `<details class="srw" id="${id}" ${open || settingsOpen.has(id) ? 'open' : ''}><summary>${icon(...[].concat(ico))}<b>${title}</b><span class="sv">${now}</span></summary><div class="sb">${body}</div></details>`;
// a row that does something straight away
const TRASH = ['trash', 'bad'];
const actRow = (id, ico, title, now = '', cls = '') => `<button type="button" class="srw srl ${cls}" id="${id}">${icon(...[].concat(ico))}<b>${title}</b><span class="sv">${now}</span></button>`;
const sheet = $('#sheet'), sheetBody = $('#sheet-body');
let onSheetClose = null, sheetEdits = 0;
// an open sheet gets its own history entry, so the phone's back button (or swipe back) just closes it
function openSheet(html, onClose) {
  if (sheet.hidden) sheetEdits = edits;
  if (sheet.hidden && !history.state?.sheet) try { history.pushState({ ...(history.state || {}), sheet: 1 }, ''); } catch {}
  // while the sheet slides in, its drop-downs are swapped for empty look-alike boxes: in Chrome a <select> inside a
  // moving panel makes it repaint the whole panel and the page behind it on every frame of the slide
  if (sheet.hidden) { fpsMeter.mark('Last sheet open'); sheet.classList.add('opening'); const panel = sheet.querySelector('.sheet-panel'), done = e => { if (e && e.target !== panel) return; sheet.classList.remove('opening'); panel.removeEventListener('animationend', done); }; panel.addEventListener('animationend', done); setTimeout(done, 700); }
  sheetBody.innerHTML = html; sheet.hidden = false; onSheetClose = onClose || null; document.body.style.overflow = 'hidden'; setTimeout(() => sheet.querySelector('.sheet-x').focus({ preventScroll: true }), 450); // after the slide: focusing mid-slide repainted the sheet
}
function closeSheet() {
  if (sheet.hidden) return;
  // a copy of the sheet slides out the way it came in, while the real one is already closed
  const ghost = sheet.cloneNode(true); ghost.removeAttribute('id'); ghost.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
  ghost.classList.add('closing'); ghost.setAttribute('aria-hidden', 'true');
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) { document.body.append(ghost); ghost.querySelector('.sheet-panel').scrollTop = sheet.querySelector('.sheet-panel').scrollTop; setTimeout(() => ghost.remove(), 260); }
  sheet.hidden = true; document.body.style.overflow = '';
  if (history.state?.sheet) history.back(); // closed with ×, a tap outside or Escape: drop the sheet's history entry
  const f = onSheetClose; onSheetClose = null; f && f(); if (redrawLater) setTimeout(redrawInPlace, 0);
}
// close the sheet, then run fn once its history entry is gone (so a new page doesn't get stepped back over)
function closeSheetThen(fn) {
  const had = !!history.state?.sheet;
  if (had) addEventListener('popstate', () => setTimeout(fn, 0), { once: true });
  closeSheet(); if (!had) fn();
}
addEventListener('popstate', e => {
  if (!sheet.hidden && !e.state?.sheet) closeSheet(); // back pressed while a sheet is open
  else if (e.state?.sheet && sheet.hidden) history.back(); // landed on a closed sheet's old entry: step past it
});
sheet.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });
// pull the top of a sheet down to close it
{ const panel = sheet.querySelector('.sheet-panel'), back = sheet.querySelector('.sheet-back'); let y0 = null, dy = 0, t0 = 0;
  const put = d => { panel.style.transform = d ? `translateY(${d}px)` : ''; back.style.opacity = d ? Math.max(.2, 1 - d / panel.offsetHeight) : ''; };
  const end = ok => { if (y0 == null) return; y0 = null; panel.style.transition = '';
    if (ok && (dy > 110 || (dy > 30 && dy / (performance.now() - t0) > .6))) { closeSheet(); put(0); return; } // the copy that slides out starts from where you let go
    if (dy) { panel.style.transition = 'transform .25s var(--ease)'; put(0); setTimeout(() => { panel.style.transition = ''; }, 260); } };
  panel.addEventListener('touchstart', e => { const y = e.touches[0].clientY; if (e.touches.length > 1 || innerWidth >= 760 || panel.scrollTop > 0 || y - panel.getBoundingClientRect().top > 68 || e.target.closest('button,a,input')) return; y0 = y; dy = 0; t0 = performance.now(); }, { passive: true });
  panel.addEventListener('touchmove', e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); put(dy); }, { passive: true });
  panel.addEventListener('touchend', () => end(true)); panel.addEventListener('touchcancel', () => end(false)); }
addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

// which part of the printed card is foil, from its version and rarity: nothing, the picture window (holo), everything
// but the window (reverse holo), or the whole face (ex cards, full arts, illustration rares)
const FULL_FOIL = /illustration|ultra|secret|hyper|special|rainbow|shiny|full art|amazing|radiant|crown|ace spec|double|legend|prime|black white|holo rare v|rare holo (v|ex|gx|lv)|mega/i;
const WOTC = /^(base\d|jungle|fossil|gym|neo|si\d|lc|ecard|basep|wp)/i;
function finishOf(d, v) {
  if (!v) return 'plain';
  if (v.key === 'reverse' || /reverse/i.test(v.label || '')) return 'rev';
  if (FULL_FOIL.test(d?.rarity || '')) return 'full';
  if (v.key === 'firstEdition' && d?.variants?.holo) return 'holo';
  if (v.key === 'holo' || (v.key !== 'normal' && /holo/i.test((v.label || '') + (d?.rarity || '')))) return 'holo';
  return 'plain';
}
// hold a card: it lifts out of the sheet to fill the screen, and turns under your finger or with the phone
let hold = null;
function openHold(from, pc, info) {
  if (hold) return;
  const el = document.createElement('div'); el.className = 'hold'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', info.name);
  const src = from.querySelector('img')?.currentSrc || '', still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.innerHTML = `${src ? `<img class="hold-wash" src="${esc(src)}" alt="">` : ''}<button class="iconbtn hold-x" aria-label="Put the card back">${ui('x')}</button>
    <div class="hold-stage"></div>
    <div class="hold-foot"><b>${esc(info.name)}</b><span class="hold-sub"></span>${info.tabs}</div>`;
  const card = from.cloneNode(true); card.removeAttribute('id'); card.removeAttribute('role'); card.removeAttribute('tabindex'); card.removeAttribute('aria-label'); card.classList.remove('claim');
  const stage = el.querySelector('.hold-stage'), lift = document.createElement('div'); lift.className = 'hold-lift'; lift.append(card); stage.append(lift);
  sheet.after(el);
  const move = back => {
    const a = ($('#bigcard') || from).getBoundingClientRect(), b = lift.getBoundingClientRect(); if (still || !a.width || !b.width) return null;
    const away = { transform: `translate(${a.left + a.width / 2 - b.left - b.width / 2}px,${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.width / b.width})` };
    return lift.animate(back ? [{ transform: 'none' }, away] : [away, { transform: 'none' }], { duration: back ? 260 : 420, easing: back ? 'cubic-bezier(.4,0,.6,1)' : 'cubic-bezier(.2,.9,.25,1)', fill: back ? 'forwards' : 'none' });
  };
  move(false); from.style.visibility = 'hidden';
  let down = null;
  const lean = (x, y) => { const c = v => Math.min(1.15, Math.max(-.15, v)); x = c(x); y = c(y); card.style.setProperty('--ry', ((x - .5) * 46).toFixed(2) + 'deg'); card.style.setProperty('--rx', ((.5 - y) * 34).toFixed(2) + 'deg'); card.style.setProperty('--fx', x * 100 + '%'); card.style.setProperty('--fy', y * 100 + '%'); card.classList.remove('live'); };
  const rest = () => { down = null; card.classList.remove('held'); card.style.removeProperty('--ry'); card.style.removeProperty('--rx'); card.classList.add('live'); };
  stage.onpointerdown = e => { down = e.pointerId; card.classList.add('held'); try { stage.setPointerCapture(e.pointerId); } catch {} stage.onpointermove(e); };
  stage.onpointermove = e => { if (down !== e.pointerId && e.pointerType !== 'mouse') return; const r = stage.getBoundingClientRect(); lean((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); };
  stage.onpointerup = stage.onpointercancel = stage.onpointerleave = rest;
  const close = () => { if (!hold) return; hold = null; const g = move(true), done = () => { from.style.visibility = ''; $('#bigcard')?.style.removeProperty('visibility'); el.remove(); }; el.classList.add('out'); g ? g.finished.then(done, done) : done(); $('#bigcard')?.focus({ preventScroll: true }); };
  hold = { tilt: (x, y) => { if (down == null) lean(.5 + (x - .5) * 1.1, .5 + (y - .5) * 1.1); }, close, back: () => { if (history.state?.hold) history.back(); else close(); },
    show: (fin, sub, key) => { card.dataset.fin = fin; el.querySelector('.hold-sub').textContent = sub; el.querySelectorAll('[data-see]').forEach(t => t.setAttribute('aria-pressed', t.dataset.see === key)); } };
  el.onclick = e => { const see = e.target.closest('[data-see]'); if (see) { pc.v = see.dataset.see; pc.redraw?.(); return; } if (e.target.closest('.hold-x')) hold?.back(); };
  try { history.pushState({ ...(history.state || {}), hold: 1 }, ''); } catch {}
  pc.show(); el.querySelector('.hold-x').focus({ preventScroll: true });
}
addEventListener('popstate', e => { if (hold && !e.state?.hold) hold.close(); });
addEventListener('keydown', e => {
  if (!hold) return;
  if (e.key === 'Escape') { e.stopImmediatePropagation(); hold.back(); }
  if (e.key === 'Tab') { const f = [...document.querySelectorAll('.hold button')], i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); }
}, true);
async function openCard(cardId, set, details, fx, redraw) {
  let d = details?.[cardId];
  // the page behind redraws only if something changed while the card was open, and only once the sheet has
  // finished sliding away: rebuilding a 250 card grid in the same moment made the close stutter
  if (redraw) { const was = redraw, fresh = !d; redraw = () => { if (!fresh && edits === sheetEdits) return; const tok = routeToken; setTimeout(() => { if (tok === routeToken) was(); }, 280); }; }
  if (!d) { openSheet('<div class="cs"><p class="loading">Loading card…</p></div>', redraw); d = await getCard(cardId).catch(() => null); if (details && d) details[cardId] = d; }
  sawCard(cardId, d);
  fx = fx || await getFx();
  await getDex();
  if (d && !d.dexId?.length && d.category === 'Pokemon') { const ns = dexOfName(d.name); if (ns.length) d = { ...d, dexId: ns }; } // new sets arrive without Pokédex numbers
  const setId = set?.id || d?.set?.id || cardId.replace(/-[^-]+$/, '');
  const brief = set?.cards.find(c => c.id === cardId) || d || { id: cardId, name: cardId };
  const pc = { v: null, range: '3M', fresh: true };
  let priced = [];
  const cur = () => priced.find(x => x.v.key === pc.v) || priced[0];
  const mineIn = () => collList().flatMap(c => Object.entries(c.cards?.[cardId]?.v || {}).filter(([, q]) => q > 0).map(([v, q]) => ({ c, v, q })));
  // custom collections: copies kept apart from the set. The copy you add is the version picked at the top of the page
  const collHTML = adding => {
    const all = collList(), pick = (collUI.last && S.colls[collUI.last] ? collUI.last : all[0]?.id) || '';
    const vlabel = k => priced.find(p => p.v.key === k)?.v || { key: k, label: VLABEL[k] || S.names[k] || k }, vprice = k => priced.find(p => p.v.key === k)?.pr;
    return `${mineIn().map(({ c, v, q }) => { const vv = vlabel(v), pr = vprice(v); return `<div class="cr">
        <a class="crn" href="#/coll/${esc(c.id)}"><b>${esc(c.name)}</b><span class="small">${esc(vv.label)}${pr ? ' · ' + aud(pr.aud) : ''}</span></a>
        <div class="step"><button data-cstep="-1" class="${q === 1 ? 'last' : ''}" data-c="${esc(c.id)}" data-v="${esc(v)}" aria-label="One less in ${esc(c.name)}">${ui('minus')}</button><output>${q}</output><button data-cstep="1" data-c="${esc(c.id)}" data-v="${esc(v)}" aria-label="One more in ${esc(c.name)}">${ui('plus')}</button></div></div>`; }).join('')}
      <form class="form addc" id="addc">
        ${adding ? `<input type="hidden" name="c" value="${esc(adding)}">` : all.length ? `<label class="pk">Collection<select name="c">${all.map(c => `<option value="${esc(c.id)}" ${c.id === pick ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="+">New collection…</option></select></label>` : '<input type="hidden" name="c" value="+">'}
        <label class="newc" ${all.length || adding ? 'hidden' : ''}>${all.length ? 'Name the new collection' : 'Start a collection'}<input type="text" name="name" maxlength="40" placeholder="e.g. Pink Pokémon"></label>
        <button class="btn ${adding ? 'pri' : ''}">${priced.length > 1 ? `Add a ${esc(cur().v.label)} copy` : 'Add a copy'}</button>
      </form>
      <p class="small">Copies in a custom collection are kept apart from the set. They don't tick off this card or count toward its master set.</p>`;
  };
  // everything under the price, folded into rows. Each shows its answer on the right, so most never need opening
  const restHTML = () => {
    const c = cur(), v = c.v, ok = cardId + '|' + v.key, w = S.want[cardId], wv = w && (priced.find(x => x.v.key === w.v) || priced[0]), hit = w?.target != null && wv?.pr && wv.pr.aud <= w.target;
    const pd = S.paid[ok], paidNow = [pd?.grade && pd.grade !== 'Raw' ? esc(pd.grade) : '', pd?.paid != null ? aud(pd.paid) : '', S.priceOverride[ok] != null ? 'Own price' : ''].find(Boolean) || '';
    const adding = collUI.adding && S.colls[collUI.adding] ? collUI.adding : null, ins = [...new Set(mineIn().map(m => m.c.name))], many = priced.length > 1, extra = S.cardCustom[cardId] || [];
    return `${adding ? `<section class="colls adding" id="colls"><div class="sec"><h2>Add to ${esc(S.colls[adding].name)}</h2><button data-colldone>Done adding</button></div>${collHTML(adding)}</section>` : ''}
    <div class="sgroup">
      ${w ? row('wantrow', ['heart', 'bad on'], hit ? 'Under your price' : 'On your want list', w.target != null ? `Alert at ${aud(w.target)}` : 'No alert', `<p>${hit ? `${esc(wv.v.label)} is ${aud(wv.pr.aud)} and your price is ${aud(w.target)}.` : `Set a price and the app tells you when ${many ? `the ${esc(wv.v.label)} version` : 'it'} drops to it.`}</p>
        <div class="ovgrid one"><label>Alert me at<input type="number" inputmode="decimal" step="0.01" min="0" data-wt value="${esc(w.target ?? '')}" placeholder="AUD"></label></div>
        <div class="ovrow">${many && w.v !== v.key ? `<button class="linkbtn" data-wv="${esc(v.key)}">Watch ${esc(v.label)} instead</button>` : ''}<button class="linkbtn" id="wantbtn">Take it off my want list</button></div>`)
        : actRow('wantbtn', 'heart', 'Add to want list')}
      ${row('paidrow', 'receipt', 'Paid, grade and own price', paidNow, `${many ? `<p>For your ${esc(v.label)} copies.</p>` : ''}<div class="ovgrid">
        <label>I paid (each)<input type="number" inputmode="decimal" step="0.01" min="0" data-paid="${esc(ok)}" value="${esc(pd?.paid ?? '')}" placeholder="AUD"></label>
        <label class="pk">Grade<select data-grade="${esc(ok)}">${GRADES.map(g => `<option ${(pd?.grade || 'Raw') === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></label>
        <label>My own price<input type="number" inputmode="decimal" step="0.01" min="0" data-ov="${esc(ok)}" value="${esc(S.priceOverride[ok] ?? '')}" placeholder="AUD" aria-label="Manual price in AUD"></label></div>`)}
      ${actRow('cenbtn', 'frame-corners', 'Check centring', ui('caret-right'))}
      ${adding ? '' : row('collrow', 'folder-star', 'Custom collections', ins.length > 1 ? `In ${ins.length}` : esc(ins[0] || ''), collHTML(null))}
    </div>
    <div class="sgroup">
      ${(d?.dexId || []).filter(n => location.hash !== '#/mon/' + n).map(n => `<a class="srw srl" href="#/mon/${n}">${icon('paw-print')}<b>Every ${esc(dexName(n))} card</b><span class="sv">${ui('caret-right')}</span></a>`).join('')}
      ${row('addvrow', 'stack-plus', 'Add another version', '', `<form class="form" id="addv"><label>Name it<input type="text" name="label" placeholder="e.g. Master Ball reverse, Staff stamp" maxlength="40" required></label><button class="btn">Add version</button></form>
        ${extra.map(x => `<button class="linkbtn" data-delv="${esc(x.key)}">Remove ${esc(x.label)}</button>`).join(' ')}`)}
    </div>
    <p class="small cs-foot">${c.pr?.native != null ? `${esc(c.pr.src)} ${c.pr.unit === 'USD' ? 'US$' : c.pr.unit === 'EUR' ? '€' : c.pr.unit + ' '}${c.pr.native.toFixed(2)}, converted at 1 USD = ${fx.AUD.toFixed(3)} AUD. ` : c.pr ? 'This is the price you set. ' : ''}${d?.pricing?.tcgplayer?.updated ? 'Updated ' + esc(niceDate(d.pricing.tcgplayer.updated)) + '.' : ''}</p>`;
  };
  const tilesHTML = () => priced.map(({ v, pr }) => { const q = qty(cardId, v.key); return `<button data-see="${esc(v.key)}" class="${q ? 'on' : ''}" aria-pressed="${v.key === pc.v}" aria-label="${esc(v.label)}, ${pr ? aud(pr.aud) : 'no price'}, you own ${q}"><span class="vt-c">${esc(vShort(v))}</span><span class="vt-q">${q ? '×' + q : ''}</span><span class="vt-n">${esc(v.label)}</span><b class="num">${pr ? aud(pr.aud) : '–'}</b></button>`; }).join('');
  // works out the versions again and refreshes everything except the card itself, so the picture never flickers
  const sum = () => {
    priced = variantsFor(cardId, d, setId).map(v => ({ v, pr: priceFor(cardId, v.key, d, fx) }));
    priced.forEach(({ v, pr }) => pr && pr.src !== 'manual' && recordPrice(cardId + '|' + v.key, pr.aud));
    if (!priced.some(x => x.v.key === pc.v)) { // start on the version the grid shows: the dearest one you own, or the dearest
      const top = list => list.filter(x => x.pr).sort((x, y) => y.pr.aud - x.pr.aud)[0];
      pc.v = (top(priced.filter(x => qty(cardId, x.v.key))) || top(priced) || priced[0]).v.key;
    }
  };
  const tiles = () => { const t = $('#vtiles'); t.hidden = priced.length < 2; t.dataset.n = priced.length; t.innerHTML = tilesHTML(); };
  const chart = () => drawPriceChart($('#pchart'), cardId, priced, d, fx, pc);
  const rest = () => {
    const box = $('#csrest'), open = [...box.querySelectorAll('details[open]')].map(x => x.id), pnl = sheet.querySelector('.sheet-panel'), st = pnl.scrollTop;
    box.innerHTML = restHTML(); open.forEach(id => { const el = $('#' + id); if (el) el.open = true; }); pnl.scrollTop = st;
  };
  const paint = () => { sum(); tiles(); pc.show(); chart(); rest(); save(true); };
  // after typing in a field: leave the fields alone (you may already be tapping the next one) and refresh the answers around them
  const paintLight = () => {
    sum(); tiles(); pc.show(); chart(); save(true);
    const t = document.createElement('template'); t.innerHTML = restHTML();
    sheetBody.querySelectorAll('#csrest .srw[id]').forEach(r => { const n = t.content.getElementById(r.id); if (n && r.querySelector('.sv')) { r.querySelector('.sv').innerHTML = n.querySelector('.sv').innerHTML; r.querySelector('b').innerHTML = n.querySelector('b').innerHTML; } });
  };
  pc.show = () => {
    const x = cur(), f = finishOf(d, x.v), b = $('#bigcard'); if (!b) return;
    b.dataset.fin = f; b.classList.toggle('wotc', WOTC.test(setId));
    hold?.show(f, `${x.v.label}${x.pr ? ' · ' + aud(x.pr.aud) : ''}`, pc.v);
    sheetBody.querySelectorAll('[data-see]').forEach(t => t.setAttribute('aria-pressed', t.dataset.see === pc.v));
  };
  pc.redraw = () => { pc.fresh = true; pc.show(); chart(); rest(); };
  const render = () => {
    sum();
    sheetBody.innerHTML = `<div class="cs">
      <canvas class="cs-wash" id="cswash" width="6" height="8" aria-hidden="true"></canvas>
      <div class="cs-head"><h2 id="sheet-title">${esc(brief.name)}</h2>
      <p class="sub">${esc(d?.set?.name || set?.name || setId)} · <span class="num">${esc(brief.localId || '')}${d?.set?.cardCount?.official ? '/' + d.set.cardCount.official : ''}</span>${d?.rarity ? ' · ' + esc(d.rarity) : ''}${d?.illustrator ? ' · Illus. ' + esc(d.illustrator) : ''}</p></div>
      <div class="stage"><span class="art fin live" id="bigcard" ${brief.image ? `role="button" tabindex="0" aria-label="Hold ${esc(brief.name)} full screen"` : ''}>${bigImg(brief.image, brief.name)}<span class="noimg">No picture of this card yet</span>${brief.image ? '<i class="fx fx-r"><i></i></i><i class="fx fx-t"><i></i></i><i class="fx-g"></i>' : ''}</span></div>
      <div class="cs-info"><div class="vtiles" id="vtiles" role="group" aria-label="Version"></div>
      <div class="pchart" id="pchart"></div>
      <div id="csrest"></div></div>
    </div>`;
    paint();
    const big = $('#bigcard'), stage = big.parentElement, pic = big.querySelector('img');
    // the glow behind the card is the card: shrunk to a few pixels, then stretched. No blur filter, so it costs nothing to scroll
    const glow = () => { const c = $('#cswash'); if (!c || !pic.naturalWidth) return; try { c.getContext('2d').drawImage(pic, 0, 0, 6, 8); c.classList.add('in'); } catch {} };
    if (pic) { if (pic.complete) glow(); else pic.addEventListener('load', glow, { once: true }); }
    sharpen(big);
    const tilt = pc.tilt = (x, y) => { big.style.setProperty('--ry', (x - .5) * 22 + 'deg'); big.style.setProperty('--rx', (.5 - y) * 18 + 'deg'); big.style.setProperty('--fx', x * 100 + '%'); big.style.setProperty('--fy', y * 100 + '%'); big.classList.remove('live'); hold?.tilt(x, y); };
    stage.onpointermove = e => { const r = big.getBoundingClientRect(); tilt(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))); };
    const lift = () => { if (brief.image) openHold(big, pc, { name: brief.name, tabs: priced.length > 1 ? `<div class="vsee"><div class="pc-vtabs" role="group" aria-label="Show the card as">${priced.map(x => `<button data-see="${esc(x.v.key)}" aria-label="${esc(x.v.label)}">${esc(priced.length > 3 ? vShort(x.v) : vName(x.v))}</button>`).join('')}</div></div>` : '' }); };
    let px = 0, py = 0; stage.onpointerdown = e => { px = e.clientX; py = e.clientY; };
    big.onclick = e => { if (Math.hypot(e.clientX - px, e.clientY - py) < 10) lift(); };
    big.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); lift(); } };
    stage.onpointerleave = () => { big.style.removeProperty('--ry'); big.style.removeProperty('--rx'); big.classList.add('live'); };
  };
  if (sheet.hidden) openSheet('', redraw); else onSheetClose = redraw || null;
  render();
  const openedFor = cardId; openCard.current = cardId;
  marketHistory(cardId, brief.localId || d?.localId).then(byV => {
    if (!byV || !Object.keys(byV).length) return;
    // kept in memory only: the market series is shared data, so it doesn't bloat the saved collection
    for (const [v, list] of Object.entries(byV)) MKT[cardId + '|' + v] = list;
    if (!sheet.hidden && openCard.current === openedFor) { sum(); tiles(); chart(); }
  });
  cloud.priceHistory(cardId).then(rows => {
    if (!rows?.length) return;
    const byV = {}; for (const r of rows) (byV[r.variant] ||= []).push(r);
    for (const [v, list] of Object.entries(byV)) CPH[cardId + '|' + v] = list;
    if (!sheet.hidden && openCard.current === openedFor) { sum(); tiles(); chart(); }
  });
  // tilt the phone and the card tilts with it (Android; iPhone only allows this after a permission prompt, so there it's touch only)
  if (window.DeviceOrientationEvent && !DeviceOrientationEvent.requestPermission && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let b0 = null, g0 = null, raf = 0, last = null;
    const lean = e => {
      if (sheet.hidden || openCard.current !== cardId) { removeEventListener('deviceorientation', lean); return; }
      if (e.beta == null || e.gamma == null) return;
      if (b0 == null) { b0 = e.beta; g0 = e.gamma; }
      // the resting angle drifts towards however you're holding the phone now
      b0 += (e.beta - b0) * .02; g0 += (e.gamma - g0) * .02; last = e;
      raf ||= requestAnimationFrame(() => { raf = 0; const c = v => Math.min(1, Math.max(0, .5 + v / 44)), x = c(last.gamma - g0), y = c(last.beta - b0); if (Math.abs(x - .5) + Math.abs(y - .5) > .03 || !$('#bigcard')?.classList.contains('live')) pc.tilt?.(x, y); });
    };
    addEventListener('deviceorientation', lean);
  }
  sheetBody.onclick = e => {
    const see = e.target.closest('[data-see]'); if (see) { if (see.dataset.see !== pc.v) { pc.v = see.dataset.see; pc.redraw(); } return; }
    const b = e.target.closest('[data-step]');
    if (b) {
      const v = b.dataset.v, up = +b.dataset.step > 0; setQty(cardId, v, qty(cardId, v) + +b.dataset.step); if (navigator.vibrate) navigator.vibrate(8);
      paint();
      $('#pchart').querySelector(up ? '[data-step="1"]' : '[data-step]')?.focus({ preventScroll: true });
      if (up && qty(cardId, v) === 1) { const s = $('.stage'); s.classList.remove('claim'); void s.offsetWidth; s.classList.add('claim'); $('#pchart').classList.add('claimed'); setTimeout(() => { s.classList.remove('claim'); $('#pchart')?.classList.remove('claimed'); }, 1300); }
      return;
    }
    if (e.target.closest('#cenbtn')) { checkCentring(brief.name); return; }
    if (e.target.closest('#wantbtn')) {
      const off = !!S.want[cardId];
      if (off) { const was = S.want[cardId]; delete S.want[cardId]; toast('Removed from your want list', () => { S.want[cardId] = was; save(); if (!sheet.hidden && openCard.current === cardId) paint(); }); }
      else { S.want[cardId] = { v: pc.v, target: null, at: today(), name: brief.name, image: brief.image || d?.image || '' }; toast('Added to your want list'); }
      save(); paint(); $('#wantrow')?.classList.add('beat'); return;
    }
    const wv = e.target.closest('[data-wv]'); if (wv) { S.want[cardId].v = wv.dataset.wv; save(); paint(); return; }
    const cs = e.target.closest('[data-cstep]');
    if (cs) { const { c, v } = cs.dataset, n = collQty(c, cardId, v) + +cs.dataset.cstep; setCollQty(c, cardId, v, n, cmeta()); if (navigator.vibrate) navigator.vibrate(8); if (n <= 0) toast(`Removed from ${S.colls[c]?.name || 'the collection'}`, () => { setCollQty(c, cardId, v, 1, cmeta()); if (!sheet.hidden && openCard.current === cardId) paint(); }); paint(); return; }
    if (e.target.closest('[data-colldone]')) { const id = collUI.adding; collUI.adding = null; drawAddBar(); onSheetClose = null; closeSheetThen(() => { if (id && S.colls[id]) location.hash = '#/coll/' + id; else route(); }); return; }
    const del = e.target.closest('[data-delv]');
    if (del) { S.cardCustom[cardId] = (S.cardCustom[cardId] || []).filter(c => c.key !== del.dataset.delv); setQty(cardId, del.dataset.delv, 0); save(); paint(); }
  };
  const num = v => { v = String(v).trim(); return v === '' || isNaN(+v) ? null : +(+v).toFixed(2); };
  const cmeta = () => ({ name: brief.name || d?.name, img: brief.image || d?.image || '', set: d?.set?.name || set?.name || '', no: brief.localId || d?.localId || '' });
  sheetBody.onchange = e => {
    const t = e.target, k = t.dataset.ov;
    if (t.name === 'c' && t.closest('#addc')) { const nc = t.closest('#addc').querySelector('.newc'); nc.hidden = t.value !== '+'; if (!nc.hidden) nc.querySelector('input').focus(); return; }
    if (k) { const val = num(t.value); if (val == null) delete S.priceOverride[k]; else S.priceOverride[k] = val; save(); paintLight(); }
    if (t.dataset.paid) { const pd = S.paid[t.dataset.paid] ||= {}; pd.paid = num(t.value); if (pd.paid == null && (!pd.grade || pd.grade === 'Raw')) delete S.paid[t.dataset.paid]; save(); paintLight(); }
    if (t.dataset.grade) { const pd = S.paid[t.dataset.grade] ||= {}; pd.grade = t.value; if (pd.paid == null && pd.grade === 'Raw') delete S.paid[t.dataset.grade]; save(); paintLight(); }
    if (t.hasAttribute('data-wt') && S.want[cardId]) { S.want[cardId].target = num(t.value); save(); paintLight(); }
  };
  sheetBody.onsubmit = e => {
    e.preventDefault();
    if (e.target.id === 'addc') {
      const fd = new FormData(e.target); let cid = fd.get('c'); const v = pc.v;
      if (cid === '+') { const name = String(fd.get('name') || '').trim(); if (!name) { e.target.querySelector('.newc').hidden = false; e.target.querySelector('[name=name]').focus(); toast('Give the collection a name'); return; } cid = makeColl(name); }
      if (!S.colls[cid]) return;
      collUI.last = cid; setCollQty(cid, cardId, v, collQty(cid, cardId, v) + 1, cmeta());
      if (navigator.vibrate) navigator.vibrate(8);
      toast(`Added to ${S.colls[cid].name}`, () => { setCollQty(cid, cardId, v, collQty(cid, cardId, v) - 1); if (!sheet.hidden && openCard.current === cardId) paint(); });
      paint(); return;
    }
    const label = new FormData(e.target).get('label').trim(); if (!label) return;
    const key = 'c:' + slug(label); S.names[key] = label;
    (S.cardCustom[cardId] ||= []).some(c => c.key === key) || S.cardCustom[cardId].push({ key, label });
    pc.v = key; save(); paint(); const r = $('#addvrow'); if (r) r.open = false; toast(`${label} added`);
  };
}

function setMenu(set, getModel, redraw) {
  const rarities = [...new Set(set.cards.map(c => getModel().rows.find(r => r.c.id === c.id)?.d?.rarity).filter(Boolean))];
  const rules = S.setRules[set.id] || [];
  const missV = getModel().rows.reduce((a, r) => a + r.vrows.filter(v => !v.q).length, 0), missB = getModel().rows.filter(r => isBase(r.c, set) && !r.ownedAny).length;
  openSheet(`<h2 id="sheet-title" class="title">${esc(set.name)}</h2>
    <div class="sgroup">
      ${actRow('shareset', 'export', 'Share this set', 'What you have and need')}
      ${actRow('copymiss', 'clipboard-text', 'Copy missing list', `${missV} ${missV === 1 ? 'version' : 'versions'}`)}
      ${actRow('copybase', 'cards', 'Copy missing base set', `${missB} ${missB === 1 ? 'card' : 'cards'}`)}
    </div><textarea class="out" id="missout" hidden readonly></textarea>
    <div class="sgroup">
      ${row('extrarow', ['stack-plus', rules.length ? 'on' : ''], 'Extra versions', rules.length ? `${rules.length} added` : '', `<p>Some sets have extra reverse holo patterns, such as Poké Ball and Master Ball. Add one and it shows as a new button under every card of the rarities you tick.</p>
        ${rules.length ? `<ul class="rules">${rules.map(r => `<li>${esc(r.label)} <span class="small">(${r.rarities?.length ? esc(r.rarities.join(', ')) : 'all cards'})</span> <button class="linkbtn" data-delrule="${esc(r.key)}">Remove</button></li>`).join('')}</ul>` : ''}
        <form class="form" id="rule"><label>Name it<input type="text" name="label" required maxlength="40" placeholder="Poké Ball reverse"></label>
        <div><div class="small" style="margin-bottom:6px">Add it to these rarities ${rarities.length ? '' : '(loading, leave empty for all)'}</div><div class="checks">${rarities.map(r => `<label><input type="checkbox" name="r" value="${esc(r)}" ${/^(common|uncommon|rare)$/i.test(r) ? 'checked' : ''}><span>${esc(r.charAt(0).toUpperCase() + r.slice(1).toLowerCase())}</span></label>`).join('')}</div></div>
        <button class="btn pri">Add to set</button></form>`)}
      ${actRow('refresh', 'arrows-clockwise', 'Reload card data', 'Refreshes daily')}
    </div>`, redraw);
  sheetBody.onclick = async e => {
    const dr = e.target.closest('[data-delrule]'), id = e.target.closest('button')?.id;
    if (dr) { S.setRules[set.id] = rules.filter(r => r.key !== dr.dataset.delrule); save(); closeSheet(); toast('Extra version removed'); }
    if (id === 'copymiss' || id === 'copybase') {
      const baseOnly = id === 'copybase';
      const lines = getModel().rows.filter(r => !baseOnly || isBase(r.c, set)).flatMap(r => baseOnly ? (r.ownedAny ? [] : [`#${r.c.localId} ${r.c.name}`]) : r.vrows.filter(v => !v.q).map(v => `#${r.c.localId} ${r.c.name} (${v.label})${v.pr ? ' ~' + aud(v.pr.aud) : ''}`));
      const txt = `${set.name}: missing ${lines.length}\n` + lines.join('\n');
      const ta = $('#missout'); ta.hidden = false; ta.value = txt;
      try { await navigator.clipboard.writeText(txt); ta.hidden = true; toast(`Copied ${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`); } catch { ta.select(); toast('Select and copy the list below'); }
    }
    // wait for the options sheet's history entry to go, or its Back step closes the share sheet as soon as it opens
    if (id === 'shareset') { closeSheetThen(() => openShare('set', set.id, set.name)); return; }
    if (id === 'refresh') { const b = $('#refresh'); b.disabled = true; b.querySelector('.sv').textContent = 'Reloading…'; await getSet(set.id, true).catch(() => {}); await pool(set.cards, CARD_POOL, c => getCard(c.id, true)); closeSheet(); route(); }
  };
  sheetBody.onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target); const label = fd.get('label').trim(); if (!label) return;
    const key = 'c:' + slug(label); S.names[key] = label;
    (S.setRules[set.id] ||= []).push({ key, label, rarities: fd.getAll('r') });
    save(); closeSheet(); toast(`Added ${label}`);
  };
}

/* ---------- search ---------- */
// cards you've looked at lately, on this device only
const RECENT = 'mb-recent';
const recentCards = () => { try { return JSON.parse(localStorage.getItem(RECENT)) || []; } catch { return []; } };
function sawCard(id, d) {
  if (!d?.image) return;
  try { localStorage.setItem(RECENT, JSON.stringify([{ id, name: d.name, img: d.image }, ...recentCards().filter(c => c.id !== id)].slice(0, 12))); } catch {}
}
function searchIdle() {
  const seen = recentCards();
  return `<div class="sgroup cen-open">${actRow('cenbtn', 'frame-corners', 'Check a card\'s centring', ui('caret-right'))}</div>${seen.length ? `<div class="sec"><h2>Recently viewed</h2></div><div class="strip">${seen.map(c => `<button class="rc-card" data-id="${esc(c.id)}" aria-label="${esc(c.name)}, details">${artImg(c.img)}</button>`).join('')}</div>` : ''}
    <div class="sec"><h2>Popular Pokémon</h2><a href="#/mons">All Pokémon</a></div><div class="mongrid sm">${popularTiles()}</div>`;
}
async function viewSearch(tok) {
  view.innerHTML = `<div class="hdr"><h1 class="title">Search</h1></div>
    <form id="sf"><input class="field" id="sq" type="search" placeholder="Card name, e.g. Mew ex" autocomplete="off" spellcheck="false" autocapitalize="off" aria-label="Card name"></form>
    <div id="sidle"></div><div class="grid" id="sres"></div>`;
  getDex().then(() => { if (tok === routeToken) $('#sidle').innerHTML = searchIdle(); });
  const idle = on => { $('#sidle').hidden = !on; };
  let last = '';
  const run = async q => {
    last = q; idle(q.length < 2);
    if (q.length < 2) { $('#sres').innerHTML = ''; return; }
    $('#sres').innerHTML = '<p class="loading" style="grid-column:1/-1">Searching…</p>';
    const res = await cached('search:' + q.toLowerCase(), `${API}/cards?name=${encodeURIComponent(q)}`, DAY).catch(() => []);
    if (tok !== routeToken || q !== last) return;
    const setIx = await setIndex().catch(() => ({}));
    if (tok !== routeToken || q !== last) return;
    const num = id => parseInt(String(id).replace(/^\D+/, ''), 10) || 0;
    const list = (res || []).map(c => ({ ...c, setId: cardSetId(c) }))
      .sort((a, b) => (setIx[b.setId]?.o ?? -1) - (setIx[a.setId]?.o ?? -1) || num(a.localId) - num(b.localId))
      .slice(0, 120).map(c => ({ ...c, setName: setIx[c.setId]?.name || c.setName }));
    $('#sres').innerHTML = list.length ? list.map(c => { const own = !!S.cards[c.id]; return `<div class="tile some"><button class="art" data-id="${esc(c.id)}" aria-label="${esc(c.name)}, ${own ? 'owned, ' : ''}details">${artImg(c.image)}<span class="noimg">${esc(c.name)}</span><span class="no">${esc(c.localId)}</span></button><div class="meta"><span class="nm">${esc(c.name)}</span><span class="ln">${esc(c.localId)}</span>${own ? '<span class="ownpill">Owned</span>' : ''}</div><div class="sn" title="${esc(c.setName || c.setId)} #${esc(c.localId)}">${esc(c.setName || c.setId)}</div></div>`; }).join('') : '<div class="empty" style="grid-column:1/-1">No cards found.</div>';
  };
  $('#sf').addEventListener('submit', e => { e.preventDefault(); run($('#sq').value.trim()); });
  let t; $('#sq').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => run(e.target.value.trim()), 450); });
  view.addEventListener('click', e => { if (tok !== routeToken) return; if (e.target.closest('#cenbtn')) { checkCentring(); return; } const b = e.target.closest('.art,.rc-card'); if (b) openCard(b.dataset.id, null, null, null, () => {}); });
}

// measures a card's borders from a photo (centring.js)
const checkCentring = name => openCentring({ ui, icon, under: sheet, scanner, name });

/* ---------- scan a card with the camera ---------- */
// knows a card by its picture (scan/). If that isn't clear it reads the name and number (Tesseract, bundled in ocr/), which only loads when needed
let ocrWorker = null;
function loadScript(src) { return new Promise((ok, bad) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => bad(new Error('Could not load the text reader')); document.head.appendChild(s); }); }
async function getOcr(onProg) {
  if (ocrWorker) return ocrWorker;
  await loadScript('ocr/tesseract.min.js');
  ocrWorker = await Tesseract.createWorker('eng', 1, { workerPath: 'ocr/worker.min.js', corePath: 'ocr/', langPath: 'ocr/', workerBlobURL: false, gzip: true,
    logger: m => onProg && m.status && onProg(m.status, m.progress) });
  return ocrWorker;
}
// cut a strip out of the card, enlarge it and boost contrast so small print reads better
function strip(src, sx, sy, sw, sh, scale = 2.2, look = 'grayscale(1) contrast(1.6) brightness(1.05)') {
  const c = document.createElement('canvas'); c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.filter = look;
  g.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height); return c;
}
const levenshtein = (a, b) => { const m = a.length, n = b.length; if (!m) return n; if (!n) return m; let p = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const q = [i]; for (let j = 1; j <= n; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[n]; };
// how well a card name matches what the camera read (0 to 1)
function nameScore(cardName, text) {
  const words = normName(cardName).split(' ').filter(w => w.length >= 3 && !['the', 'and'].includes(w));
  const seen = normName(text).split(' ').filter(w => w.length >= 3);
  if (!words.length || !seen.length) return 0;
  let hit = 0; for (const w of words) if (seen.some(s => s === w || levenshtein(s, w) <= (w.length > 6 ? 2 : 1))) hit++;
  return hit / words.length;
}
// collector numbers: 058/102, 238/191, TG12/TG30, GG35/GG70, SWSH045, SVP 101, XY192
function parseNumber(text) {
  const t = text.toUpperCase().replace(/[Oo](?=\d)/g, '0').replace(/(?<=\d)[Oo]/g, '0').replace(/[|\\]/g, '/');
  const m = t.match(/\b([A-Z]{0,3}\d{1,3})\s*\/\s*([A-Z]{0,3}\d{2,3})\b/);
  if (m) return { num: m[1], total: m[2] };
  const p = t.match(/\b(SWSH|SVP|SV|SM|XY|BW|DP|HGSS|MEP|ME)\s?-?\s?(\d{1,3})\b/);
  if (p) return { num: p[1] + p[2], promo: p[1] };
  return null;
}
const cleanName = t => String(t || '').split('\n').map(l => l.replace(/\b(HP|BASIC|STAGE ?\d|EVOLVES FROM.*|V?MAX|TRAINER|SUPPORTER|ITEM|ENERGY)\b/gi, ' ').replace(/[^A-Za-zÀ-ÿ'’ .&-]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(w => w.length >= 2).join(' ')).filter(l => l.length >= 3).sort((a, b) => b.length - a.length)[0] || '';
// the Pokémon the camera most likely read, allowing for a smudged letter or two ("Charlzard")
function dexGuess(text) {
  const seen = normName(String(text || '').replace(/v?olves.*/gi, ' ')).split(' ').filter(w => w.length >= 4).flatMap(w => w.length > 5 ? [w, w.slice(1)] : [w]); let best = null, off = .26;
  for (const name of dexNames || []) { const w = normName(name); if (w.length < 4) continue;
    // a longer word may be the name run together with what follows it ("RayquazaVMAX")
    for (const t of seen) { if (t.length < w.length - 1) continue; const e = (levenshtein(t.length > w.length + 1 ? t.slice(0, w.length) : t, w) + (t.length > w.length + 1 ? .3 : 0)) / w.length; if (e < off) { off = e; best = name; } } }
  return best;
}
// how alike two pictures are (0 to 1), from a thumbnail of each. Brightness and tint cancel out, so shop lighting doesn't matter
const LOOK_W = 16, LOOK_H = 22;
function lookOf(src, sx, sy, sw, sh) {
  const c = document.createElement('canvas'); c.width = LOOK_W; c.height = LOOK_H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, sx, sy, sw, sh, 0, 0, LOOK_W, LOOK_H);
  const px = g.getImageData(0, 0, LOOK_W, LOOK_H).data, n = LOOK_W * LOOK_H, out = new Float32Array(n * 3);
  for (let ch = 0; ch < 3; ch++) { let m = 0, v = 0; for (let i = 0; i < n; i++) m += px[i * 4 + ch]; m /= n; for (let i = 0; i < n; i++) { const d = px[i * 4 + ch] - m; out[ch * n + i] = d; v += d * d; } v = Math.sqrt(v) || 1; for (let i = 0; i < n; i++) out[ch * n + i] /= v; }
  return out;
}
const lookAlike = (a, b) => { let t = 0; for (let i = 0; i < a.length; i++) t += a[i] * b[i]; return Math.max(0, t / 3); };
// the card rarely sits exactly in the frame, so compare a few nearby crops
function looksOf(canvas) {
  const W = canvas.width, H = canvas.height, out = [], half = document.createElement('canvas');
  half.width = 160; half.height = Math.round(160 * H / W); half.getContext('2d').drawImage(canvas, 0, 0, half.width, half.height);
  for (const z of [.82, .88, .94, 1]) for (const dx of [-.03, 0, .03]) for (const dy of [-.03, 0, .03]) { const w = half.width * z, h = half.height * z; out.push(lookOf(half, (half.width - w) / 2 + dx * half.width, (half.height - h) / 2 + dy * half.height, w, h)); }
  return out;
}
// put the candidate whose picture matches the photo first
async function rankByLook(list, canvas) {
  if (!list.length) return list;
  const looks = looksOf(canvas);
  // in small batches, likeliest first: once one plainly matches there's no need to spend data on the rest
  for (let i = 0; i < list.length && !list.some(c => c.look > .75); i += 24) await pool(list.slice(i, i + 24), 8, async c => {
    if (!c.image) return;
    // its own address, so the offline copy saved for display (which can't be read back) isn't used
    const img = new Image(); img.crossOrigin = 'anonymous'; img.src = imgUrl(c.image, 'low') + '?look';
    const late = new Promise((_, no) => setTimeout(no, 5000));
    try { await Promise.race([img.decode(), late]); const l = lookOf(img, 0, 0, img.naturalWidth, img.naturalHeight); c.look = Math.max(...looks.map(x => lookAlike(x, l))); } catch {}
  });
  for (const c of list) c.score += 2 * (c.look || 0);
  list.sort((a, b) => b.score - a.score || b.o - a.o);
  // neither the text nor the picture agrees: better to say so than show a stranger
  return list[0].look < .4 && list[0].score < 1.6 ? [] : list;
}
async function findScanned(nameText, numInfo, allText, canvas) {
  const idx = await setIndex(); const out = new Map();
  const add = (c, sid, why) => { const si = idx[sid]; if (!si || out.has(c.id)) return; out.set(c.id, { ...c, setId: sid, setName: si.name, o: si.o, why }); };
  const want = numInfo ? normNum(numInfo.num) : null;
  // 1. sets whose printed total matches, then the card with that number
  if (numInfo?.total && /^\d+$/.test(numInfo.total)) {
    const total = parseInt(numInfo.total, 10);
    const sets = Object.entries(idx).filter(([, s]) => s.official === total).map(([id]) => id).slice(0, 30);
    await pool(sets, 6, async sid => { const set = await getSet(sid); const c = set.cards.find(x => normNum(x.localId) === want); if (c) add(c, sid, 'number'); });
  }
  // 2. the name the camera read, narrowed by number when there is one
  await getDex();
  const guess = dexGuess(nameText), name = guess || cleanName(nameText);
  const words = normName(name).split(' ').filter(w => w.length >= 3);
  for (const q of [words.slice(0, 2).join(' '), words[0]].filter(Boolean)) {
    if (out.size >= 1 && !numInfo) break;
    const res = await cached('search:' + q, `${API}/cards?name=${encodeURIComponent(q)}`, DAY).catch(() => []);
    // with a photo to compare, a misread number can't hide the right card
    for (const c of res || []) if (!want || canvas || normNum(c.localId) === want) add(c, cardSetId(c), 'name');
    if (res?.length) break;
  }
  const text = (nameText || '') + ' ' + (guess || '') + ' ' + (allText || '');
  const list = [...out.values()].map(c => ({ ...c, score: nameScore(c.name, text) + (c.why === 'number' && want ? 0.5 : 0) + (want && normNum(c.localId) === want ? 0.5 : 0) }))
    .sort((a, b) => b.score - a.score || b.o - a.o);
  return (canvas ? await rankByLook(list.slice(0, 150), canvas) : list).slice(0, 24);
}
// ---- knowing a card by its picture ----
// scan/ holds a small fingerprint of every card (scripts/build-scan-index.py makes it). The camera picture gets the same
// treatment and the nearest fingerprint wins, so there's nothing to read and glare or shop lighting barely matters.
const FP_W = 16, FP_H = 22, FP_N = FP_W * FP_H * 3;
let scanIndexP = null;
const scanIndex = () => scanIndexP ||= (async () => {
  const [meta, raw] = await Promise.all([fetch('scan/cards.json').then(r => r.ok ? r.json() : Promise.reject()), fetch('scan/cards.bin').then(r => r.ok ? r.arrayBuffer() : Promise.reject())]);
  const K = meta.k, marks = new Int8Array(raw, FP_N * 4 * (K + 1)), n = marks.length / K;
  if (n !== meta.cards.length) throw new Error('index mismatch');
  return { K, n, cards: meta.cards, mean: new Float32Array(raw, 0, FP_N), basis: new Float32Array(raw, FP_N * 4, K * FP_N), marks };
})().catch(e => { scanIndexP = null; throw e; });
// running totals of the picture, so the average of any patch is four look-ups
function sumsOf(src, sx = 0, sy = 0, sw = src.width, sh = src.height) {
  const W = 180, H = Math.round(180 * sh / sw), c = sumsOf.c ||= document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'medium'; g.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data, t = new Float64Array((W + 1) * (H + 1) * 3);
  for (let y = 0; y < H; y++) for (let ch = 0; ch < 3; ch++) { let run = 0; for (let x = 0; x < W; x++) { run += px[(y * W + x) * 4 + ch]; t[((y + 1) * (W + 1) + x + 1) * 3 + ch] = t[(y * (W + 1) + x + 1) * 3 + ch] + run; } }
  return { W, H, t };
}
// 16 x 22 averages of one crop, each compared with its surroundings, then squeezed to K numbers. Same steps as the script
const fpA = new Float32Array(FP_N), fpD = new Float32Array(FP_N);
function fingerprint(ix, im, x0, y0, w, h) {
  const { W, H, t } = im, cx = v => Math.max(0, Math.min(W, Math.round(v))), cy = v => Math.max(0, Math.min(H, Math.round(v))), R = 2;
  for (let j = 0; j < FP_H; j++) { const a = Math.min(H - 1, cy(y0 + h * j / FP_H)), b = Math.max(a + 1, cy(y0 + h * (j + 1) / FP_H));
    for (let i = 0; i < FP_W; i++) { const l = Math.min(W - 1, cx(x0 + w * i / FP_W)), r = Math.max(l + 1, cx(x0 + w * (i + 1) / FP_W)), area = (r - l) * (b - a);
      for (let ch = 0; ch < 3; ch++) fpA[(j * FP_W + i) * 3 + ch] = (t[(b * (W + 1) + r) * 3 + ch] - t[(a * (W + 1) + r) * 3 + ch] - t[(b * (W + 1) + l) * 3 + ch] + t[(a * (W + 1) + l) * 3 + ch]) / area; } }
  let len = 0; const n = (2 * R + 1) ** 2, m = [0, 0, 0], q = [0, 0, 0];
  for (let j = 0; j < FP_H; j++) for (let i = 0; i < FP_W; i++) {
    m.fill(0); q.fill(0);
    for (let v = -R; v <= R; v++) { const jj = Math.max(0, Math.min(FP_H - 1, j + v)); for (let u = -R; u <= R; u++) { const k = (jj * FP_W + Math.max(0, Math.min(FP_W - 1, i + u))) * 3; for (let ch = 0; ch < 3; ch++) { const p = fpA[k + ch]; m[ch] += p; q[ch] += p * p; } } }
    let sd = 0; for (let ch = 0; ch < 3; ch++) { m[ch] /= n; sd += Math.max(0, q[ch] / n - m[ch] * m[ch]); } sd = Math.sqrt(sd / 3) + 8;
    for (let ch = 0; ch < 3; ch++) { const d = Math.max(-2, Math.min(2, (fpA[(j * FP_W + i) * 3 + ch] - m[ch]) / sd)); fpD[ch * FP_W * FP_H + j * FP_W + i] = d; len += d * d; }
  }
  len = Math.sqrt(len) || 1; for (let i = 0; i < FP_N; i++) fpD[i] = fpD[i] / len - ix.mean[i];
  const out = new Float32Array(ix.K); let o = 0;
  for (let k = 0; k < ix.K; k++) { let a = 0; const at = k * FP_N; for (let i = 0; i < FP_N; i++) a += ix.basis[at + i] * fpD[i]; out[k] = a; o += a * a; }
  o = Math.sqrt(o) * 127 || 1; for (let k = 0; k < ix.K; k++) out[k] /= o;
  return out;
}
// the cards that look most like what's in the frame. The card never sits exactly in it, so try nearby crops, then home in
function lookUp(ix, im) {
  const { K, n, marks } = ix, best = new Float32Array(n).fill(-1), at = new Uint8Array(n), crops = [];
  for (const z of [.82, .885, .95]) for (const dx of [-.035, 0, .035]) for (const dy of [-.03, 0, .03]) crops.push([z, dx, dy]);
  const take = ([z, dx, dy]) => { const w = im.W * z, h = w * 88 / 63; return fingerprint(ix, im, (im.W - w) / 2 + dx * im.W, (im.H - h) / 2 + dy * im.H, w, h); };
  // the first 32 numbers carry most of the picture: use them to drop the thousands that are nothing like it, then compare the rest in full
  const prints = crops.map(take), rough = new Float32Array(n).fill(-1);
  for (const f of prints) for (let i = 0, p = 0; i < n; i++, p += K) { let a = 0; for (let k = 0; k < 32; k++) a += f[k] * marks[p + k]; if (a > rough[i]) rough[i] = a; }
  const bar = Float32Array.from(rough).sort()[Math.max(0, n - 1200)];
  for (let i = 0; i < n; i++) if (rough[i] >= bar) prints.forEach((f, ci) => { const p = i * K; let a = 0; for (let k = 0; k < K; k++) a += f[k] * marks[p + k]; if (a > best[i]) { best[i] = a; at[i] = ci; } });
  const short = []; let floor = -1;
  for (let i = 0; i < n; i++) if (best[i] > floor) { short.push(i); if (short.length > 120) { short.sort((a, b) => best[b] - best[a]); short.length = 40; floor = best[short[39]]; } }
  short.sort((a, b) => best[b] - best[a]); short.length = Math.min(short.length, 40);
  for (const ci of new Set(short.slice(0, 6).map(i => at[i]))) { const [z, dx, dy] = crops[ci];
    for (const a of [-.022, 0, .022]) for (const b of [-.017, 0, .017]) for (const c of [-.015, 0, .015]) { const f = take([z + a, dx + b, dy + c]); for (const i of short) { let v = 0; const p = i * K; for (let k = 0; k < K; k++) v += f[k] * marks[p + k]; if (v > best[i]) best[i] = v; } } }
  short.sort((a, b) => best[b] - best[a]);
  // printings that share the same art can't be told apart by looking: keep them together, and measure the lead over the next different picture
  const same = i => { let v = 0; for (let k = 0; k < K; k++) v += marks[i * K + k] * marks[short[0] * K + k]; return v / 16129 > .88; };
  const twins = short.filter(i => i === short[0] || (same(i) && best[i] > best[short[0]] - .08)), next = short.find(i => !twins.includes(i));
  const list = short.slice(0, 24).map(i => { const [id, serie, sid, no, name] = ix.cards[i]; return { id, name, localId: no, image: `https://assets.tcgdex.net/en/${serie}/${sid}/${no}`, look: best[i], twin: twins.includes(i) }; });
  return { list, score: best[short[0]], lead: best[short[0]] - (next == null ? 0 : best[next]), twins: twins.length };
}
const plain = m => m.score > .8 && m.lead > .08, likely = m => m.score > .72 && m.lead > .05;
async function readCard(canvas, onProg) {
  const w = await getOcr(onProg);
  const W = canvas.width, H = canvas.height;
  onProg && onProg('reading the card', 1);
  // generous strips, so a card that isn't lined up exactly with the frame still reads
  const top = await w.recognize(strip(canvas, 0, 0, W * 0.82, H * 0.16));
  let name = top.data.text; await getDex();
  // names printed over artwork are the hard ones: look again at just the name, a few different ways
  for (const look of ['grayscale(1) contrast(2.6) brightness(.8)', 'grayscale(1) invert(1) contrast(2.4)', 'grayscale(1) contrast(3) brightness(1.5)', 'none']) {
    if (dexGuess(name)) break;
    name += '\n' + (await w.recognize(strip(canvas, W * 0.12, H * 0.025, W * 0.62, H * 0.085, 2, look))).data.text;
  }
  const bot = await w.recognize(strip(canvas, 0, H * 0.82, W, H * 0.18, 2.4));
  let bottom = bot.data.text;
  // the number is tiny: if it didn't read, look closer at each corner
  for (const x of [0, W * 0.5]) if (!parseNumber(bottom)) bottom += '\n' + (await w.recognize(strip(canvas, x, H * 0.87, W * 0.5, H * 0.12, 4))).data.text;
  return { name, bottom };
}
// the scanner fills the screen: point, tap, and the card comes back with its price, ready for the next one
let scanner = null;
// reprints with the same art: the small print says which one this is
async function pickTwin(canvas, twins) {
  const w = await getOcr(), W = canvas.width, H = canvas.height; let num = null;
  for (const [x, y, ww, k] of [[0, .82, 1, 2.4], [0, .87, .5, 4], [.5, .87, .5, 4]]) { num = parseNumber((await w.recognize(strip(canvas, W * x, H * y, W * ww, H * (.99 - y), k))).data.text); if (num) break; }
  if (!num) return null;
  const idx = await setIndex(), total = parseInt(num.total, 10);
  const fits = twins.filter(c => normNum(c.localId) === normNum(num.num));
  return fits.find(c => idx[cardSetId(c)]?.official === total) || (fits.length === 1 ? fits[0] : null);
}
function openScanner() {
  if (scanner) return;
  const back = document.activeElement, el = document.createElement('div'); el.className = 'scan'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Scan a card');
  el.innerHTML = `<div class="scanview"><video playsinline muted autoplay></video><div class="scanframe" aria-hidden="true"><i><canvas hidden></canvas><b></b></i></div></div>
    <div class="scan-top"><button class="iconbtn" data-x aria-label="Close the scanner">${ui('x')}</button>
      <p class="scanmsg" role="status">Starting camera…</p>
      <button class="iconbtn" data-torch aria-pressed="false" aria-label="Light" hidden>${icon('lightning')}</button></div>
    <div class="scan-bar"><label class="scan-side" tabindex="0" role="button">${icon('image-square')}Photo<input type="file" accept="image/*" hidden></label>
      <button class="shutter" aria-label="Scan this card" disabled></button>
      <button class="scan-side" data-type>${icon('keyboard')}Type it</button></div>
    <section class="scan-res" aria-live="polite" hidden></section>`;
  sheet.before(el); document.body.style.overflow = 'hidden';
  const $s = q => el.querySelector(q), vid = $s('video'), msg = $s('.scanmsg'), res = $s('.scan-res'), shot = $s('.scanframe canvas'), shutter = $s('.shutter');
  let stream = null, turn = 0, watch = 0, seenLast = null, gone = 0, readyAt = 0, list = [], fx = null, read = { name: '', no: '' };
  const say = t => { msg.textContent = t; };
  const stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; vid.srcObject = null; shutter.disabled = true; };
  const start = async () => {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (!scanner || document.hidden || stream) { st.getTracks().forEach(t => t.stop()); return; }
      stream = st; vid.srcObject = st; await vid.play().catch(() => {});
      const torch = !!st.getVideoTracks()[0]?.getCapabilities?.().torch; $s('[data-torch]').hidden = !torch; $s('[data-torch]').setAttribute('aria-pressed', 'false');
      shutter.disabled = false; el.classList.remove('nocam'); if (!el.dataset.state) say('Hold a card in the frame');
    } catch { if (scanner) { el.classList.add('nocam'); if (!el.dataset.state) say('No camera. Choose a photo or type the card in.'); } }
  };
  // back to a live camera, ready for the next card
  const ready = () => { turn++; gone = 0; readyAt = performance.now() + 550; // the frame is still sliding back
    delete el.dataset.state; res.hidden = true; res.innerHTML = ''; shot.hidden = true; shutter.disabled = !stream; say(stream ? 'Hold a card in the frame' : 'No camera. Choose a photo or type the card in.'); };
  const fixForm = open => `<form class="scanfix" ${open ? '' : 'hidden'}><input class="field nosrch" name="n" value="${esc(read.name)}" placeholder="Card name" aria-label="Card name" autocomplete="off"><input class="field nosrch" name="no" value="${esc(read.no)}" placeholder="Number, e.g. 58/102" aria-label="Card number" autocomplete="off"><button class="btn pri">Find it</button></form>`;
  const panel = html => { el.dataset.state = 'done'; res.innerHTML = html; res.hidden = false; res.scrollTop = 0; };
  const typeIt = () => { turn++; list = []; say('Type what you can read'); panel(`<h2>Find it by hand</h2><p class="small">The number is in a bottom corner. The name alone works too.</p>${fixForm(true)}<div class="scan-acts"><button class="btn" data-next>Back to the camera</button></div>`); if (matchMedia('(hover:hover)').matches) res.querySelector('input').focus(); };
  // the match, big enough to check against the card in your hand, with what each version is worth
  const show = async k => {
    const c = list[k], my = ++turn, owned = () => Object.values(S.cards[c.id] || {}).reduce((a, q) => a + q, 0), sure = k === 0 && (c.sure != null ? c.sure : c.look == null ? c.score >= 1.4 : c.look > .6 || c.score >= 2.6);
    say(sure ? 'Found it' : c.reprint ? 'Which printing is it?' : 'Is this the one?');
    panel(`<div class="scan-hit"><button class="scan-card" data-open aria-label="${esc(c.name)}, details">${artImg(c.image, 'high')}<span class="noimg">${esc(c.name)}</span></button>
        <div class="scan-info"><h2>${esc(c.name)}</h2><p class="small">${esc(c.setName)} · <span class="num">${esc(c.localId)}</span></p><div class="scan-prices"><p class="small">Getting prices…</p></div></div></div>
      <div class="scan-acts"><button class="btn pri" data-next>Scan next</button><button class="btn" data-open>Details</button></div>
      ${list.length > 1 ? `<p class="small scan-or">${sure ? 'Not it? Other matches' : c.reprint ? 'Same art, more than one printing. Check the number' : 'Tap the one in your hand'}</p><div class="strip">${list.map((x, i) => `<button class="rc-card" data-k="${i}" aria-pressed="${i === k}" aria-label="${esc(x.name)}, ${esc(x.setName)} ${esc(x.localId)}">${artImg(x.image)}<span class="noimg">${esc(x.name)}</span></button>`).join('')}</div>` : ''}
      <button class="linkbtn" data-fix>Wrong card? Type it in</button>${fixForm(false)}`);
    const strip = res.querySelector('.strip'), on = strip?.querySelector('[aria-pressed=true]'); if (on) strip.scrollLeft = on.offsetLeft - 24;
    fx ||= await getFx(); const d = await getCard(c.id).catch(() => null);
    if (my !== turn || !scanner) return;
    sawCard(c.id, d);
    const draw = () => {
      const vs = d ? variantsFor(c.id, d, c.setId).map(v => ({ v, pr: priceFor(c.id, v.key, d, fx) })) : [], n = owned();
      res.querySelector('.scan-prices').innerHTML = (vs.length ? vs.map(({ v, pr }) => { const q = qty(c.id, v.key); return `<div><span>${esc(v.label)}${q ? ` <span class="ownpill">${q > 1 ? '×' + q : 'Owned'}</span>` : ''}</span><b class="num">${pr ? aud(pr.aud) : '–'}</b><button data-add="${esc(v.key)}" aria-label="Add ${esc(v.label)} to ${esc(S.colls[collUI.adding]?.name || 'your binder')}">+</button></div>`; }).join('') : '<p class="small">Prices didn\'t load. Open Details to try again.</p>')
        + (vs.length && !n ? '<p class="small">Not in your binder yet</p>' : '');
    };
    draw(); scanner.redraw = () => { if (my === turn && !res.hidden) draw(); };
    scanner.add = key => { const label = variantsFor(c.id, d, c.setId).find(v => v.key === key)?.label || '', col = collUI.adding && S.colls[collUI.adding] ? collUI.adding : null;
      // filling a collection? the copy goes there, not into the set
      const have = () => col ? collQty(col, c.id, key) : qty(c.id, key), put = n => col ? setCollQty(col, c.id, key, n, { name: d.name, img: d.image, set: d.set?.name, no: d.localId }) : setQty(c.id, key, n);
      put(have() + 1); if (navigator.vibrate) navigator.vibrate(10); draw();
      toast(`${c.name} ${label} added${col ? ' to ' + S.colls[col].name : ''}`, () => { put(Math.max(0, have() - 1)); scanner?.redraw?.(); }); };
  };
  const found = l => { list = l; if (l.length) return show(0);
    say('No match'); panel(`<h2>Couldn't match that one</h2><p class="small">${read.name || read.no ? `Read “${esc([read.name, read.no].filter(Boolean).join(' '))}”. Fix it below, or try` : 'Try'} again a little closer, flat and away from glare.</p>${fixForm(true)}<div class="scan-acts"><button class="btn" data-next>Try again</button></div>`); };
  const run = async canvas => {
    const my = ++turn; shutter.disabled = true; res.hidden = true; el.dataset.state = 'busy';
    shot.width = canvas.width; shot.height = canvas.height; shot.getContext('2d').drawImage(canvas, 0, 0); shot.hidden = false; say('Reading the card…');
    try {
      // by its picture first: right away, and it doesn't care about glare or fancy lettering
      const ix = await scanIndex().catch(() => null), m = ix && lookUp(ix, sumsOf(canvas)), idx = m && await setIndex().catch(() => null);
      if (my !== turn || !scanner) return;
      const seen = m && idx ? m.list.map(c => ({ ...c, setId: cardSetId(c), score: 2 * c.look })).filter(c => idx[c.setId]).map(c => ({ ...c, setName: idx[c.setId].name, o: idx[c.setId].o })) : [];
      read = { name: '', no: '' };
      if (seen.length && likely(m)) {
        const twins = seen.filter(c => c.twin), pick = twins.length > 1 ? await pickTwin(canvas, twins).catch(() => null) : seen[0];
        if (my !== turn || !scanner) return;
        const first = pick || seen[0]; seenLast = first.id;
        return found([{ ...first, sure: !!pick && plain(m), reprint: !pick }, ...seen.filter(c => c.id !== first.id && (c.twin || c.look > m.score - .2))]);
      }
      const r = await readCard(canvas, (s, p) => { if (my === turn) say(/load|init/i.test(s) ? `Getting ready${p ? ' ' + Math.round(p * 100) + '%' : ''}, first scan only` : 'Reading the card…'); });
      if (my !== turn || !scanner) return;
      const num = parseNumber(r.bottom) || parseNumber(r.name); read = { name: cleanName(r.name), no: num ? num.num + (num.total ? '/' + num.total : '') : '' };
      say('Finding a match…');
      const l = await findScanned(r.name, num, r.bottom, canvas);
      if (my !== turn || !scanner) return;
      // nothing readable either: offer the nearest pictures rather than a dead end
      found(l.length ? l : m && m.score > .66 ? seen.slice(0, 12) : []); seenLast = list[0]?.id || null;
    } catch (e) { if (my !== turn || !scanner) return; read = { name: '', no: '' }; found([]); }
  };
  const close = () => { if (!scanner) return; scanner = null; turn++; stop(); clearTimeout(watch); document.removeEventListener('visibilitychange', seen); if (sheet.hidden) document.body.style.overflow = ''; el.classList.add('out'); setTimeout(() => el.remove(), 220); back?.focus?.({ preventScroll: true }); if (edits !== editsAt) redrawInPlace(); };
  // never leave the camera on behind a locked screen or another app
  const seen = () => { if (document.hidden) stop(); else if (!stream) start(); };
  document.addEventListener('visibilitychange', seen);
  const editsAt = edits;
  scanner = { close, pause: stop, resume: () => { if (!stream && !document.hidden) start(); }, back: () => { if (history.state?.scan) history.back(); else close(); }, el };
  const frame = () => {
    // map the on-screen frame onto the video picture (the video fills its box, cropped like object-fit: cover)
    const box = $s('.scanview').getBoundingClientRect(), fr = $s('.scanframe i').getBoundingClientRect();
    const k = Math.max(box.width / vid.videoWidth, box.height / vid.videoHeight);
    const ox = (vid.videoWidth * k - box.width) / 2, oy = (vid.videoHeight * k - box.height) / 2;
    const mx = fr.width * 0.06, my = fr.height * 0.04; // a little extra around the frame
    let sx = (fr.left - box.left + ox - mx) / k, sy = (fr.top - box.top + oy - my) / k, sw = (fr.width + 2 * mx) / k, sh = (fr.height + 2 * my) / k;
    sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(sw, vid.videoWidth - sx); sh = Math.min(sh, vid.videoHeight - sy);
    return [sx, sy, sw, sh];
  };
  const grab = () => { const [x, y, w, h] = frame(), c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); c.getContext('2d').drawImage(vid, x, y, w, h, 0, 0, c.width, c.height); return c; };
  shutter.onclick = () => { if (!vid.videoWidth) return; if (navigator.vibrate) navigator.vibrate(10); run(grab()); };
  // hold a card in the frame and it's recognised without a tap: twice in a row, and plainly ahead of every other picture.
  // The card you just scanned has to leave the frame before it counts again
  const look = async () => {
    const ix = await scanIndex().catch(() => null); if (!ix) return;
    let last = null;
    const step = () => {
      if (!scanner || scanner.el !== el) return;
      let wait = 260;
      if (stream && vid.videoWidth && !el.dataset.state && !document.hidden && sheet.hidden && performance.now() > readyAt) {
        const t = performance.now(), m = lookUp(ix, sumsOf(vid, ...frame())), top = plain(m) ? m.list[0].id : null;
        const isTop = id => !!id && m.list.some(c => c.twin && c.id === id);
        gone = isTop(seenLast) ? 0 : gone + 1; if (gone > 2) seenLast = null;
        const again = top && isTop(last); last = top;
        if (again && !isTop(seenLast)) { last = null; if (navigator.vibrate) navigator.vibrate(18); run(grab()); }
        wait = Math.max(wait, (performance.now() - t) * 1.5); // slower phones look less often, so the picture stays smooth
      }
      watch = setTimeout(step, wait);
    };
    step();
  };
  $s('input[type=file]').onchange = async e => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    const img = await createImageBitmap(f).catch(() => null); if (!img || !scanner) { say('That photo didn\'t open. Try another.'); return; }
    // a photo is assumed to be mostly card; trim to the card's shape around the centre
    const c = document.createElement('canvas');
    let w = img.width, h = img.height; if (w / h > 63 / 88) w = h * 63 / 88; else h = w * 88 / 63;
    c.width = Math.round(w); c.height = Math.round(h);
    c.getContext('2d').drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, w, h);
    run(c);
  };
  $s('label.scan-side').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $s('input[type=file]').click(); } };
  el.addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, my = ++turn, no = f.no.value.trim(); read = { name: f.n.value.trim(), no };
    if (!read.name && !no) { f.n.focus(); return; }
    say('Finding a match…'); f.querySelector('button').disabled = true;
    const l = await findScanned(read.name, parseNumber(no.replace(/\s/g, '')) || (no ? { num: no } : null), '').catch(() => []);
    if (my === turn && scanner) found(l);
  });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('x' in b.dataset) scanner?.back();
    else if ('next' in b.dataset) ready();
    else if ('type' in b.dataset) typeIt();
    else if ('fix' in b.dataset) { const f = res.querySelector('.scanfix'); f.hidden = false; b.remove(); f.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    else if ('open' in b.dataset) openCard(res.querySelector('[data-k][aria-pressed=true]') ? list[+res.querySelector('[data-k][aria-pressed=true]').dataset.k].id : list[0].id, null, null, null, () => { document.body.style.overflow = scanner ? 'hidden' : ''; scanner?.redraw?.(); });
    else if (b.dataset.add) scanner?.add?.(b.dataset.add);
    else if (b.dataset.k) show(+b.dataset.k);
    else if ('torch' in b.dataset) { const on = b.getAttribute('aria-pressed') !== 'true'; stream?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }).then(() => b.setAttribute('aria-pressed', on), () => { b.hidden = true; }); }
  });
  try { history.pushState({ ...(history.state || {}), scan: 1 }, ''); } catch {}
  start(); look(); $s('[data-x]').focus({ preventScroll: true });
}
document.querySelector('[data-scan]').onclick = () => openScanner();
addEventListener('popstate', e => { if (scanner && !e.state?.scan) scanner.close(); else if (!scanner && e.state?.scan && !e.state.sheet) history.back(); });
addEventListener('keydown', e => {
  if (!scanner || !sheet.hidden) return;
  if (e.key === 'Escape') scanner.back();
  if (e.key === 'Tab') { const f = [...scanner.el.querySelectorAll('button:not(:disabled),input:not([type=file]),label')].filter(x => x.offsetParent), i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus(); }
}, true);

/* ---------- CSV import (Collectr) ---------- */
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const head = (rows.shift() || []).map(h => h.trim());
  return rows.filter(r => r.some(x => x.trim())).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
const col = (r, ...names) => { for (const n of names) { const k = Object.keys(r).find(k => k.toLowerCase().startsWith(n.toLowerCase())); if (k && r[k] !== '') return r[k]; } return ''; };
function variantFromCollectr(s) {
  const n = String(s || '').toLowerCase();
  if (!n || n === 'normal' || n === 'unlimited') return { key: 'normal' };
  if (n === 'holofoil' || n === 'holo' || n === 'unlimited holofoil') return { key: 'holo' };
  if (n === 'reverse holofoil' || n === 'reverse holo') return { key: 'reverse' };
  if (n.startsWith('1st edition')) return { key: 'firstEdition' };
  // anything else (Poké Ball / Master Ball patterns, stamps): keep it as its own variant
  return { key: 'c:' + slug(s), label: s };
}
// strip TCGplayer-style prefixes like "SV08: Surging Sparks" or "SWSH12: Silver Tempest"
const cleanSetName = s => normName(String(s).replace(/^[A-Z0-9]{2,8}:\s*/, ''));
function matchSet(name, allSets) {
  const n = cleanSetName(name); if (!n) return null;
  let hit = allSets.find(s => normName(s.name) === n);
  if (!hit) hit = allSets.find(s => normName(s.name).replace(/^(scarlet and violet|sword and shield|sun and moon|mega evolution) /, '') === n);
  if (!hit) { const c = allSets.filter(s => normName(s.name).includes(n) || n.includes(normName(s.name))); if (c.length === 1) hit = c[0]; }
  return hit || null;
}
async function analyseImport(rows, onProg) {
  const series = await getSeriesFull();
  const allSets = series.flatMap(s => s.sets || []);
  const out = { matched: [], unmatched: [], skipped: 0 };
  const groups = new Map();
  for (const r of rows) {
    const cat = col(r, 'Category');
    const q = parseInt(col(r, 'Quantity') || '1', 10);
    if ((cat && !/pok/i.test(cat)) || !q || q < 0 || /^true$/i.test(col(r, 'Watchlist'))) { out.skipped++; continue; }
    const setName = col(r, 'Set');
    (groups.get(setName) || groups.set(setName, []).get(setName)).push({ r, q });
  }
  let gi = 0;
  for (const [setName, items] of groups) {
    onProg && onProg(++gi, groups.size, setName);
    const s = matchSet(setName, allSets);
    const set = s ? await getSet(s.id).catch(() => null) : null;
    for (const { r, q } of items) {
      const name = col(r, 'Product Name', 'Name'), num = col(r, 'Card Number', 'Number'), vari = col(r, 'Variance', 'Printing', 'Variant');
      const base = { setName, name, num, vari, q, grade: col(r, 'Grade') };
      if (!set) { out.unmatched.push({ ...base, why: s ? 'Set not available yet' : 'Set not found' }); continue; }
      const nn = normNum(num), nm = normName(name);
      let card = nn && set.cards.find(c => normNum(c.localId) === nn && (!nm || normName(c.name) === nm || normName(c.name).startsWith(nm.split(' ')[0])));
      if (!card && nn) card = set.cards.find(c => normNum(c.localId) === nn);
      if (!card) card = set.cards.find(c => normName(c.name) === nm);
      if (!card) { out.unmatched.push({ ...base, why: `Card not in ${set.name}` }); continue; }
      out.matched.push({ ...base, card: { id: card.id, name: card.name, localId: card.localId }, set: { id: set.id, name: set.name, logo: set.logo }, v: variantFromCollectr(vari) });
    }
  }
  return out;
}
function applyImport(res, mode) {
  if (mode === 'replace') { S.cards = {}; }
  for (const m of res.matched) {
    if (m.v.label) { S.names[m.v.key] = m.v.label; (S.cardCustom[m.card.id] ||= []).some(c => c.key === m.v.key) || S.cardCustom[m.card.id].push({ key: m.v.key, label: m.v.label }); }
    setQty(m.card.id, m.v.key, qty(m.card.id, m.v.key) + m.q);
    if (!S.summaries[m.set.id]) S.summaries[m.set.id] = { name: m.set.name, logo: m.set.logo || '', base: [0, 0], master: [0, 0], value: 0, t: Date.now() };
    S.summaries[m.set.id].t = Date.now();
  }
  // keep unmatched rows so they can be retried once the database catches up
  const key = u => [u.setName, u.num, u.name, u.vari].join('|');
  const have = new Set(S.pending.map(key));
  for (const u of res.unmatched) if (!have.has(key(u))) S.pending.push(u);
  save();
}
async function retryPending() {
  if (!S.pending.length) return 0;
  const rows = S.pending.map(u => ({ Category: 'Pokemon', Set: u.setName, 'Product Name': u.name, 'Card Number': u.num, Variance: u.vari, Quantity: String(u.q), Grade: u.grade || '' }));
  const res = await analyseImport(rows);
  S.pending = [];
  applyImport(res, 'merge');
  return res.matched.length;
}

/* ---------- settings ---------- */
async function viewSettings(tok) {
  const fx = await getFx();
  if (tok !== routeToken) return;
  const nCards = Object.keys(S.cards).length;
  const signedIn = cloud.status().signedIn, links = S.myShares?.length || 0, wash = Object.values(S.summaries).flatMap(x => x.top || []).sort((x, y) => (y.aud || y.v || 0) - (x.aud || x.v || 0))[0]?.image;
  view.innerHTML = `<div class="hdr"><h1 class="title">Settings</h1></div>
    <section class="scloud">${wash ? `<img class="scloud-wash" src="${esc(imgUrl(wash, 'low'))}" alt="" onerror="this.remove()">` : ''}<div id="cloudbox"></div></section>
    <h2 class="sgh">Family and friends</h2>
    <div class="sgroup">
      ${row('hhrow', 'users-three', 'Shared collection', '', '<div id="hhbox"></div>')}
      ${row('sharerow', ['link', links ? 'on' : ''], 'Share links', links ? `${links} on` : 'None on', `<div id="sharebox">${sharesPanelHTML()}</div>`)}
    </div>
    <h2 class="sgh">Your collection</h2>
    <div class="sgroup">
      ${row('improw', ['tray-arrow-down', S.pending.length ? 'on' : ''], 'Import from Collectr', S.pending.length ? `${S.pending.length} waiting` : '', `<p>In Collectr, export your portfolio to CSV, then choose the file here. Cards are matched by set and card number, with the card name as a backup.</p>
        <div class="row"><label class="btn pri" for="csvfile">Choose CSV file</label><input type="file" id="csvfile" accept=".csv,text/csv" hidden></div>
        <div id="impres"></div>
        ${S.pending.length ? `<div class="note">${S.pending.length} ${S.pending.length === 1 ? 'row' : 'rows'} from earlier imports ${S.pending.length === 1 ? 'is' : 'are'} waiting for their set to be added to the card database.
          <div class="row" style="margin-top:8px"><button class="btn" id="retry">Try matching again</button><button class="btn ghost" id="showpend">Show them</button><button class="btn ghost" id="droppend">Discard</button></div><div id="pendlist"></div></div>` : ''}`, S.pending.length)}
      ${row('bakrow', 'floppy-disk', 'Backup file', `${nCards.toLocaleString('en-AU')} ${nCards === 1 ? 'card' : 'cards'}`, `<p>${signedIn ? 'A file copy of your collection' : 'Without cloud backup your collection lives in this browser only. Download a copy now and then'}, to keep or to move to another device.</p>
        <div class="row"><button class="btn pri" id="exp">Download</button><button class="btn" id="copyexp">Copy</button><label class="btn" for="impfile">Restore from a file</label><input type="file" id="impfile" accept=".json,application/json" hidden></div>
        <textarea class="out" id="expout" hidden readonly></textarea>`)}
    </div>
    <h2 class="sgh">Prices</h2>
    <div class="sgroup">
      <label class="srw srl pk">${icon('tag')}<b>Price source</b><select id="src" class="sv"><option value="tcgplayer">TCGplayer, US</option><option value="cardmarket">Cardmarket, EU</option></select></label>
      <label class="srw srl">${icon('currency-circle-dollar')}<b>1 USD in AUD</b><input type="number" class="sv num" id="fxo" step="0.0001" min="0.5" max="3" inputmode="decimal" placeholder="${fx.manual ? 'Live rate' : fx.AUD.toFixed(4) + ' live'}" value="${esc(S.settings.fxOverride ?? '')}"></label>
    </div>
    <p class="small sgn">No free source offers Australian prices, so values are US or EU market prices converted at the daily rate${fx.date ? ` (${esc(niceDate(fx.date))})` : ''}. Treat them as a guide, and set your own price on a card when you know the local value.</p>
    <h2 class="sgh">App</h2>
    <div class="sgroup">
      <button class="srw srl" id="fpsbtn" role="switch" aria-checked="${!!fpsMeter.on}">${icon('gauge')}<b>Speed meter</b><i class="sw" aria-hidden="true"></i></button>
      <button class="srw srl" id="clrcache">${icon('arrows-clockwise')}<b>Reload card data</b><span class="sv">Keeps your cards</span></button>
      ${row('wiperow', TRASH, 'Delete my collection', '', '<p>Removes every card, want and price you\'ve entered.</p><button class="btn danger" id="wipe">Delete my collection</button>')}
    </div>
    <p class="small sfoot"><img src="icons/icon.svg" alt="" width="34" height="34">Master Binder ${BUILD}<br>Card data and images from TCGdex, exchange rates from Frankfurter.<br>Not affiliated with or endorsed by The Pokémon Company.</p>`;
  view.querySelectorAll('details.srw').forEach(d => d.addEventListener('toggle', () => settingsOpen[d.open ? 'add' : 'delete'](d.id)));
  $('#src').value = S.settings.source;
  $('#src').onchange = e => { S.settings.source = e.target.value; save(); toast('Price source saved'); };
  $('#fxo').onchange = e => { const v = parseFloat(e.target.value); S.settings.fxOverride = v > 0 ? v : null; save(); toast(v > 0 ? 'Manual rate saved' : 'Using live rate'); };
  const householdHTML = st => {
    if (st.owner) return `<p>You're using ${esc(st.ownerEmail || 'someone else')}'s collection. Changes either of you make show up for both.</p>
      <div class="row"><button class="btn ghost" data-leave>Leave shared collection</button></div>`;
    const list = st.members.map(m => `<li><span>${esc(m.email)}</span><span class="small">${m.joined ? 'Joined' : 'Invited'}</span><button class="btn ghost" data-rm="${esc(m.email)}">Remove</button></li>`).join('');
    return `<p>Let someone in your household see and tick off this collection from their own login, on their own phone.</p>
      ${list ? `<ul class="hhlist">${list}</ul>` : ''}
      <form class="form"><label>Their email<input type="email" name="email" required autocomplete="off" inputmode="email" placeholder="name@example.com"></label><button class="btn">Invite</button></form><p class="small" id="hhmsg"></p>`;
  };
  const renderCloud = () => {
    const box = $('#cloudbox'); if (!box) return;
    const st = cloud.status(); if (!st.signedIn) renderHousehold(null);
    if (!st.enabled) { box.innerHTML = `<h2>Cloud backup</h2><p>Not set up yet. Once it is, sign in here to back up and sync your collection.</p>`; return; }
    if (!st.signedIn) {
      box.innerHTML = `<p class="sstate">${icon('cloud-slash')}Only on this device</p><h2>Back up your collection</h2><p>Sign in and it's saved and synced across your devices. We'll email you a link, so there's no password.</p>
        <form class="form" id="cloudform"><label>Email<input type="email" name="email" required autocomplete="email" inputmode="email" placeholder="you@example.com"></label><button class="btn pri">Email me a sign-in link</button></form><p class="small" id="cloudmsg"></p>`;
      $('#cloudform').onsubmit = async e => { e.preventDefault(); const b = e.target.querySelector('button'), m = $('#cloudmsg'); b.disabled = true; try { await cloud.sendLink(new FormData(e.target).get('email').trim()); m.textContent = 'Check your email and tap the link on this device. It opens the app signed in.'; } catch (err) { m.textContent = err.message; b.disabled = false; } };
      return;
    }
    const when = st.at ? new Date(st.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'not yet';
    box.innerHTML = `<p class="sstate">${st.state === 'syncing' ? icon('cloud-arrow-up', 'on busy') : st.state === 'error' ? icon('cloud-warning', 'bad on') : icon('cloud-check', 'good on')}${st.state === 'syncing' ? 'Syncing…' : st.state === 'error' ? 'Last sync failed' : 'Backed up'}</p><h2>${st.state === 'error' ? 'Your latest changes aren\'t backed up yet' : `${nCards.toLocaleString('en-AU')} ${nCards === 1 ? 'card' : 'cards'} safe in the cloud`}</h2>
      <p>${st.state === 'error' ? esc(st.lastErr) + '. ' : ''}Last synced ${esc(when)}${st.email ? `, signed in as ${esc(st.email)}` : ''}.</p>
      <div class="row"><button class="btn" id="syncnow">Sync now</button><button class="btn ghost" id="signout">Sign out</button></div>`;
    $('#syncnow').onclick = () => cloud.pull();
    $('#signout').onclick = async () => { if (await ask({ title: 'Sign out?', text: 'Your collection stays on this device, but stops backing up until you sign in again.', yes: 'Sign out', danger: false })) { cloud.signOut(); renderCloud(); toast('Signed out. Your collection stays on this phone.'); } };
    renderHousehold(st);
  };
  // its own panel, redrawn only when something in it changes, so a background sync doesn't wipe a half-typed email
  const renderHousehold = st => {
    const hb = $('#hhbox'); if (!hb) return;
    const html = st?.signedIn ? householdHTML(st) : '';
    $('#hhrow').hidden = !html; if (html) $('#hhrow .icn').classList.toggle('on', !!(st.owner || st.members.length)), $('#hhrow .sv').textContent = st.owner ? 'Joined' : st.members.length ? `${st.members.length + 1} people` : 'Just you';
    if (hb.dataset.html === html) return; hb.dataset.html = html; hb.innerHTML = html;
    hb.onclick = async e => {
      const b = e.target.closest('button'); if (!b || b.closest('form')) return;
      if (!await ask(b.dataset.leave != null ? { title: 'Leave the shared collection?', text: 'This device keeps a copy as your own. Changes stop showing up for the other person.', yes: 'Leave' } : { title: `Remove ${b.dataset.rm}?`, text: 'They keep a copy on their phone, but no longer see your changes.', yes: 'Remove' })) return;
      b.disabled = true;
      try {
        if (b.dataset.leave != null) { await cloud.members.leave(); toast('Left the shared collection. This phone keeps a copy as your own.'); route(); }
        else { await cloud.members.remove(b.dataset.rm); toast('Removed. They keep a copy on their phone but no longer see your changes.'); }
      } catch (err) { toast('Could not do that: ' + err.message); renderCloud(); }
    };
    hb.onsubmit = async e => {
      e.preventDefault(); const f = e.target, b = f.querySelector('button'), m = hb.querySelector('#hhmsg'); b.disabled = true;
      try { const sent = await cloud.members.invite(new FormData(f).get('email')); toast(sent ? 'Invite sent' : 'Invite saved'); const m2 = hb.querySelector('#hhmsg'); if (m2) m2.textContent = sent ? "They'll get a sign-in link by email. Once they open it on their phone, the app asks them to join." : 'Ask them to open the app and sign in with that email. The app then asks them to join.'; }
      catch (err) { m.textContent = err.message; b.disabled = false; }
    };
  };
  renderCloud(); cloud.onPanel(renderCloud);
  $('#sharebox').onclick = e => { const b = e.target.closest('[data-shopen]'); if (!b) return; const [k, sc] = b.dataset.shopen.split('|'); openShare(k, sc, k === 'set' ? (S.summaries[sc]?.name || 'Set') : k === 'want' ? 'Want list' : 'Collection'); };
  if (cloud.status().signedIn && !cloud.status().email) cloud.user().then(renderCloud);
  const backup = () => JSON.stringify({ app: 'master-binder', exported: new Date().toISOString(), ...S, summaries: undefined }, null, 1);
  $('#exp').onclick = () => {
    const d = new Date(), name = `master-binder-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([backup()], { type: 'application/json' })), download: name });
    document.body.append(a); a.click(); a.remove(); toast('Backup downloaded');
  };
  $('#copyexp').onclick = async () => { const t = backup(); const ta = $('#expout'); ta.hidden = false; ta.value = t; try { await navigator.clipboard.writeText(t); toast('Backup copied'); } catch { ta.select(); } };
  $('#impfile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const j = JSON.parse(await f.text()); if (j.app !== 'master-binder' || typeof j.cards !== 'object') throw new Error('Not a Master Binder backup');
      const keep = S.summaries; S = Object.assign(blankStore(), j); delete S.app; delete S.exported; S.summaries = keep || {}; save(); toast('Backup restored'); route();
    } catch (err) { toast(err.message || 'Could not read that file'); }
  };
  $('#csvfile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; e.target.value = '';
    const box = $('#impres'); box.innerHTML = '<p class="loading">Reading file…</p>';
    try {
      const rows = parseCSV(await f.text());
      if (!rows.length || !('Set' in rows[0] || Object.keys(rows[0]).some(k => /^set$/i.test(k)))) throw new Error('That file has no Set column. Is it a Collectr export?');
      const res = await analyseImport(rows, (i, n, s) => { box.innerHTML = `<p class="loading">Matching set ${i} of ${n}: ${esc(s)}…</p>`; });
      const sets = [...new Map(res.matched.map(m => [m.set.id, m.set.name])).values()];
      box.innerHTML = `<p><b>${res.matched.length}</b> of ${rows.length} rows matched${sets.length ? ` across ${esc(sets.join(', '))}` : ''}.${res.skipped ? ` ${res.skipped} skipped (zero quantity, watchlist or not Pokémon).` : ''}</p>
        ${res.unmatched.length ? `<p class="note">${res.unmatched.length} ${res.unmatched.length === 1 ? 'row' : 'rows'} couldn't be matched. ${res.unmatched.length === 1 ? 'It' : 'They'}'ll be kept and retried later, so a brand new set can catch up.</p>
          <div class="scroll"><table class="res stack"><thead><tr><th>Set</th><th>Card</th><th>No.</th><th>Version</th><th>Why</th></tr></thead><tbody>${res.unmatched.map(u => `<tr><td data-l="Set">${esc(u.setName)}</td><td data-l="Card">${esc(u.name)}</td><td data-l="No." class="num">${esc(u.num)}</td><td data-l="Version">${esc(u.vari)}</td><td data-l="Why">${esc(u.why)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        <div class="row" style="margin-top:12px"><button class="btn pri" id="doimp" ${res.matched.length || res.unmatched.length ? '' : 'disabled'}>Add to my collection</button>${nCards ? '<button class="btn" id="doreplace">Replace my collection</button>' : ''}<button class="btn ghost" id="cancelimp">Cancel</button></div>
        <p class="small">Add keeps what you already have and adds these quantities on top. Replace clears your current cards first.</p>`;
      const done = mode => { applyImport(res, mode); toast(`Imported ${res.matched.length} cards`); location.hash = sets.length === 1 ? '#/set/' + encodeURIComponent(res.matched[0].set.id) : '#/'; };
      $('#doimp').onclick = () => done('merge');
      $('#doreplace') && ($('#doreplace').onclick = async () => { if (await ask({ title: 'Replace your collection?', text: `Clears the ${nCards.toLocaleString('en-AU')} ${nCards === 1 ? 'card' : 'cards'} you have now, then adds the ones from this file.`, yes: 'Replace' })) done('replace'); });
      $('#cancelimp').onclick = () => { box.innerHTML = ''; };
    } catch (err) { box.innerHTML = `<p class="note">${esc(err.message || 'Import failed')}</p>`; }
  };
  $('#retry') && ($('#retry').onclick = async e => { e.target.disabled = true; const n = await retryPending().catch(() => 0); toast(n ? `Matched ${n} more rows` : 'Still no match. Try again in a few days.'); route(); });
  $('#showpend') && ($('#showpend').onclick = () => { $('#pendlist').innerHTML = `<div class="scroll"><table class="res stack"><thead><tr><th>Set</th><th>Card</th><th>No.</th><th>Version</th><th>Qty</th></tr></thead><tbody>${S.pending.map(u => `<tr><td data-l="Set">${esc(u.setName)}</td><td data-l="Card">${esc(u.name)}</td><td data-l="No." class="num">${esc(u.num)}</td><td data-l="Version">${esc(u.vari)}</td><td data-l="Qty" class="num">${u.q}</td></tr>`).join('')}</tbody></table></div>`; });
  $('#droppend') && ($('#droppend').onclick = async () => { if (await ask({ title: 'Discard the waiting rows?', text: 'They came from an import and haven\'t been matched to a card yet.', yes: 'Discard' })) { S.pending = []; save(); route(); } });
  $('#clrcache').onclick = async () => { await idb.clear(); mem.clear(); toast('Card data will load fresh'); };
  $('#fpsbtn').onclick = e => { fpsMeter.toggle(); e.currentTarget.setAttribute('aria-checked', !!fpsMeter.on); };
  $('#wipe').onclick = async () => {
    if (!await ask({ title: 'Delete your collection?', text: `Removes all ${nCards.toLocaleString('en-AU')} cards, your want list and the prices you've entered${cloud.status().signedIn ? `, here and in the cloud${cloud.status().owner || cloud.status().members?.length ? '. Everyone sharing it loses them too' : ''}` : ' from this device'}.`, yes: 'Delete it all' })) return;
    const prev = S; S = blankStore(); save(); route(); toast('Collection deleted', () => { S = prev; save(); route(); toast('Collection restored'); }, 'Undo', 8000);
  };
}

/* ---------- cloud sync (Supabase, optional: off until config.js has a URL and key) ---------- */
const cloud = (() => {
  const CFG = window.MB_CONFIG || {};
  const url = String(CFG.supabaseUrl || '').replace(/\/$/, ''), key = String(CFG.supabaseAnonKey || '');
  const enabled = !!(url && key);
  const SK = 'mb.session.v1', SY = 'mb.sync.v1';
  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  let sess = read(SK), sync = read(SY) || {}, state = 'idle', lastErr = '', pushT, busy = false;
  const setSess = s => { sess = s; write(SK, s); };
  const setSync = s => { sync = { ...sync, ...s }; write(SY, sync); };

  // only the parts that matter decide whether two copies differ; caches and history don't
  const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v ?? null);
  const hash = d => { const s = canon({ c: d.cards || {}, cc: d.cardCustom || {}, r: d.setRules || {}, p: d.priceOverride || {}, n: d.names || {}, q: d.pending || [], st: d.settings || {}, w: d.want || {}, pd: d.paid || {}, sh: d.myShares || [], ...(Object.keys(d.mons || {}).length ? { mo: d.mons } : {}), ...(Object.keys(d.colls || {}).length ? { co: d.colls } : {}) }); let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36) + ':' + s.length; };
  // price history stays on the device: the cloud has its own, and sending it made every sync bigger
  const snapshot = () => { const { summaries, ph, ...rest } = S; return rest; };
  const isEmpty = d => !Object.keys(d.cards || {}).length && !(d.pending || []).length && !Object.keys(d.colls || {}).length;

  function takeRedirect() {
    const h = location.hash;
    if (!/access_token=|error_description=/.test(h)) return null;
    const p = new URLSearchParams(h.replace(/^#\/?/, ''));
    history.replaceState(null, '', location.pathname + location.search + '#/settings');
    if (p.get('error_description')) return { error: p.get('error_description').replace(/\+/g, ' ') };
    setSess({ access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_at: Date.now() + (+p.get('expires_in') || 3600) * 1000 });
    return { ok: true };
  }
  async function token() {
    if (!sess) return null;
    if (Date.now() < sess.expires_at - 60e3) return sess.access_token;
    const r = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: sess.refresh_token }) });
    if (!r.ok) { if (r.status >= 400 && r.status < 500) setSess(null); return null; }
    const j = await r.json();
    setSess({ ...sess, access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + j.expires_in * 1000 });
    return sess.access_token;
  }
  async function user() {
    if (sess?.user) return sess.user;
    const t = await token(); if (!t) return null;
    const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: 'Bearer ' + t } });
    if (!r.ok) return null;
    const u = await r.json(); setSess({ ...sess, user: { id: u.id, email: u.email } }); return sess.user;
  }
  async function rest(path, opts = {}) {
    const t = await token(); if (!t) throw new Error('Signed out');
    const r = await fetch(`${url}/rest/v1/${path}`, { ...opts, headers: { apikey: key, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(r.status === 400 && j.code === 'P0001' && j.message ? j.message : `Cloud error ${r.status}`); }
    const txt = await r.text(); return txt ? JSON.parse(txt) : null;
  }
  async function sendLink(email) {
    const r = await fetch(`${url}/auth/v1/otp?redirect_to=${encodeURIComponent(location.origin + location.pathname)}`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, create_user: true }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.msg || j.error_description || j.message || 'Could not send the sign-in link'); }
  }
  function signOut() { setSess(null); setSync({ hash: null, at: null, rev: null, owner: null, ownerEmail: null, members: [], invites: [] }); setBase(null); state = 'idle'; }

  // The last cloud copy this phone saw. Lets two people (or two phones) edit at once: each side's changes
  // are worked out against it and merged, instead of one copy overwriting the other.
  const BK = 'mb.syncbase.v1';
  const PARTS = ['cards', 'cardCustom', 'setRules', 'priceOverride', 'names', 'pending', 'settings', 'want', 'paid', 'myShares', 'mons', 'colls'];
  const parts = d => Object.fromEntries(PARTS.map(k => [k, d?.[k]]));
  const getBase = () => read(BK);
  function setBase(data) { write(BK, data ? parts(data) : null); }
  // three-way merge: keep whatever each side changed; if both changed the same thing, this phone's edit wins
  function merge3(b, l, c) {
    const cl = canon(l), cc = canon(c), cb = canon(b);
    if (cl === cc || cc === cb) return l;
    if (cl === cb) return c;
    const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
    if (isObj(l) && isObj(c)) {
      const B = isObj(b) ? b : {}, out = {};
      for (const k of new Set([...Object.keys(B), ...Object.keys(l), ...Object.keys(c)])) { const v = merge3(B[k], l[k], c[k]); if (v !== undefined && v !== null) out[k] = v; }
      return out;
    }
    if (Array.isArray(l) && Array.isArray(c)) { // lists (custom versions, share links, unmatched imports): union by key
      const key = x => canon(x?.key ?? x?.id ?? x), gone = new Set((Array.isArray(b) ? b : []).map(key).filter(k => !l.some(x => key(x) === k) || !c.some(x => key(x) === k)));
      const out = []; for (const x of [...l, ...c]) { const k = key(x); if (!gone.has(k) && !out.some(y => key(y) === k)) out.push(x); }
      return out;
    }
    return l;
  }
  function mergeIn(cloudData) {
    const base = getBase(), local = snapshot(), m = { ...local };
    for (const k of PARTS) { const v = merge3(base[k], local[k], cloudData[k]); if (v === undefined) delete m[k]; else m[k] = v; }
    return m;
  }

  const target = () => sync.owner || sess?.user?.id;
  async function fetchRow() { const rows = await rest(`collections?select=data,updated_at,rev&user_id=eq.${target()}`); return rows?.[0] || null; }
  const synced = row => { setBase(row.data); setSync({ hash: hash(row.data), rev: row.rev, at: Date.now() }); };

  // bring a cloud row into this phone. Returns 'push' when this phone has changes the cloud doesn't.
  function reconcile(row) {
    const local = snapshot(), cloudData = row.data || {}, lh = hash(local), ch = hash(cloudData);
    if (lh === ch) { synced(row); return 'same'; }
    if (sync.hash === lh || isEmpty(local)) { adopt(cloudData); synced(row); return 'took'; }
    if (sync.hash === ch) { setSync({ rev: row.rev }); return 'push'; }
    if (getBase() && sync.hash) { adopt(mergeIn(cloudData)); setBase(cloudData); setSync({ hash: ch, rev: row.rev }); return 'push'; }
    return 'ask';
  }

  // save with a version check: if someone else saved since we last looked, merge their changes in and try again
  async function push() {
    const u = await user(); if (!u) return;
    for (let i = 0; i < 5; i++) {
      if (sync.rev == null) {
        const row = await fetchRow();
        if (row) { const r = reconcile(row); if (r !== 'same') redrawInPlace(); if (r === 'push') continue; if (r === 'ask') return askConflict(snapshot(), row); return; }
        if (sync.owner) throw new Error('The shared collection is missing');
        const data = snapshot();
        try { const r = await rest('collections?select=data,rev', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ user_id: u.id, data, rev: 1, updated_at: new Date().toISOString() }) }); synced(r[0]); }
        catch (e) { if (/409/.test(e.message)) continue; throw e; }
        return afterPush();
      }
      const data = snapshot();
      const r = await rest(`collections?user_id=eq.${target()}&rev=eq.${sync.rev}&select=data,rev`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data, rev: sync.rev + 1, updated_at: new Date().toISOString() }) });
      if (r?.length) { synced(r[0]); return afterPush(); }
      const row = await fetchRow(); // someone else saved first
      if (!row) { setSync({ rev: null }); continue; }
      const res = reconcile(row);
      if (res === 'ask') return askConflict(snapshot(), row);
      if (res !== 'same') redrawInPlace();
      if (res !== 'push') return;
    }
    throw new Error('Too many changes at once. Try Sync now.');
  }
  function afterPush() { if (typeof refreshShares === 'function') setTimeout(() => refreshShares().catch(() => {}), 500); }
  function adopt(data) {
    const keep = S.summaries, ph = S.ph;
    S = Object.assign(blankStore(), data); S.summaries = keep || {}; S.settings = Object.assign(blankStore().settings, S.settings || {});
    S.ph = Object.keys(ph || {}).length ? ph : (data.ph || {}); trimPh();
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {}
  }
  function combine(a, b) {
    const out = Object.assign(blankStore(), b, a);
    out.cards = {};
    for (const src of [a.cards || {}, b.cards || {}]) for (const [id, vs] of Object.entries(src)) for (const [v, q] of Object.entries(vs)) { const c = out.cards[id] ||= {}; c[v] = Math.max(c[v] || 0, q); }
    out.cardCustom = { ...(b.cardCustom || {}) };
    for (const [id, list] of Object.entries(a.cardCustom || {})) { const l = out.cardCustom[id] ||= []; for (const x of list) l.some(y => y.key === x.key) || l.push(x); }
    out.setRules = { ...(b.setRules || {}) };
    for (const [id, list] of Object.entries(a.setRules || {})) { const l = out.setRules[id] ||= []; for (const x of list) l.some(y => y.key === x.key) || l.push(x); }
    out.priceOverride = { ...(b.priceOverride || {}), ...(a.priceOverride || {}) };
    out.names = { ...(b.names || {}), ...(a.names || {}) };
    out.want = { ...(b.want || {}), ...(a.want || {}) };
    out.paid = { ...(b.paid || {}), ...(a.paid || {}) };
    out.mons = { ...(b.mons || {}), ...(a.mons || {}) };
    // custom collections: every collection from both, and within one every card, at the higher quantity
    out.colls = {};
    for (const src of [b.colls || {}, a.colls || {}]) for (const [id, col] of Object.entries(src)) {
      const o = out.colls[id] ||= { ...col, cards: {} }; o.name = col.name || o.name;
      for (const [cid, e] of Object.entries(col.cards || {})) { const x = o.cards[cid] ||= { ...e, v: {} }; for (const [v, q] of Object.entries(e.v || {})) x.v[v] = Math.max(x.v[v] || 0, q); }
    }
    out.myShares = [...(a.myShares || []), ...(b.myShares || []).filter(x => !(a.myShares || []).some(y => y.id === x.id))];
    const pk = u => [u.setName, u.num, u.name, u.vari].join('|'), seen = new Set();
    out.pending = [...(a.pending || []), ...(b.pending || [])].filter(u => !seen.has(pk(u)) && seen.add(pk(u)));
    return out;
  }

  // whose collection this login uses, who it's shared with, and invites waiting. Null until the household SQL is run.
  async function household() {
    try { return await rest('rpc/household', { method: 'POST', body: '{}' }); } catch { return null; }
  }
  async function pull({ quiet = false } = {}) {
    if (!enabled || busy || !(await user())) return;
    busy = true; state = 'syncing';
    try {
      const u = await user(), hh = await household();
      if (hh) {
        const owner = hh.owner_id && hh.owner_id !== u.id ? hh.owner_id : null;
        if (owner !== (sync.owner || null)) { setSync({ owner, hash: null, rev: null }); setBase(null); } // switched collection: start fresh
        setSync({ ownerEmail: hh.owner_email || null, members: hh.members || [], invites: hh.invites || [] });
        // someone has invited this login: ask before syncing, so a phone that's about to join doesn't start a collection of its own
        if (!owner && hh.invites?.length && !inviteShown) { inviteShown = true; askInvite(hh.invites[0]); state = 'ok'; return; }
      }
      const row = await fetchRow();
      if (!row) { await push(); state = 'ok'; return; }
      const r = reconcile(row);
      if (r === 'took') toast('Collection updated from the cloud');
      if (r === 'took' || r === 'push') redrawInPlace();
      if (r === 'push') await push();
      if (r === 'ask') askConflict(snapshot(), row);
      state = 'ok'; lastErr = '';
    } catch (e) { state = 'error'; lastErr = e.message; if (!quiet) toast('Cloud sync failed: ' + e.message); }
    finally { busy = false; refreshPanel(); }
  }
  let inviteShown = false;
  // only when there's no shared starting point (first sync after this update, or a new phone with cards on it)
  function askConflict(local, row) {
    const cloudData = row.data || {}, at = row.updated_at;
    const n = d => Object.values(d.cards || {}).reduce((a, c) => a + Object.values(c).reduce((x, y) => x + y, 0), 0);
    openSheet(`<h2 id="sheet-title" class="title">Which collection should I keep?</h2>
      <p class="sub">This phone and the cloud copy both have changes the other doesn't.</p>
      <div class="picks"><button class="choice best" data-pick="combine"><b>Combine both</b><span>Keeps every card from each, with the higher quantity where they differ. Best for most people.</span></button>
        <button class="choice" data-pick="cloud"><b>Cloud copy</b><em>${n(cloudData).toLocaleString('en-AU')} cards</em><span>Saved ${esc(new Date(at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</span></button>
        <button class="choice" data-pick="local"><b>This device</b><em>${n(local).toLocaleString('en-AU')} cards</em><span>Replaces the cloud copy</span></button></div>`);
    sheetBody.onclick = async e => {
      const p = e.target.closest('[data-pick]')?.dataset.pick; if (!p) return;
      if (p === 'cloud') adopt(cloudData);
      if (p === 'combine') adopt(combine(local, cloudData));
      setBase(cloudData); setSync({ hash: hash(cloudData), rev: row.rev });
      closeSheet();
      try { if (p !== 'cloud') await push(); else synced(row); toast(p === 'cloud' ? 'Using the cloud copy' : p === 'combine' ? 'Combined and synced' : 'Kept this phone’s copy'); } catch (err) { toast('Cloud sync failed: ' + err.message); }
      route();
    };
  }
  // someone shared their collection with this login
  function askInvite(inv) {
    const n = Object.values(S.cards || {}).reduce((a, c) => a + Object.values(c).reduce((x, y) => x + y, 0), 0);
    openSheet(`<h2 id="sheet-title" class="title">Join a shared collection?</h2>
      <p class="sub">${esc(inv.owner_email || 'Someone')} has shared their collection with you. Join it and you'll both see and tick off the same cards, each from your own login.</p>
      <div class="picks">${n ? `<button class="choice best" data-join="combine"><b>Join and add my cards</b><em>${n.toLocaleString('en-AU')} card${n === 1 ? '' : 's'}</em><span>Yours go in with theirs</span></button><button class="choice" data-join="replace"><b>Join without my cards</b><span>You'll see theirs only</span></button>` : '<button class="choice best" data-join="replace"><b>Join the shared collection</b></button>'}</div><button class="btn ghost" data-join="no">Not now</button>
      ${n ? '<p class="small" style="margin-top:10px">Your own collection stays in your account either way. You can leave the shared one any time in Settings.</p>' : ''}`);
    sheetBody.onclick = async e => {
      const how = e.target.closest('[data-join]')?.dataset.join; if (!how) return;
      closeSheet(); if (how === 'no') return pull({ quiet: true });
      const mine = snapshot();
      try {
        await rest('rpc/accept_invite', { method: 'POST', body: JSON.stringify({ p_owner: inv.owner_id }) });
        setSync({ owner: inv.owner_id, ownerEmail: inv.owner_email, invites: [], hash: null, rev: null }); setBase(null);
        const row = await fetchRow(); if (!row) throw new Error('The shared collection is empty');
        adopt(how === 'combine' ? combine(mine, row.data || {}) : row.data || {}); setBase(row.data); setSync({ hash: hash(row.data), rev: row.rev });
        if (how === 'combine') await push(); else synced(row);
        toast('Joined. You now share a collection with ' + (inv.owner_email || 'them')); route();
      } catch (err) { toast('Could not join: ' + err.message); }
      refreshPanel();
    };
  }
  const members = {
    async invite(email) {
      const u = await user(); if (!u) throw new Error('Sign in first');
      email = email.trim().toLowerCase();
      if (email === (u.email || '').toLowerCase()) throw new Error("That's your own email");
      await rest('collection_members', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ owner_id: u.id, email }) }).catch(e => { throw new Error(/409/.test(e.message) ? 'Already invited' : e.message); });
      let emailed = true; try { await sendLink(email); } catch { emailed = false; }
      setSync({ members: [...(sync.members || []), { email, joined: false }] }); refreshPanel();
      return emailed;
    },
    async remove(email) {
      const u = await user(); await rest(`collection_members?owner_id=eq.${u.id}&email=eq.${encodeURIComponent(email)}`, { method: 'DELETE' });
      setSync({ members: (sync.members || []).filter(m => m.email !== email) }); refreshPanel();
    },
    // leave the shared collection: this phone keeps a copy, which becomes your own collection again
    async leave() {
      const u = await user(); await rest(`collection_members?member_id=eq.${u.id}`, { method: 'DELETE' });
      setSync({ owner: null, ownerEmail: null, hash: null, rev: null }); setBase(null); inviteShown = true;
      await pull();
    },
  };
  // called after every local save: push real changes a moment later
  function changed() {
    if (!enabled || !sess) return;
    if (hash(snapshot()) === sync.hash) return;
    clearTimeout(pushT);
    pushT = setTimeout(async () => { if (busy) return changed(); busy = true; state = 'syncing'; refreshPanel(); try { await push(); state = 'ok'; lastErr = ''; } catch (e) { state = 'error'; lastErr = e.message; } busy = false; refreshPanel(); }, 2500);
  }
  async function priceHistory(cardId) {
    if (!enabled || !sess) return null;
    try { return await rest(`prices?select=day,variant,aud&card_id=eq.${encodeURIComponent(cardId)}&order=day.asc&limit=1000`); } catch { return null; }
  }
  async function valueHistory() {
    if (!enabled || !sess) return null;
    try { await user(); return await rest(`value_history?select=day,aud&user_id=eq.${target()}&order=day.asc&limit=1000`); } catch { return null; }
  }
  function status() {
    if (!enabled) return { enabled };
    return { enabled, signedIn: !!sess, email: sess?.user?.email, state, lastErr, at: sync.at, owner: sync.owner || null, ownerEmail: sync.ownerEmail || '', members: sync.members || [], invites: sync.invites || [] };
  }
  let panelHook = null;
  function refreshPanel() { panelHook && panelHook(); }
  const shares = {
    save: async row => { const u = await user(); if (!u) throw new Error('Sign in first'); await rest('shares?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ ...row, user_id: u.id, updated_at: new Date().toISOString() }) }); },
    remove: id => rest(`shares?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }),
  };
  return { enabled, takeRedirect, sendLink, signOut, pull, changed, priceHistory, valueHistory, status, user, shares, members, onPanel: f => { panelHook = f; } };
})();
// market history for any card, from the daily job (public, no sign-in needed). Cached for six hours.
const MKT = {}; // card|variant -> [{day, aud}] from the market history
const VFROM = { n: 'normal', h: 'holo', r: 'reverse', f: 'firstEdition', w: 'wPromo' };
async function marketHistory(cardId, localId) {
  const cfg = window.MB_CONFIG; if (!cfg?.supabaseUrl || !cfg?.supabaseAnonKey) return null;
  const sid = localId && cardId.endsWith('-' + localId) ? cardId.slice(0, -(localId.length + 1)) : setOf(cardId);
  const num = localId || cardId.slice(sid.length + 1), key = 'mkt:' + cardId;
  const hit = mem.get(key) || await idb.get(key);
  if (hit && Date.now() - hit.t < 6 * 36e5) return hit.v;
  try {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/card_history`, { method: 'POST', headers: { apikey: cfg.supabaseAnonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_set: sid, p_card: num }) });
    if (!r.ok) throw new Error(r.status);
    const rows = await r.json(), byV = {};
    for (const { day, p } of rows || []) for (const [c, cents] of Object.entries(p || {})) if (VFROM[c]) (byV[VFROM[c]] ||= []).push({ day, aud: cents / 100 });
    const rec = { t: Date.now(), v: byV }; mem.set(key, rec); idb.set(key, rec); return byV;
  } catch { return hit?.v || null; }
}
// merge daily cloud points into a local [day, value] series
function mergeSeries(local, rows, max) {
  const m = new Map((local || []).map(p => [p[0], p[1]]));
  const t = today();
  for (const r of rows || []) if (!(r.day === t && m.has(t))) m.set(r.day, +r.aud);
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-max);
}

/* ---------- overlay scroll indicator ---------- */
{
  const bar = $('#sbar'); let hideT, raf = 0;
  const place = () => {
    raf = 0;
    const vh = innerHeight, dh = document.documentElement.scrollHeight;
    if (dh <= vh + 2) { bar.classList.remove('show'); return; }
    const h = Math.max(36, vh * vh / dh), y = scrollY / (dh - vh) * (vh - h);
    bar.style.height = h + 'px'; bar.style.transform = `translateY(${y}px)`;
    bar.classList.add('show'); clearTimeout(hideT); hideT = setTimeout(() => bar.classList.remove('show'), 700);
  };
  addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(place); }, { passive: true });
}

/* ---------- frame meter (Settings, Data): a testing aid for checking animations on a real phone ----------
   Shows the version, the live frame rate, and for the last card sheet opened: frames shown in its first 0.6 s,
   how many were dropped and the slowest one. Off by default; the choice is kept on this device only */
const fpsMeter = (() => {
  const KEY_ = 'mb-fps'; let on = false, el = null, raf = 0, last = 0, ticks = [], rec = null, lastOpen = '', slow = '';
  const frame = now => {
    const dt = now - last; last = now; ticks.push(now); while (ticks.length && now - ticks[0] > 1000) ticks.shift();
    if (rec) { if (dt < 1000) rec.f.push(dt); if (now - rec.t0 > 600) { const f = rec.f, drop = f.reduce((a, x) => a + Math.max(0, Math.round(x / 16.7) - 1), 0); lastOpen = `${rec.name}: ${f.length} frames, ${drop} dropped, slowest ${Math.round(Math.max(0, ...f))} ms`; rec = null; } }
    if (el) el.textContent = `${BUILD} · ${ticks.length} fps${lastOpen ? '\n' + lastOpen : ''}${slow ? '\n' + slow : ''}`;
    raf = requestAnimationFrame(frame);
  };
  let po = null;
  const start = () => {
    el = document.createElement('div'); el.className = 'fpsm'; el.setAttribute('aria-hidden', 'true'); document.body.append(el);
    last = performance.now(); raf = requestAnimationFrame(frame);
    // the slowest piece of script work in a recent frame, where the browser can say (Chrome 123+)
    try { po = new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.duration > 50) { const s = (e.scripts || []).sort((a, b) => b.duration - a.duration)[0]; slow = `long frame ${Math.round(e.duration)} ms${s ? ': ' + (s.sourceFunctionName || s.invoker || 'script') + ' ' + Math.round(s.duration) + ' ms' : ''}`; } }); po.observe({ type: 'long-animation-frame', buffered: false }); } catch {}
  };
  const stop = () => { cancelAnimationFrame(raf); el?.remove(); el = null; po?.disconnect(); };
  try { on = localStorage.getItem(KEY_) === '1'; } catch {}
  if (on) start();
  return {
    get on() { return on; },
    toggle() { on = !on; try { localStorage.setItem(KEY_, on ? '1' : '0'); } catch {} on ? start() : stop(); },
    mark(name) { if (on) rec = { name, t0: performance.now(), f: [] }; },
  };
})();

/* ---------- start ---------- */
const signingIn = cloud.enabled && /access_token=/.test(location.hash);
route();
if (cloud.enabled) {
  if (!signingIn) cloud.pull({ quiet: true });
  let lastPull = Date.now();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - lastPull > 60e3) { lastPull = Date.now(); cloud.pull({ quiet: true }); } });
  addEventListener('online', () => cloud.pull({ quiet: true }));
  // a shared collection: check for the other person's changes every 30 seconds while the app is open
  setInterval(() => { const st = cloud.status(); if (document.visibilityState === 'visible' && (st.owner || st.members?.some(m => m.joined))) { lastPull = Date.now(); cloud.pull({ quiet: true }); } }, 30e3);
}
// quietly retry unmatched imports once a day
if (S.pending.length && Date.now() - (S.lastRetry || 0) > DAY) { S.lastRetry = Date.now(); save(); retryPending().then(n => n && toast(`${n} imported cards matched now`)).catch(() => {}); }
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // check for a new version on every open, and offer a refresh when it lands
  const hadSW = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    reg.update().catch(() => {});
    navigator.serviceWorker.ready.then(r => r.active?.postMessage('mb-check'));
    // the app opens from its cache; the service worker checks for a newer version on each open and when you come back to it
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { reg.update().catch(() => {}); reg.active?.postMessage('mb-check'); } });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => { if (e.data?.type === 'mb-updated') toast('New version ready', () => location.reload(), 'Refresh', 15000); });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadSW) toast('New version ready', () => location.reload(), 'Refresh', 15000); });
}
}

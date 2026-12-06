/* Master Binder: Pokémon TCG master set tracker. Personal use.
   Card data and prices: TCGdex (api.tcgdex.net). FX: Frankfurter (api.frankfurter.dev).
   Collection lives in localStorage; API responses cached in IndexedDB. */
{
const API = 'https://api.tcgdex.net/v2/en';
const FX_URL = 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=AUD,EUR';
const FX_FALLBACK = { AUD: 1.52, EUR: 0.92 }; // used only if FX fetch fails and nothing cached
const DAY = 864e5;
const TTL = { series: 3 * DAY, set: 3 * DAY, card: 1 * DAY, fx: 0.5 * DAY };
const HIDE_SERIES = new Set(['tcgp']); // TCG Pocket is digital
const BASE_VARIANTS = ['normal', 'holo', 'reverse', 'firstEdition', 'wPromo'];
const VLABEL = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse holo', firstEdition: '1st edition', wPromo: 'W promo' };
const VSHORT = { normal: 'N', holo: 'H', reverse: 'R', firstEdition: '1st', wPromo: 'W' };

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
const audFmt = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });
const aud = v => v == null || isNaN(v) ? '–' : audFmt.format(v);
const pct = (a, b) => b ? Math.floor(a / b * 1000) / 10 : 0;
const normNum = s => String(s ?? '').trim().split('/')[0].replace(/^0+(?=.)/, '').toUpperCase();
const normName = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const slug = s => normName(s).replace(/ /g, '-');

/* ---------- toast ---------- */
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }

/* ---------- collection store (localStorage) ---------- */
const KEY = 'mb.collection.v1';
function blankStore() { return { v: 1, cards: {}, cardCustom: {}, setRules: {}, priceOverride: {}, summaries: {}, names: {}, pending: [], settings: { source: 'tcgplayer', fxOverride: null } }; }
let S = blankStore();
try { const raw = localStorage.getItem(KEY); if (raw) S = Object.assign(blankStore(), JSON.parse(raw)); } catch (e) { console.warn('storage unavailable', e); }
S.settings = Object.assign(blankStore().settings, S.settings || {});
let saveT;
function save() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save: storage is full or blocked'); } }, 150); }
function qty(cardId, v) { return S.cards[cardId]?.[v] || 0; }
function setQty(cardId, v, n) {
  n = Math.max(0, Math.min(999, n | 0));
  const c = S.cards[cardId] || (S.cards[cardId] = {});
  if (n) c[v] = n; else delete c[v];
  if (!Object.keys(c).length) delete S.cards[cardId];
  save();
}
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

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
async function cached(key, url, ttl, { force = false } = {}) {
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
async function pool(items, n, fn, onEach) {
  const out = new Array(items.length); let i = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch { out[k] = null; } done++; onEach && onEach(done, items.length); }
  }));
  return out;
}
const imgUrl = (base, q = 'low') => base ? `${base}/${q}.webp` : '';
const logoUrl = base => base ? `${base}.webp` : '';

/* ---------- variants and prices ---------- */
function variantsFor(cardId, detail, setId) {
  const list = [];
  const add = (key, label, custom) => { if (!list.some(v => v.key === key)) list.push({ key, label, custom: !!custom }); };
  const v = detail?.variants;
  if (v) BASE_VARIANTS.forEach(k => v[k] && add(k, VLABEL[k]));
  // second-generation variant data: pick up stamped / patterned versions as extra slots
  const det = detail?.variants_detailed || detail?.variantsDetailed;
  if (Array.isArray(det)) for (const d of det) {
    if (!d || (d.size && d.size !== 'normal')) continue;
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
  // never hide something the person owns
  for (const k of Object.keys(S.cards[cardId] || {})) add(k, VLABEL[k] || S.names[k] || k.replace(/^[cd]:/, '').replace(/-/g, ' '), !VLABEL[k]);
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

/* ---------- set model ---------- */
function isBase(card, set) { return /^\d+$/.test(card.localId) && parseInt(card.localId, 10) <= (set.cardCount?.official || 0); }
function computeSet(set, details, fx) {
  let baseOwned = 0, baseTotal = 0, mOwned = 0, mTotal = 0, value = 0, missingValue = 0;
  const rows = set.cards.map(c => {
    const d = details[c.id];
    const vs = variantsFor(c.id, d, set.id);
    let ownedAny = false, ownedAll = true, best = null;
    const vrows = vs.map(v => {
      const q = qty(c.id, v.key), pr = priceFor(c.id, v.key, d, fx);
      if (q) { ownedAny = true; if (pr) value += pr.aud * q; } else { ownedAll = false; if (pr) missingValue += pr.aud; }
      if (pr && (best == null || pr.aud > best)) best = pr.aud;
      mTotal++; if (q) mOwned++;
      return { ...v, q, pr };
    });
    if (isBase(c, set)) { baseTotal++; if (ownedAny) baseOwned++; }
    return { c, d, vrows, ownedAny, ownedAll, best };
  });
  if (!baseTotal) { baseTotal = set.cardCount?.official || rows.length; baseOwned = rows.filter(r => r.ownedAny).length; }
  return { rows, baseOwned, baseTotal, mOwned, mTotal, value, missingValue };
}
function storeSummary(set, m, complete) {
  S.summaries[set.id] = { name: set.name, logo: set.logo || '', base: [m.baseOwned, m.baseTotal], master: [m.mOwned, m.mTotal], value: m.value, complete, t: Date.now() };
  save();
}

/* ---------- routing ---------- */
let routeToken = 0;
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [p, a] = h.split('/');
  document.querySelectorAll('[data-nav]').forEach(n => n.classList.toggle('on', n.dataset.nav === (p || 'home') || (p === 'set' && n.dataset.nav === 'home')));
  closeSheet();
  const tok = ++routeToken;
  window.scrollTo(0, 0);
  const r = p === 'set' && a ? viewSet(decodeURIComponent(a), tok) : p === 'settings' ? viewSettings(tok) : p === 'search' ? viewSearch(tok) : viewHome(tok);
  Promise.resolve(r).catch(e => { if (tok === routeToken) view.innerHTML = `<div class="empty">Couldn't load that. ${esc(e.message)}<br><br><button class="btn" onclick="location.reload()">Try again</button></div>`; });
}
addEventListener('hashchange', route);

/* ---------- home ---------- */
async function viewHome(tok) {
  const sums = Object.entries(S.summaries).filter(([id]) => Object.keys(S.cards).some(c => c.startsWith(id + '-')));
  const totalValue = sums.reduce((a, [, s]) => a + (s.value || 0), 0);
  const cardsOwned = Object.values(S.cards).reduce((a, c) => a + Object.values(c).reduce((x, y) => x + y, 0), 0);
  const fx = await getFx();
  if (tok !== routeToken) return;
  view.innerHTML = `
    <h1>Your binder</h1>
    <p class="sub">Track every card and variant toward a master set.</p>
    <div class="hero">
      <div class="stat main"><b class="num">${aud(totalValue)}</b><span>Estimated value</span></div>
      <div class="stat"><b class="num">${cardsOwned.toLocaleString('en-AU')}</b><span>Cards owned</span></div>
      <div class="stat"><b class="num">${sums.length}</b><span>Sets started</span></div>
    </div>
    <p class="small">${fx.fallback ? 'Exchange rate offline, using an estimate. ' : ''}1 USD = ${fx.AUD.toFixed(3)} AUD (${esc(fx.date)}). Values are converted US market prices, a guide only.</p>
    ${S.pending.length ? `<p class="note">${S.pending.length} imported ${S.pending.length === 1 ? 'row is' : 'rows are'} waiting for their set to appear in the card database. <a href="#/settings">Review</a></p>` : ''}
    ${sums.length ? `<h2>In progress</h2><div class="sets">${sums.sort((a, b) => b[1].t - a[1].t).map(([id, s]) => setTile(id, s.name, s.logo, s)).join('')}</div>` : ''}
    <h2>All sets</h2>
    <input class="field" id="q" type="search" placeholder="Filter sets, e.g. Surging Sparks" autocomplete="off" aria-label="Filter sets">
    <div id="serieslist"><p class="loading">Loading sets…</p></div>`;
  const series = await getSeriesFull();
  if (tok !== routeToken) return;
  const box = $('#serieslist');
  const render = q => {
    q = normName(q);
    box.innerHTML = series.map((s, i) => {
      const sets = [...(s.sets || [])].reverse().filter(x => !q || normName(x.name).includes(q) || x.id.toLowerCase().includes(q));
      if (!sets.length) return '';
      return `<details class="serie" ${i < 2 || q ? 'open' : ''}><summary><h2>${esc(s.name)}</h2><span class="small">${sets.length} sets</span></summary>
        <div class="sets">${sets.map(x => setTile(x.id, x.name, x.logo, S.summaries[x.id], x.cardCount)).join('')}</div></details>`;
    }).join('') || '<div class="empty">No sets match that.</div>';
  };
  render('');
  $('#q').addEventListener('input', e => render(e.target.value));
}
function setTile(id, name, logo, sum, count) {
  const m = sum?.master, b = sum?.base;
  const p = m ? pct(m[0], m[1]) : 0;
  const meta = m ? `<span class="num">Base ${b[0]}/${b[1]}</span><span class="num">Master ${p}%</span>${sum.value ? `<span class="num">${aud(sum.value)}</span>` : ''}` : `<span class="num">${count ? `${count.official} cards` : ''}</span><span>${esc(id)}</span>`;
  return `<a class="set" href="#/set/${encodeURIComponent(id)}">
    <div class="logo">${logo ? `<img src="${esc(logoUrl(logo))}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ph',textContent:'${esc(id)}'}))">` : `<span class="ph">${esc(id)}</span>`}</div>
    <div><h3>${esc(name)}</h3><div class="meta">${meta}</div>${m ? `<div class="bar ${p >= 100 ? 'done' : ''}"><i style="width:${p}%"></i></div>` : ''}</div></a>`;
}

/* ---------- set view ---------- */
const setUI = { filter: 'all', sort: 'num' };
async function viewSet(id, tok) {
  view.innerHTML = '<p class="loading">Loading set…</p>';
  const [set, fx] = await Promise.all([getSet(id), getFx()]);
  if (tok !== routeToken) return;
  const details = {};
  // fill from cache first so the page is complete instantly on repeat visits
  await Promise.all(set.cards.map(async c => { const hit = mem.get('card:' + c.id) || await idb.get('card:' + c.id); if (hit) { details[c.id] = hit.v; } }));
  if (tok !== routeToken) return;
  const stale = set.cards.filter(c => { const h = mem.get('card:' + c.id); return !details[c.id] || !h || Date.now() - h.t > TTL.card; });

  view.innerHTML = `
    <div class="sethead"><div>
      ${set.logo ? `<img class="logo" src="${esc(logoUrl(set.logo))}" alt="" onerror="this.remove()">` : ''}
      <h1>${esc(set.name)}</h1>
      <p class="sub">${esc(set.serie?.name || '')}${set.releaseDate ? ' · ' + esc(new Date(set.releaseDate + 'T00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })) : ''} · ${set.cardCount?.official ?? '?'} + ${(set.cardCount?.total ?? 0) - (set.cardCount?.official ?? 0)} secret</p>
    </div></div>
    <div class="meters" id="meters"></div>
    <div class="progress" id="prog" ${stale.length ? '' : 'hidden'}><span id="progtxt"></span><div class="bar"><i id="progbar" style="width:0"></i></div></div>
    <div class="tools">
      <button class="chip" data-f="all">All</button><button class="chip" data-f="missing">Missing</button><button class="chip" data-f="owned">Owned</button>
      <select class="chip" id="sort" aria-label="Sort"><option value="num">By number</option><option value="price">By price</option><option value="name">By name</option></select>
      <button class="chip" id="more">More…</button>
    </div>
    <div class="grid" id="grid"></div>`;

  let model;
  const draw = () => {
    model = computeSet(set, details, fx);
    const bp = pct(model.baseOwned, model.baseTotal), mp = pct(model.mOwned, model.mTotal);
    $('#meters').innerHTML = `
      <div class="meter"><div class="row"><b>${bp}%</b><span class="num">${model.baseOwned}/${model.baseTotal}</span></div><span>Base set</span><div class="bar ${bp >= 100 ? 'done' : ''}"><i style="width:${bp}%"></i></div></div>
      <div class="meter"><div class="row"><b>${mp}%</b><span class="num">${model.mOwned}/${model.mTotal}</span></div><span>Master set${stale.length ? ' (loading variants)' : ''}</span><div class="bar ${mp >= 100 ? 'done' : ''}"><i style="width:${mp}%"></i></div></div>
      <div class="meter"><div class="row"><b>${aud(model.value)}</b></div><span>Owned value · ${aud(model.missingValue)} to finish</span></div>`;
    document.querySelectorAll('[data-f]').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === setUI.filter));
    let rows = model.rows.filter(r => setUI.filter === 'all' || (setUI.filter === 'owned' ? r.ownedAny : !r.ownedAll));
    if (setUI.sort === 'price') rows = [...rows].sort((a, b) => (b.best ?? -1) - (a.best ?? -1));
    if (setUI.sort === 'name') rows = [...rows].sort((a, b) => a.c.name.localeCompare(b.c.name));
    $('#grid').innerHTML = rows.length ? rows.map(r => cardTile(r, set)).join('') : `<div class="empty" style="grid-column:1/-1">${setUI.filter === 'missing' ? 'Nothing missing. Master set complete.' : 'No cards here yet.'}</div>`;
    if (Object.keys(S.cards).some(k => k.startsWith(set.id + '-')) || S.summaries[set.id]) storeSummary(set, model, !stale.length);
  };
  draw();
  $('#sort').value = setUI.sort;
  view.querySelector('.tools').addEventListener('click', e => {
    const f = e.target.closest('[data-f]'); if (f) { setUI.filter = f.dataset.f; draw(); }
    if (e.target.id === 'more') setMenu(set, () => model, draw);
  });
  $('#sort').addEventListener('change', e => { setUI.sort = e.target.value; draw(); });
  $('#grid').addEventListener('click', e => {
    const pip = e.target.closest('.pip');
    if (pip) { const { id: cid, v } = pip.dataset; setQty(cid, v, qty(cid, v) ? 0 : 1); draw(); return; }
    const im = e.target.closest('.img'); if (im) openCard(im.dataset.id, set, details, fx, draw);
  });

  if (stale.length) {
    let last = 0;
    await pool(stale, 6, async c => { const d = await getCard(c.id); if (d) details[c.id] = d; }, (done, total) => {
      if (tok !== routeToken) return;
      $('#progtxt').textContent = `Loading variants and prices ${done}/${total}`;
      $('#progbar').style.width = pct(done, total) + '%';
      if (Date.now() - last > 700 || done === total) { last = Date.now(); if (done === total) stale.length = 0; draw(); }
    });
    if (tok === routeToken) { $('#prog').hidden = true; stale.length = 0; draw(); }
  }
}
function cardTile(r, set) {
  const { c, vrows } = r;
  const cls = r.ownedAll ? 'full' : r.ownedAny ? 'some' : 'none';
  return `<div class="card ${cls}">
    <button class="img" data-id="${esc(c.id)}" aria-label="${esc(c.name)} details">${c.image ? `<img src="${esc(imgUrl(c.image))}" alt="" loading="lazy" decoding="async">` : `<span class="noimg">${esc(c.name)}</span>`}</button>
    ${r.ownedAll ? '<span class="badge">✓</span>' : ''}
    <div class="nm" title="${esc(c.name)}">${esc(c.name)}</div>
    <div class="cap"><span class="n">#${esc(c.localId)}</span><span class="p">${r.best != null ? aud(r.best) : ''}</span></div>
    <div class="pips">${vrows.map(v => `<button class="pip ${v.q ? 'on' : ''} ${v.custom ? 'cus' : ''}" data-id="${esc(c.id)}" data-v="${esc(v.key)}" aria-pressed="${!!v.q}" title="${esc(v.label)}${v.pr ? ' · ' + aud(v.pr.aud) : ''}">${esc(VSHORT[v.key] || v.label.split(' ').map(w => w[0]).join('').slice(0, 3).toUpperCase())}${v.q > 1 ? '×' + v.q : ''}</button>`).join('')}</div>
  </div>`;
}

/* ---------- sheets ---------- */
const sheet = $('#sheet'), sheetBody = $('#sheet-body');
let onSheetClose = null;
function openSheet(html, onClose) { sheetBody.innerHTML = html; sheet.hidden = false; onSheetClose = onClose || null; document.body.style.overflow = 'hidden'; setTimeout(() => sheet.querySelector('.sheet-x').focus(), 30); }
function closeSheet() { if (sheet.hidden) return; sheet.hidden = true; document.body.style.overflow = ''; const f = onSheetClose; onSheetClose = null; f && f(); }
sheet.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });
addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

async function openCard(cardId, set, details, fx, redraw) {
  let d = details?.[cardId];
  if (!d) { openSheet('<p class="loading">Loading card…</p>'); d = await getCard(cardId).catch(() => null); if (details && d) details[cardId] = d; }
  fx = fx || await getFx();
  const setId = set?.id || d?.set?.id || cardId.replace(/-[^-]+$/, '');
  const brief = set?.cards.find(c => c.id === cardId) || d || { id: cardId, name: cardId };
  const render = () => {
    const vs = variantsFor(cardId, d, setId);
    sheetBody.innerHTML = `<div class="cardsheet">
      <div>${brief.image ? `<img class="big" src="${esc(imgUrl(brief.image, 'high'))}" alt="${esc(brief.name)}">` : ''}</div>
      <div>
        <h2 id="sheet-title" style="margin:0 40px 4px 0">${esc(brief.name)}</h2>
        <p class="sub">${esc(d?.set?.name || set?.name || setId)} · #${esc(brief.localId || '')}${d?.rarity ? ' · ' + esc(d.rarity) : ''}</p>
        ${vs.map(v => { const q = qty(cardId, v.key), pr = priceFor(cardId, v.key, d, fx), ok = cardId + '|' + v.key; return `
          <div class="vrow">
            <div><div class="vn">${esc(v.label)}${v.custom ? ' <span class="small">(custom)</span>' : ''}</div>
              <div class="vp">${pr ? `${aud(pr.aud)} · ${esc(pr.src)}${pr.native != null ? ` (${pr.unit} ${pr.native.toFixed(2)})` : ''}` : 'No price data'}</div></div>
            <div class="step"><button data-step="-1" data-v="${esc(v.key)}" aria-label="One less">−</button><output class="num">${q}</output><button data-step="1" data-v="${esc(v.key)}" aria-label="One more">+</button></div>
            <div class="ov"><label>Manual price (AUD) <input type="number" inputmode="decimal" step="0.01" min="0" data-ov="${esc(ok)}" value="${esc(S.priceOverride[ok] ?? '')}" placeholder="auto"></label>
              ${v.custom && (S.cardCustom[cardId] || []).some(c => c.key === v.key) ? `<button class="linkbtn" data-delv="${esc(v.key)}">Remove variant</button>` : ''}</div>
          </div>`; }).join('')}
        <form class="form" id="addv"><label>Add a variant to this card<input type="text" name="label" placeholder="e.g. Master Ball reverse, Staff stamp" maxlength="40" required></label><button class="btn">Add variant</button></form>
        <p class="small" style="margin-top:14px">${d?.pricing?.tcgplayer?.updated ? 'Prices updated ' + esc(String(d.pricing.tcgplayer.updated).slice(0, 10)) + '. ' : ''}Converted at 1 USD = ${fx.AUD.toFixed(3)} AUD.</p>
      </div></div>`;
  };
  if (sheet.hidden) openSheet('', redraw); else onSheetClose = redraw || null;
  render();
  sheetBody.onclick = e => {
    const b = e.target.closest('[data-step]');
    if (b) { setQty(cardId, b.dataset.v, qty(cardId, b.dataset.v) + +b.dataset.step); render(); }
    const del = e.target.closest('[data-delv]');
    if (del) { S.cardCustom[cardId] = (S.cardCustom[cardId] || []).filter(c => c.key !== del.dataset.delv); setQty(cardId, del.dataset.delv, 0); save(); render(); }
  };
  sheetBody.onchange = e => { const k = e.target.dataset.ov; if (k) { const val = e.target.value.trim(); if (val === '' || isNaN(+val)) delete S.priceOverride[k]; else S.priceOverride[k] = +(+val).toFixed(2); save(); render(); } };
  sheetBody.onsubmit = e => {
    e.preventDefault(); const label = new FormData(e.target).get('label').trim(); if (!label) return;
    const key = 'c:' + slug(label); S.names[key] = label;
    (S.cardCustom[cardId] ||= []).some(c => c.key === key) || S.cardCustom[cardId].push({ key, label });
    save(); render();
  };
}

function setMenu(set, getModel, redraw) {
  const rarities = [...new Set(set.cards.map(c => getModel().rows.find(r => r.c.id === c.id)?.d?.rarity).filter(Boolean))];
  const rules = S.setRules[set.id] || [];
  openSheet(`<h2 id="sheet-title" style="margin-top:0">Set options</h2>
    <div class="panel"><h2>Pattern variants</h2>
      <p class="small">Some sets have extra reverse holo patterns (for example Poké Ball and Master Ball). Add one here and it appears on every card of the rarities you pick.</p>
      ${rules.length ? `<ul>${rules.map(r => `<li>${esc(r.label)} <span class="small">(${r.rarities?.length ? esc(r.rarities.join(', ')) : 'all cards'})</span> <button class="linkbtn" data-delrule="${esc(r.key)}">Remove</button></li>`).join('')}</ul>` : ''}
      <form class="form" id="rule"><label>Variant name<input type="text" name="label" required maxlength="40" placeholder="Poké Ball reverse"></label>
        <div><div class="small" style="margin-bottom:6px">Applies to rarities ${rarities.length ? '' : '(loading, leave empty for all)'}</div><div class="checks">${rarities.map(r => `<label><input type="checkbox" name="r" value="${esc(r)}" ${/^(common|uncommon|rare)$/i.test(r) ? 'checked' : ''}> ${esc(r)}</label>`).join('')}</div></div>
        <button class="btn pri">Add pattern variant</button></form></div>
    <div class="panel"><h2>Shopping list</h2><p class="small">Copy everything you're missing from this set.</p>
      <div class="row"><button class="btn" id="copymiss">Copy missing list</button><button class="btn ghost" id="copybase">Base set only</button></div><textarea class="out" id="missout" hidden readonly></textarea></div>
    <div class="panel"><h2>Refresh</h2><p class="small">Prices refresh daily on their own. Force a reload of this set's card data now.</p><button class="btn" id="refresh">Reload card data</button></div>`, redraw);
  sheetBody.onclick = async e => {
    const dr = e.target.closest('[data-delrule]');
    if (dr) { S.setRules[set.id] = rules.filter(r => r.key !== dr.dataset.delrule); save(); closeSheet(); toast('Pattern variant removed'); }
    if (e.target.id === 'copymiss' || e.target.id === 'copybase') {
      const baseOnly = e.target.id === 'copybase';
      const lines = getModel().rows.filter(r => !baseOnly || isBase(r.c, set)).flatMap(r => baseOnly ? (r.ownedAny ? [] : [`#${r.c.localId} ${r.c.name}`]) : r.vrows.filter(v => !v.q).map(v => `#${r.c.localId} ${r.c.name} (${v.label})${v.pr ? ' ~' + aud(v.pr.aud) : ''}`));
      const txt = `${set.name}: missing ${lines.length}\n` + lines.join('\n');
      const ta = $('#missout'); ta.hidden = false; ta.value = txt;
      try { await navigator.clipboard.writeText(txt); toast(`Copied ${lines.length} cards`); } catch { ta.select(); toast('Select and copy the list below'); }
    }
    if (e.target.id === 'refresh') { e.target.disabled = true; await getSet(set.id, true).catch(() => {}); await pool(set.cards, 6, c => getCard(c.id, true)); closeSheet(); route(); }
  };
  sheetBody.onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target); const label = fd.get('label').trim(); if (!label) return;
    const key = 'c:' + slug(label); S.names[key] = label;
    (S.setRules[set.id] ||= []).push({ key, label, rarities: fd.getAll('r') });
    save(); closeSheet(); toast(`Added ${label}`);
  };
}

/* ---------- search ---------- */
async function viewSearch(tok) {
  view.innerHTML = `<h1>Search cards</h1><p class="sub">Find a card by name across every set.</p>
    <form id="sf" style="margin:16px 0"><input class="field" id="sq" type="search" placeholder="e.g. Pikachu ex" autocomplete="off" aria-label="Card name"></form><div class="grid" id="sres"></div>`;
  const run = async q => {
    if (q.length < 2) return;
    $('#sres').innerHTML = '<p class="loading" style="grid-column:1/-1">Searching…</p>';
    const res = await cached('search:' + q.toLowerCase(), `${API}/cards?name=${encodeURIComponent(q)}`, DAY).catch(() => []);
    if (tok !== routeToken) return;
    const list = (res || []).slice(-120).reverse();
    $('#sres').innerHTML = list.length ? list.map(c => `<div class="card ${S.cards[c.id] ? 'some' : 'none'}"><button class="img" data-id="${esc(c.id)}">${c.image ? `<img src="${esc(imgUrl(c.image))}" alt="" loading="lazy">` : `<span class="noimg">${esc(c.name)}</span>`}</button><div class="nm">${esc(c.name)}</div><div class="cap"><span class="n">${esc(c.id)}</span></div></div>`).join('') : '<div class="empty" style="grid-column:1/-1">No cards found.</div>';
  };
  $('#sf').addEventListener('submit', e => { e.preventDefault(); run($('#sq').value.trim()); });
  let t; $('#sq').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => run(e.target.value.trim()), 450); });
  $('#sres').addEventListener('click', e => { const b = e.target.closest('.img'); if (b) openCard(b.dataset.id, null, null, null, () => {}); });
  $('#sq').focus();
}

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
  view.innerHTML = `<h1>Settings</h1><p class="sub">Imports, backups and pricing.</p>
    <div class="panel"><h2>Import from Collectr</h2>
      <p>In Collectr, export your portfolio to CSV, then choose the file here. Cards are matched by set and card number, with the card name as a backup.</p>
      <div class="row"><label class="btn pri" for="csvfile">Choose CSV file</label><input type="file" id="csvfile" accept=".csv,text/csv" hidden></div>
      <div id="impres"></div>
      ${S.pending.length ? `<div class="note">${S.pending.length} ${S.pending.length === 1 ? 'row' : 'rows'} from earlier imports ${S.pending.length === 1 ? 'is' : 'are'} waiting for their set to be added to the card database.
        <div class="row" style="margin-top:8px"><button class="btn" id="retry">Try matching again</button><button class="btn ghost" id="showpend">Show them</button><button class="btn ghost" id="droppend">Discard</button></div><div id="pendlist"></div></div>` : ''}
    </div>
    <div class="panel"><h2>Backup</h2>
      <p>Your collection is saved in this browser only (${nCards} cards). Back it up now and then, and use the same file to move to another device.</p>
      <div class="row"><button class="btn pri" id="exp">Download backup</button><button class="btn" id="copyexp">Copy backup</button><label class="btn" for="impfile">Restore backup</label><input type="file" id="impfile" accept=".json,application/json" hidden></div>
      <textarea class="out" id="expout" hidden readonly></textarea>
    </div>
    <div class="panel"><h2>Prices</h2>
      <div class="form">
        <label>Price source<select id="src"><option value="tcgplayer">TCGplayer (US market, USD)</option><option value="cardmarket">Cardmarket (EU market, EUR)</option></select></label>
        <label>Exchange rate, 1 USD in AUD<input type="number" id="fxo" step="0.0001" min="0.5" max="3" inputmode="decimal" placeholder="${fx.manual ? '' : fx.AUD.toFixed(4) + ' (live)'}" value="${esc(S.settings.fxOverride ?? '')}"></label>
      </div>
      <p class="note">No free source offers Australian prices. Values are US (or EU) market prices converted to AUD at the daily rate${fx.date ? ` (${esc(fx.date)})` : ''}. Treat them as a guide. Use a card's manual price when you know the local value.</p>
    </div>
    <div class="panel"><h2>Data</h2><p class="small">Card data and images: TCGdex. Exchange rates: Frankfurter. Not affiliated with or endorsed by The Pokémon Company.</p>
      <div class="row"><button class="btn" id="clrcache">Clear cached card data</button><button class="btn ghost" id="wipe">Delete my collection</button></div></div>`;
  $('#src').value = S.settings.source;
  $('#src').onchange = e => { S.settings.source = e.target.value; save(); toast('Price source saved'); };
  $('#fxo').onchange = e => { const v = parseFloat(e.target.value); S.settings.fxOverride = v > 0 ? v : null; save(); toast(v > 0 ? 'Manual rate saved' : 'Using live rate'); };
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
          <div class="scroll"><table class="res stack"><thead><tr><th>Set</th><th>Card</th><th>No.</th><th>Variant</th><th>Why</th></tr></thead><tbody>${res.unmatched.map(u => `<tr><td>${esc(u.setName)}</td><td>${esc(u.name)}</td><td class="num">${esc(u.num)}</td><td>${esc(u.vari)}</td><td>${esc(u.why)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        <div class="row" style="margin-top:12px"><button class="btn pri" id="doimp" ${res.matched.length || res.unmatched.length ? '' : 'disabled'}>Add to my collection</button>${nCards ? '<button class="btn" id="doreplace">Replace my collection</button>' : ''}<button class="btn ghost" id="cancelimp">Cancel</button></div>
        <p class="small">Add keeps what you already have and adds these quantities on top. Replace clears your current cards first.</p>`;
      const done = mode => { applyImport(res, mode); toast(`Imported ${res.matched.length} cards`); location.hash = sets.length === 1 ? '#/set/' + encodeURIComponent(res.matched[0].set.id) : '#/'; };
      $('#doimp').onclick = () => done('merge');
      $('#doreplace') && ($('#doreplace').onclick = () => { if ($('#doreplace').dataset.sure) done('replace'); else { $('#doreplace').dataset.sure = 1; $('#doreplace').textContent = 'Tap again to replace'; } });
      $('#cancelimp').onclick = () => { box.innerHTML = ''; };
    } catch (err) { box.innerHTML = `<p class="note">${esc(err.message || 'Import failed')}</p>`; }
  };
  $('#retry') && ($('#retry').onclick = async e => { e.target.disabled = true; const n = await retryPending().catch(() => 0); toast(n ? `Matched ${n} more rows` : 'Still no match. Try again in a few days.'); route(); });
  $('#showpend') && ($('#showpend').onclick = () => { $('#pendlist').innerHTML = `<div class="scroll"><table class="res stack"><thead><tr><th>Set</th><th>Card</th><th>No.</th><th>Variant</th><th>Qty</th></tr></thead><tbody>${S.pending.map(u => `<tr><td>${esc(u.setName)}</td><td>${esc(u.name)}</td><td class="num">${esc(u.num)}</td><td>${esc(u.vari)}</td><td class="num">${u.q}</td></tr>`).join('')}</tbody></table></div>`; });
  $('#droppend') && ($('#droppend').onclick = e => { if (e.target.dataset.sure) { S.pending = []; save(); route(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Tap again to discard'; } });
  $('#clrcache').onclick = async () => { await idb.clear(); mem.clear(); toast('Cache cleared'); };
  $('#wipe').onclick = e => { if (e.target.dataset.sure) { S = blankStore(); save(); toast('Collection deleted'); route(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Tap again to delete everything'; } };
}

/* ---------- start ---------- */
route();
// quietly retry unmatched imports once a day
if (S.pending.length && Date.now() - (S.lastRetry || 0) > DAY) { S.lastRetry = Date.now(); save(); retryPending().then(n => n && toast(`${n} imported cards matched now`)).catch(() => {}); }
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

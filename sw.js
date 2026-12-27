// Master Binder service worker: the app opens straight from its cache, even on a weak signal, and checks for a newer
// version in the background. Card images are cached as you browse.
const SHELL = 'mb-shell-v42', IMG = 'mb-img-v1', FONT = 'mb-font-v1', SCAN = 'mb-scan-v1';
const FILES = ['./', 'index.html', 'style.css', 'config.js', 'card-images.js', 'icons.js', 'centring.js', 'app.js', 'manifest.webmanifest', 'pokedex.json', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-192.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
// the files that make up a version of the app: these are swapped together, never one at a time
const CORE = ['./', 'index.html', 'style.css', 'config.js', 'card-images.js', 'icons.js', 'centring.js', 'app.js', 'manifest.webmanifest', 'pokedex.json'];
self.addEventListener('install', e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => ![SHELL, IMG, FONT, SCAN].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
async function trim(name, max) { const c = await caches.open(name); const ks = await c.keys(); for (let i = 0; i < ks.length - max; i++) await c.delete(ks[i]); }

// fetch every core file fresh (skipping GitHub Pages' 10 minute HTTP cache); if any changed and all arrived,
// store them all at once and tell the open app a new version is ready
let lastCheck = 0, checking = null, notice = false; // notice: a newer version is cached but the open page still runs the old one
function checkForUpdate() {
  if (checking || Date.now() - lastCheck < 30e3) return checking || Promise.resolve();
  lastCheck = Date.now();
  return checking = (async () => {
    const c = await caches.open(SHELL);
    const fresh = await Promise.all(CORE.map(f => fetch(f, { cache: 'no-cache' }).then(r => r.ok ? r : Promise.reject())));
    let changed = false;
    for (let i = 0; i < CORE.length; i++) {
      const old = await c.match(CORE[i]);
      if (!old || (await old.clone().text()) !== (await fresh[i].clone().text())) changed = true;
    }
    if (!changed) return;
    await Promise.all(CORE.map((f, i) => c.put(f, fresh[i])));
    notice = true;
  })().catch(() => {}).finally(() => { checking = null; });
}
// the page asks when it opens and when you come back to it
self.addEventListener('message', e => {
  if (e.data !== 'mb-check') return;
  e.waitUntil(checkForUpdate().then(() => { if (notice) e.source?.postMessage({ type: 'mb-updated' }); }));
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) {
    if (u.pathname.endsWith('/share.html') || u.pathname.endsWith('/sw.js')) return; // share links always come from the server
    // the scanner's picture index is large and changes rarely: use the saved copy, and check for new cards behind it
    if (u.pathname.includes('/scan/')) {
      e.respondWith(caches.open(SCAN).then(async c => { const hit = await c.match(e.request); const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }); if (hit) { net.catch(() => {}); return hit; } return net; }));
      return;
    }
    // cache first, so the app opens instantly; the network only fills in what isn't cached yet
    e.respondWith((async () => {
      const c = await caches.open(SHELL);
      const hit = await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' ? await c.match('index.html') : null);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    })());
    if (e.request.mode === 'navigate') notice = false; // a fresh page load picks up whatever is cached
  } else if (['assets.tcgdex.net', 'images.pokemontcg.io', 'images.scrydex.com', 'tcgplayer-cdn.tcgplayer.com'].includes(u.hostname)) {
    e.respondWith(caches.open(IMG).then(async c => { const hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok || r.type === 'opaque') { c.put(e.request, r.clone()); trim(IMG, 4000); } return r; }));
  } else if (u.hostname.endsWith('fonts.googleapis.com') || u.hostname.endsWith('fonts.gstatic.com')) {
    e.respondWith(caches.open(FONT).then(async c => { const hit = await c.match(e.request); const net = fetch(e.request).then(r => { c.put(e.request, r.clone()); return r; }).catch(() => hit); return hit || net; }));
  }
});

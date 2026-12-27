// Centring check: photograph a card, and it measures the borders and says the highest PSA grade that centring allows.
// Nothing leaves the phone. The measuring half (CENTRE) works on plain pixels, so it can be tested without the screens.

/* ---------- measuring ---------- */
const CENTRE = (() => {
  const MM = 16, W = 63 * MM, H = 88 * MM; // the flattened card: 16 pixels to a millimetre
  // PSA's published limits: the widest split allowed for each grade, as the bigger side's share, on the front and the back
  const PSA = [[10, 55, 75], [9, 60, 90], [8, 65, 90], [7, 70, 90], [6, 80, 90], [5, 85, 90], [3, 90, 90]];
  const within = (v, max) => v < max + .5; // PSA's limits are whole numbers, so 55.4 still reads as 55
  const split = b => { const x = 100 * Math.max(b.l, b.r) / (b.l + b.r), y = 100 * Math.max(b.t, b.b) / (b.t + b.b); return { x, y, worst: Math.max(x, y) }; };
  // the highest grade the centring allows; 2 stands for anything past the last limit.
  // off: nudge every reading by this many points, to see whether a small slip would change the answer
  function score(front, back, off = 0) {
    const f = front && split(front), k = back && split(back), v = n => Math.max(50, n + off);
    return (PSA.find(([, a, c]) => (!f || within(v(f.worst), a)) && (!k || within(v(k.worst), c))) || [2])[0];
  }

  const at = (im, x, y, out) => { // colour between pixels
    const { data: d, width: w, height: h } = im; x = Math.min(w - 1.001, Math.max(0, x)); y = Math.min(h - 1.001, Math.max(0, y));
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, p = (y0 * w + x0) * 4, q = p + w * 4;
    for (let c = 0; c < 3; c++) out[c] = (d[p + c] * (1 - fx) + d[p + 4 + c] * fx) * (1 - fy) + (d[q + c] * (1 - fx) + d[q + 4 + c] * fx) * fy;
    return out;
  };
  const med = a => { const s = Float64Array.from(a).sort(); return s[s.length >> 1]; };

  // a small copy, by averaging
  function shrink(im, w) {
    const h = Math.round(im.height * w / im.width), out = { width: w, height: h, data: new Float32Array(w * h * 4) }, d = im.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = x * im.width / w | 0, x1 = Math.max(x0 + 1, (x + 1) * im.width / w | 0), y0 = y * im.height / h | 0, y1 = Math.max(y0 + 1, (y + 1) * im.height / h | 0); let n = 0, r = 0, g = 0, b = 0;
      for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) { const p = (v * im.width + u) * 4; r += d[p]; g += d[p + 1]; b += d[p + 2]; n++; }
      const o = (y * w + x) * 4; out.data[o] = r / n; out.data[o + 1] = g / n; out.data[o + 2] = b / n;
    }
    return out;
  }
  // roughly where the card is: spread in from the photo's edges over the table, and what's left in the middle is the card.
  // Plain tables need a light touch and grained ones a heavier one, so this gives a few answers
  function rough(im) {
    const out = [];
    for (const w of [320, 180]) { const s = shrink(im, Math.min(w, im.width)), k = im.width / s.width; for (const step of [18, 28, 42, 60]) { const r = blob(s, step); if (!r) continue;
      const q = upright(r.map(([x, y]) => [(x + .5) * k, (y + .5) * k])); if (!out.some(o => o.every((p, i) => Math.hypot(p[0] - q[i][0], p[1] - q[i][1]) < im.width * .008))) out.push(q); } }
    return out;
  }
  function blob(s, step) {
    const { width: w, height: h, data: d } = s, n = w * h, table = new Uint8Array(n), todo = [], m = Math.ceil(w * .012);
    const rim = [[], [], []]; for (let i = 0; i < n; i++) { const x = i % w, y = i / w | 0; if (x > m && y > m && x < w - 1 - m && y < h - 1 - m) continue; table[i] = 1; if (x < m || y < m || x > w - 1 - m || y > h - 1 - m) continue; todo.push(i); for (let c = 0; c < 3; c++) rim[c].push(d[i * 4 + c]); }
    const base = rim.map(med), far = (p, q) => Math.abs(d[p] - q[0]) + Math.abs(d[p + 1] - q[1]) + Math.abs(d[p + 2] - q[2]);
    while (todo.length) { const i = todo.pop(), p = i * 4, c = [d[p], d[p + 1], d[p + 2]];
      for (const j of [i - 1, i + 1, i - w, i + w]) if (!table[j] && far(j * 4, c) < step && far(j * 4, base) < 190) { table[j] = 1; todo.push(j); } }
    // the biggest piece left
    const seen = new Uint8Array(n); let big = [];
    for (let i = 0; i < n; i++) if (!table[i] && !seen[i]) { const part = [i]; seen[i] = 1; for (let k = 0; k < part.length; k++) { const a = part[k]; for (const j of [a - 1, a + 1, a - w, a + w]) if (!table[j] && !seen[j]) { seen[j] = 1; part.push(j); } } if (part.length > big.length) big = part; }
    if (big.length < n * .06) return null;
    // its outline, then the tightest box around that at any angle
    const pts = big.map(i => [i % w, i / w | 0]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = l => { const s = []; for (const p of l) { while (s.length > 1 && turn(s.at(-2), s.at(-1), p) <= 0) s.pop(); s.push(p); } s.pop(); return s; }, hull = [...half(pts), ...half(pts.reverse())];
    let box = null;
    for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length], t = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), e = Math.sin(t); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (const [x, y] of hull) { const u = x * c + y * e, v = y * c - x * e; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const area = (u1 - u0) * (v1 - v0); if (!box || area < box.area) box = { area, q: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => [u * c - v * e, u * e + v * c]), w: u1 - u0, h: v1 - v0 }; }
    const shape = Math.min(box.w, box.h) / Math.max(box.w, box.h);
    const full = big.length / box.area; return full < .8 || shape < .6 || shape > .85 ? null : box.q;
  }
  // corners in reading order (top left, top right, bottom right, bottom left), standing the card up
  function upright(q) {
    const cx = q.reduce((a, p) => a + p[0], 0) / 4, cy = q.reduce((a, p) => a + p[1], 0) / 4; q = [...q].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
    const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]); let i = q.reduce((m, p, k) => p[0] + p[1] < q[m][0] + q[m][1] ? k : m, 0); q = [...q.slice(i), ...q.slice(0, i)];
    if (len(q[0], q[1]) > len(q[1], q[2])) { // lying on its side: start from whichever long way round is nearer the top left
      q = q[0][1] > q[1][1] ? [...q.slice(1), q[0]] : [q[3], ...q.slice(0, 3)]; }
    return q;
  }
  const area = q => Math.abs(q.reduce((a, p, i) => a + p[0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * p[1], 0)) / 2;
  const long = ([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]), sides = q => [0, 1, 2, 3].map(k => [q[k], q[(k + 1) % 4]]);
  const cross = ([a, b], [c, d]) => { const x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = d[0] - c[0], y2 = d[1] - c[1], t = ((c[0] - a[0]) * y2 - (c[1] - a[1]) * x2) / (x1 * y2 - y1 * x2); return [a[0] + x1 * t, a[1] + y1 * t]; };
  const corners = ls => [0, 1, 2, 3].map(k => cross(ls[(k + 3) % 4], ls[k]));
  // straight edges near one side of the card. Many short cuts are taken across it, every sharp change on each is noted
  // (shadows are soft, a cut edge isn't), and then the lines that most cuts agree on are picked out
  function edges(im, [a, b], out, into, want) {
    const L = long([a, b]), tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L, ix = -ty, iy = tx, n = Math.ceil(out + into), N = 56, p = [0, 0, 0], r = [0, 0, 0], g = new Float64Array(n), slack = Math.max(1.3, L * .0012); let cuts = []; // (ix, iy) points into the card
    for (let i = 0; i < N; i++) { const t = .08 + .84 * i / (N - 1), on = [];
      for (let j = 0; j < n; j++) { const s = j - out; g[j] = 0; for (const e of [-3, 0, 3]) { const x = a[0] + tx * (t * L + e) + ix * s, y = a[1] + ty * (t * L + e) + iy * s; at(im, x - ix * 1.3, y - iy * 1.3, p); at(im, x + ix * 1.3, y + iy * 1.3, r); g[j] += Math.hypot(p[0] - r[0], p[1] - r[1], p[2] - r[2]) / 3; } }
      for (let j = 1; j < n - 1; j++) if (g[j] >= 7 && g[j] >= g[j - 1] && g[j] > g[j + 1]) { const c = g[j - 1] - 2 * g[j] + g[j + 1]; on.push([t, j - out + (c ? .5 * (g[j - 1] - g[j + 1]) / c : 0), Math.min(1, g[j] / 50)]); }
      cuts.push(on); }
    const lines = [];
    while (lines.length < want) { let best = null;
      const score = (A, B) => { let n = 0, bold = 0; for (const on of cuts) { const hit = on.find(([t, s]) => Math.abs(A + B * t - s) < slack); if (hit) { n++; bold += hit[2]; } } return { n, bold: bold / N, v: n / N + .5 * bold / N }; };
      for (let i = 0; i < 20; i += 2) for (const j of [N - 1 - i, N - 4 - i]) for (const [t0, s0] of cuts[i]) for (const [t1, s1] of cuts[j]) { const B = (s1 - s0) / (t1 - t0); if (Math.abs(B) > L * .045) continue; const A = s0 - B * t0, m = score(A, B); if (!best || m.v > best.v) best = { A, B, ...m }; }
      if (!best || best.n < N * .45) break;
      const near = cuts.flatMap(on => on.filter(([t, s]) => Math.abs(best.A + best.B * t - s) < slack)), m = near.length, mt = near.reduce((s, q) => s + q[0], 0) / m, ms = near.reduce((s, q) => s + q[1], 0) / m; let u = 0, v = 0; for (const [t, s] of near) { u += (t - mt) * (s - ms); v += (t - mt) ** 2; }
      const B = v ? u / v : 0, A = ms - B * mt; lines.push({ share: best.n / N, bold: best.bold, l: [[a[0] + ix * A, a[1] + iy * A], [b[0] + ix * (A + B), b[1] + iy * (A + B)]] });
      cuts = cuts.map(on => on.filter(([t, s]) => Math.abs(A + B * t - s) > slack * 2.5)); }
    return lines;
  }
  // The printed frame inside the border is often a bolder edge than the card's own (grey card, wooden table), so every side's
  // edges are kept and the four are chosen together: clean lines, a card's shape, and the biggest such shape
  function findCard(im) {
    let best = null; const all = [];
    for (const q0 of rough(im)) { const w = Math.min(...sides(q0).map(long)), opts = sides(q0).map(s => edges(im, s, w * .055, w * .035, 5)); if (opts.some(o => !o.length)) continue;
      for (const a of opts[0]) for (const b of opts[1]) for (const c of opts[2]) for (const d of opts[3]) { const q = corners([a.l, b.l, c.l, d.l]), s = sides(q).map(long), off = Math.abs((s[0] + s[2]) / (s[1] + s[3]) - 63 / 88); all.push({ q, size: area(q), off, low: Math.min(a.share, b.share, c.share, d.share), v: 2 * (a.share + b.share + c.share + d.share) + .5 * (a.bold + b.bold + c.bold + d.bold) - .6 * (off / .012) ** 2 - .3 * (lean(q) / .04) ** 2 }); } }
    if (!all.length) { const q = rough(im)[0]; return q ? { q, sure: false } : null; }
    const most = Math.max(...all.filter(o => o.off < .025).map(o => o.size), 1); for (const o of all) { o.v += 2 * o.size / most; if (!best || o.v > best.v) best = o; }
    const fine = sides(best.q).map(s => edges(im, s, long(s) * .004 + 3, long(s) * .004 + 3, 1)[0]?.l || s);
    return { q: corners(fine), sure: best.low > .8 && best.off < .02 };
  }
  // how far from square-on the photo was: opposite sides should come out the same length
  const lean = q => { const l = k => Math.hypot(q[k][0] - q[(k + 1) % 4][0], q[k][1] - q[(k + 1) % 4][1]), r = (a, b) => Math.max(a, b) / Math.min(a, b); return Math.max(r(l(0), l(2)), r(l(1), l(3))) - 1; };

  // the card laid out flat and square, however the photo was tilted
  function flatten(im, q) {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, den = dx1 * dy2 - dx2 * dy1;
    const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den, a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
    const out = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) }, c = [0, 0, 0];
    for (let y = 0, o = 0; y < H; y++) { const v = (y + .5) / H; for (let x = 0; x < W; x++, o += 4) { const u = (x + .5) / W, z = g * u + h * v + 1; at(im, (a * u + b * v + x0) / z - .5, (d * u + e * v + y0) / z - .5, c); out.data[o] = c[0]; out.data[o + 1] = c[1]; out.data[o + 2] = c[2]; out.data[o + 3] = 255; } }
    return out;
  }
  // border widths in mm. Down each side, a depth where the picture changes on many rows at once could be where the printing
  // starts. Art has edges of its own, so the four sides are chosen together: the printed area is a fixed size, whichever way
  // it has slipped, which makes left + right come out the same as top + bottom
  function findBorders(flat) {
    const p = [0, 0, 0], r = [0, 0, 0], lo = Math.round(.7 * MM), hi = Math.round(6 * MM), opts = {};
    for (const side of ['l', 'r', 't', 'b']) {
      const across = side === 'l' || side === 'r', long = across ? H : W, deep = across ? W : H, far = side === 'r' || side === 'b', sum = new Float64Array(hi + 2), hits = new Float64Array(hi + 2); let rows = 0;
      const pos = d => far ? deep - 1 - d : d;
      for (let i = Math.round(long * .08); i < long * .92; i += 5) { rows++;
        for (let s = lo - 3; s < hi + 2; s++) { let g = 0; for (const e of [-2, 0, 2]) { if (across) { at(flat, pos(s - 1.5), i + e, p); at(flat, pos(s + 1.5), i + e, r); } else { at(flat, i + e, pos(s - 1.5), p); at(flat, i + e, pos(s + 1.5), r); } g += Math.hypot(p[0] - r[0], p[1] - r[1], p[2] - r[2]) / 3; } sum[s] += Math.min(g, 60); if (g > 10) hits[s]++; } }
      const top = Math.max(...sum.slice(lo, hi)) || 1, usual = med(sum.slice(lo, hi)), list = [];
      for (let s = lo; s < hi; s++) if (sum[s] >= sum[s - 1] && sum[s] > sum[s + 1]) { const c = sum[s - 1] - 2 * sum[s] + sum[s + 1], w = .6 * (sum[s] - usual) / (top - usual || 1) + .4 * hits[s] / rows; list.push({ w, clear: hits[s] / rows, mm: (s + .5 + (c ? .5 * (sum[s - 1] - sum[s + 1]) / c : 0)) / MM }); }
      opts[side] = list.sort((a, b) => b.w - a.w).slice(0, 8); if (!list.length) opts[side] = [{ w: 0, clear: 0, mm: 2.5 }];
    }
    const all = [];
    for (const l of opts.l) for (const r of opts.r) for (const t of opts.t) for (const b of opts.b) { const x = l.mm + r.mm, y = t.mm + b.mm, gap = (x - y) / .25, m = (x + y) / 2, size = 3 * Math.max(0, Math.min(Math.abs(m - 4), Math.abs(m - 4.9)) - .2); // both borders together: 4 mm on the first sets, 4.9 mm since
      all.push({ l, r, t, b, v: l.w + r.w + t.w + b.w - Math.min(1.5, .35 * gap * gap) - Math.min(1.5, size) }); }
    all.sort((a, b) => b.v - a.v); const best = all[0];
    const mm = { l: best.l.mm, r: best.r.mm, t: best.t.mm, b: best.b.mm }, unsure = new Set();
    // a side is in doubt when its line is faint, or when another place for it would have done nearly as well
    for (const k of ['l', 'r', 't', 'b']) if (best[k].clear < .3 || best[k].w < .3 || all.some(o => o.v > best.v - .25 && Math.abs(o[k].mm - best[k].mm) > .12)) unsure.add(k);
    // so are both sides when they don't add up to a size cards are printed at. If the other way across does, use that to place the fainter one
    const fits = m => [4, 4.9].find(z => Math.abs(m - z) < .22), x = mm.l + mm.r, y = mm.t + mm.b;
    for (const [u, v, own, other] of [['l', 'r', x, y], ['t', 'b', y, x]]) if (!fits(own)) { unsure.add(u); unsure.add(v); if (fits(other)) { const weak = best[u].w < best[v].w ? u : v, z = other - mm[weak === u ? v : u]; if (z > .5) mm[weak] = z; } }
    return { ...mm, unsure: ['l', 'r', 't', 'b'].filter(k => unsure.has(k)) };
  }
  return { PSA, MM, W, H, score, split, findCard, flatten, findBorders, lean };
})();

/* ---------- the screen ---------- */
let centring = null;
// app.js hands over what it shares: its icons, the element to sit on top of, and the scanner if it's open
function openCentring({ ui, icon, under, scanner, name }) {
  if (centring) return;
  const { MM, W, H } = CENTRE, back = document.activeElement, el = document.createElement('div');
  el.className = 'cen'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Centring check');
  el.innerHTML = `<header class="cen-top"><button class="iconbtn" data-x aria-label="Close the centring check">${ui('x')}</button>
      <div class="fseg" role="group" aria-label="Side of the card"><button data-side="front">Front</button><button data-side="back">Back</button></div><span></span></header>
    <div class="cen-stage"></div><section class="cen-panel" aria-live="polite"></section>
    <canvas class="cen-loupe" width="264" height="264" hidden aria-hidden="true"></canvas>`;
  under.after(el); const over = document.body.style.overflow; document.body.style.overflow = 'hidden';
  scanner?.pause(); // the phone's own camera app needs the camera
  const $c = q => el.querySelector(q), stage = $c('.cen-stage'), panel = $c('.cen-panel'), loupe = $c('.cen-loupe');
  const sides = { front: { step: 'photo' }, back: { step: 'photo' } }; let side = 'front';
  const cur = () => sides[side], SIDE = { l: 'left', r: 'right', t: 'top', b: 'bottom' };
  const ready = s => s.step === 'lines' && !s.unsure.length;

  const pickers = first => `<div class="cen-acts"><label class="btn ${first ? 'pri' : ''}" tabindex="0" role="button">${icon('camera')}Take a photo<input type="file" accept="image/*" capture="environment" hidden></label><label class="btn" tabindex="0" role="button">${icon('image-square')}Choose one<input type="file" accept="image/*" hidden></label></div>`;
  const toCanvas = im => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').putImageData(new ImageData(im.data, im.width, im.height), 0, 0); return c; };

  async function load(file) {
    const s = cur(); s.step = 'busy'; s.note = ''; draw(); await new Promise(r => setTimeout(r, 40));
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(async () => { const i = new Image(), u = URL.createObjectURL(file); i.src = u; await i.decode(); URL.revokeObjectURL(u); return i; });
      const w = bmp.naturalWidth || bmp.width, h = bmp.naturalHeight || bmp.height, k = Math.min(1, 3000 / Math.max(w, h)), c = document.createElement('canvas');
      c.width = Math.round(w * k); c.height = Math.round(h * k); const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
      if (!centring) return;
      s.photo = c; s.im = g.getImageData(0, 0, c.width, c.height);
      const f = CENTRE.findCard(s.im);
      if (f?.sure) { s.q = f.q; layFlat(s); }
      else { // no clear card: start from a card shape in the middle, or the best guess
        const ch = Math.min(c.height * .7, c.width * .7 * 88 / 63), cw = ch * 63 / 88, x = (c.width - cw) / 2, y = (c.height - ch) / 2;
        s.q = f?.q || [[x, y], [x + cw, y], [x + cw, y + ch], [x, y + ch]]; s.step = 'corners'; s.lost = true; }
    } catch { s.step = 'photo'; s.note = 'That photo didn\'t open. Try another.'; }
    if (centring) draw();
  }
  function layFlat(s) {
    const flat = CENTRE.flatten(s.im, s.q), { unsure, ...b } = CENTRE.findBorders(flat);
    Object.assign(s, { flat: toCanvas(flat), b, unsure, step: 'lines', lost: false, lean: CENTRE.lean(s.q), wide: Math.hypot(s.q[1][0] - s.q[0][0], s.q[1][1] - s.q[0][1]) });
  }

  /* what the panel says */
  const pct = (a, b) => { const x = Math.round(100 * a / (a + b)); return `${x}/${100 - x}`; };
  const share = n => `${n}/${100 - n}`;
  const need = v => { // the limits for this grade, or for the next one up
    const [g, f, b] = v === 10 ? CENTRE.PSA[0] : CENTRE.PSA.filter(p => p[0] > v).pop();
    return `PSA ${g} ${v === 10 ? 'allows up to' : 'needs'} ${share(f)}${v === 10 ? '' : ' or better'} on the front and ${share(b)} on the back.`;
  };
  const grade = n => n > 2 ? `${n}` : '2 or lower';
  const meter = (label, a, b) => `<div class="cen-m"><span>${label}</span><b class="num">${pct(a, b)}</b><i aria-hidden="true"><i style="left:${(100 * a / (a + b)).toFixed(1)}%"></i></i></div>`;
  function result(s) {
    const F = ready(sides.front) ? sides.front.b : null, K = ready(sides.back) ? sides.back.b : null, v = CENTRE.score(F, K), lo = CENTRE.score(F, K, 1), hi = CENTRE.score(F, K, -1), other = side === 'front' ? 'back' : 'front';
    const tips = [];
    if (hi > v) tips.push(`It's close to the line. One point better would allow a PSA ${hi}.`);
    if (lo < v) tips.push(`It's close to the line. One point worse would drop it to a PSA ${grade(lo)}.`);
    if (s.lean > .07) tips.push('The photo was taken at an angle. One from straight above will read truer.');
    if (s.wide < 700) tips.push('The card is small in this photo. Move closer for a truer reading.');
    return `<div class="cen-score"><p>Likely centring score<small>${F && K ? 'Front and back' : F ? 'Front only' : 'Back only'}</small></p><b class="num">PSA ${grade(v)}</b></div>
      <div class="cen-ms">${meter('Left / right', s.b.l, s.b.r)}${meter('Top / bottom', s.b.t, s.b.b)}</div>
      ${tips.map(t => `<p class="small">${t}</p>`).join('')}
      <p class="small">${need(v)} This covers centring only, not corners, edges or surface.</p>
      <div class="cen-acts">${sides[other].step === 'photo' ? `<button class="btn pri" data-side="${other}">Add the ${other}</button>` : ''}<button class="btn" data-corners>Fix the corners</button><button class="btn" data-again>New photo</button></div>`;
  }
  function drawPanel() {
    const s = cur();
    panel.innerHTML = s.step === 'photo' ? `<h2>${side === 'front' ? 'Photograph the front' : 'Now the back'}</h2>${s.note ? `<p class="cen-warn">${s.note}</p>` : ''}
        <ul><li>Take it out of its sleeve and lay it flat on a plain surface that isn't the colour of its border.</li><li>Hold the phone straight above, with the whole card in the picture.</li><li>Keep glare off the borders.</li></ul>${pickers(true)}`
      : s.step === 'busy' ? '<h2>Measuring…</h2><p class="small">Finding the edges of the card.</p>'
      : s.step === 'corners' ? `<h2>${s.lost ? 'Help find the card' : 'Fix the corners'}</h2><p class="small">Drag each corner so the lines run along the card's edges. The corners are rounded, so the lines should cross just outside them.</p><div class="cen-acts"><button class="btn pri" data-measure>Measure it</button><button class="btn" data-again>New photo</button></div>`
      : s.unsure.length ? `<h2>Check the ${s.unsure.length > 1 ? 'red lines' : 'red line'}</h2><p class="small">The ${s.unsure.map(k => SIDE[k]).join(', ').replace(/, ([^,]*)$/, ' and $1')} ${s.unsure.length > 1 ? "borders aren't" : "border isn't"} clear on this card. Drag each red line to where the border stops and the printing starts.</p><div class="cen-acts"><button class="btn pri" data-ok>${s.unsure.length > 1 ? 'They look right' : 'It looks right'}</button><button class="btn" data-corners>Fix the corners</button><button class="btn" data-again>New photo</button></div>`
      : result(s);
  }

  /* the picture, with lines or corners to drag */
  function draw() {
    const s = cur(); el.dataset.step = s.step;
    el.querySelectorAll('.cen-top [data-side]').forEach(b => b.setAttribute('aria-pressed', b.dataset.side === side));
    stage.innerHTML = ''; loupe.hidden = true; drawPanel(); panel.scrollTop = 0;
    if (s.step === 'photo') { stage.innerHTML = `<div class="cen-ghost" aria-hidden="true"><i></i></div>`; return; }
    if (s.step === 'busy') { stage.innerHTML = `<div class="cen-ghost busy" aria-hidden="true"><i></i></div>`; return; }
    const box = document.createElement('div'), pic = s.step === 'lines' ? s.flat : s.photo; box.className = 'cen-pic ' + s.step; box.style.setProperty('--w', pic.width); box.style.setProperty('--h', pic.height);
    const show = document.createElement('canvas'), k = Math.min(1, 1400 / Math.max(pic.width, pic.height)); show.width = pic.width * k; show.height = pic.height * k; const g = show.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, show.width, show.height); box.append(show);
    if (s.step === 'lines') for (const id of ['l', 'r', 't', 'b']) box.insertAdjacentHTML('beforeend', `<button class="cen-line ${id}" data-line="${id}" role="slider" aria-label="${SIDE[id]} border" aria-orientation="${id === 'l' || id === 'r' ? 'horizontal' : 'vertical'}" aria-valuemin="0" aria-valuemax="15"></button>`);
    else box.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 ${pic.width} ${pic.height}" preserveAspectRatio="none" aria-hidden="true"><polygon vector-effect="non-scaling-stroke"/></svg>${['Top left', 'Top right', 'Bottom right', 'Bottom left'].map((n, i) => `<button class="cen-dot" data-dot="${i}" aria-label="${n} corner. Use the arrow keys to move it"></button>`).join('')}`);
    stage.append(box); place();
  }
  function place() {
    const s = cur(), box = stage.firstElementChild;
    if (s.step === 'lines') for (const b of box.querySelectorAll('.cen-line')) { const id = b.dataset.line, mm = s.b[id], at = 100 * mm / (id === 'l' || id === 'r' ? 63 : 88); b.style[{ l: 'left', r: 'right', t: 'top', b: 'bottom' }[id]] = at + '%'; b.classList.toggle('unsure', s.unsure.includes(id)); b.setAttribute('aria-valuenow', mm.toFixed(2)); b.setAttribute('aria-valuetext', mm.toFixed(2) + ' millimetres'); }
    else { box.querySelector('polygon').setAttribute('points', s.q.map(p => p.join()).join(' ')); box.querySelectorAll('.cen-dot').forEach((d, i) => { d.style.left = 100 * s.q[i][0] / s.photo.width + '%'; d.style.top = 100 * s.q[i][1] / s.photo.height + '%'; }); }
  }
  // a magnified view of the spot being moved, kept clear of the finger
  function magnify(px, py, id) {
    const s = cur(), src = s.step === 'lines' ? s.flat : s.photo, g = loupe.getContext('2d'), n = loupe.width, z = s.step === 'lines' ? 5 : Math.max(2, 5 * 1000 / s.photo.width), w = n / z, r = stage.getBoundingClientRect(), b = stage.firstElementChild.getBoundingClientRect(), y = b.top + b.height * py / src.height, x = b.left + b.width * px / src.width;
    loupe.hidden = false; g.fillStyle = '#07080f'; g.fillRect(0, 0, n, n); g.imageSmoothingEnabled = true; g.drawImage(src, px - w / 2, py - w / 2, w, w, 0, 0, n, n);
    g.strokeStyle = '#ffd54a'; g.lineWidth = 2; g.beginPath(); if (id !== 't' && id !== 'b') { g.moveTo(n / 2, 0); g.lineTo(n / 2, n); } if (id !== 'l' && id !== 'r') { g.moveTo(0, n / 2); g.lineTo(n, n / 2); } g.stroke();
    loupe.style.left = (x > innerWidth / 2 ? 16 : innerWidth - 148) + 'px'; loupe.style.top = Math.max(r.top + 6, Math.min(r.bottom - 138, y - 66)) + 'px';
  }
  const move = (id, dx, dy) => { // in pixels of the picture
    const s = cur(), lim = (v, a, b) => Math.min(b, Math.max(a, v));
    if (s.step === 'lines') { s.b[id] = lim(s.b[id] + (id === 'l' ? dx : id === 'r' ? -dx : id === 't' ? dy : -dy) / MM, .1, 15); s.unsure = s.unsure.filter(k => k !== id); }
    else s.q[id] = [lim(s.q[id][0] + dx, 0, s.photo.width), lim(s.q[id][1] + dy, 0, s.photo.height)];
    place();
  };
  const spot = (id, y) => { const s = cur(); return s.step !== 'lines' ? [...s.q[id], null] : id === 'l' ? [s.b.l * MM, y ?? H / 2, id] : id === 'r' ? [W - s.b.r * MM, y ?? H / 2, id] : id === 't' ? [y ?? W / 2, s.b.t * MM, id] : [y ?? W / 2, H - s.b.b * MM, id]; };
  let drag = null;
  stage.addEventListener('pointerdown', e => {
    const h = e.target.closest('[data-line],[data-dot]'); if (!h) return; e.preventDefault(); h.focus({ preventScroll: true }); h.setPointerCapture(e.pointerId);
    const b = stage.firstElementChild.getBoundingClientRect(), pic = cur().step === 'lines' ? cur().flat : cur().photo, id = h.dataset.line || +h.dataset.dot, k = pic.width / b.width, along = id === 'l' || id === 'r' ? (e.clientY - b.top) * k : (e.clientX - b.left) * k;
    drag = { h, id, k, along, x: e.clientX, y: e.clientY, t: e.timeStamp }; h.classList.add('held'); magnify(...spot(id, along));
  });
  stage.addEventListener('pointermove', e => {
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y, dt = Math.max(1, e.timeStamp - drag.t), slow = Math.min(1, .2 + Math.hypot(dx, dy) / dt * 1.6); // a slow finger moves it finely, a quick one keeps up
    Object.assign(drag, { x: e.clientX, y: e.clientY, t: e.timeStamp }); move(drag.id, dx * drag.k * slow, dy * drag.k * slow); magnify(...spot(drag.id, drag.along));
  });
  const drop = () => { if (!drag) return; drag.h.classList.remove('held'); drag = null; loupe.hidden = true; if (cur().step === 'lines') drawPanel(); };
  stage.addEventListener('pointerup', drop); stage.addEventListener('pointercancel', drop);
  stage.addEventListener('keydown', e => {
    const h = e.target.closest('[data-line],[data-dot]'), d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!h || !d) return; e.preventDefault();
    const id = h.dataset.line || +h.dataset.dot, n = e.shiftKey ? 8 : 1; move(id, d[0] * n, d[1] * n); magnify(...spot(id)); if (cur().step === 'lines') drawPanel();
  });
  stage.addEventListener('focusout', () => { if (!drag) loupe.hidden = true; });

  el.addEventListener('change', e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) load(f); });
  el.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('label.btn')) { e.preventDefault(); e.target.querySelector('input').click(); } });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const s = cur();
    if ('x' in b.dataset) centring?.back();
    else if (b.dataset.side) { side = b.dataset.side; draw(); }
    else if ('again' in b.dataset) { sides[side] = { step: 'photo' }; draw(); }
    else if ('corners' in b.dataset) { s.step = 'corners'; draw(); }
    else if ('ok' in b.dataset) { s.unsure = []; place(); drawPanel(); }
    else if ('measure' in b.dataset) { s.step = 'busy'; draw(); setTimeout(() => { if (!centring) return; layFlat(s); draw(); }, 40); }
  });
  const close = () => { if (!centring) return; centring = null; document.body.style.overflow = over; el.classList.add('out'); setTimeout(() => el.remove(), 220); scanner?.resume(); back?.focus?.({ preventScroll: true }); };
  centring = { el, close, back: () => { if (history.state?.centring) history.back(); else close(); } };
  if (name) el.setAttribute('aria-label', `Centring check, ${name}`);
  try { history.pushState({ ...(history.state || {}), centring: 1 }, ''); } catch {}
  draw(); $c('[data-x]').focus({ preventScroll: true });
}
if (typeof window === 'object') {
  addEventListener('popstate', e => { if (centring && !e.state?.centring) centring.close(); else if (!centring && e.state?.centring) history.back(); });
  // this file loads before app.js, so these keys are handled here before the page behind sees them
  addEventListener('keydown', e => {
    if (!centring) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); centring.back(); }
    if (e.key === 'Tab') { e.stopImmediatePropagation(); e.preventDefault(); const f = [...centring.el.querySelectorAll('button,label.btn')].filter(x => x.offsetParent), i = f.indexOf(document.activeElement); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus(); }
  }, true);
}
if (typeof module === 'object') module.exports = CENTRE;

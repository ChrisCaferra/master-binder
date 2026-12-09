/* Master Binder scanner: finds a Pokémon card in a photo or video frame.
   Looks for straight edges (Hough lines), then for four of them that make a card-shaped outline (63 x 88 mm, allowing
   for tilt) with edge along most of each side. Built for cards because a general document finder gets confused by
   the card's own inner borders and by other cards nearby. Plain JS, no dependencies, about 10-20 ms a frame. */
const MAXD = 360;
// rgba: ImageData-like pixels. Returns up to max likely outlines, best first: [{ corners: {topLeft, topRight, bottomRight, bottomLeft}, score }] in input pixels.
export function findCards(rgba, w, h, { minArea = 0.06, max = 6 } = {}) {
  const k = Math.min(1, MAXD / Math.max(w, h)), W = Math.max(8, Math.round(w * k)), H = Math.max(8, Math.round(h * k));
  // grey, box-averaged down to at most 360 px
  const g = new Float32Array(W * H), sx = w / W, sy = h / H;
  for (let y = 0; y < H; y++) { const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy)); for (let x = 0; x < W; x++) { const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx)); let s = 0, n = 0; for (let yy = y0; yy < y1; yy += 1 + (sy > 3)) for (let xx = x0; xx < x1; xx += 1 + (sx > 3)) { const i = (yy * w + xx) * 4; s += rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114; n++; } g[y * W + x] = s / n; } }
  // blur 5x5 binomial, separable
  const b = new Float32Array(W * H), t = new Float32Array(W * H), K = [1, 4, 6, 4, 1];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let i = -2; i <= 2; i++) s += g[y * W + Math.min(W - 1, Math.max(0, x + i))] * K[i + 2]; t[y * W + x] = s / 16; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let i = -2; i <= 2; i++) s += t[Math.min(H - 1, Math.max(0, y + i)) * W + x] * K[i + 2]; b[y * W + x] = s / 16; }
  // gradients (Sobel) and thin edges (non-maximum suppression)
  const mag = new Float32Array(W * H), ang = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, gx = b[i - W + 1] + 2 * b[i + 1] + b[i + W + 1] - b[i - W - 1] - 2 * b[i - 1] - b[i + W - 1], gy = b[i + W - 1] + 2 * b[i + W] + b[i + W + 1] - b[i - W - 1] - 2 * b[i - W] - b[i - W + 1];
    mag[i] = Math.hypot(gx, gy); ang[i] = Math.atan2(gy, gx);
  }
  const edge = new Uint8Array(W * H), pts = []; let sum = 0, cnt = 0;
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const i = y * W + x, m = mag[i]; if (m < 8) continue;
    const a = ((ang[i] % Math.PI) + Math.PI) % Math.PI, d = a < Math.PI / 8 || a >= 7 * Math.PI / 8 ? 1 : a < 3 * Math.PI / 8 ? W + 1 : a < 5 * Math.PI / 8 ? W : W - 1;
    if (m >= mag[i + d] && m > mag[i - d]) { pts.push(i); sum += m; cnt++; }
  }
  const thr = Math.max(16, cnt ? (sum / cnt) * 0.35 : 0);
  const e = pts.filter(i => mag[i] >= thr); for (const i of e) edge[i] = 1;
  // Hough lines, each edge pixel voting only near its own gradient direction
  const NT = 180, D = Math.ceil(Math.hypot(W, H)), NR = 2 * D + 1, acc = new Float32Array(NT * NR), CS = [], SN = [];
  for (let q = 0; q < NT; q++) { CS.push(Math.cos(q * Math.PI / NT)); SN.push(Math.sin(q * Math.PI / NT)); }
  for (const i of e) {
    const x = i % W, y = (i / W) | 0; let q0 = Math.round(((ang[i] % Math.PI) + Math.PI) % Math.PI / Math.PI * NT);
    for (let dq = -9; dq <= 9; dq++) { const q = (q0 + dq + NT) % NT; const r = Math.round(x * CS[q] + y * SN[q]) + D; acc[q * NR + r] += 1; }
  }
  const minLen = 0.12 * Math.min(W, H), peaks = [];
  for (let q = 0; q < NT; q++) for (let r = 1; r < NR - 1; r++) {
    const v = acc[q * NR + r]; if (v < minLen) continue; let top = true;
    for (let dq = -3; dq <= 3 && top; dq++) for (let dr = -4; dr <= 4; dr++) { if (!dq && !dr) continue; const qq = (q + dq + NT) % NT, rr = (dq + q < 0 || dq + q >= NT) ? 2 * D - (r + dr) : r + dr; if (rr < 0 || rr >= NR) continue; const u = acc[qq * NR + rr]; if (u > v || (u === v && (dq < 0 || (!dq && dr < 0)))) { top = false; break; } }
    if (top) peaks.push({ th: q * Math.PI / NT, r: r - D, v });
  }
  peaks.sort((a, b) => b.v - a.v); const L = peaks.slice(0, 48);
  // side support: share of points along a side that sit on an edge running the same way
  const support = (p, q) => {
    const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len, want = Math.atan2(ny, nx), N = 48; let hit = 0, tot = 0;
    for (let s = 0; s < N; s++) {
      const f = 0.06 + 0.88 * s / (N - 1), px = p.x + dx * f, py = p.y + dy * f; tot++;
      if (px < 1 || py < 1 || px >= W - 1 || py >= H - 1) continue;
      for (let o = -2; o <= 2; o++) { const xx = Math.round(px + nx * o), yy = Math.round(py + ny * o), i = yy * W + xx; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; if (edge[i]) { let da = Math.abs(ang[i] - want) % Math.PI; da = Math.min(da, Math.PI - da); if (da < 0.35) { hit++; break; } } }
    }
    return hit / tot;
  };
  const meet = (a, c) => { const det = Math.cos(a.th) * Math.sin(c.th) - Math.sin(a.th) * Math.cos(c.th); if (Math.abs(det) < 1e-6) return null; return { x: (a.r * Math.sin(c.th) - c.r * Math.sin(a.th)) / det, y: (Math.cos(a.th) * c.r - Math.cos(c.th) * a.r) / det }; };
  // pairs of near-parallel lines far enough apart
  const pairs = [];
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    let d = Math.abs(L[i].th - L[j].th), r2 = L[j].r; if (d > Math.PI / 2) { d = Math.PI - d; r2 = -r2; }
    if (d < 0.21 && Math.abs(L[i].r - r2) > 0.15 * Math.min(W, H)) pairs.push([L[i], L[j], (L[i].th + (Math.abs(L[i].th - L[j].th) > Math.PI / 2 ? L[j].th + (L[j].th < L[i].th ? Math.PI : -Math.PI) : L[j].th)) / 2]);
  }
  const cands = [], area0 = W * H;
  for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
    let d = Math.abs(pairs[i][2] - pairs[j][2]) % Math.PI; d = Math.min(d, Math.PI - d); if (Math.abs(d - Math.PI / 2) > 0.42) continue;
    const [a1, a2] = pairs[i], [c1, c2] = pairs[j], P = [meet(a1, c1), meet(a1, c2), meet(a2, c2), meet(a2, c1)];
    if (P.some(p => !p || p.x < -0.12 * W || p.y < -0.12 * H || p.x > 1.12 * W || p.y > 1.12 * H)) continue;
    const cx = P.reduce((s, p) => s + p.x, 0) / 4, cy = P.reduce((s, p) => s + p.y, 0) / 4;
    P.sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx));
    let area = 0; for (let k = 0; k < 4; k++) area += P[k].x * P[(k + 1) % 4].y - P[(k + 1) % 4].x * P[k].y; area = Math.abs(area) / 2;
    if (area < minArea * area0) continue;
    const s = [0, 1, 2, 3].map(k => Math.hypot(P[(k + 1) % 4].x - P[k].x, P[(k + 1) % 4].y - P[k].y));
    if (Math.min(s[0], s[2]) / Math.max(s[0], s[2]) < 0.6 || Math.min(s[1], s[3]) / Math.max(s[1], s[3]) < 0.6) continue;
    const ratio = Math.max(s[0] + s[2], s[1] + s[3]) / Math.min(s[0] + s[2], s[1] + s[3]); if (ratio < 1.2 || ratio > 1.72) continue;
    const sup = [0, 1, 2, 3].map(k => support(P[k], P[(k + 1) % 4])); if (Math.min(...sup) < 0.3) continue;
    const mean = sup.reduce((x, y) => x + y, 0) / 4, off = Math.hypot(cx / W - 0.5, cy / H - 0.5);
    cands.push({ P, area, score: mean * (1 - 0.6 * Math.abs(ratio - 1.4)) * (1 - 0.5 * off) });
  }
  if (!cands.length) return [];
  const best = Math.max(...cands.map(c => c.score));
  // the card's own inner borders also look like cards: among the near-best, the biggest outline goes first
  const order = [...cands.filter(c => c.score >= 0.85 * best).sort((a, b) => b.area - a.area), ...cands.filter(c => c.score < 0.85 * best).sort((a, b) => b.score - a.score)];
  const out = [], tol = 0.03 * Math.max(W, H);
  for (const c of order) {
    // corners clockwise from top-left (the corner nearest the picture's top-left)
    let s0 = 0; for (let k = 1; k < 4; k++) if (c.P[k].x + c.P[k].y < c.P[s0].x + c.P[s0].y) s0 = k;
    const P = [0, 1, 2, 3].map(k => c.P[(s0 + k) % 4]);
    if (out.some(o => o.P.every((p, k) => Math.hypot(p.x - P[k].x, p.y - P[k].y) < tol))) continue;
    out.push({ P, score: c.score }); if (out.length >= max) break;
  }
  return out.map(({ P, score }) => { const Q = P.map(p => ({ x: p.x * w / W, y: p.y * h / H })); return { corners: { topLeft: Q[0], topRight: Q[1], bottomRight: Q[2], bottomLeft: Q[3] }, score }; });
}
// the most likely card outline, or null
export const findCard = (rgba, w, h, o) => findCards(rgba, w, h, { ...o, max: 1 })[0] || null;
const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// the ways a card can sit in a found outline: upright or upside down, or on either side when the outline is wider than tall
export function orientations(c) {
  const p = [c.topLeft, c.topRight, c.bottomRight, c.bottomLeft];
  const wide = d(p[0], p[1]) + d(p[3], p[2]) > d(p[0], p[3]) + d(p[1], p[2]);
  return (wide ? [1, 3] : [0, 2]).map(s => ({ topLeft: p[s % 4], topRight: p[(s + 1) % 4], bottomRight: p[(s + 2) % 4], bottomLeft: p[(s + 3) % 4] }));
}
// flatten the card inside corners into an ow x oh picture (perspective fix, bilinear). Returns { data, width, height }.
export function warp(rgba, w, h, c, ow, oh) {
  const src = [c.topLeft, c.topRight, c.bottomRight, c.bottomLeft], dst = [[0, 0], [ow, 0], [ow, oh], [0, oh]];
  // homography from output to input: solve the 8x8 system
  const A = [], B = [];
  for (let i = 0; i < 4; i++) { const [x, y] = dst[i], { x: u, y: v } = src[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v); }
  for (let i = 0; i < 8; i++) { let p = i; for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; [B[i], B[p]] = [B[p], B[i]]; for (let r = 0; r < 8; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let k = i; k < 8; k++) A[r][k] -= f * A[i][k]; B[r] -= f * B[i]; } }
  const m = B.map((b, i) => b / A[i][i]), out = new Uint8ClampedArray(ow * oh * 4);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const X = x + 0.5, Y = y + 0.5, d = m[6] * X + m[7] * Y + 1, u = Math.min(w - 1.001, Math.max(0, (m[0] * X + m[1] * Y + m[2]) / d - 0.5)), v = Math.min(h - 1.001, Math.max(0, (m[3] * X + m[4] * Y + m[5]) / d - 0.5));
    const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, i0 = (y0 * w + x0) * 4, i1 = i0 + w * 4, o = (y * ow + x) * 4;
    for (let k = 0; k < 3; k++) out[o + k] = (rgba[i0 + k] * (1 - fx) + rgba[i0 + 4 + k] * fx) * (1 - fy) + (rgba[i1 + k] * (1 - fx) + rgba[i1 + 4 + k] * fx) * fy;
    out[o + 3] = 255;
  }
  return { data: out, width: ow, height: oh };
}

/* Master Binder scanner: a card picture's fingerprint, and lookup against every card's fingerprint.
   Used by the app (browser) and by scripts/scan-index.mjs (Node), so both sides compute it the same way.
   The fingerprint is the low-frequency colour pattern (DCT) of the whole card and of its illustration,
   which survives blur, glare and odd lighting far better than a text read or an image hash. 186 bytes per card. */
export const W = 126, H = 176;          // every card picture is scaled to this first (63:88)
const ART = [0.08, 0.10, 0.92, 0.55];    // the illustration on a standard card (x0, y0, x1, y1)
const S = 32, Q = 127 / 0.45;            // DCT block size, int8 scale
export const DIM = 2 * ((8 * 8 - 1) + 2 * (4 * 4 - 1)); // 186

// box-filter (area) resize of float RGB, any size to any smaller size
function resize(src, sw, sh, dw, dh, ch = 3) {
  const tmp = new Float32Array(dw * sh * ch), out = new Float32Array(dw * dh * ch);
  const axis = (n, m) => { const k = n / m, w = []; for (let i = 0; i < m; i++) { const a = i * k, b = a + k, r = []; for (let j = Math.floor(a); j < Math.min(n, Math.ceil(b)); j++) { const f = Math.min(b, j + 1) - Math.max(a, j); if (f > 1e-6) r.push(j, f / k); } w.push(r); } return w; };
  const wx = axis(sw, dw), wy = axis(sh, dh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < dw; x++) { const r = wx[x]; for (let c = 0; c < ch; c++) { let v = 0; for (let t = 0; t < r.length; t += 2) v += src[(y * sw + r[t]) * ch + c] * r[t + 1]; tmp[(y * dw + x) * ch + c] = v; } }
  for (let y = 0; y < dh; y++) { const r = wy[y]; for (let x = 0; x < dw; x++) for (let c = 0; c < ch; c++) { let v = 0; for (let t = 0; t < r.length; t += 2) v += tmp[(r[t] * dw + x) * ch + c] * r[t + 1]; out[(y * dw + x) * ch + c] = v; } }
  return out;
}
const COS = (() => { const t = new Float32Array(8 * S); for (let u = 0; u < 8; u++) for (let x = 0; x < S; x++) t[u * S + x] = Math.cos((2 * x + 1) * u * Math.PI / (2 * S)) * (u ? Math.sqrt(2 / S) : Math.sqrt(1 / S)); return t; })();
// top-left n x n of the 2D DCT of one channel of a 32x32 block, without the first (overall brightness) term
function dct(px, c, n) {
  const rows = new Float32Array(S * n);
  for (let y = 0; y < S; y++) for (let v = 0; v < n; v++) { let s = 0; for (let x = 0; x < S; x++) s += px[(y * S + x) * 3 + c] * COS[v * S + x]; rows[y * n + v] = s; }
  const out = [];
  for (let u = 0; u < n; u++) for (let v = 0; v < n; v++) { if (!u && !v) continue; let s = 0; for (let y = 0; y < S; y++) s += rows[y * n + v] * COS[u * S + y]; out.push(s); }
  return out;
}
const zn = (a, w = 1) => { const m = a.reduce((s, v) => s + v, 0) / a.length; let n = 0; for (const v of a) n += (v - m) ** 2; n = Math.sqrt(n) + 1e-6; return a.map(v => (v - m) / n * w); };
function region(img, x0, y0, x1, y1) {
  const cw = x1 - x0, chh = y1 - y0, crop = new Float32Array(cw * chh * 3);
  for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) for (let c = 0; c < 3; c++) crop[(y * cw + x) * 3 + c] = img[((y + y0) * W + x + x0) * 3 + c];
  const px = resize(crop, cw, chh, S, S);
  return [...zn(dct(px, 0, 8)), ...zn(dct(px, 1, 4), 0.6), ...zn(dct(px, 2, 4), 0.6)];
}
// rgba: pixels of a flattened card picture (any size, 63:88), e.g. ImageData.data. Returns Int8Array(DIM).
export function fingerprint(rgba, w, h) {
  const rgb = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) { const r = rgba[j], g = rgba[j + 1], b = rgba[j + 2], Y = 0.299 * r + 0.587 * g + 0.114 * b; rgb[i * 3] = Y; rgb[i * 3 + 1] = (r - Y) * 0.713 + 128; rgb[i * 3 + 2] = (b - Y) * 0.564 + 128; }
  const img = resize(rgb, w, h, W, H);
  const v = zn([...region(img, 0, 0, W, H), ...region(img, Math.trunc(ART[0] * W), Math.trunc(ART[1] * H), Math.trunc(ART[2] * W), Math.trunc(ART[3] * H))]);
  return Int8Array.from(v, x => Math.max(-127, Math.min(127, Math.round(x * Q))));
}
// index: Int8Array of N fingerprints back to back. Returns the k best [{i, score}] (score: cosine, 1 = identical).
export function makeIndex(bytes) {
  const data = new Int8Array(bytes.buffer || bytes, bytes.byteOffset || 0, (bytes.byteLength || bytes.length)), n = data.length / DIM, norm = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let d = 0, o = i * DIM; d < DIM; d++) s += data[o + d] * data[o + d]; norm[i] = Math.sqrt(s) || 1; }
  return { n, data, norm };
}
export function search(index, fp, k = 30) {
  const { n, data, norm } = index; let qn = 0; for (const v of fp) qn += v * v; qn = Math.sqrt(qn) || 1;
  const best = [];
  for (let i = 0; i < n; i++) {
    let s = 0; for (let d = 0, o = i * DIM; d < DIM; d++) s += fp[d] * data[o + d];
    s /= qn * norm[i];
    if (best.length < k || s > best[best.length - 1].score) { best.push({ i, score: s }); best.sort((a, b) => b.score - a.score); if (best.length > k) best.pop(); }
  }
  return best;
}

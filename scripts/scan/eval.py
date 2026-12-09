# Synthetic test of card-art fingerprints: degrade real card pictures like a phone photo, then look them up among all cards.
import json, sys, random, numpy as np, cv2
from PIL import Image
random.seed(1); np.random.seed(1)
D = sys.argv[1]; NQ = int(sys.argv[2]) if len(sys.argv) > 2 else 1000
cards = json.load(open(f'{D}/cards.json'))
W, H = 126, 176  # rectified card size (63:88)
def load(f):
    im = Image.open(f'{D}/img/{f}').convert('RGB'); return cv2.resize(np.asarray(im), (W, H), interpolation=cv2.INTER_AREA)
ART = (0.08, 0.10, 0.92, 0.55)  # x0,y0,x1,y1 of the illustration on a standard card
def crop(im, r): x0, y0, x1, y1 = r; return im[int(y0*H):int(y1*H), int(x0*W):int(x1*W)]
def dct2(g, n): return cv2.dct(np.float32(g))[:n, :n]
def phash(im):
    g = cv2.resize(cv2.cvtColor(im, cv2.COLOR_RGB2GRAY), (32, 32), interpolation=cv2.INTER_AREA)
    d = dct2(g, 8).flatten()[1:]; return (d > np.median(d))
def dhash(im):
    g = cv2.resize(cv2.cvtColor(im, cv2.COLOR_RGB2GRAY), (9, 8), interpolation=cv2.INTER_AREA).astype(np.int16)
    return (g[:, 1:] > g[:, :-1]).flatten()
def zn(v): v = v - v.mean(); return v / (np.linalg.norm(v) + 1e-6)
def dctcol(im, ny=8, nc=4, s=32):
    y = cv2.cvtColor(im, cv2.COLOR_RGB2YCrCb).astype(np.float32)
    y = cv2.resize(y, (s, s), interpolation=cv2.INTER_AREA)
    parts = []
    for ch, n, w in ((0, ny, 1.0), (1, nc, 0.6), (2, nc, 0.6)):
        d = dct2(y[:, :, ch], n).flatten()[1:]; parts.append(zn(d) * w)
    return zn(np.concatenate(parts))
def grid(im, gx=6, gy=8):
    lab = cv2.cvtColor(im, cv2.COLOR_RGB2LAB).astype(np.float32)
    g = cv2.resize(lab, (gx, gy), interpolation=cv2.INTER_AREA)
    return np.concatenate([zn(g[:, :, c].flatten()) * w for c, w in ((0, 1), (1, .6), (2, .6))])
DESC = {
  'phash_full': lambda im: phash(im), 'dhash_full': lambda im: dhash(im), 'phash_art': lambda im: phash(crop(im, ART)),
  'dct_full': lambda im: dctcol(im), 'dct_art': lambda im: dctcol(crop(im, ART)),
  'dct_art12': lambda im: dctcol(crop(im, ART), 12, 5),
  'dct_both': lambda im: zn(np.concatenate([dctcol(im), dctcol(crop(im, ART))])),
  'dct_tiles': lambda im: zn(np.concatenate([dctcol(im), dctcol(crop(im, ART))] + [dctcol(crop(im, (ART[0] + (ART[2]-ART[0])*i/2, ART[1] + (ART[3]-ART[1])*j/2, ART[0] + (ART[2]-ART[0])*(i+1)/2, ART[1] + (ART[3]-ART[1])*(j+1)/2)), 6, 3, 24) * 0.5 for i in (0, 1) for j in (0, 1)])),
  'dct_both_q8': lambda im: np.round(zn(np.concatenate([dctcol(im), dctcol(crop(im, ART))])) * 127 / 0.45).clip(-127, 127).astype(np.float32),
  'dct_both_grid': lambda im: zn(np.concatenate([dctcol(im), dctcol(crop(im, ART)), grid(im) * 0.5])),
}
def degrade(im, hard):
    # the card at a random size in a phone photo, seen through a slightly wrong corner fix
    sc = random.uniform(1.2, 2.6); big = cv2.resize(im, (int(W*sc), int(H*sc)), interpolation=cv2.INTER_CUBIC).astype(np.float32)
    h, w = big.shape[:2]
    if random.random() < 0.35: big = big * 0.88 + 28  # sleeve haze
    if random.random() < (0.75 if hard else 0.5):  # glare
        cx, cy = random.uniform(0.1, 0.9) * w, random.uniform(0.1, 0.9) * h; r = random.uniform(0.08, 0.3 if hard else 0.2) * w
        yy, xx = np.mgrid[0:h, 0:w]; a = np.exp(-(((xx - cx) ** 2) * random.uniform(.3, 1) + (yy - cy) ** 2) / (2 * r * r)) * random.uniform(0.35, 0.9 if hard else 0.7)
        big = big * (1 - a[..., None]) + 255 * a[..., None]
    big = big * np.array([random.uniform(.85, 1.15) for _ in range(3)]) * random.uniform(.65, 1.25)
    m = big.mean(); big = (big - m) * random.uniform(.75, 1.2) + m
    big = 255 * (np.clip(big, 0, 255) / 255) ** random.uniform(.75, 1.35)
    big = big + np.random.normal(0, random.uniform(0, 7), big.shape)
    big = np.clip(big, 0, 255).astype(np.uint8)
    s = random.uniform(0, 1.8) * sc
    if s > .3: big = cv2.GaussianBlur(big, (0, 0), s)
    ok, enc = cv2.imencode('.jpg', big[:, :, ::-1], [cv2.IMWRITE_JPEG_QUALITY, random.randint(40, 85)]); big = cv2.imdecode(enc, 1)[:, :, ::-1]
    j = (0.035 if hard else 0.02)
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]]) + np.float32(np.random.normal(0, j, (4, 2)) * [w, h])
    M = cv2.getPerspectiveTransform(src, np.float32([[0, 0], [W, 0], [W, H], [0, H]]))
    return cv2.warpPerspective(big, M, (W, H), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)
print('loading', len(cards)); imgs = []
for c in cards:
    try: imgs.append(load(c['file']))
    except Exception as e: imgs.append(np.zeros((H, W, 3), np.uint8))
q = random.sample(range(len(cards)), NQ)
for hard in (False, True):
    qi = [degrade(imgs[i], hard) for i in q]
    print(f"\n== {'hard' if hard else 'normal'} photos, {NQ} queries against {len(cards)} cards ==")
    print(f"{'fingerprint':16} top1  top1art top5  top20  bytes")
    for name, f in [(k, DESC[k]) for k in ('dct_both', 'dct_both_q8', 'dct_tiles', 'dct_both_grid')]:
        G = np.array([f(im) for im in imgs]); Q = np.array([f(im) for im in qi])
        nb = G.shape[1] // 8 if G.dtype == bool else G.shape[1]
        order = []
        for k in range(0, len(Q), 50):
            qq = Q[k:k+50]
            dist = (qq[:, None, :] != G[None, :, :]).sum(-1) if G.dtype == bool else -(qq @ G.T)
            order.append(np.argsort(dist, axis=1, kind='stable')[:, :20])
        order = np.concatenate(order)
        t = np.array(q)
        top1 = (order[:, 0] == t).mean(); top5 = (order[:, :5] == t[:, None]).any(1).mean(); top20 = (order == t[:, None]).any(1).mean()
        # same artwork counts (reprints share a picture): the hit's own fingerprint is (near) identical to the true card's
        same = np.array([np.allclose(G[order[k, 0]], G[t[k]], atol=1e-3) if G.dtype != bool else (G[order[k, 0]] == G[t[k]]).all() for k in range(len(t))])
        print(f"{name:16} {top1:.3f} {same.mean():.3f}   {top5:.3f}  {top20:.3f}  {nb}")
# number-of-dupes info
G = np.array([DESC['dct_full'](im) for im in imgs]); Gq = np.round(G * 50).astype(np.int8)
_, cnt = np.unique(Gq, axis=0, return_counts=True); print('\ncards sharing an identical picture with another:', int(cnt[cnt > 1].sum()))

#!/usr/bin/env python3
"""Builds the scanner's picture index: a small fingerprint of every card, so the app can recognise a card by its art.

    pip install numpy pillow urllib3
    python3 scripts/build-scan-index.py          adds cards released since the last run
    python3 scripts/build-scan-index.py --full   starts again from nothing (about 20,000 small downloads)

The scan-index workflow runs this every week and saves what it finds to main.

Writes scan/cards.json (which card each fingerprint belongs to) and scan/cards.bin (mean, basis, fingerprints).
The fingerprint must match fingerprint() in app.js: 16 x 22 averages, each colour compared with its surroundings
so glare and shop lighting cancel out, then squeezed to K numbers.
"""
import io, json, os, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np, urllib3
from PIL import Image

API = 'https://api.tcgdex.net/v2/en/cards'
OUT = Path(__file__).resolve().parent.parent / 'scan'
W, H, K, R, CLIP = 16, 22, 96, 2, 2.0

proxy = os.environ.get('HTTPS_PROXY')
http = urllib3.ProxyManager(proxy, maxsize=16) if proxy else urllib3.PoolManager(maxsize=16)


def fetch(card):
    for wait in (1, 3, 0):
        try:
            r = http.request('GET', card['image'] + '/low.webp', timeout=20, retries=False)
            if r.status == 404:
                return None
            if r.status == 200:
                pic = Image.open(io.BytesIO(r.data)).convert('RGB').resize((W * 2, H * 2), Image.BOX)
                return np.asarray(pic, np.float64).reshape(H, 2, W, 2, 3).mean((1, 3))
        except Exception:
            pass
        time.sleep(wait)
    print('no picture for', card['id'])
    return None


def box(x):
    k = 2 * R + 1
    c = np.pad(np.pad(x, ((0, 0), (R, R), (R, R), (0, 0)), mode='edge').cumsum(1).cumsum(2), ((0, 0), (1, 0), (1, 0), (0, 0)))
    return (c[:, k:, k:] - c[:, :-k, k:] - c[:, k:, :-k] + c[:, :-k, :-k]) / k / k


def features(x):
    m = box(x)
    sd = np.sqrt(np.maximum(box(x * x) - m * m, 0).mean(3, keepdims=True))
    d = np.clip((x - m) / (sd + 8), -CLIP, CLIP).transpose(0, 3, 1, 2).reshape(len(x), -1)
    return d / (np.linalg.norm(d, axis=1, keepdims=True) + 1e-6)


def main():
    full = '--full' in sys.argv or not (OUT / 'cards.json').exists()
    cards = [c for c in http.request('GET', API).json() if '/tcgp/' not in c.get('image', '/tcgp/')]
    rows, dim = [], W * H * 3
    if not full:
        rows = json.loads((OUT / 'cards.json').read_text())['cards']
        raw = (OUT / 'cards.bin').read_bytes()
        mean, basis = np.frombuffer(raw, '<f4', dim), np.frombuffer(raw, '<f4', K * dim, dim * 4).reshape(K, dim)
        marks = np.frombuffer(raw, np.int8, offset=dim * 4 * (K + 1)).reshape(-1, K)
    have = {r[0] for r in rows}
    todo = [c for c in cards if c['id'] not in have]
    with ThreadPoolExecutor(12) as pool:
        pics = list(pool.map(fetch, todo))
    todo, pics = [c for c, p in zip(todo, pics) if p is not None], [p for p in pics if p is not None]
    if not pics:
        return print('Nothing new')
    f = features(np.stack(pics))
    if full:
        mean = f.mean(0).astype('<f4')
        basis = np.linalg.eigh(np.cov((f - mean).T))[1][:, ::-1][:, :K].T.astype('<f4')
        marks = np.zeros((0, K), np.int8)
    e = (f - mean) @ basis.T
    e /= np.linalg.norm(e, axis=1, keepdims=True)
    marks = np.concatenate([marks, np.round(e * 127).astype(np.int8)])
    for c in todo:
        serie, sid, num = c['image'].split('/')[-3:]
        rows.append([c['id'], serie, sid, num, c['name']])
    OUT.mkdir(exist_ok=True)
    (OUT / 'cards.json').write_text(json.dumps({'k': K, 'cards': rows}, ensure_ascii=False, separators=(',', ':')))
    (OUT / 'cards.bin').write_bytes(mean.tobytes() + basis.astype('<f4').tobytes() + marks.tobytes())
    print(f'Added {len(todo)}, {len(rows)} in total')


main()

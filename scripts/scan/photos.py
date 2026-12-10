# Test photos for the scanner: real card pictures placed in fake phone photos (cluttered table, tilt, glare, blur, bad light).
# Writes out/e2e/<n>.jpg and out/e2e/truth.json ([{file, id}]). Usage: python photos.py out/scan 300
import json, sys, random, numpy as np, cv2
random.seed(11); np.random.seed(11)  # not the photos the edge finder was tuned on
D, N = sys.argv[1], int(sys.argv[2])
cards = json.load(open(f'{D}/cards.json')); out = []
import os; os.makedirs('out/e2e', exist_ok=True)
def img(c): return cv2.imread(f"{D}/img/{c['file']}")
def background(w, h):
    kind = random.random()
    if kind < 0.3:  # plain table or mat
        bg = np.full((h, w, 3), [random.randint(20, 230) for _ in range(3)], np.float32) + np.random.normal(0, 8, (h, w, 3))
        bg = cv2.GaussianBlur(bg, (0, 0), 2)
    elif kind < 0.6:  # wood-ish / fabric texture
        n = cv2.resize(np.random.rand(h // 16, w // 4, 3).astype(np.float32), (w, h)) * 120 + np.array([random.randint(40, 140) for _ in range(3)])
        bg = cv2.GaussianBlur(n, (0, 0), 3)
    else:  # other cards lying around, out of focus
        bg = np.full((h, w, 3), random.randint(30, 200), np.float32)
        for _ in range(random.randint(2, 6)):
            o = img(random.choice(cards)); s = random.uniform(1, 2.2); o = cv2.resize(o, None, fx=s, fy=s)
            x, y = random.randint(-o.shape[1] // 2, w - o.shape[1] // 2), random.randint(-o.shape[0] // 2, h - o.shape[0] // 2)
            M = cv2.getRotationMatrix2D((o.shape[1] / 2, o.shape[0] / 2), random.uniform(-40, 40), 1); M[:, 2] += [x, y]
            mask = cv2.warpAffine(np.ones(o.shape[:2], np.float32), M, (w, h)); ow = cv2.warpAffine(o.astype(np.float32), M, (w, h))
            bg = bg * (1 - mask[..., None]) + ow * mask[..., None]
        bg = cv2.GaussianBlur(bg, (0, 0), random.uniform(1, 4))
    return bg
for k, c in enumerate(random.sample(cards, N)):
    w, h = 720, 960; bg = background(w, h)
    card = cv2.resize(img(c), (504, 704), interpolation=cv2.INTER_CUBIC).astype(np.float32)
    ch = random.uniform(0.5, 0.85) * h; cw = ch * 63 / 88; cx, cy = w / 2 + random.uniform(-0.12, 0.12) * w, h / 2 + random.uniform(-0.1, 0.1) * h
    ang = np.radians(random.uniform(-25, 25)); R = np.array([[np.cos(ang), -np.sin(ang)], [np.sin(ang), np.cos(ang)]])
    q = np.array([[-cw / 2, -ch / 2], [cw / 2, -ch / 2], [cw / 2, ch / 2], [-cw / 2, ch / 2]]) @ R.T + [cx, cy]
    t = random.uniform(0, 0.08) * ch  # tilt: top edge further away
    q[0, 0] += t; q[1, 0] -= t; q += np.random.normal(0, 0.012 * ch, q.shape)
    M = cv2.getPerspectiveTransform(np.float32([[0, 0], [504, 0], [504, 704], [0, 704]]), np.float32(q))
    mask = cv2.warpPerspective(np.ones((704, 504), np.float32), M, (w, h)); cw_ = cv2.warpPerspective(card, M, (w, h))
    if random.random() < 0.3: cw_ = cw_ * 0.88 + 28  # sleeve
    ph = bg * (1 - mask[..., None]) + cw_ * mask[..., None]
    if random.random() < 0.5:  # glare
        gx, gy, r = random.uniform(.2, .8) * w, random.uniform(.2, .8) * h, random.uniform(.05, .2) * w
        yy, xx = np.mgrid[0:h, 0:w]; a = np.exp(-((xx - gx) ** 2 * random.uniform(.3, 1) + (yy - gy) ** 2) / (2 * r * r)) * random.uniform(.3, .8)
        ph = ph * (1 - a[..., None]) + 255 * a[..., None]
    ph = ph * np.array([random.uniform(.85, 1.15) for _ in range(3)]) * random.uniform(.7, 1.2)
    ph = ph + np.random.normal(0, random.uniform(1, 6), ph.shape)
    ph = np.clip(ph, 0, 255).astype(np.uint8)
    if random.random() < 0.6: ph = cv2.GaussianBlur(ph, (0, 0), random.uniform(0.5, 2.0))
    f = f'{k}.jpg'; cv2.imwrite(f'out/e2e/{f}', ph, [cv2.IMWRITE_JPEG_QUALITY, random.randint(60, 88)])
    out.append({'file': f, 'id': c['id'], 'corners': q.tolist()})
json.dump(out, open('out/e2e/truth.json', 'w'))
print(N, 'test photos')

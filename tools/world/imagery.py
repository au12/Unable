"""Grades the aerial photos into one winter afternoon and packs them as terrain tiles.

Sources: New York State's 2008 orthophotos, New Jersey's 2007 set, and USGS where neither reaches.
They were flown in spring under a high sun. Each pixel is sorted into street, roof, park or other,
given the inch of snow that fell that morning, and lit again by the real sun, sky and shadows.
"""
import json, os, pickle, struct, sys, time
from multiprocessing import Pool

import cv2, numpy as np, shapely
from shapely.strtree import STRtree

import rasters as R
from frame import *

N, G = 512, 8
T = tiles()
NJ = np.array([(40.40, -74.25), (40.63, -74.16), (40.645, -74.07), (40.66, -74.045), (40.70, -74.025), (40.76, -74.012), (40.80, -73.985), (40.85, -73.957), (40.90, -73.925), (40.99, -73.90), (41.2, -73.88)])
SUN_C = np.array([1.0, 0.80, 0.56], np.float32)
SKY_C = np.array([0.60, 0.74, 1.0], np.float32)
SNOW = np.array([0.80, 0.83, 0.87], np.float32)
# Mean and spread of land brightness in each source, matched to one target.
STATS = {"2008": (0.46, 0.20), "nj": (0.33, 0.15), "usgs": (0.36, 0.17)}
WATER = np.array([0.075, 0.105, 0.115], np.float32)

_r = {}


def ras(name):
    if name not in _r:
        _r[name] = np.load(out(name + ".npy"), mmap_mode="r")
    return _r[name]


def grid(cx, cy, S, n=N, g=G):
    p = S / (n - 2 * g)
    i = np.arange(n)
    x = cx - S / 2 + (i + 0.5 - g) * p
    y = cy + S / 2 - (i + 0.5 - g) * p
    return np.meshgrid(x, y)


def look(name, x, y, S, fallback):
    """Area-averaged sample of a three-meter raster."""
    a = ras(name)
    c, r = R.rc(x, y)
    c0, c1, r0, r1 = int(np.floor(c.min())) - 4, int(np.ceil(c.max())) + 5, int(np.floor(r.min())) - 4, int(np.ceil(r.max())) + 5
    if c0 >= a.shape[1] or r0 >= a.shape[0] or c1 <= 0 or r1 <= 0:
        return np.full(x.shape, fallback, np.float32)
    C0, C1, R0, R1 = max(c0, 0), min(c1, a.shape[1]), max(r0, 0), min(r1, a.shape[0])
    b = np.array(a[R0:R1, C0:C1], np.float32)
    b = cv2.copyMakeBorder(b, R0 - r0, r1 - R1, C0 - c0, c1 - C1, cv2.BORDER_CONSTANT, value=fallback)
    k = S / (N - 2 * G) / R.RES
    if k > 1.5:
        b = cv2.blur(b, (int(round(k)) | 1,) * 2)
    return cv2.remap(b, (c - c0).astype(np.float32), (r - r0).astype(np.float32), cv2.INTER_LINEAR)


def photo(i, name, x, y):
    im = cv2.imread(src(f"raw/{i}_{name}.jpg"))
    im = cv2.cvtColor(im, cv2.COLOR_BGR2RGB)
    cx, cy, S = T[i]
    m = S / (N - 2 * G) * (G + 6)
    a = merc(*ll(cx - S / 2 - m, cy - S / 2 - m))
    b = merc(*ll(cx + S / 2 + m, cy + S / 2 + m))
    mx, my = merc(*ll(x, y))
    u = (mx - a[0]) / (b[0] - a[0]) * im.shape[1] - 0.5
    v = (b[1] - my) / (b[1] - a[1]) * im.shape[0] - 0.5
    bad = cv2.dilate((im.min(2) >= 251).astype(np.uint8), None)
    bad = cv2.morphologyEx(bad, cv2.MORPH_OPEN, np.ones((9, 9), np.uint8))
    u, v = u.astype(np.float32), v.astype(np.float32)
    return cv2.remap(im, u, v, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32) / 255, cv2.remap(bad, u, v, cv2.INTER_NEAREST) > 0


def luma(a):
    return a[..., 0] * 0.3 + a[..., 1] * 0.59 + a[..., 2] * 0.11


def norm(a, name):
    """Bring a source to a common brightness and contrast, and take most of its color out."""
    m, s = STATS[name]
    L = luma(a)
    k = 0.42 + (L - m) / s * 0.17
    k = np.where(k < 0.42, 0.42 - (0.42 - k) * 0.75, k)  # the photo's own shadows, softened
    k = np.clip(k, 0.05, 1.0)
    c = a / np.maximum(L, 0.03)[..., None]
    return k, c


_w = {}


def water_mask(cx, cy, S, n, margin):
    """Water as a sharp mask with a margin around the tile, for distances to shore."""
    if not _w:
        d = pickle.load(open(out("water.pkl"), "rb"))
        parts = shapely.get_parts(d["water"])
        _w["g"] = parts
        _w["t"] = STRtree(parts)
        br = [g for name, g in d["bridges"] if "George Washington" not in name]
        _w["b"] = np.array(br, dtype=object)
        _w["bt"] = STRtree(br)
    p = S / n
    half = S / 2 + margin * p
    box = shapely.box(cx - half, cy - half, cx + half, cy + half)
    m = np.zeros((n + 2 * margin,) * 2, np.uint8)

    def draw(geom, v):
        for rings in R.poly_rings(geom):
            pts = [np.round(np.c_[(r[:, 0] - cx + half) / p - 0.5, (cy + half - r[:, 1]) / p - 0.5] * 16).astype(np.int32) for r in map(np.asarray, rings)]
            cv2.fillPoly(m, pts, v, cv2.LINE_8, 4)

    for k in _w["t"].query(box):
        g = shapely.intersection(_w["g"][k], box) if _w["g"][k].area > 1e6 else _w["g"][k]
        draw(g, 255)
    for k in _w["bt"].query(box):
        draw(_w["b"][k], 0)
    return m


def sdf(cx, cy, S):
    """Signed distance to the shore for a 128-pixel tile (with one texel of margin), as bytes. Water is positive."""
    n, k = 126, 4
    m = water_mask(cx, cy, S, n * k, 16 * k)
    d = cv2.distanceTransform((m > 0).astype(np.uint8), cv2.DIST_L2, 5) - cv2.distanceTransform((m == 0).astype(np.uint8), cv2.DIST_L2, 5)
    # Sample at texel centers: texel j covers k fine pixels, and the first texel sits outside the tile.
    o = 16 * k - k
    d = cv2.blur(d.astype(np.float32), (2, 2), anchor=(0, 0))
    j = o + np.arange(128) * k + k // 2 - 1
    d = d[np.ix_(j, j)].astype(np.float32) / k  # in texels
    d = np.clip(d, -20, 20)
    return np.clip(np.round(127.5 + d / 10 * 127.5), 0, 255).astype(np.uint8)


LOWX, LOWP = 25600.0, 100.0


def evenness():
    """Average land brightness over a kilometer or two, for the whole world at once."""
    n = int(2 * LOWX / LOWP)
    v, w = np.zeros((n, n), np.float32), np.zeros((n, n), np.float32)
    for i in np.argsort(-T[:, 2]):
        k, land = grade(i, None, True)
        cx, cy, S = T[i]
        m = max(1, int(round(S / LOWP)))
        a, b = int(round((cx - S / 2 + LOWX) / LOWP)), int(round((LOWX - cy - S / 2) / LOWP))
        for arr, val in ((v, k * land), (w, land)):
            t = cv2.resize(val[G:-G, G:-G].astype(np.float32), (m, m), interpolation=cv2.INTER_AREA)
            x0, y0, x1, y1 = max(a, 0), max(b, 0), min(a + m, n), min(b + m, n)
            if x1 > x0 and y1 > y0:
                arr[y0:y1, x0:x1] = t[y0 - b : y1 - b, x0 - a : x1 - a]
    v, w = cv2.GaussianBlur(v, (0, 0), 11), cv2.GaussianBlur(w, (0, 0), 11)
    return np.where(w > 0.02, v / np.maximum(w, 0.02), 0.42).astype(np.float32)


GRASS = np.array([0.20, 0.165, 0.105], np.float32)  # dormant
_lattice = np.random.default_rng(15).random((256, 256), dtype=np.float32)
_lattice = cv2.GaussianBlur(_lattice, (0, 0), 0.6) * 1.6 - 0.3


def drift(x, y, size):
    """Smooth noise from 0 to 1, lumps of about `size` meters."""
    f = lambda v: np.mod(v / size, 255).astype(np.float32)
    return cv2.remap(_lattice, f(x + 0.31 * y), f(y - 0.31 * x), cv2.INTER_LINEAR)


def treeshade():
    """Shadows of the trees in public/world/trees.bin, three meters a pixel."""
    raw = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/world/trees.bin"), "rb").read()
    n = struct.unpack("<I", raw[4:8])[0]
    m = np.zeros((R.H, R.W), np.uint8)
    at = 8 + n * 4
    for q in range(n):
        cx, cy, c = struct.unpack("<bbH", raw[8 + q * 4 : 12 + q * 4])
        t = np.frombuffer(raw, np.uint8, c * 3, at).reshape(-1, 3).astype(np.float32)
        at += c * 3
        for x, y in np.c_[cx * 1024 + t[:, 0] * 4 + 2, cy * 1024 + t[:, 1] * 4 + 2]:
            ends = [R.rc(x - SUN[0] / SUN[2] * h, y - SUN[1] / SUN[2] * h) for h in (0, 6, 12.5)]
            p = [tuple(int(round(float(v) * 16)) for v in e) for e in ends]
            cv2.line(m, p[0], p[1], 110, 1, cv2.LINE_AA, 4)
            cv2.line(m, p[1], p[2], 210, 2, cv2.LINE_AA, 4)
    np.save(out("treeshade.npy"), m)


def grade(i, low=None, raw=False):
    cx, cy, S = T[i]
    x, y = grid(cx, cy, S)
    px = S / (N - 2 * G)
    ims = {n: photo(i, n, x, y) for n in ("2008", "nj", "usgs")}
    lat, lon = ll(x, y)
    nj = lon < np.interp(lat, NJ[:, 0], NJ[:, 1])
    pick = np.where(nj, 1, 0)
    pick = np.where((pick == 1) & ims["nj"][1], 0, pick)
    pick = np.where((pick == 0) & ims["2008"][1], np.where(ims["nj"][1], 2, 1), pick)
    ks, cs = zip(*(norm(ims[n][0], n) for n in ("2008", "nj", "usgs")))
    w = [cv2.GaussianBlur((pick == j).astype(np.float32), (0, 0), 2) for j in range(3)]
    k = sum(a * b for a, b in zip(ks, w))
    c = sum(a * b[..., None] for a, b in zip(cs, w))
    if low is not None:
        # Even out the slow drifts between flights, seasons and counties.
        k = np.clip(k - 0.8 * (cv2.remap(low, ((x + LOWX) / LOWP - 0.5).astype(np.float32), ((LOWX - y) / LOWP - 0.5).astype(np.float32), cv2.INTER_LINEAR) - 0.42), 0.04, 1)
    detail = k - cv2.GaussianBlur(k, (0, 0), 6)

    if raw:
        n = N - 2 * G
        return k, 1 - (water_mask(cx, cy, S, n, G) > 0).astype(np.float32)
    roof = look("bmask", x, y, S, 0) / 255
    road = look("road", x, y, S, 0) / 255
    park = look("park", x, y, S, 0) / 255
    ground, top = look("ground", x, y, S, 0), look("top", x, y, S, 0)
    shade, sky = look("shadow", x, y, S, -999), look("sky", x, y, S, 255) / 255
    lit = np.clip((top - shade) / 3 + 0.5, 0, 1)
    # Bare trees let most of the sun through, but at twelve degrees each one draws a line five times its height.
    if S <= 1536:
        lit = lit * (1 - 0.55 * look("treeshade", x, y, S, 0) / 255)
    # Beyond the corridor no buildings were rasterized. Fade to what a town averages out to.
    inside = np.minimum(np.minimum(x - R.X0, R.X0 + R.W * R.RES - x), np.minimum(R.Y1 - y, y - R.Y1 + R.H * R.RES))
    inside = np.clip(inside / 2500, 0, 1)
    lit = lit * inside + 0.58 * (1 - inside)
    sky = sky * inside + 0.82 * (1 - inside)

    # Greens and spring browns are plants: under snow in January.
    green = np.clip((c[..., 1] - np.maximum(c[..., 0], c[..., 2]) * 0.98) * 14 + 0.3, 0, 1)
    plant = np.clip(np.maximum(green, park * 0.85), 0, 1) * (1 - roof) * (1 - road)
    far = np.clip((px - 5) / 10, 0, 1)
    plant = plant * (1 - far) + np.clip(green * 0.8, 0, 1) * far
    roof = np.clip(roof, 0, 1)
    pave = np.clip(1 - plant - roof, 0, 1)

    # Color: mostly gray, a hint of the original.
    hue = 1 + (c - 1) * np.array([0.35, 0.18, 0.35], np.float32)
    base = k[..., None] * hue
    wood = np.clip((0.42 - k) * 3.2, 0, 1)  # bare trees stay dark over the snow
    # An inch fell, and by the afternoon the grass was through it again wherever the wind or the sun had been.
    patch = drift(x, y, 61) * 0.5 + drift(x, y, 17) * 0.3 + drift(x, y, 230) * 0.2
    bare = np.clip((patch - 0.40) * 3.4 - detail * 2.2, 0, 1) * 0.85 * (1 - far) + 0.42 * far
    snow_plant = SNOW * (0.86 + detail * 1.3)[..., None] * (1 - 0.62 * wood[..., None]) + np.array([0.10, 0.085, 0.07], np.float32) * 0.62 * wood[..., None]
    snow_plant = snow_plant * (1 - bare[..., None]) + GRASS * (0.75 + 0.9 * k + detail)[..., None] * bare[..., None]
    snow_roof = base * 0.52 + SNOW * 0.32 * (1 + detail * 1.2)[..., None]
    street = base * (0.62 - 0.12 * road)[..., None] * np.array([0.98, 1, 1.04], np.float32)
    alb = street * pave[..., None] + snow_plant * plant[..., None] + snow_roof * roof[..., None]
    # The runways were plowed that morning. Paint them clean.
    alb = np.clip(alb, 0.02, 0.95)

    # Light: a low warm sun on level ground, and a blue sky.
    if S <= 3072:
        gx = cv2.Sobel(ground, cv2.CV_32F, 1, 0, ksize=3) / (8 * px)
        gy = cv2.Sobel(ground, cv2.CV_32F, 0, 1, ksize=3) / (-8 * px)
        nl = np.clip((SUN[2] - gx * SUN[0] - gy * SUN[1]) / np.sqrt(1 + gx * gx + gy * gy), 0, 1)
        nl = nl * (1 - roof) + SUN[2] * roof
    else:
        nl = np.full(k.shape, SUN[2], np.float32)
    light = SUN_C * (nl * lit * 3.6)[..., None] + SKY_C * (0.55 * (0.35 + 0.65 * sky))[..., None]
    rgb = alb * light
    # Water keeps only what is under the surface: its own dark green, and whether the sun reaches it.
    n = N - 2 * G
    wm = water_mask(cx, cy, S, n, G)
    wm = cv2.GaussianBlur(wm, (3, 3), 0).astype(np.float32)[..., None] / 255
    river = WATER * (0.55 + 0.75 * cv2.GaussianBlur(lit, (0, 0), 1.2))[..., None]
    rgb = rgb * (1 - wm) + river * wm
    # Gentle shoulder, then sRGB.
    rgb = rgb / (1 + rgb * 0.18)
    s = np.clip(rgb, 0, 1) ** (1 / 2.2)
    return (s * 255 + 0.5).astype(np.uint8)


if __name__ == "__main__":
    want = [int(a) for a in sys.argv[1:]]
    if want:
        cv2.imwrite(out("preview.jpg"), cv2.cvtColor(np.vstack([np.hstack([grade(i, np.load(out("low.npy"))) for i in want[k : k + 3]]) for k in range(0, len(want), 3)]), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
        sys.exit()

    from PIL import Image
    import io

    def pack(i):
        a = grade(i, LOW)
        b = io.BytesIO()
        Image.fromarray(a).save(b, "WEBP", quality=74, method=5)
        cv2.imwrite(out(f"tile_{i}.png"), cv2.cvtColor(a, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_PNG_COMPRESSION, 1])
        return b.getvalue(), sdf(*T[i])

    t = time.time()
    treeshade()
    LOW = evenness()
    np.save(out("low.npy"), LOW)
    print("evened", round(time.time() - t), flush=True)
    with Pool(2) as p:
        res = p.map(pack, range(len(T)), chunksize=4)
    pickle.dump(res, open(out("tiles.pkl"), "wb"))
    print("tiles", len(res), "MB", round(sum(len(r[0]) for r in res) / 1e6, 2), round(time.time() - t))
    by = {}
    for r, tt in zip(res, T):
        by.setdefault(tt[2], []).append(len(r[0]))
    print({k: (len(v), round(np.mean(v) / 1e3)) for k, v in by.items()})
    shore = np.zeros((14 * 128, 14 * 128), np.uint8)
    for i, r in enumerate(res):
        shore[(i // 14) * 128 : (i // 14 + 1) * 128, (i % 14) * 128 : (i % 14 + 1) * 128] = r[1]
    cv2.imwrite(out("shore.png"), shore)
    b = io.BytesIO()
    Image.fromarray(shore).save(b, "WEBP", lossless=True, method=6)
    print("shore", len(b.getvalue()))
    b = io.BytesIO()
    Image.fromarray(shore).save(b, "WEBP", quality=90, method=6)
    print("shore q90", len(b.getvalue()))
    # One picture of the whole world, to check that the pieces meet.
    ext = 26000
    big = np.zeros((2080, 2080, 3), np.uint8)
    for i in np.argsort(-T[:, 2]):
        cx, cy, S = T[i]
        im = cv2.imread(out(f"tile_{i}.png"))[G:-G, G:-G]
        k = 2080 / (2 * ext)
        w = int(np.ceil(S * k))
        xx, yy = int(round((cx - S / 2 + ext) * k)), int(round((ext - cy - S / 2) * k))
        im = cv2.resize(im, (w, w), interpolation=cv2.INTER_AREA)
        x0, y0 = max(xx, 0), max(yy, 0)
        x1, y1 = min(xx + w, 2080), min(yy + w, 2080)
        if x1 > x0 and y1 > y0:
            big[y0:y1, x0:x1] = im[y0 - yy : y1 - yy, x0 - xx : x1 - xx]
    cv2.imwrite(out("world.jpg"), big, [cv2.IMWRITE_JPEG_QUALITY, 88])

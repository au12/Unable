"""Three-meter rasters of the river corridor: ground, rooftops, shadows and open sky.

The low afternoon sun is worked out here once, for the real buildings and the real cliffs, and
baked into the pictures and the walls. The phone never computes a shadow.
"""
import pickle, time

import cv2, numpy as np, shapely

from frame import *

RES = 3.0
X0, Y1 = -10000.0, 10000.0
W, H = 6667, 8000


def rc(x, y):
    """Local meters to fractional column and row."""
    return (np.asarray(x) - X0) / RES - 0.5, (Y1 - np.asarray(y)) / RES - 0.5


def fill(img, rings, value, shift=4):
    k = 1 << shift
    pts = []
    for r in rings:
        a = np.asarray(r)
        c, q = rc(a[:, 0], a[:, 1])
        pts.append(np.round(np.c_[c, q] * k).astype(np.int32))
    cv2.fillPoly(img, pts, value, lineType=cv2.LINE_8, shift=shift)


def poly_rings(g):
    for p in [g] if g.geom_type == "Polygon" else getattr(g, "geoms", []):
        if p.geom_type == "Polygon" and not p.is_empty:
            yield [np.asarray(p.exterior.coords)] + [np.asarray(r.coords) for r in p.interiors]


def sample(img, x, y):
    c, r = rc(x, y)
    c, r = np.atleast_1d(c).astype(np.float32), np.atleast_1d(r).astype(np.float32)
    n = len(c)
    # remap wants fewer than 32767 rows and columns.
    pad = -n % 4096
    c, r = np.pad(c, (0, pad), mode="edge").reshape(-1, 4096), np.pad(r, (0, pad), mode="edge").reshape(-1, 4096)
    return cv2.remap(img, c, r, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).ravel()[:n]


def sweep(top):
    """How high the shadow stands above every point, by walking away from the sun one column at a time."""
    sx, sy = np.sin(SUN_AZ), np.cos(SUN_AZ)
    t = top.T.copy()  # columns become rows, west first
    s = np.full_like(t, -1e3)
    dr = -sy / -sx  # rows (southward) to move per column toward the sun (west)
    step = RES * np.hypot(1, dr) * np.tan(SUN_EL)
    f = dr - np.floor(dr)
    k = int(np.floor(dr))
    for i in range(1, t.shape[0]):
        m = np.maximum(t[i - 1], s[i - 1])
        a = np.empty_like(m)
        # Row index grows southward, and the sun is to the southwest.
        a[: len(m) - k - 1] = m[k : len(m) - 1] * (1 - f) + m[k + 1 :] * f
        a[len(m) - k - 1 :] = -1e3
        s[i] = a - step
    return s.T


def main():
    t = time.time()
    dem = np.load(src("dem_c.npy")).astype(np.float32)
    dem = np.nan_to_num(dem, nan=0)
    c, r = np.meshgrid(np.arange(W), np.arange(H))
    x = X0 + (c + 0.5) * RES
    y = Y1 - (r + 0.5) * RES
    g = cv2.remap(dem, ((x + 10000) / 10).astype(np.float32), ((10000 - y) / 10).astype(np.float32), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    g = level_runways(g, x, y)
    del c, r, x, y
    wt = pickle.load(open(out("water.pkl"), "rb"))
    box = shapely.box(X0, Y1 - H * RES, X0 + W * RES, Y1)
    water = np.zeros((H, W), np.uint8)
    for rings in poly_rings(shapely.intersection(wt["water"], box)):
        fill(water, rings, 255)
    # The ground stands at least a seawall above the river.
    g = np.where((water > 0) & (g < 3.75), 0, np.maximum(g, 1.6)).astype(np.float32)
    print("ground", round(time.time() - t), flush=True)

    prisms = []
    for b in pickle.load(open(out("nyc_prisms.pkl"), "rb")):
        for lo, hi, ps in b[3]:
            for p in ps:
                prisms.append((hi, p))
    for b in pickle.load(open(out("nj_prisms.pkl"), "rb")):
        for lo, h, ps in b[3]:
            for p in ps:
                a = np.asarray(p[0])
                prisms.append((float(sample(g, a[:, 0], a[:, 1]).min()) + h, p))
    prisms.sort(key=lambda q: q[0])
    top = g.copy()
    mask = np.zeros((H, W), np.uint8)
    for z, p in prisms:
        a = np.asarray(p[0])
        if a[:, 0].min() < X0 or a[:, 0].max() > X0 + W * RES or a[:, 1].max() > Y1 or a[:, 1].min() < Y1 - H * RES:
            continue
        rings = [p[0]] + p[1]
        fill(top, rings, float(z))
        fill(mask, rings, 255)
    print("rooftops", len(prisms), round(time.time() - t), flush=True)
    sh = sweep(top)
    print("shadows", round(time.time() - t), flush=True)
    # Open sky: how much the surroundings stand above a point, near and far.
    up = np.minimum(top - g, 60)
    ao = np.zeros_like(up)
    for size, w in ((15, 0.5), (45, 0.5)):
        ao += w * cv2.blur(up, (size, size)) / (size * RES * 0.5)
    ao = np.exp(-1.1 * ao)
    np.save(out("ground.npy"), g)
    np.save(out("top.npy"), top)
    np.save(out("shadow.npy"), sh.astype(np.float32))
    np.save(out("sky.npy"), (ao * 255).astype(np.uint8))
    np.save(out("bmask.npy"), mask)
    np.save(out("wmask.npy"), water)
    lit = np.clip((top - sh) / 3 + 0.5, 0, 1)
    v = cv2.resize((lit * 200 * ao + 40).astype(np.uint8), (W // 5, H // 5), interpolation=cv2.INTER_AREA)
    v = cv2.cvtColor(v, cv2.COLOR_GRAY2BGR)
    w2 = cv2.resize(water, (W // 5, H // 5), interpolation=cv2.INTER_AREA)
    v[..., 0] = np.maximum(v[..., 0], w2 // 2)
    cv2.imwrite(out("rasters.jpg"), v)
    print("done", round(time.time() - t))


if __name__ == "__main__":
    main()

"""Turns the ground and the buildings into the smallest pack a phone can unfold quickly.

public/world/world.bin   terrain triangles, building prisms, piers, seawalls and a solid-height map
public/world/tiles.bin   the shoreline picture and 196 terrain pictures, nearest to the runway first
"""
import collections, io, json, pickle, struct, sys, time

import cv2, mapbox_earcut as earcut, numpy as np, shapely, shapely.prepared
from PIL import Image
from scipy.spatial import cKDTree
from shapely.geometry import Polygon

import imagery as I
import rasters as R
from frame import *

HERE = os.path.dirname(os.path.abspath(__file__))
DEST = os.path.join(HERE, "../../public/world")
T = tiles()
P = path()
KD = cKDTree(P)
ground, shadow = np.load(out("ground.npy")), np.load(out("shadow.npy"))
b16 = dict(join_style="mitre", mitre_limit=3)


def heights(x, y):
    """Ground height anywhere: the fine raster inside the corridor, 40 m data outside."""
    if not hasattr(heights, "w"):
        d = np.nan_to_num(np.load(src("dem_w.npy")).astype(np.float32))
        heights.w = d
    n = heights.w.shape[0]
    c = ((x - 1024 + 25000) / 40).astype(np.float32)
    r = ((-1024 + 25000 - y) / 40).astype(np.float32)
    far = cv2.remap(heights.w, c, r, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    cc, rr = R.rc(x, y)
    inside = (cc > 1) & (cc < R.W - 2) & (rr > 1) & (rr < R.H - 2)
    near = cv2.remap(ground, cc.astype(np.float32), rr.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return np.where(inside, near, far), inside


def bare(x, y):
    """The elevation data as it came, water surfaces included."""
    if not hasattr(bare, "c"):
        bare.c = np.nan_to_num(np.load(src("dem_c.npy")).astype(np.float32))
    heights(x[:1, :1], y[:1, :1])
    far = cv2.remap(heights.w, ((x - 1024 + 25000) / 40).astype(np.float32), ((-1024 + 25000 - y) / 40).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    c, r = ((x + 10000) / 10).astype(np.float32), ((10000 - y) / 10).astype(np.float32)
    near = cv2.remap(bare.c, c, r, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return np.where((np.abs(x) < 9990) & (y < 9990) & (y > -13990), near, far)


# ---- terrain -------------------------------------------------------------------------------

def rtin(h, err):
    """Right-triangulated irregular network: as few triangles as keep the ground within err."""
    n = h.shape[0]
    size = n - 1
    ntri = size * size * 2 - 2
    nparent = ntri - size * size
    if not hasattr(rtin, "c") or rtin.n != n:
        c = np.zeros((ntri, 4), np.int32)
        for i in range(ntri):
            k = i + 2
            ax = ay = bx = by = cx = cy = 0
            if k & 1:
                bx = by = cx = size
            else:
                ax = ay = cy = size
            k >>= 1
            while k > 1:
                mx, my = (ax + bx) >> 1, (ay + by) >> 1
                if k & 1:
                    bx, by, ax, ay = ax, ay, cx, cy
                else:
                    ax, ay, bx, by = bx, by, cx, cy
                cx, cy = mx, my
                k >>= 1
            c[i] = ax, ay, bx, by
        rtin.c, rtin.n = c, n
    c = rtin.c
    e = np.zeros((n, n), np.float32)
    H = h.tolist()
    E = e.tolist()
    for i in range(ntri - 1, -1, -1):
        ax, ay, bx, by = c[i]
        mx, my = (ax + bx) >> 1, (ay + by) >> 1
        cx, cy = mx + my - ay, my + ax - mx
        v = abs((H[ay][ax] + H[by][bx]) / 2 - H[my][mx])
        v = max(v, E[my][mx])
        if i < nparent:
            v = max(v, E[(ay + cy) >> 1][(ax + cx) >> 1], E[(by + cy) >> 1][(bx + cx) >> 1])
        E[my][mx] = v
    idx, verts, tris = {}, [], []

    def vert(x, y):
        k = y * n + x
        if k not in idx:
            idx[k] = len(verts)
            verts.append((x, y))
        return idx[k]

    def go(ax, ay, bx, by, cx, cy):
        mx, my = (ax + bx) >> 1, (ay + by) >> 1
        if abs(ax - cx) + abs(ay - cy) > 1 and E[my][mx] > err:
            go(cx, cy, ax, ay, mx, my)
            go(bx, by, cx, cy, mx, my)
        else:
            tris.append((vert(ax, ay), vert(bx, by), vert(cx, cy)))

    go(0, 0, size, size, size, 0)
    go(size, size, 0, 0, 0, size)
    return np.array(verts), np.array(tris)


def terrain():
    res = []
    for i, (cx, cy, S) in enumerate(T):
        n = 65 if S <= 768 else 129
        a = np.linspace(-S / 2, S / 2, n)
        x, y = np.meshgrid(cx + a, cy - a)
        h, inside = heights(x, y)
        cell = S / (n - 1)
        k = 4
        e = int(np.ceil(90 / cell)) + 1  # look past the edge, so neighbors agree
        w = I.water_mask(cx, cy, S, (n - 1) * k, e * k) > 0
        b = np.linspace(-S / 2 - e * cell, S / 2 + e * cell, n + 2 * e)
        xb, yb = np.meshgrid(cx + b, cy - b)
        low = bare(xb, yb) < 3.2
        w &= np.kron(low, np.ones((k, k), bool))[k // 2 : k // 2 + w.shape[0], k // 2 : k // 2 + w.shape[1]]  # tidal water only
        j = e * k + np.arange(n) * k
        jj = np.minimum(j, w.shape[0] - 1)
        # A cliff must not start in the river: the first strip of land stays low, then it may climb.
        # The same rule in every tile, or their edges would not meet.
        shore = cv2.distanceTransform((~w).astype(np.uint8), cv2.DIST_L2, 5)[np.ix_(jj, jj)] / k * cell if w.any() else np.full((n, n), 1e9)
        cap = 2.2 + np.maximum(shore - 35, 0) * 2.4
        # Tidal water is level zero. Lakes and reservoirs keep their own height.
        h = np.where(w[np.ix_(jj, jj)], 0, np.minimum(np.maximum(h, 1.6), cap)).astype(np.float32)
        d = KD.query([cx, cy, 200])[0]
        err = {768: 1.2, 1536: 2.6, 3072: 6, 6144: 14, 12288: 30}[int(S)]
        v, t = rtin(h, err)
        res.append((v, np.clip(np.round(h[v[:, 1], v[:, 0]] * 10), -30000, 30000).astype(int), t))
    return res


# ---- buildings -----------------------------------------------------------------------------

BRICK, STONE, GLASS, SLAB, SHED, DECK, METAL, WALL = range(8)

# The faces people know by sight, by the city's building number. The dice made the Empire State Building brown brick.
FACE = {
    1015862: STONE, 1036156: STONE, 1076262: STONE, 1034199: STONE,  # Empire State, Chrysler, 30 Rockefeller Plaza, 500 Fifth Avenue
    1088643: GLASS, 1087268: GLASS, 1085682: GLASS, 1026318: GLASS,  # the W 42nd Street twin without a year, Bank of America, 4 Times Square, Time Warner
    1014387: GLASS, 1086510: GLASS, 1087239: GLASS, 1076203: BRICK,  # 1 Penn Plaza, 7 World Trade Center, 200 West Street, Worldwide Plaza
}


def style(year, h, area, seed, nj):
    r = seed % 100
    if h > 60 and year >= 1958 or (nj and h > 55):
        return GLASS if r < 62 else SLAB
    if h < 14 and area > 3500:
        return SHED
    if year >= 1946 and h > 24:
        return SLAB if r < 70 else BRICK
    if h > 45:
        return STONE if r < 65 else BRICK
    return BRICK if r < 68 else STONE


def prisms():
    global PIERS
    PIERS = shapely.prepared.prep(shapely.union_all([g.buffer(3) for g in shapely.get_parts(pickle.load(open(out("water.pkl"), "rb"))["piers"])]))
    years = {int(k): v for k, v in json.load(open(src("years.json"))).items()}
    full, small = [], collections.defaultdict(list)
    for nj, name in ((False, "nyc_prisms.pkl"), (True, "nj_prisms.pkl")):
        for bin_, base, d, levels in pickle.load(open(out(name), "rb")):
            f = levels[0][2][0][0]
            fx, fy = np.mean(f, axis=0)
            if base is None:
                a = np.asarray(f)
                base = float(R.sample(ground, a[:, 0], a[:, 1]).min())
            seed = (bin_ * 2654435761) >> 7 & 0xFFFF
            hi_all = [(base + l[1]) if l[0] is None else l[1] for l in levels]
            H = hi_all[-1] - base
            area = sum(Polygon(*p).area for p in levels[0][2])
            st = FACE.get(bin_, style(years.get(bin_, 1925), H, area, seed, nj))
            if PIERS.contains(shapely.Point(fx, fy)):
                st = SHED
            for k, (lo, hi, ps) in enumerate(levels):
                lo = base if lo is None or k == 0 else lo
                hi = hi_all[k]
                for p in ps:
                    if k == 0 and len(levels) == 1 and H < 19 and d > 420:
                        small[(int(fx // 220), int(fy // 220), int((hi - base) // 3.2), st)].append((Polygon(*p), lo, hi, seed, d))
                    else:
                        full.append((p[0], p[1], lo, hi, base, st, seed, k > 0))
    n0 = sum(map(len, small.values()))
    merged = 0
    for (gx, gy, hb, st), L in small.items():
        d = min(l[4] for l in L)
        # Rows of houses become one block once the gaps between them are a pixel or two wide.
        w = float(np.clip(0.0024 * d, 0.9, 3.2))
        g = shapely.union_all([l[0].buffer(w, **b16) for l in L]).buffer(-w, **b16).simplify(max(0.7, 0.0013 * d))
        polys = [q for q in ([g] if g.geom_type == "Polygon" else getattr(g, "geoms", [])) if q.geom_type == "Polygon" and q.area > 20]
        c = np.array([l[0].representative_point().coords[0] for l in L])
        for q in polys:
            m = shapely.contains_xy(q.buffer(0.5), c[:, 0], c[:, 1])
            if not m.any():
                m[:] = True
            w = np.array([l[0].area for l in L])[m]
            hi, lo = np.average(np.array([l[2] for l in L])[m], weights=w), min(np.array([l[1] for l in L])[m])
            full.append((np.asarray(q.exterior.coords)[:-1], [np.asarray(r.coords)[:-1] for r in q.interiors if Polygon(r).area > 90], lo, hi, lo, st, L[0][3], False))
            merged += 1
    print("prisms", len(full), "of which merged", merged, "from", n0, flush=True)
    return full


def orient(r, ccw=True):
    r = np.asarray(r, float)
    a = np.dot(r[:, 0], np.roll(r[:, 1], -1)) - np.dot(r[:, 1], np.roll(r[:, 0], -1))
    return r if (a > 0) == ccw else r[::-1]


def extras():
    """Piers as decks, and bulkheads where the land meets the river."""
    w = pickle.load(open(out("water.pkl"), "rb"))
    line = shapely.LineString(P[::20, :2])
    river = line.buffer(2600)
    res = []
    for g in shapely.get_parts(w["piers"]):
        if g.geom_type != "Polygon" or g.area < 120 or not river.intersects(g):
            continue
        g = g.simplify(0.8)
        if g.geom_type != "Polygon" or g.is_empty:
            continue
        res.append((np.asarray(g.exterior.coords)[:-1], [], -1.0, 2.6, -1.0, DECK, 77, False))
    near = line.buffer(1700)
    n = 0
    for g in shapely.get_parts(shapely.intersection(w["water"], near)):
        if g.geom_type != "Polygon" or g.area < 20000:
            continue
        for ring in [g.exterior, *g.interiors]:
            c = np.asarray(shapely.LineString(ring.coords).simplify(1.6).coords)
            if len(c) < 4:
                continue
            # Water polygons run counterclockwise outside and clockwise inside, land is on the right.
            c = np.asarray(orient(c[:-1], ring is g.exterior))
            c = np.vstack([c, c[:1]])
            for k in range(0, len(c) - 1, 24):
                s = c[k : k + 25][::-1]
                m = s.mean(0)
                # Not where the river was cut off by the buffer.
                if abs(shapely.distance(shapely.Point(s[len(s) // 2]), near.boundary)) < 1:
                    continue
                res.append((s, None, -1.0, 2.1, -1.0, WALL, 33, False))
                n += 1
    print("piers", len(res) - n, "bulkhead pieces", n)
    # USS Intrepid was back at Pier 86 since October 2008; the photo was taken while she was away.
    hx, hy = en(40.76475, -74.00015)
    ax = np.array([np.sin(np.radians(299 - 180)), np.cos(np.radians(299 - 180))])  # bow toward the street
    sd = np.array([ax[1], -ax[0]])

    def at(pts):
        return np.array([np.array([hx, hy]) + ax * a + sd * b for a, b in pts])

    hull = [(-128, -10), (-120, -14), (80, -14), (112, -8), (131, 0), (112, 8), (80, 14), (-120, 14), (-128, 10)]
    deck = [(-131, -13), (-60, -25), (40, -24), (60, -16), (128, -13), (133, 0), (128, 13), (60, 15), (-131, 15)]
    isl = [(-12, 15), (22, 15), (22, 22), (-12, 22)]
    top = [(-3, 16), (10, 16), (10, 21), (-3, 21)]
    for pts, lo, hi in ((hull, -1, 15.5), (deck, 14, 18), (isl, 18, 33), (top, 33, 42)):
        res.append((orient(at(pts)), [], lo, hi, -1.0, METAL, 5, lo > 0))
    return res


# ---- packing -------------------------------------------------------------------------------

class Pack:
    def __init__(self):
        self.parts, self.at, self.index = [], 0, {}

    def add(self, name, a):
        a = np.ascontiguousarray(a)
        b = a.tobytes()
        self.index[name] = [self.at, len(a.ravel()), a.dtype.str[1:]]
        b += b"\0" * (-len(b) % 4)
        self.parts.append(b)
        self.at += len(b)


def outside(ring):
    """A point a little outside each corner, where the shade on the wall is read."""
    r = np.asarray(ring, float)
    p, n = np.roll(r, 1, 0), np.roll(r, -1, 0)
    a, b = r - p, n - r
    nrm = lambda v: np.c_[v[:, 1], -v[:, 0]] / np.maximum(np.hypot(v[:, 0], v[:, 1]), 1e-6)[:, None]
    m = nrm(a) + nrm(b)
    m /= np.maximum(np.hypot(m[:, 0], m[:, 1]), 0.3)[:, None]
    return r + m * 4.5


def shade(q):
    """How high the shade reaches at each point, meters above the river."""
    c, k = R.rc(q[:, 0], q[:, 1])
    ok = (c > 1) & (c < R.W - 2) & (k > 1) & (k < R.H - 2)
    return np.where(ok, R.sample(shadow, q[:, 0], q[:, 1]), -999)


def convex(r):
    a = np.roll(r, -1, 0) - r
    b = np.roll(a, -1, 0)
    return bool((a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0] > 0).all())


def planes(a, signed=False):
    """Low bytes, then high bytes: small numbers squeeze better that way."""
    a = np.asarray(a).ravel()
    if signed:
        a = np.where(a < 0, -2 * a - 1, 2 * a)  # zigzag
    a = a.astype(np.uint16)
    return np.concatenate([a & 255, a >> 8]).astype(np.uint8)


def main():
    t0 = time.time()
    os.makedirs(DEST, exist_ok=True)
    pk = Pack()
    ter = terrain()
    print({int(S): (int((T[:, 2] == S).sum()), sum(len(t[2]) for t, q in zip(ter, T) if q[2] == S)) for S in np.unique(T[:, 2])})
    print("terrain tris", sum(len(t[2]) for t in ter), "verts", sum(len(t[0]) for t in ter), round(time.time() - t0), flush=True)
    pk.add("tn", np.array([[len(t[0]), len(t[2])] for t in ter], np.uint16))
    pk.add("tx", np.concatenate([t[0][:, 0] for t in ter]).astype(np.uint8))
    pk.add("ty", np.concatenate([t[0][:, 1] for t in ter]).astype(np.uint8))
    pk.add("tz", planes(np.concatenate([np.diff(t[1], prepend=0) for t in ter]), True))
    pk.add("ti", planes(np.concatenate([t[2].ravel() for t in ter])))

    pr = prisms() + extras()
    print("prisms", round(time.time() - t0), flush=True)
    # Chunks: small near the route, large far from it.
    chunks = collections.defaultdict(list)
    line = cKDTree(P[:, :2])
    for p in pr:
        c = np.asarray(p[0]).mean(0)
        d = line.query(c)[0]
        s = 1024 if d < 2600 else 2048 if d < 6000 else 4096
        chunks[(s, int(np.floor(c[0] / s)), int(np.floor(c[1] / s)))].append(p)
    heads, rn, rs, zz, ss, vx, vy, vs, ri, rc_ = [], [], [], [], [], [], [], [], [], []
    qs, bs = [], []
    ntri = 0
    for key in sorted(chunks):
        s, gx, gy = key
        ox, oy = (gx + 0.5) * s, (gy + 0.5) * s
        L = chunks[key]

        def size(p):
            a = np.asarray(p[0])
            w = np.hypot(*(a.max(0) - a.min(0))) * 0.7
            return min(w, 150) * (p[3] - p[2]) if p[5] not in (DECK, WALL) else w * 10

        L.sort(key=lambda p: -size(p))
        nv = 0
        for ring, holes, lo, hi, base, st, seed, up in L:
            open_ = holes is None
            rings = [np.asarray(ring)] if open_ else [orient(ring)] + [orient(h, False) for h in holes]
            q = [np.round((r - [ox, oy]) * 4).astype(int) for r in rings]
            allv = np.vstack(q)
            if np.abs(allv).max() > 32767 or len(allv) > 4000:
                continue
            if open_:
                tri = np.zeros(0, np.uint32)
            else:
                ends = np.cumsum([len(r) for r in q]).astype(np.uint32)
                tri = earcut.triangulate_float64(allv.astype(np.float64), ends)
                # Counterclockwise from above.
                k = tri.reshape(-1, 3)
                a, b, c = allv[k[:, 0]], allv[k[:, 1]], allv[k[:, 2]]
                cr = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
                k = k[cr != 0]
                flip = cr[cr != 0] < 0
                k[flip] = k[flip][:, ::-1]
                tri = k.ravel()
            qs.append(np.vstack([outside(r) for r in rings]))
            bs.append(np.full(len(allv), base if st != WALL else 1e4))
            rn.append(len(rings) | (128 if open_ else 0))
            rs += [len(r) for r in rings]
            fan = not open_ and len(q) == 1 and len(allv) == 4 and len(tri) == 6 and convex(q[0])
            rc_.append(0 if fan else len(tri) // 3)
            if fan:
                ntri += 2
                tri = np.zeros(0, np.uint32)
            # Heights in tenths of a meter: the ground, then down to the foot and up to the roof from there.
            b0 = round((base + 100) * 10)
            zz.append([b0, b0 - round((lo - (3 if lo == base else 0) + 100) * 10) + 32768, round((hi + 100) * 10) - b0])
            ss.append([st, seed & 255])
            for r in q:
                vx.append(np.diff(r[:, 0], prepend=0)); vy.append(np.diff(r[:, 1], prepend=0))
            ri.append(tri)
            nv += len(allv) * 2
            ntri += len(tri) // 3 + 2 * len(allv)
        heads.append([ox, oy, s, len(L), nv])
    print("chunks", len(chunks), "triangles", ntri, "max verts", max(h[4] for h in heads))
    pk.add("cn", np.array([len(chunks[k]) for k in sorted(chunks)], np.uint16))
    pk.add("rn", np.array(rn, np.uint8)); pk.add("rs", planes(rs)); pk.add("rt", planes(rc_))
    pk.add("pz", np.concatenate([planes(c) for c in np.array(zz).T])); pk.add("ps", np.array(ss, np.uint8).T)
    dx, dy = np.concatenate(vx), np.concatenate(vy)
    pk.add("vx", planes(dx, True)); pk.add("vy", planes(dy, True)); pk.add("vs", np.clip(np.round((shade(np.vstack(qs)) - np.concatenate(bs)) / 2), 0, 255).astype(np.uint8))
    pk.add("ri", planes(np.concatenate(ri)))

    # Solid heights every 25 m, in half meters at the bottom and coarser higher up, for collisions.
    top = np.load(out("top.npy"))
    k = 25
    W2, H2 = int(R.W * R.RES // k), int(R.H * R.RES // k)
    m = cv2.erode(cv2.dilate(top, np.ones((9, 9), np.uint8)), np.ones((5, 5), np.uint8))
    m = cv2.resize(m, (W2, H2), interpolation=cv2.INTER_NEAREST)
    enc = np.clip(np.round(np.sqrt(np.maximum(m, 0)) * 12), 0, 255).astype(np.uint8)
    pk.add("solid", enc)
    # And the bare ground every 200 m for the rest of the world.
    a = np.arange(-25600 + 100, 25600, 200.0)
    x, y = np.meshgrid(a, a[::-1])
    h, _ = heights(x, y)
    pk.add("land", np.clip(np.round(np.sqrt(np.maximum(h, 0)) * 12), 0, 255).astype(np.uint8))

    res = pickle.load(open(out("tiles.pkl"), "rb"))
    shore = cv2.imread(out("shore.png"), 0)
    b = io.BytesIO()
    Image.fromarray(shore).save(b, "WEBP", quality=92, method=6)
    blob = [b.getvalue()]
    start = P[0, :2]
    order = np.argsort([np.hypot(*(T[i][:2] - start)) - T[i][2] for i in range(len(T))])
    at = len(blob[0])
    where = [None] * len(T)
    for i in order:
        where[i] = [at, len(res[i][0])]
        blob.append(res[i][0])
        at += len(res[i][0])
    open(os.path.join(DEST, "tiles.bin"), "wb").write(b"".join(blob))
    head = dict(v=1, tiles=[[*map(float, t), *w] for t, w in zip(T, where)], shore=[0, len(blob[0]), 14, 128], chunks=[h[:3] for h in heads], solid=[R.X0, R.Y1, k, W2, H2], land=[-25600, 25600, 200, 256, 256], index=pk.index)
    j = json.dumps(head, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    open(os.path.join(DEST, "world.bin"), "wb").write(struct.pack("<II", 0x424E5531, len(j)) + j + b"".join(pk.parts))
    import gzip
    raw = open(os.path.join(DEST, "world.bin"), "rb").read()
    print("world.bin", len(raw), "gz", len(gzip.compress(raw, 9)), "tiles.bin", at, round(time.time() - t0), "s")
    for n, (o, c, dt) in pk.index.items():
        seg = b"".join(pk.parts)[o : o + c * int(dt[1:])]
        print(f"  {n}: {len(seg)} gz {len(gzip.compress(seg, 6))}")


if __name__ == "__main__":
    main()

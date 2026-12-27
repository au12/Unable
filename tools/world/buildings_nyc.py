"""New York's buildings as stacks of prisms, from the city's 3D model.

The model is from 2014, so anything the footprint data says was built after 2008 is left out. Each
building becomes a wedding cake: its footprint up to the first big roof, then the part that goes
higher, and so on. How fine the steps are depends on how close the real flight came to it.
"""
import glob, json, pickle, sys, time
from multiprocessing import Pool

import numpy as np, pyogrio, shapely
from pyproj import Transformer
from shapely.geometry import MultiPolygon, Polygon

from frame import *

FT = 0.3048006096
PX = 0.0006  # radians in one pixel on a sharp phone screen
KEEP = 90  # square pixels at closest approach
TR = Transformer.from_crs(2263, 4326, always_xy=True)


# Towers the city's records date to 2008 or earlier, or not at all, and that were not there yet on that day:
# meters of them that were. MiMA topped out in August 2010, 250 West 55th was a hole in the ground until 2011,
# and 8 Spruce Street was about half way up.
NOT_YET = {1088437: 12, 1089439: 0, 1087485: 115}


def as_it_stood(b):
    """One building, cut down to what was standing on 15 January 2009. None if nothing was."""
    bin_, base, d, levels = b
    if bin_ not in NOT_YET:
        return b
    top = base + NOT_YET[bin_]
    levels = [(lo, min(hi, top), ps) for lo, hi, ps in levels if lo < top - 1]
    return (bin_, base, d, levels) if levels else None


def polys(g):
    if g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    return [p for p in getattr(g, "geoms", []) if p.geom_type == "Polygon" and not p.is_empty]


def clean(g, close, thin, tol):
    """Close slots, drop slivers, straighten."""
    b = dict(join_style="mitre", mitre_limit=3)
    g = g.buffer(close, **b).buffer(-close, **b)
    if thin > 0:
        g = g.buffer(-thin / 2, **b).buffer(thin / 2, **b)
    g = g.simplify(tol)
    if not g.is_valid:
        g = g.buffer(0)
    hole = max(40.0, (thin * 3) ** 2)
    return [Polygon(p.exterior, [r for r in p.interiors if Polygon(r).area > hole]) for p in polys(g) if p.area > max(4, thin * thin)]


def cake(parts, zmean, nzf, area, zmin, zmax, base, d):
    """parts: projected polygons of one building, with their mean height and flatness."""
    roof = (zmean > base + 1.5) & (nzf > 0.3) & (area > 0.4)
    if not roof.any():
        return []
    R, Z, A = parts[roof], zmean[roof], area[roof]
    top = Z.max()
    px = PX * max(d, 350)
    tz, thin, tol = max(1.2, 3 * px), max(1.6, 4 * px), max(0.35, 0.9 * px)
    # Cluster roof heights.
    o = np.argsort(Z)
    groups = [[Z[i] * A[i], A[i], [i]] for i in o]
    while len(groups) > 1:
        m = np.array([g[0] / g[1] for g in groups])
        gap = np.diff(m)
        k = int(gap.argmin())
        if gap[k] > tz and len(groups) <= 9:
            break
        g, h = groups[k], groups.pop(k + 1)
        groups[k] = [g[0] + h[0], g[1] + h[1], g[2] + h[2]]
    levels = []
    acc = None
    for g in reversed(groups):
        z = g[0] / g[1]
        u = shapely.union_all(shapely.buffer(R[g[2]], 0.05, join_style="mitre"))
        acc = u if acc is None else acc.union(u)
        levels.append([z, acc])
    levels.reverse()  # low to high, areas shrinking
    out, zb = [], base
    prev = None
    for k, (z, S) in enumerate(levels):
        dz = z - zb
        spire = top > base + 90 and dz > 9
        ps = clean(S, 0.5, 1.6 if spire else thin, tol)
        if not ps:
            continue
        a = sum(p.area for p in ps)
        if out and prev is not None and (a > prev * 0.97 or dz < tz * 0.7):
            # Barely smaller than the step below it: raise that step instead.
            if a > prev * 0.6:
                out[-1] = (out[-1][0], z, out[-1][2])
                zb = z
                continue
        if out and dz * np.sqrt(a) < 14 * px * px and not spire:
            continue
        out.append((zb, z, ps))
        zb, prev = z, a
    return out


def work(job):
    path_, rows = job
    t = time.time()
    da = int(path_.split("/")[-1].split("_")[0][2:])
    meta, fid, geoms, data = pyogrio.raw.read(path_, layer="Buildings_3D_Multipatch", columns=["BIN"], return_fids=True)
    pos = {int(f): i for i, f in enumerate(fid)}
    idx = np.array([pos[int(f)] for f in rows[:, 0]])
    G = shapely.from_wkb(np.asarray(geoms, dtype=object)[idx])
    bins = np.nan_to_num(np.asarray(data[0])[idx].astype(float)).astype(int)
    P, owner = shapely.get_parts(G, return_index=True)
    c, ci = shapely.get_coordinates(P, include_z=True, return_index=True)
    lon, lat = TR.transform(c[:, 0], c[:, 1])
    x, y = en(lat, lon)
    z = c[:, 2] * FT
    n = len(P)
    first = np.searchsorted(ci, np.arange(n))
    last = np.r_[first[1:], len(c)] - 1
    # Newell's normal, treating each part as one ring; holes only shrink it a little.
    nx = np.arange(len(c)) + 1
    nx[last] = first
    x0, y0, z0 = x - x[first][ci], y - y[first][ci], z - z[first][ci]
    X, Y, Zz = x0[nx], y0[nx], z0[nx]
    Nx = np.bincount(ci, (y0 - Y) * (z0 + Zz), n) / 2
    Ny = np.bincount(ci, (z0 - Zz) * (x0 + X), n) / 2
    Nz = np.bincount(ci, (x0 - X) * (y0 + Y), n) / 2
    nzf = np.abs(Nz) / np.maximum(np.sqrt(Nx**2 + Ny**2 + Nz**2), 1e-9)
    zmean = np.bincount(ci, z, n) / np.bincount(ci, minlength=n)
    zmin, zmax = np.minimum.reduceat(z, first), np.maximum.reduceat(z, first)
    flat = shapely.set_coordinates(shapely.force_2d(P), np.c_[x, y])
    area = shapely.area(flat)
    ok = shapely.is_valid(flat)
    flat[~ok] = shapely.make_valid(flat[~ok])
    start = np.searchsorted(owner, np.arange(len(G) + 1))
    res = []
    for b in range(len(G)):
        s = slice(start[b], start[b + 1])
        base, d = rows[b, 1], rows[b, 4]
        H = rows[b, 2] - base
        try:
            if H < 15:
                roof = (zmean[s] > base + 1.5) & (nzf[s] > 0.3)
                if not roof.any():
                    continue
                top = float(np.average(zmean[s][roof], weights=area[s][roof] + 1e-6))
                u = shapely.union_all(shapely.buffer(flat[s][roof], 0.05, join_style="mitre"))
                px = PX * max(d, 350)
                ps = clean(u, 0.4, 2, max(0.4, px))
                L = [(base, top, ps)] if ps else []
            else:
                L = cake(flat[s], zmean[s], nzf[s], area[s], zmin[s], zmax[s], base, d)
        except Exception as e:  # a handful of broken solids
            continue
        if L:
            res.append((int(bins[b]), float(base), float(d), [(float(a), float(t_), [([tuple(q) for q in np.asarray(p.exterior.coords)[:-1]], [[tuple(q) for q in np.asarray(r.coords)[:-1]] for r in p.interiors]) for p in ps]) for a, t_, ps in L]))
    print(da, len(rows), "->", len(res), "prisms", sum(len(l[2]) for r in res for l in r[3]), round(time.time() - t), "s", flush=True)
    return res


if __name__ == "__main__":
    a = np.load(out("bstats.npy"))
    da, fid, X, Y, z0, z1, w, h, d, late, nc = a.T
    H = z1 - z0
    W = np.minimum(np.hypot(w, h) * 0.7, 200)
    px = (H * W) / (np.maximum(d, 350) * PX) ** 2
    m = (late == 0) & (px > KEEP)
    jobs = []
    for g in glob.glob(src("massing/x/DA_WISE_Multipatch/*.gdb")):
        n = int(g.split("/")[-1].split("_")[0][2:])
        r = np.c_[fid, z0, z1, late, d][m & (da == n)]
        if len(r):
            jobs.append((g, r))
    jobs.sort(key=lambda j: -len(j[1]))
    with Pool(2) as p:
        res = [c for r in p.imap_unordered(work, jobs) for b in r if (c := as_it_stood(b))]
    pickle.dump(res, open(out("nyc_prisms.pkl"), "wb"))
    pr = [l for b in res for l in b[3]]
    print("buildings", len(res), "levels", len(pr), "corners", sum(len(p[0]) + sum(map(len, p[1])) for l in pr for p in l[2]))

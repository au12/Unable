"""Water, as clean polygons in the local frame: every river, bay, lake and pond, with piers cut out."""
import json, pickle

import numpy as np, shapely
from shapely.geometry import shape

from frame import *


def local(g):
    return shapely.transform(g, lambda q: np.c_[en(q[:, 1], q[:, 0])])


def rows(name):
    for line in open(src(name)):
        r = json.loads(line)
        if r["g"]:
            yield r, local(shape(json.loads(r["g"]) if isinstance(r["g"], str) else r["g"]))


# Bridges that are built in 3D, so the water runs under them.
BUILT = ("George Washington Bridge",)


def load():
    water, cut = [], []
    for r, g in rows("ov_water.json"):
        if r["class"] in ("swimming_pool", "wastewater", "basin", "shoal", "stream") or g.area < 900:
            continue
        water.append(shapely.make_valid(g))
    for r, g in rows("ov_infra.json"):
        if r["class"] == "pier" and g.geom_type != "LineString" and g.area > 60 and "Little Island" not in (r["name"] or ""):
            cut.append(shapely.make_valid(g))
    for r in json.load(open(src("nyc_hydrostruct.json"))):
        if r.get("the_geom"):
            g = local(shape(r["the_geom"]))
            if g.area > 60:
                cut.append(shapely.make_valid(g))
    w = shapely.union_all(water)
    c = shapely.union_all(cut)
    bridges = []
    for r, g in rows("ov_infra.json"):
        if r["subtype"] == "bridge" and g.geom_type != "LineString" and r["class"] in ("bridge", "movable", "viaduct"):
            bridges.append((r["name"] or "", shapely.make_valid(g)))
    return w, c, bridges


if __name__ == "__main__":
    w, c, b = load()
    land = shapely.difference(w, c)
    pickle.dump(dict(water=land, piers=shapely.intersection(c, w), bridges=b), open(out("water.pkl"), "wb"))
    print("water km2", round(land.area / 1e6, 1), "piers km2", round(shapely.intersection(c, w).area / 1e6, 2), "bridges", len(b))
    big = sorted(((g.intersection(w).area, n) for n, g in b), reverse=True)[:40]
    print([(round(a), n) for a, n in big])

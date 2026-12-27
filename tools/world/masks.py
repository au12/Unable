"""Streets and parks as three-meter masks. Streets stay dark on a snowy day, parks go white."""
import json, time

import cv2, duckdb, numpy as np, shapely

from frame import *
from rasters import H, RES, W, X0, Y1, fill, poly_rings, rc

WIDTH = dict(motorway=22, trunk=18, primary=14, secondary=12, tertiary=10, residential=8, unclassified=8)


def geoms(sql):
    c = duckdb.connect()
    c.execute("INSTALL spatial; LOAD spatial; SET memory_limit='3GB'; SET threads=2;")
    rows = c.execute(sql).fetchall()
    g = shapely.from_wkb([bytes(r[0]) for r in rows])
    return shapely.transform(g, lambda q: np.c_[en(q[:, 1], q[:, 0])]), rows


def main():
    t = time.time()
    road = np.zeros((H, W), np.uint8)
    g, _ = geoms(f"select ST_AsWKB(ST_GeomFromGeoJSON(the_geom)) from read_json('{src('nyc_roadbed.json')}', columns={{'the_geom':'JSON'}}, maximum_object_size=200000000)")
    for p in g:
        for rings in poly_rings(p):
            fill(road, rings, 255)
    print("nyc roads", len(g), round(time.time() - t), flush=True)
    g, rows = geoms(f"select ST_AsWKB(ST_GeomFromGeoJSON(g)), subtype, class from read_json('{src('ov_roads.json')}', columns={{'subtype':'VARCHAR','class':'VARCHAR','g':'JSON'}})")
    for p, r in zip(g, rows):
        if r[1] != "road" or shapely.get_coordinates(p)[:, 0].mean() > 7000:
            continue
        a = shapely.get_coordinates(p)
        c, q = rc(a[:, 0], a[:, 1])
        # New York has real street outlines; centerlines are only for the other side.
        lat, lon = ll(a[0, 0], a[0, 1])
        if lon > np.interp(lat, [40.70, 40.76, 40.80, 40.85, 40.90, 40.99], [-74.025, -74.012, -73.985, -73.957, -73.925, -73.90]):
            continue
        cv2.polylines(road, [np.round(np.c_[c, q] * 16).astype(np.int32)], False, 255, max(1, round(WIDTH.get(r[2], 8) / RES)), cv2.LINE_AA, 4)
    park = np.zeros((H, W), np.uint8)
    for name in ("nyc_parks.json", "nyc_openother.json"):
        for r in json.load(open(src(name))):
            if r.get("the_geom"):
                s = shapely.transform(shapely.geometry.shape(r["the_geom"]), lambda q: np.c_[en(q[:, 1], q[:, 0])])
                for rings in poly_rings(s):
                    fill(park, rings, 255)
    for line in open(src("ov_parks.json")):
        r = json.loads(line)
        s = shapely.transform(shapely.geometry.shape(json.loads(r["g"]) if isinstance(r["g"], str) else r["g"]), lambda q: np.c_[en(q[:, 1], q[:, 0])])
        for rings in poly_rings(s):
            fill(park, rings, 255)
    np.save(out("road.npy"), road)
    np.save(out("park.npy"), park)
    print("done", round(time.time() - t), road.mean() / 255, park.mean() / 255)


main()

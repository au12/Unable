"""New Jersey's buildings, from Overture Maps (mostly OpenStreetMap), minus what came after 2008."""
import json, pickle

import numpy as np, shapely
from scipy.spatial import cKDTree
from shapely.geometry import shape

from frame import *

PX = 0.0006
# The state line runs down the middle of the river.
LINE = np.array([(40.66, -74.045), (40.70, -74.025), (40.76, -74.012), (40.80, -73.985), (40.85, -73.957), (40.90, -73.925), (40.99, -73.90)])
# Finished after January 2009.
LATE = """Journal Squared 1|Journal Squared 2|Journal Squared 3|Jersey City Urby|55 Hudson Street|99 Hudson|70 Columbus|90 Columbus|The Modern 1|The Modern 2|Vantage
Blvd401|Ellipse|Ellipse Tower Garage|VYV North|VYV South|351 Marin|A1 Apartments|The One|Cast-Iron Lofts|SOHO Lofts|Waterfront Corporate Center III|Haus25|The Lively|Quinn|Lenox
88 Morgan Residences|Harlow|7 Seventy House|Hamilton Cove|Harbor 1500|RiversEdge at Port Imperial|RiversEdge At Port Imperial|RiverParc at Port Imperial|Avora|Nine on the Hudson
The Avenue Collection - 1200 Avenue|The Avenue Collection - 1000 Avenue|The Estuary|The Dutchess|The Oyster|One Hudson Park|The Declan|Rivertrace at Port Imperial|Capstone at Port Imperial
75 Park Lane|Laguna|Shore House|The Beach Apartment|The Shore|Twenty50|Canopy by Hilton|Edge Lofts|Wonder Lofts|The Morgan at Provost Square|LG Electronics|University Campus Center|Gianforte Family Hall
Hyatt House New Jersey|Excel on the Hudson|The Watermark|Modera Lofts|10 Provost|Crystal Point""".replace("\n", "|").split("|")
LATE_AT = [(40.7224, -74.0367), (40.8513, -73.9669), (40.8519, -73.9682), (40.7137, -74.0337)]
# Heights the map leaves out, meters.
KNOWN = {
    "30 Hudson Street": 238, "Newport Tower": 162, "Harborside Plaza 10": 77, "Harborside Plaza 5": 146, "Harborside Plaza 1-3": 46, "Portside Towers West": 62, "Portside Towers East": 62,
    "Hyatt Regency Jersey City on the Hudson": 38, "The Shops at Lincoln Harbor": 42, "Stonehenge Apartments": 100, "Liberty View Towers": 48, "Regency Cooperative": 66, "Hoboken Point": 16,
    "Jersey City Powerhouse": 40,
}

late = {n.strip() for n in LATE}
kd = cKDTree(path())
res, dropped = [], []
for line in open(src("nj_overture.json")):
    r = json.loads(line)
    g = json.loads(r["g"]) if isinstance(r["g"], str) else r["g"]
    g = shape(g)
    c = g.centroid
    if c.x > np.interp(c.y, LINE[:, 0], LINE[:, 1]):
        continue
    name = r["name"] or ""
    x, y = en(c.y, c.x)
    if name in late or any(abs(c.y - a) < 0.0003 and abs(c.x - b) < 0.0003 for a, b in LATE_AT):
        dropped.append(name)
        continue
    L = shapely.transform(g, lambda q: np.c_[en(q[:, 1], q[:, 0])])
    A = L.area
    h = KNOWN.get(name) or r["height"] or (r["num_floors"] or 0) * 3.1
    if not h:
        # No height on record: guess from the footprint.
        h = 7.5 if A < 250 else 9 if A < 1500 else 11
    d = kd.query([x, y, h / 2 + 20])[0]
    px = PX * max(d, 350)
    if h * min(np.sqrt(A), 200) < 90 * px * px:
        continue
    L = L.buffer(0.4, join_style="mitre").buffer(-0.4, join_style="mitre").simplify(max(0.4, px))
    ps = [p for p in ([L] if L.geom_type == "Polygon" else getattr(L, "geoms", [])) if p.geom_type == "Polygon" and p.area > 9]
    if ps:
        seed = hash(r["id"]) & 0x7FFFFFFF
        res.append((seed, None, float(d), [(None, float(h), [([tuple(q) for q in np.asarray(p.exterior.coords)[:-1]], [[tuple(q) for q in np.asarray(k.coords)[:-1]] for k in p.interiors if shapely.Polygon(k).area > 60]) for p in ps])]))
pickle.dump(res, open(out("nj_prisms.pkl"), "wb"))
print(len(res), "kept;", len(dropped), "too new:", sorted(set(dropped)))
print("not found:", sorted(late - set(dropped)))

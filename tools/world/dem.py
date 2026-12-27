"""Elevation from USGS 3DEP, resampled to the local frame.

The service answers in square degrees: asked for a box that is wider than its picture, it quietly
stretches the north-south reach to match. So the rows are placed by the degrees each pixel really
covers, not by the box that was asked for.
"""
import cv2, numpy as np

from frame import *


def fix(name, cx, cy, wx, wy, res):
    raw = cv2.imdecode(np.fromfile(src(name + ".tif"), np.uint8), cv2.IMREAD_UNCHANGED).astype(np.float32)
    raw[raw < -100] = 0
    h, w = raw.shape
    (la0, lo0), (la1, lo1) = ll(cx - wx / 2, cy - wy / 2), ll(cx + wx / 2, cy + wy / 2)
    px = max((lo1 - lo0) / w, (la1 - la0) / h)
    lac, loc = (la0 + la1) / 2, (lo0 + lo1) / 2
    W, H = int(wx / res) + 1, int(wy / res) + 1
    x, y = np.meshgrid(cx - wx / 2 + np.arange(W) * res, cy + wy / 2 - np.arange(H) * res)
    lat, lon = ll(x, y)
    c = (lon - loc) / px + w / 2 - 0.5
    r = (lac - lat) / px + h / 2 - 0.5
    a = cv2.remap(raw, c.astype(np.float32), r.astype(np.float32), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    np.save(src(name + ".npy"), a)
    print(name, a.shape, a.min(), a.max())


fix("dem_c", 0, -2000, 20000, 24000, 10)
fix("dem_w", 1024, -1024, 50000, 50000, 40)

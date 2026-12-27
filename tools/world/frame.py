"""The local frame every tool shares: meters east and north of a point in Washington Heights."""
import json, math, os, re
import numpy as np

LAT0, LON0 = 40.82, -73.95
KX = 111412.84 * math.cos(math.radians(LAT0)) - 93.5 * math.cos(3 * math.radians(LAT0))
KY = 111132.92 - 559.82 * math.cos(2 * math.radians(LAT0)) + 1.175 * math.cos(4 * math.radians(LAT0))
# Where the downloaded sources live. They are gigabytes, so they stay out of the repo.
SRC = os.environ.get("UNABLE_GEO", os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../geo"))
OUT = os.path.join(SRC, "out")
os.makedirs(OUT, exist_ok=True)

# The sun at 15:30 on 15 January 2009, seen from the river: 228 degrees around, 11.9 up.
SUN_AZ, SUN_EL = math.radians(228.2), math.radians(11.9)
SUN = np.array([math.sin(SUN_AZ) * math.cos(SUN_EL), math.cos(SUN_AZ) * math.cos(SUN_EL), math.sin(SUN_EL)])


def en(lat, lon):
    return (lon - LON0) * KX, (lat - LAT0) * KY


def ll(x, y):
    return LAT0 + y / KY, LON0 + x / KX


def merc(lat, lon):
    R = 6378137.0
    return np.radians(lon) * R, np.log(np.tan(np.pi / 4 + np.radians(lat) / 2)) * R


# LaGuardia's runways, end to end, and the level they are laid at. Half of 4-22 stands on piles in the bay.
# Measured on the 2008 photograph, threshold line to threshold line, local meters.
RUNWAYS = [((5558.6, -5644.3), (6690.5, -3841.0)), ((6032.7, -4188.7), (7835.0, -5320.5))]
RUNWAY_Z = 3.7


def src(name):
    return os.path.join(SRC, name)


def out(name):
    return os.path.join(OUT, name)


def path():
    """The real flight: x, y, z in meters every ten meters of track."""
    p = np.load(src("path_full.npy"))
    here = os.path.dirname(os.path.abspath(__file__))
    text = open(os.path.join(here, "../../src/story/track-data.ts")).read()
    body = text[text.index("= [") + 3:text.rindex("]")]
    rows = np.array([float(v) for v in body.replace("\n", " ").split(",") if v.strip()]).reshape(-1, 6)
    # Runs along the ground at LaGuardia repeat a point, so distance flown is the safer key.
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    return np.c_[p, np.interp(s, rows[:, 5], rows[:, 3] * 0.3048)]


def tiles():
    """Terrain tiles as rows of center x, center y, size."""
    return np.array(json.load(open(src("tiles.json"))))


def level_runways(h, x, y):
    """Flatten the ground along the runways and ease back to nature over the next hundred meters."""
    d = np.full(h.shape, 1e9, np.float32)
    for a, b in RUNWAYS:
        a, b = np.array(a), np.array(b)
        u = (b - a) / np.hypot(*(b - a))
        s = np.clip((x - a[0]) * u[0] + (y - a[1]) * u[1], -90, np.hypot(*(b - a)) + 90)
        d = np.minimum(d, np.hypot(x - a[0] - u[0] * s, y - a[1] - u[1] * s))
    w = np.clip((d - 75) / 100, 0, 1)
    return np.where(d < 175, RUNWAY_Z * (1 - w) + h * w, h)

"""Winter trees: where the parks are, off the roads, and where the photograph is dark, as bare crowns are on snow.

public/world/trees.bin: "TREE", number of squares, then for each square of 1,024 m its column and row (signed bytes)
and how many trees it has, then three bytes a tree: east and north in the square in steps of 4 m, and the ground in meters.
"""
import io, json, os, struct, sys

import cv2, numpy as np
from PIL import Image

from frame import *

RES, X0, Y1 = 3.0, -10000.0, 10000.0
CELL = 1024
DEST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/world")

ground, top = np.load(out("ground.npy"), mmap_mode="r"), np.load(out("top.npy"), mmap_mode="r")
park, road = np.load(out("park.npy")), np.load(out("road.npy"))
built = (np.asarray(top, np.float32) - np.asarray(ground, np.float32) > 2.5).astype(np.uint8)
free = (park > 0) & (cv2.dilate(road, np.ones((3, 3), np.uint8)) == 0) & (cv2.dilate(built, np.ones((3, 3), np.uint8)) == 0)

# The finished photographs, brightness only, laid out on the same three-meter raster.
raw = open(os.path.join(DEST, "world.bin"), "rb").read()
head = json.loads(raw[8 : 8 + struct.unpack("<I", raw[4:8])[0]])
blob = open(os.path.join(DEST, "tiles.bin"), "rb").read()
H, W = free.shape
lum = np.full((H, W), 128, np.uint8)
for x, y, s, at, n in sorted(head["tiles"], key=lambda t: -t[2]):
    a = np.asarray(Image.open(io.BytesIO(blob[at : at + n])).convert("L"))
    a = a[8 : a.shape[0] - 8, 8 : a.shape[1] - 8]
    k = round(s / RES)
    c, r = round((x - s / 2 - X0) / RES), round((Y1 - y - s / 2) / RES)
    c0, r0, c1, r1 = max(c, 0), max(r, 0), min(c + k, W), min(r + k, H)
    if c0 < c1 and r0 < r1:
        lum[r0:r1, c0:c1] = cv2.resize(a, (k, k), interpolation=cv2.INTER_AREA)[r0 - r : r1 - r, c0 - c : c1 - c]
soft = cv2.GaussianBlur(lum, (0, 0), 2).astype(np.float32)
wide = cv2.GaussianBlur(lum, (0, 0), 25).astype(np.float32)
dark = np.clip((wide - soft) / 40 + 0.55, 0.10, 1.0)

p = path()
rng = np.random.default_rng(1549)
squares, body, total = [], [], 0
for cy in range(-9, 10):
    for cx in range(-9, 9):
        ox, oy = cx * CELL, cy * CELL
        d = np.hypot(p[:, 0] - ox - CELL / 2, p[:, 1] - oy - CELL / 2).min()
        if d > 4500:
            continue
        step = 3 if d < 2300 else 4  # every 12 m along the route, 16 m farther out
        i, j = [v.ravel() for v in np.meshgrid(np.arange(0, 256, step), np.arange(0, 256, step))]
        i = np.clip(i + rng.integers(0, step, i.shape), 0, 255)
        j = np.clip(j + rng.integers(0, step, j.shape), 0, 255)
        c, r = ((ox + i * 4 - X0) / RES).astype(int), ((Y1 - oy - j * 4) / RES).astype(int)
        ok = (c >= 0) & (r >= 0) & (c < W) & (r < H)
        i, j, c, r = i[ok], j[ok], c[ok], r[ok]
        z = np.asarray(ground[r, c]) if len(r) else np.zeros(0)
        keep = free[r, c] & (z > 1.2) & (z < 254) & (rng.random(len(r)) < dark[r, c] ** 1.5)
        i, j, z = i[keep], j[keep], z[keep]
        if len(i) < 4:
            continue
        squares.append(struct.pack("<bbH", cx, cy, len(i)))
        body.append(np.stack([i, j, np.round(z)]).astype(np.uint8).T.tobytes())
        total += len(i)
b = b"TREE" + struct.pack("<I", len(squares)) + b"".join(squares) + b"".join(body)
open(os.path.join(DEST, "trees.bin"), "wb").write(b)
print(total, "trees,", len(squares), "squares,", len(b), "bytes")

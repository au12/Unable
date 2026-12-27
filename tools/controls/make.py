#!/usr/bin/env python3
"""Draws the levers and panels of public/controls with tools/controls/trace.c. Needs gcc and Pillow.
  python3 tools/controls/make.py [SAMPLES] [LOOK] [FOLDER] [NAME...]      LOOK 0 is what the game has, 1 is bare metal"""
import subprocess, sys
from pathlib import Path
from PIL import Image

here = Path(__file__).parent
samples, look = int(sys.argv[1]) if len(sys.argv) > 1 else 400, sys.argv[2] if len(sys.argv) > 2 else "0"
to = Path(sys.argv[3]) if len(sys.argv) > 3 else here.parent.parent / "public/controls"
to.mkdir(parents=True, exist_ok=True)
exe = "/tmp/unable-controls"
subprocess.run(["gcc", "-O3", "-march=native", "-ffast-math", "-o", exe, here / "trace.c", "-lm", "-lpthread"], check=True)
S = 3  # dots a unit. A panel is 60 units and at most 84 points wide.
# What, which part, its width and height in units, and its left and top edge from its middle.
PARTS = {
    "thrust": (0, 60, 192), "flaps": (1, 60, 192), "speedbrake": (2, 60, 132), "trim": (3, 60, 132),
    "thrust-lever": (4, 60, 58), "flaps-lever": (5, 46, 46), "speedbrake-lever": (6, 46, 38),
    "gear": (7, 46, 88), "gear-lever": (8, 34, 34), "brakes": (9, 60, 46),
}


def draw(part, w, h, frame=0, x0=None, y0=None):
    x0, y0 = -w / 2 if x0 is None else x0, h / 2 if y0 is None else y0
    a = [exe, part, look, frame, w * S, h * S, x0, y0, S, samples]
    raw = subprocess.run([str(x) for x in a], check=True, capture_output=True).stdout
    return Image.frombytes("RGBA", (int(w * S), int(h * S)), raw)


only = sys.argv[4:]
total = 0
for name, (part, w, h) in PARTS.items():
    if only and name not in only:
        continue
    im = draw(part, w, h)
    f = to / f"{name}.webp"
    im.save(f, quality=88, alpha_quality=90, method=6)
    total += f.stat().st_size
# The trim wheel, turned an eighth of a rib at a time, one under the other.
if only and "trim-wheel" not in only:
    sys.exit()
w, h = 26, 88
strip = Image.new("RGBA", (w * S, h * S * 8))
for i in range(8):
    strip.paste(draw(3, w, h, i, -24, 66 - 38), (0, i * h * S))
f = to / "trim-wheel.webp"
strip.save(f, quality=76, method=6)
total += f.stat().st_size
print(f"{total / 1024:.0f} KB")

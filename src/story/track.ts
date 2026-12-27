import { clamp, FT } from "../sim/math.ts";
import { TRACK } from "./track-data.ts";

/**
 * What the real airplane did, second by second. Times are seconds after the thrust levers went
 * forward at 15:24:57. Positions are meters east and north of 40.82 N, 73.95 W.
 */
export const REAL = {
  thrust: 0,
  rotate: 36,
  strike: 134.4,
  peak: 153,
  mayday: 155.9,
  bridge: 236,
  /** The first officer turns the left engine's master switch off to try a restart. */
  leftOff: 270,
  hudson: 271,
  flaps: 292,
  splash: 346.7,
} as const;

export interface Fix {
  t: number;
  x: number;
  y: number;
  /** Meters above the river. */
  z: number;
  kt: number;
  /** Meters flown since the takeoff roll began. */
  s: number;
}

const N = TRACK.length / 6;
export const FIXES: readonly Fix[] = Array.from({ length: N }, (_, i) => ({
  t: TRACK[i * 6],
  x: TRACK[i * 6 + 1],
  y: TRACK[i * 6 + 2],
  z: TRACK[i * 6 + 3] * FT,
  kt: TRACK[i * 6 + 4],
  s: TRACK[i * 6 + 5],
}));

export const STRIKE_S = 9160;
export const TOTAL_S = FIXES[N - 1].s;

function between(i: number, f: number): Fix {
  const a = FIXES[i];
  const b = FIXES[Math.min(i + 1, N - 1)];
  const m = (p: number, q: number) => p + (q - p) * f;
  return { t: m(a.t, b.t), x: m(a.x, b.x), y: m(a.y, b.y), z: m(a.z, b.z), kt: m(a.kt, b.kt), s: m(a.s, b.s) };
}

/** The real airplane at a time. */
export function atTime(t: number): Fix {
  let i = 0;
  while (i < N - 2 && FIXES[i + 1].t <= t) i++;
  const a = FIXES[i];
  const b = FIXES[i + 1];
  return between(i, clamp((t - a.t) / (b.t - a.t), 0, 1));
}

/** The real airplane at a distance along the route. */
export function atDistance(s: number): Fix {
  let i = 0;
  while (i < N - 2 && FIXES[i + 1].s <= s) i++;
  const a = FIXES[i];
  const b = FIXES[i + 1];
  return between(i, clamp((s - a.s) / Math.max(1e-3, b.s - a.s), 0, 1));
}

/** Follows a player along the real route: how far along, how far off, which way it runs. */
export class Progress {
  s = 0;
  /** Meters right of the real route, negative left. */
  off = 0;
  /** Route heading, radians. */
  heading = 0;
  private i = 0;

  reset(s = 0) {
    this.i = 0;
    while (this.i < N - 2 && FIXES[this.i + 1].s < s) this.i++;
    this.s = s;
  }

  update(x: number, y: number) {
    // Search a window around the last segment, so the route's own loop can't confuse it.
    let best = 1e18;
    let bi = this.i;
    let bf = 0;
    for (let i = Math.max(0, this.i - 3); i < Math.min(N - 1, this.i + 9); i++) {
      const a = FIXES[i];
      const b = FIXES[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const L = dx * dx + dy * dy || 1;
      const f = clamp(((x - a.x) * dx + (y - a.y) * dy) / L, 0, 1);
      const ex = x - a.x - dx * f;
      const ey = y - a.y - dy * f;
      const d = ex * ex + ey * ey;
      if (d < best) {
        best = d;
        bi = i;
        bf = f;
      }
    }
    this.i = bi;
    const a = FIXES[bi];
    const b = FIXES[bi + 1];
    this.s = a.s + (b.s - a.s) * bf;
    this.heading = Math.atan2(b.x - a.x, b.y - a.y);
    const side = (x - a.x) * Math.cos(this.heading) - (y - a.y) * Math.sin(this.heading);
    this.off = Math.sign(side) * Math.sqrt(best);
  }
}

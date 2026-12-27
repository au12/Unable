/** Small math kit for the simulation. Angles are radians unless a name says otherwise. */
export const DEG = Math.PI / 180;
export const KT = 0.514444; // m/s in one knot
export const FT = 0.3048; // m in one foot
export const FPM = FT / 60; // m/s in one foot per minute
export const G = 9.80665;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Move `v` toward `to` by at most `step`. */
export const approach = (v: number, to: number, step: number) => (to > v ? Math.min(to, v + step) : Math.max(to, v - step));
/** Wrap an angle to -PI..PI. */
export const wrapPi = (a: number) => {
  a = (a + Math.PI) % (2 * Math.PI);
  return a < 0 ? a + Math.PI : a - Math.PI;
};

export interface V3 {
  x: number;
  y: number;
  z: number;
}

/** Piecewise-linear lookup. `xs` must rise. */
export function table(xs: ArrayLike<number>, ys: ArrayLike<number>, x: number): number {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (xs[m] <= x) lo = m;
    else hi = m;
  }
  return ys[lo] + ((ys[hi] - ys[lo]) * (x - xs[lo])) / (xs[hi] - xs[lo]);
}

/** A repeatable random stream, so a flight can be replayed and tested exactly. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

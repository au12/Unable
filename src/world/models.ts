import { clamp, lerp, rng, smooth } from "../sim/math.ts";

/**
 * The airplane, the ferries and the rafts, built from numbers at load time. Axes are the airplane's
 * own: x forward, y right, z down, from the center of gravity, in meters.
 */
export interface Model {
  /** x, y, z floats; then normal as signed bytes; then color bytes with the material in alpha: 20 bytes. */
  vertices: ArrayBuffer;
  indices: Uint16Array;
}
export const PAINT = 0;
export const CABIN = 1;
export const LEG = 3;
export const DARK = 4;
export const FERRY = 5;
export const GOOSE = 6;
/** Polished: engine lips and the hot end. */
export const CHROME = 7;
/** The wing, whose slats and panels the shader draws. */
export const SPAR = 8;
export const STAB = 9;
export const FINM = 10;

type V3 = [number, number, number];
type RGB = [number, number, number];

class Builder {
  v: number[] = [];
  i: number[] = [];
  vert(p: V3, n: V3, c: RGB, m: number) {
    this.v.push(...p, ...n, ...c, m);
    return this.v.length / 10 - 1;
  }
  /** A flat-shaded quad; corners counterclockwise seen from outside in a z-up world. */
  quad(a: V3, b: V3, c: V3, d: V3, col: RGB, m: number) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n: V3 = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    const k = [a, b, c, d].map((p) => this.vert(p, n, col, m));
    this.i.push(k[0], k[1], k[2], k[0], k[2], k[3]);
  }
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: RGB, m: number, taper = 0) {
    const t = taper;
    const p = (x: number, y: number, z: number): V3 => [x, y, z];
    const [a, b, c, d] = [p(x0 + t, y0 + t, z0), p(x1 - t, y0 + t, z0), p(x1 - t, y1 - t, z0), p(x0 + t, y1 - t, z0)];
    const [e, f, g, h] = [p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)];
    this.quad(a, b, c, d, col, m);
    this.quad(h, g, f, e, col, m);
    this.quad(b, a, e, f, col, m);
    this.quad(c, b, f, g, col, m);
    this.quad(d, c, g, h, col, m);
    this.quad(a, d, h, e, col, m);
  }
  /** Skin over rings of points, all rings the same length. Normals are smooth. */
  skin(rings: V3[][], col: (ring: number, k: number) => RGB, m: number, closed = true) {
    const n = rings[0].length;
    const base = this.v.length / 10;
    const nr = rings.length;
    const N: V3[] = Array.from({ length: nr * n }, () => [0, 0, 0]);
    const at = (r: number, k: number) => rings[r][k % n];
    const tris: number[] = [];
    const last = closed ? n : n - 1;
    for (let r = 0; r + 1 < nr; r++)
      for (let k = 0; k < last; k++) {
        const q = [r * n + k, r * n + ((k + 1) % n), (r + 1) * n + ((k + 1) % n), (r + 1) * n + k];
        for (const t of [
          [q[0], q[1], q[2]],
          [q[0], q[2], q[3]],
        ]) {
          const [A, B, C] = t.map((j) => at(Math.floor(j / n), j % n));
          const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
          const w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
          const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
          for (const j of t) for (let a = 0; a < 3; a++) N[j][a] += nn[a];
          tris.push(...t);
        }
      }
    for (let r = 0; r < nr; r++)
      for (let k = 0; k < n; k++) {
        const q = N[r * n + k];
        const l = Math.hypot(...q) || 1;
        this.vert(rings[r][k], [q[0] / l, q[1] / l, q[2] / l], col(r, k), m);
      }
    for (const t of tris) this.i.push(base + t);
  }
  done(): Model {
    const n = this.v.length / 10;
    const vertices = new ArrayBuffer(n * 20);
    const f = new Float32Array(vertices);
    const s = new Int8Array(vertices);
    const u = new Uint8Array(vertices);
    for (let k = 0; k < n; k++) {
      const q = this.v.slice(k * 10, k * 10 + 10);
      f.set(q.slice(0, 3), k * 5);
      for (let a = 0; a < 3; a++) {
        s[k * 20 + 12 + a] = Math.round(q[3 + a] * 127);
        u[k * 20 + 16 + a] = Math.round(clamp(q[6 + a], 0, 1) * 255);
      }
      u[k * 20 + 19] = q[9];
    }
    return { vertices, indices: new Uint16Array(this.i) };
  }
}

const WHITE: RGB = [0.86, 0.87, 0.88];
const BELLY: RGB = [0.52, 0.55, 0.58];
const FIN: RGB = [0.20, 0.26, 0.34];
const METAL: RGB = [0.60, 0.62, 0.64];
const WING: RGB = [0.68, 0.70, 0.72];
/** Carbon and glass under gray paint, a shade off the metal beside it. */
const COMPOSITE: RGB = [0.73, 0.755, 0.785];
const SPOIL: RGB = [0.635, 0.665, 0.70];
const TAU = 2 * Math.PI;

/** A smooth line through a few measured points, as many steps between each as asked for. */
function through(pts: readonly (readonly number[])[], steps: number): number[][] {
  const o: number[][] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [p0, p1, p2, p3] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
    // Tangents follow the spacing, so uneven stations don't make bulges.
    const h = p2[0] - p1[0] || 1e-6;
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      o.push(
        p1.map((_, c) => {
          const m1 = ((p2[c] - p0[c]) / (p2[0] - p0[0] || 1e-6)) * h;
          const m2 = ((p3[c] - p1[c]) / (p3[0] - p1[0] || 1e-6)) * h;
          const [t2, t3] = [t * t, t * t * t];
          return (2 * t3 - 3 * t2 + 1) * p1[c] + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * p2[c] + (t3 - t2) * m2;
        }),
      );
    }
  }
  o.push([...pts[pts.length - 1]]);
  return o;
}

/** A tube round the x axis: rings of [x, radius] about a line at y, z. */
function tube(b: Builder, st: readonly (readonly [number, number])[], y: number, z: number, n: number, col: (ring: number) => RGB, m: number, inside = false) {
  b.skin(
    st.map(([x, r]) => Array.from({ length: n }, (_, k): V3 => [x, y + Math.sin(((inside ? -k : k) / n) * TAU) * r, z - Math.cos((k / n) * TAU) * r])),
    col,
    m,
  );
}

/** Wing, tail and fin from root to tip, as [how far out, leading edge, chord, height, thickness share], meters. */
const WING_AT = [
  [1.2, 4.05, 6.75, 1.15, 0.15],
  [1.98, 3.66, 6.3, 1.09, 0.15],
  [4.2, 2.48, 5.1, 0.87, 0.135],
  [6.4, 1.32, 3.95, 0.66, 0.12],
  [9.2, -0.14, 3.2, 0.42, 0.115],
  [12.4, -1.8, 2.5, 0.13, 0.11],
  [15.4, -3.36, 1.85, -0.13, 0.105],
  [16.7, -4.04, 1.56, -0.25, 0.1],
  [17.02, -4.3, 1.3, -0.28, 0.06],
  [17.05, -4.5, 0.9, -0.28, 0.005],
];
const TAIL_AT = [
  [0.4, -16.2, 4.05, -1.0, 0.1],
  [2.2, -17.05, 3.3, -1.2, 0.1],
  [4.4, -18.2, 2.3, -1.44, 0.095],
  [6.1, -19.08, 1.52, -1.63, 0.09],
  [6.24, -19.3, 1.2, -1.65, 0.01],
];
/** The fin is measured upward: its first number is how far above the airplane's middle. */
const FIN_AT = [
  [1.85, -10.6, 8.2, 0, 0.02],
  [2.15, -12.6, 6.8, 0, 0.055],
  [2.6, -14.0, 5.75, 0, 0.1],
  [4.6, -15.7, 4.45, 0, 0.1],
  [6.7, -17.4, 3.1, 0, 0.095],
  [7.75, -18.3, 2.35, 0, 0.09],
  [7.86, -18.6, 1.95, 0, 0.01],
];
/** A section anywhere between the measured ones. */
function section(t: readonly (readonly number[])[], y: number): number[] {
  let i = 0;
  while (i < t.length - 2 && t[i + 1][0] < y) i++;
  const f = clamp((y - t[i][0]) / (t[i + 1][0] - t[i][0]), 0, 1);
  return t[i].map((v, k) => (k ? lerp(v, t[i + 1][k], f) : y));
}
/** Height of the skin over the middle of a section, at a share of the chord. */
const skinAt = (c: number, top: boolean) => 5.0025 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1015 * c ** 4) * (top ? 1 : -0.78);

/**
 * The parts that move, each with a line it turns about: inner end [out, x, z], outer end [out, x, z]. The shader
 * gets this list as it stands, and each part's material is its number here plus `MOVES`. The rudder comes last.
 */
export const MOVES = 16;
const [AILERON, ELEVATOR, SPOILER_IN, SPOILER, SLAT_IN, SLAT, FLAP_IN, FLAP, RUDDER] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
/** Where a part begins and ends, and at which share of the chord. */
const PARTS = [
  { at: WING_AT, y: [13.45, 16.55], c: 0.70 },
  { at: TAIL_AT, y: [0.85, 6.02], c: 0.68 },
  { at: WING_AT, y: [3.1, 5.7], c: 0.60, top: true },
  { at: WING_AT, y: [6.75, 12.95], c: 0.58, top: true },
  { at: WING_AT, y: [2.55, 4.85], c: 0.13 },
  { at: WING_AT, y: [6.65, 16.6], c: 0.13 },
] as const;
export const HINGES: readonly (readonly number[])[] = [
  ...PARTS.map((q) => q.y.flatMap((y) => {
    const [, le, ch, z, t] = section(q.at, y);
    const h = "top" in q ? skinAt(q.c, true) : (skinAt(q.c, true) + skinAt(q.c, false)) / 2;
    return [y, le - q.c * ch, z - h * t * ch];
  })),
  [2.1, -2.35, 1.02, 6.3, -2.75, 0.66],
  [6.5, -2.75, 0.64, 13.2, -4.62, 0.05],
  [2.75, 5.6, 7.7].filter((_, i) => i !== 1).flatMap((y) => {
    const [, le, ch] = section(FIN_AT, y);
    return [y, le - 0.7 * ch, 0];
  }),
];

/** A twin-engine narrowbody the size of an A320, 37.6 m long and 34.1 m across, in nobody's colors. */
export function airliner(): Model {
  const b = new Builder();
  // Fuselage, nose to tail: station, then top, bottom and half width above the middle of the cabin.
  const body = through(
    [
      [16.4, -0.56, -0.66, 0.04],
      [16.22, -0.26, -0.96, 0.36],
      [15.85, 0.02, -1.25, 0.7],
      [15.3, 0.34, -1.51, 1.03],
      [14.6, 0.7, -1.72, 1.33],
      [13.9, 1.2, -1.85, 1.56],
      [13.2, 1.62, -1.94, 1.73],
      [12.3, 1.88, -2.01, 1.86],
      [11, 2.03, -2.06, 1.95],
      [9.4, 2.07, -2.07, 1.975],
      [4, 2.07, -2.07, 1.975],
      [-3, 2.07, -2.07, 1.975],
      [-8.4, 2.07, -2.07, 1.975],
      [-10.4, 2.07, -1.9, 1.95],
      [-12.5, 2.06, -1.45, 1.84],
      [-14.6, 2.03, -0.8, 1.6],
      [-16.6, 1.95, -0.08, 1.23],
      [-18.6, 1.8, 0.6, 0.8],
      [-20.2, 1.62, 1.04, 0.42],
      [-21.17, 1.44, 1.22, 0.13],
    ].map((q) => [-q[0], q[1], q[2], q[3]]),
    3,
  );
  const n = 36;
  b.skin(
    body.map(([x, top, bot, w]) =>
      Array.from({ length: n }, (_, k): V3 => {
        const a = (k / n) * TAU;
        const [mid, h] = [(top + bot) / 2, (top - bot) / 2];
        return [-x, Math.sin(a) * w, -(mid + Math.cos(a) * h)];
      }),
    ),
    (_, k) => (Math.cos((k / n) * TAU) < -0.5 ? BELLY : WHITE),
    CABIN,
  );
  // The belly fairing, where the wing goes through.
  tube(b, [[5.6, 0.02], [5.1, 0.62], [4.2, 1.02], [2.6, 1.3], [-1.6, 1.34], [-3.6, 1.1], [-4.8, 0.66], [-5.5, 0.02]], 0, 1.12, 20, () => BELLY, PAINT);

  // Wings and tail: a real airfoil's outline, thinned and swept from section to section. Where a part of it moves, the
  // skin ends at the hinge, and what shows in the gap is dark.
  const N = 26;
  const dark: RGB = [0.13, 0.135, 0.14];
  const point = (q: readonly number[], c: number, top: boolean, side: number, fin: boolean): V3 => {
    const [y, le, ch, z, t] = q;
    const h = skinAt(c, top) * t * ch;
    return fin ? [le - c * ch, h, -y] : [le - c * ch, side * y, z - h];
  };
  const foil = (t: readonly (readonly number[])[], col: RGB, m: number, fin: boolean, from: number, to: number, cut: number) => {
    const E = 0.012;
    const ys = [...new Set([...t.map((q) => q[0]), from - E, from, to, to + E])].sort((p, q) => p - q);
    for (const side of fin ? [1] : [1, -1]) {
      const rings = ys.map((y) => {
        const q = section(t, y);
        const end = y >= from && y <= to ? cut - 0.012 : 1;
        return Array.from({ length: N }, (_, k): V3 => {
          const a = (k / N) * TAU;
          return point(q, Math.min(end, 0.5 - 0.5 * Math.cos(a)), a < Math.PI, side, fin);
        });
      });
      b.skin(rings, (i, k) => {
        const c = 0.5 - 0.5 * Math.cos((k / N) * TAU);
        return ys[i] >= from && ys[i] <= to && c > cut + 0.10 ? dark : col;
      }, m);
    }
  };
  foil(WING_AT, WING, SPAR, false, PARTS[AILERON].y[0] - 0.04, PARTS[AILERON].y[1] + 0.04, PARTS[AILERON].c);
  foil(TAIL_AT, WHITE, STAB, false, PARTS[ELEVATOR].y[0] - 0.04, PARTS[ELEVATOR].y[1] + 0.04, PARTS[ELEVATOR].c);
  foil(FIN_AT, FIN, FINM, true, HINGES[RUDDER][0] - 0.05, HINGES[RUDDER][3] + 0.04, 0.7);
  // The part behind a hinge: a rounded dark nose, then the same skin as before, with ends of its own.
  const surface = (t: readonly (readonly number[])[], y0: number, y1: number, cut: number, col: RGB, m: number, fin = false) => {
    const ys = [y0, ...t.map((q) => q[0]).filter((y) => y > y0 + 0.1 && y < y1 - 0.1), y1];
    const cs: [number, boolean][] = [[cut + 0.004, true], [cut + 0.03, true], [cut + 0.10, true], [(cut + 1) / 2 + 0.05, true], [1, true], [(cut + 1) / 2 + 0.05, false], [cut + 0.10, false], [cut + 0.03, false]];
    for (const side of fin ? [1] : [1, -1]) {
      const rings = ys.map((y) => {
        const q = section(t, y);
        return cs.map(([c, top], k): V3 => {
          if (k) return point(q, c, top, side, fin);
          const [u, v] = [point(q, c, true, side, fin), point(q, c, false, side, fin)];
          return [u[0], (u[1] + v[1]) / 2, (u[2] + v[2]) / 2];
        });
      });
      b.skin(rings, (_, k) => (k ? col : dark), m);
      for (const g of [rings[0], rings[rings.length - 1]]) for (const [p, q, u, v] of [[0, 1, 7, 7], [1, 2, 6, 7], [2, 3, 5, 6], [3, 4, 5, 5]]) b.quad(g[p], g[q], g[u], g[v], dark, m);
    }
  };
  surface(WING_AT, PARTS[AILERON].y[0], PARTS[AILERON].y[1], PARTS[AILERON].c, COMPOSITE, MOVES + AILERON);
  surface(TAIL_AT, PARTS[ELEVATOR].y[0], PARTS[ELEVATOR].y[1], PARTS[ELEVATOR].c, COMPOSITE, MOVES + ELEVATOR);
  surface(FIN_AT, HINGES[RUDDER][0], HINGES[RUDDER][3], 0.7, [0.22, 0.285, 0.37], MOVES + RUDDER, true);
  // Spoilers: five plates a side that lie on the wing, a finger thick.
  const plate = (y0: number, y1: number, c0: number, c1: number, m: number) => {
    for (const side of [1, -1]) {
      const g = [y0, y1].map((y) => [c0, (c0 + c1) / 2, c1].map((c) => point(section(WING_AT, y), c, true, side, false)));
      const up = (p: V3, h: number): V3 => [p[0], p[1], p[2] - h];
      b.skin(g.map((l) => l.map((p, i) => up(p, i ? 0.024 : 0.012))), () => SPOIL, m, false);
      b.skin(g.map((l) => l.map((p) => up(p, 0.004))), () => [0.42, 0.43, 0.40], m, false);
      b.quad(up(g[0][2], 0.024), up(g[1][2], 0.024), up(g[1][2], 0.004), up(g[0][2], 0.004), dark, m);
      for (const l of g) b.quad(up(l[0], 0.012), up(l[2], 0.024), up(l[2], 0.004), up(l[0], 0.004), dark, m);
    }
  };
  plate(PARTS[SPOILER_IN].y[0], PARTS[SPOILER_IN].y[1], PARTS[SPOILER_IN].c + 0.004, 0.76, MOVES + SPOILER_IN);
  for (let i = 0; i < 4; i++) plate(6.75 + i * 1.56, 6.75 + i * 1.56 + 1.5, PARTS[SPOILER].c + 0.004, 0.80, MOVES + SPOILER);
  // Slats: the wing's own nose in five shells, which slide forward and down.
  const shell = (y0: number, y1: number, m: number) => {
    const ys = [y0, ...WING_AT.map((q) => q[0]).filter((y) => y > y0 + 0.1 && y < y1 - 0.1), y1];
    const cs: [number, boolean][] = [[0.135, true], [0.09, true], [0.05, true], [0.02, true], [0.004, true], [0.004, false], [0.02, false], [0.055, false]];
    for (const side of [1, -1]) {
      const rings = ys.map((y) => {
        const q = section(WING_AT, y);
        const [, , ch] = q;
        // A thumb proud of the skin under it, and thicker at the nose.
        return cs.map(([c, top]): V3 => {
          const p = point(q, c, top, side, false);
          return [p[0] + 0.012 * ch * (1 - c / 0.135), p[1], p[2] + (top ? -0.012 : 0.012)];
        });
      });
      b.skin(rings, () => [0.77, 0.78, 0.79], m, false);
      b.skin(rings.map((l) => [l[0], l[7]]), () => dark, m, false);
      for (const g of [rings[0], rings[rings.length - 1]]) for (const [p, q, u, v] of [[0, 1, 6, 7], [1, 2, 5, 6], [2, 3, 4, 5]]) b.quad(g[p], g[q], g[u], g[v], dark, m);
    }
  };
  shell(PARTS[SLAT_IN].y[0], PARTS[SLAT_IN].y[1], MOVES + SLAT_IN);
  for (let i = 0; i < 4; i++) shell(6.65 + i * 2.5, 6.65 + i * 2.5 + 2.44, MOVES + SLAT);
  // Flaps hang behind the wing as their own slabs.
  for (const s of [1, -1])
    for (const [y0, x0, z0, y1, x1, z1, c, m] of [
      [...HINGES[FLAP_IN], 1.05, MOVES + FLAP_IN],
      [...HINGES[FLAP], 0.85, MOVES + FLAP],
    ]) {
      const shape: [number, number][] = [[0, 0], [0.03, 0.045], [0.14, 0.075], [0.45, 0.055], [1, 0.004], [1, -0.004], [0.45, -0.03], [0.1, -0.05]];
      const [r0, r1] = [[y0, x0, z0], [y1, x1, z1]].map(([y, x, z]) => shape.map(([t, h]): V3 => [x - t * c, s * y, z + 0.04 * t - h * c]));
      b.skin([r0, r1], (_, k) => (k === 0 || k === 7 ? dark : COMPOSITE), m);
      for (const g of [r0, r1]) for (let k = 1; k < 4; k++) b.quad(g[k], g[k + 1], g[7 - k], g[(8 - k) % 8], dark, m);
    }
  // Little fairings over the jacks that move the ailerons and the elevators.
  for (const s of [1, -1])
    for (const [t, y, c, l] of [[WING_AT, 14.3, 0.7, 0.62], [WING_AT, 15.8, 0.7, 0.56], [TAIL_AT, 1.9, 0.68, 0.6], [TAIL_AT, 4.2, 0.68, 0.5]] as const) {
      const p = point(section(t, y), c, false, s, false);
      tube(b, [[p[0] + l * 0.75, 0.01], [p[0] + l * 0.4, 0.05], [p[0], 0.07], [p[0] - l * 0.3, 0.05], [p[0] - l * 0.55, 0.01]], p[1], p[2] + 0.02, 8, () => WING, PAINT);
    }
  for (const s of [1, -1]) {
    // The fairings over the flap tracks.
    for (const [y, x, z, l] of [
      [4.1, -1.4, 1.02, 3.0],
      [8.3, -2.1, 0.68, 2.7],
      [12.1, -3.3, 0.36, 2.3],
    ])
      tube(b, [[x + l * 0.42, 0.02], [x + l * 0.3, 0.13], [x + l * 0.1, 0.2], [x - l * 0.2, 0.18], [x - l * 0.45, 0.1], [x - l * 0.58, 0.01]], s * y, z, 10, () => WING, PAINT);
    // Wingtip fences: a swept arrowhead above and below the tip.
    const f = (dy: number): V3[] => [
      [-4.35, s * (17.05 + dy), -0.28],
      [-5.75, s * (17.05 + dy), -1.2],
      [-6.2, s * (17.05 + dy), -1.16],
      [-5.95, s * (17.05 + dy), -0.28],
      [-6.05, s * (17.05 + dy), 0.38],
      [-5.7, s * (17.05 + dy), 0.42],
    ];
    const [o, i] = [f(0.035), f(-0.035)];
    for (const [u, flip] of [[o, s < 0], [i, s > 0]] as const)
      for (const [p, q, r, t] of [[0, 1, 2, 3], [0, 3, 4, 5]]) flip ? b.quad(u[t], u[r], u[q], u[p], WHITE, PAINT) : b.quad(u[p], u[q], u[r], u[t], WHITE, PAINT);

    // Engines: lip, cowl and nozzle, the dark duct, the fan and its spinner, the hot end.
    const [y, z] = [s * 5.75, 1.72];
    tube(b, [[4.42, 0.9], [4.52, 0.95], [4.5, 1.02], [4.34, 1.08], [3.8, 1.16], [2.8, 1.21], [1.6, 1.19], [0.5, 1.08], [-0.3, 0.92], [-0.62, 0.84]], y, z, 28, () => WHITE, PAINT);
    tube(b, [[4.41, 0.895], [4.525, 0.95], [4.505, 1.025], [4.33, 1.085]], y, z, 28, () => [0.80, 0.81, 0.83], CHROME);
    tube(b, [[4.42, 0.9], [4.1, 0.87], [3.6, 0.87]], y, z, 28, () => [0.09, 0.09, 0.1], DARK, true);
    tube(b, [[3.62, 0.88], [3.6, 0.3]], y, z, 28, (r) => (r ? [0.16, 0.16, 0.17] : [0.06, 0.06, 0.065]), DARK);
    tube(b, [[3.62, 0.3], [3.8, 0.24], [3.96, 0.13], [4.03, 0.01]].reverse() as [number, number][], y, z, 14, () => [0.2, 0.2, 0.21], DARK);
    tube(b, [[-0.3, 0.66], [-1.0, 0.58], [-1.7, 0.42], [-1.72, 0.3], [-2.4, 0.02]], y, z, 18, () => [0.42, 0.39, 0.36], CHROME);
    const pylon: V3[] = [
      [3.1, 0, 0.62],
      [0.9, 0, 0.42],
      [-1.8, 0, 0.72],
      [-0.9, 0, 1.0],
    ];
    for (const d of [0.13, -0.13]) {
      const q = pylon.map((v): V3 => [v[0], y + d, v[2]]);
      d > 0 ? b.quad(q[3], q[2], q[1], q[0], WHITE, PAINT) : b.quad(q[0], q[1], q[2], q[3], WHITE, PAINT);
    }
  }
  // Landing gear: legs and wheels that fold up into the belly.
  for (const [x, y, two, r] of [
    [11.3, 0, 0.24, 0.38],
    [-1.35, -3.8, 0.46, 0.58],
    [-1.35, 3.8, 0.46, 0.58],
  ]) {
    b.box(x - 0.1, x + 0.1, y - 0.1, y + 0.1, 1.3, 3.55 - r, METAL, LEG);
    b.box(x - 0.05, x + 0.05, y - two, y + two, 3.45 - r, 3.63 - r, METAL, LEG);
    for (const d of [-two, two]) wheel(b, x, y + d, 3.55 - r, r, r * 0.36);
  }
  return b.done();
}

function wheel(b: Builder, x: number, y: number, z: number, r: number, half: number) {
  const n = 16;
  const at = (k: number, rr: number, dy: number): V3 => [x + Math.cos((k / n) * TAU) * rr, y + dy, z + Math.sin((k / n) * TAU) * rr];
  const black: RGB = [0.045, 0.045, 0.05];
  b.skin([-half, -half * 0.8, half * 0.8, half].map((dy, i) => Array.from({ length: n }, (_, k) => at(k, i % 3 ? r : r * 0.86, dy))), () => black, LEG);
  for (const [dy, flip] of [[-half, true], [half, false]] as const)
    for (let k = 0; k < n; k += 2) {
      const q: V3[] = [[x, y + dy, z], at(k, r * 0.86, dy), at(k + 1, r * 0.86, dy), at((k + 2) % n, r * 0.86, dy)];
      flip ? b.quad(q[3], q[2], q[1], q[0], [0.2, 0.2, 0.21], LEG) : b.quad(q[0], q[1], q[2], q[3], [0.2, 0.2, 0.21], LEG);
    }
}

/** One of the commuter ferries that were alongside within minutes: about 26 m, two decks and a wheelhouse. */
export function ferry(): Model {
  const b = new Builder();
  const blue: RGB = [0.13, 0.20, 0.42];
  const white: RGB = [0.84, 0.86, 0.88];
  const gray: RGB = [0.44, 0.47, 0.50];
  const dark: RGB = [0.10, 0.11, 0.13];
  // The hull: flared at the bow, square at the stern. Rows from the keel to the rail.
  const plan = (k: number, z: number, sheer: number): V3[] => {
    const o: V3[] = [];
    const m = 12;
    for (let i = 0; i <= m; i++) {
      const t = i / m;
      const x = -12.4 + 26.2 * t;
      const w = 3.9 * k * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.55) / 0.45) ** 2.2));
      o.push([x * (0.93 + 0.07 * k), w, z - sheer * Math.max(0, t - 0.4)]);
    }
    return [...o, ...o.slice(0, -1).reverse().map((p): V3 => [p[0], -p[1], p[2]])];
  };
  const rows = [plan(0.62, 1.15, 0), plan(0.9, 0.3, 0.1), plan(0.97, -0.75, 0.5), plan(1, -1.45, 0.95), plan(1, -1.75, 0.95)];
  b.skin(rows, (r) => (r < 2 ? dark : r < 4 ? blue : white), PAINT);
  const top = rows[4];
  for (let i = 0; i < 12; i++) b.quad(top[i], top[i + 1], top[(24 - i - 1) % 25], top[24 - i], gray, PAINT);
  // Cabin, upper deck, wheelhouse.
  b.box(-10.8, 7.4, -3.35, 3.35, -4.35, -1.7, white, FERRY, 0.12);
  b.box(-11.2, 7.9, -3.6, 3.6, -4.5, -4.35, gray, PAINT);
  b.box(-1.2, 5.6, -2.25, 2.25, -6.6, -4.5, white, FERRY, 0.22);
  b.box(-1.7, 6.2, -2.6, 2.6, -6.75, -6.6, white, PAINT);
  b.box(-2.6, -1.6, -0.5, 0.5, -8.2, -4.5, blue, PAINT, 0.1);
  b.box(1.9, 2.05, -0.07, 0.07, -9.6, -6.75, dark, PAINT);
  b.box(1.2, 2.7, -0.09, 0.09, -8.6, -8.45, white, PAINT);
  // Rails round the upper deck.
  for (const y of [-3.45, 3.45]) for (const z of [-5.45, -5.0]) b.box(-11, 6, y - 0.035, y + 0.035, z - 0.035, z + 0.035, white, PAINT);
  for (let x = -11; x <= 6; x += 1.7) for (const y of [-3.45, 3.45]) b.box(x - 0.03, x + 0.03, y - 0.03, y + 0.03, -5.45, -4.5, white, PAINT);
  for (const z of [-5.45, -5.0]) b.box(-11.03, -10.97, -3.45, 3.45, z - 0.035, z + 0.035, white, PAINT);
  return b.done();
}

/**
 * The geese: one skein as one shape, so it costs one draw call. Each wing vertex carries how far out
 * on the wing it is and its bird's own beat, and the shader does the flapping.
 */
export function skein(): Model {
  const b = new Builder();
  const rand = rng(2818);
  const birds = 46;
  for (let i = 0; i < birds; i++) {
    // A ragged line abreast, thick in the middle, with a few on the nose and in front of each engine.
    const near = i < 9;
    const side = i % 2 ? 1 : -1;
    const y = near ? [0, -0.9, 1.3, -5.6, 5.9, -6.4, 5.2, -2.6, 3.1][i] + (rand() - 0.5) * 0.5 : side * (4 + 38 * rand() * rand() + 3 * rand());
    const z = near ? [-0.9, -0.2, -1.7, 1.3, 2.0, 2.2, 1.2, -0.4, 0.3][i] : (rand() - 0.5) * 13;
    const x = near ? [1, 9, 15, 4, 8, 17, 22, 12, 19][i] : 6 + Math.abs(y) * 0.55 + rand() * 13;
    goose(b, [x, y, z], -1.75 + (rand() - 0.5) * 0.3, 0.9 + rand() * 0.25, rand());
  }
  return b.done();
}

function goose(b: Builder, at: V3, heading: number, k: number, beat: number) {
  const [c, s] = [Math.cos(heading) * k, Math.sin(heading) * k];
  const put = (p: V3): V3 => [at[0] + p[0] * c - p[1] * s, at[1] + p[0] * s + p[1] * c, at[2] + p[2] * k];
  // Shade, share of the wing, beat: not a color. The shader knows.
  const shade = (v: number, out: number): RGB => [v, out, beat];
  const ring = (x: number, z: number, r: number, n = 7): V3[] => Array.from({ length: n }, (_, j): V3 => put([x, Math.sin((j / n) * TAU) * r, z - Math.cos((j / n) * TAU) * r]));
  // Tail, body, breast, then the long neck and the head.
  b.skin(
    [ring(-0.5, -0.02, 0.01), ring(-0.36, 0, 0.07), ring(-0.16, 0.02, 0.14), ring(0.08, 0.02, 0.155), ring(0.26, 0, 0.11), ring(0.36, -0.03, 0.055)],
    (r, j) => shade(r < 1 ? 0.9 : j > 2 && j < 5 ? 0.85 : r > 3 ? 0.62 : 0.4, 0),
    GOOSE,
  );
  b.skin([ring(0.32, -0.03, 0.055, 5), ring(0.5, -0.06, 0.036, 5), ring(0.68, -0.07, 0.034, 5), ring(0.75, -0.075, 0.05, 5), ring(0.82, -0.07, 0.04, 5), ring(0.92, -0.05, 0.008, 5)], (r) => shade(r === 3 ? 0.9 : 0.03, 0), GOOSE);
  // Wings: arm and hand, swept, a little cupped.
  for (const m of [1, -1]) {
    const arm = [
      [0.1, 0.20, -0.2, 0.0],
      [0.4, 0.27, -0.12, 0.45],
      [0.66, 0.16, -0.13, 0.8],
      [0.86, -0.08, -0.17, 1.0],
    ].map(([y, le, te, o]) => ({ a: put([le, m * y, -0.08]), b: put([te, m * y, -0.06]), o }));
    for (let j = 0; j + 1 < arm.length; j++) {
      const [p, q] = [arm[j], arm[j + 1]];
      const f = b.v.length / 10;
      const dark = j === 2 ? 0.12 : 0.34;
      b.vert(p.a, [0, 0, -1], shade(dark, p.o), GOOSE);
      b.vert(q.a, [0, 0, -1], shade(dark, q.o), GOOSE);
      b.vert(q.b, [0, 0, -1], shade(0.16, q.o), GOOSE);
      b.vert(p.b, [0, 0, -1], shade(0.2, p.o), GOOSE);
      b.i.push(f, f + 1, f + 2, f, f + 2, f + 3);
    }
  }
}

/**
 * Everyone out: the slides at the four doors, and people standing on the wings, in the airplane's own
 * axes. Listed in the order they come, so drawing the first part of it draws the first of them.
 */
export function rescue(): { model: Model; each: number; first: number } {
  const b = new Builder();
  const rand = rng(155);
  const yellow: RGB = [0.95, 0.78, 0.16];
  // Slides float beside the forward doors as rafts.
  const floor: RGB = [0.46, 0.45, 0.42];
  for (const s of [1, -1]) {
    const [y0, y1] = s > 0 ? [2.05, 7.7] : [-7.7, -2.05];
    b.box(10.95, 12.55, y0, y1, 0.44, 0.9, floor, PAINT, 0.1);
    b.box(10.8, 11.16, y0, y1, 0.08, 0.94, yellow, PAINT, 0.12);
    b.box(12.34, 12.7, y0, y1, 0.08, 0.94, yellow, PAINT, 0.12);
    const end = s > 0 ? y1 : y0;
    b.box(10.8, 12.7, end - 0.18, end + 0.18, 0.08, 0.94, yellow, PAINT, 0.12);
  }
  const first = b.i.length;
  const coats: RGB[] = [[0.10, 0.11, 0.14], [0.16, 0.17, 0.22], [0.24, 0.20, 0.17], [0.13, 0.19, 0.29], [0.34, 0.13, 0.13], [0.40, 0.38, 0.35], [0.08, 0.08, 0.09], [0.22, 0.26, 0.21]];
  const wing = (y: number) => {
    const t = (y - 1.98) / (17.05 - 1.98);
    const lead = y < 6.4 ? 3.66 + ((1.32 - 3.66) * (y - 1.98)) / 4.42 : 1.32 + ((-4.3 - 1.32) * (y - 6.4)) / 10.6;
    const chord = y < 6.4 ? 6.3 + ((3.95 - 6.3) * (y - 1.98)) / 4.42 : 3.95 + ((1.4 - 3.95) * (y - 6.4)) / 10.6;
    return { lead, chord, z: 1.09 - 1.37 * t - chord * 0.055 };
  };
  let each = 0;
  const person = (cx: number, cy: number, z: number, tall: number) => {
    const at = b.i.length;
    const coat = coats[Math.floor(rand() * coats.length)];
    const vest = rand() < 0.62;
    b.box(cx - 0.11, cx + 0.11, cy - 0.15, cy + 0.15, z - tall * 0.48, z, [0.09, 0.10, 0.13], PAINT, 0.02);
    b.box(cx - 0.14, cx + 0.14, cy - 0.22, cy + 0.22, z - tall * 0.85, z - tall * 0.46, vest ? yellow : coat, PAINT, 0.03);
    b.box(cx - 0.17, cx + 0.17, cy - 0.27, cy + 0.27, z - tall * 0.66, z - tall * 0.44, coat, PAINT, 0.02);
    b.box(cx - 0.095, cx + 0.095, cy - 0.095, cy + 0.095, z - tall, z - tall * 0.86, rand() < 0.4 ? [0.09, 0.07, 0.06] : [0.60, 0.45, 0.36], PAINT, 0.02);
    each = b.i.length - at;
  };
  // In knots and gaps, as people stand: by the exits most of them, a few far out. [meters from the middle, how many]
  const knots = [
    [[3.3, 6], [5.3, 4], [8.1, 5], [10.4, 2], [12.9, 3], [14.6, 1]],
    [[3.0, 5], [4.6, 3], [6.9, 2], [9.3, 4], [11.9, 2]],
  ];
  const who: { x: number; y: number; z: number; tall: number; when: number }[] = [];
  knots.forEach((list, k) => {
    const side = k ? -1 : 1;
    for (const [mid, n] of list)
      for (let i = 0; i < n; i++) {
        // Nobody stands in anybody else.
        for (let t = 0; t < 40; t++) {
          const y = Math.max(2.5, mid + (rand() + rand() - 1) * 1.15);
          const w = wing(y);
          const x = w.lead - w.chord * (0.2 + 0.55 * rand());
          if (t < 39 && who.some((o) => Math.hypot(o.x - x, o.y - side * y) < 0.62)) continue;
          who.push({ x, y: side * y, z: w.z, tall: 1.52 + rand() * 0.34, when: y + rand() * 5 });
          break;
        }
      }
    // And in the rafts, sitting along both sides, not every place taken.
    for (let i = 0; i < 14; i++) if (rand() < 0.68) who.push({ x: 11.42 + (i % 2) * 0.68 + rand() * 0.1, y: side * (2.9 + (i >> 1) * 0.66 + rand() * 0.2), z: 0.5, tall: 1.08 + rand() * 0.16, when: 2 + rand() * 13 });
  });
  who.sort((p, q) => p.when - q.when);
  for (const p of who) person(p.x, p.y, p.z, p.tall);
  return { model: b.done(), each, first };
}

/**
 * What stands about at LaGuardia: signs beside runway 4, a wind sock, a few trucks and the tower. In runway 4's own axes:
 * x along it from the near end, y to the right of it, z down from its surface, meters. The tower's place is a good guess.
 */
export function airfield(): Model {
  const b = new Builder();
  const yellow: RGB = [0.96, 0.74, 0.10];
  const black: RGB = [0.05, 0.05, 0.055];
  const red: RGB = [0.72, 0.07, 0.06];
  const post: RGB = [0.40, 0.41, 0.42];
  const concrete: RGB = [0.66, 0.64, 0.60];
  const sign = (x: number, y: number, wide: number, face: RGB, mark: RGB) => {
    for (const d of [-0.36, 0.36]) b.box(x - 0.05, x + 0.05, y + d * wide - 0.05, y + d * wide + 0.05, -0.4, 0, post, PAINT);
    b.box(x - 0.13, x + 0.13, y - wide / 2, y + wide / 2, -1.35, -0.35, black, PAINT);
    b.box(x - 0.15, x + 0.15, y - wide / 2 + 0.09, y + wide / 2 - 0.09, -1.27, -0.43, face, PAINT);
    // Strokes, not letters: nobody reads them at a hundred knots.
    const n = Math.round(wide / 0.62);
    for (let i = 0; i < n; i++) {
      const c = y - wide / 2 + (wide * (i + 0.5)) / n;
      b.box(x - 0.16, x + 0.16, c - 0.17, c - 0.07, -1.12, -0.58, mark, PAINT);
      b.box(x - 0.16, x + 0.16, c - 0.07, c + 0.17, i % 2 ? -1.12 : -0.68, i % 2 ? -1.02 : -0.58, mark, PAINT);
    }
  };
  for (const [x, w] of [[196, 2.4], [430, 3.2], [742, 2.4], [1035, 3.2], [1330, 2.4], [1640, 3.2]]) {
    sign(x, 37, w, yellow, black);
    sign(x + 74, -37, w, yellow, black);
  }
  for (const x of [318, 905, 1490]) sign(x, 41, 2.6, red, [0.92, 0.92, 0.92]);
  // How much is left, in thousands of feet: white on black.
  for (let x = 310; x < 2000; x += 304.8) sign(x, -35, 1.25, black, [0.92, 0.92, 0.92]);
  // The sock, out along the wind.
  b.box(566, 566.2, -63.1, -62.9, -6, 0, post, PAINT);
  for (let i = 0; i < 4; i++) b.box(565.7 + i * 0.05, 566.5 - i * 0.05, -62.8 + i * 0.85, -61.95 + i * 0.85, -6.1 + i * 0.12, -5.3 + i * 0.05, i % 2 ? [0.9, 0.9, 0.9] : [0.93, 0.33, 0.05], PAINT);
  // Trucks on the ramp in front of the hangars.
  for (const [x, y, c] of [[388, 208, [0.86, 0.87, 0.88]], [421, 224, [0.90, 0.72, 0.12]], [512, 214, [0.84, 0.85, 0.86]], [655, 232, [0.80, 0.30, 0.10]], [668, 236, [0.86, 0.87, 0.88]]] as [number, number, RGB][]) {
    b.box(x - 3.4, x + 1.6, y - 1.2, y + 1.2, -3.1, -0.7, c, PAINT);
    b.box(x + 1.8, x + 3.6, y - 1.1, y + 1.1, -2.2, -0.6, c, PAINT, 0.12);
    b.box(x - 3, x + 3.2, y - 1.05, y + 1.05, -0.9, -0.1, black, PAINT);
  }
  // The tower: a shaft that widens upward, and the cab.
  const [tx, ty] = [900, 470];
  b.box(tx - 5, tx + 5, ty - 5, ty + 5, -33, 0, concrete, PAINT, 0.9);
  b.box(tx - 7.4, tx + 7.4, ty - 7.4, ty + 7.4, -36.5, -33, concrete, PAINT);
  b.box(tx - 6.6, tx + 6.6, ty - 6.6, ty + 6.6, -40.6, -36.5, [0.10, 0.14, 0.17], CHROME);
  b.box(tx - 7.6, tx + 7.6, ty - 7.6, ty + 7.6, -41.6, -40.6, concrete, PAINT);
  b.box(tx - 0.2, tx + 0.2, ty - 0.2, ty + 0.2, -48, -41.6, red, PAINT);
  return b.done();
}

/** How deep the flaps hang at each lever position, radians and meters aft. */
export const flapAngle = (f: number) => {
  const a = [0, 10, 15, 20, 35];
  const i = Math.min(3, Math.floor(f));
  return (lerp(a[i], a[i + 1], f - i) * Math.PI) / 180;
};
export const legOut = (g: number) => smooth(0.05, 0.95, g);

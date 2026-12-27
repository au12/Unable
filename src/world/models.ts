import { clamp, lerp, smooth } from "../sim/math.ts";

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
export const FLAP = 2;
export const LEG = 3;
export const DARK = 4;
export const FERRY = 5;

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

/** A twin-engine narrowbody the size of an A320, 37.6 m long and 34.1 m across, in nobody's colors. */
export function airliner(): Model {
  const b = new Builder();
  // Fuselage: stations from nose to tail, with radius and how far the center rises or droops.
  const st: [number, number, number][] = [
    [16.4, 0.05, 0.55],
    [16.1, 0.52, 0.5],
    [15.5, 0.98, 0.4],
    [14.5, 1.45, 0.24],
    [13.2, 1.8, 0.09],
    [11.6, 1.98, 0],
    [6, 2.02, 0],
    [0, 2.02, 0],
    [-6, 2.02, 0],
    [-9, 2.0, -0.02],
    [-12, 1.8, -0.2],
    [-15, 1.38, -0.55],
    [-18, 0.82, -0.98],
    [-20.4, 0.32, -1.3],
    [-21.2, 0.12, -1.38],
  ];
  const n = 20;
  const rings = st.map(([x, r, z]) => Array.from({ length: n }, (_, k): V3 => [x, Math.sin((k / n) * 2 * Math.PI) * r, z - Math.cos((k / n) * 2 * Math.PI) * r * 1.03]));
  b.skin(rings, (_, k) => (Math.cos((k / n) * 2 * Math.PI) < -0.45 ? BELLY : WHITE), CABIN);
  // Wings, both sides: sections of leading edge, chord and height, each a thin lens.
  const foil = (sec: [number, number, number, number, number][], col: RGB, vertical = false, m = PAINT) => {
    // [span, leading edge x, chord, z, thickness share]
    for (const side of vertical ? [1] : [1, -1]) {
      const rr = sec.map(([y, le, ch, z, t]) => {
        const pts: V3[] = [];
        const prof: [number, number][] = [
          [0, 0],
          [0.12, 0.42],
          [0.38, 0.5],
          [0.7, 0.3],
          [1, 0.02],
          [0.7, -0.24],
          [0.38, -0.42],
          [0.12, -0.36],
        ];
        for (const [cx, h] of prof) {
          const d = h * t * ch;
          pts.push(vertical ? [le - cx * ch, d, z] : [le - cx * ch, side * y, z - d]);
        }
        return pts;
      });
      if (side < 0) for (const r of rr) r.reverse();
      if (vertical) for (const r of rr) r.reverse();
      b.skin(rr, () => col, m);
      const tip = rr[rr.length - 1];
      const c: V3 = [tip.reduce((a, p) => a + p[0], 0) / 8, tip.reduce((a, p) => a + p[1], 0) / 8, tip.reduce((a, p) => a + p[2], 0) / 8];
      for (let k = 0; k < 8; k += 2) b.quad(c, tip[k], tip[k + 1], tip[(k + 2) % 8], col, m);
    }
  };
  foil(
    [
      [1.2, 4.0, 6.6, 1.15, 0.15],
      [6.4, 1.3, 4.1, 0.66, 0.12],
      [17.05, -4.24, 1.6, -0.28, 0.1],
    ],
    [0.70, 0.72, 0.74],
  );
  // Flaps hang behind the wing as their own slabs, so they can move.
  for (const s of [1, -1])
    for (const [y0, y1, x0, x1, z0, z1, c] of [
      [2.1, 6.3, -2.35, -2.75, 1.02, 0.66, 1.05],
      [6.5, 13.2, -2.75, -4.62, 0.64, 0.05, 0.85],
    ]) {
      const q: V3[] = [
        [x0, s * y0, z0],
        [x1, s * y1, z1],
        [x1 - c, s * y1, z1 + 0.04],
        [x0 - c, s * y0, z0 + 0.04],
      ];
      const o = s > 0 ? q : [q[1], q[0], q[3], q[2]];
      b.quad(o[0], o[1], o[2], o[3], [0.62, 0.64, 0.66], FLAP);
      b.quad(o[3], o[2], o[1], o[0], [0.5, 0.52, 0.54], FLAP);
    }
  foil(
    [
      [0.5, -16.3, 4.0, -1.0, 0.1],
      [6.22, -19.2, 1.4, -1.65, 0.09],
    ],
    WHITE,
  );
  foil(
    [
      [0, -13.6, 6.0, -1.6, 0.1],
      [0, -18.9, 1.9, -7.55, 0.09],
    ],
    FIN,
    true,
  );
  // Wingtip fences.
  for (const s of [1, -1]) b.quad([-4.4, s * 17.05, -0.85], [-6.1, s * 17.08, -0.95], [-6.0, s * 17.08, 0.4], [-4.6, s * 17.05, 0.25], WHITE, DARK - 4);
  // Engines.
  for (const s of [1, -1]) {
    const e: [number, number][] = [
      [4.15, 0.86],
      [4.25, 1.02],
      [3.4, 1.18],
      [1.8, 1.16],
      [0.3, 0.9],
      [-0.6, 0.55],
    ];
    b.skin(
      e.map(([x, r]) => Array.from({ length: 14 }, (_, k): V3 => [x, s * 5.75 + Math.sin((k / 14) * 2 * Math.PI) * r, 1.72 - Math.cos((k / 14) * 2 * Math.PI) * r])),
      (r) => (r < 2 ? METAL : WHITE),
      PAINT,
    );
    const face = Array.from({ length: 14 }, (_, k): V3 => [4.0, s * 5.75 + Math.sin((k / 14) * 2 * Math.PI) * 0.88, 1.72 - Math.cos((k / 14) * 2 * Math.PI) * 0.88]);
    for (let k = 0; k < 14; k += 2) b.quad([4.02, s * 5.75, 1.72], face[k], face[k + 1], face[(k + 2) % 14], [0.05, 0.05, 0.06], DARK);
    b.box(-0.6, 2.6, s * 5.75 - 0.14, s * 5.75 + 0.14, 0.55, 1.0, WHITE, PAINT);
  }
  // Landing gear: legs and wheels that fold up into the belly.
  for (const [x, y, w] of [
    [11.3, 0, 0.18],
    [-1.35, -3.8, 0.42],
    [-1.35, 3.8, 0.42],
  ]) {
    b.box(x - 0.12, x + 0.12, y - 0.1, y + 0.1, 1.3, 3.0, METAL, LEG);
    b.box(x - 0.52, x + 0.52, y - w, y + w, 2.5, 3.55, [0.05, 0.05, 0.05], LEG, 0.12);
  }
  return b.done();
}

/** One of the commuter ferries that were alongside in four minutes. */
export function ferry(): Model {
  const b = new Builder();
  const hull: RGB = [0.16, 0.22, 0.42];
  const deck: RGB = [0.82, 0.84, 0.86];
  const ring = (z: number, k: number): V3[] => [
    [13 * k + 1.5, 0, z],
    [8.5 * k, 3.7 * k, z],
    [-12 * k, 4 * k, z],
    [-12 * k, -4 * k, z],
    [8.5 * k, -3.7 * k, z],
  ];
  const lo = ring(1, 0.93);
  const hi = ring(-1.6, 1);
  for (let k = 0; k < 5; k++) b.quad(hi[k], hi[(k + 1) % 5], lo[(k + 1) % 5], lo[k], hull, PAINT);
  b.quad(hi[0], hi[4], hi[3], hi[2], deck, PAINT);
  b.quad(hi[0], hi[2], hi[1], hi[0], deck, PAINT);
  b.box(-10.5, 7, -3.4, 3.4, -4.3, -1.6, deck, FERRY, 0.15);
  b.box(-6, 4.5, -2.2, 2.2, -6.4, -4.3, deck, FERRY, 0.25);
  return b.done();
}

/** An evacuation raft, and the slide it was. */
export function raft(): Model {
  const b = new Builder();
  b.box(-3.2, 3.2, -1.3, 1.3, -0.55, 0.25, [0.92, 0.72, 0.14], PAINT, 0.2);
  b.box(-2.8, 2.8, -0.9, 0.9, -0.6, -0.5, [0.14, 0.14, 0.15], PAINT);
  return b.done();
}

/** How deep the flaps hang at each lever position, radians and meters aft. */
export const flapAngle = (f: number) => {
  const a = [0, 10, 15, 20, 35];
  const i = Math.min(3, Math.floor(f));
  return (lerp(a[i], a[i + 1], f - i) * Math.PI) / 180;
};
export const legOut = (g: number) => smooth(0.05, 0.95, g);

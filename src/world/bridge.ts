import { SIZES, BASE, type Chunk } from "./unfold.ts";

/**
 * The George Washington Bridge, which they crossed at about 1,260 feet (it stands 604 tall).
 * Main span 3,500 ft, side spans 610 and 650 ft, roadway 119 ft wide, 212 ft of clearance.
 * It lies along 104.5 degrees, and its middle is over the river at 40.8517 N, 73.9527 W.
 */
export const GWB = { x: -228, y: 3520, heading: (104.5 * Math.PI) / 180, half: 533.4, west: 186, east: 198, top: 184, deck: 76 } as const;

const S = Math.sin(GWB.heading);
const C = Math.cos(GWB.heading);

/** Along the bridge toward New York, and across it toward the north. */
export const toBridge = (x: number, y: number) => ({ s: (x - GWB.x) * S + (y - GWB.y) * C, c: -(x - GWB.x) * C + (y - GWB.y) * S });

/** Height of the main cables at a distance from the middle. */
export function cableAt(s: number): number {
  const a = Math.abs(s);
  if (a <= GWB.half) return 88 + (GWB.top - 4 - 88) * (a / GWB.half) ** 2;
  const reach = s < 0 ? GWB.west : GWB.east;
  const k = Math.min(1, (a - GWB.half) / reach);
  return GWB.top - 4 + (GWB.deck + 3 - GWB.top + 4) * k - 9 * Math.sin(Math.PI * k);
}

const deckAt = (s: number) => GWB.deck - 5 * (Math.min(Math.abs(s), 900) / 900) ** 2;

export function hitsBridge(x: number, y: number, z: number, r: number): boolean {
  const { s, c } = toBridge(x, y);
  const a = Math.abs(s);
  if (Math.abs(c) > 21 + r || a > GWB.half + 210 + r || z > GWB.top + r) return false;
  const d = deckAt(s);
  if (z > d - 13 - r && z < d + 2 + r) return true;
  if (Math.abs(a - GWB.half) < 9 + r) return true;
  // Cables and ropes, as two curtains.
  return z > d && z < cableAt(s) + r * 0.3 && Math.abs(Math.abs(c) - 16) < 1 + r * 0.6;
}

export function bridgeChunk(): Chunk {
  const v: number[] = [];
  const idx: number[] = [];
  const upTo = new Uint32Array(SIZES.length);
  let lattice = 0;
  const corner = (s: number, c: number, z: number, top: number) => {
    v.push(s * S - c * C, s * C + c * S, z, lattice, top);
    return v.length / 5 - 1;
  };
  const quad = (a: number, b: number, c: number, d: number) => idx.push(a, b, c, a, c, d);
  /** A box between two ends that may differ in height and thickness. */
  const beam = (s0: number, s1: number, c0: number, c1: number, lo0: number, hi0: number, lo1: number, hi1: number) => {
    const p = [corner(s0, c0, lo0, 0), corner(s1, c0, lo1, 0), corner(s1, c1, lo1, 0), corner(s0, c1, lo0, 0), corner(s0, c0, hi0, 1), corner(s1, c0, hi1, 1), corner(s1, c1, hi1, 1), corner(s0, c1, hi0, 1)];
    quad(p[0], p[1], p[5], p[4]);
    quad(p[1], p[2], p[6], p[5]);
    quad(p[2], p[3], p[7], p[6]);
    quad(p[3], p[0], p[4], p[7]);
    quad(p[4], p[5], p[6], p[7]);
    quad(p[3], p[2], p[1], p[0]);
  };
  /** A post that narrows toward the top. */
  const post = (s: number, c: number, ws0: number, wc0: number, ws1: number, wc1: number, z0: number, z1: number) => {
    const a = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    const b = a.map(([i, j]) => corner(s + (i * ws0) / 2, c + (j * wc0) / 2, z0, 0));
    const t = a.map(([i, j]) => corner(s + (i * ws1) / 2, c + (j * wc1) / 2, z1, 1));
    for (let k = 0; k < 4; k++) quad(b[k], b[(k + 1) % 4], t[(k + 1) % 4], t[k]);
    quad(t[0], t[1], t[2], t[3]);
  };
  const mark = (size: number) => {
    for (let i = 0; i < SIZES.length; i++) if (SIZES[i] <= size) upTo[i] = idx.length;
  };

  // Decks. The upper one is the wide roadway, the lower one hangs in the truss under it.
  const L0 = -GWB.half - GWB.west;
  const L1 = GWB.half + GWB.east;
  const n = 30;
  for (let i = 0; i < n; i++) {
    const a = L0 + ((L1 - L0) * i) / n;
    const b = L0 + ((L1 - L0) * (i + 1)) / n;
    const [za, zb] = [deckAt(a), deckAt(b)];
    lattice = 0;
    beam(a, b, -18.1, 18.1, za - 1.8, za, zb - 1.8, zb);
    beam(a, b, -16.5, 16.5, za - 11, za - 9.8, zb - 11, zb - 9.8);
    lattice = 1;
    for (const c of [-16.4, 16]) beam(a, b, c, c + 0.4, za - 9.8, za - 1.8, zb - 9.8, zb - 1.8);
  }
  // Towers: two braced legs each, joined over and under the road.
  for (const s of [-GWB.half, GWB.half]) {
    lattice = 0;
    post(s, 0, 30, 58, 28, 56, -2, 6);
    lattice = 1;
    for (const c of [-19.5, 19.5]) {
      post(s, c, 17, 12.5, 15.4, 11.4, 6, 74);
      post(s, c, 15.4, 11.4, 13, 9.6, 74, 178);
    }
    beam(s - 6.4, s + 6.4, -15, 15, 163, 178, 163, 178);
    beam(s - 6.4, s + 6.4, -14, 14, 48, 62, 48, 62);
    // The arches under the crossbeams, in three steps.
    for (const [w, z] of [
      [2.6, 156],
      [5.2, 159.6],
      [8.4, 161.6],
    ])
      for (const k of [-1, 1]) {
        const e = 14.8 * k;
        beam(s - 6, s + 6, Math.min(e, e - w * k), Math.max(e, e - w * k), z, 163.2, z, 163.2);
      }
    lattice = 0;
    beam(s - 7.6, s + 7.6, -26, 26, 178, 184, 178, 184);
  }
  mark(1e9);
  // Four main cables, drawn as two pairs.
  const m = 48;
  for (const c of [-17, 15.8])
    for (let i = 0; i < m; i++) {
      const a = L0 + ((L1 - L0) * i) / m;
      const b = L0 + ((L1 - L0) * (i + 1)) / m;
      const [za, zb] = [cableAt(a), cableAt(b)];
      beam(a, b, c, c + 1.2, za - 0.9, za + 0.5, zb - 0.9, zb + 0.5);
    }
  mark(23);
  // Ropes, every 60 feet, only seen up close.
  for (const c of [-16.6, 16.2])
    for (let s = -GWB.half + 18.3; s < GWB.half - 10; s += 18.3) if (cableAt(s) - deckAt(s) > 2) post(s, c + 0.2, 0.5, 0.5, 0.5, 0.5, deckAt(s), cableAt(s));
  mark(11);

  const k = v.length / 5;
  const buf = new ArrayBuffer(k * 16);
  const i16 = new Int16Array(buf);
  const u16 = new Uint16Array(buf);
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < k; i++) {
    i16[i * 8] = Math.round(v[i * 5] * 4);
    i16[i * 8 + 1] = Math.round(v[i * 5 + 1] * 4);
    u16[i * 8 + 2] = Math.round((v[i * 5 + 2] + BASE) * 10);
    u16[i * 8 + 3] = BASE * 10;
    u16[i * 8 + 4] = (GWB.top + BASE) * 10;
    u8[i * 16 + 10] = 0;
    u8[i * 16 + 11] = 6;
    u8[i * 16 + 12] = v[i * 5 + 3] ? 200 : 20;
    u8[i * 16 + 13] = v[i * 5 + 4] * 255;
  }
  return { x: GWB.x, y: GWB.y, r: 740, hi: GWB.top, vertices: buf, indices: new Uint16Array(idx), upTo };
}

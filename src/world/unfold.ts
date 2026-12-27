/** Opens public/world/world.bin (made by tools/world/mesh.py) into buffers the graphics chip can draw. */

export interface Tile {
  x: number;
  y: number;
  size: number;
  /** Where its picture is in tiles.bin. */
  at: number;
  len: number;
}

export interface Range {
  /** Center and reach, meters. */
  x: number;
  y: number;
  r: number;
  lo: number;
  hi: number;
  first: number;
  count: number;
}

export interface Terrain {
  /** x, y, z as floats, then u, v and layer as 16-bit numbers: 20 bytes a corner. */
  vertices: ArrayBuffer;
  indices: Uint32Array;
  ranges: Range[];
}

export interface Chunk {
  x: number;
  y: number;
  r: number;
  hi: number;
  /** 16 bytes a corner; see VERTEX below. */
  vertices: ArrayBuffer;
  indices: Uint16Array | Uint32Array;
  /** How many indices to draw to include everything at least SIZES[i] meters big. */
  upTo: Uint32Array;
}

export interface World {
  tiles: Tile[];
  shore: { at: number; len: number; cols: number; size: number };
  terrain: Terrain;
  chunks: Chunk[];
  solid: Grid;
  land: Grid;
}

/** Heights on a grid, stored as square roots so the ground gets the detail. Row 0 is north. */
export interface Grid {
  x0: number;
  y1: number;
  step: number;
  w: number;
  h: number;
  v: Uint8Array;
}

export const SIZES = [64, 45, 32, 23, 16, 11, 8, 0];
export const BASE = 100;

const unplane = (b: Uint8Array) => {
  const n = b.length >> 1;
  const o = new Uint16Array(n);
  for (let i = 0; i < n; i++) o[i] = b[i] | (b[i + n] << 8);
  return o;
};
const unzig = (v: number) => (v & 1 ? -((v + 1) >> 1) : v >> 1);

export function unfold(buf: ArrayBuffer): World {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x424e5531) throw new Error("world.bin is not a world");
  const jl = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jl)));
  const at0 = 8 + jl;
  const bytes = (k: string) => new Uint8Array(buf, at0 + head.index[k][0], head.index[k][1] * +head.index[k][2].slice(1));
  const u16 = (k: string) => new Uint16Array(buf.slice(at0 + head.index[k][0], at0 + head.index[k][0] + head.index[k][1] * 2));

  const tiles: Tile[] = head.tiles.map((t: number[]) => ({ x: t[0], y: t[1], size: t[2], at: t[3], len: t[4] }));
  const grid = (g: number[], v: Uint8Array): Grid => ({ x0: g[0], y1: g[1], step: g[2], w: g[3], h: g[4], v: v.slice() });
  return {
    tiles,
    shore: { at: head.shore[0], len: head.shore[1], cols: head.shore[2], size: head.shore[3] },
    terrain: terrain(tiles, u16("tn"), bytes("tx"), bytes("ty"), unplane(bytes("tz")), unplane(bytes("ti"))),
    chunks: chunks(head.chunks, u16("cn"), bytes("rn"), unplane(bytes("rs")), unplane(bytes("rt")), bytes("pz"), bytes("ps"), unplane(bytes("vx")), unplane(bytes("vy")), bytes("vs"), unplane(bytes("ri"))),
    solid: grid(head.solid, bytes("solid")),
    land: grid(head.land, bytes("land")),
  };
}

/** The biggest tiles are sampled twice as finely. */
const gridOf = (t: Tile) => (t.size > 768 ? 128 : 64);
/** Pictures carry an 8-pixel border so neighbors blend. */
const U0 = 8 / 512;
const U1 = 1 - 2 * U0;

function terrain(tiles: Tile[], tn: Uint16Array, tx: Uint8Array, ty: Uint8Array, tz: Uint16Array, ti: Uint16Array): Terrain {
  // Skirts hang from every edge corner, so count those first.
  let nv = 0;
  let ni = 0;
  for (let k = 0, v = 0; k < tiles.length; k++) {
    const n = tn[k * 2];
    const GRID = gridOf(tiles[k]);
    let edge = 0;
    for (let i = v; i < v + n; i++) {
      edge += +(tx[i] === 0) + +(tx[i] === GRID) + +(ty[i] === 0) + +(ty[i] === GRID);
    }
    nv += n + edge;
    ni += tn[k * 2 + 1] * 3 + (edge - 4) * 6;
    v += n;
  }
  const vertices = new ArrayBuffer(nv * 20);
  const f = new Float32Array(vertices);
  const s = new Uint16Array(vertices);
  const indices = new Uint32Array(ni);
  const ranges: Range[] = [];
  let v = 0;
  let q = 0;
  let o = 0;
  let w = 0;
  let GRID = 64;
  const put = (x: number, y: number, z: number, gx: number, gy: number, layer: number) => {
    f[o * 5] = x;
    f[o * 5 + 1] = y;
    f[o * 5 + 2] = z;
    s[o * 10 + 6] = Math.round((U0 + (gx / GRID) * U1) * 65535);
    s[o * 10 + 7] = Math.round((U0 + (gy / GRID) * U1) * 65535);
    s[o * 10 + 8] = layer;
    return o++;
  };
  for (let k = 0; k < tiles.length; k++) {
    const t = tiles[k];
    GRID = gridOf(t);
    const n = tn[k * 2];
    const m = tn[k * 2 + 1] * 3;
    const first = w;
    const base = o;
    let lo = 1e9;
    let hi = -1e9;
    let z = 0;
    const zs: number[] = [];
    for (let i = 0; i < n; i++) {
      z += unzig(tz[v + i]);
      const h = z / 10;
      zs.push(h);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      put(t.x + (tx[v + i] / GRID - 0.5) * t.size, t.y - (ty[v + i] / GRID - 0.5) * t.size, h, tx[v + i], ty[v + i], k);
    }
    for (let i = 0; i < m; i += 3) {
      const a = ti[q + i];
      const b = ti[q + i + 1];
      const c = ti[q + i + 2];
      // Grid rows run south, so counterclockwise from above flips.
      const cr = (tx[v + b] - tx[v + a]) * (ty[v + c] - ty[v + a]) - (ty[v + b] - ty[v + a]) * (tx[v + c] - tx[v + a]);
      indices[w++] = base + a;
      indices[w++] = base + (cr < 0 ? b : c);
      indices[w++] = base + (cr < 0 ? c : b);
    }
    // Neighbors sample the ground at different steps, most of all on cliffs.
    const drop = t.size / 40 + (hi - lo) * 0.35;
    const side = (on: (i: number) => boolean, key: (i: number) => number, out: boolean) => {
      const e: number[] = [];
      for (let i = 0; i < n; i++) if (on(i)) e.push(i);
      e.sort((a, b) => key(a) - key(b));
      const down = e.map((i) => put(t.x + (tx[v + i] / GRID - 0.5) * t.size, t.y - (ty[v + i] / GRID - 0.5) * t.size, zs[i] - drop, tx[v + i], ty[v + i], k));
      for (let j = 0; j + 1 < e.length; j++) {
        const [a, b, c, d] = [base + e[j], base + e[j + 1], down[j], down[j + 1]];
        const tri = out ? [a, c, b, b, c, d] : [a, b, c, b, d, c];
        for (const x of tri) indices[w++] = x;
      }
    };
    side((i) => ty[v + i] === 0, (i) => tx[v + i], false);
    side((i) => ty[v + i] === GRID, (i) => tx[v + i], true);
    side((i) => tx[v + i] === 0, (i) => ty[v + i], true);
    side((i) => tx[v + i] === GRID, (i) => ty[v + i], false);
    ranges.push({ x: t.x, y: t.y, r: t.size * 0.7072, lo: lo - drop, hi, first, count: w - first });
    v += n;
    q += m;
  }
  return { vertices, indices: indices.subarray(0, w), ranges };
}

/**
 * VERTEX: int16 x, y (quarter meters from the chunk's center); uint16 z, foot and roof heights
 * (tenths of a meter above -100); uint8 shade (how high the shadow reaches, 2 m steps above the
 * foot), style, seed, and whether this is the top of the wall.
 */
function chunks(heads: number[][], cn: Uint16Array, rn: Uint8Array, rs: Uint16Array, rt: Uint16Array, pz: Uint8Array, ps: Uint8Array, vx: Uint16Array, vy: Uint16Array, vs: Uint8Array, ri: Uint16Array): Chunk[] {
  const np = rn.length;
  const col = (k: number) => unplane(pz.subarray(k * np * 2, (k + 1) * np * 2));
  const zb = col(0);
  const zl = col(1);
  const zh = col(2);
  const out: Chunk[] = [];
  let p = 0;
  let r = 0;
  let v = 0;
  let q = 0;
  for (let k = 0; k < heads.length; k++) {
    // Size up this chunk.
    let nv = 0;
    let ni = 0;
    let rr = r;
    for (let i = p; i < p + cn[k]; i++) {
      const open = rn[i] >> 7;
      let m = 0;
      for (let j = 0; j < (rn[i] & 127); j++) {
        m += rs[rr];
        ni += (rs[rr++] - open) * 6;
      }
      nv += m * 2;
      ni += open ? 0 : rt[i] ? rt[i] * 3 : 6;
    }
    const buf = new ArrayBuffer(nv * 16);
    const i16 = new Int16Array(buf);
    const u16 = new Uint16Array(buf);
    const u8 = new Uint8Array(buf);
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const upTo = new Uint32Array(SIZES.length);
    let o = 0;
    let w = 0;
    let hi = 0;
    let reach = 0;
    for (let i = p; i < p + cn[k]; i++) {
      const open = rn[i] >> 7;
      const base = zb[i];
      const lo = Math.max(0, base - (zl[i] - 32768));
      const top = base + zh[i];
      const start = o;
      hi = Math.max(hi, top / 10 - BASE);
      let x0 = 1e9;
      let x1 = -1e9;
      let y0 = 1e9;
      let y1 = -1e9;
      let m = 0;
      for (let j = 0; j < (rn[i] & 127); j++) {
        const n = rs[r++];
        let x = 0;
        let y = 0;
        const s0 = o;
        for (let a = 0; a < n; a++) {
          x += unzig(vx[v]);
          y += unzig(vy[v]);
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
          for (let e = 0; e < 2; e++, o++) {
            i16[o * 8] = x;
            i16[o * 8 + 1] = y;
            u16[o * 8 + 2] = e ? top : lo;
            u16[o * 8 + 3] = base;
            u16[o * 8 + 4] = top;
            u8[o * 16 + 10] = vs[v];
            u8[o * 16 + 11] = ps[i];
            u8[o * 16 + 12] = ps[np + i];
            u8[o * 16 + 13] = e ? 255 : 0;
          }
          v++;
        }
        for (let a = 0; a < n - open; a++) {
          const b = (a + 1) % n;
          const A = s0 + a * 2;
          const B = s0 + b * 2;
          idx[w++] = A;
          idx[w++] = B;
          idx[w++] = B + 1;
          idx[w++] = A;
          idx[w++] = B + 1;
          idx[w++] = A + 1;
        }
        m += n;
      }
      if (!open) {
        if (rt[i]) for (let a = 0; a < rt[i] * 3; a++) idx[w++] = start + ri[q++] * 2 + 1;
        else for (const a of [0, 1, 2, 0, 2, 3]) idx[w++] = start + a * 2 + 1;
      }
      reach = Math.max(reach, Math.hypot(Math.max(-x0, x1), Math.max(-y0, y1)) / 4);
      const wide = Math.min((Math.hypot(x1 - x0, y1 - y0) / 4) * 0.7, 150);
      const size = ps[i] === 5 || ps[i] === 7 ? Math.sqrt(wide * 10) : Math.sqrt((wide * (top - lo)) / 10);
      for (let s = 0; s < SIZES.length; s++) if (size >= SIZES[s]) upTo[s] = w;
    }
    // Sorted big to small, but not perfectly: a size includes everything before it.
    for (let s = 1; s < SIZES.length; s++) upTo[s] = Math.max(upTo[s], upTo[s - 1]);
    p += cn[k];
    out.push({ x: heads[k][0], y: heads[k][1], r: reach, hi, vertices: buf, indices: idx, upTo });
  }
  return out;
}

export function heightAt(g: Grid, x: number, y: number): number {
  const c = Math.floor((x - g.x0) / g.step);
  const r = Math.floor((g.y1 - y) / g.step);
  if (c < 0 || r < 0 || c >= g.w || r >= g.h) return -1;
  const v = g.v[r * g.w + c] / 12;
  return v * v;
}

/** The top of whatever is there: roof, pier, hill or water. */
export function solidAt(w: Pick<World, "solid" | "land">, x: number, y: number): number {
  const h = heightAt(w.solid, x, y);
  return h >= 0 ? h : Math.max(0, heightAt(w.land, x, y));
}

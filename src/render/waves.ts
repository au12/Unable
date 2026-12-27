import { rng } from "../sim/math.ts";

/**
 * One tile of river surface as a picture: slope east, slope north, how much slope the smaller
 * copies have lost, and a noise for gusts and foam. The third channel is what keeps far water
 * glittering instead of turning into a mirror.
 */
export function makeWaves(n = 256): { levels: Uint8Array[]; size: number } {
  const rand = rng(1549);
  const sx = new Float32Array(n * n);
  const sy = new Float32Array(n * n);
  const up = new Float32Array(n * n);
  const count = 60;
  for (let k = 0; k < count; k++) {
    // Whole numbers of waves across the tile, mostly running down the wind (southeast).
    const m = 2.6 * Math.pow(13, k / count);
    const dir = -0.72 + (rand() + rand() + rand() - 1.5) * (0.7 + (0.9 * k) / count);
    const kx = Math.round(Math.cos(dir) * m);
    const ky = Math.round(Math.sin(dir) * m);
    const q = Math.hypot(kx, ky);
    if (!q) continue;
    const amp = 1 / Math.pow(q, 0.62);
    const ph = rand() * 6.2832;
    const fx = (kx * 6.2832) / n;
    const fy = (ky * 6.2832) / n;
    const ax = (amp * kx) / q;
    const ay = (amp * ky) / q;
    const h = (amp / q) * 9;
    for (let y = 0; y < n; y++) {
      let a = ph + fy * y;
      const row = y * n;
      for (let x = 0; x < n; x++, a += fx) {
        const c = Math.cos(a);
        sx[row + x] += ax * c;
        sy[row + x] += ay * c;
        up[row + x] += h * Math.sin(a);
      }
    }
  }
  // Real waves have sharp crests and long flat troughs.
  let hh = 0;
  for (let i = 0; i < n * n; i++) hh += up[i] * up[i];
  hh = 0.62 / Math.sqrt(hh / (n * n));
  let sum = 0;
  for (let i = 0; i < n * n; i++) {
    const e = Math.exp(Math.min(2.2, up[i] * hh));
    sx[i] *= e;
    sy[i] *= e;
    sum += sx[i] * sx[i] + sy[i] * sy[i];
  }
  const k = 0.16 / Math.sqrt(sum / (n * n));
  // Fractal noise for foam and gusts, tileable.
  const foam = new Float32Array(n * n);
  let tot = 0;
  for (let o = 0; o < 6; o++) {
    const g = 4 << o;
    const w = Math.pow(0.62, o);
    tot += w;
    const v = Float32Array.from({ length: g * g }, () => rand());
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const fx = (x / n) * g;
        const fy = (y / n) * g;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = (fx - x0) * (fx - x0) * (3 - 2 * (fx - x0));
        const ty = (fy - y0) * (fy - y0) * (3 - 2 * (fy - y0));
        const at = (i: number, j: number) => v[(j % g) * g + (i % g)];
        foam[y * n + x] += w * ((at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty);
      }
  }
  // Level by level: average the slopes, and keep the average of their squares.
  let X: Float32Array = new Float32Array(n * n);
  let Y: Float32Array = new Float32Array(n * n);
  let S: Float32Array = new Float32Array(n * n);
  let A: Float32Array = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    X[i] = Math.max(-0.5, Math.min(0.5, sx[i] * k));
    Y[i] = Math.max(-0.5, Math.min(0.5, sy[i] * k));
    S[i] = X[i] * X[i] + Y[i] * Y[i];
    A[i] = foam[i] / tot;
  }
  const levels: Uint8Array[] = [];
  for (let m = n; m >= 1; m >>= 1) {
    const o = new Uint8Array(m * m * 4);
    for (let i = 0; i < m * m; i++) {
      o[i * 4] = Math.round((X[i] + 0.5) * 255);
      o[i * 4 + 1] = Math.round((Y[i] + 0.5) * 255);
      // Lost slope variance, scaled so that one is the whole of it.
      o[i * 4 + 2] = Math.min(255, Math.round((Math.max(0, S[i] - X[i] * X[i] - Y[i] * Y[i]) / 0.0256) * 255));
      o[i * 4 + 3] = Math.max(0, Math.min(255, Math.round((A[i] - 0.5) * 2.2 * 127 + 127)));
    }
    levels.push(o);
    if (m === 1) break;
    const h = m >> 1;
    const half = (s: Float32Array) => {
      const d = new Float32Array(h * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) d[y * h + x] = (s[y * 2 * m + x * 2] + s[y * 2 * m + x * 2 + 1] + s[(y * 2 + 1) * m + x * 2] + s[(y * 2 + 1) * m + x * 2 + 1]) / 4;
      return d;
    };
    X = half(X);
    Y = half(Y);
    S = half(S);
    A = half(A);
  }
  return { levels, size: n };
}

import { Program, type GL } from "./gl.ts";

const VS = `
layout(location=0) in highp vec4 a_s; // from and to, pixels
layout(location=1) in highp vec2 a_k; // half width, and what it is: 0 ink, above 0 its dark edge, below 0 a plate
layout(location=2) in vec4 a_c;
uniform vec3 u_px; // two over the picture's size, and how far a dark edge reaches
out highp vec3 v_e;
flat out highp vec2 v_k;
flat out mediump vec4 v_c;
void main() {
  vec2 d = a_s.zw - a_s.xy;
  float l = length(d);
  d = l > 1e-4 ? d / l : vec2(1.0, 0.0);
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  float r = a_k.x + (a_k.y > 0.0 ? u_px.z : 0.0) + 1.0;
  vec2 e = q * vec2(l * 0.5 + (a_k.y < 0.0 ? 1.0 : r), r);
  vec2 p = (a_s.xy + a_s.zw) * 0.5 + d * e.x + vec2(-d.y, d.x) * e.y;
  v_e = vec3(e, l * 0.5);
  v_k = a_k;
  v_c = a_c;
  gl_Position = vec4(p.x * u_px.x - 1.0, 1.0 - p.y * u_px.y, 0.0, 1.0);
}`;
const FS = `
precision mediump float;
in highp vec3 v_e;
flat in highp vec2 v_k;
flat in mediump vec4 v_c;
uniform highp vec3 u_px;
out vec4 color;
void main() {
  if (v_k.y < 0.0) {
    // A plate with round corners.
    highp vec2 q = abs(v_e.xy) - vec2(v_e.z, v_k.x) - v_k.y;
    highp float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) + v_k.y;
    color = vec4(v_c.rgb, 1.0) * v_c.a * clamp(0.5 - d, 0.0, 1.0);
    return;
  }
  highp float d = length(vec2(max(abs(v_e.x) - v_e.z, 0.0), v_e.y)) - v_k.x;
  // The soft dark edge keeps a stroke readable over snow and glare.
  if (v_k.y > 0.0) {
    float edge = clamp(1.0 - d / u_px.z, 0.0, 1.0);
    color = vec4(0.008, 0.02, 0.016, 1.0) * v_c.a * v_k.y * edge * (2.0 - edge);
  } else color = vec4(v_c.rgb, 1.0) * v_c.a * clamp(0.5 - d, 0.0, 1.0);
}`;

/**
 * Letters as pen strokes, 6 high, y down: the width, then moves (M), lines (L) and curves (C). Round where a pen is
 * round, and a 1, a 7 and a 0 that nobody mixes up at a glance.
 */
const G: Record<string, string> = {
  "0": "4 M2 0 C3.4 0 4 1 4 2.2 L4 3.8 C4 5 3.4 6 2 6 C.6 6 0 5 0 3.8 L0 2.2 C0 1 .6 0 2 0",
  "1": "4 M.8 1.3 L2.5 0 L2.5 6",
  "2": "4 M.2 1.7 C.2 .6 1 0 2 0 C3.1 0 3.8 .7 3.8 1.7 C3.8 2.6 3.2 3.2 2.4 3.9 L.1 6 L4 6",
  "3": "4 M.3 .9 C.7 .3 1.3 0 2 0 C3 0 3.7 .6 3.7 1.5 C3.7 2.4 3 2.85 1.6 2.85 C3.1 2.85 4 3.4 4 4.4 C4 5.4 3.1 6 2 6 C1.1 6 .4 5.6 0 4.9",
  "4": "4 M3 6 L3 0 L0 4.2 L4 4.2",
  "5": "4 M3.6 0 L.7 0 L.4 2.7 C.9 2.3 1.4 2.2 2 2.2 C3.2 2.2 4 2.9 4 4.1 C4 5.2 3.1 6 1.9 6 C1.1 6 .4 5.7 0 5.1",
  "6": "4 M3.6 .7 C3.2 .2 2.7 0 2.1 0 C.7 0 0 1.3 0 3.3 C0 5.1 .8 6 2 6 C3.2 6 4 5.2 4 4.1 C4 3 3.2 2.3 2.1 2.3 C1.1 2.3 .3 2.9 0 3.7",
  "7": "4 M0 0 L4 0 L1.5 6",
  "8": "4 M2 2.8 C1 2.8 .3 2.2 .3 1.4 C.3 .6 1 0 2 0 C3 0 3.7 .6 3.7 1.4 C3.7 2.2 3 2.8 2 2.8 C.8 2.8 0 3.5 0 4.4 C0 5.4 .8 6 2 6 C3.2 6 4 5.4 4 4.4 C4 3.5 3.2 2.8 2 2.8",
  "9": "4 M.4 5.3 C.8 5.8 1.3 6 1.9 6 C3.3 6 4 4.7 4 2.7 C4 .9 3.2 0 2 0 C.8 0 0 .8 0 1.9 C0 3 .8 3.7 1.9 3.7 C2.9 3.7 3.7 3.1 4 2.3",
  A: "4.2 M0 6 L2.1 0 L4.2 6 M.75 4 L3.45 4",
  B: "3.8 M0 0 L0 6 L2.2 6 C3.2 6 3.8 5.4 3.8 4.4 C3.8 3.5 3.2 2.9 2.2 2.9 L0 2.9 M2.2 2.9 C3 2.9 3.5 2.3 3.5 1.5 C3.5 .6 3 0 2.1 0 L0 0",
  C: "4 M4 1.4 C3.7 .5 3 0 2.1 0 C.8 0 0 1.2 0 3 C0 4.8 .8 6 2.1 6 C3 6 3.7 5.5 4 4.6",
  D: "4 M0 0 L0 6 L1.6 6 C3.2 6 4 4.9 4 3 C4 1.1 3.2 0 1.6 0 L0 0",
  E: "3.4 M3.4 0 L0 0 L0 6 L3.4 6 M0 2.9 L2.9 2.9",
  F: "3.4 M3.4 0 L0 0 L0 6 M0 2.9 L2.9 2.9",
  G: "4.1 M4 1.4 C3.7 .5 3 0 2.1 0 C.8 0 0 1.2 0 3 C0 4.8 .8 6 2.1 6 C3.3 6 4.1 5.2 4.1 3.3 L2.4 3.3",
  H: "4 M0 0 L0 6 M4 0 L4 6 M0 2.9 L4 2.9",
  I: "0 M0 0 L0 6",
  J: "3 M3 0 L3 4.3 C3 5.4 2.4 6 1.5 6 C.6 6 0 5.4 0 4.5",
  K: "3.9 M0 0 L0 6 M3.7 0 L0 3.7 M1.3 2.4 L3.9 6",
  L: "3.2 M0 0 L0 6 L3.2 6",
  M: "4.6 M0 6 L0 0 L2.3 3.6 L4.6 0 L4.6 6",
  N: "4 M0 6 L0 0 L4 6 L4 0",
  O: "4.4 M2.2 0 C3.6 0 4.4 1.2 4.4 3 C4.4 4.8 3.6 6 2.2 6 C.8 6 0 4.8 0 3 C0 1.2 .8 0 2.2 0",
  P: "3.7 M0 6 L0 0 L2.1 0 C3.1 0 3.7 .7 3.7 1.7 C3.7 2.7 3.1 3.4 2.1 3.4 L0 3.4",
  Q: "4.4 M2.2 0 C3.6 0 4.4 1.2 4.4 3 C4.4 4.8 3.6 6 2.2 6 C.8 6 0 4.8 0 3 C0 1.2 .8 0 2.2 0 M2.7 4.5 L4.4 6.4",
  R: "3.9 M0 6 L0 0 L2.1 0 C3.1 0 3.7 .7 3.7 1.6 C3.7 2.6 3.1 3.2 2.1 3.2 L0 3.2 M2.2 3.2 L3.9 6",
  S: "3.9 M3.7 1.1 C3.4 .4 2.8 0 2 0 C.9 0 .2 .6 .2 1.5 C.2 2.4 .9 2.7 2 2.95 C3.2 3.2 3.9 3.6 3.9 4.5 C3.9 5.4 3.1 6 2 6 C1 6 .3 5.6 0 4.8",
  T: "4 M0 0 L4 0 M2 0 L2 6",
  U: "4 M0 0 L0 3.8 C0 5.2 .8 6 2 6 C3.2 6 4 5.2 4 3.8 L4 0",
  V: "4.2 M0 0 L2.1 6 L4.2 0",
  W: "5.4 M0 0 L1.35 6 L2.7 1.6 L4.05 6 L5.4 0",
  X: "4 M0 0 L4 6 M4 0 L0 6",
  Y: "4 M0 0 L2 3.1 L4 0 M2 3.1 L2 6",
  Z: "3.8 M0 0 L3.8 0 L0 6 L3.8 6",
  "-": "2.6 M0 3 L2.6 3",
  "+": "3 M0 3 L3 3 M1.5 1.5 L1.5 4.5",
  ".": "0 M0 6 L0 6",
  "/": "2.6 M2.6 0 L0 6",
  " ": "1.4",
};
/** One letter: its width, and its strokes as x0 y0 x1 y1, coarse for small ones and fine for large. */
interface Glyph {
  w: number;
  coarse: Float32Array;
  fine: Float32Array;
}
const cut = (d: string, parts: number) => {
  const o: number[] = [];
  let [x, y] = [0, 0];
  const to = (a: number, b: number) => {
    o.push(x, y, a, b);
    [x, y] = [a, b];
  };
  for (const m of d.matchAll(/([MLC])([^MLC]*)/g)) {
    const n = m[2].trim().split(/\s+/).map(Number);
    if (m[1] === "M") [x, y] = n;
    else if (m[1] === "L") to(n[0], n[1]);
    else {
      const [a, b] = [x, y];
      for (let i = 1; i <= parts; i++) {
        const t = i / parts;
        const u = 1 - t;
        const f = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
        to(f[0] * a + f[1] * n[0] + f[2] * n[2] + f[3] * n[4], f[0] * b + f[1] * n[1] + f[2] * n[3] + f[3] * n[5]);
      }
    }
  }
  return new Float32Array(o);
};
const GLYPHS: (Glyph | undefined)[] = [];
for (const [c, d] of Object.entries(G)) GLYPHS[c.charCodeAt(0)] = { w: parseFloat(d), coarse: cut(d, 3), fine: cut(d, 7) };
/** Between letters. */
const GAP = 1.9;

const WORDS = 7;

/**
 * Collects thin strokes, letters and plates for one frame and draws them in a single call. Every stroke is one small
 * rectangle that the chip stretches from end to end; its dark edge is a second one, before the ink of all its neighbors.
 */
export class Lines {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly max: number;
  private readonly f: Float32Array;
  private readonly u: Uint32Array;
  /** Strokes so far, and where this layer began. */
  private n = 0;
  private from = 0;
  /** Current pen: half width in pixels, color as 0xAABBGGRR, and how dark the edge around it is. */
  w = 0.9;
  c = 0xff66ff5a;
  edge = 0.62;
  /** How far the dark edge reaches, pixels. */
  reach = 3;

  constructor(gl: GL, max = 1900) {
    this.gl = gl;
    this.max = max;
    this.p = new Program(gl, VS, FS, "lines");
    // Every layer is there twice: edges and plates, then ink.
    const buf = new ArrayBuffer(max * 2 * WORDS * 4);
    this.f = new Float32Array(buf);
    this.u = new Uint32Array(buf);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, buf.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, WORDS * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, WORDS * 4, 16);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, WORDS * 4, 24);
    for (let i = 0; i < 3; i++) gl.vertexAttribDivisor(i, 1);
    gl.bindVertexArray(null);
  }

  begin() {
    this.n = this.from = 0;
  }

  /** What comes now lies on top of what came before: its plates cover it. */
  layer() {
    const { f, from, n } = this;
    const more = n - from;
    if (!more) return;
    f.copyWithin(n * WORDS, from * WORDS, n * WORDS);
    // The first copy keeps edges and plates, the second only the ink.
    for (let i = n; i < n + more; i++) {
      const o = i * WORDS + 5;
      if (f[o] < 0) f[o - 1] = -9;
      f[o] = 0;
    }
    this.n = this.from = n + more;
  }

  /** A pen color from red, green, blue and strength, 0 to 1. */
  ink(r: number, g: number, b: number, a: number) {
    this.c = ((Math.round(a * 255) << 24) | (Math.round(b * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(r * 255)) >>> 0;
  }

  private put(x0: number, y0: number, x1: number, y1: number, w: number, k: number) {
    // Room for the ink copy of this layer as well.
    if (this.n * 2 - this.from + 2 > this.max * 2) return;
    const o = this.n++ * WORDS;
    const { f } = this;
    f[o] = x0;
    f[o + 1] = y0;
    f[o + 2] = x1;
    f[o + 3] = y1;
    f[o + 4] = w;
    f[o + 5] = k;
    this.u[o + 6] = this.c;
  }

  line(x0: number, y0: number, x1: number, y1: number) {
    this.put(x0, y0, x1, y1, this.w, Math.max(this.edge, 1e-4));
  }

  /** A filled rectangle with round corners, under the strokes of its layer. */
  plate(x: number, y: number, w: number, h: number, r: number) {
    this.put(x, y + h / 2, x + w, y + h / 2, h / 2, -Math.max(0.01, Math.min(r, w / 2, h / 2)));
  }

  circle(x: number, y: number, r: number, parts = 16) {
    let px = x + r;
    let py = y;
    for (let i = 1; i <= parts; i++) {
      const a = (i / parts) * Math.PI * 2;
      const nx = x + Math.cos(a) * r;
      const ny = y + Math.sin(a) * r;
      this.line(px, py, nx, ny);
      px = nx;
      py = ny;
    }
  }

  /** The outline of a plate. */
  frame(x: number, y: number, w: number, h: number, r: number) {
    this.line(x + r, y, x + w - r, y);
    this.line(x + w - r, y, x + w, y + r);
    this.line(x + w, y + r, x + w, y + h - r);
    this.line(x + w, y + h - r, x + w - r, y + h);
    this.line(x + w - r, y + h, x + r, y + h);
    this.line(x + r, y + h, x, y + h - r);
    this.line(x, y + h - r, x, y + r);
    this.line(x, y + r, x + r, y);
  }

  private glyph(code: number, x: number, y: number, at: number, k: number, cos: number, sin: number): number {
    const g = GLYPHS[code];
    if (!g) return 0;
    const s = k > 5 ? g.fine : g.coarse;
    for (let i = 0; i < s.length; i += 4) {
      const ax = at + s[i] * k;
      const ay = (s[i + 1] - 3) * k;
      const bx = at + s[i + 2] * k;
      const by = (s[i + 3] - 3) * k;
      this.line(x + ax * cos - ay * sin, y + ax * sin + ay * cos, x + bx * cos - by * sin, y + bx * sin + by * cos);
    }
    return g.w;
  }

  /** Letters `size` pixels tall. Align -1 starts at x, 0 centers, 1 ends at x. y is the middle. Optional turn. */
  text(s: string, x: number, y: number, size: number, align = -1, cos = 1, sin = 0) {
    const k = size / 6;
    let total = -GAP;
    for (let i = 0; i < s.length; i++) total += (GLYPHS[s.charCodeAt(i)]?.w ?? 0) + GAP;
    let at = align < 0 ? 0 : align === 0 ? (-total * k) / 2 : -total * k;
    for (let i = 0; i < s.length; i++) at += (this.glyph(s.charCodeAt(i), x, y, at, k, cos, sin) + GAP) * k;
  }

  /** A whole number, zero or more, without making a word of it first. `pad`: at least that many digits. */
  num(v: number, x: number, y: number, size: number, align = -1, cos = 1, sin = 0, pad = 1) {
    const k = size / 6;
    v = Math.max(0, Math.round(v));
    let n = 1;
    for (let t = v; t >= 10; t = Math.floor(t / 10)) n++;
    n = Math.max(n, pad);
    const step = (4 + GAP) * k;
    const total = n * step - GAP * k;
    let at = (align < 0 ? 0 : align === 0 ? -total / 2 : -total) + (n - 1) * step;
    for (let i = 0; i < n; i++, at -= step) {
      this.glyph(48 + (v % 10), x, y, at, k, cos, sin);
      v = Math.floor(v / 10);
    }
  }

  /** `same`: nothing changed since the last time, so the chip already has it. */
  flush(w: number, h: number, same = false) {
    this.layer();
    if (!this.n) return;
    const gl = this.gl;
    this.p.use();
    gl.uniform3f(this.p.u.u_px, 2 / w, 2 / h, this.reach);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    if (!same) gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.f, 0, this.n * WORDS);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
  }
}

import { Program, type GL } from "./gl.ts";

const VS = `
layout(location=0) in vec2 a_p;
layout(location=1) in vec3 a_e;   // along, across and half length, pixels
layout(location=2) in vec4 a_c;
layout(location=3) in float a_w;  // half width
uniform vec2 u_px;
out highp vec3 v_e;
out highp float v_w;
out mediump vec4 v_c;
void main() {
  v_e = a_e;
  v_c = a_c;
  v_w = a_w;
  gl_Position = vec4(a_p.x * u_px.x - 1.0, 1.0 - a_p.y * u_px.y, 0.0, 1.0);
}`;
const FS = `
precision mediump float;
in highp vec3 v_e;
in highp float v_w;
in mediump vec4 v_c;
uniform float u_glow;
out vec4 color;
void main() {
  // A lit stroke with rounded ends, and a soft dark edge that keeps it readable over snow and glare.
  highp float d = length(vec2(max(abs(v_e.x) - v_e.z, 0.0), v_e.y));
  float ink = clamp(v_w - d + 0.5, 0.0, 1.0);
  if (u_glow > 0.5) {
    float edge = clamp(1.0 - (d - v_w) / 2.4, 0.0, 1.0);
    color = vec4(0.0, 0.0, 0.0, v_c.a * edge * edge * 0.40);
  } else color = vec4(v_c.rgb, 1.0) * ink * v_c.a;
}`;

/** Letters as pen strokes on a 4 by 6 grid. Points are "xy" with y down, and a bar lifts the pen. */
const G: Record<string, string> = {
  "0": "10 30 41 45 36 16 05 01 10",
  "1": "11 20 26|16 36",
  "2": "01 10 30 41 42 06 46",
  "3": "00 40 22 32 43 45 36 16 05",
  "4": "36 30 04 44",
  "5": "40 00 02 32 43 45 36 16 05",
  "6": "41 30 10 01 05 16 36 45 43 32 12 03",
  "7": "00 40 41 16",
  "8": "13 02 01 10 30 41 42 33 13 04 05 16 36 45 44 33",
  "9": "05 16 36 45 41 30 10 01 03 14 34 43",
  A: "06 01 10 30 41 46|03 43",
  B: "00 06 36 45 44 33 03|33 42 41 30 00",
  C: "41 30 10 01 05 16 36 45",
  D: "00 06 26 44 42 20 00",
  E: "40 00 06 46|03 33",
  F: "40 00 06|03 33",
  G: "41 30 10 01 05 16 36 45 43 23",
  H: "00 06|40 46|03 43",
  I: "10 30|20 26|16 36",
  J: "40 45 36 16 05",
  K: "00 06|40 03 46",
  L: "00 06 46",
  M: "06 00 23 40 46",
  N: "06 00 46 40",
  O: "10 30 41 45 36 16 05 01 10",
  P: "06 00 30 41 42 33 03",
  Q: "10 30 41 45 36 16 05 01 10|24 46",
  R: "06 00 30 41 42 33 03|23 46",
  S: "41 30 10 01 02 13 33 44 45 36 16 05",
  T: "00 40|20 26",
  U: "00 05 16 36 45 40",
  V: "00 26 40",
  W: "00 16 23 36 40",
  X: "00 46|40 06",
  Y: "00 23 40|23 26",
  Z: "00 40 06 46",
  "-": "13 33",
  "+": "13 33|22 24",
  ".": "25 26",
  ",": "25 16",
  ":": "21 22|24 25",
  "/": "40 06",
  "'": "20 21",
  "%": "40 06|00 01|45 46",
  "?": "01 10 30 41 42 23 24|26 26",
  "!": "20 24|26 26",
};
const STROKES: Record<string, number[][]> = {};
for (const [k, v] of Object.entries(G)) STROKES[k] = v.split("|").map((s) => s.trim().split(/\s+/).flatMap((p) => [Number(p[0]), Number(p[1])]));

const STRIDE = 28;

/** Collects thin strokes and letters for one frame and draws them together. */
export class Lines {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly max: number;
  private readonly f: Float32Array;
  private readonly u: Uint32Array;
  private readonly bytes: Uint8Array;
  private n = 0;
  /** Current pen: half width in pixels and color as 0xAABBGGRR. */
  w = 0.9;
  c = 0xff66ff5a;

  constructor(gl: GL, max = 2600) {
    this.gl = gl;
    this.max = max;
    this.p = new Program(gl, VS, FS, "lines");
    const buf = new ArrayBuffer(max * 4 * STRIDE);
    this.f = new Float32Array(buf);
    this.u = new Uint32Array(buf);
    this.bytes = new Uint8Array(buf);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, buf.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, STRIDE, 20);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, STRIDE, 24);
    const idx = new Uint16Array(max * 6);
    for (let i = 0; i < max; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  begin() {
    this.n = 0;
  }

  /** A pen color from red, green, blue and strength, 0 to 1. */
  ink(r: number, g: number, b: number, a: number) {
    this.c = ((Math.round(a * 255) << 24) | (Math.round(b * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(r * 255)) >>> 0;
  }

  line(x0: number, y0: number, x1: number, y1: number) {
    if (this.n >= this.max) return;
    const { f, u, w } = this;
    let dx = x1 - x0;
    let dy = y1 - y0;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 1e-4) {
      dx /= len;
      dy /= len;
    } else {
      dx = 1;
      dy = 0;
    }
    const h = len / 2;
    const r = w + 2.6;
    const e = h + r;
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    let o = this.n * 28;
    for (let k = 0; k < 4; k++, o += 7) {
      const a = k === 0 || k === 3 ? -e : e;
      const b = k < 2 ? -r : r;
      f[o] = mx + dx * a - dy * b;
      f[o + 1] = my + dy * a + dx * b;
      f[o + 2] = a;
      f[o + 3] = b;
      f[o + 4] = h;
      u[o + 5] = this.c;
      f[o + 6] = w;
    }
    this.n++;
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

  box(x: number, y: number, w: number, h: number) {
    this.line(x, y, x + w, y);
    this.line(x + w, y, x + w, y + h);
    this.line(x + w, y + h, x, y + h);
    this.line(x, y + h, x, y);
  }

  /** Letters `size` pixels tall. Align -1 starts at x, 0 centers, 1 ends at x. y is the middle. Optional turn in radians. */
  text(s: string, x: number, y: number, size: number, align = -1, cos = 1, sin = 0) {
    const k = size / 6;
    const step = 6 * k;
    const total = s.length * step - 2 * k;
    let at = align < 0 ? 0 : align === 0 ? -total / 2 : -total;
    for (const ch of s) {
      const st = STROKES[ch];
      if (st)
        for (const p of st) {
          for (let i = 0; i + 3 < p.length; i += 2) {
            const ax = at + p[i] * k;
            const ay = (p[i + 1] - 3) * k;
            const bx = at + p[i + 2] * k;
            const by = (p[i + 3] - 3) * k;
            this.line(x + ax * cos - ay * sin, y + ax * sin + ay * cos, x + bx * cos - by * sin, y + bx * sin + by * cos);
          }
        }
      at += step;
    }
  }

  /** `same`: nothing changed since the last time, so the chip already has it. */
  flush(w: number, h: number, same = false) {
    if (!this.n) return;
    const gl = this.gl;
    this.p.use();
    gl.uniform2f(this.p.u.u_px, 2 / w, 2 / h);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    if (!same) gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.bytes, 0, this.n * 4 * STRIDE);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // The dark edge of every stroke first, then the light, or neighbors dim each other.
    for (const glow of [1, 0]) {
      gl.uniform1f(this.p.u.u_glow, glow);
      gl.drawElements(gl.TRIANGLES, this.n * 6, gl.UNSIGNED_SHORT, 0);
    }
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
  }
}

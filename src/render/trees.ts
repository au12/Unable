import { rng } from "../sim/math.ts";
import type { Camera } from "./camera.ts";
import { COMMON } from "./common.ts";
import { Program, type GL } from "./gl.ts";

const VS = `${COMMON}
layout(location=0) in vec4 a_t;  // foot of the tree, and how tall it is
uniform vec3 u_org;
uniform float u_k;
out vec3 v_lit;
out vec3 v_dark;
out vec3 v_s; // seed, how many pixels, how far gone
void main() {
  vec3 r = vec3(a_t.xy, 0.0) + u_org + vec3(0.0, 0.0, a_t.z + a_t.w * 0.5);
  gl_Position = vp * vec4(r, 1.0);
  float px = a_t.w * 1.12 * u_k / max(gl_Position.w, 1.0);
  gl_PointSize = clamp(px, 1.5, 300.0);
  float seed = fract(dot(a_t.xy, vec2(0.0731, 0.0417)));
  vec3 bark = mix(vec3(0.040, 0.034, 0.031), vec3(0.078, 0.062, 0.051), seed);
  v_lit = show(air(bark * (SUNC * 2.1 + SKYC * 0.35), r));
  v_dark = show(air(bark * (SUNC * 0.25 + SKYC * 0.42), r));
  v_s = vec3(seed, px, clamp(px / 1.5, 0.0, 1.0));
}`;
const FS = `${COMMON}
uniform sampler2D u_waves;
in vec3 v_lit;
in vec3 v_dark;
in vec3 v_s;
out vec4 color;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  // A bare crown: dense in the middle, fraying into twigs, on a trunk.
  vec2 at = vec2(v_s.x * 7.0, v_s.x * 3.0);
  float n = texture(u_waves, gl_PointCoord * 0.17 + at).a;
  float twig = texture(u_waves, vec2(atan(q.x, 1.15 - q.y) * 1.9, length(vec2(q.x, 1.15 - q.y)) * 0.13) + at).a;
  float r = length(vec2(q.x * (1.05 + 0.35 * v_s.x), (q.y + 0.20) * 1.22)) + (n - 0.5) * 0.9;
  float a = clamp((0.95 - r) * 1.7, 0.0, 1.0) * mix(0.80, smoothstep(0.30, 0.62, twig), clamp(v_s.y * 0.025, 0.0, 0.85));
  a = max(a, (1.0 - smoothstep(0.035, 0.055, abs(q.x))) * step(0.1, q.y)) * v_s.z;
  if (a < 0.06) discard;
  color = vec4(mix(v_dark, v_lit, clamp(0.45 - q.y * 0.35 + (n - 0.5), 0.0, 1.0)), a);
}`;

const CELL = 1024;
interface Square {
  x: number;
  y: number;
  z: number;
  first: number;
  count: number;
}

/**
 * Winter trees, one point each: 45,000 of them, where the parks, the woods and the photograph have them. Three bytes
 * a tree in public/world/trees.bin, made by tools/world/trees.py. If the file doesn't come, there are no trees.
 */
export class TreesView {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly squares: Square[] = [];
  count = 0;

  constructor(gl: GL, base = "") {
    this.gl = gl;
    this.p = new Program(gl, VS, FS, "trees");
    this.vao = gl.createVertexArray()!;
    this.p.use();
    gl.uniform1i(this.p.u.u_waves, 2);
    void fetch(`${base}world/trees.bin`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((b) => b && this.plant(b))
      .catch(() => {});
  }

  private plant(b: ArrayBuffer) {
    const { gl } = this;
    const dv = new DataView(b);
    const n = dv.getUint32(4, true);
    const at = 8 + n * 4;
    const total = (b.byteLength - at) / 3;
    const src = new Uint8Array(b, at);
    const v = new Float32Array(total * 4);
    const rand = rng(15);
    for (let i = 0, first = 0; i < n; i++) {
      const x = (dv.getInt8(8 + i * 4) + 0.5) * CELL;
      const y = (dv.getInt8(9 + i * 4) + 0.5) * CELL;
      const count = dv.getUint16(8 + i * 4 + 2, true);
      let hi = 0;
      for (let k = first; k < first + count; k++) {
        v[k * 4] = x + (src[k * 3] + rand()) * 4 - CELL / 2;
        v[k * 4 + 1] = y + (src[k * 3 + 1] + rand()) * 4 - CELL / 2;
        v[k * 4 + 2] = src[k * 3 + 2] - 0.6;
        v[k * 4 + 3] = 9 + rand() * 9;
        hi = Math.max(hi, src[k * 3 + 2]);
      }
      this.squares.push({ x, y, z: hi / 2, first, count });
      first += count;
    }
    this.count = total;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    gl.bindVertexArray(null);
  }

  draw(cam: Camera, height: number) {
    const { gl, p } = this;
    if (!this.count) return;
    p.use();
    gl.uniform1f(p.u.u_k, height / (2 * Math.tan(cam.fov / 2)));
    gl.bindVertexArray(this.vao);
    // The chip's own four samples a pixel make the twigs soft, whatever order they come in.
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.uniform3f(p.u.u_org, -cam.x, -cam.y, -cam.z);
    // Squares lie in rows, so what is seen comes in a few long runs.
    let from = 0;
    let n = 0;
    for (const s of this.squares) {
      const dx = s.x - cam.x;
      const dy = s.y - cam.y;
      if (dx * dx + dy * dy > 49e6 || !cam.sees(s.x, s.y, s.z, 800)) continue;
      if (n && from + n === s.first) n += s.count;
      else {
        if (n) gl.drawArrays(gl.POINTS, from, n);
        from = s.first;
        n = s.count;
      }
    }
    if (n) gl.drawArrays(gl.POINTS, from, n);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  }
}

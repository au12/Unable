import { clamp, rng } from "../sim/math.ts";
import type { Camera } from "./camera.ts";
import { COMMON } from "./common.ts";
import { Program, type GL } from "./gl.ts";
import type { Lines } from "./lines.ts";

const VS = `${COMMON}
layout(location=0) in vec4 a_p;  // from the camera, and size in meters
layout(location=1) in vec2 a_l;  // strength, seed
out float v_a;
out float v_s;
out vec3 v_rel;
uniform float u_k;
void main() {
  v_rel = a_p.xyz;
  v_a = a_l.x;
  v_s = a_l.y;
  gl_Position = vp * vec4(a_p.xyz, 1.0);
  gl_PointSize = clamp(a_p.w * u_k / max(gl_Position.w, 1.0), 1.0, 220.0);
}`;
const FS = `${COMMON}
uniform sampler2D u_waves;
in float v_a;
in float v_s;
in vec3 v_rel;
out vec4 color;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float n = texture(u_waves, gl_PointCoord * 0.12 + vec2(v_s, v_s * 7.0)).a;
  float a = smoothstep(0.5, 0.12, length(q) + (n - 0.5) * 0.55) * v_a;
  if (a < 0.01) discard;
  vec3 c = vec3(0.62, 0.66, 0.70) + SUNC * 0.42 * (0.5 - q.y);
  color = vec4(show(air(c, v_rel)) * a, a);
}`;

const MAX = 700;

/** Water in the air: what the hull throws up when it meets the river. */
export class Spray {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly buf = new Float32Array(MAX * 6);
  /** x, y, z, vx, vy, vz, age, life, size, seed */
  private readonly s = new Float32Array(MAX * 10);
  private next = 0;
  private live = 0;
  private readonly rand = rng(77);

  constructor(gl: GL) {
    this.gl = gl;
    this.p = new Program(gl, VS, FS, "spray");
    this.vao = gl.createVertexArray()!;
    this.vbo = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.buf.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16);
    gl.bindVertexArray(null);
    this.p.use();
    gl.uniform1i(this.p.u.u_waves, 2);
  }

  clear() {
    this.s.fill(0);
    this.live = 0;
  }

  /** Throw water from a point: along a direction, with a spread, in meters and seconds. */
  throw(n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, spread: number, size: number, life: number) {
    const { s, rand } = this;
    for (let i = 0; i < n; i++) {
      const o = this.next * 10;
      this.next = (this.next + 1) % MAX;
      const r = () => rand() + rand() - 1;
      s[o] = x + r() * size;
      s[o + 1] = y + r() * size;
      s[o + 2] = z + rand() * size * 0.4;
      s[o + 3] = vx + r() * spread;
      s[o + 4] = vy + r() * spread;
      s[o + 5] = vz * (0.35 + rand() * 0.9);
      s[o + 6] = 0;
      s[o + 7] = life * (0.55 + rand() * 0.7);
      s[o + 8] = size * (0.5 + rand());
      s[o + 9] = rand();
    }
    this.live = MAX;
  }

  step(dt: number) {
    if (!this.live) return;
    const s = this.s;
    let n = 0;
    const drag = Math.exp(-dt * 0.55);
    for (let i = 0; i < MAX; i++) {
      const o = i * 10;
      if (s[o + 6] >= s[o + 7]) continue;
      s[o + 6] += dt;
      s[o + 3] *= drag;
      s[o + 4] *= drag;
      s[o + 5] -= 9.8 * dt * 0.8;
      s[o] += s[o + 3] * dt;
      s[o + 1] += s[o + 4] * dt;
      s[o + 2] += s[o + 5] * dt;
      if (s[o + 2] < 0) s[o + 6] = s[o + 7];
      else n++;
    }
    this.live = n;
  }

  draw(cam: Camera, height: number) {
    if (!this.live) return;
    const { gl, buf, s } = this;
    let n = 0;
    for (let i = 0; i < MAX; i++) {
      const o = i * 10;
      const u = s[o + 6] / s[o + 7];
      if (!(u < 1)) continue;
      const q = n * 6;
      buf[q] = s[o] - cam.x;
      buf[q + 1] = s[o + 1] - cam.y;
      buf[q + 2] = s[o + 2] - cam.z;
      buf[q + 3] = s[o + 8] * (0.8 + u * 2.4);
      buf[q + 4] = 0.72 * Math.min(1, (1 - u) * 1.6) * Math.min(1, u * 8 + 0.3);
      buf[q + 5] = s[o + 9];
      n++;
    }
    if (!n) return;
    this.p.use();
    gl.uniform1f(this.p.u.u_k, height / (2 * Math.tan(cam.fov / 2)));
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf, 0, n * 6);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, n);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}

const GLASS_VS = `${COMMON}
out vec2 v_uv;
void main() {
  v_uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0);
}`;
const GLASS_FS = `${COMMON}
uniform sampler2D u_waves;
uniform vec4 u_k; // sheet, rivulets, seconds, width over height
in vec2 v_uv;
out vec4 color;
void main() {
  float x = (v_uv.x - 0.5) * u_k.w;
  float y = v_uv.y;
  // It comes over the nose from below and is blown up and apart.
  float s = x / (0.55 + y * 0.8);
  float n = texture(u_waves, vec2(s * 0.42 + 0.3, y * 0.16 - u_k.z * 0.62)).a * 0.62 + texture(u_waves, vec2(s * 1.35, y * 0.42 - u_k.z * 1.45)).a * 0.38;
  float a = smoothstep(0.02, 0.62, u_k.x * 1.75 - y * 0.72 + (n - 0.55) * 1.5) * min(1.0, u_k.x * 2.0);
  // What is left runs in streaks.
  float r = texture(u_waves, vec2(x * 1.9 + 0.13, y * 0.13 + u_k.z * 0.035)).a * 0.7 + texture(u_waves, vec2(x * 5.3, y * 0.5 + u_k.z * 0.09)).a * 0.3;
  float t = smoothstep(0.60, 0.74, r) * u_k.y;
  vec3 c = mix(vec3(0.50, 0.55, 0.60), vec3(0.93, 0.95, 0.97), clamp(n * 1.7 - 0.42 + y * 0.15, 0.0, 1.0));
  float k = max(a * 0.94, t * 0.30);
  if (k < 0.004) discard;
  color = vec4(show(mix(vec3(0.42, 0.48, 0.55), c, a / max(k, 1e-3) > 0.5 ? 1.0 : 0.4)) * k, k);
}`;

/** The river coming over the windshield as the nose goes in, and running off it again. */
export class Glass {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  private sheet = 0;
  private streaks = 0;
  private t = 0;

  constructor(gl: GL) {
    this.gl = gl;
    this.p = new Program(gl, GLASS_VS, GLASS_FS, "glass");
    this.vao = gl.createVertexArray()!;
    this.p.use();
    gl.uniform1i(this.p.u.u_waves, 2);
  }
  clear() {
    this.sheet = this.streaks = this.t = 0;
  }
  /** Water arriving, 0 to 1. */
  hit(k: number) {
    this.sheet = Math.max(this.sheet, k);
    this.streaks = Math.max(this.streaks, Math.min(1, k * 1.4));
  }
  draw(aspect: number, dt: number) {
    if (this.streaks < 0.01) return;
    this.t += dt;
    this.sheet *= Math.exp(-dt * 1.9);
    this.streaks *= Math.exp(-dt * 0.34);
    const { gl, p } = this;
    p.use();
    gl.uniform4f(p.u.u_k, this.sheet, this.streaks, this.t, aspect);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
  }
}

/** Canada geese, a dozen or so, for the second before they hit. Drawn as brush strokes. */
export class Geese {
  private readonly b: { x: number; y: number; z: number; f: number }[] = [];
  constructor() {
    const r = rng(1549);
    for (let i = 0; i < 17; i++) {
      // A ragged V, a little higher on one side, a few of them right on the nose.
      const side = i % 2 ? 1 : -1;
      const k = Math.ceil(i / 2);
      this.b.push({ x: side * k * 2.6 + (r() - 0.5) * 2.2, y: k * 2.4 + (r() - 0.5) * 2, z: (r() - 0.45) * 5 + side * 0.4, f: r() * 6.28 });
    }
  }

  /** `eta` seconds until they arrive; negative while they go by. */
  draw(L: Lines, cam: Camera, eta: number, speed: number, w: number, h: number, t: number) {
    if (eta > 2.4 || eta < -0.25) return;
    const at = { x: 0, y: 0 };
    const { r, u, f } = cam;
    const p = (a: number, b: number, c: number) => {
      const ok = cam.project(r[0] * a + u[0] * b + f[0] * c, r[1] * a + u[1] * b + f[1] * c, r[2] * a + u[2] * b + f[2] * c, at);
      return ok && c > 1.2 ? [w / 2 + (at.x * w) / 2, h / 2 - (at.y * h) / 2] : null;
    };
    for (const g of this.b) {
      const d = eta * speed + g.y;
      if (d < 1.5) continue;
      const flap = Math.sin(t * 27 + g.f);
      const z = g.z - 0.6;
      const px = (h / (2 * Math.tan(cam.fov / 2))) / d;
      L.ink(0.12, 0.1, 0.085, clamp(1.4 - d / 260, 0.1, 0.96));
      const c = p(g.x, z, d);
      const a = p(g.x - 0.85, z + 0.42 * flap, d + 0.15);
      const b = p(g.x + 0.85, z + 0.42 * flap, d + 0.15);
      const n = p(g.x, z + 0.05, d - 0.55);
      if (!c || !a || !b || !n) continue;
      L.w = clamp(0.1 * px, 0.45, 26);
      L.line(a[0], a[1], c[0], c[1]);
      L.line(c[0], c[1], b[0], b[1]);
      L.w = clamp(0.17 * px, 0.6, 40);
      L.line(c[0], c[1], n[0], n[1]);
    }
  }
}

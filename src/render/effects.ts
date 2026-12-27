import { clamp, rng } from "../sim/math.ts";
import type { Camera } from "./camera.ts";
import { COMMON } from "./common.ts";
import { Program, type GL } from "./gl.ts";
import { unit } from "./hud.ts";
import type { Lines } from "./lines.ts";

const VS = `${COMMON}
layout(location=0) in vec4 a_p;  // from the camera, and size in meters
layout(location=1) in vec2 a_l;  // strength, seed
layout(location=2) in vec3 a_v;  // the way it flies, meters a second
out float v_a;
out float v_s;
out vec3 v_d; // that way on the screen, and how much it is drawn out
out vec3 v_lo; // its color in its own shade, and in the sun
out vec3 v_hi;
uniform float u_k;
uniform vec3 u_past;  // the eye's own speed: what is drawn out is what goes by, not what flies
out float v_near;
void main() {
  // Haze and light once for each drop: there are few drops and very many pixels under them.
  v_lo = show(air(vec3(0.62, 0.66, 0.70), a_p.xyz));
  // Against the sun it lights up from inside.
  float mu = max(dot(a_p.xyz, sun.xyz) / max(length(a_p.xyz), 0.01), 0.0);
  v_hi = show(air(vec3(0.58, 0.62, 0.67) + SUNC * (0.40 + 0.9 * mu * mu * mu * mu), a_p.xyz));
  v_a = a_l.x;
  v_s = a_l.y;
  gl_Position = vp * vec4(a_p.xyz, 1.0);
  // What flies right past the glass is a blur, not a blob.
  v_a *= smoothstep(1.0, 8.0, gl_Position.w);
  // Close to the eye a clump of water is no longer a clump but the drops it is made of.
  v_near = 1.0 - smoothstep(6.0, 26.0, gl_Position.w);
  gl_PointSize = clamp(a_p.w * (1.0 - 0.45 * v_near) * u_k / max(gl_Position.w, 1.0), 1.0, view.y * 0.28);
  vec4 q = vp * vec4(a_p.xyz + (a_v - u_past) * 0.03, 1.0);
  vec2 d = (q.xy / max(q.w, 0.1) - gl_Position.xy / max(gl_Position.w, 0.1)) * view.xy * 0.5;
  float l = length(d);
  v_d = l > 0.5 && q.w > 0.5 ? vec3(d.x / l, -d.y / l, 1.0 + (1.5 + 2.5 * v_near) * min(1.0, l / gl_PointSize * 1.6)) : vec3(1.0, 0.0, 1.0);
}`;
const FS = `${COMMON}
uniform sampler2D u_waves;
in float v_a;
in float v_s;
in float v_near;
in vec3 v_d;
in vec3 v_lo;
in vec3 v_hi;
out vec4 color;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  // Torn along the way it flies, ragged at the edges.
  vec2 r = vec2(dot(q, v_d.xy), dot(q, vec2(-v_d.y, v_d.x)) * v_d.z);
  vec2 at = vec2(v_s, v_s * 7.0);
  float n = texture(u_waves, r * vec2(0.10, 0.13) + at).a * 0.55 + texture(u_waves, r * vec2(0.42, 0.55) + at.yx).a * 0.45;
  float a = (1.0 - smoothstep(0.10, 0.46, length(r) + (n - 0.5) * 1.05)) * (1.0 - smoothstep(0.40, 0.5, length(q))) * v_a;
  if (v_near > 0.02) {
    float d = texture(u_waves, r * vec2(0.55, 1.15) + at * 1.7).a;
    a *= mix(1.0, smoothstep(0.52, 0.66, d) * 1.25, v_near);
  }
  if (a < 0.01) discard;
  color = vec4(mix(v_lo, v_hi, clamp(0.55 - q.y * 0.7 + (0.5 - n) * 0.9, 0.0, 1.0)) * a, a);
}`;

const MAX = 2600;
const ROW = 12; // x, y, z, vx, vy, vz, age, life, size, seed, thickness, drag

/** Water in the air: what the hull throws up when it meets the river. */
export class Spray {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly buf = new Float32Array(MAX * 9);
  private readonly s = new Float32Array(MAX * ROW);
  private next = 0;
  private live = 0;
  /** How many times over the whole picture may be painted with water. A phone that is late gets less. */
  most = 3.2;
  /** How many times it was in the last frame. */
  fill = 0;
  /** Drops that cover more than this share of a square as high as the picture are drawn one in so many. The small ones are all there. */
  private big = 0.1;
  private past = 0;
  private readonly eye = new Float64Array(6);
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
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 36, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 36, 16);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);
    gl.bindVertexArray(null);
    this.p.use();
    gl.uniform1i(this.p.u.u_waves, 2);
  }

  clear() {
    this.s.fill(0);
    this.live = 0;
  }

  /** Throw water from a point: along a direction, with a spread, in meters and seconds. Thin water is slowed by the air. */
  throw(n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, spread: number, size: number, life: number, thick = 0.72) {
    const { s, rand } = this;
    for (let i = 0; i < n; i++) {
      const o = this.next * ROW;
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
      s[o + 10] = thick;
      s[o + 11] = 2.1 - 1.7 * thick;
    }
    this.live = MAX;
  }

  step(dt: number) {
    this.past = dt;
    if (!this.live) return;
    const s = this.s;
    let n = 0;
    for (let i = 0; i < MAX; i++) {
      const o = i * ROW;
      if (s[o + 6] >= s[o + 7]) continue;
      const drag = Math.max(0, 1 - s[o + 11] * dt);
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
    const { gl, buf, s, eye } = this;
    // How fast the eye moves, from where it was. A cut is not a speed.
    const t = this.past;
    if (t > 0) {
      const vx = (cam.x - eye[0]) / t;
      const vy = (cam.y - eye[1]) / t;
      const vz = (cam.z - eye[2]) / t;
      const cutTo = vx * vx + vy * vy + vz * vz > 150 * 150;
      eye[3] = cutTo ? 0 : vx;
      eye[4] = cutTo ? 0 : vy;
      eye[5] = cutTo ? 0 : vz;
      eye[0] = cam.x;
      eye[1] = cam.y;
      eye[2] = cam.z;
    }
    if (!this.live) return;
    let n = 0;
    const k = height / (2 * Math.tan(cam.fov / 2));
    let area = 0;
    const big = this.big * height * height;
    for (let i = 0; i < MAX; i++) {
      const o = i * ROW;
      const u = s[o + 6] / s[o + 7];
      if (!(u < 1)) continue;
      const x = s[o] - cam.x;
      const y = s[o + 1] - cam.y;
      const z = s[o + 2] - cam.z;
      const deep = x * cam.f[0] + y * cam.f[1] + z * cam.f[2];
      if (deep < 0.5) continue;
      const px = Math.min(height * 0.28, (s[o + 8] * (0.8 + u * 2.4) * k) / Math.max(1, deep));
      // Only what falls into the picture costs anything.
      const r = Math.abs(x * cam.r[0] + y * cam.r[1] + z * cam.r[2]) * k;
      const up = Math.abs(x * cam.u[0] + y * cam.u[1] + z * cam.u[2]) * k;
      if (r > deep * height * cam.aspect * 0.6 || up > deep * height * 0.62) continue;
      area += Math.min(px * px, big);
      // The same drops every time, so that nothing flickers.
      if (s[o + 9] * px * px > big) continue;
      const q = n * 9;
      buf[q] = x;
      buf[q + 1] = y;
      buf[q + 2] = z;
      buf[q + 3] = s[o + 8] * (0.8 + u * 2.4);
      buf[q + 4] = s[o + 10] * Math.min(1, (1 - u) * 1.6) * Math.min(1, u * 8 + 0.3);
      buf[q + 5] = s[o + 9];
      buf[q + 6] = s[o + 3];
      buf[q + 7] = s[o + 4];
      buf[q + 8] = s[o + 5];
      n++;
    }
    this.fill = area / (height * height * cam.aspect);
    this.big = this.fill > this.most ? Math.max(1e-4, this.big * Math.max(0.5, this.most / this.fill)) : Math.min(0.1, this.big * 1.15);
    if (!n) return;
    this.p.use();
    gl.uniform1f(this.p.u.u_k, k);
    gl.uniform3f(this.p.u.u_past, eye[3], eye[4], eye[5]);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf, 0, n * 9);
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
  float a = smoothstep(0.02, 0.70, u_k.x * 1.75 - y * 0.72 + (n - 0.55) * 1.9) * min(1.0, u_k.x * 2.0) * (0.62 + 0.62 * smoothstep(0.35, 0.7, n));
  a = min(a, 0.97);
  // What is left runs in streaks.
  float r = texture(u_waves, vec2(x * 1.9 + 0.13, y * 0.13 + u_k.z * 0.035)).a * 0.7 + texture(u_waves, vec2(x * 5.3, y * 0.5 + u_k.z * 0.09)).a * 0.3;
  float t = smoothstep(0.60, 0.74, r) * u_k.y;
  vec3 c = mix(vec3(0.24, 0.33, 0.40), vec3(0.88, 0.90, 0.92), smoothstep(0.30, 0.66, n + y * 0.10));
  float k = max(a * 0.94, t * 0.22);
  // And drops, which stand still, let go one by one, and leave a track. Dark above and bright below, like any drop.
  vec2 g = vec2(x * 11.0, y * 8.0);
  g.y += hash(vec2(floor(g.x), 9.1)) * 3.0;
  vec2 id = floor(g);
  float h = hash(id + 3.7), h2 = hash(id + 41.3);
  float run = max(0.0, u_k.z - 1.2 - h * 7.0);
  vec2 q = fract(g) - vec2(0.24 + 0.52 * fract(h2 * 7.3), 0.5 + 0.24 * fract(h * 5.1) - min(run * run * 0.25, 0.6));
  float size = (0.07 + 0.17 * h * h) * step(0.55, h2) * clamp(1.0 - run * 0.6, 0.0, 1.0);
  float r2 = length(q * vec2(1.0, 0.8)) / max(size, 0.001);
  float drop = (1.0 - smoothstep(0.75, 1.0, r2)) * clamp(u_k.y * 1.6, 0.0, 1.0) * step(0.01, size) * (1.0 - a);
  vec3 lens = mix(vec3(0.75, 0.80, 0.86), vec3(0.05, 0.08, 0.12), smoothstep(-0.7, 0.8, q.y / max(size, 0.001)));
  lens += vec3(1.2, 1.0, 0.8) * smoothstep(0.5, 0.0, length(q / max(size, 0.001) - vec2(-0.3, 0.35)));
  float dk = drop * (0.18 + 0.42 * r2 * r2);
  if (max(k, dk) < 0.004) discard;
  vec3 sheet = show(mix(vec3(0.42, 0.48, 0.55), c, a / max(k, 1e-3) > 0.5 ? 1.0 : 0.4)) * k;
  color = vec4(mix(sheet, show(lens), dk), mix(k, 1.0, dk));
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
    this.sheet *= Math.exp(-dt * 2.3);
    this.streaks *= Math.exp(-dt * 0.30);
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

/**
 * What the birds leave on the glass: three stars and a dull smear, and they stay. Clear of the middle,
 * where the flying is done, and of the two scales.
 */
const STARS = [
  { x: -166, y: -96, size: 1, at: 0 },
  { x: 106, y: -112, size: 0.66, at: 0.31 },
  { x: 186, y: 106, size: 0.84, at: 0.62 },
] as const;
export class Cracks {
  private readonly lines: Lines;
  /** The picture and the number of stars it was built for. */
  private w = 0;
  private h = 0;
  private n = 0;
  constructor(lines: Lines) {
    this.lines = lines;
  }
  /** `since`: seconds after the first bird. */
  draw(w: number, h: number, since: number) {
    let n = 0;
    for (const s of STARS) if (since >= s.at) n++;
    if (!n) return;
    const same = w === this.w && h === this.h && n === this.n;
    if (!same) {
      this.w = w;
      this.h = h;
      this.n = n;
      this.build(w, h, n);
    }
    this.lines.flush(w, h, same);
  }
  private build(w: number, h: number, count: number) {
    const L = this.lines;
    const r = rng(2818);
    const k = unit(w, h);
    // Glass has no ink: a break is a bright line with a dark one beside it, thinner than anything the instruments draw.
    L.edge = 0;
    L.begin();
    for (const s of STARS.slice(0, count)) {
      const x = w / 2 + s.x * k;
      const y = h / 2 + s.y * k;
      // The smear first: dull, and blown back by the wind.
      for (let i = 0; i < 3; i++) {
        const a = Math.atan2(y - h / 2, x - w / 2) + (r() - 0.5) * 0.7;
        const len = (12 + 16 * r()) * k * s.size;
        const wide = (4 + 5 * r()) * k * s.size;
        for (let j = 0; j < 4; j++) {
          L.w = wide * (1 - j * 0.2);
          L.ink(0.3, 0.28, 0.25, 0.05 * (1 - j * 0.2));
          L.line(x + (Math.cos(a) * len * j) / 4, y + (Math.sin(a) * len * j) / 4, x + (Math.cos(a) * len * (j + 1.6)) / 4, y + (Math.sin(a) * len * (j + 1.6)) / 4);
        }
      }
      const arms = 11;
      for (let i = 0; i < arms; i++) {
        let a = ((i + r() * 0.8) / arms) * 6.283;
        const len = (22 + 78 * r() * r()) * k * s.size;
        let px = x + Math.cos(a) * 2 * k;
        let py = y + Math.sin(a) * 2 * k;
        for (let j = 1; j <= 4; j++) {
          a += (r() - 0.5) * 0.4;
          const qx = px + (Math.cos(a) * len) / 4;
          const qy = py + (Math.sin(a) * len) / 4;
          // They fade where the circle and the numbers are.
          const clear = 0.25 + 0.75 * clamp(Math.hypot((qx - w / 2) / (210 * k), (qy - h / 2 - 15 * k) / (125 * k)) * 2 - 1.2, 0, 1);
          L.w = Math.max(0.5, (0.52 - j * 0.07) * k);
          L.ink(0.03, 0.05, 0.08, (0.5 - j * 0.07) * clear);
          L.line(px + 0.8 * k, py + 0.8 * k, qx + 0.8 * k, qy + 0.8 * k);
          L.ink(0.96, 0.98, 1, (0.92 - j * 0.14) * clear);
          L.line(px, py, qx, qy);
          px = qx;
          py = qy;
        }
      }
      // A few splinters around the heart.
      for (let i = 0; i < 8; i++) {
        const a = r() * 6.283;
        const d = (4 + r() * 11) * k * s.size;
        const b = a + 0.3 + r() * 0.45;
        L.w = Math.max(0.5, 0.36 * k);
        L.ink(0.96, 0.98, 1, 0.6);
        L.line(x + Math.cos(a) * d, y + Math.sin(a) * d, x + Math.cos(b) * d, y + Math.sin(b) * d);
      }
      L.w = 1.5 * k * s.size;
      L.ink(0.97, 0.99, 1, 0.9);
      L.line(x, y, x, y);
    }
  }
}

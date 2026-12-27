import { clamp } from "../sim/math.ts";
import { BASE, SIZES, type Chunk, type Tile } from "../world/unfold.ts";
import type { Camera } from "./camera.ts";
import { COMMON } from "./common.ts";
import { Program, vertexArray, type GL } from "./gl.ts";

const VS = `${COMMON}
layout(location=0) in vec2 a_xy;
layout(location=1) in vec3 a_z;     // this corner, the foot, the roof
layout(location=2) in vec4 a_info;  // shade, style, seed, top
uniform vec3 u_org;
uniform vec2 u_chunk;
out vec3 v_rel;
out vec3 v_loc;                      // meters within the chunk, and height above the river
flat out vec4 v_b;                   // foot, roof, style, seed
out float v_shade;
void main() {
  vec3 l = vec3(a_xy * 0.25, a_z.x * 0.1 - ${BASE}.0);
  v_loc = l;
  v_rel = l + u_org;
  float foot = a_z.y * 0.1 - ${BASE}.0;
  v_b = vec4(foot, a_z.z * 0.1 - ${BASE}.0, a_info.y, a_info.z);
  v_shade = foot + a_info.x * 2.0;
  gl_Position = vp * vec4(v_rel, 1.0);
}`;

const FS = `${COMMON}
uniform vec2 u_chunk;
uniform sampler2DArray u_tiles;
uniform sampler2D u_map;            // which picture lies under each 768 m square
in vec3 v_rel;
in vec3 v_loc;
flat in vec4 v_b;
in float v_shade;
out vec4 color;

vec3 wall(float style, float s) {
  if (style < 0.5) return mix(vec3(0.20, 0.105, 0.075), vec3(0.34, 0.235, 0.17), s);            // brick
  if (style < 1.5) return mix(vec3(0.36, 0.315, 0.25), vec3(0.47, 0.43, 0.36), s);              // limestone
  if (style < 2.5) return mix(vec3(0.075, 0.10, 0.125), vec3(0.16, 0.18, 0.19), s);             // curtain wall
  if (style < 3.5) return s < 0.4 ? vec3(0.45, 0.43, 0.39) : mix(vec3(0.25, 0.15, 0.115), vec3(0.33, 0.27, 0.22), s); // postwar slab
  if (style < 4.5) return mix(vec3(0.24, 0.22, 0.20), vec3(0.36, 0.34, 0.31), s);               // shed
  if (style < 5.5) return vec3(0.17, 0.16, 0.15);                                              // pier
  if (style < 6.5) return vec3(0.265, 0.285, 0.30);                                            // painted steel
  return vec3(0.12, 0.115, 0.105);                                                             // bulkhead
}

void main() {
  vec3 dx = dFdx(v_rel), dy = dFdy(v_rel);
  vec3 n = normalize(cross(dx, dy));
  if (dot(n, v_rel) > 0.0) n = -n;
  float style = v_b.z, seed = v_b.w / 255.0;
  float tall = v_b.y - v_b.x;
  vec3 c;
  if (n.z > 0.5) {
    // Roofs. Low ones wear their own photograph, which already has the snow and the shadows in it.
    vec2 p = v_loc.xy + u_chunk;
    vec4 m = texture(u_map, (p + 25344.0) / 50688.0);
    vec3 photo = vec3(0.0);
    float use = m.w > 0.0 ? (1.0 - smoothstep(34.0, 60.0, tall)) : 0.0;
    vec2 q = (p - m.xy) / max(m.z, 1.0);
    vec2 uv = vec2(q.x + 0.5, 0.5 - q.y) * (496.0 / 512.0) + 8.0 / 512.0;
    float k = 496.0 / 512.0 / max(m.z, 1.0);
    if (use > 0.0) photo = textureGrad(u_tiles, vec3(uv, m.w - 1.0), dx.xy * vec2(k, -k), dy.xy * vec2(k, -k)).rgb;
    float lit = smoothstep(-2.0, 2.0, v_b.y - v_shade);
    vec3 alb = mix(vec3(0.24, 0.235, 0.23), vec3(0.66, 0.69, 0.73), 0.35 + 0.5 * fract(seed * 7.3));
    vec3 plain = alb * (SUNC * 3.6 * 0.206 * lit + SKYC * 0.52);
    c = dusk(mix(plain, photo, use));
    // Stair heads, tanks and fans, and the strip of roof each one shades.
    vec2 t = v_loc.xy / 8.5, w = fwidth(t);
    vec2 id = floor(t);
    float r = hash(id + v_b.w);
    float seen = clamp(1.3 - max(w.x, w.y) * 2.2, 0.0, 1.0) * step(0.58, r) * step(8.0, tall);
    if (seen > 0.0) {
      vec2 o = vec2(0.5) + 0.16 * (vec2(fract(r * 91.7), fract(r * 37.3)) - 0.5), z = vec2(0.14 + 0.13 * fract(r * 17.0), 0.13 + 0.1 * fract(r * 53.0));
      vec2 f = fract(t) - o, a = clamp((z - abs(f)) / w + 0.5, 0.0, 1.0), b = clamp((z - abs(f + sun.xy * 0.16)) / w + 0.5, 0.0, 1.0);
      c *= 1.0 - 0.55 * b.x * b.y * lit * seen;
      c = mix(c, vec3(0.42, 0.36, 0.31) * (0.45 + 0.8 * fract(r * 7.7)) * (0.4 + 0.6 * lit), a.x * a.y * seen);
    }
  } else {
    float nl = max(dot(n, sun.xyz), 0.0);
    float h = v_loc.z - v_b.x;
    float lit = smoothstep(-1.5, 1.5, v_loc.z - v_shade);
    vec3 alb = wall(style, fract(seed * 5.77 + 0.13)) * (0.86 + 0.28 * fract(seed * 13.1));
    float glass = style > 1.5 && style < 2.5 ? 1.0 : 0.0;
    vec3 gleam = vec3(0.0);
    if (style < 4.5) {
      // Windows, drawn only while they are bigger than a pixel.
      vec2 t = normalize(vec2(-n.y, n.x) + 1e-5);
      float u = dot(v_loc.xy, t);
      float bay = glass > 0.5 ? 1.55 : style > 3.5 ? 6.0 : style > 2.5 ? 3.3 : 2.4 + 0.9 * fract(seed * 3.7);
      float story = glass > 0.5 ? 3.9 : style > 3.5 ? 6.5 : style > 2.5 ? 2.9 : 3.45;
      vec2 g = vec2(u / bay, h / story);
      vec2 w = fwidth(g);
      vec2 open = glass > 0.5 ? vec2(0.88, 0.62) : style > 3.5 ? vec2(0.5, 0.25) : style > 2.5 ? vec2(0.62, 0.48) : vec2(0.40, 0.52);
      vec2 f = abs(fract(g) - 0.5) * 2.0;
      vec2 e = clamp((open - f) / max(w * 2.0, 0.02) + 0.5, 0.0, 1.0);
      float share = open.x * open.y;
      float fade = clamp(1.35 - max(w.x, w.y) * 1.9, 0.0, 1.0);
      float win = mix(share, e.x * e.y, fade);
      vec2 id = floor(g);
      float r = mix(0.5, hash(id + seed * 91.0), fade);
      // Too far for windows a front still isn't one gray: whole blocks of them catch the light differently.
      float lump = max(w.x, w.y) < 0.8 ? 4.0 : 14.0;
      vec2 big = g / lump;
      float mott = (hash(floor(big) + seed * 37.0) - 0.5) * clamp(1.6 - max(w.x, w.y) / lump * 2.5, 0.0, 1.0);
      // Glass shows the sky it faces, and here and there a lamp.
      vec3 I = normalize(v_rel);
      vec3 R = reflect(I, n);
      float toSun = max(dot(R, sun.xyz), 0.0);
      vec3 mir = mix(far(toSun), vec3(0.07, 0.15, 0.36), clamp(abs(R.z) * 2.4 + (r - 0.5) * 0.5, 0.0, 1.0));
      float cv = 1.0 - max(-dot(I, n), 0.02), c2 = cv * cv;
      float F = 0.06 + 0.94 * c2 * c2 * cv;
      vec3 pane = vec3(0.012, 0.016, 0.022) + mir * (F + 0.16 * glass + 0.05);
      pane += vec3(0.95, 0.60, 0.26) * (r > 0.93 ? 0.40 : 0.0) * fade * (1.0 - 0.7 * lit * nl);
      float t8 = toSun * toSun; t8 *= t8; t8 *= t8; t8 *= t8; t8 *= t8;
      gleam = SUNC * (t8 * t8) * lit * win * (glass > 0.5 ? 10.0 : 4.0) * (0.3 + 0.9 * r);
      // Stone sills between the floors, a cornice with its own shadow under the roof, shops at the foot.
      float top = v_b.y - v_loc.z, soft = max(w.y * story, 0.05);
      float crown = tall > 9.0 ? clamp((1.3 - top) / soft + 0.5, 0.0, 1.0) : 0.0;
      float under = tall > 9.0 ? clamp((2.6 - top) / soft + 0.5, 0.0, 1.0) * (1.0 - crown) : 0.0;
      alb *= 1.0 - 0.20 * step(0.86, f.y) * fade + 0.34 * mott;
      alb = alb * (1.0 + 0.30 * crown - 0.38 * under);
      win *= 1.0 - max(crown, under);
      // Down in the street there is less sky.
      float skirt = h / (h + 9.0);
      vec3 light = SUNC * 3.0 * nl * lit + SKYC * (0.09 + 0.25 * skirt + 0.08 * max(n.y, 0.0)) + vec3(0.045, 0.035, 0.03) * lit;
      c = mix(alb * light, pane * (0.35 + 0.65 * skirt) * (1.0 + 0.5 * mott), win) + gleam;
    } else {
      float lat = 1.0;
      if (style > 5.5 && style < 6.5 && seed > 0.5) {
        // Lattice steel: open diagonals between the posts.
        vec2 t = normalize(vec2(-n.y, n.x) + 1e-5);
        vec2 g = vec2(dot(v_loc.xy, t), v_loc.z) / 6.0;
        vec2 f = abs(fract(vec2(g.x + g.y, g.x - g.y)) - 0.5);
        float wd = max(fwidth(g.x), fwidth(g.y));
        lat = mix(0.55, 0.35 + 0.65 * smoothstep(0.30, 0.30 + wd * 2.0 + 0.02, max(f.x, f.y)), clamp(1.2 - wd * 3.0, 0.0, 1.0));
      }
      vec3 light = SUNC * 3.0 * nl * lit + SKYC * 0.30;
      c = alb * light * lat;
      if (style > 6.5) c *= 0.55 + 0.45 * smoothstep(0.2, 1.4, v_loc.z);
    }
  }
  color = vec4(show(air(c, v_rel)), 1.0);
}`;

/** A 66 by 66 float picture: for each 768 m square, the center and size of the terrain picture over it, and its number plus one. */
export function tileMap(tiles: Tile[]): Float32Array {
  const n = 66;
  const o = new Float32Array(n * n * 4);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const x = -25344 + (c + 0.5) * 768;
      const y = -25344 + (r + 0.5) * 768;
      const k = tiles.findIndex((t) => Math.abs(x - t.x) <= t.size / 2 && Math.abs(y - t.y) <= t.size / 2);
      if (k >= 0) o.set([tiles[k].x, tiles[k].y, tiles[k].size, k + 1], (r * n + c) * 4);
    }
  return o;
}

interface Drawn extends Chunk {
  vao: WebGLVertexArrayObject;
  type: number;
  bytes: number;
  /** How far away, and how far it reaches from its middle, meters. */
  d: number;
  ball: number;
}

export class BuildingsView {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly list: Drawn[] = [];
  /** Smallest thing worth drawing, as an angle. */
  detail = 0.0024;
  triangles = 0;
  calls = 0;

  constructor(gl: GL, chunks: Chunk[], map: Float32Array) {
    this.gl = gl;
    this.p = new Program(gl, VS, FS, "buildings");
    for (const c of chunks) this.add(c);
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 66, 66, 0, gl.RGBA, gl.FLOAT, map);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    this.p.use();
    gl.uniform1i(this.p.u.u_tiles, 0);
    gl.uniform1i(this.p.u.u_map, 3);
  }

  add(c: Chunk) {
    const gl = this.gl;
    const wide = c.indices instanceof Uint32Array;
    const { vao } = vertexArray(
      gl,
      c.vertices,
      16,
      [
        { loc: 0, size: 2, type: gl.SHORT, offset: 0 },
        { loc: 1, size: 3, type: gl.UNSIGNED_SHORT, offset: 4 },
        { loc: 2, size: 4, type: gl.UNSIGNED_BYTE, offset: 10 },
      ],
      c.indices,
    );
    // The chip has its own copy now.
    this.list.push({ ...c, vertices: new ArrayBuffer(0), indices: new Uint16Array(0), vao, type: wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, bytes: wide ? 4 : 2, d: 0, ball: Math.hypot(c.r, c.hi / 2) });
  }

  /** Leave out half of what is far away and small, or put the last half back. True if there was still something to do. */
  thinner(out = true): boolean {
    if (out ? this.detail > 0.0024 * 3 : this.detail < 0.0024 * 1.5) return false;
    this.detail *= out ? 2 : 0.5;
    return true;
  }

  draw(cam: Camera) {
    const { gl, p, list } = this;
    p.use();
    gl.enable(gl.CULL_FACE);
    this.triangles = 0;
    this.calls = 0;
    // Near chunks first, so what they hide costs nothing.
    // The list keeps its order from frame to frame, so putting it right again is nearly free and makes no garbage.
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const x = c.x - cam.x;
      const y = c.y - cam.y;
      c.d = Math.sqrt(x * x + y * y);
      let k = i;
      for (; k > 0 && list[k - 1].d > c.d; k--) list[k] = list[k - 1];
      list[k] = c;
    }
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.d - c.r > 24_000 || !cam.sees(c.x, c.y, c.hi / 2, c.ball)) continue;
      const over = Math.max(0, c.d - c.r);
      const up = Math.max(0, cam.z - c.hi);
      const near = Math.sqrt(over * over + up * up);
      const small = near * this.detail * 4;
      let s = SIZES.length - 1;
      while (s > 0 && SIZES[s - 1] < small) s--;
      while (s < SIZES.length - 1 && SIZES[s] > small) s++;
      const n = c.upTo[clamp(s, 0, SIZES.length - 1)];
      if (!n) continue;
      gl.uniform3f(p.u.u_org, c.x - cam.x, c.y - cam.y, -cam.z);
      gl.uniform2f(p.u.u_chunk, c.x, c.y);
      gl.bindVertexArray(c.vao);
      gl.drawElements(gl.TRIANGLES, n, c.type, 0);
      this.triangles += n / 3;
      this.calls++;
    }
    gl.disable(gl.CULL_FACE);
  }
}

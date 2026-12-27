import type { Terrain } from "../world/unfold.ts";
import type { Camera } from "./camera.ts";
import { COMMON } from "./common.ts";
import { Program, vertexArray, type GL } from "./gl.ts";

const VS = `${COMMON}
layout(location=0) in vec3 a_pos;
layout(location=1) in vec2 a_uv;
layout(location=2) in float a_layer;
out vec3 v_rel;
out vec3 v_uv;
void main() {
  v_rel = a_pos - cam.xyz;
  v_uv = vec3(a_uv, a_layer);
  gl_Position = vp * vec4(v_rel, 1.0);
}`;

const FS = `${COMMON}
uniform sampler2DArray u_tiles;
uniform sampler2DArray u_shore;
uniform sampler2D u_waves;
uniform vec4 u_sea;  // drift of the two wave layers
uniform vec4 u_wake; // where the airplane first touched the water: x, y, how much foam, how wide by now
uniform vec4 u_hull; // the middle of the hull, and which way it points
uniform sampler2D u_skyline;
uniform vec4 u_plane; // the airplane from the camera, east and north, its height, and which way it points
uniform vec3 u_line; // its waterline: rear end, front end, half the width
in vec3 v_rel;
in vec3 v_uv;
out vec4 color;

// How a wind-roughened surface mirrors the sky and the sun. Waves too small to see still count:
// their slope is carried in the texture's third channel and widens the glitter instead.
vec3 sea(vec2 p, vec3 body, float open) {
  float D = length(v_rel);
  vec3 V = -v_rel / D;
  float cv = max(V.z, 0.004);
  vec4 g = textureLod(u_waves, p * 0.00171 + u_sea.xy * 0.02, 3.4);
  float gust = 0.62 + 0.9 * smoothstep(0.35, 0.68, g.a);
  // The waves are one small picture laid out over and over. Pushed about by the gusts it never shows its seams.
  p += (g.a - 0.5) * vec2(44.0, -37.0);
  // Two long swells at odds with each other, so the pattern never lines up with itself.
  vec4 a = 0.5 * (texture(u_waves, p * 0.0137 + u_sea.xy) + texture(u_waves, mat2(0.883, 0.469, -0.469, 0.883) * p * 0.0091 + u_sea.yx * 0.7));
  vec4 b = texture(u_waves, mat2(0.94, 0.342, -0.342, 0.94) * p * 0.0461 + u_sea.zw);
  vec4 c = texture(u_waves, mat2(0.966, -0.259, 0.259, 0.966) * p * 0.171 + u_sea.zw * 1.9);
  vec2 s = ((a.xy - 0.5) * 0.44 + mat2(0.94, -0.342, 0.342, 0.94) * (b.xy - 0.5) * 0.46 + mat2(0.966, 0.259, -0.259, 0.966) * (c.xy - 0.5) * 0.36) * gust;
  // Down low there are waves on the waves. They are what the eye reads height and speed from in the last hundred feet.
  float low = 1.0 - smoothstep(14.0, 55.0, cam.z);
  float close = low * (1.0 - smoothstep(50.0, 380.0, D));
  float more = 0.0;
  if (low > 0.0) {
    vec4 e = texture(u_waves, mat2(0.78, 0.626, -0.626, 0.78) * p * 0.49 + u_sea.zw * 3.3);
    vec4 k = texture(u_waves, mat2(0.53, -0.848, 0.848, 0.53) * p * 1.37 + u_sea.wz * 5.1);
    s += (mat2(0.78, -0.626, 0.626, 0.78) * (e.xy - 0.5) * 0.50 + mat2(0.53, 0.848, -0.848, 0.53) * (k.xy - 0.5) * 0.36) * gust * close;
    more = (e.z * 0.014 + k.z * 0.008) * close;
  }
  float var = more + 0.0016 + (a.z * 0.0289 + b.z * 0.053 + c.z * 0.033) * gust * gust * 0.62;
  float sg = sqrt(var);
  // Mean reflection of a rough sea, after Bruneton, Neyret and Holzschuch (2010).
  float F = 0.02 + 0.98 * pow(1.0 - cv, 5.0 * exp(-2.69 * sg)) / (1.0 + 22.7 * pow(sg, 1.5));
  vec3 N = normalize(vec3(-s, 1.0));
  vec3 R = reflect(-V, N);
  R.z = abs(R.z) + sg * 0.55;
  vec3 up = sky(normalize(R));
  // The banks, from the strip in skyline.ts: a building stands in the way of this much sky, seen from this wave.
  float s1 = abs(R.x) + abs(R.y);
  float at = R.x / s1;
  vec4 bank = texture(u_skyline, vec2(R.y >= 0.0 ? 0.25 - 0.25 * at : 0.75 + 0.25 * at, 0.5));
  float tall = bank.r * 21.25; tall *= tall;
  float off = bank.g * bank.g * 8000.0;
  float rise = tall / max(off - D, 25.0);
  float cover = (1.0 - smoothstep(rise * 0.3, rise * 2.0 + 0.10, R.z - sg * 0.55)) * smoothstep(2.0, 9.0, tall) * (1.0 - smoothstep(0.06, 0.24, cv)) * smoothstep(0.0, 150.0, off - D) * (1.0 - smoothstep(180.0, 420.0, cam.z));
  float face = dot(R.xy, sun.xy);
  vec3 city = mix(vec3(0.060, 0.075, 0.10), vec3(0.42, 0.28, 0.17), clamp(0.15 - face * 0.9, 0.0, 1.0));
  city = mix(far(max(dot(-V, sun.xyz), 0.0)), city, exp(-off * sun.w));
  up = mix(up, city, cover * 0.88);
  vec3 col = body * (1.0 + 0.5 * (s.x + s.y)) * (1.0 - F) + up * F;
  // Sun glitter from the share of facets tilted just right.
  vec3 H = normalize(V + sun.xyz);
  vec2 z = -H.xy / H.z - vec2(-s.x, -s.y) * -1.0;
  float pr = exp(-0.5 * dot(z, z) / var) / (6.2832 * var);
  float Fh = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
  float gl = 3.6 * 3.1416 * pr * Fh / (4.0 * H.z * H.z * H.z * H.z * max(cv, 0.06));
  // From high up a wide sheet of river glitters at once. It is bright, but it has a grain, and it is not paper.
  float high = smoothstep(120.0, 900.0, D) * smoothstep(0.02, 0.2, cv);
  gl *= mix(1.0, 0.30 + 1.25 * smoothstep(0.30, 0.72, a.a * 0.6 + g.a * 0.4), high);
  // Close by it is flakes and not a sheet: every small wave is alight or it isn't.
  gl *= mix(1.0, 0.16 + 1.9 * smoothstep(0.44, 0.60, b.a * 0.45 + c.a * 0.55), 1.0 - high);
  float cap0 = mix(3.4, 1.7, high);
  col += vec3(1.0, 0.70, 0.36) * (cap0 * (1.0 - exp(-gl * 0.66 / cap0))) * open;
  // Her shadow, which runs to meet her in the last few seconds.
  if (u_plane.z < 60.0) {
    vec2 h = v_rel.xy - u_plane.xy + sun.xy / sun.z * u_plane.z;
    float sh = sin(u_plane.w), ch = cos(u_plane.w), soft = 0.8 + u_plane.z * 0.09;
    float al = h.x * sh + h.y * ch, ac = abs(h.x * ch - h.y * sh);
    float body = max(ac - 2.0, abs(al) - 18.5), wing = max(abs(al + ac * 0.45 - 1.2) - mix(2.9, 0.8, ac / 17.0), ac - 17.0), tail = max(abs(al + ac * 0.5 + 17.5) - 1.3, ac - 6.2);
    col *= 1.0 - (0.62 - u_plane.z * 0.007) * (1.0 - smoothstep(-soft, soft, min(body, min(wing, tail))));
  }
  // A few whitecaps in the gusts, only where there is room to see them.
  vec2 dw = mat2(0.75, 0.66, -0.66, 0.75) * p; // along the crests, and down the wind
  float cap = texture(u_waves, dw * vec2(0.021, 0.085) + u_sea.zw * 0.6).a * 0.6 + texture(u_waves, dw * vec2(0.11, 0.31) + u_sea.zw).a * 0.4;
  cap = smoothstep(0.80, 0.90, cap + gust * 0.06) * (1.0 - smoothstep(40.0, 800.0, D));
  col = mix(col, vec3(0.50, 0.55, 0.60) * (0.55 + 0.45 * open), cap * 0.6);
  if (low > 0.0) {
    // Foam gathers in lanes down the wind, and stays where it is while she rushes over it.
    float lane = texture(u_waves, dw * vec2(0.0017, 0.0128)).a;
    float fleck = texture(u_waves, dw * vec2(0.0191, 0.0937) + s * 0.05).a * 0.62 + texture(u_waves, mat2(0.966, 0.259, -0.259, 0.966) * dw * vec2(0.073, 0.317)).a * 0.38;
    fleck = smoothstep(0.66, 0.80, fleck + (lane - 0.5) * 0.46) * low * (1.0 - smoothstep(120.0, 900.0, D));
    col = mix(col, vec3(0.58, 0.63, 0.68) * (0.5 + 0.5 * open), fleck * 0.55);
  }
  return col;
}

void main() {
  vec3 land = texture(u_tiles, v_uv).rgb;
  float shine = land.g;
  land = dusk(land);
  float px = length(vec2(length(dFdx(v_uv.xy)), length(dFdy(v_uv.xy)))) * 128.0;
  vec2 q = (v_uv.xy - 8.0 / 512.0) * (512.0 / 496.0) * (126.0 / 128.0) + 1.0 / 128.0;
  float d = (texture(u_shore, vec3(q, v_uv.z)).r - 0.5) * 20.0; // texels from shore, positive over water
  float wet = smoothstep(-0.5, 0.5, d / max(px, 0.06));
  // Close up the photograph runs out of pixels. A little grain keeps the ground from going to fog.
  float near = clamp(1.0 - px * 2.2, 0.0, 1.0);
  if (near > 0.0 && wet < 1.0) {
    vec2 g = (v_rel.xy + cam.xy);
    float grain = texture(u_waves, g * 0.043).a * 0.5 + texture(u_waves, g * 0.31).a * 0.5 - 0.5;
    land *= 1.0 + grain * 0.75 * near;
    // Closest of all, tufts of grass and crusts of snow.
    float by = near * (1.0 - smoothstep(15.0, 110.0, length(v_rel)));
    if (by > 0.0) {
      float tuft = texture(u_waves, g * 0.61).a * 0.4 + texture(u_waves, g * mat2(0.8, 0.6, -0.6, 0.8) * 0.083).a * 0.6;
      land = mix(land, land * mix(vec3(0.50, 0.46, 0.38), vec3(1.30, 1.31, 1.34), smoothstep(0.42, 0.60, tuft)), by * 0.75);
    }
  }
  vec3 col = land;
  vec3 fx = dFdx(v_rel), fy = dFdy(v_rel);
  float slope = abs(normalize(cross(fx, fy)).z);
  if (slope < 0.62) {
    // Cliffs: the Palisades, in columns, with snow on the ledges.
    vec3 p3 = v_rel + cam.xyz;
    float along = p3.x * 0.42 + p3.y * 0.91;
    float n = texture(u_waves, vec2(along * 0.021, p3.z * 0.0035)).a * 0.6 + texture(u_waves, vec2(along * 0.093, p3.z * 0.011)).a * 0.4;
    // They face away from the sun, so what light they have is the sky's.
    vec3 rock = mix(vec3(0.030, 0.032, 0.040), vec3(0.115, 0.118, 0.135), n) * (0.7 + 1.1 * dot(land, vec3(0.5)));
    rock = mix(rock, vec3(0.42, 0.47, 0.56), smoothstep(0.60, 0.72, texture(u_waves, vec2(along * 0.013, p3.z * 0.045)).a) * 0.6);
    // Ragged where rock meets snow, not along the edges of the ground's triangles.
    col = mix(rock, land, max(smoothstep(0.56, 0.62, slope), smoothstep(0.30, 0.52, slope + (n - 0.5) * 0.7)));
  }
  if (wet > 0.0) {
    vec2 p = v_rel.xy + cam.xy;
    // The picture under the water says whether the sun reaches it.
    float open = smoothstep(0.052, 0.098, shine);
    vec3 w = sea(p, vec3(0.016, 0.036, 0.044) * (0.45 + 0.75 * open), open);
    if (u_wake.z > 0.0) {
      // Behind her a trail of foam, back to where she touched. It spreads and thins as it is left behind.
      vec2 h = p - u_hull.xy, back = u_wake.xy - u_hull.xy;
      float L = max(length(back), 1.0);
      float t = clamp(dot(h, back) / (L * L), 0.0, 1.0);
      float left = t * L;
      float lace = texture(u_waves, p * 0.041).a * 0.5 + texture(u_waves, p * 0.153).a * 0.3 + texture(u_waves, p * 0.61).a * 0.2;
      float froth = texture(u_waves, p * 0.29).a;
      float wide = mix(6.0, u_wake.w, smoothstep(0.0, 260.0, left));
      float off = length(h - back * t) + (lace - 0.5) * wide * 1.1;
      float inside = 1.0 - smoothstep(wide * 0.55, wide, off);
      // Air beaten into the river turns it green first. The foam on top is whole behind her and tears into lace.
      w = mix(w, vec3(0.072, 0.135, 0.140) * (0.45 + 0.75 * open), 0.80 * u_wake.z * (1.0 - smoothstep(wide * 0.7, wide * 1.45, off)));
      float torn = mix(0.30, 0.60, smoothstep(0.0, 330.0, left));
      float ridge = smoothstep(wide * 0.45, wide * 0.8, off) * inside;
      float foam = inside * smoothstep(torn, torn + 0.20, lace + ridge * 0.16);
      vec3 snow = vec3(0.50, 0.56, 0.63) * (0.55 + 0.6 * lace) + SUNC * (0.10 + 0.55 * smoothstep(0.42, 0.75, lace)) * open;
      w = mix(w, snow, 0.94 * u_wake.z * foam);
      // Where hull and river meet: her shade on the water, and a broken line of foam.
      if (u_line.z > 0.0) {
        float along = clamp(dot(h, u_hull.zw), u_line.x + u_line.z, u_line.y - u_line.z);
        float d = length(h - u_hull.zw * along) - u_line.z * mix(0.45, 1.0, smoothstep(u_line.x, u_line.x + 7.0, along));
        w *= 1.0 - 0.42 * (1.0 - smoothstep(0.0, 6.5, d));
        w = mix(w, vec3(0.70, 0.75, 0.80), 0.7 * (1.0 - smoothstep(0.05, 0.55, abs(d - 0.15) + (froth - 0.45) * 1.5)));
      }
    }
    col = mix(land, w, wet);
  }
  color = vec4(show(air(col, v_rel)), 1.0);
}`;

/** What the airplane does to the river. */
export interface Wake {
  /** Where she first touched, how much foam there is, 0 to 1, and how wide it has spread. */
  x: number;
  y: number;
  on: number;
  r: number;
  /** The middle of the hull and the way it points. */
  hx: number;
  hy: number;
  dx: number;
  dy: number;
  /** Where the surface cuts the hull: meters from the middle, and half the width. */
  rear: number;
  front: number;
  half: number;
}

export class TerrainView {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly t: Terrain;
  private readonly far: Float64Array;
  private readonly close: number[] = [];
  drawn = 0;

  constructor(gl: GL, t: Terrain) {
    this.gl = gl;
    this.t = t;
    this.far = new Float64Array(t.ranges.length);
    this.p = new Program(gl, VS, FS, "terrain");
    this.vao = vertexArray(
      gl,
      t.vertices,
      20,
      [
        { loc: 0, size: 3, type: gl.FLOAT, offset: 0 },
        { loc: 1, size: 2, type: gl.UNSIGNED_SHORT, offset: 12, norm: true },
        { loc: 2, size: 1, type: gl.UNSIGNED_SHORT, offset: 16 },
      ],
      t.indices,
    ).vao;
    this.p.use();
    gl.uniform1i(this.p.u.u_tiles, 0);
    gl.uniform1i(this.p.u.u_shore, 1);
    gl.uniform1i(this.p.u.u_waves, 2);
    gl.uniform1i(this.p.u.u_skyline, 4);
  }

  draw(cam: Camera, time: number, wake: Wake, plane: { x: number; y: number; z: number; psi: number }) {
    const { gl, p, t, far, close } = this;
    p.use();
    // Waves run down the wind, from the northwest.
    gl.uniform4f(p.u.u_sea, time * 0.0118, -time * 0.0131, time * 0.031, -time * 0.0236);
    gl.uniform4f(p.u.u_wake, wake.x, wake.y, wake.on, wake.r);
    gl.uniform4f(p.u.u_hull, wake.hx, wake.hy, wake.dx, wake.dy);
    gl.uniform3f(p.u.u_line, wake.rear, wake.front, wake.half);
    gl.uniform4f(p.u.u_plane, plane.x - cam.x, plane.y - cam.y, plane.z, plane.psi);
    gl.bindVertexArray(this.vao);
    this.drawn = 0;
    // The twelve nearest pieces go first. The edges of the pieces behind them hang down out of sight, and what
    // cannot be seen is then not painted: in the flare that is almost half of all the water.
    close.length = 0;
    // High up little hides anything, and every piece by itself is one more call.
    const most = cam.z > 150 ? 4 : 12;
    for (let i = 0; i < t.ranges.length; i++) {
      const r = t.ranges[i];
      const seen = cam.sees(r.x, r.y, (r.lo + r.hi) / 2, r.r + (r.hi - r.lo) / 2);
      far[i] = seen ? Math.max(Math.abs(r.x - cam.x), Math.abs(r.y - cam.y)) - r.r * 0.7071 : Infinity;
      if (!seen) continue;
      let k = close.length;
      while (k > 0 && far[close[k - 1]] > far[i]) k--;
      if (k < most) close.splice(k, 0, i);
      if (close.length > most) close.pop();
    }
    for (const i of close) {
      this.piece(t.ranges[i].first, t.ranges[i].count);
      far[i] = Infinity;
    }
    // Neighbors in the list are often neighbors on the ground, so the rest merges into a few calls.
    let from = -1;
    let n = 0;
    for (let i = 0; i < t.ranges.length; i++) {
      if (far[i] === Infinity) continue;
      const r = t.ranges[i];
      if (from >= 0 && from + n === r.first) n += r.count;
      else {
        if (from >= 0) this.piece(from, n);
        from = r.first;
        n = r.count;
      }
    }
    if (from >= 0) this.piece(from, n);
  }

  private piece(first: number, count: number) {
    this.gl.drawElements(this.gl.TRIANGLES, count, this.gl.UNSIGNED_INT, first * 4);
    this.drawn++;
  }
}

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
uniform vec4 u_wake; // where the airplane touches the water: x, y, strength, length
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
  float var = 0.0016 + (a.z * 0.0289 + b.z * 0.053 + c.z * 0.033) * gust * gust * 0.62;
  float sg = sqrt(var);
  // Mean reflection of a rough sea, after Bruneton, Neyret and Holzschuch (2010).
  float F = 0.02 + 0.98 * pow(1.0 - cv, 5.0 * exp(-2.69 * sg)) / (1.0 + 22.7 * pow(sg, 1.5));
  vec3 N = normalize(vec3(-s, 1.0));
  vec3 R = reflect(-V, N);
  R.z = abs(R.z) + sg * 0.55;
  vec3 up = sky(normalize(R));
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
  float cap0 = mix(6.0, 1.75, high);
  col += vec3(1.0, 0.76, 0.47) * (cap0 * (1.0 - exp(-gl * 0.66 / cap0))) * open;
  // A few whitecaps in the gusts, only where there is room to see them.
  vec2 dw = mat2(0.75, 0.66, -0.66, 0.75) * p; // along the crests, and down the wind
  float cap = texture(u_waves, dw * vec2(0.021, 0.085) + u_sea.zw * 0.6).a * 0.6 + texture(u_waves, dw * vec2(0.11, 0.31) + u_sea.zw).a * 0.4;
  cap = smoothstep(0.80, 0.90, cap + gust * 0.06) * smoothstep(800.0, 40.0, D);
  col = mix(col, vec3(0.50, 0.55, 0.60) * (0.55 + 0.45 * open), cap * 0.6);
  return col;
}

void main() {
  vec3 land = texture(u_tiles, v_uv).rgb;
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
  }
  vec3 col = land;
  vec3 fx = dFdx(v_rel), fy = dFdy(v_rel);
  float slope = abs(normalize(cross(fx, fy)).z);
  if (slope < 0.62) {
    // Cliffs: the Palisades, in columns, with snow on the ledges.
    vec3 p3 = v_rel + cam.xyz;
    float along = p3.x * 0.42 + p3.y * 0.91;
    float n = texture(u_waves, vec2(along * 0.021, p3.z * 0.0035)).a * 0.6 + texture(u_waves, vec2(along * 0.093, p3.z * 0.011)).a * 0.4;
    vec3 rock = mix(vec3(0.045, 0.040, 0.038), vec3(0.19, 0.155, 0.13), n) * (0.75 + 0.5 * dot(land, vec3(0.5)));
    rock = mix(rock, vec3(0.42, 0.47, 0.56), smoothstep(0.60, 0.72, texture(u_waves, vec2(along * 0.013, p3.z * 0.045)).a) * 0.6);
    col = mix(rock, land, smoothstep(0.42, 0.62, slope));
  }
  if (wet > 0.0) {
    vec2 p = v_rel.xy + cam.xy;
    // The picture under the water says whether the sun reaches it.
    float open = smoothstep(0.052, 0.098, land.g);
    vec3 w = sea(p, vec3(0.030, 0.050, 0.054) * (0.45 + 0.75 * open), open);
    if (u_wake.z > 0.0) {
      float r = length(p - u_wake.xy);
      w = mix(w, vec3(0.75, 0.80, 0.85), u_wake.z * smoothstep(u_wake.w, u_wake.w * 0.3, r) * texture(u_waves, p * 0.09).a);
    }
    col = mix(land, w, wet);
  }
  color = vec4(show(air(col, v_rel)), 1.0);
}`;

export class TerrainView {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly t: Terrain;
  drawn = 0;

  constructor(gl: GL, t: Terrain) {
    this.gl = gl;
    this.t = t;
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
  }

  draw(cam: Camera, time: number, wake: { x: number; y: number; on: number; r: number }) {
    const { gl, p, t } = this;
    p.use();
    // Waves run down the wind, from the northwest.
    gl.uniform4f(p.u.u_sea, time * 0.0118, -time * 0.0131, time * 0.031, -time * 0.0236);
    gl.uniform4f(p.u.u_wake, wake.x, wake.y, wake.on, wake.r);
    gl.bindVertexArray(this.vao);
    this.drawn = 0;
    // Neighbors in the list are often neighbors on the ground, so runs merge into one call.
    let from = -1;
    let n = 0;
    for (const r of t.ranges) {
      if (cam.sees(r.x, r.y, (r.lo + r.hi) / 2, r.r + (r.hi - r.lo) / 2)) {
        if (from >= 0 && from + n === r.first) n += r.count;
        else {
          if (from >= 0) gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, from * 4);
          from = r.first;
          n = r.count;
          this.drawn++;
        }
      }
    }
    if (from >= 0) gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, from * 4);
  }
}

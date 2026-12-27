import { RUNWAY_Z, RUNWAYS } from "../world/airport.ts";
import type { Camera } from "./camera.ts";
import { COMMON } from "./common.ts";
import { Program, type GL } from "./gl.ts";

const VS = `${COMMON}
uniform vec4 u_r;   // near end from the camera (x, y), and its direction
uniform vec3 u_l;   // length, height from the camera
out vec3 v_rel;
out vec2 v_p;       // along, across
void main() {
  // Two dozen slices, so the picture stays straight right under the wheels.
  float i = float(gl_VertexID >> 1), side = float(gl_VertexID & 1) * 2.0 - 1.0;
  v_p = vec2(mix(-60.0, u_l.x + 60.0, i / 24.0), side * 30.0);
  v_rel = vec3(u_r.xy + u_r.zw * v_p.x + vec2(u_r.w, -u_r.z) * v_p.y, u_l.y);
  gl_Position = vp * vec4(v_rel, 1.0);
}`;
const FS = `${COMMON}
uniform vec3 u_l;
uniform vec4 u_d;    // digits at the near and far ends, -1 for none
uniform sampler2D u_waves;
in vec3 v_rel;
in vec2 v_p;
out vec4 color;
float band(float x, float a, float b, float w) { return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0); }
// Block numerals, 9 m tall and 4 wide, from seven strokes.
float digit(float d, vec2 p, vec2 w) {
  if (d < -0.5 || abs(p.x) > 3.0 || p.y < -1.0 || p.y > 10.0) return 0.0;
  bool a, b, c, e, f, g, h;
  if (d < 0.5) { a = b = c = e = f = h = true; g = false; }
  else if (d < 1.5) { a = e = f = g = h = false; b = c = true; p.x += 1.6; }
  else if (d < 2.5) { a = b = g = e = h = true; c = f = false; }
  else if (d < 3.5) { a = b = c = g = h = true; e = f = false; }
  else { f = g = b = c = true; a = e = h = false; }
  float o = 0.0;
  float L = band(p.x, -2.0, -1.0, w.y), Rr = band(p.x, 1.0, 2.0, w.y), M = band(p.x, -2.0, 2.0, w.y);
  float hi = band(p.y, 4.5, 9.0, w.x), lo = band(p.y, 0.0, 4.5, w.x);
  if (a) o = max(o, M * band(p.y, 8.0, 9.0, w.x));
  if (g) o = max(o, M * band(p.y, 4.0, 5.0, w.x));
  if (h) o = max(o, M * band(p.y, 0.0, 1.0, w.x));
  if (f) o = max(o, L * hi);
  if (b) o = max(o, Rr * hi);
  if (e) o = max(o, L * lo);
  if (c) o = max(o, Rr * lo);
  return o;
}
void main() {
  vec2 w = max(fwidth(v_p), vec2(0.02));
  float x = v_p.x, y = v_p.y, ay = abs(y), L = u_l.x;
  float n = texture(u_waves, (v_rel.xy + cam.xy) * 0.031).a * 0.6 + texture(u_waves, (v_rel.xy + cam.xy) * 0.23).a * 0.4;
  float e = min(x, L - x);          // from the nearer end
  float yy = x < L * 0.5 ? y : -y;  // seen from that end
  float fine = texture(u_waves, v_p * vec2(0.31, 0.43) + n * 0.02).a;
  float near = clamp(1.4 - w.x * 4.0, 0.0, 1.0);
  // Asphalt laid in lanes, a different day each, with tarred seams between them.
  float lane = floor(y / 7.62 + 0.5);
  vec3 c = vec3(0.078, 0.079, 0.085) * (0.66 + 0.55 * n) * (0.90 + 0.2 * fract(sin(lane * 12.99 + floor(x / 183.0) * 4.7) * 43758.5)) * (1.0 + (fine - 0.5) * 0.55 * near);
  float seam = band(abs(fract(y / 7.62) - 0.5) * 7.62, -1.0, 0.06 + n * 0.05, w.y) + band(abs(fract(x / 45.7 + n * 0.012) - 0.5) * 45.7, -1.0, 0.07, w.x);
  c *= 1.0 - 0.42 * clamp(seam, 0.0, 1.0) * near;
  // Rubber: thousands of landings, each a pair of long thin streaks.
  float rub = texture(u_waves, vec2(x * 0.0021, y * 0.41 + 0.2)).a * 0.6 + texture(u_waves, vec2(x * 0.0063 + 0.4, y * 1.3)).a * 0.4;
  float zone = smoothstep(130.0, 330.0, e) * (1.0 - smoothstep(520.0, 1000.0, e));
  c *= 1.0 - (0.62 * smoothstep(0.42, 0.68, rub) * band(ay, 1.2, 8.5, 3.0) + 0.22 * band(ay, 1.0, 7.0, 3.0)) * zone;
  c *= 1.0 - 0.16 * smoothstep(0.5, 0.75, rub) * band(ay, 2.2, 6.0, 1.5);
  float p = 0.0;
  p = max(p, band(ay, 21.4, 22.3, w.y));
  p = max(p, band(ay, -0.45, 0.45, w.y) * band(fract((e - 95.0) / 61.0) * 61.0, 0.0, 36.6, w.x) * step(95.0, e));
  p = max(p, band(e, 6.0, 52.0, w.x) * band(ay, 1.0, 20.0, w.y) * band(abs(fract((ay - 1.0) / 3.2) - 0.5) * 3.2, -1.0, 0.9, w.y));
  p = max(p, band(e, 300.0, 345.0, w.x) * band(ay, 5.5, 11.5, w.y));
  for (float k = 1.0; k < 4.0; k += 1.0) p = max(p, band(e, 150.0 + step(1.5, k) * 150.0 * (k - 0.0), 172.0 + step(1.5, k) * 150.0 * (k - 0.0), w.x) * band(abs(fract((ay - 5.0) / 3.3) - 0.5) * 3.3, -1.0, 0.9, w.y) * band(ay, 5.0, 5.0 + 3.3 * (4.0 - k), w.y));
  vec2 dg = x < L * 0.5 ? u_d.xy : u_d.zw;
  if (dg.y < -0.5) p = max(p, digit(dg.x, vec2(yy, e - 68.0), w));
  else p = max(p, max(digit(dg.x, vec2(yy + 3.1, e - 68.0), w), digit(dg.y, vec2(yy - 3.1, e - 68.0), w)));
  // Paint wears off where the wheels go.
  c = mix(c, vec3(0.62, 0.63, 0.64), p * (0.60 + 0.40 * n) * (1.0 - 0.35 * near * (1.0 - smoothstep(0.3, 0.62, fine))) * (1.0 - 0.4 * zone * smoothstep(0.45, 0.7, rub)));
  // Plowed clean that morning, with a little left along the edges.
  float edge = smoothstep(21.5, 25.0, ay + n * 5.0 - 2.5);
  // Thrown there by the plows: lumps and hollows, and dirt in it.
  float lump = texture(u_waves, v_p * vec2(0.27, 0.35) + n * 0.03).a * 0.6 + texture(u_waves, v_p * vec2(0.083, 0.11)).a * 0.4;
  c = mix(c, mix(vec3(0.17, 0.165, 0.16), vec3(0.64, 0.67, 0.71), smoothstep(0.34, 0.62, lump)), edge * 0.85);
  // Edge lights, one every 200 feet.
  float lamp = (1.0 - smoothstep(0.12, 0.34 + w.y, length(vec2(abs(fract(x / 61.0) - 0.5) * 61.0, ay - 23.4))));
  c = mix(c, vec3(2.2, 2.1, 1.8), lamp * clamp(1.5 - w.x * 1.6, 0.0, 1.0));
  vec3 lit = vec3(1.02, 0.96, 0.92);
  float a = (1.0 - smoothstep(25.0, 30.0, ay)) * smoothstep(-60.0, -20.0, x) * smoothstep(-60.0, -20.0, L - x);
  color = vec4(show(air(c * lit, v_rel)), a);
}`;

/** Fresh paint for LaGuardia: the photograph is too coarse to take off from. */
export class RunwayView {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  constructor(gl: GL) {
    this.gl = gl;
    this.p = new Program(gl, VS, FS, "runway");
    this.vao = gl.createVertexArray()!;
    this.p.use();
    gl.uniform1i(this.p.u.u_waves, 2);
  }

  draw(cam: Camera) {
    const { gl, p } = this;
    const [a] = RUNWAYS;
    if (Math.hypot(a.x - cam.x, a.y - cam.y) > 9000) return;
    p.use();
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-2, -4);
    gl.depthMask(false);
    // The crossing runway first, so 4-22 lies on top where they meet.
    for (const r of [RUNWAYS[1], RUNWAYS[0]]) {
      gl.uniform4f(p.u.u_r, r.x - cam.x, r.y - cam.y, Math.sin(r.heading), Math.cos(r.heading));
      gl.uniform3f(p.u.u_l, r.length, RUNWAY_Z + 0.08 - cam.z, 0);
      const d = r.name.flatMap((s) => (s.length > 1 ? [Number(s[0]), Number(s[1])] : [Number(s), -1]));
      gl.uniform4f(p.u.u_d, d[0], d[1], d[2], d[3]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 50);
    }
    gl.depthMask(true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.disable(gl.BLEND);
  }
}

import type { Model } from "../world/models.ts";
import { COMMON } from "./common.ts";
import { Program, vertexArray, type GL } from "./gl.ts";

const VS = `${COMMON}
layout(location=0) in vec3 a_pos;
layout(location=1) in vec3 a_n;
layout(location=2) in vec4 a_c;
uniform mat3 u_rot;   // body to east-north-up
uniform vec3 u_at;    // from the camera
uniform vec2 u_move;  // flap angle, gear
out vec3 v_rel;
out vec3 v_n;
out vec3 v_body;
flat out float v_m;
out vec3 v_c;
void main() {
  vec3 p = a_pos;
  vec3 n = a_n;
  float m = floor(a_c.a * 255.0 + 0.5);
  if (m == 2.0) {
    // Flaps swing down and slide back about the wing's trailing edge.
    float y = abs(p.y);
    float hx = y < 6.4 ? mix(-2.35, -2.75, (y - 2.1) / 4.2) : mix(-2.75, -4.62, (y - 6.5) / 6.7);
    float hz = y < 6.4 ? mix(1.02, 0.66, (y - 2.1) / 4.2) : mix(0.64, 0.05, (y - 6.5) / 6.7);
    float s = sin(u_move.x), c = cos(u_move.x);
    vec2 d = vec2(p.x - hx, p.z - hz);
    p.x = hx + d.x * c - d.y * s - u_move.x * 0.9;
    p.z = hz - d.x * s + d.y * c + u_move.x * 0.25;
  } else if (m == 3.0) p = u_move.y < 0.02 ? vec3(0.0) : p - vec3(0.0, 0.0, (1.0 - u_move.y) * 2.4);
  v_c = a_c.rgb;
  if (m == 6.0) {
    // Geese. Green is how far out on the wing, blue the bird's own beat; red is the shade.
    float f = sin(u_move.x + a_c.b * 18.85);
    p.z -= a_c.g * (0.30 * f + 0.08) + a_c.g * a_c.g * 0.16 * sin(u_move.x + a_c.b * 18.85 - 0.8);
    v_c = mix(vec3(0.20, 0.17, 0.15), vec3(0.84, 0.81, 0.77), a_c.r);
  }
  v_body = p;
  v_m = m;
  v_n = u_rot * n;
  v_rel = u_rot * p + u_at;
  gl_Position = vp * vec4(v_rel, 1.0);
}`;
const FS = `${COMMON}
in vec3 v_rel;
in vec3 v_n;
in vec3 v_body;
flat in float v_m;
in vec3 v_c;
uniform float u_wet;  // height of the waterline in the world, relative to the camera
out vec4 color;
void main() {
  vec3 n = normalize(v_n);
  vec3 V = normalize(v_rel);
  if (dot(n, V) > 0.0) n = -n;
  vec3 a = v_c * v_c;
  float shine = 0.05;
  if (v_m == 1.0) {
    // Cabin windows, doors, and the flight deck's six panes.
    float up = -v_body.z, x = v_body.x, side = abs(v_body.y);
    float w = fwidth(x) + fwidth(up);
    float win = (1.0 - smoothstep(0.16, 0.20, abs(up - 0.42))) * (1.0 - smoothstep(0.11, 0.15, abs(fract(x / 0.53) - 0.5) * 0.53));
    win *= step(x, 10.6) * step(-13.0, x) * clamp(1.5 - w * 3.0, 0.0, 1.0);
    // Two doors each side, and two exits over the wing: a thin line round each.
    float d1 = max(abs(x - 11.75) - 0.42, abs(up - 0.28) - 0.93), d2 = max(abs(x + 14.1) - 0.42, abs(up - 0.34) - 0.93);
    float d3 = max(abs(abs(x + 0.55) - 0.46) - 0.27, abs(up - 0.34) - 0.52);
    float door = min(abs(d1), min(abs(d2), abs(d3)));
    float edge = (1.0 - smoothstep(0.02, 0.045, door)) * clamp(1.3 - w * 6.0, 0.0, 1.0) * step(0.3, side);
    float lo = 0.55 + (14.75 - x) * 0.17;
    float deck = step(13.62, x) * step(x, 14.78) * step(lo, up) * step(0.045, side);
    float pane = step(12.72, x) * step(x, 13.56) * step(lo, up) * step(up, 1.36 - (13.56 - x) * 0.42);
    deck = max(deck, pane);
    a = mix(a * (1.0 - 0.45 * edge), vec3(0.012, 0.015, 0.02), max(win, deck));
    shine = mix(0.05, 0.35, max(win, deck));
    // Skin joints: rings round the hull, and a lap joint under the windows.
    float ring = abs(fract((x + 0.4) / 3.18) - 0.5) * 3.18;
    float seam = 1.0 - smoothstep(0.012, 0.035 + w * 0.5, min(ring, min(abs(up + 0.62), abs(up - 1.35))));
    a *= 1.0 - 0.16 * seam * clamp(1.4 - w * 5.0, 0.0, 1.0) * step(x, 12.6) * step(-17.0, x);
    // The radome is another material.
    a *= 1.0 - 0.05 * step(15.2, x);
    shine = max(shine, 0.095);
  } else if (v_m == 8.0 && abs(v_body.y) > 2.2 && abs(v_body.y) < 17.0) {
    // The wing: bare metal along the front, then the lines of spars, spoilers and ailerons.
    float y = abs(v_body.y);
    float lead = y < 6.4 ? mix(3.54, 1.32, (y - 2.2) / 4.2) : mix(1.32, -4.04, (y - 6.4) / 10.3);
    float chord = y < 6.4 ? mix(6.2, 3.95, (y - 2.2) / 4.2) : mix(3.95, 1.56, (y - 6.4) / 10.3);
    float c = (lead - v_body.x) / chord, px = fwidth(v_body.x) + fwidth(y);
    float show1 = clamp(1.4 - px * 4.0, 0.0, 1.0);
    float slat = 1.0 - smoothstep(0.145, 0.150 + px * 0.2, c);
    a = mix(a, vec3(0.50, 0.52, 0.54), slat * 0.8);
    shine = mix(0.06, 0.34, slat);
    float line = min(abs(c - 0.15) * chord, abs(c - 0.70) * chord);
    float span = min(abs(fract((y - 0.6) / 2.62) - 0.5) * 2.62, 9.0);
    line = min(line, c < 0.15 || c > 0.70 ? span : 9.0);
    a *= 1.0 - 0.34 * (1.0 - smoothstep(0.015, 0.05 + px * 0.5, line)) * show1;
  } else if (v_m == 4.0) {
    // The fan: 36 swept blades round a spinner with a white comma on it.
    vec2 q = vec2(abs(v_body.y) - 5.75, v_body.z - 1.72);
    float r = length(q);
    if (v_body.x > 3.5 && v_body.x < 3.68) {
      float t = atan(q.y, q.x) * 5.73 + r * 5.0;
      float bl = fract(t);
      a = mix(vec3(0.010), vec3(0.20, 0.21, 0.23), smoothstep(0.0, 0.75, bl) * (1.0 - smoothstep(0.86, 1.0, bl))) * smoothstep(0.92, 0.6, r);
      shine = 0.12;
    } else if (v_body.x >= 3.68 && r < 0.31) a = mix(a, vec3(0.75), step(0.5, fract(atan(q.y, q.x) * 0.159 + r * 2.2)) * step(0.08, r) * step(r, 0.2));
  } else if (v_m == 7.0) shine = 0.55;
  else if (v_m == 5.0) {
    float row = abs(fract(v_body.z / 2.4 + 0.12) - 0.5);
    float win = step(row, 0.17) * step(abs(fract(v_body.x / 1.5) - 0.5), 0.40) * step(abs(n.z), 0.5);
    a = mix(a, vec3(0.02, 0.03, 0.04), win);
  }
  float nl = max(dot(n, sun.xyz), 0.0);
  vec3 light = SUNC * 1.5 * nl + SKYC * (0.26 + 0.17 * n.z) + vec3(0.075, 0.085, 0.10) * max(-n.z, 0.0);
  vec3 c = a * light;
  vec3 R = reflect(V, n);
  float F = shine + (1.0 - shine) * pow(1.0 - max(-dot(n, V), 0.0), 5.0) * 0.75;
  // Paint and glass mirror the sky above, the dark river below, and the line of the horizon between them.
  float mu = max(dot(R, sun.xyz), 0.0);
  vec3 below = mix(vec3(0.035, 0.06, 0.09), far(mu) * 0.62, exp(R.z * 5.0));
  vec3 mir = mix(below, sky(vec3(R.xy, max(R.z, 0.0))), smoothstep(-0.035, 0.035, R.z));
  if (shine > 0.5) c *= 0.35;
  c = c * (1.0 - F * 0.5) + mir * F;
  c += SUNC * (pow(mu, 60.0) * 1.3 + pow(mu, 900.0) * 9.0);
  color = vec4(show(air(c, v_rel)), 1.0);
}`;

export class MeshView {
  private readonly gl: GL;
  private readonly p: Program;
  constructor(gl: GL) {
    this.gl = gl;
    this.p = new Program(gl, VS, FS, "mesh");
  }

  load(m: Model) {
    const gl = this.gl;
    const { vao } = vertexArray(
      gl,
      m.vertices,
      20,
      [
        { loc: 0, size: 3, type: gl.FLOAT, offset: 0 },
        { loc: 1, size: 3, type: gl.BYTE, offset: 12, norm: true },
        { loc: 2, size: 4, type: gl.UNSIGNED_BYTE, offset: 16, norm: true },
      ],
      m.indices,
    );
    return { vao, count: m.indices.length };
  }

  /** rot: body to east-north-up, column major. at: from the camera. */
  draw(m: { vao: WebGLVertexArrayObject; count: number }, rot: Float32Array, x: number, y: number, z: number, flap = 0, gear = 0) {
    const { gl, p } = this;
    p.use();
    gl.uniformMatrix3fv(p.u.u_rot, false, rot);
    gl.uniform3f(p.u.u_at, x, y, z);
    gl.uniform2f(p.u.u_move, flap, gear);
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
  }
}

/** Heading, pitch and bank to a matrix that takes body axes to east-north-up. */
export function bodyMatrix(heading: number, pitch: number, bank: number, out: Float32Array) {
  const [sh, ch, sp, cp, sb, cb] = [Math.sin(heading), Math.cos(heading), Math.sin(pitch), Math.cos(pitch), Math.sin(bank), Math.cos(bank)];
  // Forward, right and down, each written east, north, up.
  out[0] = sh * cp;
  out[1] = ch * cp;
  out[2] = sp;
  const rx = [ch, -sh, 0];
  const dn = [sh * sp, ch * sp, -cp];
  for (let i = 0; i < 3; i++) {
    out[3 + i] = rx[i] * cb + dn[i] * sb;
    out[6 + i] = dn[i] * cb - rx[i] * sb;
  }
  return out;
}

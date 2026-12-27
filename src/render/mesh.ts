import { HINGES, MOVES, type Model } from "../world/models.ts";
import { COMMON } from "./common.ts";
import { Program, vertexArray, type GL } from "./gl.ts";

const list = (from: number) => HINGES.map((h) => `vec3(${[0, 1, 2].map((k) => h[from + k].toFixed(4))})`).join(", ");
const n = HINGES.length;

const VS = `${COMMON}
// Where each moving part hangs: its inner end and its outer one, see HINGES in models.ts.
const vec3 IN[${n}] = vec3[${n}](${list(0)});
const vec3 OUT[${n}] = vec3[${n}](${list(3)});
uniform vec4 u_surf;  // ailerons and rudder as shares, elevator in radians, speed brakes as a share: x, z, y, w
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
  v_body = p;
  if (m >= ${MOVES}.0) {
    int k = int(m) - ${MOVES};
    vec3 a = IN[k], b = OUT[k];
    if (k == 8) {
      float hx = mix(a.y, b.y, (-p.z - a.x) / (b.x - a.x));
      float t = u_surf.z * 0.44, s = sin(t), c = cos(t), d = p.x - hx;
      p.x = hx + d * c + p.y * s;
      p.y = p.y * c - d * s;
      n.xy = vec2(n.x * c + n.y * s, n.y * c - n.x * s);
    } else {
      float side = sign(p.y), roll = u_surf.x * side, out1 = clamp(u_move.x / 0.17, 0.0, 1.0);
      vec2 h = mix(a.yz, b.yz, (abs(p.y) - a.x) / (b.x - a.x)), go = vec2(0.0);
      float t = 0.0; // the rear edge down
      if (k == 0) t = min(u_move.x, 0.087) - roll * 0.42;
      else if (k == 1) t = u_surf.y;
      else if (k < 4) t = -0.70 * u_surf.w - (k == 3 ? 0.55 * clamp(roll * 1.5 - 0.12, 0.0, 1.0) : 0.0);
      else if (k < 6) { t = -0.34 * out1; go = vec2(0.27, 0.10) * out1; }
      else { t = u_move.x; go = vec2(-0.9, 0.25) * u_move.x; }
      float s = sin(t), c = cos(t);
      vec2 d = p.xz - h;
      p.xz = h + go + vec2(d.x * c + d.y * s, d.y * c - d.x * s);
      n.xz = vec2(n.x * c + n.z * s, n.z * c - n.x * s);
    }
  } else if (m == 3.0) p = u_move.y < 0.02 ? vec3(0.0) : p - vec3(0.0, 0.0, (1.0 - u_move.y) * 2.4);
  v_c = a_c.rgb;
  if (m == 6.0) {
    // Geese. Green is how far out on the wing, blue the bird's own beat; red is the shade.
    float f = sin(u_move.x + a_c.b * 18.85);
    p.z -= a_c.g * (0.30 * f + 0.08) + a_c.g * a_c.g * 0.16 * sin(u_move.x + a_c.b * 18.85 - 0.8);
    v_c = mix(vec3(0.20, 0.17, 0.15), vec3(0.84, 0.81, 0.77), a_c.r);
  }
  if (m < ${MOVES}.0) v_body = p;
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
uniform sampler2D u_waves;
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
  } else if (v_m >= 8.0) {
    // Wing, tail, fin, and all that moves on them. x is along the chord, y along the span, up the fin on the fin.
    bool upright = v_m == 10.0 || v_m == 24.0;
    vec2 q = vec2(v_body.x, upright ? -v_body.z : abs(v_body.y));
    float px = fwidth(q.x) + fwidth(q.y), fine = clamp(1.5 - px * 9.0, 0.0, 1.0), lines = clamp(1.4 - px * 4.0, 0.0, 1.0);
    // Paint is never one paint: each panel a shade of its own, and the wind draws the dirt back along it.
    float bay = floor(q.y / 1.31), along = floor(q.x / 1.7);
    a *= 0.955 + 0.09 * hash(vec2(bay, along) + v_m * 3.1);
    float dirt = texture(u_waves, vec2(q.x * 0.013, q.y * 0.61)).a * 0.6 + texture(u_waves, vec2(q.x * 0.045, q.y * 2.3)).a * 0.4;
    a *= 1.0 - 0.20 * smoothstep(0.44, 0.72, dirt);
    float line = 9.0, rivet = 9.0;
    shine = 0.07;
    if (v_m == 8.0) {
      float y = q.y;
      float lead = y < 6.4 ? mix(3.54, 1.32, (y - 2.2) / 4.2) : mix(1.32, -4.04, (y - 6.4) / 10.3);
      float chord = y < 6.4 ? mix(6.2, 3.95, (y - 2.2) / 4.2) : mix(3.95, 1.56, (y - 6.4) / 10.3);
      float c = (lead - q.x) / chord;
      // The upper side is whatever lies over the line through the middle of the wing.
      float topside = step(v_body.z, y < 6.4 ? mix(1.09, 0.66, (y - 1.98) / 4.42) : mix(0.66, -0.25, (y - 6.4) / 10.3));
      // Under the slats, and between them, bare metal worn by rain and grit.
      float nose = 1.0 - smoothstep(0.125, 0.130 + px * 0.2, c);
      a = mix(a, vec3(0.30, 0.31, 0.32), nose * 0.85);
      shine = mix(shine, 0.26, nose);
      // Under the spoilers, primer. It shows when they stand up.
      float well = topside * step(0.60, c) * step(c, y < 6.0 ? 0.75 : 0.79) * max(step(3.1, y) * step(y, 5.7), step(6.75, y) * step(y, 12.93));
      a = mix(a, vec3(0.16, 0.19, 0.13), well);
      line = min(abs(c - 0.36) * chord, min(abs(c - 0.575) * chord, abs(c - 0.82) * chord));
      if (c > 0.14 && c < 0.57) line = min(line, abs(fract((y - 0.6) / 2.62) - 0.5) * 2.62);
      rivet = min(abs(c - 0.345) * chord, abs(c - 0.56) * chord);
      // The way out over the wing: a dark walkway with a yellow edge, on top only.
      float walk = max(max(2.0 - y, y - 4.35), max(0.24 - c, c - 0.555) * chord);
      a = mix(a, vec3(0.115, 0.12, 0.125) * (0.85 + 0.4 * dirt), topside * (1.0 - smoothstep(-0.02, 0.02 + px, walk)) * 0.75);
      a = mix(a, vec3(0.62, 0.42, 0.05), topside * (1.0 - smoothstep(0.03, 0.045 + px, abs(walk - 0.03))) * lines * 0.8);
      // Fuel panels underneath.
      if (topside < 0.5) line = min(line, abs(length((vec2(fract(y / 1.31) - 0.5, (c - 0.42) * chord / 1.31)) * vec2(1.0, 1.7)) * 1.31 - 0.24));
    } else if (v_m < 11.0) {
      // Tail and fin: a metal nose, two spars, ribs.
      float lead = v_m == 9.0 ? mix(-16.2, -19.08, (q.y - 0.4) / 5.7) : mix(-14.0, -18.3, (q.y - 2.6) / 5.15);
      float chord = v_m == 9.0 ? mix(4.05, 1.52, (q.y - 0.4) / 5.7) : mix(5.75, 2.35, (q.y - 2.6) / 5.15);
      float c = (lead - q.x) / chord;
      float nose = (1.0 - smoothstep(0.055, 0.06 + px * 0.3, c)) * step(0.7, q.y) * step(v_m == 10.0 ? 3.0 : 0.0, q.y);
      a = mix(a, vec3(0.52, 0.53, 0.55), nose * 0.9);
      shine = mix(shine, 0.30, nose);
      line = min(abs(c - 0.24) * chord, abs(fract(q.y / 1.42) - 0.5) * 1.42 + step(c, 0.24) * 9.0);
      rivet = abs(c - 0.255) * chord;
    } else {
      int k = int(v_m) - ${MOVES};
      if (k == 4 || k == 5) {
        // Slats: polished once, and since then sanded by every cloud.
        float chips = smoothstep(0.60, 0.70, texture(u_waves, q * vec2(1.9, 0.83)).a);
        a = mix(a, vec3(0.40, 0.41, 0.42), 0.45 * chips);
        shine = mix(0.38, 0.16, chips);
      } else {
        shine = 0.10;
        // Honeycomb parts have no rivets, but bonded ribs and a darker trailing edge.
        line = abs(fract(q.y / 0.94) - 0.5) * 0.94 + 0.02;
        a *= 1.0 - 0.10 * smoothstep(0.5, 0.75, dirt);
      }
    }
    a *= 1.0 - 0.40 * (1.0 - smoothstep(0.012, 0.035 + px * 0.55, line)) * lines;
    float dots = (1.0 - smoothstep(0.010, 0.022 + px * 0.3, rivet)) * smoothstep(0.30, 0.42, abs(fract(q.y / 0.085) - 0.5));
    a *= 1.0 - 0.22 * dots * fine;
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
    this.p.use();
    gl.uniform1i(this.p.u.u_waves, 2);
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

  /** rot: body to east-north-up, column major. at: from the camera. The last four: how the control surfaces stand. */
  draw(m: { vao: WebGLVertexArrayObject; count: number }, rot: Float32Array, x: number, y: number, z: number, flap = 0, gear = 0, ail = 0, elev = 0, rud = 0, brake = 0) {
    const { gl, p } = this;
    p.use();
    gl.uniformMatrix3fv(p.u.u_rot, false, rot);
    gl.uniform3f(p.u.u_at, x, y, z);
    gl.uniform2f(p.u.u_move, flap, gear);
    gl.uniform4f(p.u.u_surf, ail, elev, rud, brake);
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

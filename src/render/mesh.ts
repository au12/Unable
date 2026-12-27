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
  v_body = p;
  v_m = m;
  v_c = a_c.rgb;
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
    // Cabin windows, and the flight deck's.
    float row = abs(v_body.z + 0.42);
    float w = fwidth(v_body.x) + fwidth(v_body.z);
    float win = smoothstep(0.20, 0.16, row) * smoothstep(0.15, 0.11, abs(fract(v_body.x / 0.53) - 0.5) * 0.53);
    win *= step(v_body.x, 11.2) * step(-13.4, v_body.x) * clamp(1.5 - w * 3.0, 0.0, 1.0);
    float deck = step(13.55, v_body.x) * step(v_body.x, 14.9) * step(-1.32, v_body.z) * step(v_body.z, -0.62 - (v_body.x - 13.5) * 0.16);
    a = mix(a, vec3(0.012, 0.015, 0.02), max(win, deck));
    shine = mix(0.05, 0.35, max(win, deck));
  } else if (v_m == 5.0) {
    float row = abs(fract(v_body.z / 2.4 + 0.12) - 0.5);
    float win = step(row, 0.17) * step(abs(fract(v_body.x / 1.5) - 0.5), 0.40) * step(abs(n.z), 0.5);
    a = mix(a, vec3(0.02, 0.03, 0.04), win);
  }
  float nl = max(dot(n, sun.xyz), 0.0);
  vec3 light = SUNC * 2.3 * nl + SKYC * (0.34 + 0.20 * n.z) + vec3(0.10, 0.10, 0.105) * max(-n.z, 0.0);
  vec3 c = a * light;
  vec3 R = reflect(V, n);
  float F = shine + (1.0 - shine) * pow(1.0 - max(-dot(n, V), 0.0), 5.0) * 0.6;
  c += sky(vec3(R.xy, abs(R.z))) * F;
  c += SUNC * pow(max(dot(R, sun.xyz), 0.0), 60.0) * 2.2;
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

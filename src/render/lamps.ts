import type { Camera } from "./camera.ts";
import { COMMON } from "./common.ts";
import { Program, type GL } from "./gl.ts";

const VS = `${COMMON}
uniform mat3 u_rot;
uniform vec3 u_at;
uniform vec3 u_t; // seconds, pixels a meter covers at one meter, and one over the picture's height in units of 390
out vec3 v_c;
void main() {
  // Red on the left tip, green on the right, white on the tail, two white flashes at the tips, and a slow red one on her back.
  int i = gl_VertexID;
  float side = i == 0 || i == 3 ? -1.0 : 1.0;
  vec3 p = i < 2 ? vec3(-4.35, 17.0 * side, -0.3) : i == 2 ? vec3(-21.3, 0.0, -1.35) : i < 5 ? vec3(-4.9, 17.05 * side, -0.32) : i == 5 ? vec3(1.0, 0.0, -2.12) : vec3(1.0, 0.0, 2.45);
  vec3 c = i == 0 ? vec3(1.0, 0.10, 0.06) : i == 1 ? vec3(0.08, 1.0, 0.30) : i == 2 ? vec3(0.9, 0.85, 0.75) : i < 5 ? vec3(1.0, 0.98, 0.95) : vec3(1.0, 0.08, 0.05);
  float s = fract(u_t.x / 1.15), b = fract(u_t.x / 1.15 + 0.5);
  float on = i < 3 ? 0.55 : i < 5 ? (s < 0.045 || (s > 0.12 && s < 0.165) ? 1.6 : 0.0) : b < 0.09 ? 1.3 : 0.0;
  vec3 r = u_rot * p + u_at;
  gl_Position = vp * vec4(r * 0.995, 1.0);
  float px = clamp(u_t.y * 2.6 / max(gl_Position.w, 1.0), 9.0 * u_t.z, 70.0 * u_t.z);
  gl_PointSize = on > 0.0 ? px * sqrt(on) : 0.0;
  if (on <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  v_c = c * min(on, 1.0) * exp(-length(r) / 6000.0);
}`;
const FS = `precision highp float;
in vec3 v_c;
out vec4 color;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float k = max(1.0 - r, 0.0);
  color = vec4(v_c * k * k * 0.55 + vec3(dot(v_c, vec3(0.5))) * smoothstep(0.22, 0.05, r), 0.0);
}`;

/** The airplane's own lights. Seven points in one call. */
export class Lamps {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  constructor(gl: GL) {
    this.gl = gl;
    this.p = new Program(gl, VS, FS, "lamps");
    this.vao = gl.createVertexArray()!;
  }

  draw(cam: Camera, rot: Float32Array, x: number, y: number, z: number, time: number, height: number) {
    const { gl, p } = this;
    p.use();
    gl.uniformMatrix3fv(p.u.u_rot, false, rot);
    gl.uniform3f(p.u.u_at, x, y, z);
    gl.uniform3f(p.u.u_t, time, height / (2 * Math.tan(cam.fov / 2)), height / 390);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, 7);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}

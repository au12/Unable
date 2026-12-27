import type { Camera } from "./camera.ts";
import { COMMON, SUN } from "./common.ts";
import { Program, type GL } from "./gl.ts";

const VS = `${COMMON}
uniform vec4 u_at; // the sun on the screen, how strong, width over height
out vec2 v_p;
void main() {
  v_p = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  gl_Position = vec4(u_at.xy + v_p * vec2(1.7 / u_at.w, 1.7), 0.0, 1.0);
}`;
const FS = `${COMMON}
uniform vec4 u_at;
in vec2 v_p;
out vec4 color;
void main() {
  float r = length(v_p), k = max(1.0 - r, 0.0);
  float glow = k * k * (0.16 + 0.34 * exp(-r * 9.0)) + 0.30 * exp(-r * 42.0);
  color = vec4(vec3(1.0, 0.66, 0.34) * glow * u_at.z, 0.0);
}`;

/**
 * The low sun spills over whatever stands in front of it, as it does in an eye and in a scratched windshield. One
 * square over the picture that brightens and never burns out. It stands in for bloom, which would need a second pass.
 */
export class Veil {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  constructor(gl: GL) {
    this.gl = gl;
    this.p = new Program(gl, VS, FS, "veil");
    this.vao = gl.createVertexArray()!;
  }

  draw(cam: Camera) {
    const { gl, p } = this;
    const m = cam.vp;
    const w = m[3] * SUN[0] + m[7] * SUN[1] + m[11] * SUN[2];
    if (w < 0.1) return;
    const x = (m[0] * SUN[0] + m[4] * SUN[1] + m[8] * SUN[2]) / w;
    const y = (m[1] * SUN[0] + m[5] * SUN[1] + m[9] * SUN[2]) / w;
    if (Math.abs(x) > 1.9 || Math.abs(y) > 2.7) return;
    p.use();
    gl.uniform4f(p.u.u_at, x, y, 1, cam.aspect);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
  }
}

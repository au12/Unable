import { COMMON } from "./common.ts";
import { Program, type GL } from "./gl.ts";

const VS = `${COMMON}
uniform mat3 u_ray; // right and up scaled to the edges of the picture, and forward
out vec3 v_dir;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  v_dir = u_ray * vec3(p, 1.0);
  gl_Position = vec4(p, 1.0, 1.0);
}`;
const FS = `${COMMON}
uniform sampler2D u_waves;
in vec3 v_dir;
out vec4 color;
void main() {
  vec3 d = normalize(v_dir);
  vec3 c = sky(vec3(d.xy, max(d.z, 0.0)));
  float mu = dot(d, sun.xyz);
  // "Few clouds at 4,200": one thin layer, 1,280 m up.
  if (d.z > 0.012 && cam.z < 1270.0) {
    float t = (1280.0 - cam.z) / d.z;
    vec2 p = cam.xy + d.xy * t;
    float n = texture(u_waves, p * 0.000061 + cam.w * 0.00007).a * 0.62 + texture(u_waves, p * 0.00027 + 0.3).a * 0.27 + texture(u_waves, p * 0.0011).a * 0.13;
    float k = smoothstep(0.60, 0.76, n) * smoothstep(0.012, 0.09, d.z);
    float g = clamp(mu, 0.0, 1.0);
    vec3 cl = mix(vec3(0.58, 0.63, 0.72), vec3(0.92, 0.86, 0.80), 0.35 + 0.4 * g) + vec3(0.9, 0.62, 0.35) * pow(g, 20.0) * 0.8;
    c = mix(c, mix(cl, c, exp(-d.z * 3.0) * 0.55), k * 0.78);
  }
  // The disc itself, half drowned in its own light.
  c += vec3(9.0, 7.2, 5.0) * smoothstep(0.99992, 0.99997, mu) + SUNC * (0.9 * pow(max(mu, 0.0), 700.0) + 1.6 * pow(max(mu, 0.0), 6000.0));
  float dither = (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  color = vec4(show(c) + dither, 1.0);
}`;

export class SkyView {
  private readonly gl: GL;
  private readonly p: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly m = new Float32Array(9);

  constructor(gl: GL) {
    this.gl = gl;
    this.p = new Program(gl, VS, FS, "sky");
    this.vao = gl.createVertexArray()!;
    this.p.use();
    gl.uniform1i(this.p.u.u_waves, 2);
  }

  draw(cam: { r: Float64Array; u: Float64Array; f: Float64Array; fov: number; aspect: number }) {
    const gl = this.gl;
    const t = Math.tan(cam.fov / 2);
    for (let i = 0; i < 3; i++) {
      this.m[i] = cam.r[i] * t * cam.aspect;
      this.m[3 + i] = cam.u[i] * t;
      this.m[6 + i] = cam.f[i];
    }
    this.p.use();
    gl.uniformMatrix3fv(this.p.u.u_ray, false, this.m);
    gl.bindVertexArray(this.vao);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
  }
}

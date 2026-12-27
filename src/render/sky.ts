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
  // "Few clouds at 4,200": one layer, 1,280 m up. Lit from the side: a cloud is bright where the cloud toward the sun is thinner.
  if (d.z > 0.010) {
    vec2 p = cam.xy + d.xy * ((1280.0 - cam.z) / d.z);
    vec2 q = p * 0.000043 + cam.w * 0.00005;
    float wide = texture(u_waves, q).a;
    float n = wide * 0.60 + texture(u_waves, q * 4.3 + 0.3).a * 0.28 + texture(u_waves, q * 19.0).a * 0.12;
    float s = texture(u_waves, q + sun.xy * 0.012).a * 0.60 + texture(u_waves, q * 4.3 + 0.3 + sun.xy * 0.05).a * 0.28 + 0.06;
    float k = smoothstep(0.555, 0.74, n) * smoothstep(0.010, 0.07, d.z);
    float g = max(mu, 0.0), g2 = g * g, g8 = g2 * g2 * g2 * g2;
    float lit = clamp(0.5 + (n - s) * 3.4, 0.0, 1.0);
    vec3 cl = mix(vec3(0.27, 0.34, 0.47), vec3(1.05, 0.86, 0.66), lit) + vec3(1.1, 0.66, 0.30) * g8 * g8 * (1.0 - k * 0.6);
    // High above it a veil of ice, drawn out by the wind.
    vec2 e = (d.xy / (d.z + 0.12)) * mat2(0.8, 0.6, -0.6, 0.8);
    float ice = texture(u_waves, e * vec2(0.035, 0.17) + 0.1).a * 0.6 + texture(u_waves, e * vec2(0.11, 0.71)).a * 0.4;
    c += (vec3(0.20, 0.195, 0.20) + vec3(0.42, 0.27, 0.12) * g8) * smoothstep(0.42, 0.85, ice) * smoothstep(0.02, 0.25, d.z) * 0.33;
    c = mix(c, mix(far(g), cl, smoothstep(0.0, 0.16, d.z) * 0.75 + 0.25), k * 0.9);
  }
  // The disc itself, half drowned in its own light.
  c += vec3(30.0, 24.0, 16.0) * smoothstep(0.99992, 0.99997, mu) + SUNC * (1.6 * pow(max(mu, 0.0), 700.0) + 4.0 * pow(max(mu, 0.0), 6000.0));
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

  draw(cam: { r: Float64Array; u: Float64Array; f: Float64Array; fov: number; aspect: number; shift: number }) {
    const gl = this.gl;
    const t = Math.tan(cam.fov / 2);
    for (let i = 0; i < 3; i++) {
      this.m[i] = cam.r[i] * t * cam.aspect;
      this.m[3 + i] = cam.u[i] * t;
      this.m[6 + i] = cam.f[i] - cam.shift * this.m[i];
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

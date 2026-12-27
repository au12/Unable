import type { Format, Loaded } from "../world/load.ts";
import { bridgeChunk } from "../world/bridge.ts";
import { BuildingsView, tileMap } from "./buildings.ts";
import type { Camera } from "./camera.ts";
import { SUN } from "./common.ts";
import { FRAME, Program, type GL } from "./gl.ts";
import { MeshView } from "./mesh.ts";
import { RunwayView } from "./runway.ts";
import { Skyline } from "./skyline.ts";
import { TreesView } from "./trees.ts";
import { Veil } from "./veil.ts";
import { SkyView } from "./sky.ts";
import { TerrainView, type Wake } from "./terrain.ts";

const BC1 = 0x8c4c; // sRGB flavors, so the chip blends light and not numbers
const ETC2 = 0x9275;

/** Two four-by-four blocks of plain red, to see whether a chip can read what it says it can. */
const RED = { [BC1]: [0, 0xf8, 0, 0xf8, 0, 0, 0, 0], [ETC2]: [0xf8, 0, 0, 2, 0, 0, 0, 0] };

/** Upload a red picture in every size, draw it, and look. Android's own emulator offers ETC2 and then shows black. */
function reads(gl: GL, format: typeof BC1 | typeof ETC2): boolean {
  while (gl.getError());
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 4, format, 8, 8, 2);
  for (let i = 0, w = 8; i < 4; i++, w >>= 1) {
    const n = Math.max(1, w >> 2) ** 2;
    gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, i, 0, 0, 1, w, w, 1, format, new Uint8Array(Array.from({ length: n }, () => RED[format]).flat()));
  }
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST);
  let red = !gl.getError();
  if (red) {
    const p = new Program(
      gl,
      "void main() { gl_Position = vec4(float(gl_VertexID & 1) * 4.0 - 1.0, float(gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }",
      "precision highp float; precision mediump sampler2DArray; uniform sampler2DArray u_t; out vec4 c; void main() { c = textureLod(u_t, vec3(0.5, 0.5, 1.0), floor(gl_FragCoord.x) * 2.0); }",
      "probe",
    );
    const f = gl.createFramebuffer();
    const r = gl.createRenderbuffer();
    const v = gl.createVertexArray();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.bindRenderbuffer(gl.RENDERBUFFER, r);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 2, 1);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, r);
    gl.viewport(0, 0, 2, 1);
    gl.disable(gl.DEPTH_TEST);
    p.use();
    gl.uniform1i(p.u.u_t, 0);
    gl.bindVertexArray(v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const px = new Uint8Array(8);
    gl.readPixels(0, 0, 2, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    red = px[0] > 200 && px[1] < 40 && px[2] < 40 && px[4] > 200 && px[5] < 40;
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(f);
    gl.deleteRenderbuffer(r);
    gl.deleteVertexArray(v);
    p.drop();
  }
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
  gl.deleteTexture(t);
  while (gl.getError());
  return red;
}

/** How the ground is kept on the chip: compressed if it can, plain and half as sharp if it can't, or if that is asked for. */
export function pickFormat(gl: GL, plain = false): Format {
  if (plain) return "rgba";
  if (gl.getExtension("WEBGL_compressed_texture_s3tc_srgb") && reads(gl, BC1)) return "bc1";
  if (gl.getExtension("WEBGL_compressed_texture_etc") && reads(gl, ETC2)) return "etc2";
  return "rgba";
}

/** Everything outside the airplane, drawn in one pass. */
export class Scene {
  readonly gl: GL;
  readonly terrain: TerrainView;
  readonly buildings: BuildingsView;
  readonly skyView: SkyView;
  readonly mesh: MeshView;
  private readonly skyline: Skyline;
  private readonly veil: Veil;
  readonly trees: TreesView;
  /** The airplane, when it can be seen from outside. For its shadow. */
  readonly plane = { x: 0, y: 0, z: 1e6, psi: 0 };
  private readonly runway: RunwayView;
  readonly wake: Wake = { x: 0, y: 0, on: 0, r: 8, hx: 0, hy: 0, dx: 0, dy: 1, rear: 0, front: 0, half: 0 };
  private readonly tiles: WebGLTexture;
  private readonly count: number;
  private readonly sizes: number;
  private eye: Program | null = null;
  private readonly format: Format;
  get kind() {
    return this.format;
  }
  /** One over the distance at which two thirds of the light is haze, per meter. METAR: ten miles. */
  haze = 1 / 21_000;

  /** Sizes of the ground's pictures left out at the sharp end. One less is a quarter of the memory: 9 MB instead of 34. */
  private readonly skip: number;

  constructor(gl: GL, l: Loaded, format: Format, simpler = false) {
    this.gl = gl;
    this.skip = simpler && format !== "rgba" ? 1 : 0;
    this.format = format;
    const n = l.world.tiles.length;
    this.count = n;
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");

    this.tiles = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tiles);
    this.sizes = format === "rgba" ? 9 : 10 - this.skip;
    if (format === "rgba") gl.texStorage3D(gl.TEXTURE_2D_ARRAY, this.sizes, gl.SRGB8_ALPHA8, 256, 256, n);
    else gl.texStorage3D(gl.TEXTURE_2D_ARRAY, this.sizes, format === "bc1" ? BC1 : ETC2, 512 >> this.skip, 512 >> this.skip, n);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);

    const s = l.world.shore.size;
    const shore = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, shore);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 8, gl.R8, s, s, n);
    for (let i = 0, w = s, at = 0; w; i++, at += w * w * n, w >>= 1) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, i, 0, 0, 0, w, w, n, gl.RED, gl.UNSIGNED_BYTE, l.shore, at);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const waves = gl.createTexture();
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, waves);
    let w = l.waves.size;
    gl.texStorage2D(gl.TEXTURE_2D, l.waves.levels.length, gl.RGBA8, w, w);
    l.waves.levels.forEach((v, i) => {
      gl.texSubImage2D(gl.TEXTURE_2D, i, 0, 0, w, w, gl.RGBA, gl.UNSIGNED_BYTE, v);
      w >>= 1;
    });
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);

    this.terrain = new TerrainView(gl, l.world.terrain);
    this.buildings = new BuildingsView(gl, l.world.chunks, tileMap(l.world.tiles));
    this.buildings.add(bridgeChunk());
    this.skyView = new SkyView(gl);
    this.mesh = new MeshView(gl);
    this.runway = new RunwayView(gl);
    this.skyline = new Skyline(gl, l.world);
    this.veil = new Veil(gl);
    this.trees = new TreesView(gl);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.clearColor(0.6, 0.65, 0.7, 1);
  }

  putTile(layer: number, data: Uint8Array) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tiles);
    if (this.format === "rgba") {
      for (let i = 0, w = 256, at = 0; w; i++, at += w * w * 4, w >>= 1) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, i, 0, 0, layer, w, w, 1, gl.RGBA, gl.UNSIGNED_BYTE, data, at);
      return;
    }
    const f = this.format === "bc1" ? BC1 : ETC2;
    let at = 0;
    for (let i = 0, w = 512; i < 10; i++, w >>= 1) {
      const b = Math.max(1, w >> 2);
      const len = b * b * 8;
      if (i >= this.skip) gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, i - this.skip, 0, 0, layer, w, w, 1, f, data.subarray(at, at + len));
      at += len;
    }
  }

  /**
   * The pieces of the ground that aren't on the chip, whatever it says: black in one of their sizes. A simulated iPhone
   * loses the first few, one time 1 and the next 33, Android's emulator loses all of one kind, and a phone may throw away
   * what it is sent while another app is in front. One draw of a few pixels.
   */
  missing(): number[] {
    const { gl, count: n, sizes: m } = this;
    const p = (this.eye ??= new Program(
      gl,
      "void main() { gl_Position = vec4(float(gl_VertexID & 1) * 4.0 - 1.0, float(gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }",
      `precision highp float; precision mediump sampler2DArray; uniform sampler2DArray u_t; out vec4 c;
vec3 at(vec2 p) { return textureLod(u_t, vec3(p, floor(gl_FragCoord.x)), floor(gl_FragCoord.y)).rgb; }
void main() { c = vec4(sqrt(max(max(at(vec2(0.31, 0.47)), at(vec2(0.62, 0.23))), max(at(vec2(0.17, 0.81)), at(vec2(0.79, 0.68))))), 1.0); }`,
      "missing",
    ));
    const f = gl.createFramebuffer();
    const r = gl.createRenderbuffer();
    const v = gl.createVertexArray();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.bindRenderbuffer(gl.RENDERBUFFER, r);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, n, m);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, r);
    gl.viewport(0, 0, n, m);
    gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tiles);
    p.use();
    gl.uniform1i(p.u.u_t, 0);
    gl.bindVertexArray(v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const px = new Uint8Array(n * m * 4);
    gl.readPixels(0, 0, n, m, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(f);
    gl.deleteRenderbuffer(r);
    gl.deleteVertexArray(v);
    gl.enable(gl.DEPTH_TEST);
    const out = new Set<number>();
    for (let i = 0; i < n * m; i++) if (!(px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2])) out.add(i % n);
    return [...out];
  }

  begin(cam: Camera, time: number, w: number, h: number) {
    const { gl } = this;
    const { data } = FRAME;
    data.set(cam.vp, 0);
    data[16] = cam.x;
    data[17] = cam.y;
    data[18] = cam.z;
    data[19] = time;
    data[20] = SUN[0];
    data[21] = SUN[1];
    data[22] = SUN[2];
    data[23] = this.haze;
    data[24] = w;
    data[25] = h;
    data[26] = 1 / w;
    data[27] = 1 / h;
    FRAME.n++;
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  world(cam: Camera, time: number) {
    this.skyline.step(cam);
    this.buildings.draw(cam);
    this.terrain.draw(cam, time, this.wake, this.plane);
    this.runway.draw(cam);
    this.trees.draw(cam, FRAME.data[25]);
    this.skyView.draw(cam);
    this.veil.draw(cam);
    this.plane.z = 1e6;
  }
}

import { heightAt, type World } from "../world/unfold.ts";
import type { Camera } from "./camera.ts";
import type { GL } from "./gl.ts";

const N = 256;
/** Rays walked each frame. All the way round takes 16 frames, in which the airplane moves about 17 m. */
const A_FRAME = 16;

/**
 * What stands on the banks, all the way round, as a strip of 256 pixels: how high the thing that stands tallest
 * against the sky is, and how far. The river mirrors it with one look into this strip instead of drawing the city twice.
 */
export class Skyline {
  private readonly gl: GL;
  private readonly w: Pick<World, "solid" | "land">;
  private readonly tex: WebGLTexture;
  private readonly px = new Uint8Array(N * 4);
  private readonly soft = new Uint8Array(N * 4);
  private at = 0;
  private x = 1e9;
  private y = 1e9;

  constructor(gl: GL, w: Pick<World, "solid" | "land">) {
    this.gl = gl;
    this.w = w;
    this.tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, N, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  }

  step(cam: Camera) {
    if (cam.z > 500) return;
    const { gl, px, w } = this;
    // After a jump, everything at once.
    const jump = Math.abs(cam.x - this.x) + Math.abs(cam.y - this.y) > 150;
    this.x = cam.x;
    this.y = cam.y;
    for (let i = jump ? N : A_FRAME; i > 0; i--) {
      const k = this.at;
      this.at = (k + 1) % N;
      // The same way round as in the shader: a walk along a diamond, which needs no arctangent.
      const u = ((k + 0.5) / N) * 4;
      let dx = u < 2 ? 1 - u : u - 3;
      let dy = 1 - Math.abs(dx);
      if (u >= 2) dy = -dy;
      const l = Math.sqrt(dx * dx + dy * dy);
      dx /= l;
      dy /= l;
      let best = 0;
      let h = 0;
      let far = 8000;
      for (let d = 60; d < 8000; d *= 1.045) {
        const x = cam.x + dx * d;
        const y = cam.y + dy * d;
        const s = heightAt(w.solid, x, y);
        const z = s >= 0 ? s : heightAt(w.land, x, y);
        if (z > best * d) {
          best = z / d;
          h = z;
          far = d;
        }
      }
      px[k * 4] = Math.min(255, Math.sqrt(h) * 12);
      px[k * 4 + 1] = Math.sqrt(far / 8000) * 255;
    }
    // A little blur, or every gap between two houses draws a straight line down the river.
    const { soft } = this;
    for (let i = 0; i < N * 4; i++) soft[i] = (px[i] * 2 + (px[(i + 4) % (N * 4)] + px[(i + N * 4 - 4) % (N * 4)]) * 1.5 + (px[(i + 8) % (N * 4)] + px[(i + N * 4 - 8) % (N * 4)]) * 0.5) / 6;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, 1, gl.RGBA, gl.UNSIGNED_BYTE, soft);
  }
}

/** Development only: draws single pictures of the world on request, for looking at it without a game around it. */
import { Camera } from "../render/camera.ts";
import { openContext } from "../render/gl.ts";
import { pickFormat, Scene } from "../render/scene.ts";
import { DEG } from "../sim/math.ts";
import { WorldLoader } from "../world/load.ts";

const canvas = document.querySelector("canvas")!;
const gl = openContext(canvas, true);
const cam = new Camera();
let scene: Scene;

async function go() {
  const t0 = performance.now();
  const loader = new WorldLoader("", () => new Worker("worker.js"));
  const format = pickFormat(gl);
  const early: [number, Uint8Array][] = [];
  loader.onTile = (k, d) => (scene ? scene.putTile(k, d) : early.push([k, d]));
  const l = await loader.start(format);
  const t1 = performance.now();
  scene = new Scene(gl, l, format);
  early.forEach(([k, d]) => scene.putTile(k, d));
  await l.pictures;
  scene.tilesDone();
  return { format, unfold: Math.round(t1 - t0), all: Math.round(performance.now() - t0) };
}

(window as unknown as Record<string, unknown>).still = {
  ready: go(),
  shot(x: number, y: number, z: number, heading: number, pitch: number, bank: number, time = 40, fov = 42) {
    cam.x = x;
    cam.y = y;
    cam.z = z;
    cam.fov = fov * DEG;
    cam.aspect = canvas.width / canvas.height;
    cam.aim(heading * DEG, pitch * DEG, bank * DEG);
    cam.update();
    const t = performance.now();
    scene.begin(cam, time, canvas.width, canvas.height);
    scene.world(cam, time);
    gl.finish();
    const url = canvas.toDataURL("image/jpeg", 0.92);
    return { url, ms: Math.round(performance.now() - t), triangles: scene.buildings.triangles, calls: scene.buildings.calls, terrain: scene.terrain.drawn, error: gl.getError() };
  },
  size(w: number, h: number) {
    canvas.width = w;
    canvas.height = h;
  },
};

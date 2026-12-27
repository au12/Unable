/** Development only: draws single pictures of the world on request, for looking at it without a game around it. */
import { Lamps } from "../render/lamps.ts";
import { Camera } from "../render/camera.ts";
import { openContext } from "../render/gl.ts";
import { pickFormat, Scene } from "../render/scene.ts";
import { DEG } from "../sim/math.ts";
import { bodyMatrix } from "../render/mesh.ts";
import { airliner, ferry, flapAngle } from "../world/models.ts";
import { drawHoops, drawHud, type Hoop } from "../render/hud.ts";
import { Lines } from "../render/lines.ts";
import { WorldLoader } from "../world/load.ts";

const canvas = document.querySelector("canvas")!;
const gl = openContext(canvas, true);
const cam = new Camera();
let scene: Scene;
let plane: number[] | null = null;
let hud = false;
let lamps: Lamps | undefined;
let lines: Lines | null = null;
type Part = { vao: WebGLVertexArrayObject; count: number };
let model: Part | undefined;
let boat: Part | undefined;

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

  return { format, unfold: Math.round(t1 - t0), all: Math.round(performance.now() - t0) };
}

(window as unknown as Record<string, unknown>).still = {
  ready: go(),
  set(p: number[] | null, h: boolean) {
    plane = p;
    hud = h;
  },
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
    const m = new Float32Array(9);
    if (plane) {
      model ??= scene.mesh.load(airliner());
      const [x, y, z, h, p, b, flap, gear, ail, elev, rud, brake] = plane;
      Object.assign(scene.plane, { x, y, z, psi: h * DEG });
      scene.mesh.draw(model, bodyMatrix(h * DEG, p * DEG, b * DEG, m), x - cam.x, y - cam.y, z - cam.z, flapAngle(flap), gear, ail, elev, rud, brake);
      boat ??= scene.mesh.load(ferry());
      scene.mesh.draw(boat, bodyMatrix((h + 70) * DEG, 0, 0, m), x + 60 - cam.x, y + 45 - cam.y, 0.4 - cam.z);
    }
    scene.world(cam, time);
    if (plane) (lamps ??= new Lamps(gl)).draw(cam, bodyMatrix(plane[3] * DEG, plane[4] * DEG, plane[5] * DEG, m), plane[0] - cam.x, plane[1] - cam.y, plane[2] - cam.z, 0.58, canvas.height);
    if (hud) {
      lines ??= new Lines(gl);
      lines.begin();
      const hoops: Hoop[] = Array.from({ length: 12 }, (_, i) => ({ x: x + Math.sin(heading * DEG) * (300 + i * 350), y: y + Math.cos(heading * DEG) * (300 + i * 350), z: z - i * 14, heading: heading * DEG, s: 0 }));
      drawHoops(lines, cam, hoops, 0, canvas.width, canvas.height, 1);
      drawHud(lines, cam, { kt: 126, trend: -1, gsKt: 124, want: 700, ft: z / 0.3048, ra: z / 0.3048 - 11, fpm: -740, pitch: (pitch + 6) * DEG, bank: bank * DEG, heading: heading * DEG, track: (heading - 3) * DEG, gamma: -3.4 * DEG, to: (heading + 12) * DEG, margin: 5, airborne: true, landing: true, edge: 0, goal: 145, stallKt: 118, down: false, bare: false, chase: false, on: 1, touch: null }, canvas.width, canvas.height, time);
      lines.flush(canvas.width, canvas.height);
    }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    const draw = performance.now() - t;
    const url = canvas.toDataURL("image/jpeg", 0.92);
    return { url, draw, ms: Math.round(performance.now() - t), triangles: scene.buildings.triangles, calls: scene.buildings.calls, terrain: scene.terrain.drawn, error: gl.getError() };
  },
  /** 1 is what a phone gets, 2 and 4 what one gets that can't keep up. */
  thin(n: number) {
    scene.buildings.detail = 0.0024 * n;
  },
  size(w: number, h: number) {
    canvas.width = w;
    canvas.height = h;
  },
};

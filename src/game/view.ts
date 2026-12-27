import { Camera } from "../render/camera.ts";
import { Geese, Glass, Spray } from "../render/effects.ts";
import type { GL } from "../render/gl.ts";
import { drawHoops, drawHud, HOOP_H, type Hoop, type HudState } from "../render/hud.ts";
import { Lines } from "../render/lines.ts";
import { bodyMatrix } from "../render/mesh.ts";
import type { Scene } from "../render/scene.ts";
import { clamp, DEG, FT, KT, lerp, smooth, wrapPi } from "../sim/math.ts";
import { atDistance, atTime, REAL, STRIKE_S, TOTAL_S } from "../story/track.ts";
import { airliner, ferry, flapAngle, legOut } from "../world/models.ts";
import type { Flight } from "./flight.ts";
import { newPose, type Pose, type Tape } from "./tape.ts";

/** The real route as hoops, a quarter mile apart or so, from just after the runway to the river. */
export const HOOPS: readonly Hoop[] = (() => {
  const o: Hoop[] = [];
  for (let s = 1750; s < TOTAL_S - 250; s += 330) {
    const f = atDistance(s);
    const a = atDistance(s - 40);
    const b = atDistance(s + 40);
    o.push({ x: f.x, y: f.y, z: Math.max(f.z, HOOP_H * 0.55), heading: Math.atan2(b.x - a.x, b.y - a.y), s });
  }
  return o;
})();

/** Ferries on their usual crossings: from New Jersey to midtown, more or less where they were that afternoon. */
const FERRIES = [
  { ax: -5230, ay: -5010, bx: -3990, by: -5560, t: 460, p: 0.35 },
  { ax: -5230, ay: -5010, bx: -3990, by: -5560, t: 460, p: 0.86 },
  { ax: -5700, ay: -6700, bx: -4040, by: -5700, t: 610, p: 0.55 },
  { ax: -6100, ay: -8200, bx: -4430, by: -7050, t: 640, p: 0.2 },
];

export type Look = "cockpit" | "outside";

/** Puts a flight on the screen: camera, airplane, instruments, water, and the boats that come. */
export class View {
  readonly cam = new Camera();
  readonly lines: Lines;
  readonly spray: Spray;
  private readonly glass: Glass;
  look: Look = "cockpit";
  hoops = true;
  /** How much of the instruments to show, 0 to 1. */
  hud = 1;
  /** Outside camera: around, up, and how far, radians and meters. */
  readonly orbit = { a: 2.3, e: 0.13, d: 74 };
  private readonly gl: GL;
  private readonly scene: Scene;
  private readonly plane: { vao: WebGLVertexArrayObject; count: number };
  private readonly boat: { vao: WebGLVertexArrayObject; count: number };
  private readonly geese = new Geese();
  private readonly m = new Float32Array(9);
  private readonly pose = newPose();
  /** Cockpit shake, meters and radians, and its speed. */
  private shake = 0;
  private kick = 0;
  private blend = 0;
  private time = 0;
  /** The nose has gone in, and seconds since. */
  private dug = false;
  washed = 0;
  private readonly rescue = FERRIES.map(() => ({ x: 0, y: 0, h: 0, on: false }));
  private readonly hudState: HudState = { kt: 0, mach: 0, ft: 0, ra: 0, fpm: 0, pitch: 0, bank: 0, heading: 0, track: 0, gamma: 0, to: 0, margin: 99, airborne: false, vls: 0, on: 1 };
  private fpm = 0;

  constructor(gl: GL, scene: Scene) {
    this.gl = gl;
    this.scene = scene;
    this.lines = new Lines(gl);
    this.spray = new Spray(gl);
    this.glass = new Glass(gl);
    this.plane = scene.mesh.load(airliner());
    this.boat = scene.mesh.load(ferry());
  }

  /** The chip finishes a program the first time it draws with it. Better while loading than at the splash. */
  warm() {
    const { cam } = this;
    cam.x = cam.y = 0;
    cam.z = 5;
    cam.aim(0, 0, 0);
    cam.update();
    this.scene.begin(cam, 0, 64, 32);
    this.scene.world(cam, 0);
    bodyMatrix(0, 0, 0, this.m);
    this.scene.mesh.draw(this.plane, this.m, 0, 60, 0, 0, 0);
    this.spray.throw(4, 0, 30, 5, 0, 0, 1, 1, 1, 1);
    this.spray.step(0.01);
    this.spray.draw(cam, 32);
    this.glass.hit(1);
    this.glass.draw(2, 0.01);
    this.lines.begin();
    this.lines.line(0, 0, 9, 9);
    this.lines.flush(64, 32);
    this.reset();
  }

  reset() {
    this.look = "cockpit";
    this.blend = 0;
    this.shake = this.kick = 0;
    this.spray.clear();
    this.glass.clear();
    this.dug = false;
    this.washed = 0;
    this.scene.wake.on = 0;
    this.rescue.forEach((r) => (r.on = false));
    this.orbit.a = 2.3;
    this.orbit.e = 0.13;
    this.orbit.d = 74;
    this.fpm = 0;
  }

  /** Something hit something. */
  jolt(force: number) {
    this.kick += force;
  }

  /** Draw the flight as it is now. */
  draw(f: Flight, dt: number, w: number, h: number) {
    const a = f.a;
    const p = this.pose;
    const r = f.ahead;
    // The simulation runs in steps; carry the picture the last few milliseconds.
    p.x = a.x + a.ve * r;
    p.y = a.y + a.vn * r;
    p.z = a.z - a.vd * r;
    p.psi = a.psi;
    p.theta = a.theta + a.q * r;
    p.phi = a.phi + a.p * r;
    p.flap = a.flap;
    p.gear = a.gear;
    p.wet = a.inWater;
    this.time += dt;
    const { cam } = this;
    this.kick *= Math.exp(-dt * 5);
    const rough = clamp((3 - a.margin) / 3, 0, 1) * (a.tas > 25 && !a.inWater ? 1 : 0) * 0.35 + (a.onGround ? clamp(a.gs / 70, 0, 1) * 0.12 : 0) + (a.inWater ? clamp(a.gs / 60, 0, 1) * 0.6 : 0) + (f.struck && !a.inWater ? 0.05 : 0.02);
    this.shake = lerp(this.shake, rough, Math.min(1, dt * 6));
    const out = this.look === "outside" ? 1 : 0;
    this.blend = clamp(this.blend + (out - this.blend) * Math.min(1, dt * 1.6), 0, 1);
    if (out && this.blend > 0.995) this.blend = 1;
    this.wet(f, dt);
    this.camera(p, w / h);
    this.scene.begin(cam, this.time, w, h);
    if (this.look === "outside") this.airplane(p, 0);
    this.ferries(f, dt);
    this.scene.world(cam, this.time);
    this.spray.step(dt);
    this.spray.draw(cam, h);
    if (this.look === "cockpit") this.glass.draw(w / h, dt);
    this.instruments(f, dt, w, h);
  }

  /** Draw a moment of an earlier flight from outside, with the real one beside it. */
  replay(tape: Tape, t: number, w: number, h: number, dt: number, ghost: boolean) {
    const p = tape.at(t, this.pose);
    this.time += dt;
    this.blend = 1;
    this.look = "outside";
    this.camera(p, w / h);
    this.scene.begin(this.cam, this.time, w, h);
    this.airplane(p, 0);
    if (ghost) {
      const g = atTime(clamp(p.clock, 0, REAL.splash));
      const n = atTime(clamp(p.clock + 1, 0, REAL.splash));
      const q = { ...p, x: g.x, y: g.y, z: g.z + 1.8, psi: Math.atan2(n.x - g.x, n.y - g.y) || p.psi, theta: g.z < 40 ? 9.5 * DEG : 5 * DEG, phi: 0, flap: g.t > REAL.flaps ? 2 : 0, gear: 0 };
      this.airplane(q, 1);
    }
    this.scene.world(this.cam, this.time);
    this.spray.step(dt);
    this.spray.draw(this.cam, h);
  }

  private camera(p: Pose, aspect: number) {
    const { cam } = this;
    cam.aspect = aspect;
    if (this.look === "cockpit") {
      cam.fov = 42 * DEG;
      cam.near = 2.2;
      // The captain's eyes: well ahead of the balance point, and a little above it.
      const m = bodyMatrix(p.psi, p.theta, p.phi, this.m);
      const [ex, ez] = [14.6, -1.25];
      const s = this.shake;
      const t = this.time;
      const jx = (Math.sin(t * 63) + Math.sin(t * 41 + 2)) * 0.012 * s + Math.sin(t * 97) * 0.03 * this.kick;
      const jz = (Math.sin(t * 71 + 1) + Math.sin(t * 37)) * 0.018 * s + Math.sin(t * 83) * 0.05 * this.kick;
      cam.x = p.x + m[0] * ex + m[6] * ez;
      cam.y = p.y + m[1] * ex + m[7] * ez;
      cam.z = p.z + m[2] * ex + m[8] * ez + jz;
      // Eyes rest six degrees below the nose, which keeps the water in sight in the flare.
      cam.aim(p.psi + jx * 0.05, p.theta, p.phi + jx * 0.12);
      tip(cam, -6 * DEG + jz * 0.06);
    } else {
      cam.fov = 38 * DEG;
      cam.near = 4;
      const { a, e, d } = this.orbit;
      const h = p.psi + a;
      cam.x = p.x + Math.sin(h) * Math.cos(e) * d;
      cam.y = p.y + Math.cos(h) * Math.cos(e) * d;
      cam.z = Math.max(1.6, p.z + 1 + Math.sin(e) * d);
      cam.lookAt(p.x, p.y, p.z + 2);
    }
    cam.update();
  }

  private airplane(p: Pose, ghost: number) {
    const { cam, gl } = this;
    bodyMatrix(p.psi, p.theta, p.phi, this.m);
    if (ghost) {
      gl.enable(gl.BLEND);
      gl.blendColor(0, 0, 0, 0.42);
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    }
    this.scene.mesh.draw(this.plane, this.m, p.x - cam.x, p.y - cam.y, p.z - cam.z, flapAngle(p.flap), legOut(p.gear));
    if (ghost) gl.disable(gl.BLEND);
  }

  private ferries(f: Flight, dt: number) {
    const { cam, m } = this;
    if (Math.hypot(cam.x + 4600, cam.y + 5700) > 9000) return;
    FERRIES.forEach((q, i) => {
      const r = this.rescue[i];
      const L = Math.hypot(q.bx - q.ax, q.by - q.ay);
      if (!r.on) {
        // There and back, all afternoon.
        const u = (this.time / q.t + q.p) % 1;
        const k = u < 0.5 ? u * 2 : 2 - u * 2;
        r.x = lerp(q.ax, q.bx, k);
        r.y = lerp(q.ay, q.by, k);
        r.h = Math.atan2(q.bx - q.ax, q.by - q.ay) + (u < 0.5 ? 0 : Math.PI);
        // Down in the river and still there: everyone who can turns toward it.
        if (f.ending === "water" && f.after > 7 + i * 2 && Math.hypot(r.x - f.a.x, r.y - f.a.y) < 5000) r.on = true;
      } else {
        const dx = f.a.x - r.x;
        const dy = f.a.y - r.y;
        const d = Math.hypot(dx, dy);
        const want = Math.atan2(dx, dy);
        r.h += clamp(wrapPi(want - r.h), -0.22 * dt, 0.22 * dt);
        const stop = 34 + i * 9;
        const v = 14.5 * clamp((d - stop) / 90, 0, 1);
        r.x += Math.sin(r.h) * v * dt;
        r.y += Math.cos(r.h) * v * dt;
      }
      void L;
      const bob = Math.sin(this.time * 1.1 + i * 2) * 0.12;
      if (!cam.sees(r.x, r.y, 2, 16) || Math.hypot(r.x - cam.x, r.y - cam.y) > 7000) return;
      bodyMatrix(r.h, bob * 0.03, bob * 0.12, m);
      this.scene.mesh.draw(this.boat, m, r.x - cam.x, r.y - cam.y, 0.3 + bob - cam.z);
    });
  }

  /** Spray and foam while the hull is in the river. */
  private wet(f: Flight, dt: number) {
    const a = f.a;
    const w = this.scene.wake;
    if (this.dug) this.washed += dt;
    if (!a.inWater) {
      w.on = Math.max(0, w.on - dt * 0.3);
      return;
    }
    const v = clamp(a.gs / 60, 0, 1);
    w.x = a.x - Math.sin(a.track) * 6;
    w.y = a.y - Math.cos(a.track) * 6;
    w.on = Math.min(1, w.on + dt * 3) * (f.after > 14 ? Math.max(0.25, 1 - (f.after - 14) * 0.05) : 1);
    w.r = 26 + 20 * v + Math.min(f.after, 12) * 1.5;
    if (v < 0.05) return;
    const n = Math.floor(v * 420 * dt + Math.random());
    const [rx, ry] = [Math.cos(a.psi), -Math.sin(a.psi)];
    for (const s of [-1, 1]) this.spray.throw(n, a.x + rx * 5 * s, a.y + ry * 5 * s, 0.3, a.ve * 0.55 + rx * s * 9 * v, a.vn * 0.55 + ry * s * 9 * v, 9 * v, 3.5, 1.1 + 1.8 * v, 1.5);
    // The tail goes in first. A second or two later the nose comes down, and the river comes over it.
    const nose = a.z + Math.sin(a.theta) * 14.5 - Math.cos(a.theta) * 0.9;
    const dig = clamp((2.2 - nose) / 1.6, 0, 1) * v;
    if (dig <= 0) return;
    const m = Math.floor(dig * 520 * dt + Math.random());
    const [fx, fy] = [Math.sin(a.psi), Math.cos(a.psi)];
    for (const s of [-1, 1]) this.spray.throw(m, a.x + fx * 19 + rx * 2.2 * s, a.y + fy * 19 + ry * 2.2 * s, 0.2, a.ve * 0.94 + rx * s * 8 * v, a.vn * 0.94 + ry * s * 8 * v, 10 * v, 3, 0.7 + 1.1 * v, 0.9);
    if (nose < 1.1) {
      if (!this.dug) {
        this.dug = true;
        this.glass.hit(clamp(0.45 + 0.75 * v, 0, 1));
        this.kick += 0.5 + v;
      } else if (v > 0.5 && Math.random() < dt * 1.6) this.glass.hit(0.5 * v);
    }
  }

  private instruments(f: Flight, dt: number, w: number, h: number) {
    const L = this.lines;
    const { a } = f;
    const s = this.hudState;
    L.begin();
    const near = f.radio.strikeIn;
    if (this.look === "cockpit" && !f.struck && near !== null && near < 2.5) this.geese.draw(L, this.cam, near, a.tas, w, h, this.time);
    else if (this.look === "cockpit" && f.struck && f.since < 0.3 && f.start !== "river") this.geese.draw(L, this.cam, -f.since, a.tas, w, h, this.time);
    const on = this.hud * (this.look === "cockpit" ? 1 : 0);
    if (on > 0.01) {
      // Sink is what a landing is made of. Smooth it just enough to read.
      this.fpm += ((a.vs / FT) * 60 - this.fpm) * Math.min(1, dt / 0.16);
      // Standing still in a headwind reads zero, as it does on the real instrument.
      s.kt = a.onGround ? (a.cas / KT) * smooth(3, 22, a.gs / KT) : a.cas / KT;
      s.mach = a.onGround && a.gs < 12 ? 0 : a.mach;
      s.ft = Math.max(0, a.z / FT - (a.onGround ? 11.6 : lerp(6, 0, smooth(0, 60, a.ra))));
      s.ra = a.ra / FT;
      s.fpm = this.fpm;
      s.pitch = a.theta;
      s.bank = a.phi;
      s.heading = a.psi;
      s.track = a.track;
      s.gamma = a.gamma;
      s.margin = a.margin;
      s.airborne = a.airborne && !a.onGround;
      s.vls = a.vls;
      s.on = on;
      let i = 0;
      while (i < HOOPS.length && HOOPS[i].s < f.route.s + 15) i++;
      const next = HOOPS[Math.min(i + 1, HOOPS.length - 1)];
      s.to = this.hoops && a.airborne && i < HOOPS.length ? Math.atan2(next.x - a.x, next.y - a.y) : null;
      if (this.hoops && !f.ending) drawHoops(L, this.cam, HOOPS, i, w, h, on);
      drawHud(L, this.cam, s, w, h, this.time);
    }
    L.flush(w, h);
  }
}

/** Tilt the camera about its own right side. */
function tip(c: Camera, by: number) {
  const k = Math.cos(by);
  const s = Math.sin(by);
  for (let i = 0; i < 3; i++) {
    const f = c.f[i];
    const u = c.u[i];
    c.f[i] = f * k + u * s;
    c.u[i] = u * k - f * s;
  }
}
export { STRIKE_S };

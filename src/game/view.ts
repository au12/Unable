import { Camera } from "../render/camera.ts";
import { Cracks, Glass, Spray } from "../render/effects.ts";
import type { GL } from "../render/gl.ts";
import { drawHoops, drawHud, drawWay, HOOP_H, type Hoop, type HudState } from "../render/hud.ts";
import { Lines } from "../render/lines.ts";
import { bodyMatrix } from "../render/mesh.ts";
import type { Scene } from "../render/scene.ts";
import { clamp, DEG, FT, KT, lerp, smooth, wrapPi } from "../sim/math.ts";
import { atDistance, atTime, REAL, STRIKE_S, TOTAL_S } from "../story/track.ts";
import { airliner, ferry, flapAngle, legOut, rescue, skein } from "../world/models.ts";
import type { Flight } from "./flight.ts";
import { Splash } from "./splash.ts";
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
interface Shape {
  vao: WebGLVertexArrayObject;
  count: number;
}

/** Puts a flight on the screen: camera, airplane, instruments, water, and the boats that come. */
export class View {
  readonly cam = new Camera();
  readonly lines: Lines;
  readonly spray: Spray;
  private readonly splash: Splash;
  private readonly theirs: Splash;
  private readonly glass: Glass;
  look: Look = "cockpit";
  hoops = true;
  /** How much of the instruments to show, 0 to 1. */
  hud = 1;
  /** Outside camera: around, up, and how far, radians and meters. */
  readonly orbit = { a: 2.3, e: 0.13, d: 74 };
  private readonly gl: GL;
  private readonly scene: Scene;
  private readonly plane: Shape;
  private readonly boat: Shape;
  private readonly geese: Shape;
  /** The slides and the people, and how much of the shape each of them takes. */
  private readonly out: Shape & { first: number; each: number };
  private readonly cracks: Cracks;
  /** How far in the levers reach, as a share of the width. */
  edge = 0.106;
  private readonly m = new Float32Array(9);
  private readonly pose = newPose();
  private readonly pose2 = newPose();
  /** How far the replay has come. */
  private watched = 0;
  /** Cockpit shake, meters and radians, and its speed. */
  private shake = 0;
  private kick = 0;
  private blend = 0;
  private time = 0;
  /** Seconds since the river came over the nose. */
  get washed() {
    return this.splash.washed;
  }
  private readonly rescue = FERRIES.map(() => ({ x: 0, y: 0, h: 0, on: false }));
  private readonly hudState: HudState = { kt: 0, mach: 0, ft: 0, ra: 0, fpm: 0, pitch: 0, bank: 0, heading: 0, track: 0, gamma: 0, to: 0, margin: 99, airborne: false, landing: false, vls: 0, on: 1, edge: 0, touch: null };
  private fpm = 0;

  constructor(gl: GL, scene: Scene) {
    this.gl = gl;
    this.scene = scene;
    this.lines = new Lines(gl);
    this.spray = new Spray(gl);
    this.glass = new Glass(gl);
    this.splash = new Splash(this.spray, scene.wake);
    // The real one's, in the replay. It throws the same water, but only one trail of foam can be drawn.
    this.theirs = new Splash(this.spray, { ...scene.wake });
    this.splash.onNose = (k, first) => {
      this.glass.hit(k);
      if (first) this.kick += 0.5 + k;
    };
    this.plane = scene.mesh.load(airliner());
    this.boat = scene.mesh.load(ferry());
    this.geese = scene.mesh.load(skein());
    const r = rescue();
    this.out = { ...scene.mesh.load(r.model), first: r.first, each: r.each };
    this.cracks = new Cracks(new Lines(gl, 900));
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
    this.cracks.draw(64, 32, 99);
    this.reset();
  }

  reset() {
    this.look = "cockpit";
    this.chasing = false;
    this.blend = 0;
    this.shake = this.kick = 0;
    this.splash.clear();
    this.glass.clear();
    this.saved = false;
    this.rescue.forEach((r) => (r.on = false));
    this.orbit.a = 2.3;
    this.orbit.e = 0.13;
    this.orbit.d = 74;
    this.fpm = 0;
    this.frozen = 0;
  }

  /** From behind and a little above, while flying. */
  chasing = false;
  chase(on: boolean) {
    this.chasing = on;
    this.look = on ? "outside" : "cockpit";
    if (on) Object.assign(this.orbit, { a: Math.PI - 0.12, e: 0.14, d: 78 });
    else Object.assign(this.orbit, { a: 2.3, e: 0.13, d: 74 });
  }
  /** The first touch of the river: drops on the glass at once, whatever comes after. */
  touched(force: number) {
    this.glass.hit(0.34 + 0.4 * force);
    this.frozen = 1.6;
  }

  // STUB:view, Sam's take their place
  side = 0;
  bare = false;
  entering = false;
  private went = 0;
  private wide = 0;
  private from = { x: 0, y: 0, z: 0, h: 0, p: 0, fov: 0 };
  private left = 0;
  enter(seconds: number) {
    const c = this.cam;
    this.from = { x: c.x, y: c.y, z: c.z, h: Math.atan2(c.f[0], c.f[1]), p: Math.asin(c.f[2]), fov: c.fov };
    this.went = Math.max(seconds, 1e-3);
    if (!seconds) return void (this.entering = false);
    this.left = seconds;
    this.entering = seconds > 0;
    this.look = "cockpit";
    this.side = this.wide = 0;
  }
  splashShot() {
    this.look = "outside";
    Object.assign(this.orbit, { a: 0.95, e: 0.09, d: 62 });
  }
  home(start: Flight["start"], dt: number, w: number, h: number, f: Flight) {
    this.look = "outside";
    this.side = this.wide = 0.18;
    Object.assign(this.orbit, start === "runway" ? { a: 0.62, e: 0.045, d: 50 } : start === "birds" ? { a: 2.2, e: 0.06, d: 58 } : { a: 0.75, e: 0.09, d: 54 });
    this.orbit.a += Math.sin(this.time * 0.05) * 0.12;
    this.hud = 0;
    this.draw(f, dt, w, h);
  }

  /** Seconds the numbers of the touch stay where the eyes are. */
  private frozen = 0;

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
    if (this.entering && (this.left -= dt) <= 0) this.entering = false;
    const { cam } = this;
    this.kick *= Math.exp(-dt * 5);
    // The recorder has a rumble for a minute after the birds. It is strongest while the fans are still running down.
    const hurt = f.struck && !a.inWater && f.start !== "river" ? 0.05 + 0.55 * Math.exp(-f.since / 4) + 0.14 * clamp((57 - f.since) / 20, 0, 1) : 0.02;
    const rough = clamp((3 - a.margin) / 3, 0, 1) * (a.tas > 25 && !a.inWater ? 1 : 0) * 0.35 + (a.onGround ? clamp(a.gs / 70, 0, 1) * 0.12 : 0) + (a.inWater ? clamp(a.gs / 60, 0, 1) * 0.9 : 0) + hurt;
    this.shake = lerp(this.shake, rough, Math.min(1, dt * 6));
    const out = this.look === "outside" ? 1 : 0;
    this.blend = clamp(this.blend + (out - this.blend) * Math.min(1, dt * 1.6), 0, 1);
    if (out && this.blend > 0.995) this.blend = 1;
    this.splash.step(p, a.ve, a.vn, a.vs, dt);
    this.camera(p, w / h);
    this.scene.begin(cam, this.time, w, h);
    if (this.look === "outside") {
      this.airplane(p, 0);
      this.people(f, p);
    }
    this.ferries(f, dt);
    this.birds(f, p);
    this.scene.world(cam, this.time);
    this.spray.step(dt);
    this.spray.draw(cam, h);
    if (this.look === "cockpit") {
      this.glass.draw(w / h, dt);
      if (f.struck) this.cracks.draw(w, h, f.start === "river" ? 99 : f.since);
    }
    this.instruments(f, dt, w, h);
  }

  /** The replay starts over. */
  rewind() {
    this.watched = 1e9;
  }

  /**
   * Draw a moment of an earlier flight from outside. `meet` is where and when it met the river: the real one is
   * brought alongside, at its own speeds and heights, so that both touch at the same moment.
   */
  replay(tape: Tape, t: number, w: number, h: number, dt: number, meet: { t: number; x: number; y: number; track: number } | null) {
    const p = tape.at(t, this.pose);
    this.time += dt;
    // Back at the beginning: dry again.
    if (t < this.watched) {
      this.splash.clear();
      this.theirs.clear();
    }
    this.watched = t;
    const { x, y, z } = tape.at(t - 0.06, this.pose2);
    this.splash.step(p, (p.x - x) / 0.06, (p.y - y) / 0.06, (p.z - z) / 0.06, dt);
    this.blend = 1;
    this.look = "outside";
    this.camera(p, w / h);
    this.scene.begin(this.cam, this.time, w, h);
    this.airplane(p, 0);
    if (meet) {
      const left = meet.t - t;
      const at = clamp(REAL.splash - left, 0, REAL.splash);
      const g = atTime(at);
      const n = atTime(Math.max(0, at - 1.5));
      const home = atTime(REAL.splash);
      const before = atTime(REAL.splash - 6);
      // Turned to the way this one was going, and 45 meters to its left, on the far side of it.
      const real = Math.atan2(home.x - before.x, home.y - before.y);
      const turn = meet.track * DEG - real;
      const [s, c] = [Math.sin(turn), Math.cos(turn)];
      const [dx, dy] = [g.x - home.x, g.y - home.y];
      const [rs, rc] = [Math.sin(meet.track * DEG), Math.cos(meet.track * DEG)];
      // Nobody recorded the slide. It runs out beside yours for a moment and is gone.
      const on = clamp(-left, 0, 5);
      const slid = 63 * on - 3.4 * on * on;
      const seen = clamp((4 + left) / 2, 0, 1);
      if (seen > 0) {
        const q: Pose = { ...p, x: meet.x + dx * c + dy * s - rc * 45 + rs * slid, y: meet.y - dx * s + dy * c + rs * 45 + rc * slid, z: g.z + lerp(3, 1.6, clamp(on / 2, 0, 1)), psi: (Math.atan2(g.x - n.x, g.y - n.y) || real) + turn, theta: lerp(g.z < 40 ? 9.5 : 5, 0, clamp(on / 2, 0, 1)) * DEG, phi: 0, flap: g.t > REAL.flaps ? 2 : 0, gear: 0, wet: on > 0 };
        this.airplane(q, 0.42 * seen);
        // 750 feet a minute. That is what yours should not look like.
        const v = 63 - 6.8 * on;
        this.theirs.step(q, rs * v, rc * v, on > 0 ? -3.8 : 0, dt);
      }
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
      if (this.entering) {
        const k = 1 - this.left / this.went;
        const e = k * k * (3 - 2 * k);
        const o = this.from;
        cam.x = lerp(o.x, cam.x, e);
        cam.y = lerp(o.y, cam.y, e);
        cam.z = lerp(o.z, cam.z, e);
        cam.fov = lerp(o.fov, cam.fov, e);
        cam.aim(o.h + wrapPi(p.psi - o.h) * e, lerp(o.p, p.theta - 6 * DEG, e), p.phi * e);
      }
    } else {
      cam.fov = 38 * DEG;
      cam.near = 4;
      const { a, e, d } = this.orbit;
      const h = p.psi + a;
      cam.x = p.x + Math.sin(h) * Math.cos(e) * d;
      cam.y = p.y + Math.cos(h) * Math.cos(e) * d;
      cam.z = Math.max(1.6, p.z + 1 + Math.sin(e) * d);
      cam.lookAt(p.x, p.y, p.z + 2);
      this.wide += (this.side - this.wide) * 0.06;
      if (this.wide) cam.aim(h + Math.PI - Math.atan(this.wide * 2 * Math.tan(cam.fov / 2) * aspect), Math.asin(cam.f[2]), 0);
    }
    cam.update();
  }

  /** `ghost`: how solid, for one that is not really there. 0 for the real thing. */
  private airplane(p: Pose, ghost: number) {
    const { cam, gl } = this;
    bodyMatrix(p.psi, p.theta, p.phi, this.m);
    if (!ghost) Object.assign(this.scene.plane, { x: p.x, y: p.y, z: p.z, psi: p.psi });
    if (ghost) {
      gl.enable(gl.BLEND);
      gl.blendColor(0, 0, 0, ghost);
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    }
    this.scene.mesh.draw(this.plane, this.m, p.x - cam.x, p.y - cam.y, p.z - cam.z, flapAngle(p.flap), legOut(p.gear));
    if (ghost) gl.disable(gl.BLEND);
  }

  /** The skein, for the three seconds it takes to arrive. It crosses from the right, as geese on their way south would. */
  private birds(f: Flight, p: Pose) {
    if (f.start === "river" || this.look !== "cockpit") return;
    const eta = f.struck ? -f.since : (f.radio.strikeIn ?? 99);
    if (eta > 3 || eta < -0.45) return;
    const a = f.a;
    const { cam, m } = this;
    bodyMatrix(a.track, a.gamma, 0, m);
    const ahead = 13 + eta * a.tas;
    const across = eta * 13;
    this.scene.mesh.draw(this.geese, m, p.x + m[0] * ahead + m[3] * across - cam.x, p.y + m[1] * ahead + m[4] * across - cam.y, p.z + m[2] * ahead + m[5] * across - cam.z, this.time * 27, 0);
  }

  /** Once she has stopped, and only where everyone gets out: the slides first, then people, one after another. */
  private people(f: Flight, p: Pose) {
    if (f.ending !== "water" || !this.saved || f.after < 16) return;
    const o = this.out;
    const n = Math.floor((f.after - 24) / 0.55);
    const count = Math.min(o.count, o.first + Math.max(0, n) * o.each);
    this.scene.mesh.draw({ vao: o.vao, count }, bodyMatrix(p.psi, p.theta, p.phi, this.m), p.x - this.cam.x, p.y - this.cam.y, p.z - this.cam.z);
  }
  /** Set with the score: whether this was a landing people walk away from. */
  saved = false;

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
        const stop = 62 + i * 13;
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

  private instruments(f: Flight, dt: number, w: number, h: number) {
    const L = this.lines;
    const { a } = f;
    const s = this.hudState;
    L.begin();
    const on = this.hud * (this.look === "cockpit" ? 1 : 0);
    if (on > 0.01 || (this.frozen > 0 && this.look === "cockpit")) {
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
      s.landing = s.airborne && f.struck;
      s.vls = a.vls;
      s.on = on;
      s.edge = this.edge * w;
      let i = 0;
      while (i < HOOPS.length && HOOPS[i].s < f.route.s + 15) i++;
      const next = HOOPS[Math.min(i + 1, HOOPS.length - 1)];
      s.to = this.hoops && a.airborne && i < HOOPS.length ? Math.atan2(next.x - a.x, next.y - a.y) : null;
      // The real flight put the flaps out at 270 feet and hit hard. From there the hoops would only teach that.
      const low = f.struck && f.committed ? clamp((s.ra - 260) / 80, 0, 1) : 1;
      if (this.hoops && !f.ending && low > 0) {
        drawHoops(L, this.cam, HOOPS, i, w, h, on * low);
        if (a.airborne && i < HOOPS.length) drawWay(L, this.cam, next, w, h, on * low, s.edge);
      }
      this.frozen = Math.max(0, this.frozen - dt);
      const d = a.touchdown;
      s.touch = d?.water && this.frozen > 0 ? { kt: d.kt, fpm: d.fpm, on: Math.min(1, this.frozen * 3) } : null;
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

import { Camera } from "../render/camera.ts";
import { Cracks, Glass, Spray } from "../render/effects.ts";
import { Lamps } from "../render/lamps.ts";
import type { GL } from "../render/gl.ts";
import { drawHoops, drawHud, drawWay, HOOP_H, type Hoop, type HudState } from "../render/hud.ts";
import { Lines } from "../render/lines.ts";
import { bodyMatrix } from "../render/mesh.ts";
import type { Scene } from "../render/scene.ts";
import { clamp, DEG, FT, KT, lerp, smooth, wrapPi } from "../sim/math.ts";
import { atDistance, atTime, REAL, STRIKE_S, TOTAL_S } from "../story/track.ts";
import { ferryAt, FERRIES } from "../world/ferries.ts";
import { airfield, airliner, ferry, flapAngle, legOut, rescue, skein } from "../world/models.ts";
import { RUNWAY_Z, RUNWAYS } from "../world/airport.ts";
import { want } from "./cue.ts";
import type { Flight, Start } from "./flight.ts";
import { wayTurn } from "./hints.ts";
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

/** Airplanes on the ground: east, north, and the way they point, degrees. */
const PARKED = [
  [5855, -5377, 212],
  [5820, -5434, 212],
  [5797, -5472, 212],
  [5771, -5509, 212],
  [6114, -4956, 212],
  [6145, -5040, 300],
] as const;

const ease = (u: number) => {
  const t = clamp(u, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export type Look = "cockpit" | "outside";
/** Where an eye is and looks, seen from the airplane: around her, out and up, then the way it looks. */
interface Eye {
  a: number;
  r: number;
  z: number;
  yaw: number;
  pitch: number;
  bank: number;
  fov: number;
  shift: number;
}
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
  private readonly field: Shape;
  private readonly geese: Shape;
  /** The slides and the people, and how much of the shape each of them takes. */
  private readonly out: Shape & { first: number; each: number };
  private readonly cracks: Cracks;
  private readonly lamps: Lamps;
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
  /** The pilot's head on its neck: up and down, and nodding, with their speeds. Meters, radians, a second. */
  private bob = 0;
  private bobV = 0;
  private nod = 0;
  private nodV = 0;
  /** The last frame's speeds, to feel the change of them. */
  private wasGs = -1;
  private wasVs = 0;
  /** Where the camera outside thinks she is going. It follows a moment later. Null until it has seen her. */
  private follow: number | null = null;
  /** Which way she flies, not which way she points. */
  private track = 0;
  /** The eye in the last frame, and where a move of it began. */
  private readonly eye: Eye = { a: 0, r: 0, z: 0, yaw: 0, pitch: 0, bank: 0, fov: 0.7, shift: 0 };
  private readonly from: Eye = { ...this.eye };
  /** A move under way: seconds gone, and how many it takes. 0 for none. */
  private moved = 0;
  private moves = 0;
  /** Where the orbit is while nobody has touched it, so that it may drift. Below zero if somebody has. */
  private idle = -1;
  /** Seconds on the home screen. */
  private homeT = 0;
  private homeAt: Start | null = null;
  /** How far behind the place where the flight begins she still is in the home picture, meters. */
  private behind = 0;
  /** The sharpest picture this flight has had, in rows. */
  private rows = 0;
  /** How far to the right of the middle she stands from outside, as a share of the width, for words on the left. Eased. */
  side = 0;
  private sideNow = 0;
  /** Neither numbers nor marks, for the challenge of that name. */
  bare = false;
  /** The words on the glass say which side. Then the chevron keeps quiet. */
  sided = false;
  private time = 0;
  /** Seconds since the river came over the nose. */
  get washed() {
    return this.splash.washed;
  }
  private readonly rescue = FERRIES.map(() => ({ x: 0, y: 0, h: 0, on: false }));
  private readonly hudState: HudState = { kt: 0, trend: 0, gsKt: 0, ft: 0, ra: 0, fpm: 0, want: 0, pitch: 0, bank: 0, heading: 0, track: 0, gamma: 0, to: 0, margin: 99, airborne: false, landing: false, stallKt: 0, goal: 0, down: false, bare: false, chase: false, on: 1, edge: 0, touch: null };
  private fpm = 0;
  /** Knots a second, and the knots it was last taken from. */
  /** 1 in the last feet over the river, 0 above. */
  private low = 0;
  private trend = 0;
  private wasKt = 0;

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
    this.field = scene.mesh.load(airfield());
    this.geese = scene.mesh.load(skein());
    const r = rescue();
    this.out = { ...scene.mesh.load(r.model), first: r.first, each: r.each };
    this.lamps = new Lamps(gl);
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
    this.lamps.draw(cam, this.m, 0, 60, 0, 0, 32);
    this.lines.begin();
    this.lines.line(0, 0, 9, 9);
    this.lines.flush(64, 32);
    this.cracks.draw(64, 32, 99);
    this.reset();
  }

  reset() {
    this.look = "cockpit";
    this.chasing = false;
    this.bob = this.bobV = this.nod = this.nodV = 0;
    this.wasGs = -1;
    this.follow = null;
    this.idle = -1;
    this.moves = 0;
    this.rows = this.behind = 0;
    this.side = this.sideNow = 0;
    this.hard = false;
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
    this.follow = null;
    this.idle = -1;
    this.moves = 0;
    if (on) Object.assign(this.orbit, { a: Math.PI, e: 0.137, d: 80 });
    else Object.assign(this.orbit, { a: 2.3, e: 0.13, d: 74 });
  }
  /** From wherever the camera is now to wherever it belongs next, in one move. */
  private move(seconds: number) {
    Object.assign(this.from, this.eye);
    this.moved = 0;
    this.moves = seconds;
  }

  /** From outside into the seat, in one move. */
  enter(seconds = 0.9) {
    this.look = "cockpit";
    this.chasing = false;
    this.side = this.sideNow = 0;
    this.move(seconds);
  }
  get entering() {
    return this.moves > 0 && this.look === "cockpit";
  }

  /** From the seat out over the nose and round to beside her, low over the water, without a cut. It stays there and drifts. */
  splashShot(seconds = 2.2) {
    if (this.look === "outside" && !this.chasing) return;
    this.chasing = false;
    this.look = "outside";
    Object.assign(this.orbit, { a: 2.22, e: 0.085, d: 47 });
    this.idle = this.orbit.a;
    this.follow = null;
    this.move(seconds);
  }

  /** The picture behind the first screen: the airplane big, the low sun behind her, the world going by. */
  home(start: Start, dt: number, w: number, h: number, f: Flight) {
    // The first of it is there at once, not eased in.
    if (!this.homeT || this.look !== "outside") this.sideNow = this.side;
    if (this.homeAt !== start || this.look !== "outside") this.homeT = 0;
    this.homeAt = start;
    this.time += dt;
    this.homeT += dt;
    const p = this.pose;
    const t = this.homeT;
    const o = this.orbit;
    const a = f.a;
    p.x = a.x;
    p.y = a.y;
    p.z = a.z;
    p.psi = a.psi;
    p.theta = a.theta;
    p.phi = 0;
    p.flap = a.flap;
    p.gear = a.gear;
    p.wet = false;
    p.brake = 0;
    // On the ground they hang still. In the air they are never quite at rest.
    const air = start === "runway" ? 0 : 1;
    p.ail = air * (Math.cos(t * 0.31) * 0.10 + Math.sin(t * 1.9) * 0.025);
    p.elev = air * (-0.035 + Math.sin(t * 0.8) * 0.012);
    p.rud = air * Math.sin(t * 0.5) * 0.04;
    this.behind = 0;
    let from = 60 * DEG;
    if (start === "runway") {
      o.d = 41;
      o.e = -0.018;
    } else {
      // Time all but stands still: she drifts toward the place where the flight begins, and never quite gets there.
      const birds = start === "birds";
      this.behind = 260 * Math.exp(-t / 45);
      this.lag(p, f, this.behind);
      p.phi = Math.sin(t * 0.31) * 1.2 * DEG;
      from = (birds ? 63 : 58) * DEG;
      o.d = birds ? 46 : 52;
      o.e = birds ? 0.045 : 0.06;
    }
    o.a = from + Math.sin(t * 0.09) * 5 * DEG - p.psi;
    this.follow = null;
    this.idle = -1;
    this.look = "outside";
    this.chasing = false;
    this.moves = 0;
    this.camera(p, w / h, dt);
    this.scene.begin(this.cam, this.time, w, h);
    this.airplane(p, 0);
    this.airport();
    this.traffic();
    this.scene.world(this.cam, this.time);
    this.shine(p, h);
  }

  /** The first touch of the river: drops on the glass at once, whatever comes after. */
  touched(force: number) {
    this.glass.hit(0.34 + 0.4 * force);
    this.frozen = 1.6;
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
    p.ail = a.ail;
    p.elev = a.elev;
    p.rud = a.rud;
    p.brake = a.sbrk;
    this.time += dt;
    const { cam } = this;
    this.kick *= Math.exp(-dt * 5);
    this.feel(a.gs, a.vs, dt);
    this.low = f.struck && f.committed ? clamp((170 - f.a.ra / FT) / 60, 0, 1) : 0;
    const fast = a.gs > 25 && !a.inWater;
    this.track = fast ? a.track : a.psi;
    if (this.hard && a.inWater) {
      // Torn open behind, she takes on water: tail first, one wing low.
      const k = smooth(1.5, 20, f.after);
      p.theta += 5.5 * DEG * k;
      p.phi += 3 * DEG * k;
      p.z -= 0.9 * k;
    }
    // The recorder has a rumble for a minute after the birds. It is strongest while the fans are still running down.
    const hurt = f.struck && !a.inWater && f.start !== "river" ? 0.05 + 0.55 * Math.exp(-f.since / 4) + 0.14 * clamp((57 - f.since) / 20, 0, 1) : 0.02;
    const rough = clamp((3.5 - a.margin) / 3.5, 0, 1) * (a.tas > 25 && !a.inWater ? 1 : 0) * 0.6 + (a.onGround ? clamp(a.gs / 70, 0, 1) * 0.12 : 0) + (a.inWater ? clamp(a.gs / 60, 0, 1) * 0.9 : 0) + hurt;
    this.shake = lerp(this.shake, rough, Math.min(1, dt * 6));
    this.splash.step(p, a.ve, a.vn, a.vs, dt);
    if (this.behind && this.entering) this.lag(p, f, this.behind * (1 - ease((this.moved + dt) / this.moves)));
    else this.behind = 0;
    this.low = f.struck && f.committed ? clamp((170 - a.ra / FT) / 60, 0, 1) : 0;
    this.camera(p, w / h, dt);
    this.scene.begin(cam, this.time, w, h);
    const out = this.outside();
    if (out) {
      this.airplane(p, 0);
      this.people(f, p);
    }
    this.airport();
    this.ferries(f, dt);
    this.birds(f, p);
    // A picture that had to give way gets less water in the air, too.
    this.rows = Math.max(this.rows, h);
    this.spray.most = 3.2 * Math.max(0.3, (h / this.rows) ** 2);
    this.scene.world(cam, this.time);
    if (out) this.shine(p, h);
    this.spray.step(dt);
    this.spray.draw(cam, h);
    if (!out) {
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
      this.follow = null;
      this.splash.clear();
      this.theirs.clear();
    }
    this.watched = t;
    const { x, y, z } = tape.at(t - 0.06, this.pose2);
    this.splash.step(p, (p.x - x) / 0.06, (p.y - y) / 0.06, (p.z - z) / 0.06, dt);
    this.look = "outside";
    this.moves = 0;
    this.camera(p, w / h, dt);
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
    this.shine(tape.at(t, this.pose), h);
    this.spray.step(dt);
    this.spray.draw(this.cam, h);
  }

  /** The airplane's own lights. */
  private shine(p: Pose, h: number) {
    const { cam } = this;
    this.lamps.draw(cam, bodyMatrix(p.psi, p.theta, p.phi, this.m), p.x - cam.x, p.y - cam.y, p.z - cam.z, this.time, h);
  }

  /** Is the eye outside the hull? On a move it passes through the nose, and that is not to be seen from inside. */
  private outside() {
    if (!this.moves) return this.look === "outside";
    return this.look === "cockpit" ? this.eye.r > 21 : this.eye.r * Math.abs(Math.sin(this.eye.a)) > 3.4 || this.eye.r > 21;
  }

  /**
   * What the body feels of a change of speed. The head sinks when she pulls and lifts when she drops, and is thrown
   * forward when the river stops her. Two springs, stiff enough that nothing sways for longer than a second.
   */
  private feel(gs: number, vs: number, dt: number) {
    if (dt <= 0) return;
    if (this.wasGs < 0) {
      this.wasGs = gs;
      this.wasVs = vs;
    }
    const ahead = clamp((gs - this.wasGs) / dt, -20, 20);
    const up = clamp((vs - this.wasVs) / dt, -20, 40);
    this.wasGs = gs;
    this.wasVs = vs;
    // In small steps, so that a late frame can't make a spring fly apart.
    const n = Math.ceil(Math.min(dt, 0.1) * 240);
    const h = Math.min(dt, 0.1) / n;
    for (let i = 0; i < n; i++) {
      this.bobV += (-190 * this.bob - 13 * this.bobV - up * 0.55) * h;
      this.bob += this.bobV * h;
      this.nodV += (-120 * this.nod - 13 * this.nodV + ahead * 0.22) * h;
      this.nod += this.nodV * h;
    }
    this.bob = clamp(this.bob, -0.16, 0.12);
    this.nod = clamp(this.nod, -0.045, 0.03);
  }

  private camera(p: Pose, aspect: number, dt: number) {
    const { cam, eye, from } = this;
    cam.aspect = aspect;
    cam.shift = 0;
    if (this.look === "cockpit") {
      // A little wider when the ground goes by fast and close: speed is what moves at the edges.
      const V = Math.max(0, this.wasGs);
      cam.fov = (42 + 3.5 * smooth(35, 75, V) * (1 - smooth(8, 70, p.z))) * DEG;
      cam.near = 2.2;
      // The captain's eyes: well ahead of the balance point, and a little above it.
      const m = bodyMatrix(p.psi, p.theta, p.phi, this.m);
      const ex = 14.6;
      const ez = -1.25;
      const s = this.shake;
      const t = this.time;
      const jx = (Math.sin(t * 63) + Math.sin(t * 41 + 2)) * 0.012 * s + Math.sin(t * 97) * 0.03 * this.kick;
      const jz = (Math.sin(t * 71 + 1) + Math.sin(t * 37)) * 0.018 * s + Math.sin(t * 83) * 0.05 * this.kick;
      cam.x = p.x + m[0] * ex + m[6] * ez;
      cam.y = p.y + m[1] * ex + m[7] * ez;
      cam.z = p.z + m[2] * ex + m[8] * ez + jz + this.bob;
      // Eyes rest six degrees below the nose. In the flare they stay with the river while the nose goes up, or the
      // water and the marks on it would sink behind the numbers.
      const dip = 6 + Math.max(0, p.theta / DEG - 8.5) * this.low;
      cam.aim(p.psi + jx * 0.05, p.theta, p.phi + jx * 0.12);
      tip(cam, -dip * DEG + jz * 0.06 + this.nod);
    } else {
      cam.fov = 38 * DEG;
      cam.near = 4;
      const o = this.orbit;
      if (this.idle >= 0) {
        // Nobody has taken hold of it: it drifts round her, slowly.
        if (o.a !== this.idle) this.idle = -1;
        else this.idle = o.a += dt * 0.014;
      }
      // Flying from here it goes where she goes, not where she points. Otherwise it stays with her nose.
      const to = this.chasing ? this.track : p.psi;
      if (this.follow === null) this.follow = to;
      const quick = 1 - Math.exp(-dt * (this.chasing ? 3.2 : 2.4));
      this.follow += wrapPi(to - this.follow) * quick;
      this.sideNow += (this.side - this.sideNow) * (1 - Math.exp(-dt * 5));
      const h = this.follow + o.a;
      // Near the water it comes down with her: her shadow on the river runs to meet her there, and the numbers would hide it.
      const e = this.chasing ? o.e - 0.042 * (1 - smooth(9, 24, p.z)) : o.e;
      // It feels a hit too, but it is a long way off.
      const j = this.kick * 0.05;
      cam.x = p.x + Math.sin(h) * Math.cos(e) * o.d;
      cam.y = p.y + Math.cos(h) * Math.cos(e) * o.d;
      cam.z = Math.max(1.6, p.z + (this.chasing ? 0 : 1) + Math.sin(e) * o.d) + Math.sin(this.time * 59) * j;
      if (this.chasing) {
        // The camera keeps still in pitch. The river ahead and the circle lie above her, the numbers below.
        const down = Math.atan2(cam.z - p.z, Math.cos(e) * o.d);
        cam.aim(h + Math.PI, 2.7 * DEG - down, 0);
      } else cam.lookAt(p.x, p.y, p.z + 2 + Math.sin(this.time * 47 + 1) * j);
      cam.shift = this.sideNow * 2;
    }
    // Where that is, seen from her.
    const dx = cam.x - p.x;
    const dy = cam.y - p.y;
    eye.a = Math.atan2(dx, dy) - p.psi;
    eye.r = Math.sqrt(dx * dx + dy * dy);
    eye.z = cam.z - p.z;
    eye.yaw = Math.atan2(cam.f[0], cam.f[1]) - p.psi;
    eye.pitch = Math.asin(clamp(cam.f[2], -1, 1));
    eye.bank = Math.asin(clamp(-cam.r[2] / Math.max(0.05, Math.cos(eye.pitch)), -1, 1));
    eye.fov = cam.fov;
    eye.shift = cam.shift;
    if (this.moves) {
      this.moved += dt;
      const u = this.moved / this.moves;
      if (u >= 1) this.moves = 0;
      else {
        const k = ease(u);
        // Out of the seat it goes by the side window: round first, then away.
        const out = this.look === "outside" && from.r < 21;
        eye.a = from.a + wrapPi(eye.a - from.a) * (out ? ease(u / 0.85) : k);
        eye.r = lerp(from.r, eye.r, out ? ease((u - 0.22) / 0.78) : k);
        eye.z = lerp(from.z, eye.z, k);
        // On the way she stays in the picture: once outside, the eye turns to her before it has got where it is going.
        const yaw = from.yaw + wrapPi(eye.yaw - from.yaw) * k;
        if (out) {
          // The eye slides back along her side, from the nose to the middle, so there is never nothing to see.
          const x = 15 * (1 - smooth(0.25, 0.85, u));
          const her = Math.atan2(-Math.sin(eye.a) * eye.r, x - Math.cos(eye.a) * eye.r);
          eye.yaw = from.yaw + wrapPi(lerp(her, her + wrapPi(eye.yaw - her), smooth(0.75, 1, u)) - from.yaw) * smooth(0, 0.34, u);
        } else eye.yaw = yaw + wrapPi(eye.a + Math.PI - yaw) * smooth(20, 28, eye.r) * (this.look === "cockpit" ? smooth(0, 0.2, u) : 1 - smooth(0.7, 1, u));
        eye.pitch = lerp(from.pitch, eye.pitch, k);
        eye.bank = lerp(from.bank, eye.bank, k);
        cam.fov = eye.fov = lerp(from.fov, eye.fov, k);
        cam.shift = eye.shift = lerp(from.shift, eye.shift, k);
        cam.near = out ? 1.1 : 2.2;
        cam.x = p.x + Math.sin(p.psi + eye.a) * eye.r;
        cam.y = p.y + Math.cos(p.psi + eye.a) * eye.r;
        cam.z = Math.max(1.4, p.z + eye.z);
        cam.aim(p.psi + eye.yaw, eye.pitch, eye.bank);
      }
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
    this.scene.mesh.draw(this.plane, this.m, p.x - cam.x, p.y - cam.y, p.z - cam.z, flapAngle(p.flap), legOut(p.gear), p.ail, p.elev, p.rud, p.brake);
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
    if (f.ending !== "water" || !this.saved || f.after < 7) return;
    const o = this.out;
    const n = Math.floor((f.after - 8) / 0.24);
    const count = Math.min(o.count, o.first + Math.max(0, n) * o.each);
    this.scene.mesh.draw({ vao: o.vao, count }, bodyMatrix(p.psi, p.theta, p.phi, this.m), p.x - this.cam.x, p.y - this.cam.y, p.z - this.cam.z);
  }
  /** Set with the score: whether this was a landing people walk away from. */
  saved = false;
  /** Set with the score: she broke, and settles by the tail. */
  hard = false;

  /** She waits behind the place where the flight begins, along the way she flies. */
  private lag(p: Pose, f: Flight, d: number) {
    const { ve, vn, vs, tas } = f.a;
    const k = d / Math.max(20, tas);
    p.x -= ve * k;
    p.y -= vn * k;
    p.z -= vs * k;
  }

  /** LaGuardia: what stands beside the runway, and the airplanes in the line for it, where the photograph of 2008 has them. */
  private airport() {
    const { cam, m } = this;
    const r = RUNWAYS[0];
    if (Math.abs(cam.x - 6100) + Math.abs(cam.y + 5000) > 4200 || cam.z > 600) return;
    bodyMatrix(r.heading, 0, 0, m);
    this.scene.mesh.draw(this.field, m, r.x - cam.x, r.y - cam.y, RUNWAY_Z - cam.z);
    for (const [x, y, heading] of PARKED) {
      if (!cam.sees(x, y, 8, 22)) continue;
      bodyMatrix(heading * DEG, 0, 0, m);
      this.scene.mesh.draw(this.plane, m, x - cam.x, y - cam.y, RUNWAY_Z + 3.52 - cam.z, 0, 1);
    }
  }

  /** Ferries on their crossings, for the home picture. */
  private traffic() {
    const { cam, m } = this;
    const r = this.boatAt;
    for (let i = 0; i < FERRIES.length; i++) {
      ferryAt(i, this.time, r);
      if (!cam.sees(r.x, r.y, 2, 16) || Math.abs(r.x - cam.x) + Math.abs(r.y - cam.y) > 7000) continue;
      bodyMatrix(r.h, 0, 0, m);
      this.scene.mesh.draw(this.boat, m, r.x - cam.x, r.y - cam.y, 0.3 - cam.z);
    }
  }
  private readonly boatAt = { x: 0, y: 0, h: 0 };

  private ferries(f: Flight, dt: number) {
    const { cam, m } = this;
    if (Math.hypot(cam.x + 4600, cam.y + 5700) > 9000) return;
    for (let i = 0; i < FERRIES.length; i++) {
      const r = this.rescue[i];
      if (!r.on) {
        // Where the flight itself counts them, so that a near miss is one.
        ferryAt(i, f.t, r);
        // Down in the river and still there: everyone who can turns toward it.
        if (f.ending === "water" && f.after > 3 + i && Math.hypot(r.x - f.a.x, r.y - f.a.y) < 5000) {
          r.on = true;
          // Two of them were already on their way. Only where nobody can see them jump.
          const b = Math.atan2(r.x - f.a.x, r.y - f.a.y);
          const x = f.a.x + Math.sin(b) * 420;
          const y = f.a.y + Math.cos(b) * 420;
          if (i < 2 && Math.hypot(r.x - f.a.x, r.y - f.a.y) > 520 && !cam.sees(r.x, r.y, 2, 30) && !cam.sees(x, y, 2, 30)) {
            r.x = x;
            r.y = y;
          }
        }
      } else {
        const dx = f.a.x - r.x;
        const dy = f.a.y - r.y;
        const d = Math.hypot(dx, dy);
        r.h += clamp(wrapPi(Math.atan2(dx, dy) - r.h), -0.22 * dt, 0.22 * dt);
        const stop = 62 + i * 13;
        const v = 14.5 * clamp((d - stop) / 90, 0, 1);
        r.x += Math.sin(r.h) * v * dt;
        r.y += Math.cos(r.h) * v * dt;
      }
      const bob = Math.sin(this.time * 1.1 + i * 2) * 0.12;
      if (!cam.sees(r.x, r.y, 2, 16) || Math.hypot(r.x - cam.x, r.y - cam.y) > 7000) continue;
      bodyMatrix(r.h, bob * 0.03, bob * 0.12, m);
      this.scene.mesh.draw(this.boat, m, r.x - cam.x, r.y - cam.y, 0.3 + bob - cam.z);
    }
  }

  private instruments(f: Flight, dt: number, w: number, h: number) {
    const L = this.lines;
    const { a } = f;
    const s = this.hudState;
    L.begin();
    const seat = this.look === "cockpit";
    const on = this.hud * (seat || this.chasing ? 1 : 0) * (this.moves ? smooth(0.6, 1, this.moved / this.moves) : 1);
    if (on > 0.01 || (this.frozen > 0 && (seat || this.chasing))) {
      // Sink is what a landing is made of. Smooth it just enough to read.
      this.fpm += ((a.vs / FT) * 60 - this.fpm) * Math.min(1, dt / 0.16);
      // Standing still in a headwind reads zero, as it does on the real instrument.
      s.kt = a.onGround ? (a.cas / KT) * smooth(3, 22, a.gs / KT) : a.cas / KT;
      if (dt > 1e-3) this.trend += (clamp((a.cas / KT - this.wasKt) / dt, -8, 8) - this.trend) * Math.min(1, dt);
      this.wasKt = a.cas / KT;
      s.trend = this.trend;
      s.gsKt = a.gs / KT;
      s.ft = Math.max(0, a.z / FT - (a.onGround ? 11.6 : lerp(6, 0, smooth(0, 60, a.ra))));
      s.ra = a.ra / FT;
      s.fpm = this.fpm;
      s.want = want(s.ra, s.kt);
      s.pitch = a.theta;
      s.bank = a.phi;
      s.heading = a.psi;
      s.track = a.track;
      s.gamma = a.gamma;
      s.margin = a.margin;
      s.airborne = a.airborne && !a.onGround;
      s.landing = s.airborne && f.struck;
      s.stallKt = a.vls / 1.23;
      // After the birds, what these flaps glide at. The 120 of the river has its own place, in the last feet: up here it
      // would be a stall. A challenge that isn't about the landing asks for no speed.
      s.goal = f.challenge?.counts ? 0 : !s.airborne ? 140 : !f.struck ? 0 : Math.min(200, Math.round(a.vls / 5) * 5);
      s.down = !!a.touchdown;
      s.bare = this.bare;
      s.chase = !seat;
      s.on = on;
      s.edge = this.edge * w;
      let i = 0;
      while (i < HOOPS.length && HOOPS[i].s < f.route.s + 15) i++;
      const next = HOOPS[Math.min(i + 1, HOOPS.length - 1)];
      // Before the birds the arrow leads to the next hoop. After them it leads where the coach does: along the hoops, or to the river.
      s.to = f.challenge || !a.airborne ? null : f.struck ? a.track + wayTurn(f, this.hoops) : this.hoops && i < HOOPS.length ? Math.atan2(next.x - a.x, next.y - a.y) : null;
      // The real flight put the flaps out at 270 feet and hit hard. From there the hoops would only teach that.
      const low = f.struck && f.committed ? clamp((s.ra - 260) / 80, 0, 1) : 1;
      if (this.hoops && !f.ending && low > 0) {
        drawHoops(L, this.cam, HOOPS, i, w, h, on * low, s.edge);
        if (a.airborne && !this.sided && !f.struck && !f.challenge && i < HOOPS.length) drawWay(L, this.cam, next, w, h, on * low, s.edge);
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

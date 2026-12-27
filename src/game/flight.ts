import { HULL_POINTS } from "../sim/a320.ts";
import { Airplane, newControls, type Controls, type Ground } from "../sim/airplane.ts";
import { clamp, DEG, FT, G, KT, lerp, wrapPi } from "../sim/math.ts";
import type { Call } from "../story/calls.ts";
import { aoaFor } from "../story/pilot.ts";
import { Cockpit, type Now } from "../story/cockpit.ts";
import { Radio, STRIKE_LEAD } from "../story/radio.ts";
import { atDistance, atTime, Progress, REAL, STRIKE_S, TOTAL_S } from "../story/track.ts";
import { onRunway, RUNWAY_Z, RUNWAYS } from "../world/airport.ts";
import { GWB, hitsBridge } from "../world/bridge.ts";
import { solidAt, type World } from "../world/unfold.ts";
import { grade } from "./score.ts";

export type Start = "runway" | "birds" | "river";
export type Ending = "water" | "runway" | "land" | "building" | "bridge" | "ground";

export interface FlightEvents {
  call(c: Call): void;
  cut(c: Call): void;
  /** What the crew said to each other, as words only. Null when it is over. */
  word(w: Cockpit["now"]): void;
  /** Something the player should feel or hear. */
  happen(what: "strike" | "bird" | "flameout" | "wheels" | "liftoff" | "touch" | "skip" | "down" | "crash" | "master", force: number): void;
}

/** Times on the recorder's clock where the shorter starts begin. */
export const START_AT = { birds: REAL.strike - STRIKE_LEAD - 3, river: REAL.hudson - 1.2 } as const;
/** From the second try in a row over the river: 407 feet, 189 knots and a minute to go. */
export const RIVER_AGAIN = 285;

const STEP = 1 / 240;
const LGA = { x: 6650, y: -4700 };

/** Energy height in meters: how high the airplane could coast. */
const energy = (a: Airplane) => a.z + (a.tas * a.tas) / (2 * G);

/** One attempt, from brake release or later to the river. No screen, no sound: those listen in. */
export class Flight {
  readonly a: Airplane;
  readonly c: Controls = newControls();
  readonly radio: Radio;
  readonly cockpit = new Cockpit();
  readonly route = new Progress();
  readonly start: Start;
  /** Seconds since this attempt began. */
  t = 0;
  /** Meters flown, whichever way. */
  flown = 0;
  struck = false;
  /** Seconds since the birds. */
  since = 0;
  ending: Ending | null = null;
  /** Met the river too hard for anybody to answer the radio. */
  wrecked = false;
  /** Seconds since the ending. */
  after = 0;
  /** Heading down the Hudson with nowhere else to go. */
  committed = false;
  /** Estimated seconds until the water. */
  toWater = 1e9;
  /** Seconds the player has kept within the hoops, and seconds there were hoops to keep to. */
  inHoops = 0;
  hoopTime = 0;
  /** The last forty seconds, for the picture on the results page: distance, height, knots, sink. */
  readonly tail: number[][] = [];
  private world: Pick<World, "solid" | "land"> | null;
  private ev: FlightEvents;
  private rest = 0;
  private birds = 0;
  private touched = false;
  /** Seconds the river has held on without letting go. */
  private held = 0;
  private readonly g: Ground = { h: 0, water: true };
  private readonly m: Now = { kt: 0, flaps: 0, gearDown: true, birdsIn: null, onAir: false, free: 99, alt: 0, climb: 0, airborne: false, toStrike: 1e9, toWater: 1e9, bridge: 1e9, overBridge: false, jerseyRight: true, newarkRight: true, committed: false, returning: false, landed: false, struck: false, splashed: false, crashed: false };

  constructor(start: Start, world: Pick<World, "solid" | "land"> | null, ev: FlightEvents, law: Controls["law"] = "classic", seed = 1549, again = false) {
    this.start = start;
    this.world = world;
    this.ev = ev;
    this.a = new Airplane((x, y) => this.ground(x, y));
    this.radio = new Radio({ start: (c) => ev.call(c), cut: (c) => ev.cut(c) });
    this.c.law = law;
    this.place(seed, again);
  }

  private place(seed: number, again: boolean) {
    const { a, c } = this;
    a.wind.gust = 0.35;
    if (this.start === "runway") {
      const r = RUNWAYS[0];
      const s = 118;
      a.flap = 0;
      a.gear = 1;
      a.n1 = [21, 21];
      a.place({ x: r.x + Math.sin(r.heading) * s, y: r.y + Math.cos(r.heading) * s, z: RUNWAY_Z + 3.52, heading: r.heading / DEG });
      Object.assign(c, { flaps: 0, throttle: 0, brakes: true, gearDown: true });
      this.radio.begin("roll");
      this.route.reset(0);
    } else {
      const t = this.start === "river" && again ? RIVER_AGAIN : START_AT[this.start];
      const f = atTime(t);
      const n = atTime(t + 2);
      const heading = Math.atan2(n.x - f.x, n.y - f.y) / DEG;
      const gamma = Math.atan2(n.z - f.z, n.s - f.s) / DEG;
      const river = this.start === "river";
      a.gear = 0;
      a.flap = 0;
      a.mass = river ? 68_050 : 68_600;
      a.n1 = river ? [30, 15] : [84, 84];
      const o = { x: f.x, y: f.y, z: f.z, heading, kt: f.kt, gamma };
      a.place(o);
      a.place({ ...o, pitch: aoaFor(a) / DEG + gamma });
      Object.assign(c, { flaps: 0, throttle: river ? 0 : 0.95, brakes: false, gearDown: false });
      this.flown = f.s;
      this.route.reset(f.s);
      if (river) {
        a.killEngines();
        this.struck = true;
        this.since = t - REAL.strike;
      }
      this.radio.begin(t);
    }
    this.cockpit.begin(this.radio.clock);
    a.wind.reset(seed);
    this.route.update(a.x, a.y);
  }

  private ground(x: number, y: number): Ground {
    const g = this.g;
    if (onRunway(x, y, 60)) {
      g.h = RUNWAY_Z;
      g.water = false;
      return g;
    }
    const h = this.world ? solidAt(this.world, x, y) : 0;
    g.water = h < 0.4;
    g.h = g.water ? 0 : h;
    return g;
  }

  /** Advance by real seconds. */
  update(dt: number) {
    this.rest += Math.min(dt, 0.1);
    while (this.rest >= STEP) {
      this.rest -= STEP;
      this.step(STEP);
    }
    this.story(dt);
  }

  /** Seconds of motion not yet simulated, for smooth pictures. */
  get ahead() {
    return this.rest;
  }

  private step(dt: number) {
    const { a, c } = this;
    if (this.ending && this.ending !== "water" && this.ending !== "runway") return;
    if (this.struck) c.throttle = Math.min(c.throttle, 1);
    const wasUp = a.airborne;
    const was = a.touchdown;
    const wasWet = a.inWater;
    const wasGround = a.onGround;
    a.step(dt, c);
    this.t += dt;
    if (!this.ending) this.flown += a.gs * dt;
    if (a.airborne && !wasUp) this.ev.happen("liftoff", 0);
    if (a.touchdown && !was) this.first();
    else if (a.inWater && !wasWet && a.touchdown) this.ev.happen("skip", clamp(-a.vs / 5, 0, 1));
    if (a.onGround && !wasGround && a.airborne) this.ev.happen("wheels", clamp(-a.vs / 4, 0.1, 1));
    if (!this.ending && a.touchdown?.water) {
      // Bounce, and it flies on, with the stick still in hand. The river has the airplane once it has held
      // it for a second, or slowed it to sixty knots.
      this.held = a.inWater ? this.held + dt : 0;
      if (this.held > 1 || (this.held > 0.2 && a.gs < 60 * KT)) this.end("water");
      else if (a.scraped) this.crash();
    }
    if (!this.ending) this.collide();
    if (this.ending === "water" && a.down && !this.touched) {
      this.touched = true;
      this.ev.happen("down", 0);
    }
  }

  /** The first touch is the one that is graded, whatever comes after it. */
  private first() {
    const { a } = this;
    const d = a.touchdown!;
    if (d.water) {
      const { rank } = grade(d);
      a.leak = { perfect: 0.4, good: 0.6, safe: 1, hard: 4, crash: 9 }[rank];
      this.ev.happen("touch", clamp(d.fpm / 1500, 0.08, 1));
      // Nothing flies on from that.
      if (rank === "crash") {
        this.wrecked = true;
        this.end("water");
        this.ev.happen("crash", 1);
      }
    } else if (onRunway(a.x, a.y)) {
      // A hop during the takeoff is no landing.
      if (!this.struck) a.touchdown = null;
      else this.end("runway");
    } else this.crash();
  }

  private crash() {
    this.end(this.a.z > 14 ? "building" : "land");
    this.ev.happen("crash", 1);
  }

  private collide() {
    const { a } = this;
    const { x, y } = GWB;
    if (Math.abs(a.x - x) < 1000 && Math.abs(a.y - y) < 500 && a.z < GWB.top + 25)
      for (const p of [HULL_POINTS[0], HULL_POINTS[5], HULL_POINTS[10], HULL_POINTS[11]]) {
        const { R } = a;
        const px = a.x + R[3] * p.x + R[4] * p.y;
        const py = a.y + R[0] * p.x + R[1] * p.y;
        const pz = a.z - (R[6] * p.x + R[7] * p.y);
        if (hitsBridge(px, py, pz, 1.2)) {
          this.end("bridge");
          this.ev.happen("crash", 1);
          return;
        }
      }
  }

  private end(how: Ending) {
    if (this.ending) return;
    this.ending = how;
    this.after = 0;
  }

  /** Once a frame: where we are in the story, and what the radio should be doing. */
  private story(dt: number) {
    const { a, m, route } = this;
    if (this.ending) this.after += dt;
    route.update(a.x, a.y);
    if (this.struck) this.since += dt;

    m.alt = a.z / FT;
    m.climb = a.vs / FT;
    m.airborne = a.airborne;
    m.struck = this.struck;
    // The birds are due at the same distance from brake release, whichever way the player went.
    m.toStrike = !this.struck && a.airborne && !a.onGround && a.gs > 30 ? (STRIKE_S - this.flown) / a.gs : 1e9;
    if (this.radio.strikeIn !== null && !this.struck && this.radio.strikeIn <= 0) this.strike();
    this.bird(dt);

    const sink = Math.max(-a.vs, 0.3);
    const left = energy(a) - 211; // what 125 knots at the surface is worth
    let T = Math.max(left, 0) / 6.3;
    T = Math.min(T, (a.z + 40) / Math.max(sink - 4, 0.6) + 4);
    if (a.ra < 60) T = Math.min(T, Math.max(a.ra / sink, (a.cas / KT - 118) / 2.2));
    this.toWater += (Math.max(0.2, T) - this.toWater) * Math.min(1, this.toWater > 1e6 ? 1 : dt / 0.8);
    m.toWater = this.toWater;
    m.bridge = Math.hypot(a.x - GWB.x, a.y - GWB.y);
    if (m.bridge < 1000 || (m.bridge < 1700 && this.side !== 0 && Math.sign(a.y - GWB.y) !== this.side)) this.passed = 0;
    else this.passed += dt;
    this.side = Math.sign(a.y - GWB.y);
    m.overBridge = this.passed < 30;
    const tb = wrapPi(Math.atan2(-9364 - a.x, 3331 - a.y) - a.track);
    m.jerseyRight = tb > 0 && tb < 160 * DEG && Math.cos(a.track - 200 * DEG) > 0.17;
    const nw = wrapPi(Math.atan2(-18450 - a.x, -14159 - a.y) - a.track);
    m.newarkRight = nw > 5 * DEG && nw < 105 * DEG && Math.hypot(-18450 - a.x, -14159 - a.y) < 24_000;

    // Which way out is this pilot taking?
    const dl = Math.hypot(LGA.x - a.x, LGA.y - a.y);
    const toLga = Math.abs(wrapPi(Math.atan2(LGA.x - a.x, LGA.y - a.y) - a.track));
    m.returning = this.struck && dl > 700 && toLga < 38 * DEG && (energy(a) - 211) * 15 > dl;
    const rx = riverX(a.y);
    const over = Math.abs(a.x - rx) < 1300;
    const along = Math.min(Math.abs(wrapPi(a.track - 208 * DEG)), Math.abs(wrapPi(a.track - 28 * DEG))) < 55 * DEG;
    if (this.struck && !m.returning && over && along && m.alt < 1500) this.committed = true;
    this.offRiver = over && !m.returning ? 0 : this.offRiver + dt;
    if (this.offRiver > 5) this.committed = false;
    m.committed = this.committed;
    m.splashed = this.ending === "water";
    m.landed = this.ending === "runway";
    m.crashed = !!this.ending && !m.splashed && !m.landed;
    if (this.wrecked) m.crashed = true;
    this.radio.update(m, dt);
    m.kt = a.cas / KT;
    m.flaps = this.c.flaps;
    m.gearDown = this.c.gearDown;
    m.birdsIn = this.radio.strikeIn;
    m.onAir = !!this.radio.now;
    m.free = this.radio.free;
    if (this.cockpit.update(m, this.radio.clock, !!this.ending || !!a.touchdown, dt)) this.ev.word(this.cockpit.now);

    // The first officer shuts the left engine down to try starting it again.
    if (this.struck && this.radio.clock >= REAL.leftOff && a.n1[0] > 15 && !this.ending) {
      if (!this.mastered) {
        this.mastered = true;
        this.ev.happen("master", 0);
      }
      a.n1[0] = Math.max(15, a.n1[0] - 6 * dt);
    }

    if (!this.ending && a.airborne) {
      this.hoopTime += dt;
      const f = atDistance(route.s);
      if (Math.abs(route.off) < 75 && Math.abs(a.z - f.z) < 60) this.inHoops += dt;
    }
    if (!this.ending && !a.touchdown && a.ra < 400) {
      const n = this.tail.length;
      if (!n || this.t - this.tail[n - 1][4] > 0.2) this.tail.push([this.flown, a.ra / FT, a.cas / KT, -a.vs / FT * 60, this.t]);
    }
  }
  private mastered = false;
  /** Seconds since the bridge went by underneath, and which side of it we were on. */
  private passed = 1e9;
  private side = 0;
  private offRiver = 0;

  private strike() {
    this.struck = true;
    this.since = 0;
    this.birds = 0;
    this.ev.happen("strike", 1);
  }

  /** Geese arrive over most of a second, then the engines give up. */
  private bird(dt: number) {
    if (!this.struck || this.since > 3 || this.start === "river") return;
    const at = [0, 0.12, 0.31, 0.38, 0.62, 0.95];
    while (this.birds < at.length && this.since >= at[this.birds]) {
      this.ev.happen("bird", 0.9 - this.birds * 0.09);
      this.birds++;
    }
    if (this.since > 0.45 && !this.a.dead[0]) {
      this.a.killEngines();
      this.ev.happen("flameout", 1);
    }
    void dt;
  }

  /** The real airplane at this moment of this flight's story. */
  ghost() {
    return atTime(clamp(this.radio.clock, 0, REAL.splash));
  }

  /** Share of the route already behind. */
  get share() {
    return clamp(this.route.s / TOTAL_S, 0, 1);
  }
}

/** Middle of the Hudson at a given distance north, meters. */
export function riverX(y: number): number {
  const Y = [-14000, -12000, -9000, -7000, -5614, -3000, 0, 3520, 4750, 10000, 20000];
  const X = [-6900, -6200, -5650, -5080, -4600, -3400, -1950, -228, 350, 2480, 4600];
  let i = 0;
  while (i < Y.length - 2 && Y[i + 1] < y) i++;
  return lerp(X[i], X[i + 1], clamp((y - Y[i]) / (Y[i + 1] - Y[i]), 0, 1));
}

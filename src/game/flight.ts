import { HULL_POINTS } from "../sim/a320.ts";
import { Airplane, newControls, type Controls, type Ground } from "../sim/airplane.ts";
import { clamp, DEG, FT, G, KT, lerp, wrapPi } from "../sim/math.ts";
import type { Call } from "../story/calls.ts";
import { timeLeft } from "../story/arrival.ts";
import { aoaFor } from "../story/pilot.ts";
import { Cockpit, type Now } from "../story/cockpit.ts";
import { Radio, STRIKE_LEAD } from "../story/radio.ts";
import { atDistance, atTime, Progress, REAL, STRIKE_S, TOTAL_S } from "../story/track.ts";
import { onRunway, RUNWAY_Z, RUNWAYS } from "../world/airport.ts";
import { cableAt, GWB, hitsBridge, toBridge } from "../world/bridge.ts";
import { FERRIES, ferryAt } from "../world/ferries.ts";
import { solidAt, type World } from "../world/unfold.ts";
import { RIVER, type Challenge } from "./challenges.ts";
import { grade } from "./score.ts";

export type Start = "runway" | "birds" | "river";
export type Ending = "water" | "runway" | "land" | "building" | "bridge" | "ground";

/** Something that nearly wasn't missed. */
export interface Near {
  what: "bridge" | "ferry" | "roof";
  ft: number;
  t: number;
  /** Went by underneath it. */
  under?: boolean;
}

export interface FlightEvents {
  call(c: Call): void;
  cut(c: Call): void;
  /** What the crew said to each other, as words only. Null when it is over. */
  word(w: Cockpit["now"]): void;
  /** Something the player should feel or hear. */
  happen(what: "strike" | "bird" | "flameout" | "wheels" | "liftoff" | "touch" | "skip" | "down" | "crash" | "master" | "near", force: number): void;
}

/** Times on the recorder's clock where the shorter starts begin. */
export const START_AT = { birds: REAL.strike - STRIKE_LEAD - 3, river: RIVER.clock } as const;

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
  /** The challenge that is being flown, or null. */
  readonly challenge: Challenge | null;
  /** What it counts, so far, in its own unit. Null while there is nothing to count, and when it was lost. */
  value: number | null = null;
  /** One short sentence once a challenge that needs no landing is decided. She is still flying then. */
  over = "";
  readonly near: Near[] = [];
  /** Feet between her and the George Washington Bridge as she crossed it, over or under. */
  bridgeFt: number | null = null;
  private rest = 0;
  private birds = 0;
  private touched = false;
  /** Seconds the river has held on without letting go. */
  private held = 0;
  private readonly g: Ground = { h: 0, water: true };
  private readonly m: Now = { kt: 0, flaps: 0, gearDown: true, birdsIn: null, onAir: false, free: 99, alt: 0, climb: 0, airborne: false, toStrike: 1e9, toWater: 1e9, bridge: 1e9, overBridge: false, jerseyRight: true, newarkRight: true, committed: false, returning: false, landed: false, struck: false, splashed: false, crashed: false };

  constructor(start: Start, world: Pick<World, "solid" | "land"> | null, ev: FlightEvents, law: Controls["law"] = "classic", seed = 1549, challenge: Challenge | null = null) {
    this.start = start;
    this.world = world;
    this.ev = ev;
    this.a = new Airplane((x, y) => this.ground(x, y));
    this.radio = new Radio({ start: (c) => ev.call(c), cut: (c) => ev.cut(c) });
    this.challenge = challenge;
    this.c.law = challenge ? (challenge.lock?.law ?? "classic") : law;
    this.place(challenge?.seed ?? seed);
  }

  private place(seed: number) {
    const { a, c } = this;
    a.wind.gust = this.challenge?.gust ?? 0.35;
    if (this.challenge?.wind) [a.wind.base, a.wind.from] = this.challenge.wind;
    if (this.start === "runway") {
      const r = RUNWAYS[0];
      const s = 118;
      a.flap = 2;
      a.gear = 1;
      a.n1 = [21, 21];
      a.place({ x: r.x + Math.sin(r.heading) * s, y: r.y + Math.cos(r.heading) * s, z: RUNWAY_Z + 3.52, heading: r.heading / DEG });
      Object.assign(c, { flaps: 2, throttle: 0, brakes: false, gearDown: true });
      this.radio.begin("roll");
      this.route.reset(0);
    } else if (this.start === "birds") {
      const t = START_AT.birds;
      const f = atTime(t);
      const n = atTime(t + 2);
      a.gear = 0;
      a.flap = 0;
      a.mass = 68_600;
      a.n1 = [84, 84];
      this.put(f.x, f.y, f.z, Math.atan2(n.x - f.x, n.y - f.y) / DEG, f.kt, Math.atan2(n.z - f.z, n.s - f.s) / DEG);
      Object.assign(c, { flaps: 0, throttle: 0.95, brakes: false, gearDown: false });
      this.flown = f.s;
      this.route.reset(f.s);
      this.radio.begin(t);
    } else {
      const o = this.challenge?.start ?? RIVER;
      const from = o.from ?? o.clock;
      const f = atTime(from);
      // Straight down the middle: left alone she stays over the river for a minute. Farther north, the way they went.
      const n = atTime(from + 3);
      const h = f.y < GWB.y ? Math.atan2(riverX(f.y - 4700) - f.x, -4700) : Math.atan2(n.x - f.x, n.y - f.y);
      const side = o.side ?? 0;
      a.gear = 0;
      a.flap = o.flaps;
      a.mass = 68_050;
      a.n1 = [30, 15];
      this.put(f.x + Math.cos(h) * side, f.y - Math.sin(h) * side, o.ft * FT + 3, h / DEG + (o.heading ?? 0), o.kt, -Math.asin(((o.fpm ?? 600) * FT) / 60 / (o.kt * KT)) / DEG);
      a.killEngines();
      Object.assign(c, { flaps: o.flaps, throttle: 0, brakes: false, gearDown: false });
      this.flown = f.s;
      this.route.reset(f.s);
      this.struck = true;
      this.since = o.clock - REAL.strike;
      this.radio.begin(o.clock);
    }
    this.cockpit.begin(this.radio.clock);
    a.wind.reset(seed);
    this.route.update(a.x, a.y);
  }

  /** Is there river at a place? */
  wetAt(x: number, y: number): boolean {
    return this.ground(x, y).water;
  }
  /** Gliding back to LaGuardia, and high enough to get there. A choice, not a mistake. */
  get returning() {
    return this.m.returning;
  }

  /** In the air, already carried by the wing, and moving over the ground along `track`: the nose points a little into the wind. */
  private put(x: number, y: number, z: number, track: number, kt: number, gamma: number) {
    const { a } = this;
    const o = { x, y, z, heading: track, kt, gamma };
    a.place(o);
    const drift = wrapPi(a.track - track * DEG) / DEG;
    a.place({ ...o, heading: track - drift, pitch: aoaFor(a) / DEG + gamma });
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

  get overWater() {
    return this.ground(this.a.x, this.a.y).water;
  }

  /** Seconds of motion not yet simulated, for smooth pictures. */
  get ahead() {
    return this.rest;
  }

  private step(dt: number) {
    const { a, c } = this;
    if (this.ending && this.ending !== "water" && this.ending !== "runway") return;
    if (this.challenge?.lock?.flaps) c.flaps = this.challenge.start.flaps;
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
    if (!this.ending) this.cross();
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
      // A tail that brushed the runway five minutes ago has nothing to do with this.
      a.scraped = false;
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
    this.settle();
  }

  private crossedAt = 0;
  private half = 0;
  /** Over the bridge, or under it. */
  private cross() {
    const { a } = this;
    if (Math.abs(a.x - GWB.x) > 1000 || Math.abs(a.y - GWB.y) > 500) return;
    const { s, c } = toBridge(a.x, a.y);
    const now = Math.sign(c);
    const was = this.half;
    this.half = now;
    if (!was || now === was || Math.abs(s) > GWB.half + 200) return;
    // From her belly to the cables or the tower, or from the top of her fin to the lower deck.
    const over = a.z - 2.5 - (Math.abs(Math.abs(s) - GWB.half) < 25 ? GWB.top : cableAt(s));
    const under = a.z < GWB.deck;
    this.bridgeFt = Math.max(0, under ? GWB.deck - 11 - a.z - 9.5 : over) / FT;
    this.crossedAt = this.t;
    if (this.bridgeFt < 200) this.pass("bridge", this.bridgeFt, under);
  }

  private pass(what: Near["what"], ft: number, under = false) {
    this.near.push({ what, ft: Math.round(ft), t: this.t, under });
    this.ev.happen("near", clamp(1 - ft / 220, 0.2, 1));
  }

  /** The end of the flight is the last word on a challenge, unless it was decided before. */
  private settle() {
    const { a, challenge } = this;
    if (!challenge || this.over) return;
    if (!challenge.counts) this.value = this.ending === "water" && a.touchdown ? grade(a.touchdown).points : null;
    else if (challenge.counts === "bridge") this.value = null;
  }

  /** What a challenge counts while it is flown. Once a frame. */
  private count(dt: number) {
    const { a, challenge } = this;
    if (!challenge?.counts || this.over) return;
    if (challenge.counts === "skim") {
      const ft = a.ra / FT;
      if (a.touchdown) this.over = "You touched.";
      else if (this.value !== null && ft > 20) this.over = "You climbed out of it.";
      else if (ft < 15 && !this.ending) this.value = (this.value ?? 0) + (ft >= 5 ? dt : 0);
    } else if (this.bridgeFt !== null) {
      this.value = this.bridgeFt;
      if (this.t - this.crossedAt < 3) return;
      const wet = this.ground(a.x, a.y).water;
      this.over = wet ? "Over it, and the river is yours." : "Past it, but not over the river.";
      if (!wet) this.value = null;
    } else if (a.y < GWB.y - 260) this.over = "You went around it.";
  }

  private readonly boat = { x: 0, y: 0, h: 0 };
  private close: Near["what"] | null = null;
  private closest = 0;
  private told = false;
  /** Meters of whatever is right below. */
  private below = 0;
  /** Ferries and roofs, noted at the closest moment. */
  private miss() {
    const { a, boat } = this;
    if (!a.airborne || a.onGround || a.touchdown) return;
    let what: Near["what"] | null = null;
    let ft = 1e9;
    if (a.z < 60)
      for (let i = 0; i < FERRIES.length; i++) {
        ferryAt(i, this.t, boat);
        const dx = Math.max(0, Math.abs(a.x - boat.x) - 17);
        const dy = Math.max(0, Math.abs(a.y - boat.y) - 17);
        const dz = Math.max(0, a.z - 12);
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / FT;
        if (d < 150 && d < ft) {
          what = "ferry";
          ft = d;
        }
      }
    if (this.struck && this.below > 9 && a.ra / FT < Math.min(60, ft)) {
      what = "roof";
      ft = a.ra / FT;
    }
    if (what !== this.close) {
      this.close = what;
      this.closest = ft;
      this.told = false;
    } else if (what) {
      if (ft < this.closest) this.closest = ft;
      else if (!this.told && ft > this.closest + 4) {
        this.told = true;
        const last = this.near[this.near.length - 1];
        if (!last || last.what !== what || this.t - last.t > 6) this.pass(what, this.closest);
      }
    }
  }

  /** Share of the way kept within the hoops, 0 to 1. */
  get kept() {
    return this.hoopTime > 0 ? this.inHoops / this.hoopTime : 0;
  }

  /** Once a frame: where we are in the story, and what the radio should be doing. */
  private story(dt: number) {
    const { a, m, route } = this;
    if (this.ending) this.after += dt;
    route.update(a.x, a.y);
    if (this.struck) this.since += dt;

    const g = this.ground(a.x, a.y);
    const low = g.h;
    this.below = g.water || onRunway(a.x, a.y, 60) ? 0 : low;
    if (!this.ending) this.miss();
    this.count(dt);

    m.alt = a.z / FT;
    m.climb = a.vs / FT;
    m.airborne = a.airborne;
    m.struck = this.struck;
    // The birds are due at the same distance from brake release, whichever way the player went.
    m.toStrike = !this.struck && a.airborne && !a.onGround && a.gs > 30 ? (STRIKE_S - this.flown) / a.gs : 1e9;
    if (this.radio.strikeIn !== null && !this.struck && this.radio.strikeIn <= 0) this.strike();
    this.bird(dt);

    this.toWater += (timeLeft(a) - this.toWater) * Math.min(1, this.toWater > 1e6 ? 1 : dt / 0.8);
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
    if (this.struck && this.radio.clock >= REAL.leftOff && !a.cutOff && !this.ending) {
      a.cutOff = true;
      this.ev.happen("master", 0);
    }

    if (!this.ending && a.airborne) {
      this.hoopTime += dt;
      const f = atDistance(route.s);
      if (Math.abs(route.off) < 75 && Math.abs(a.z - f.z) < 60) this.inHoops += dt;
    }
    if (!this.ending && !a.touchdown && a.ra < 400) {
      const n = this.tail.length;
      if (!n || this.t - this.tail[n - 1][4] > 0.2) {
        // Measured from the river: a pier going by underneath is no climb.
        this.tail.push([this.flown, (a.ra + low) / FT, a.cas / KT, -a.vs / FT * 60, this.t]);
        while (this.t - this.tail[0][4] > 40) this.tail.shift();
      }
    }
  }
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

/** Middle of the Hudson between its two shores, at a distance north, meters. Measured in world.bin. */
const Y = [-14000, -12000, -10200, -8100, -6700, -6000, -5300, -4600, -3900, -3200, -2500, -1800, -1100, -400, 300, 1000, 1700, 2400, 3100, 3520, 4500, 5200, 5900, 7300, 8000, 10000, 14000, 20000];
const X = [-7400, -6380, -6000, -5503, -5261, -4914, -4536, -4115, -3663, -3337, -2913, -2540, -2162, -1773, -1403, -986, -748, -626, -373, -178, 373, 653, 897, 1555, 1799, 2410, 3298, 4800];
export function riverX(y: number): number {
  let i = 0;
  while (i < Y.length - 2 && Y[i + 1] < y) i++;
  return lerp(X[i], X[i + 1], clamp((y - Y[i]) / (Y[i + 1] - Y[i]), 0, 1));
}

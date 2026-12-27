import { A320, AERO, CD_GEAR, CD_SPEEDBRAKE, CD_WINDMILL, FLAPS, GEAR_POINTS, HULL_POINTS, liftOf } from "./a320.ts";
import { air, Wind, type Air } from "./atmosphere.ts";
import { FlightLaw } from "./laws.ts";
import { approach, clamp, DEG, G, KT, lerp, smooth } from "./math.ts";

export interface Controls {
  /** Stick: +1 is full aft (nose up), +1 roll is right. */
  pitch: number;
  roll: number;
  rudder: number;
  /** 0 idle to 1 takeoff. */
  throttle: number;
  /** Flap lever, 0 to 4. */
  flaps: number;
  speedbrake: number;
  /** Trim slider, -1 nose down to +1 nose up. Classic controls only. */
  trim: number;
  gearDown: boolean;
  brakes: boolean;
  /** "classic" moves the surfaces directly, like the 2009 app. "airbus" is the real airplane's normal law. */
  law: "classic" | "airbus";
}

export const newControls = (): Controls => ({
  pitch: 0,
  roll: 0,
  rudder: 0,
  throttle: 0,
  flaps: 0,
  speedbrake: 0,
  trim: 0,
  gearDown: true,
  brakes: true,
  law: "classic",
});

export interface Ground {
  /** Surface height above the river, meters. */
  h: number;
  water: boolean;
}

/** What the airplane was doing at the first touch, the numbers the score is made of. */
export interface Touchdown {
  t: number;
  water: boolean;
  /** Knots, calibrated. */
  kt: number;
  /** Feet per minute down. */
  fpm: number;
  pitch: number;
  roll: number;
  aoa: number;
  /** Nose left (-) or right (+) of the way the airplane was really moving, degrees. */
  drift: number;
  /** Track over the ground, degrees. */
  track: number;
  flaps: number;
  gearDown: boolean;
  x: number;
  y: number;
}

/** Thrust the damaged left engine still made until the crew tried to restart it, newtons. */
const RESIDUAL = 6500;
/** River water and the surface the hull meets. */
const RHO_W = 1000;

/** Rigid-body model of the airplane. North-east-down inside, east-north-up at the edges. */
export class Airplane {
  /** Center of gravity: east, north, up (m). */
  x = 0;
  y = 0;
  z = 3.55;
  vn = 0;
  ve = 0;
  vd = 0;
  // Attitude, body to north-east-down.
  q0 = 1;
  q1 = 0;
  q2 = 0;
  q3 = 0;
  p = 0;
  q = 0;
  r = 0;
  t = 0;
  mass: number = A320.mass;

  // Surfaces and systems, actual positions.
  elev = 0;
  stab = 0;
  ail = 0;
  rud = 0;
  flap = 0;
  gear = 1;
  sbrk = 0;
  n1 = [20, 20];
  dead = [false, false];
  /** The left engine's master switch is off: nothing turns it but the wind. */
  cutOff = false;

  // Derived, refreshed every step.
  phi = 0;
  theta = 0;
  psi = 0;
  alpha = 0;
  beta = 0;
  tas = 0;
  cas = 0;
  mach = 0;
  /** Vertical speed, m/s up. */
  vs = 0;
  /** Flight path angle and track, radians. */
  gamma = 0;
  track = 0;
  nz = 1;
  nx = 0;
  /** Height of the lowest part of the airplane above whatever is below it. */
  ra = 0;
  onGround = true;
  inWater = false;
  stalled = false;
  touchdown: Touchdown | null = null;
  /** Largest load on the hull since touchdown, in g, for the shake and the sound. */
  hit = 0;
  /** Pitching moment of the engines, as a coefficient. */
  cmThrust = 0;
  /** And their yawing moment: one pushing harder than the other. */
  cnThrust = 0;
  /** Set once the wheels have left the runway. */
  airborne = false;
  /** On the river to stay, not just brushing it. */
  down = false;
  /** Degrees left before the wing lets go. */
  margin = 99;
  /** The hull itself, not the wheels, has met something hard. */
  scraped = false;
  private dry = 0;
  /** How much of the tail has filled, 0 to 1. It takes a minute and a half. */
  private flood = 0;
  /** How badly she was hurt: 1 is the real landing. */
  leak = 1;
  private wetFor = 0;
  /** Landing gear legs still attached, one bit each. */
  private legs = 7;
  /** Force and moment being added up, and a velocity. Kept, so flying makes no garbage. */
  private readonly F = new Float64Array(6);
  private readonly v3 = new Float64Array(3);

  readonly wind = new Wind();
  private readonly law = new FlightLaw();
  private readonly atm: Air = { rho: 1.3, a: 330, sigma: 1 };
  private readonly w = { n: 0, e: 0, d: 0 };
  /** Rotation matrix, body to north-east-down, row major. */
  readonly R = new Float64Array(9);
  private alphaPrev = 0;
  private ground: (x: number, y: number) => Ground;

  constructor(ground: (x: number, y: number) => Ground) {
    this.ground = ground;
    this.attitude();
  }

  /** Place the airplane. Speed is calibrated knots, angles are degrees. */
  place(o: { x: number; y: number; z: number; heading: number; pitch?: number; roll?: number; kt?: number; gamma?: number; track?: number }) {
    const h = (o.heading * DEG) / 2;
    const th = ((o.pitch ?? 0) * DEG) / 2;
    const ph = ((o.roll ?? 0) * DEG) / 2;
    const [c1, s1, c2, s2, c3, s3] = [Math.cos(ph), Math.sin(ph), Math.cos(th), Math.sin(th), Math.cos(h), Math.sin(h)];
    this.q0 = c1 * c2 * c3 + s1 * s2 * s3;
    this.q1 = s1 * c2 * c3 - c1 * s2 * s3;
    this.q2 = c1 * s2 * c3 + s1 * c2 * s3;
    this.q3 = c1 * c2 * s3 - s1 * s2 * c3;
    this.x = o.x;
    this.y = o.y;
    this.z = o.z;
    air(o.z, this.atm);
    const v = ((o.kt ?? 0) * KT) / this.atm.sigma;
    const g = (o.gamma ?? 0) * DEG;
    const tr = (o.track ?? o.heading) * DEG;
    this.wind.reset();
    this.wind.step(o.z, 1, 0.001, this.w);
    const moving = v > 1 ? 1 : 0;
    this.vn = v * Math.cos(g) * Math.cos(tr) + this.w.n * moving;
    this.ve = v * Math.cos(g) * Math.sin(tr) + this.w.e * moving;
    this.vd = -v * Math.sin(g);
    this.p = this.q = this.r = 0;
    this.airborne = v > 1;
    this.touchdown = null;
    this.inWater = false;
    this.down = false;
    this.dry = this.wetFor = this.flood = 0;
    this.scraped = false;
    this.leak = 1;
    this.legs = 7;
    this.hit = 0;
    this.t = 0;
    this.attitude();
    this.derive();
    this.ra = Math.max(0, this.z - this.ground(this.x, this.y).h - 2.5);
    this.alphaPrev = this.alpha;
    this.law.reset(this);
  }

  /** Both engines swallow geese. The left keeps turning a little, the right does not. */
  killEngines() {
    this.dead = [true, true];
  }

  get weight() {
    return this.mass * G;
  }

  /** Flap constants at the current, possibly in-between, flap position. */
  flapMix(key: "aProt" | "aMax" | "cd0" | "k" | "cm0") {
    const i = Math.min(3, Math.floor(this.flap));
    return lerp(FLAPS[i][key], FLAPS[i + 1][key], this.flap - i);
  }

  cl(aDeg: number) {
    const i = Math.min(3, Math.floor(this.flap));
    return lerp(liftOf(FLAPS[i], aDeg), liftOf(FLAPS[i + 1], aDeg), this.flap - i);
  }

  /** Drag over weight at a calibrated speed, m/s, level, with whatever hangs out now and the left engine as it is. */
  dragAt(v: number, flap: number) {
    const i = Math.min(3, Math.floor(flap));
    const f = flap - i;
    const qS = 0.5 * 1.225 * v * v * A320.S;
    const cl = this.weight / qS;
    const cd = lerp(FLAPS[i].cd0, FLAPS[i + 1].cd0, f) + lerp(FLAPS[i].k, FLAPS[i + 1].k, f) * cl * cl + CD_GEAR * this.gear + CD_SPEEDBRAKE * this.sbrk + CD_WINDMILL * (+this.dead[0] + +this.dead[1]);
    const push = this.dead[0] ? RESIDUAL * clamp((this.n1[0] - 18) / 14, 0, 1) : 0;
    return (qS * cd - push) / this.weight;
  }

  /** Lowest speed the airplane should be flown at for this flap setting, calibrated knots. */
  get vls() {
    const i = Math.min(3, Math.floor(this.flap));
    const cl = lerp(FLAPS[i].clMax, FLAPS[i + 1].clMax, this.flap - i);
    return (1.23 * Math.sqrt((2 * this.weight) / (1.225 * A320.S * cl))) / KT;
  }

  private attitude() {
    const { q0, q1, q2, q3, R } = this;
    R[0] = q0 * q0 + q1 * q1 - q2 * q2 - q3 * q3;
    R[1] = 2 * (q1 * q2 - q0 * q3);
    R[2] = 2 * (q1 * q3 + q0 * q2);
    R[3] = 2 * (q1 * q2 + q0 * q3);
    R[4] = q0 * q0 - q1 * q1 + q2 * q2 - q3 * q3;
    R[5] = 2 * (q2 * q3 - q0 * q1);
    R[6] = 2 * (q1 * q3 - q0 * q2);
    R[7] = 2 * (q2 * q3 + q0 * q1);
    R[8] = q0 * q0 - q1 * q1 - q2 * q2 + q3 * q3;
    this.phi = Math.atan2(R[7], R[8]);
    this.theta = -Math.asin(clamp(R[6], -1, 1));
    this.psi = Math.atan2(R[3], R[0]);
  }

  private derive() {
    const { R } = this;
    const an = this.vn - this.w.n;
    const ae = this.ve - this.w.e;
    const ad = this.vd - this.w.d;
    const u = R[0] * an + R[3] * ae + R[6] * ad;
    const v = R[1] * an + R[4] * ae + R[7] * ad;
    const w = R[2] * an + R[5] * ae + R[8] * ad;
    const V = Math.hypot(u, v, w);
    this.tas = V;
    this.cas = V * this.atm.sigma;
    this.mach = V / this.atm.a;
    this.alpha = V > 8 ? Math.atan2(w, Math.max(u, 0.1)) : 0;
    this.beta = V > 8 ? Math.asin(clamp(v / V, -1, 1)) : 0;
    this.vs = -this.vd;
    const gs = Math.hypot(this.vn, this.ve);
    this.gamma = Math.atan2(-this.vd, Math.max(gs, 0.1));
    this.track = gs > 2 ? Math.atan2(this.ve, this.vn) : this.psi;
  }

  /** Ground speed, m/s. */
  get gs() {
    return Math.hypot(this.vn, this.ve);
  }

  step(dt: number, c: Controls) {
    this.t += dt;
    const { R, atm } = this;
    air(this.z, atm);
    this.wind.step(this.z, Math.max(this.tas, 5), dt, this.w);
    this.derive();

    // Engines. Past a thousand feet or so the real ones came back to climb power by themselves.
    const climb = lerp(1, 0.885, smooth(240, 420, this.z));
    for (let i = 0; i < 2; i++) {
      const target = this.dead[i] ? (i === 0 ? (this.cutOff ? 15 : 34) : 14) : 20 + 65 * c.throttle * climb;
      const n = this.n1[i];
      const rate = this.dead[i] ? (n > 45 ? 26 : 7) : n < 45 ? 9 : 24;
      this.n1[i] = approach(n, target, rate * dt);
    }

    // Surfaces chase their commands at real actuator speeds.
    this.flap = approach(this.flap, c.flaps, 0.17 * dt);
    this.sbrk = approach(this.sbrk, c.speedbrake, 0.5 * dt);
    this.gear = approach(this.gear, c.gearDown ? 1 : 0, dt / 9);
    const cmd = this.law.run(this, c, dt);
    this.elev = approach(this.elev, cmd.elev, 0.65 * dt);
    this.stab = approach(this.stab, cmd.stab, 0.012 * dt);
    this.ail = approach(this.ail, cmd.ail, 3 * dt);
    this.rud = approach(this.rud, cmd.rud, 1.6 * dt);

    const V = Math.max(this.tas, 1);
    const qS = 0.5 * atm.rho * V * V * A320.S;
    const aDeg = this.alpha / DEG;
    const g0 = this.ground(this.x, this.y);
    const agl = this.z - g0.h;

    // Aerodynamics. Ground effect: less induced drag, a little more lift, a nose-down push.
    const hb = (16 * Math.max(agl - 1.2, 0.5)) / A320.b;
    const ge = (hb * hb) / (1 + hb * hb);
    let cl = this.cl(aDeg) * (1 + 0.05 * (1 - ge)) - 0.16 * this.sbrk;
    const fi = Math.min(3, Math.floor(this.flap));
    const aStall = lerp(FLAPS[fi].aStall, FLAPS[fi + 1].aStall, this.flap - fi);
    this.margin = aStall - aDeg;
    this.stalled = this.margin < 0.4;
    const windmill = CD_WINDMILL * ((this.dead[0] ? 1 : 0) + (this.dead[1] ? 1 : 0));
    let cd = this.flapMix("cd0") + this.flapMix("k") * ge * cl * cl + CD_GEAR * this.gear + CD_SPEEDBRAKE * this.sbrk + windmill + 0.9 * this.beta * this.beta;
    // A stalled wing is a wall: drag climbs while lift falls away.
    if (this.stalled) cd += 1.3 * Math.sin(this.alpha) ** 2 * clamp((aDeg - aStall) / 8, 0, 1);
    cl += AERO.clde * this.elev * 0.35;
    const cy = AERO.cyb * this.beta + AERO.cydr * this.rud;
    const ca = Math.cos(this.alpha);
    const sa = Math.sin(this.alpha);
    const L = qS * cl;
    const D = qS * cd;
    let fx = -D * ca + L * sa;
    let fy = qS * cy;
    let fz = -D * sa - L * ca;

    const pb = (this.p * A320.b) / (2 * V);
    const rb = (this.r * A320.b) / (2 * V);
    const qc = (this.q * A320.c) / (2 * V);
    const adot = clamp((this.alpha - this.alphaPrev) / dt, -0.6, 0.6);
    this.alphaPrev = this.alpha;
    const adc = (adot * A320.c) / (2 * V);
    const stallDrop = this.stalled ? -0.05 * Math.max(0, aDeg - 12) * 0.25 : 0;
    const cm =
      this.flapMix("cm0") + AERO.cma * (this.alpha - 3 * DEG) + AERO.cmq * qc + AERO.cmadot * adc + AERO.cmde * this.elev + AERO.cmih * this.stab - 0.03 * (1 - ge) + stallDrop + 0.01 * this.sbrk;
    const cll = (AERO.clb0 + AERO.clbCl * cl) * this.beta + AERO.clp * pb + (AERO.clr0 + AERO.clrCl * cl) * rb + AERO.clda * this.ail + AERO.cldr * this.rud;
    const cn = AERO.cnb * this.beta + AERO.cnp * pb + AERO.cnr * rb + AERO.cnda * this.ail + AERO.cndr * this.rud;
    let l = qS * A320.b * cll;
    let mm = qS * A320.c * cm;
    let n = qS * A320.b * cn;

    // Thrust
    const lapse = Math.pow(atm.rho / 1.3, 0.8) * (1 - 0.0021 * Math.min(V, 160));
    let push = 0;
    let uneven = 0;
    for (let i = 0; i < 2; i++) {
      const s = clamp((this.n1[i] - 18) / 67, 0, 1.05);
      const T = this.dead[i] ? (i === 0 ? RESIDUAL * clamp((this.n1[0] - 18) / 14, 0, 1) : 0) + A320.takeoffThrust * Math.pow(clamp((this.n1[i] - 36) / 49, 0, 1), 1.7) * lapse : A320.takeoffThrust * (0.03 + 0.97 * Math.pow(s, 1.75)) * lapse;
      fx += T;
      mm += T * A320.engZ;
      push += T;
      uneven += (i === 0 ? 1 : -1) * T;
    }
    n += uneven * A320.engY;

    this.cmThrust = (push * A320.engZ) / (qS * A320.c);
    this.cnThrust = (uneven * A320.engY) / (qS * A320.b);

    // Contact with the ground or the river.
    let low = 1e9;
    let gearLoad = 0;
    const F = this.F;
    F[0] = fx;
    F[1] = fy;
    F[2] = fz;
    F[3] = l;
    F[4] = mm;
    F[5] = n;
    const { v3 } = this;
    let load = 0;
    let wet = 0;
    if (agl < 40) {
      if (this.gear > 0.5) {
        for (let i = 0; i < 3; i++) {
          const pt = GEAR_POINTS[i];
          const h = this.z - (R[6] * pt.x + R[7] * pt.y + R[8] * pt.z);
          const gx = this.x + R[3] * pt.x + R[4] * pt.y;
          const gy = this.y + R[0] * pt.x + R[1] * pt.y;
          const g = this.ground(gx, gy);
          const d = g.h - h;
          low = Math.min(low, -d);
          if (d <= 0) continue;
          this.touch(g.water);
          this.vel(pt.x, pt.y, pt.z);
          const vN = v3[0];
          const vE = v3[1];
          const vD = v3[2];
          if (g.water) {
            // Wheels dig in and pull the nose down, until the leg folds.
            wet++;
            if (this.legs & (1 << i)) {
              const s = Math.hypot(vN, vE) || 1;
              const drag = 0.5 * RHO_W * (i ? 0.62 : 0.3) * Math.min(1, d / 0.8) * s * s;
              if (drag > 9e5 && d > 1.2) this.legs &= ~(1 << i);
              this.push(pt.x, pt.y, pt.z, (-drag * vN) / s, (-drag * vE) / s, 0);
            }
            continue;
          }
          const N = Math.max(0, pt.k * d + pt.c * vD);
          gearLoad += N;
          // Tires: roll freely forward, grip sideways, brake on the mains.
          const steer = i === 0 ? this.psi + c.rudder * 0.12 + this.law.steer : this.psi;
          const cs = Math.cos(steer);
          const sn = Math.sin(steer);
          const vf = vN * cs + vE * sn;
          const vsd = -vN * sn + vE * cs;
          const mu = 0.014 + (c.brakes && i > 0 ? 0.32 : 0);
          const ff = -mu * N * clamp(vf / 0.6, -1, 1);
          const fs = -0.65 * N * clamp(vsd / (0.5 + 0.04 * Math.abs(vf)), -1, 1);
          this.push(pt.x, pt.y, pt.z, ff * cs - fs * sn, ff * sn + fs * cs, -N);
        }
      }
      const vh = Math.hypot(this.vn, this.ve);
      for (const pt of HULL_POINTS) {
        const h = this.z - (R[6] * pt.x + R[7] * pt.y + R[8] * pt.z);
        const gx = this.x + R[3] * pt.x + R[4] * pt.y;
        const gy = this.y + R[0] * pt.x + R[1] * pt.y;
        const g = this.ground(gx, gy);
        const d = g.h - h;
        low = Math.min(low, -d);
        if (d <= 0) continue;
        this.touch(g.water);
        this.vel(pt.x, pt.y, pt.z);
        const vN = v3[0];
        const vE = v3[1];
        const vD = v3[2];
        if (!g.water) {
          // Hull on land: stiff, high friction. The score calls this a crash anyway.
          this.scraped = true;
          const N = Math.max(0, 9e5 * Math.min(d, 1.5) + 1.2e5 * vD);
          const s = Math.hypot(vN, vE) || 1;
          this.push(pt.x, pt.y, pt.z, (-0.45 * N * vN) / s, (-0.45 * N * vE) / s, -N);
          load += N;
          continue;
        }
        wet++;
        const ramp = Math.min(1, d / 0.7);
        const engine = pt.z > 2.5;
        // Buoyancy, planing lift from forward speed, and the slam of falling onto the surface.
        const trim = clamp(this.theta + (pt.x < -12 ? 0.1 : 0.02), 0.01, 0.35);
        const sink = Math.max(0, vD);
        // At speed the whole bottom carries. At rest only what is under water does, and the tail is letting it in.
        const carries = lerp((pt.x < -9 ? 0.6 - 0.6 * this.flood : 0.76 - 0.26 * this.flood) * (engine ? 0.3 : 1), 1, clamp(vh / 28, 0, 1));
        const up = pt.area * (RHO_W * G * carries * Math.min(d, 2.4) + 0.5 * RHO_W * ramp * (0.17 * vh * vh * trim + 1.7 * sink * sink) + 5200 * ramp * vD);
        // Drag grows as the hull settles in.
        const s = Math.hypot(vN, vE) || 1;
        // A wingtip has no planing shape: it catches.
        const tip = Math.abs(pt.y) > 15;
        const cdw = engine ? 0.022 : tip ? 0.05 : 0.0026 + 0.013 * Math.min(1, d / 1.5);
        const dr = 0.5 * RHO_W * pt.area * ramp * cdw * s * s + 420 * pt.area * ramp * Math.min(s, 6);
        // Keel: the hull resists sliding sideways.
        const side = -vN * Math.sin(this.psi) + vE * Math.cos(this.psi);
        const fk = -pt.area * ramp * (900 * side + 55 * side * Math.abs(side));
        this.push(pt.x, pt.y, pt.z, (-dr * vN) / s - fk * Math.sin(this.psi), (-dr * vE) / s + fk * Math.cos(this.psi), -Math.max(0, up));
        load += Math.max(0, up);
      }
      this.hit = Math.max(this.hit * (1 - dt), load / this.weight);
    } else {
      // Too high to touch anything, but the lowest part is still the lowest part: a wingtip, in a turn.
      low = agl - (this.gear > 0.5 ? 3.6 * R[8] : 0);
      for (let i = 0; i < HULL_POINTS.length; i++) {
        const pt = HULL_POINTS[i];
        low = Math.min(low, agl - (R[6] * pt.x + R[7] * pt.y + R[8] * pt.z));
      }
    }
    fx = F[0];
    fy = F[1];
    fz = F[2];
    l = F[3];
    mm = F[4];
    n = F[5];
    // Brushing the river is not being in it. Skip off and the airplane flies again.
    if (wet) {
      if (this.down) this.flood = Math.min(1, this.flood + (dt / 45) * this.leak);
      this.inWater = true;
      this.dry = 0;
      this.wetFor += dt;
    } else if (this.inWater) {
      this.dry += dt;
      if (this.dry > 0.3) {
        this.inWater = false;
        this.wetFor = 0;
      }
    }
    if (this.inWater && !this.down && (this.wetFor > 2 || (this.wetFor > 0.4 && Math.hypot(this.vn, this.ve) < 60 * KT))) this.down = true;
    this.ra = Math.max(0, low);
    this.onGround = gearLoad > 0.15 * this.weight;
    if (!this.onGround && this.ra > 1) this.airborne = true;

    // Equations of motion, body axes.
    this.nz = -fz / this.weight;
    this.nx = fx / this.weight;
    const aN = (R[0] * fx + R[1] * fy + R[2] * fz) / this.mass;
    const aE = (R[3] * fx + R[4] * fy + R[5] * fz) / this.mass;
    const aD = (R[6] * fx + R[7] * fy + R[8] * fz) / this.mass + G;
    this.vn += aN * dt;
    this.ve += aE * dt;
    this.vd += aD * dt;
    this.x += this.ve * dt;
    this.y += this.vn * dt;
    this.z -= this.vd * dt;

    const { Ixx, Iyy, Izz, Ixz } = A320;
    if (this.inWater) {
      // Water around the hull damps every rotation.
      l -= 3.2e6 * this.p;
      mm -= 1.1e7 * this.q;
      n -= 9e6 * this.r;
    }
    const gam = Ixx * Izz - Ixz * Ixz;
    const lt = l + Ixz * this.p * this.q - (Izz - Iyy) * this.q * this.r;
    const nt = n - (Iyy - Ixx) * this.p * this.q - Ixz * this.q * this.r;
    this.p += ((Izz * lt + Ixz * nt) / gam) * dt;
    this.q += ((mm - (Ixx - Izz) * this.p * this.r - Ixz * (this.p * this.p - this.r * this.r)) / Iyy) * dt;
    this.r += ((Ixz * lt + Ixx * nt) / gam) * dt;
    const { q0, q1, q2, q3, p, q, r } = this;
    this.q0 += 0.5 * (-q1 * p - q2 * q - q3 * r) * dt;
    this.q1 += 0.5 * (q0 * p + q2 * r - q3 * q) * dt;
    this.q2 += 0.5 * (q0 * q + q3 * p - q1 * r) * dt;
    this.q3 += 0.5 * (q0 * r + q1 * q - q2 * p) * dt;
    const m = 1 / Math.hypot(this.q0, this.q1, this.q2, this.q3);
    this.q0 *= m;
    this.q1 *= m;
    this.q2 *= m;
    this.q3 *= m;
    this.attitude();
  }

  /** Velocity of a point on the airframe, north-east-down. */
  private vel(px: number, py: number, pz: number) {
    const { R, v3 } = this;
    const u = this.q * pz - this.r * py;
    const v = this.r * px - this.p * pz;
    const w = this.p * py - this.q * px;
    v3[0] = this.vn + R[0] * u + R[1] * v + R[2] * w;
    v3[1] = this.ve + R[3] * u + R[4] * v + R[5] * w;
    v3[2] = this.vd + R[6] * u + R[7] * v + R[8] * w;
  }

  /** Add a force at a point, given north-east-down. */
  private push(px: number, py: number, pz: number, fN: number, fE: number, fDn: number) {
    const { R, F } = this;
    const bx = R[0] * fN + R[3] * fE + R[6] * fDn;
    const by = R[1] * fN + R[4] * fE + R[7] * fDn;
    const bz = R[2] * fN + R[5] * fE + R[8] * fDn;
    F[0] += bx;
    F[1] += by;
    F[2] += bz;
    F[3] += py * bz - pz * by;
    F[4] += pz * bx - px * bz;
    F[5] += px * by - py * bx;
  }

  /** Record the first contact after takeoff. */
  private touch(water: boolean) {
    if (this.touchdown || !this.airborne) return;
    this.touchdown = {
      t: this.t,
      water,
      kt: this.cas / KT,
      fpm: (this.vd / 0.3048) * 60,
      pitch: this.theta / DEG,
      roll: this.phi / DEG,
      aoa: this.alpha / DEG,
      drift: Math.atan2(Math.sin(this.psi - this.track), Math.cos(this.psi - this.track)) / DEG,
      track: (((this.track / DEG) % 360) + 360) % 360,
      flaps: Math.round(this.flap),
      gearDown: this.gear > 0.5,
      x: this.x,
      y: this.y,
    };
  }
}

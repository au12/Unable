import { AERO } from "./a320.ts";
import type { Airplane, Controls } from "./airplane.ts";
import { clamp, DEG, G, KT, lerp, smooth } from "./math.ts";

export interface Surfaces {
  /** Elevator, radians, trailing edge down positive. */
  elev: number;
  stab: number;
  ail: number;
  rud: number;
}

/**
 * How the stick becomes surface movement.
 *
 * Classic: the stick moves the elevator and ailerons, the trim slider moves the tail, and a light
 * pitch damper keeps a phone usable. You can stall it.
 *
 * Airbus: the normal law the real airplane was in, because the auxiliary power unit kept the
 * computers running. The stick asks for load factor and roll rate, the airplane trims itself, and
 * alpha protection will not let you pull into a stall. It also softens a late flare, which the
 * NTSB found it did to the real one.
 */
export class FlightLaw {
  /** Small nose-wheel correction that keeps the takeoff roll straight, radians. */
  steer = 0;
  private iq = 0;
  private sF = 0;
  private bank = 0;
  private hold = false;
  private flareTheta = 0;
  private flareT = -1;
  /** The line the takeoff roll holds: its heading, and a point on it. */
  private runway = 0;
  private x0 = 0;
  private y0 = 0;
  private aFilt = 0;
  private nzF = 1;
  /** Classic: the angle of attack the middle of the trim slider stands for, radians. */
  private ref = 0;
  private readonly out: Surfaces = { elev: 0, stab: 0, ail: 0, rud: 0 };

  reset(a: Airplane) {
    this.iq = 0;
    this.bank = a.phi;
    this.hold = false;
    this.flareT = -1;
    this.runway = a.psi;
    this.x0 = a.x;
    this.y0 = a.y;
    this.aFilt = a.alpha;
    this.nzF = 1;
    this.ref = a.alpha;
    const f = this.trimFor(a, a.alpha);
    a.stab = f;
    this.out.stab = f;
    this.out.elev = 0;
    a.elev = 0;
  }

  /** Tail setting that balances the airplane at one angle of attack. */
  private trimFor(a: Airplane, alpha: number) {
    return clamp((a.flapMix("cm0") - 1.1 * (alpha - 3 * DEG)) / 3.4, -0.2, 0.08);
  }

  run(a: Airplane, c: Controls, dt: number): Surfaces {
    const o = this.out;
    const V = Math.max(a.tas, 30);
    const qr = clamp(5800 / (0.5 * 1.3 * V * V), 0.6, 3.2);

    if (c.law === "classic" || a.onGround || a.inWater) {
      // Expo keeps small tilts gentle and still leaves full travel at the end.
      const s = c.pitch * (0.7 + 0.3 * c.pitch * c.pitch);
      this.sF += (s - this.sF) * Math.min(1, dt / 0.5);
      const k = clamp(150 * KT / Math.max(a.cas, 1), 0.75, 1.25);
      const e = -(s + 0.6 * (s - this.sF)) * k * (c.pitch > 0 ? 25 : 15) * DEG + 1.5 * a.q * Math.min(1, qr);
      o.elev = clamp(e, -30 * DEG, 17 * DEG);
      // Trim slider: center is level-headed flight at the present speed and power, so nobody has to
      // hold the phone tipped away. It stops following well above the slowest speed, at about 195 knots
      // without flaps, so it never trims into a stall. Pull and it still will. It hurries while the flaps move: they lift
      // her seventy feet, not a hundred and fifty, and don't leave her nose down after it.
      {
        let lo = -6;
        let hi = a.flapMix("aProt") * lerp(0.88, 0.62, clamp(a.flap, 0, 1));
        const cl = a.weight / (0.5 * 1.225 * Math.max(a.cas, 40) ** 2 * 122.6);
        if (a.cl(hi) > cl)
          for (let i = 0; i < 9; i++) {
            const m = (lo + hi) / 2;
            if (a.cl(m) < cl) lo = m;
            else hi = m;
          }
        this.ref += (hi * DEG - this.ref) * Math.min(1, dt / (Math.abs(c.flaps - a.flap) > 0.02 ? 2 : 4));
      }
      const base = a.onGround ? -0.03 : this.trimFor(a, this.ref) + a.cmThrust / 3.4;
      o.stab = clamp(base - c.trim * 4.5 * DEG, -13.5 * DEG, 4 * DEG);
      const r = c.roll * (0.55 + 0.45 * c.roll * c.roll);
      // A breath of dihedral so level wings stay level when the phone does.
      o.ail = clamp(r - 0.25 * a.p - 0.1 * a.phi, -1, 1);
      this.bank = a.phi;
      this.iq = 0;
      this.flareT = -1;
    } else {
      o.elev = this.normalPitch(a, c, dt, V, qr);
      // Auto-trim: the tail slowly takes over whatever the elevator is holding.
      if (a.alpha < a.flapMix("aProt") * DEG && a.ra > 15) o.stab = clamp(o.stab + a.elev * 0.12 * dt, -13.5 * DEG, 4 * DEG);
      o.ail = this.normalRoll(a, c, dt);
    }

    // Yaw: damper and turn coordination in both laws, plus the pedals.
    const rc = (G / V) * Math.sin(a.phi) * Math.cos(a.theta);
    const pedal = c.rudder;
    // Rudder trim for uneven engines. Without it the left one's last push rolls her right, all the way down the river.
    const trim = a.onGround || a.inWater ? 0 : clamp(-a.cnThrust / AERO.cndr, -0.3, 0.3);
    o.rud = clamp(pedal + trim - 1.3 * (a.r - rc) + 1.4 * a.beta * (Math.abs(pedal) > 0.05 ? 0 : 1) + 0.12 * o.ail, -1, 1);
    if (a.onGround) {
      // Keep the takeoff roll straight without asking for pedals on a phone.
      if (!a.airborne) {
        // Back toward the line it started on, a few degrees at most: the wind is from the left that day.
        const off = (a.x - this.x0) * Math.cos(this.runway) - (a.y - this.y0) * Math.sin(this.runway);
        const back = clamp(-off * 0.012, -0.05, 0.05);
        const err = Math.atan2(Math.sin(this.runway + back - a.psi), Math.cos(this.runway + back - a.psi));
        const free = 1 - smooth(0.25, 0.6, Math.abs(c.roll));
        this.steer = clamp(err * 1.6 - a.r * 0.8, -0.1, 0.1) * free + c.roll * 0.03 * (1 - free);
        o.rud = clamp(err * 6 - a.r * 4, -1, 1) * free + pedal;
      }
      o.ail = clamp(-a.phi * 3 - a.p * 1.5, -1, 1) * 0.6 + c.roll * 0.4;
    }
    return o;
  }

  private normalPitch(a: Airplane, c: Controls, dt: number, V: number, qr: number): number {
    const cg = Math.cos(a.gamma);
    const gt = Math.cos(a.theta) * Math.cos(a.phi);
    const comp = 1 / Math.cos(Math.min(Math.abs(a.phi), 33 * DEG));
    // Load factor demand: hands off holds the flight path.
    const dn = c.pitch >= 0 ? 1.0 * c.pitch : 0.9 * c.pitch;
    this.nzF += (a.nz - this.nzF) * Math.min(1, dt / 0.12);
    const nd = cg * comp + dn;
    let qd = (G / V) * (nd - gt) + 0.22 * clamp(nd - this.nzF, -0.5, 0.5);

    // Flare: below 50 feet the airplane holds, then slowly lowers, its attitude. You have to pull.
    if (a.ra < 15.2 && !a.onGround && a.vs < 0.5) {
      if (this.flareT < 0) {
        this.flareT = 0;
        this.flareTheta = a.theta;
      }
      this.flareT += dt;
      const ref = lerp(this.flareTheta, Math.min(this.flareTheta, -2 * DEG), clamp((this.flareT - 1) / 8, 0, 1));
      const qf = 0.6 * (ref - a.theta) + c.pitch * 11 * DEG;
      qd = lerp(qd, qf, clamp(this.flareT / 0.6, 0, 1));
    } else if (a.ra > 20) this.flareT = -1;

    // Alpha protection. Stick free holds alpha-prot, full aft goes to alpha-max and no further.
    const low = a.ra < 15.2 ? 1 : 0;
    const prot = (a.flapMix("aProt") + low) * DEG;
    const max = a.flapMix("aMax") * DEG;
    const path = (G / V) * (a.nz - gt);
    // Look half a second ahead, so the airplane arrives at the limit instead of passing it.
    this.aFilt += (a.alpha + 0.55 * clamp(a.q - path, -0.2, 0.2) - this.aFilt) * Math.min(1, dt / 0.08);
    // Phugoid damping: ask for less angle while the nose is already coming up.
    const pull = clamp(c.pitch, 0, 1);
    const want = lerp(prot, max, pull) - clamp(0.9 * a.q + 0.35 * a.gamma, -0.02 * (1 - pull), 0.05);
    const qa = path + 1.5 * (want - this.aFilt);
    qd = Math.min(qd, qa);
    // Slow and low, the real computers hold you level but will not flare you. This one line makes the
    // captain's recorded stick give the recorded touchdown.
    if (a.ra < 60 && a.cas / KT < a.vls) qd = Math.min(qd, path + 0.6 * (cg * comp + 0.01 - this.nzF));

    // Attitude limits, 30 up and 15 down.
    qd = Math.min(qd, 1.2 * (30 * DEG - a.theta));
    qd = Math.max(qd, 1.2 * (-15 * DEG - a.theta));

    const err = qd - a.q;
    this.iq = clamp(this.iq + err * dt * 1.6 * qr, -0.35, 0.35);
    return clamp(-(1.7 * err * qr + this.iq), -30 * DEG, 17 * DEG);
  }

  private normalRoll(a: Airplane, c: Controls, dt: number): number {
    const free = Math.abs(c.roll) < 0.04;
    let pd: number;
    if (free) {
      if (!this.hold) {
        this.hold = true;
        this.bank = Math.abs(a.phi) < 4 * DEG ? 0 : a.phi;
      }
      if (Math.abs(this.bank) > 33 * DEG) this.bank -= Math.sign(this.bank) * 6 * DEG * dt;
      pd = clamp(1.1 * (this.bank - a.phi), -12 * DEG, 12 * DEG);
    } else {
      this.hold = false;
      pd = c.roll * 17 * DEG;
      const lim = 67 * DEG;
      pd = Math.min(pd, 1.2 * (lim - a.phi));
      pd = Math.max(pd, 1.2 * (-lim - a.phi));
    }
    return clamp(3.6 * (pd - a.p) + (pd * 0.45) / (0.36 * Math.max(0.5, a.tas / 100)), -1, 1);
  }
}

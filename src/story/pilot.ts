import type { Airplane, Controls } from "../sim/airplane.ts";
import { clamp, DEG, FT, G, KT, lerp, wrapPi } from "../sim/math.ts";
import { atDistance, Progress, STRIKE_S } from "./track.ts";

/** Angle of attack that carries the weight at the present speed, radians. */
export function aoaFor(a: Airplane): number {
  const cl = a.weight / (0.5 * 1.225 * a.cas * a.cas * 122.6);
  let lo = -4;
  let hi = 17.5;
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2;
    if (a.cl(m) < cl) lo = m;
    else hi = m;
  }
  return lo * DEG;
}

/**
 * Flies the real route at the real speeds. Drives the opening shot, the tests and the tuning.
 * It is not a cheat for the player: it handles the same controls through the same laws.
 */
export class Pilot {
  readonly progress = new Progress();
  /** Where it levels off above the river, feet, and the flap lever for the landing. */
  level = 9;
  /** Skim level until the speed is gone (true), or fly the real approach (false). */
  hold = false;
  landFlaps = 2;
  private th = 0;
  private armed = false;
  private low = false;

  reset(s = 0) {
    this.progress.reset(s);
    this.armed = this.low = false;
  }

  fly(a: Airplane, c: Controls, dt: number) {
    if (!this.armed) {
      this.th = a.theta;
      this.armed = true;
    }
    this.progress.update(a.x, a.y);
    const s = this.progress.s;
    const now = atDistance(s);
    c.law = "airbus";
    c.brakes = false;
    c.trim = 0;

    // Takeoff and climb
    if (s < STRIKE_S && !a.dead[0]) {
      c.throttle = a.airborne && a.z > 330 ? 0.72 : 1;
      c.flaps = a.cas / KT > 200 ? 0 : a.cas / KT > 178 && a.z > 400 ? 1 : 2;
      if (a.z > 25) c.gearDown = false;
      if (a.onGround && a.cas / KT < 143) {
        c.pitch = 0;
        c.roll = 0;
        return;
      }
      const want = atDistance(s + 900);
      const climb = clamp((want.z - a.z) / 900 + 0.02, 0.01, 0.24);
      this.pitchTo(a, c, clamp(climb + 0.1, 0.02, 0.27));
      this.bankTo(a, c);
      return;
    }

    c.throttle = 0;
    c.gearDown = false;
    // Flaps where the real crew asked for them, or lower down if gliding long.
    if (a.z < 285 * FT || s > 25050) c.flaps = this.landFlaps;

    const kt = a.cas / KT;
    if (a.z > 300 * FT && c.flaps === 0) {
      // Glide: hold the recorded speed with pitch.
      const e = kt - now.kt;
      this.th = clamp(this.th + e * dt * 0.0016, -0.12, 0.16);
      this.pitchTo(a, c, this.th + e * 0.007);
    } else {
      // Down the river, low and flat like the real one, then settle onto the water.
      const h = a.ra;
      const fix = atDistance(s + a.gs * 3);
      const slow = clamp((kt - 126) / 8, 0, 1);
      const line = lerp(-3.5, clamp((fix.z - a.z) * 0.13, -5, 2.5), slow);
      const lvl = this.level * FT;
      let vs: number;
      if (this.hold) vs = kt < 120.5 ? -0.8 : -clamp((h - lvl) * 0.22, -0.5, 6);
      else vs = h < 24 ? Math.max(line, -0.8 - h * 0.13) : line;
      // Fly attitude, not vertical speed: chasing the needle makes any airplane porpoise.
      const err = vs - a.vs;
      const need = aoaFor(a);
      if (!this.low) {
        this.low = true;
        this.th = a.theta - need;
      }
      this.th = clamp(this.th + err * dt * (h < 16 ? 0.014 : 0.0045), -0.1, 0.12);
      this.pitchTo(a, c, clamp(need + this.th + err * 0.022, -0.09, 0.26));
    }
    this.bankTo(a, c);
  }

  private pitchTo(a: Airplane, c: Controls, th: number) {
    c.pitch = clamp(8 * (th - a.theta) - 4 * a.q, -1, 1);
  }

  private bankTo(a: Airplane, c: Controls) {
    // Aim at a point ahead on the route; closer to the water, just keep the wings level.
    const look = clamp(a.gs * 9, 350, 1300);
    const aim = atDistance(this.progress.s + look);
    let hdg = Math.atan2(aim.x - a.x, aim.y - a.y);
    if (this.progress.s + look > 29400) hdg = 205 * DEG;
    const e = wrapPi(hdg - a.track);
    const max = a.ra < 60 ? 8 : a.ra < 150 ? 20 : 38;
    const phi = clamp(Math.atan((a.gs * 0.34 * e) / G), -max * DEG, max * DEG);
    const lim = lerp(0.35, 1, clamp(a.ra / 60, 0, 1));
    c.roll = clamp(3.2 * (phi - a.phi) - 0.6 * a.p, -lim, lim);
    if (Math.abs(c.roll) < 0.045) c.roll = 0.045 * Math.sign(c.roll || 1);
  }
}

import { clamp, lerp, wrapPi } from "../sim/math.ts";
import type { Airplane } from "../sim/airplane.ts";

const W = 16;
/** Where the airplane was, twenty times a second, for watching it again. */
export class Tape {
  private readonly d = new Float32Array(20 * 60 * 9 * W);
  n = 0;
  private last = -1;

  clear() {
    this.n = 0;
    this.last = -1;
  }

  add(t: number, clock: number, a: Airplane) {
    if (t - this.last < 0.049) return;
    // Full after nine minutes: the oldest minute goes. What somebody wants to watch is the end.
    if ((this.n + 1) * W > this.d.length) {
      this.d.copyWithin(0, 1200 * W);
      this.n -= 1200;
    }
    this.last = t;
    this.d.set([t, a.x, a.y, a.z, a.psi, a.theta, a.phi, a.flap, a.gear, a.n1[0], clock, a.inWater ? 1 : 0, a.ail, a.elev, a.rud, a.sbrk], this.n * W);
    this.n++;
  }

  get start() {
    return this.n ? this.d[0] : 0;
  }
  get end() {
    return this.n ? this.d[(this.n - 1) * W] : 0;
  }

  at(t: number, o: Pose): Pose {
    const { d, n } = this;
    if (!n) return o;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (d[m * W] <= t) lo = m;
      else hi = m;
    }
    const a = lo * W;
    const b = hi * W;
    const f = clamp((t - d[a]) / Math.max(1e-6, d[b] - d[a]), 0, 1);
    const l = (k: number) => lerp(d[a + k], d[b + k], f);
    const turn = (k: number) => d[a + k] + wrapPi(d[b + k] - d[a + k]) * f;
    o.x = l(1);
    o.y = l(2);
    o.z = l(3);
    o.psi = turn(4);
    o.theta = turn(5);
    o.phi = turn(6);
    o.flap = l(7);
    o.gear = l(8);
    o.n1 = l(9);
    o.clock = l(10);
    o.wet = d[a + 11] > 0.5;
    o.ail = l(12);
    o.elev = l(13);
    o.rud = l(14);
    o.brake = l(15);
    return o;
  }
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  psi: number;
  theta: number;
  phi: number;
  flap: number;
  gear: number;
  n1: number;
  clock: number;
  wet: boolean;
  /** The control surfaces as the airplane has them: to the right and to the left as shares, radians, and shares again. */
  ail: number;
  elev: number;
  rud: number;
  brake: number;
}
export const newPose = (): Pose => ({ x: 0, y: 0, z: 0, psi: 0, theta: 0, phi: 0, flap: 0, gear: 0, n1: 0, clock: 0, wet: false, ail: 0, elev: 0, rud: 0, brake: 0 });

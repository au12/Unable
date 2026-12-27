import type { Spray } from "../render/effects.ts";
import { bodyMatrix } from "../render/mesh.ts";
import type { Wake } from "../render/terrain.ts";
import { HULL_POINTS } from "../sim/a320.ts";
import { clamp, lerp } from "../sim/math.ts";
import type { Pose } from "./tape.ts";

/** The belly from tail to nose: meters ahead of the balance point, and how far down it is there. */
const BELLY = [
  [-19, -0.9],
  [-14.5, 0.75],
  [-9.5, 1.65],
  [-4.5, 1.85],
  [8.5, 1.8],
  [14.5, 0.9],
  [17.5, -0.1],
] as const;

/**
 * What the river does when the airplane meets it: spray where the hull is in, a trail of foam, and a line
 * around her once she floats. It needs nothing but where she is, so a replay looks like the flight did.
 */
export class Splash {
  /** The nose has gone in, and seconds since. */
  dug = false;
  washed = 0;
  /** Water over the nose: how much, 0 to 1, and whether it is the first of it. */
  onNose: (k: number, first: boolean) => void = () => {};
  private readonly spray: Spray;
  private readonly wake: Wake;
  private readonly m = new Float32Array(9);
  private touched = false;
  private wet = false;
  private still = 0;
  /** How hard she came down, 0 to 1. */
  private hard = 0;

  constructor(spray: Spray, wake: Wake) {
    this.spray = spray;
    this.wake = wake;
  }

  clear() {
    this.spray.clear();
    this.wake.on = 0;
    this.dug = this.touched = this.wet = false;
    this.washed = this.still = this.hard = 0;
  }

  /** `vx`, `vy`, `vz`: meters a second, east, north and up. */
  step(p: Pose, vx: number, vy: number, vz: number, dt: number) {
    const w = this.wake;
    if (this.dug) this.washed += dt;
    if (!p.wet) {
      this.skim(p, vx, vy, dt);
      w.on = Math.max(0, w.on - dt * 0.3);
      this.wet = false;
      return;
    }
    if (!this.touched) {
      this.touched = true;
      w.x = p.x;
      w.y = p.y;
    }
    const V = Math.hypot(vx, vy);
    const v = clamp(V / 60, 0, 1.1);
    const [s, c] = [Math.sin(p.psi), Math.cos(p.psi)];
    w.hx = p.x;
    w.hy = p.y;
    w.dx = s;
    w.dy = c;
    this.still = v < 0.05 ? this.still + dt : 0;
    // The river closes over the foam in half a minute.
    w.on = Math.min(w.on + dt * 5, clamp(1 - (this.still - 4) * 0.03, 0.3, 1));
    w.r = Math.min(24, w.r + dt * 2.2);
    this.waterline(p);
    if (v < 0.05 || dt <= 0) return;
    const m = bodyMatrix(p.psi, p.theta, p.phi, this.m);
    const count = (rate: number) => Math.floor(rate * dt + Math.random());
    if (!this.wet) {
      // The slap of the first touch, both ways from under the tail. The harder, the higher.
      this.wet = true;
      const hard = (this.hard = Math.max(this.hard, clamp(-vz / 7.6, 0.05, 1)));
      const [x, y] = [p.x - s * 8, p.y - c * 8];
      for (const side of [-1, 1]) {
        const [ox, oy] = [c * side, -s * side];
        this.spray.throw(50 + 130 * hard, x + ox * 2, y + oy * 2, 0.2, vx * 0.7 + ox * (7 + 9 * hard), vy * 0.7 + oy * (7 + 9 * hard), 4 + 11 * hard, 7, 0.9 + 0.7 * hard, 1.3, 0.55);
        this.spray.throw(16 + 60 * hard, x + ox * 2, y + oy * 2, 0.4, vx * 0.55 + ox * (5 + 8 * hard), vy * 0.55 + oy * (5 + 8 * hard), 4 + 10 * hard, 7, 1.6 + 1.6 * hard, 2.2, 0.26);
      }
    }
    HULL_POINTS.forEach((q) => {
      const deep = -(p.z + m[2] * q.x + m[5] * q.y + m[8] * q.z);
      if (deep <= 0) return;
      const k = clamp(0.25 + deep / 0.5, 0, 1) * v * v;
      const engine = Math.abs(q.y) === 5.75;
      const x = p.x + m[0] * q.x + m[3] * q.y;
      const y = p.y + m[1] * q.x + m[4] * q.y;
      const hull = q.y === 0;
      for (const side of hull ? [-1, 1] : [Math.sign(q.y)]) {
        const [ox, oy] = [c * side, -s * side];
        const out = hull ? 1.7 : 0;
        // Solid water first, torn into drops: fast, low, and soon back in the river. Then what hangs in the air.
        // The engines scoop: a tall plume behind each, which is what the cameras on the piers saw first.
        if (engine) for (const w of [-1, 1]) this.spray.throw(count(105 * k), x, y, 0.2, vx * 0.62 + ox * 6 * v * w, vy * 0.62 + oy * 6 * v * w, 15 * v, 4.5, 1.5, 1.7, 0.42);
        this.spray.throw(count(120 * k), x + ox * out, y + oy * out, 0.1, vx * 0.7 + ox * 9 * v, vy * 0.7 + oy * 9 * v, (hull ? 6 : 10) * v, 4, 0.7, 0.85, 0.55);
        this.spray.throw(count(48 * k), x + ox * out, y + oy * out, 0.3, vx * 0.5 + ox * 7 * v, vy * 0.5 + oy * 7 * v, (hull ? 6.5 : 9) * v, 5, 1.9, 1.7, 0.22);
      }
    });
    // The tail goes in first. A second or two later the nose comes down, and the river comes over it.
    const nose = p.z + Math.sin(p.theta) * 14.5 - Math.cos(p.theta) * 0.9;
    const dig = clamp((2.2 - nose) / 1.6, 0, 1) * v;
    if (dig <= 0) return;
    // A bow wave, out to both sides and past the windows.
    for (const side of [-1, 1]) this.spray.throw(count(260 * dig), p.x + s * 15.5 + c * 1.7 * side, p.y + c * 15.5 - s * 1.7 * side, 0.2, vx * 0.84 + c * side * 9 * v, vy * 0.84 - s * side * 9 * v, 7.5 * v, 3.5, 0.5 + 0.6 * v, 0.9, 0.55);
    // And a jet ahead of her: for a moment it outruns the nose, stands in front of the glass, and then it is over it.
    for (const side of [-1, 0, 1]) this.spray.throw(count(120 * dig), p.x + s * 19.5 + c * 1.7 * side, p.y + c * 19.5 - s * 1.7 * side, 0.1, vx * 1.24 + c * side * 5 * v, vy * 1.24 - s * side * 5 * v, (8.5 - Math.abs(side)) * v, 7, 0.38, 0.8, 0.5);
    if (nose >= 1.1) return;
    if (!this.dug) {
      this.dug = true;
      // A soft landing wets the glass. A hard one takes the world away.
      this.onNose(clamp(0.16 + (0.34 + 0.75 * this.hard) * v, 0, 1), true);
    } else if (v > 0.5 && Math.random() < dt * 1.6) this.onNose((0.16 + 0.4 * this.hard) * v, false);
  }

  /** The last few feet: her own wind tears mist off the river under the tail. It says "now" before any number does. */
  private skim(p: Pose, vx: number, vy: number, dt: number) {
    const tail = p.z - Math.sin(p.theta) * 14.5 - Math.cos(p.theta) * 0.75;
    const V = Math.sqrt(vx * vx + vy * vy);
    const k = clamp((2.6 - tail) / 2.4, 0, 1) * clamp((V - 35) / 25, 0, 1);
    if (k <= 0 || dt <= 0 || p.gear > 0.5) return;
    const [s, c] = [Math.sin(p.psi), Math.cos(p.psi)];
    const n = Math.floor(70 * k * dt + Math.random());
    for (const side of [-1, 1]) this.spray.throw(n, p.x - s * 15 + c * 3 * side, p.y - c * 15 - s * 3 * side, 0.1, vx * 0.35 + c * side * 5, vy * 0.35 - s * side * 5, 2.4, 3, 1.2, 1.1, 0.16);
  }

  /** Where the river's surface cuts the hull: rear end, front end, and half its width there. */
  private waterline(p: Pose) {
    const w = this.wake;
    const [st, ct] = [Math.sin(p.theta), Math.cos(p.theta)];
    let a = 1e9;
    let b = -1e9;
    let most = 0;
    let i = 0;
    for (let x = -19; x <= 17.5; x += 0.5) {
      while (i < BELLY.length - 2 && x > BELLY[i + 1][0]) i++;
      const [p0, p1] = [BELLY[i], BELLY[i + 1]];
      const deep = -(p.z + st * x - ct * lerp(p0[1], p1[1], (x - p0[0]) / (p1[0] - p0[0])));
      if (deep <= 0) continue;
      a = Math.min(a, x);
      b = Math.max(b, x);
      most = Math.max(most, deep);
    }
    const R = 1.98;
    w.half = most >= R ? R : Math.sqrt(R * R - (R - most) ** 2);
    if (b < a) [a, b, w.half] = [0, 0, 0];
    w.rear = a * ct;
    w.front = b * ct;
  }
}

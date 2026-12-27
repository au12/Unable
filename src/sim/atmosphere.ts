import { DEG, FT, KT, rng } from "./math.ts";

/**
 * The air over New York at 15:30 on January 15, 2009, from the Central Park weather
 * station in the NTSB report: -7 C, 30.28 inHg, wind 310 degrees at 9 knots.
 */
const T0 = 266.4; // K at sea level
const P0 = 30.27 * 3386.389; // Pa
const LAPSE = 0.0065;
const R = 287.05;
export const RHO_STD = 1.225;

export interface Air {
  rho: number;
  /** Speed of sound, m/s. */
  a: number;
  /** Calibrated airspeed = true airspeed x this (low speed, low altitude). */
  sigma: number;
}

export function air(h: number, out: Air): Air {
  const T = T0 - LAPSE * h;
  const p = P0 * Math.pow(T / T0, 5.2559);
  out.rho = p / (R * T);
  out.a = Math.sqrt(1.4 * R * T);
  out.sigma = Math.sqrt(out.rho / RHO_STD);
  return out;
}

/** Wind and turbulence. The wind blows FROM `dir`. */
export class Wind {
  /** Turbulence strength, 0 to 1. */
  gust = 0.35;
  /** At the river: knots, and where from, degrees. */
  base = 9;
  from = 310;
  private n = 0;
  private e = 0;
  private d = 0;
  private rand = rng(1549);

  reset(seed = 1549) {
    this.n = this.e = this.d = 0;
    this.rand = rng(seed);
  }

  /** North, east, down components of the moving air at height `h` meters. */
  step(h: number, V: number, dt: number, out: { n: number; e: number; d: number }) {
    const hh = Math.max(h, 3);
    // That day 9 kt from 310 at the surface, veering to about 330 at 22 kt at 3,000 ft.
    const k = Math.min(1, Math.log(hh / 0.4) / Math.log(914 / 0.4));
    const surf = Math.log(10 / 0.4) / Math.log(914 / 0.4);
    const f = Math.max(0, (k - surf) / (1 - surf));
    const kt = this.base * (Math.min(1, k / surf) + (13 / 9) * f);
    const dir = (this.from + 20 * f) * DEG;
    // First-order (Dryden-like) gusts: scale length grows with height.
    const L = Math.max(40, Math.min(300, hh));
    const s = this.gust * (0.55 + 0.55 * Math.min(1, hh / 150));
    const w = (V * dt) / L;
    const a = Math.exp(-w);
    const b = s * Math.sqrt(1 - a * a);
    const g = () => (this.rand() + this.rand() + this.rand() - 1.5) * 2;
    this.n = this.n * a + b * g();
    this.e = this.e * a + b * g();
    this.d = this.d * a + b * 0.6 * g() * Math.min(1, hh / 60);
    out.n = -Math.cos(dir) * kt * KT + this.n;
    out.e = -Math.sin(dir) * kt * KT + this.e;
    out.d = this.d;
  }
}

export const feet = (m: number) => m / FT;

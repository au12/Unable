/**
 * The airplane, in numbers.
 *
 * Everything the NTSB published about this flight is matched exactly: angle of attack against
 * speed in the clean glide and at flaps 2, the protection angles, VLS, green dot, the engine-out
 * glide ratio and the energy lost over the last 40 seconds. The remaining derivatives are typical
 * published values for a transport of this size. tests/flight.test.ts checks the result against
 * the recorder. docs/flight-model.md has the sources.
 */
export const A320 = {
  /** Takeoff mass from the load sheet, 151,510 lb. */
  mass: 68_724,
  S: 122.6,
  b: 34.1,
  c: 4.19,
  Ixx: 1.25e6,
  Iyy: 3.6e6,
  Izz: 4.7e6,
  Ixz: 1.2e5,
  /** Engine offsets from the center of gravity: out along the wing, and below it. */
  engY: 5.75,
  engZ: 1.45,
  /** One CFM56-5B4 at the 85 percent N1 used for this takeoff, newtons, static. */
  takeoffThrust: 102_000,
} as const;

/** Flap lever positions: 0, 1, 2, 3, FULL. */
export interface Flaps {
  name: string;
  /** Zero-lift angle of attack, degrees. */
  a0: number;
  /** Lift slope per degree. */
  a: number;
  clMax: number;
  /** Angle of attack where lift peaks, degrees. */
  aStall: number;
  /** Fly-by-wire alpha protection and alpha maximum, degrees. */
  aProt: number;
  aMax: number;
  cd0: number;
  k: number;
  cm0: number;
}

export const FLAPS: readonly Flaps[] = [
  { name: "0", a0: -2.17, a: 0.093, clMax: 1.226, aStall: 12.5, aProt: 8, aMax: 11, cd0: 0.0185, k: 0.042, cm0: 0.03 },
  { name: "1", a0: -6.8, a: 0.0925, clMax: 2.13, aStall: 17.5, aProt: 12, aMax: 16, cd0: 0.026, k: 0.04, cm0: 0.005 },
  { name: "2", a0: -9.98, a: 0.092, clMax: 2.43, aStall: 18.5, aProt: 14.5, aMax: 17.5, cd0: 0.0312, k: 0.0385, cm0: -0.02 },
  { name: "3", a0: -11.3, a: 0.092, clMax: 2.53, aStall: 18, aProt: 14, aMax: 17, cd0: 0.044, k: 0.0385, cm0: -0.035 },
  { name: "FULL", a0: -13.6, a: 0.092, clMax: 2.67, aStall: 16.8, aProt: 12.5, aMax: 15.5, cd0: 0.075, k: 0.0385, cm0: -0.055 },
];

/** Extra drag, as coefficients. */
export const CD_GEAR = 0.018;
export const CD_SPEEDBRAKE = 0.028;
/** Each dead engine turning in the wind. */
export const CD_WINDMILL = 0.0056;

export const AERO = {
  cma: -1.1,
  cmq: -27,
  cmadot: -8,
  /** Elevator, per radian. Trailing edge down is positive and pitches the nose down. */
  cmde: -1.45,
  clde: 0.36,
  /** Horizontal stabilizer, per radian. */
  cmih: -3.4,
  cyb: -0.9,
  /** Full right rudder: side force, yaw and roll. */
  cydr: -0.1,
  clb0: -0.1,
  clbCl: -0.04,
  clp: -0.45,
  clr0: 0.08,
  clrCl: 0.16,
  /** Full ailerons plus roll spoilers. */
  clda: 0.038,
  cnb: 0.16,
  cnp: -0.045,
  cnr: -0.26,
  cnda: -0.002,
  cndr: 0.052,
  cldr: -0.006,
} as const;

/** Lift coefficient for one flap setting. Linear, then a rounded peak, then a soft stall. */
export function liftOf(f: Flaps, aDeg: number): number {
  const L = 2 * (f.aStall - f.a0 - f.clMax / f.a);
  const ab = f.aStall - L;
  if (aDeg <= ab) {
    // Gentle negative stall so a wild push stays finite.
    const lo = f.a0 - 13;
    return aDeg >= lo ? f.a * (aDeg - f.a0) : f.a * (lo - f.a0) + 0.02 * (lo - aDeg);
  }
  const x = aDeg - ab;
  if (aDeg <= f.aStall) return f.a * (ab - f.a0) + f.a * x - (f.a * x * x) / (2 * L);
  const over = aDeg - f.aStall;
  return Math.max(0.95, f.clMax - 0.035 * over - 0.0035 * over * over);
}

/** Where the airframe can touch, in body axes: x forward, y right, z down from the center of gravity (meters). */
export const GEAR_POINTS = [
  { x: 11.3, y: 0, z: 3.55, k: 0.55e6, c: 0.9e5 },
  { x: -1.35, y: -3.8, z: 3.6, k: 1.9e6, c: 2.6e5 },
  { x: -1.35, y: 3.8, z: 3.6, k: 1.9e6, c: 2.6e5 },
] as const;

/** Hull points for water: area in m2 the point stands for. Fuselage first, then engines, then wings and their tips. */
export const HULL_POINTS = [
  { x: 14.5, y: 0, z: 0.9, area: 9 },
  { x: 8.5, y: 0, z: 1.8, area: 19 },
  { x: 2, y: 0, z: 1.85, area: 24 },
  { x: -4.5, y: 0, z: 1.85, area: 24 },
  { x: -9.5, y: 0, z: 1.65, area: 19 },
  { x: -14.5, y: 0, z: 0.75, area: 11 },
  { x: 2.4, y: -5.75, z: 2.75, area: 4.5 },
  { x: 2.4, y: 5.75, z: 2.75, area: 4.5 },
  { x: -1.2, y: -10, z: 0.5, area: 17 },
  { x: -1.2, y: 10, z: 0.5, area: 17 },
  { x: -3, y: -16.6, z: -0.25, area: 5 },
  { x: -3, y: 16.6, z: -0.25, area: 5 },
] as const;

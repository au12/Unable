import { lies, slope } from "../game/cue.ts";
import { shown } from "../game/score.ts";
import { clamp, DEG } from "../sim/math.ts";
import type { Camera } from "./camera.ts";
import type { Lines } from "./lines.ts";

/** Everything the instruments show, in the units they show it in. */
export interface HudState {
  kt: number;
  /** How fast that changes, knots a second. */
  trend: number;
  /** Speed over the ground: what the path on the glass is made of. */
  gsKt: number;
  ft: number;
  /** Height of the lowest part above the water or ground, feet. */
  ra: number;
  fpm: number;
  /** The sink the river asks for at this height, feet a minute. */
  want: number;
  /** Attitude and motion, radians. */
  pitch: number;
  bank: number;
  heading: number;
  track: number;
  gamma: number;
  /** Course to the next hoop, radians, or null when there is none. */
  to: number | null;
  /** Degrees of angle of attack left before the stall. */
  margin: number;
  airborne: boolean;
  /** In the air with the birds behind it: what counts now is the river. */
  landing: boolean;
  /** The speed asked for now: to rotate, to glide, to stay under at the touch. Knots, 0 for none. */
  goal: number;
  /** Where the wing lets go with these flaps, knots, 0 to hide. */
  stallKt: number;
  /** She has touched the river. */
  down: boolean;
  /** No numbers and no marks: only the horizon, the nose and the circle. */
  bare: boolean;
  /** Seen from behind the airplane. */
  chase: boolean;
  /** 0 to 1: how much of the picture to show (blinks and fades). */
  on: number;
  /** What the river was met with, for a moment after. */
  touch: { kt: number; fpm: number; on: number } | null;
  /** How far in the levers reach, in the picture's own pixels. */
  edge: number;
}

export interface Hoop {
  x: number;
  y: number;
  z: number;
  /** Which way the route runs here, radians from north. */
  heading: number;
  /** Meters along the route. */
  s: number;
}

export const HOOP_W = 60;
export const HOOP_H = 40;

/** One unit of the instruments in a picture this size. Everything here is drawn for 844 by 390. */
export const unit = (w: number, h: number) => Math.min(h / 390, w / 640);
/** Where the three numbers of the landing stand, in units from the middle of the picture. Nobody draws over them. */
export const PLATE = { x0: -154, y0: 62, x1: 154, y1: 128 } as const;

type Color = readonly [number, number, number];
/** One meaning each: green is an instrument, or good. White is where you want to be. Amber asks for a hand. Red is late. */
const GREEN: Color = [0.36, 1, 0.48];
const WHITE: Color = [0.96, 0.975, 1];
const AMBER: Color = [1, 0.76, 0.28];
const RED: Color = [1, 0.42, 0.35];
const DARK: Color = [0.022, 0.045, 0.062];

const ENDS = [-1, 1] as const;
const STEPS = [0, 10] as const;
const QUARTERS = ["N", "E", "S", "W"] as const;

const at = { x: 0, y: 0 };
/** The next hoop on the glass. The ladder and the headings keep out of it. */
const gate = { x0: 0, y0: 0, x1: 0, y1: 0, on: false };
const inGate = (x: number, y: number, r: number) => gate.on && x > gate.x0 - r && x < gate.x1 + r && y > gate.y0 - r && y < gate.y1 + r;

/** How far the picture itself is rolled. In the seat that is the bank, from outside it is nothing. */
let cb = 1;
let sb = 0;
/** Everything drawn now is dimmed by this. */
let dim = 1;
const ink = (L: Lines, c: Color, a = 1) => L.ink(c[0], c[1], c[2], clamp(a * dim, 0, 1));
const pen = (L: Lines, w: number, k: number) => (L.w = Math.max(0.6, (w * k) / 2));
/** How far the scales stand from the middle: wide, or as wide as the levers leave room for. */
const spread = (w: number, k: number, edge: number) => Math.min(234 * k, w / 2 - edge - 50 * k);

/** A direction in the world to pixels. */
function spot(cam: Camera, az: number, el: number, w: number, h: number): boolean {
  const c = Math.cos(el);
  if (!cam.project(Math.sin(az) * c, Math.cos(az) * c, Math.sin(el), at)) return false;
  at.x = ((1 + at.x) * w) / 2;
  at.y = ((1 - at.y) * h) / 2;
  return true;
}

export function drawHud(L: Lines, cam: Camera, s: HudState, w: number, h: number, time: number) {
  if (s.on <= 0.01 && !s.touch) return;
  const k = unit(w, h);
  const cx = w / 2;
  const cy = h / 2;
  L.reach = 1.7 * k;
  L.layer();
  sb = clamp(-cam.r[2] / Math.sqrt(Math.max(1e-4, 1 - cam.f[2] * cam.f[2])), -1, 1);
  cb = cam.u[2] < 0 ? -Math.sqrt(1 - sb * sb) : Math.sqrt(1 - sb * sb);
  dim = s.on;
  // The last feet belong to three numbers. The scales leave the glass to them, and to the river.
  const low = s.landing || s.touch ? clamp((150 - s.ra) / 25, 0, 1) : 0;
  // The plate is there first, so that nobody has to look for a number in between.
  const plate = s.bare ? 0 : s.touch ? 1 : s.landing ? clamp((162 - s.ra) / 12, 0, 1) : 0;
  const scales = s.bare || s.touch ? 0 : 1 - low;
  const half = spread(w, k, s.edge);

  // Where the airplane is really going. `aside`: how far it is held back at the edge.
  let px = cx;
  let py = cy;
  let aside = 0;
  const flying = s.airborne && spot(cam, s.track, s.gamma, w, h);
  if (flying) {
    px = clamp(at.x, cx - 215 * k, cx + 215 * k);
    py = clamp(at.y, cy - 125 * k, cy + (165 + (PLATE.y0 - 11 - 165) * plate) * k);
    aside = px - at.x;
  }
  // Once she is down only the numbers she came with stay, and then nothing.
  if (s.on > 0.01 && !s.touch && !s.down) {
    horizon(L, cam, s, w, h, k, half, low, scales, px, py);
    if (!s.chase) {
      if (scales > 0.01) ladder(L, cam, s, w, h, k, half, scales * (s.to === null ? 1 : 0.6), plate);
      nose(L, cam, s, w, h, k);
    }
    if (flying) circle(L, cam, s, w, h, k, px, py, aside, time);
    if (scales > 0.01) tapes(L, s, cx, cy, k, half, scales, plate, time);
  }
  if (plate > 0.01 && (s.touch || !s.down)) numbers(L, s, cx, cy, k, plate);
}

/** The horizon where it really is, with the headings on it: there is no other compass. */
function horizon(L: Lines, cam: Camera, s: HudState, w: number, h: number, k: number, half: number, low: number, scales: number, px: number, py: number) {
  if (!spot(cam, s.heading, 0, w, h)) return;
  const [x0, y0] = [at.x, at.y];
  if (Math.abs(y0 - h / 2) > h * 0.4) return;
  // Clear of the two readouts, and in a steep bank of the words above and below as well.
  const room = Math.min(half - (88 - 30 * low) * k, Math.abs(sb) > 0.05 ? (118 * k) / Math.abs(sb) : 1e9);
  // It opens where the nose is, and in the last feet where the circle is: the marks stand in the gap, alone.
  const marks = s.bare ? 0 : low;
  const mid = marks * ((px - x0) * cb - (py - y0) * sb);
  const gap = (30 + 50 * marks) * k;
  pen(L, 1.6 - 0.3 * marks, k);
  ink(L, GREEN, 0.92 - 0.22 * marks);
  for (const d of ENDS) {
    const from = mid + d * gap;
    if (d * from < room) L.line(x0 + from * cb, y0 - from * sb, x0 + d * room * cb, y0 - d * room * sb);
  }
  if (s.bare || s.chase || scales < 0.01) return;
  const first = Math.ceil((s.heading / DEG - 24) / 10);
  for (let i = first; i < first + 5; i++) {
    if (!spot(cam, i * 10 * DEG, 0, w, h)) continue;
    const u = Math.abs((at.x - x0) * cb - (at.y - y0) * sb);
    if (u > room - 3 * k || u < 30 * k) continue;
    ink(L, GREEN, 0.92 * scales);
    pen(L, 1.3, k);
    L.line(at.x, at.y, at.x - sb * 5 * k, at.y - cb * 5 * k);
    // The figures stand above the line, where the sky is, and give way to the circle and the hoop.
    const tx = at.x - sb * 13 * k;
    const ty = at.y - cb * 13 * k;
    const dx = tx - px;
    const dy = ty - py;
    const a = scales * clamp((Math.sqrt(dx * dx + dy * dy) - 24 * k) / (12 * k), 0, 1);
    if (a < 0.02 || u > room - 9 * k || inGate(tx, ty, 9 * k)) continue;
    ink(L, GREEN, 0.88 * a);
    const n = ((i % 36) + 36) % 36;
    if (n % 9 === 0) L.text(QUARTERS[n / 9], tx, ty, 9.5 * k, 0, cb, -sb);
    else L.num(n, tx, ty, 8.5 * k, 0, cb, -sb, 2);
  }
  // Where the next hoop is, as far along the line as there is line.
  if (s.to === null) return;
  const a = Math.atan2(Math.sin(s.to - s.heading), Math.cos(s.to - s.heading));
  if (Math.abs(a) > 1.2 || !spot(cam, s.heading + a, 0, w, h)) return;
  const u = clamp((at.x - x0) * cb - (at.y - y0) * sb, -room, room);
  const x = x0 + u * cb + sb * 3 * k;
  const y = y0 - u * sb + cb * 3 * k;
  pen(L, 1.7, k);
  ink(L, WHITE, scales);
  const ax = x + (sb * 7 - cb * 4.5) * k;
  const ay = y + (cb * 7 + sb * 4.5) * k;
  const bx = x + (sb * 7 + cb * 4.5) * k;
  const by = y + (cb * 7 - sb * 4.5) * k;
  L.line(x, y, ax, ay);
  L.line(ax, ay, bx, by);
  L.line(bx, by, x, y);
}

/** Every five degrees, only the few around the nose: solid above the horizon, broken below, tips toward it. */
function ladder(L: Lines, cam: Camera, s: HudState, w: number, h: number, k: number, half: number, a: number, plate: number) {
  // Nothing shines through the landing panel: a mark beside a number reads as one more digit.
  const floor = h / 2 + (plate > 0.01 ? PLATE.y0 - 8 - 82 * Math.abs(sb) : 118) * k;
  const mid = Math.round(s.pitch / DEG / 5) * 5;
  for (let d = mid - 15; d <= mid + 10; d += 5) {
    if (!d || Math.abs(d) > 60 || !spot(cam, s.heading, d * DEG, w, h)) continue;
    const { x, y } = at;
    if (y < h / 2 - 108 * k || y > floor || inGate(x, y, 6 * k)) continue;
    // Turned over far enough it would write across the two readouts.
    const ox = Math.abs(x - w / 2) + 80 * k * cb;
    if (ox > half - 86 * k && Math.abs(sb) > 0.3) continue;
    pen(L, 1.3, k);
    ink(L, GREEN, 0.72 * a);
    const tip = d > 0 ? 5 * k : -5 * k;
    for (const e of ENDS) {
      if (d > 0) L.line(x + e * 34 * k * cb, y - e * 34 * k * sb, x + e * 62 * k * cb, y - e * 62 * k * sb);
      else for (let u = 34; u < 60; u += 10.5) L.line(x + e * u * k * cb, y - e * u * k * sb, x + e * (u + 7) * k * cb, y - e * (u + 7) * k * sb);
      const tx = x + e * 62 * k * cb;
      const ty = y - e * 62 * k * sb;
      L.line(tx, ty, tx + sb * tip, ty + cb * tip);
    }
    L.num(Math.abs(d), x - 77 * k * cb, y + 77 * k * sb, 9 * k, 0, cb, -sb);
  }
}

/** Where the nose points, and in the last feet where it should. */
function nose(L: Lines, cam: Camera, s: HudState, w: number, h: number, k: number) {
  if (!spot(cam, s.heading, s.pitch, w, h)) return;
  const { x, y } = at;
  const near = s.landing && !s.bare ? clamp((60 - s.ra) / 12, 0, 1) : 0;
  const deg = s.pitch / DEG;
  pen(L, 1.7, k);
  ink(L, near < 0.5 || (deg > 8 && deg < 15.5) ? GREEN : s.ra < 15 ? AMBER : WHITE, 0.88);
  for (const d of ENDS) {
    L.line(x + d * 26 * k, y, x + d * 8 * k, y);
    L.line(x + d * 8 * k, y, x, y + 6 * k);
  }
  // The band between a nose that digs in and a tail that strikes.
  if (near < 0.02 || !spot(cam, s.heading, 8 * DEG, w, h)) return;
  const x0 = at.x;
  const y0 = at.y;
  if (y0 < h / 2 - 118 * k || !spot(cam, s.heading, 15.5 * DEG, w, h)) return;
  const x1 = at.x;
  const y1 = Math.max(at.y, h / 2 - 133 * k);
  pen(L, 1.5, k);
  ink(L, GREEN, 0.8 * near);
  const ck = cb * k;
  const sk = sb * k;
  for (const d of ENDS) {
    L.line(x0 + d * 35 * ck, y0 - d * 35 * sk, x1 + d * 35 * ck, y1 - d * 35 * sk);
    L.line(x0 + d * 35 * ck, y0 - d * 35 * sk, x0 + d * 29 * ck, y0 - d * 29 * sk);
    L.line(x1 + d * 35 * ck, y1 - d * 35 * sk, x1 + d * 29 * ck, y1 - d * 29 * sk);
  }
}

/** The circle everything turns around, and in the last 150 feet the marks to lay it between. */
function circle(L: Lines, cam: Camera, s: HudState, w: number, h: number, k: number, x: number, y: number, aside: number, time: number) {
  const ck = cb * k;
  const sk = sb * k;
  const stall = s.margin < 2.5 && s.ra > 8;
  const marks = s.landing && !s.bare ? clamp((170 - s.ra) / 20, 0, 1) : 0;
  let c = GREEN;
  if (marks > 0.02) {
    if (marks > 0.5) {
      const l = lies(s.ra, s.kt, -s.fpm);
      c = l > 0 ? AMBER : l < 0 ? WHITE : GREEN;
    }
    const line = marks * clamp((58 - s.ra) / 14, 0, 1);
    if (line > 0.02 && spot(cam, s.track, -slope(250, s.gsKt) * DEG, w, h)) {
      const mx = at.x + aside;
      const my = at.y;
      pen(L, 2.2, k);
      ink(L, GREEN, 0.95 * line);
      for (const d of ENDS) {
        const ex = mx + d * 72 * ck;
        const ey = my - d * 72 * sk;
        L.line(mx + d * 20 * ck, my - d * 20 * sk, ex, ey);
        L.line(ex, ey, ex - sk * 6, ey - ck * 6);
      }
    }
    if (spot(cam, s.track, -slope(s.want, s.gsKt) * DEG, w, h)) {
      const mx = at.x + aside;
      const my = at.y;
      pen(L, 3.2, k);
      ink(L, WHITE, marks);
      for (const d of ENDS) L.line(mx + d * 28 * ck, my - d * 28 * sk, mx + d * 44 * ck, my - d * 44 * sk);
    }
  }
  if (stall) c = s.margin < 0.8 ? RED : AMBER;
  const lift = s.landing && !s.bare && s.ra < 60 && Math.abs(s.bank) > 2 * DEG;
  const r = 8 * k;
  pen(L, 2.4, k);
  ink(L, c);
  L.circle(x, y, r, 20);
  L.line(x, y - r, x, y - 15 * k);
  L.line(x, y, x, y);
  // The wing that hangs is amber, and heavier.
  for (const d of ENDS) {
    const hangs = lift && d * s.bank > 0;
    ink(L, hangs ? AMBER : c);
    pen(L, hangs ? 4.4 : 2.4, k);
    L.line(x + d * r, y, x + d * (hangs ? 27 : 24) * k, y);
  }
  if (!stall || Math.sin(time * 26) < -0.3) return;
  const top = y - 45 * k;
  ink(L, DARK, 0.8);
  L.plate(x - 34 * k, top, 68 * k, 23 * k, 5 * k);
  ink(L, c);
  pen(L, 2.3, k);
  L.text("STALL", x, top + 11.5 * k, 13 * k, 0);
}

const PER_KT = 3.3;
const PER_FT = 0.33;
/** Speed on the left, height on the right: a scale that slides past, and one number to read. */
function tapes(L: Lines, s: HudState, cx: number, cy: number, k: number, half: number, a: number, plate: number, time: number) {
  const lx = cx - half;
  const rx = cx + half;
  const ty = cy - 5 * k;
  const reach = 96 * k;
  // Low over the river both heights are the same height.
  const ft = Math.max(0, s.landing && s.ra < 300 && Math.abs(s.ft - s.ra) < 60 ? s.ra : s.ft);
  // From outside the two numbers are enough.
  const full = !s.chase;
  if (full) {
    scale(L, lx, -1, ty, reach, s.kt, PER_KT, 5, 20, k, a);
    scale(L, rx, 1, ty, reach, ft, PER_FT, 50, 200, k, a);
  }

  // Below here the wing lets go: a warning first, then no wing at all.
  let slow = 0;
  if (s.stallKt > 0 && s.airborne) {
    const y1 = clamp(ty - (s.stallKt * 1.1 - s.kt) * PER_KT * k, ty - reach, ty + reach);
    const y2 = clamp(ty - (s.stallKt - s.kt) * PER_KT * k, ty - reach, ty + reach);
    const x = lx + 3.4 * k;
    pen(L, 3.4, k);
    ink(L, AMBER, a);
    if (full && y2 - y1 > 4 * k) L.line(x, y1 + 1.7 * k, x, y2 - 1.7 * k);
    ink(L, RED, a);
    if (full && ty + reach - y2 > 4 * k) L.line(x, y2 + 1.7 * k, x, ty + reach - 1.7 * k);
    // In a turn it lets go sooner than the scale can say.
    slow = s.kt < s.stallKt * 1.02 || s.margin < 0.8 ? 2 : s.kt < s.stallKt * 1.1 || s.margin < 2.5 ? 1 : 0;
  }
  // The speed asked for: to rotate, to glide, to touch.
  const { goal } = s;
  // The same number is never there twice.
  const b = a * (1 - plate);
  if (goal) {
    const y = ty - (goal - s.kt) * PER_KT * k;
    pen(L, 1.9, k);
    ink(L, WHITE, a);
    // Not over the readout, nor over the words under it.
    if (full && Math.abs(y - ty) < reach && (y < ty - 20 * k || y > ty + 38 * k)) {
      const x = lx + 7 * k;
      L.line(x, y, x + 9 * k, y - 5 * k);
      L.line(x + 9 * k, y - 5 * k, x + 9 * k, y + 5 * k);
      L.line(x + 9 * k, y + 5 * k, x, y);
    }
    // A bare number would be one more number. This one is an order.
    ink(L, DARK, 0.5 * b);
    L.plate(lx + (s.landing ? 4 : 9) * k, ty + 17 * k, (s.landing ? 73 : 58) * k, 20 * k, 4 * k);
    ink(L, WHITE, b);
    const word = s.landing ? "HOLD" : "";
    pen(L, 1.8, k);
    L.num(goal, lx + (s.landing ? 73 : 53) * k, ty + 27 * k, 11.5 * k, 1);
    pen(L, 1.4, k);
    L.text(word, lx + 38 * k, ty + 27.6 * k, 7 * k, 1);
  }
  // Where the speed will be in ten seconds.
  const run = clamp(s.trend * 10 * PER_KT * k, -reach * 0.8, reach * 0.8);
  if (full && s.airborne && Math.abs(run) > 8 * k) {
    const x = lx - 4 * k;
    const d = run > 0 ? 5 * k : -5 * k;
    pen(L, 2, k);
    ink(L, GREEN, a);
    L.line(x, ty, x, ty - run);
    for (const e of ENDS) L.line(x, ty - run, x + e * 3.6 * k, ty - run + d);
  }
  const blink = slow === 2 && Math.sin(time * 14) < -0.3 ? 0.6 : 1;
  readout(L, lx + 9 * k, ty, 58 * k, s.kt, slow === 2 ? RED : slow ? AMBER : GREEN, k, b * blink);
  readout(L, rx - 83 * k, ty, 74 * k, ft > 1000 ? Math.round(ft / 10) * 10 : ft, GREEN, k, b);
  if (!s.airborne) return;
  const v = Math.round(s.fpm / 50) * 50;
  const y = ty + 27 * k;
  ink(L, DARK, 0.5 * b);
  L.plate(rx - 83 * k, ty + 17 * k, 74 * k, 20 * k, 4 * k);
  pen(L, 1.8, k);
  ink(L, GREEN, b);
  L.num(Math.abs(v), rx - 12 * k, y, 11.5 * k, 1);
  if (!v) return;
  const x = rx - 73 * k;
  const d = v > 0 ? 4 * k : -4 * k;
  L.line(x - 4.5 * k, y + d, x, y - d);
  L.line(x, y - d, x + 4.5 * k, y + d);
  L.line(x + 4.5 * k, y + d, x - 4.5 * k, y + d);
}

function scale(L: Lines, x: number, dir: number, ty: number, reach: number, v: number, per: number, minor: number, major: number, k: number, a: number) {
  pen(L, 1.2, k);
  ink(L, GREEN, 0.7 * a);
  L.line(x, ty - reach, x, ty + reach);
  const pp = per * k;
  for (let t = Math.max(0, Math.ceil((v - reach / pp) / minor) * minor); t <= v + reach / pp; t += minor) {
    const y = ty - (t - v) * pp;
    const big = t % major === 0;
    pen(L, 1.2, k);
    ink(L, GREEN, 0.7 * a);
    L.line(x, y, x + dir * (big ? 8 : 4) * k, y);
    if (!big || Math.abs(y - ty) > reach - 6 * k) continue;
    pen(L, 1.4, k);
    ink(L, GREEN, 0.92 * a);
    L.num(t, x + dir * 12 * k, y, 10 * k, -dir);
  }
}

function readout(L: Lines, x: number, y: number, wide: number, v: number, c: Color, k: number, a: number) {
  ink(L, DARK, 0.76 * a);
  L.plate(x, y - 15 * k, wide, 30 * k, 4 * k);
  // On a dark plate nothing needs a dark edge.
  const edge = L.edge;
  L.edge = 0;
  pen(L, 1.3, k);
  ink(L, c, 0.8 * a);
  L.frame(x, y - 15 * k, wide, 30 * k, 2.5 * k);
  pen(L, 2.5, k);
  ink(L, c, a);
  L.num(v, x + wide / 2, y, 19 * k, 0);
  L.edge = edge;
}

/**
 * What a landing is made of, in one place that never moves: the height in the middle and largest, the speed to its left
 * and the sink to its right, each with its unit above and its limit below. Green only when it would pass.
 */
function numbers(L: Lines, s: HudState, cx: number, cy: number, k: number, a: number) {
  const t = s.touch;
  if (t) {
    dim = 1;
    a = t.on;
  }
  const river = s.landing || !!t;
  const kt = t ? t.kt : s.kt;
  const down = t ? t.fpm : -s.fpm;
  const up = !t && down < -25;
  ink(L, DARK, 0.78 * a);
  L.plate(cx + PLATE.x0 * k, cy + PLATE.y0 * k, (PLATE.x1 - PLATE.x0) * k, (PLATE.y1 - PLATE.y0) * k, 8 * k);
  const edge = L.edge;
  L.edge = 0;
  const lx = cx - 107 * k;
  const rx = cx + 107 * k;
  const y = cy + (PLATE.y0 + 33) * k;
  const above = cy + (PLATE.y0 + 11) * k;
  const below = cy + (PLATE.y1 - 9.5) * k;
  pen(L, 1, k);
  ink(L, WHITE, 0.25 * a);
  L.line(cx - 61 * k, cy + (PLATE.y0 + 9) * k, cx - 61 * k, cy + (PLATE.y1 - 9) * k);
  L.line(cx + 61 * k, cy + (PLATE.y0 + 9) * k, cx + 61 * k, cy + (PLATE.y1 - 9) * k);
  pen(L, 4.4, k);
  ink(L, WHITE, a);
  const ft = t ? 0 : s.landing ? s.ra : s.ft > 1000 ? Math.round(s.ft / 10) * 10 : s.ft;
  L.num(ft, cx, cy + (PLATE.y0 + 26) * k, (ft < 999.5 ? 38 : 28) * k, 0);
  // Under 120 is good only where it can be used. Higher up it is a stall about to happen.
  const slow = !t && s.airborne && s.ra > 15 && s.kt < s.stallKt * 1.02;
  pen(L, 3, k);
  ink(L, slow ? RED : river && (t || s.ra < 15) ? (kt < 120 ? GREEN : AMBER) : WHITE, a);
  L.num(shown(kt, 120), lx, y, 22 * k, 0);
  ink(L, !river ? WHITE : up ? AMBER : down < 250 ? GREEN : t || (s.ra < 170 && down > s.want * 1.35) ? AMBER : WHITE, a);
  const sink = shown(Math.abs(down), 250, t ? 1 : 10);
  L.num(sink, rx, y, (sink < 1000 ? 22 : 19) * k, 0);
  pen(L, 1.3, k);
  ink(L, WHITE, 0.9 * a);
  L.text(t ? "TOUCHDOWN" : river ? "FEET TO WATER" : "FEET", cx, below, 7.6 * k, 0);
  L.text("SPEED KNOTS", lx, above, 6.6 * k, 0);
  L.text(up ? "UP FT/MIN" : "DOWN FT/MIN", rx, above, 6.6 * k, 0);
  if (river) {
    ink(L, WHITE, 0.72 * a);
    L.text("UNDER 120", lx, below, 7.2 * k, 0);
    L.text("UNDER 250", rx, below, 7.2 * k, 0);
  }
  L.edge = edge;
}

/** Which way to look for the next hoop when it is out of sight: a chevron at that edge of the picture. */
export function drawWay(L: Lines, cam: Camera, o: Hoop, w: number, h: number, on: number, edge: number) {
  const dx = o.x - cam.x;
  const dy = o.y - cam.y;
  const dz = o.z - cam.z;
  const r = dx * cam.r[0] + dy * cam.r[1] + dz * cam.r[2];
  const u = dx * cam.u[0] + dy * cam.u[1] + dz * cam.u[2];
  const f = dx * cam.f[0] + dy * cam.f[1] + dz * cam.f[2];
  const t = Math.tan(cam.fov / 2);
  if (f > 0 && Math.abs(r / (Math.max(f, 1) * t * cam.aspect)) < 0.86 && Math.abs(u / (Math.max(f, 1) * t)) < 0.95) return;
  const a = Math.atan2(-u, r);
  const k = unit(w, h);
  // As far out as the numbers allow, along the way it lies.
  const q = 1 / Math.max(Math.abs(Math.cos(a)) / (spread(w, k, edge) - 104 * k), Math.abs(Math.sin(a)) / (100 * k));
  const x = w / 2 + Math.cos(a) * q;
  const y = h / 2 + Math.sin(a) * q;
  dim = on;
  L.reach = 1.7 * k;
  pen(L, 3, k);
  ink(L, WHITE);
  for (const g of STEPS)
    for (const d of ENDS) {
      const tx = x - Math.cos(a) * g * k;
      const ty = y - Math.sin(a) * g * k;
      L.line(tx, ty, tx - Math.cos(a + d * 0.7) * 15 * k, ty - Math.sin(a + d * 0.7) * 15 * k);
    }
}

const near = 3;
/** The corners of one box on the glass. */
const g = new Float64Array(8);

/** The part of a line that lies on the free glass between the scales. */
function inside(L: Lines, x0: number, y0: number, x1: number, y1: number, l: number, t: number, r: number, b: number) {
  let u0 = 0;
  let u1 = 1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  for (let i = 0; i < 4; i++) {
    const p = i === 0 ? -dx : i === 1 ? dx : i === 2 ? -dy : dy;
    const d = i === 0 ? x0 - l : i === 1 ? r - x0 : i === 2 ? y0 - t : b - y0;
    if (p === 0) {
      if (d < 0) return;
    } else if (p < 0) u0 = Math.max(u0, d / p);
    else u1 = Math.min(u1, d / p);
  }
  if (u0 < u1) L.line(x0 + dx * u0, y0 + dy * u0, x0 + dx * u1, y0 + dy * u1);
}

/** How strong the next box is, and the ones behind it. */
const FADE = [1, 0.6, 0.36, 0.2] as const;
/** An edge of a box. It goes softly toward the end of the free glass instead of being cut there. */
function edgeOf(L: Lines, x0: number, y0: number, x1: number, y1: number, a: number, l: number, t: number, r: number, b: number, k: number) {
  const m = 34 * k;
  ink(L, GREEN, a);
  inside(L, x0, y0, x1, y1, l + m, t + m, r - m, b - m);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const n = clamp(Math.ceil(Math.sqrt(dx * dx + dy * dy) / (14 * k)), 1, 24);
  for (let i = 0; i < n; i++) {
    const x = x0 + (dx * (i + 0.5)) / n;
    const y = y0 + (dy * (i + 0.5)) / n;
    const e = Math.min(b - y, y - t, x - l, r - x) / m;
    if (e <= 0.03 || e >= 1) continue;
    ink(L, GREEN, a * e);
    L.line(x0 + (dx * i) / n, y0 + (dy * i) / n, x0 + (dx * (i + 1)) / n, y0 + (dy * (i + 1)) / n);
  }
}

/**
 * The real flight's way through the air: it runs through the exact middle of every box. Thin, square and even. The next
 * one is the strongest, and the ones behind it only show where it goes from there.
 */
export function drawHoops(L: Lines, cam: Camera, hoops: readonly Hoop[], from: number, w: number, h: number, on: number, edge = 0) {
  gate.on = false;
  if (on <= 0.01) return;
  const k = unit(w, h);
  L.reach = 1.7 * k;
  dim = on;
  const t = 1 / Math.tan(cam.fov / 2);
  const ax = ((t / cam.aspect) * w) / 2;
  const ay = (t * h) / 2;
  const half = spread(w, k, edge) - 3 * k;
  const l = w / 2 - half;
  const r = w / 2 + half;
  const top = h / 2 - 150 * k;
  const bot = h / 2 + 150 * k;
  const dark = L.edge;
  let drawn = 0;
  for (let i = from; i < hoops.length && drawn < FADE.length; i++) {
    const o = hoops[i];
    const sx = Math.cos(o.heading);
    const sy = -Math.sin(o.heading);
    const dx = o.x - cam.x;
    const dy = o.y - cam.y;
    const dz = o.z - cam.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    let behind = false;
    for (let c = 0; c < 4; c++) {
      const e = c === 0 || c === 3 ? -HOOP_W : HOOP_W;
      const px = dx + sx * e;
      const py = dy + sy * e;
      const pz = Math.max(dz + (c < 2 ? HOOP_H : -HOOP_H), 1.5 - cam.z);
      const z = px * cam.f[0] + py * cam.f[1] + pz * cam.f[2];
      behind ||= z < near;
      g[c * 2] = w / 2 + ((px * cam.r[0] + py * cam.r[1] + pz * cam.r[2]) / z) * ax;
      g[c * 2 + 1] = h / 2 - ((px * cam.u[0] + py * cam.u[1] + pz * cam.u[2]) / z) * ay;
    }
    if (behind) continue;
    // Nearly there it steps back, and the one after it is the next.
    const past = d < 160;
    const first = !past && drawn === 0;
    const a = past ? clamp((d - 60) / 100, 0, 1) * 0.6 : FADE[drawn];
    if (!past) drawn++;
    if (a < 0.02) continue;
    if (first) {
      gate.x0 = Math.min(g[0], g[2], g[4], g[6]);
      gate.x1 = Math.max(g[0], g[2], g[4], g[6]);
      gate.y0 = Math.min(g[1], g[3], g[5], g[7]);
      gate.y1 = Math.max(g[1], g[3], g[5], g[7]);
      gate.on = gate.x1 - gate.x0 < 300 * k;
    }
    L.edge = first || past ? 0.65 : 0.35;
    pen(L, first || past ? 1.7 : 1.1, k);
    for (let c = 0; c < 4; c++) {
      const e = ((c + 1) % 4) * 2;
      edgeOf(L, g[c * 2], g[c * 2 + 1], g[e], g[e + 1], a, l, top, r, bot, k);
    }
  }
  L.edge = dark;
}

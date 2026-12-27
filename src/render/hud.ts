import { clamp, DEG } from "../sim/math.ts";
import type { Camera } from "./camera.ts";
import type { Lines } from "./lines.ts";

/** Everything the instruments show, in the units they show it in. */
export interface HudState {
  kt: number;
  mach: number;
  ft: number;
  /** Height of the lowest part above the water or ground, feet. */
  ra: number;
  fpm: number;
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
  /** Lowest safe speed for this flap setting, knots, 0 to hide. */
  vls: number;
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

const GREEN: [number, number, number] = [0.42, 1, 0.33];
const AMBER: [number, number, number] = [1, 0.76, 0.28];
const WHITE: [number, number, number] = [0.94, 0.97, 1];
const RED: [number, number, number] = [1, 0.36, 0.3];

const at = { x: 0, y: 0 };

export function drawHud(L: Lines, cam: Camera, s: HudState, w: number, h: number, time: number) {
  const k = h / 390;
  const cx = w / 2;
  const cy = h / 2;
  const on = s.on;
  if (on <= 0.01 && !s.touch) return;
  const thin = Math.max(0.55, 0.52 * k);
  const bold = thin * 1.35;
  const ink = (c: [number, number, number], a = 0.92) => L.ink(c[0], c[1], c[2], Math.min(1, a * Math.max(on, s.touch ? 0.05 : 0)));

  // The world-fixed part: horizon and pitch ladder, drawn where they really are.
  const cb = Math.cos(s.bank);
  const sb = Math.sin(s.bank);
  const ladder = (deg: number) => {
    // A point on the ladder straight ahead at this height above the horizon.
    const c = Math.cos(deg * DEG);
    return cam.project(Math.sin(s.heading) * c, Math.cos(s.heading) * c, Math.sin(deg * DEG), at);
  };
  const bar = (deg: number, half: number, gap: number, dash: boolean, label: string) => {
    if (!ladder(deg)) return;
    const x = cx + (at.x * w) / 2;
    const y = cy - (at.y * h) / 2;
    if (Math.abs(y - cy) > h * 0.42) return;
    const p = (u: number) => [x + u * cb, y - u * sb];
    for (const side of [-1, 1]) {
      if (dash) {
        const n = 3;
        const step = (half - gap) / n;
        for (let i = 0; i < n; i++) {
          const a = p(side * (gap + i * step));
          const b = p(side * (gap + (i + 0.62) * step));
          L.line(a[0], a[1], b[0], b[1]);
        }
      } else {
        const a = p(side * gap);
        const b = p(side * half);
        L.line(a[0], a[1], b[0], b[1]);
      }
      if (label) {
        const t = p(side * (half + 13 * k));
        L.text(label, t[0], t[1], 9 * k, 0, cb, -sb);
      }
    }
  };
  L.w = thin;
  ink(GREEN);
  bar(0, 150 * k, 26 * k, false, "");
  const mid = Math.round(s.pitch / DEG / 5) * 5;
  // Close to the water the space under the horizon belongs to the two numbers that decide the landing.
  const low = s.landing && s.ra < 240;
  for (let d = mid - 15; d <= mid + 15; d += 5) if (d && Math.abs(d) <= 60 && !(low && d < 0)) bar(d, 62 * k, 28 * k, true, String(d));

  // Where the nose points: the gull-wing.
  if (cam.project(Math.sin(s.heading) * Math.cos(s.pitch), Math.cos(s.heading) * Math.cos(s.pitch), Math.sin(s.pitch), at)) {
    const x = cx + (at.x * w) / 2;
    const y = cy - (at.y * h) / 2;
    L.w = bold;
    for (const d of [-1, 1]) {
      L.line(x + d * 27 * k, y, x + d * 8 * k, y);
      L.line(x + d * 8 * k, y, x, y + 6 * k);
    }
  }

  // Where the airplane is really going.
  if (s.airborne) {
    const cg = Math.cos(s.gamma);
    if (cam.project(Math.sin(s.track) * cg, Math.cos(s.track) * cg, Math.sin(s.gamma), at)) {
      const x = clamp(cx + (at.x * w) / 2, cx - h * 0.62, cx + h * 0.62);
      const y = clamp(cy - (at.y * h) / 2, h * 0.08, h * 0.9);
      const stall = s.margin < 2.5;
      if (stall) ink(s.margin < 0.8 ? RED : AMBER, Math.sin(time * 26) > -0.2 ? 1 : 0.25);
      L.w = bold;
      const r = 7 * k;
      L.circle(x, y, r, 14);
      L.line(x - r, y, x - r * 2.5, y);
      L.line(x + r, y, x + r * 2.5, y);
      L.line(x, y - r, x, y - r * 1.8);
      if (stall) L.text("STALL", x, y - 26 * k, 11 * k, 0);
      // Low over the water the two numbers that decide everything sit beside the path marker.
      if (s.landing && s.ra < 220) {
        // Speed, sink and height in one row. Each is green only when it would pass as it stands.
        const fade = s.touch ? s.touch.on / Math.max(on, 0.05) : 0.95 * clamp((220 - s.ra) / 40, 0, 1);
        const f = s.touch ? Math.round(s.touch.fpm) : Math.round(Math.max(0, -s.fpm) / 10) * 10;
        const kt = s.touch ? s.touch.kt : s.kt;
        const mx = clamp(x, w * 0.4, w * 0.6);
        const my = y + 27 * k;
        const cell = (dx: number, v: number, name: string, c: [number, number, number]) => {
          ink(c, fade);
          L.w = bold * 1.15;
          L.text(String(v), mx + dx * k, my, 18 * k, 0);
          L.w = thin;
          L.text(name, mx + dx * k, my + 17 * k, 7.5 * k, 0);
        };
        cell(-64, Math.round(kt), "KT", kt < 120 ? GREEN : s.touch ? AMBER : WHITE);
        cell(0, f, "DOWN", f < 250 ? GREEN : AMBER);
        if (!s.touch) cell(64, Math.round(s.ra), "FT", GREEN);
      }
      ink(GREEN);
    }
  }

  // Tapes.
  const reach = h * 0.335;
  // As wide as the original's, or as wide as the levers leave room for.
  const half = Math.min(h * 0.6, cx - s.edge - 53 * k);
  const lx = cx - half;
  const rx = cx + half;
  const ty = cy - h * 0.02;
  const tape = (x: number, dir: number, v: number, per: number, minor: number, major: number, size: number) => {
    L.w = bold;
    L.line(x, ty - reach, x, ty + reach);
    L.line(x, ty - reach, x + dir * 13 * k, ty - reach);
    L.line(x, ty + reach, x + dir * 13 * k, ty + reach);
    L.w = thin;
    const pp = per * k;
    const from = Math.ceil((v - reach / pp) / minor) * minor;
    for (let t = from; t <= v + reach / pp; t += minor) {
      if (t < 0 && dir < 0) continue;
      const y = ty - (t - v) * pp;
      const big = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      L.line(x, y, x + dir * (big ? 8 : 5) * k, y);
      if (big && Math.abs(y - ty + reach) > 8 * k && Math.abs(y - ty - reach) > 8 * k) L.text(String(Math.round(t)), x + dir * 11 * k, y, size * k, -dir);
    }
  };
  const readout = (x: number, dir: number, text: string, wide: number) => {
    L.w = thin;
    const bw = wide * k;
    const bh = 19 * k;
    L.box(dir > 0 ? x + 2 * k : x - 2 * k - bw, ty - bh / 2, bw, bh);
    L.w = bold;
    L.text(text, dir > 0 ? x + 2 * k + bw / 2 : x - 2 * k - bw / 2, ty, 12 * k, 0);
  };
  tape(lx, -1, s.kt, 3.3, 5, 20, 10);
  tape(rx, 1, s.ft, 0.33, 50, 200, 10);
  // Speeds that matter: too slow for these flaps, and the 120 the river asks for.
  const mark = (kt: number, c: [number, number, number]) => {
    const y = ty - (kt - s.kt) * 3.3 * k;
    if (Math.abs(y - ty) > reach) return;
    ink(c);
    L.w = bold;
    L.line(lx + 1 * k, y, lx + 7 * k, y - 4 * k);
    L.line(lx + 1 * k, y, lx + 7 * k, y + 4 * k);
    ink(GREEN);
  };
  if (s.landing && s.ra < 600) mark(120, [1, 1, 1]);
  readout(lx, 1, String(Math.round(s.kt)), 38);
  // Low over the river both heights are the same height.
  const shown = s.landing && s.ra < 220 ? s.ra : s.ft;
  readout(rx, -1, String(Math.round(shown / (shown > 1000 ? 10 : 1)) * (shown > 1000 ? 10 : 1)), 47);
  L.w = thin;
  L.text(s.mach.toFixed(2), lx - 12 * k, ty + reach + 11 * k, 9 * k, 0);
  const f = Math.round(s.fpm / 10) * 10;
  L.text(String(f), rx + 14 * k, ty + reach + 11 * k, 9 * k, 0);

  // Half a compass, sunk into the bottom edge.
  const R = 50 * k;
  const py = h + 4 * k;
  L.w = thin;
  for (let d = 0; d < 360; d += 10) {
    let a = d * DEG - s.heading;
    a = Math.atan2(Math.sin(a), Math.cos(a));
    if (Math.abs(a) > 1.45) continue;
    const big = d % 30 === 0;
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    const r1 = R * (big ? 0.84 : 0.91);
    L.line(cx + sa * R, py - ca * R, cx + sa * r1, py - ca * r1);
    if (big) L.text(String(d / 10), cx + sa * R * 0.7, py - ca * R * 0.7, 7.5 * k, 0, ca, sa);
  }
  L.line(cx, py - R - 1 * k, cx - 4 * k, py - R - 7 * k);
  L.line(cx - 4 * k, py - R - 7 * k, cx + 4 * k, py - R - 7 * k);
  L.line(cx + 4 * k, py - R - 7 * k, cx, py - R - 1 * k);
  if (s.to !== null) {
    const a = s.to - s.heading;
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    const tip = R * 0.56;
    L.w = bold;
    L.line(cx - sa * 4 * k, py - 8 * k + ca * 4 * k, cx + sa * tip, py - 8 * k - ca * tip);
    for (const d of [-1, 1]) {
      const b = a + Math.PI + d * 0.42;
      L.line(cx + sa * tip, py - 8 * k - ca * tip, cx + sa * tip + Math.sin(b) * 8 * k, py - 8 * k - ca * tip - Math.cos(b) * 8 * k);
    }
  }
}

/** Which way to look for the next hoop when it is out of sight: a chevron at that edge of the picture. */
export function drawWay(L: Lines, cam: Camera, o: Hoop, w: number, h: number, on: number, edge: number) {
  const [dx, dy, dz] = [o.x - cam.x, o.y - cam.y, o.z - cam.z];
  const r = dx * cam.r[0] + dy * cam.r[1] + dz * cam.r[2];
  const u = dx * cam.u[0] + dy * cam.u[1] + dz * cam.u[2];
  const f = dx * cam.f[0] + dy * cam.f[1] + dz * cam.f[2];
  const t = Math.tan(cam.fov / 2);
  const [sx, sy] = [r / (Math.max(f, 1) * t * cam.aspect), u / (Math.max(f, 1) * t)];
  if (f > 0 && Math.abs(sx) < 0.86 && Math.abs(sy) < 0.95) return;
  const a = Math.atan2(-u, r);
  const k = h / 390;
  // As far out as the scales allow, along the way it lies.
  const [X, Y] = [Math.min(h * 0.6, w / 2 - edge - 53 * k) - 62 * k, h * 0.33];
  const q = 1 / Math.max(Math.abs(Math.cos(a)) / X, Math.abs(Math.sin(a)) / Y);
  const [x, y] = [w / 2 + Math.cos(a) * q, h / 2 + Math.sin(a) * q];
  L.w = 1.5 * k;
  L.ink(GREEN[0], GREEN[1], GREEN[2], 0.95 * on);
  for (const g of [0, 9 * k])
    for (const d of [-1, 1]) L.line(x - Math.cos(a) * g, y - Math.sin(a) * g, x - Math.cos(a) * g - Math.cos(a + d * 0.7) * 16 * k, y - Math.sin(a) * g - Math.sin(a + d * 0.7) * 16 * k);
}

const near = 3;
/** The real flight's way through the air, as nested rectangles. */
export function drawHoops(L: Lines, cam: Camera, hoops: readonly Hoop[], from: number, w: number, h: number, on: number) {
  if (on <= 0.01) return;
  const t = 1 / Math.tan(cam.fov / 2);
  const ax = ((t / cam.aspect) * w) / 2;
  const ay = (t * h) / 2;
  const v = new Float64Array(12);
  let drawn = 0;
  for (let i = from; i < hoops.length && drawn < 7; i++) {
    const o = hoops[i];
    const sx = Math.cos(o.heading);
    const sy = -Math.sin(o.heading);
    const dx = o.x - cam.x;
    const dy = o.y - cam.y;
    const dz = o.z - cam.z;
    const d = Math.hypot(dx, dy, dz);
    drawn++;
    const fade = clamp((d - 25) / 90, 0, 1) * (1.06 - drawn * 0.13);
    L.w = clamp(((2.2 * h) / 390) * (260 / Math.max(d, 200)) + 0.45, 0.55, 1.5 * (h / 390) + 0.3);
    L.ink(GREEN[0], GREEN[1], GREEN[2], 0.8 * fade * on);
    for (let c = 0; c < 4; c++) {
      const e = c === 0 || c === 3 ? -HOOP_W : HOOP_W;
      const u = c < 2 ? HOOP_H : -HOOP_H;
      const px = dx + sx * e;
      const py = dy + sy * e;
      const pz = Math.max(dz + u, 1.5 - cam.z);
      v[c * 3] = px * cam.r[0] + py * cam.r[1] + pz * cam.r[2];
      v[c * 3 + 1] = px * cam.u[0] + py * cam.u[1] + pz * cam.u[2];
      v[c * 3 + 2] = px * cam.f[0] + py * cam.f[1] + pz * cam.f[2];
    }
    for (let c = 0; c < 4; c++) {
      const a = c * 3;
      const b = ((c + 1) % 4) * 3;
      let [x0, y0, z0, x1, y1, z1] = [v[a], v[a + 1], v[a + 2], v[b], v[b + 1], v[b + 2]];
      if (z0 < near && z1 < near) continue;
      if (z0 < near) {
        const q = (near - z0) / (z1 - z0);
        x0 += (x1 - x0) * q;
        y0 += (y1 - y0) * q;
        z0 = near;
      } else if (z1 < near) {
        const q = (near - z1) / (z0 - z1);
        x1 += (x0 - x1) * q;
        y1 += (y0 - y1) * q;
        z1 = near;
      }
      L.line(w / 2 + (x0 / z0) * ax, h / 2 - (y0 / z0) * ay, w / 2 + (x1 / z1) * ax, h / 2 - (y1 / z1) * ay);
    }
  }
}

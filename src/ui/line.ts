import { FT } from "../sim/math.ts";
import { FIXES, STRIKE_S, TOTAL_S } from "../story/track.ts";
import type { Medal } from "../game/challenges.ts";
import { el } from "./dom.ts";

/** The real flight as one line, height over the way flown. The home screen picks a start on it, a crash ends on it. */
export const TOP_FT = 3100;
export type Track = readonly (readonly [s: number, ft: number])[];
const REAL: Track = FIXES.map((q) => [q.s, q.z / FT] as const);
/** Where the shorter starts sit on it, meters. */
export const AT = { runway: 0, birds: STRIKE_S, river: 24_900 } as const;
export const height = (s: number) => {
  let i = 1;
  while (i < REAL.length - 1 && REAL[i][0] < s) i++;
  const [a, b] = [REAL[i - 1], REAL[i]];
  return a[1] + ((b[1] - a[1]) * Math.min(Math.max((s - a[0]) / Math.max(b[0] - a[0], 1), 0), 1));
};

export const svg = (w: number, h: number, cls: string, inner: string) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", `0 0 ${w} ${h}`);
  s.setAttribute("class", cls);
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = inner;
  return s;
};
const path = (t: Track, X: (s: number) => number, Y: (ft: number) => number) => t.map(([s, ft], i) => `${i ? "L" : "M"}${X(s).toFixed(1)} ${Y(ft).toFixed(1)}`).join("");

/** The whole flight, small, in a box that stretches: the part this start flies is bright. */
export function partLine(start: keyof typeof AT) {
  const from = AT[start];
  const X = (s: number) => (s / TOTAL_S) * 100;
  const Y = (ft: number) => 30 - (ft / TOP_FT) * 28;
  const rest: Track = [[from, height(from)], ...REAL.filter((q) => q[0] > from)];
  const s = svg(100, 30, "partline", `<path class="water" d="M0 30H100"/><path class="all" d="${path(REAL, X, Y)}"/><path class="part" d="${path(rest, X, Y)}"/>`);
  s.setAttribute("preserveAspectRatio", "none");
  const dot = el("i");
  dot.style.left = `${X(from)}%`;
  dot.style.top = `${(Y(height(from)) / 30) * 100}%`;
  return el("div", "part", s, dot);
}
/** How far this one got, on the same line. */
export function crashLine(t: Track, ended: string) {
  const [w, h] = [780, 128];
  const X = (s: number) => 8 + Math.min(s / TOTAL_S, 1.04) * (w - 48);
  const Y = (ft: number) => h - 16 - (Math.min(ft, TOP_FT * 1.15) / TOP_FT) * (h - 44);
  const z = t[t.length - 1] ?? [0, 0];
  const [x, y] = [X(z[0]), Y(z[1])];
  const right = x > w - 170;
  return svg(w, h, "crashline", `<path class="water" d="M8 ${h - 15}H${w}"/><path class="theirs" d="${path(REAL, X, Y)}"/><path class="mine" d="${path(t, X, Y)}"/><circle cx="${x}" cy="${y}" r="7"/><text x="${right ? x - 14 : x + 14}" y="${Math.min(y - 8, h - 24)}" text-anchor="${right ? "end" : "start"}">${ended}</text>`);
}

/** The last mile and a half from the side: this landing and the real one. */
const SPAN = 2600;
const HIGH = 400;
export function lastMile(tail: readonly (readonly number[])[]): { mine: Track; real: Track } {
  const end = tail.length ? tail[tail.length - 1][0] : 0;
  const last = REAL[REAL.length - 1][0];
  return {
    mine: tail.filter((q) => q[0] > end - SPAN && q[1] < HIGH * 1.08).map((q) => [q[0] - end, q[1]] as const),
    real: REAL.filter((q) => q[0] > last - SPAN).map((q) => [q[0] - last, q[1]] as const),
  };
}
export function milePaths(tail: readonly (readonly number[])[], w: number, h: number) {
  const { mine, real } = lastMile(tail);
  const X = (s: number) => w + (s / SPAN) * w;
  const Y = (ft: number) => h - (Math.max(ft, 0) / HIGH) * h;
  // Each line says whose it is: the upper one from above, the lower one from below, where neither runs through the words.
  const x = Math.max(w * 0.3, mine.length ? X(mine[0][0]) + 8 : 0);
  const y = (t: Track) => {
    const i = t.findIndex((q) => X(q[0]) >= x);
    return i < 0 ? h : Y(t[i][1]);
  };
  const [you, them] = [y(mine), y(real)];
  // Close over the water there is no room below a line.
  const under = (v: number, size: number) => v + size * 1.25 < h;
  return { mine: path(mine, X, Y), real: path(real, X, Y), x, you, them, up: you < them, under };
}
export function mileView(tail: readonly (readonly number[])[]) {
  const [w, h] = [330, 58];
  const m = milePaths(tail, w - 4, h - 8);
  const tag = (cls: string, t: string, y: number, up: boolean) => `<text class="${cls}" x="${m.x + (up ? 6 : -6)}" y="${up || !m.under(y, 13) ? y - 5 : y + 15}" text-anchor="${up ? "start" : "end"}">${t}</text>`;
  const s = svg(w, h + 14, "mileview", `<g transform="translate(2 13)"><path class="water" d="M0 ${h - 7}H${w - 4}"/><path class="theirs" d="${m.real}"/><path class="mine" d="${m.mine}"/>${tag("you", "you", m.you, m.up)}${tag("", "the real one", m.them, !m.up)}</g>`);
  s.setAttribute("aria-hidden", "false");
  s.setAttribute("role", "img");
  s.setAttribute("aria-label", "Height over the last mile and a half: this landing and the real one");
  return s;
}

/** With its letter, so nobody has to tell the colors apart. */
export function disc(m: Medal, big = false) {
  const e = el("i", `medal ${m ?? "none"}${big ? " huge" : ""}`, m ? m[0].toUpperCase() : "");
  e.setAttribute("role", "img");
  e.setAttribute("aria-label", m ?? "no medal yet");
  return e;
}
export const medalOf = (points: number): Medal => (points >= 95 ? "gold" : points >= 70 ? "silver" : points >= 40 ? "bronze" : null);

import { forget, load, save } from "../ui/dom.ts";
import type { Rank } from "./score.ts";
import type { Start } from "./flight.ts";

export interface Settings {
  /** How to steer. "auto" is tilt on a phone and the mouse on a computer. */
  steer: "auto" | "tilt" | "touch" | "mouse" | "keys";
  /** Degrees of tilt for full stick. */
  tilt: number;
  law: "classic" | "airbus";
  hoops: boolean;
  captions: boolean;
  radio: number;
  world: number;
  callouts: boolean;
  /** Chimes, the stall voice and the ground warnings, as on the recorder. */
  warnings: boolean;
  haptics: boolean;
  /** Picture: 0 lets the game decide, otherwise a share of full sharpness. */
  sharp: number;
  start: Start;
  /** Trim, speed brake and brakes on the glass as well. */
  allLevers: boolean;
  /** Has taken off once and tidied up, so nobody explains it again. */
  tookOff: boolean;
}
export const DEFAULTS: Settings = { steer: "auto", tilt: 26, law: "classic", hoops: true, captions: true, radio: 1, world: 0.8, callouts: true, warnings: true, haptics: true, sharp: 0, start: "birds", allLevers: false, tookOff: false };
export const readSettings = (): Settings => ({ ...DEFAULTS, ...load<Partial<Settings>>("settings", {}) });
export const writeSettings = (s: Settings) => save("settings", s);

export interface Best {
  points: number;
  kt: number;
  fpm: number;
}
export interface Record_ {
  tries: number;
  best: Best | null;
  /** SAFE or better, in a row: now and ever. */
  row: number;
  longest: number;
  counts: Partial<Record<Rank, number>>;
}
export type Book = Record<string, Record_>;
/** What a try did to the book: the page after it, whether it is the best, and what was there before. */
export interface Entry {
  r: Record_;
  best: boolean;
  had: Best | null;
  ran: number;
}
const blank = (): Record_ => ({ tries: 0, best: null, row: 0, longest: 0, counts: {} });
/** Scores are kept apart for each start and each set of controls. */
export const page = (start: Start, law: Settings["law"]) => `${start}.${law}`;
export const readBook = (): Book => load<Book>("book", {});
export function enter(book: Book, key: string, rank: Rank, b: Best | null): Entry {
  const r = (book[key] ??= blank());
  const had = r.best;
  const ran = r.row;
  r.tries++;
  r.counts[rank] = (r.counts[rank] ?? 0) + 1;
  const ok = rank === "safe" || rank === "good" || rank === "perfect";
  r.row = ok ? r.row + 1 : 0;
  r.longest = Math.max(r.longest, r.row);
  const best = !!b && (!r.best || b.points > r.best.points || (b.points === r.best.points && b.fpm < r.best.fpm));
  if (best) r.best = b;
  save("book", book);
  return { r, best, had, ran };
}
export const eraseBook = () => (forget("book"), forget("medals"), forget("asked"));

/** The best number in each challenge. Today's landing has a day as well, and is forgotten with it. */
export type Medals = Record<string, { value: number; tries: number; day?: string }>;
export const dayOf = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
export function readMedals(): Medals {
  const m = load<Medals>("medals", {});
  if (m.today && m.today.day !== dayOf(new Date())) delete m.today;
  return m;
}
/** True when it beat what was there. */
export function win(m: Medals, id: string, value: number | null, more: boolean): boolean {
  const o = (m[id] ??= { value: more ? -1 : 1e9, tries: 0 });
  o.tries++;
  if (id === "today") o.day = dayOf(new Date());
  const best = value !== null && (more ? value > o.value : value < o.value);
  if (best) o.value = value;
  save("medals", m);
  return best;
}

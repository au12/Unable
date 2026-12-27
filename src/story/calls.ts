import { CALLS_RAW } from "./calls-data.ts";

export interface Call {
  id: string;
  who: string;
  /** What is said, for the captions. */
  cap: string;
  /** Where the clip starts in radio.mp3 and how long it runs, seconds. */
  at: number;
  dur: number;
  /** When it was really said, seconds after the thrust levers went forward at 15:24:57. */
  t: number;
}

export const CALLS: readonly Call[] = CALLS_RAW.map(([id, who, cap, at, dur, t]) => ({ id, who, cap, at, dur, t }));
export const CALL = Object.fromEntries(CALLS.map((c) => [c.id, c])) as Record<string, Call>;
/** The flight's own voice: it stops when the airplane does. */
export const OWN = "Cactus 1549";

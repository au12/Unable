import type { Moment } from "./radio.ts";

/**
 * What the crew said to each other, from the NTSB's transcript of the cockpit recorder. That
 * recording was never released, so these are words on the screen and never a voice. They follow the
 * same rule as the radio: on the story clock, and never before the thing they are about. The tape
 * comes first: a line waits for a silence long enough to read it in, and is left out if none comes.
 */
export interface Word {
  who: "Captain" | "First officer";
  text: string;
  /** When it was said, seconds after thrust set (15:24:57). */
  t: number;
  /** True only while it would be true. */
  when: (m: Now) => boolean;
  /** Seconds it may come late before it is left out. Event lines wait for their moment, however long it takes. */
  late?: number;
  /** Said at once after this one. */
  reply?: Pick<Word, "who" | "text" | "firm">;
  /** Stays on the screen to its end, even if somebody starts to talk. */
  firm?: boolean;
}
export interface Now extends Moment {
  kt: number;
  flaps: number;
  gearDown: boolean;
  /** Seconds until the birds, once they are certain. */
  birdsIn: number | null;
  /** Somebody is talking on the radio, and seconds until somebody will. */
  onAir: boolean;
  free: number;
}

export const WORDS: readonly Word[] = [
  { who: "Captain", text: "V one. Rotate.", t: 36, when: (m) => !m.airborne && m.kt > 137, late: 1e9 },
  { who: "First officer", text: "Gear up, please.", t: 42, when: (m) => m.airborne && m.alt > 60 && m.climb > 8 && m.gearDown && !m.struck, late: 1e9 },
  { who: "Captain", text: "Uh, what a view of the Hudson today.", t: 100, when: (m) => !m.struck && m.alt > 1200 && m.birdsIn === null },
  { who: "First officer", text: "Flaps up, please. After takeoff checklist.", t: 115, when: (m) => !m.struck && m.flaps > 0 && m.birdsIn === null && m.kt > 185 },
  { who: "Captain", text: "Birds.", t: 133.4, when: (m) => m.birdsIn !== null && m.birdsIn < 1.1, late: 1e9, firm: true },
  { who: "Captain", text: "We got one rol... both of 'em rolling back.", t: 138, when: (m) => m.struck },
  { who: "Captain", text: "I'm starting the APU.", t: 144.3, when: (m) => m.struck },
  { who: "Captain", text: "My aircraft.", t: 146.2, when: (m) => m.struck },
  { who: "First officer", text: "Your aircraft.", t: 147.6, when: (m) => m.struck },
  { who: "Captain", text: "The left one's coming back up a little bit.", t: 208, when: (m) => m.struck },
  { who: "Captain", text: "This is the captain. Brace for impact.", t: 254, when: (m) => m.struck && !m.returning && m.alt < 1800, late: 25 },
  { who: "Captain", text: "Okay, let's go, put the flaps out. Put the flaps out.", t: 288.4, when: (m) => m.struck && m.flaps < 2 && m.alt < 420 && m.committed, late: 60 },
  // The controller starts to talk a second later. Two seconds of his caption wait for this.
  { who: "Captain", text: "Got any ideas?", t: 324, when: (m) => m.struck && m.committed && m.alt < 420 && m.alt > 90, late: 12, firm: true, reply: { who: "First officer", text: "Actually not.", firm: true } },
];

type Line = Pick<Word, "who" | "text" | "firm" | "reply">;
/** How long a line stays, seconds. */
const time = (w: Line) => 1.0 + w.text.length * 0.052;

export class Cockpit {
  /** What is on the screen now, or null. */
  now: Line | null = null;
  readonly said: { text: string; clock: number }[] = [];
  private i = 0;
  private left = 0;
  private quiet = 9;

  begin(clock: number) {
    this.now = null;
    this.left = 0;
    this.quiet = 9;
    this.said.length = 0;
    this.i = 0;
    while (this.i < WORDS.length && WORDS[this.i].t < clock) this.i++;
  }

  /** Once a frame. Returns true when the words changed. */
  update(m: Now, clock: number, ended: boolean, dt: number): boolean {
    if (this.now) {
      this.left -= dt;
      if (this.left > 0 && !ended) return false;
      const { reply } = this.now;
      if (reply && !ended) return this.show(reply, clock);
      this.now = null;
      this.quiet = 0;
      return true;
    }
    this.quiet += dt;
    if (ended || this.quiet < 0.25 || m.onAir) return false;
    // Before the birds the clock is this flight's own; afterward it is the story's.
    for (let k = this.i; k < WORDS.length; k++) {
      const w = WORDS[k];
      const event = w.late === 1e9;
      if (!event && clock < w.t) break;
      if (!event && clock > w.t + (w.late ?? 4)) {
        if (k === this.i) this.i++;
        continue;
      }
      if (!w.when(m)) continue;
      // In order, and only with room for it.
      if (!event && m.free < (w.firm ? 0.8 : time(w) * 0.85)) break;
      this.i = k + 1;
      return this.show(w, clock);
    }
    return false;
  }

  private show(w: Line, clock: number) {
    this.now = w;
    this.left = time(w);
    this.said.push({ text: w.text, clock });
    return true;
  }
}

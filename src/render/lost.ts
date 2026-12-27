import { load, save } from "../ui/dom.ts";

/**
 * A phone can take the picture away: memory ran short, the driver tripped, the app was out of sight too long. The page
 * then starts again. When it keeps happening, doing the same once more won't help: the third start draws simpler, and
 * after the fourth loss somebody is asked instead of starting forever.
 */
const FEW = 5 * 60_000;

export const lost = {
  /** How often in the last five minutes. */
  get times(): number {
    const l = load<{ n: number; t: number }>("lost", { n: 0, t: 0 });
    return Date.now() - l.t < FEW ? l.n : 0;
  },
  get simpler() {
    return this.times >= 2;
  },
  get enough() {
    return this.times >= 4;
  },
  again() {
    save("lost", { n: this.times + 1, t: Date.now() });
  },
  /** Somebody wants another try. It gets the simple picture and two more chances. */
  asked() {
    save("lost", { n: 2, t: Date.now() });
  },
  /** Somebody wants the full picture back. */
  forget() {
    save("lost", { n: 0, t: 0 });
  },
};

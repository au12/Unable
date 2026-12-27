import type { Way } from "../input/input.ts";
import { FT, KT } from "../sim/math.ts";
import type { Flight } from "./flight.ts";

/** What to say now. Words between bars are amber, "" is nothing. */
export interface Say {
  text: string;
  /** The lever it talks about, and the notch to stop at: flaps 0 to 4, thrust 1. */
  lever?: "thrust" | "flaps" | "gear" | "brakes";
  notch?: number;
  /** How much of a wait is over, 0 to 1. */
  fill?: number;
  urgent?: boolean;
}

/** Who is flying, and with what in their hands. */
export interface Learner {
  touch: boolean;
  way: Way;
  /** Has taken off once with everything put away again. */
  tookOff: boolean;
  /** Has landed it. Then there is nothing left to say. */
  passed: boolean;
}

/** The recorder's clock when the captain asks for the flaps, a quarter of a minute before the birds. */
const FLAPS_UP = 115;

/**
 * One line at a time for somebody who has never done it, words between bars set apart. Each goes when it is done, and
 * the story only goes forward: neither the flaps' balloon nor a gust of two knots turns it back. tools/people.ts lets a
 * crowd of modeled beginners fly by nothing else.
 */
export class Hints {
  /** The takeoff is behind them, wheels and flaps are in. */
  tookOff = false;
  private rolled = false;
  private toOne = false;
  private toNone = false;
  private stalling = 0;
  private low = false;
  private slow = false;
  private fast = false;
  private held = false;
  private up = false;

  say(f: Flight, who: Learner): Say {
    return { text: this.line(f, who) };
  }

  private line(f: Flight, who: Learner): string {
    const { a } = f;
    if (f.ending || a.touchdown || (f.struck ? who.passed : who.tookOff || f.start !== "runway")) return "";
    // The voice and the glass say STALL, but not what to do. Not in the last feet, where slow is what it takes.
    if (a.airborne && !a.onGround && a.margin < 2.2 && a.ra > 130 * FT) this.stalling = f.t + 1.2;
    if (f.t < this.stalling && a.ra > 100 * FT) return "Stalling. Ease the nose |down| a little";
    return f.struck ? this.glide(f, who) : this.climb(f, who);
  }

  private climb(f: Flight, who: Learner): string {
    const { a, c } = f;
    const { touch, way } = who;
    const kt = a.cas / KT;
    if (a.z > 230) {
      if (c.gearDown) return touch ? "Tap |GEAR|" : "|G| for gear up";
      // Left out they cost the height that the bridge asks for. All at once, and too early, she stalls.
      if (c.flaps > 1) return (this.toOne ||= kt > 165) ? (touch ? "Slide |FLAP| up to |1|" : "Press |V| until the flaps say |1|") : "";
      if (c.flaps > 0) return (this.toNone ||= kt > 200 || (kt > 190 && f.radio.clock > FLAPS_UP)) ? (touch ? "Slide |FLAP| all the way up" : "Press |V| for flaps up") : "";
      this.tookOff = true;
      return "";
    }
    if (a.gs < 2 && c.flaps === 0) return touch ? "Slide |FLAP| down one or two notches" : "Press |F| for flaps, once or twice";
    if (c.throttle < 0.9 && a.gs < 45) return touch ? "Slide |THROT| all the way up" : "Hold |+| for full throttle";
    if (c.brakes) return touch ? "Tap |BRAKES| to let go" : "Press |B| to let go of the brakes";
    if (a.onGround && !(this.rolled ||= a.cas > 68)) return "Wait for |140| knots";
    if (a.onGround) return way === "tilt" ? "Pull the top of the phone |toward you|, gently" : way === "mouse" ? "|Pull back|, gently" : "|Pull|, gently";
    if (c.gearDown) return touch ? "Tap |GEAR|, then follow the hoops" : "|G| for gear up, then follow the hoops";
    return "Follow the hoops. They are the |real| flight path.";
  }

  private glide(f: Flight, who: Learner): string {
    const { a, c } = f;
    const ft = a.ra / FT;
    const kt = a.cas / KT;
    if (f.start !== "river" && f.since > 1 && f.since < 9) return "Both engines are out. Nose down, hold |200| knots";
    if (f.start !== "river" && f.since >= 9 && f.since < 20) return "Turn |left| with the hoops, to the river";
    if (!f.committed) return "";
    if (ft < 340) this.low = true;
    if (!this.low) return f.start === "river" && f.t > 1.2 && f.t < 8 ? "Keep the circle on the |river|" : "";
    if (kt < 152) this.slow = true;
    if (ft < 25) {
      this.held = true;
      if (a.alpha > 0.17) this.up = true;
    } else if (ft > 50) this.held = this.up = false;
    // From here the nose comes up, and the numbers sink to where this line stands. They matter more.
    if (this.held) return this.up ? "" : "Hold it here. Ease back until under |120|";
    if (ft < 130) {
      if (kt > 165 && !this.slow) this.fast = true;
      return this.fast && !this.slow ? "Too fast. Hold this height until |150| knots" : "Level off. Be level by |15| feet";
    }
    if (c.flaps < 2) return who.touch ? "Slide |FLAP| down to |3|" : "Press |F| until the flaps say |3|";
    // Both halves, or it does harm: somebody who comes down flat and is told only to wait runs out of river.
    return this.slow ? "Now |down|, while you have the speed" : "Stay up here until |150| knots";
  }
}

import type { Way } from "../input/input.ts";
import { clamp, DEG, FT, KT, wrapPi } from "../sim/math.ts";
import { atDistance } from "../story/track.ts";
import { GWB } from "../world/bridge.ts";
import { CUE_FROM, lies, want } from "./cue.ts";
import { riverX, type Flight } from "./flight.ts";

type Lever = "thrust" | "flaps" | "gear" | "brakes";
/** What to say now. Words between bars are amber, "" is nothing. Always the same object: read it, don't keep it. */
export interface Say {
  text: string;
  /** The lever it talks about, and the notch to stop at: flaps 0 to 4, thrust 1. */
  lever?: Lever;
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
  /** Has landed it. Then only the warnings are left. */
  passed: boolean;
  /** Has the hoops on the glass. */
  hoops: boolean;
}

/** The recorder's clock when the first officer asks for the flaps, a quarter of a minute before the birds. */
const FLAPS_UP = 115;
/** Somebody who comes down the river faster than this has too long to wait at ten feet. He waits higher up, until 150. */
const FAST = 172;
const DOWN_AT = 150;

/** How far to turn for the middle of the river a mile and a half on, radians, right positive. */
export const riverTurn = (a: Flight["a"]) => wrapPi(Math.atan2(riverX(a.y - 2500) - a.x, -2500) - a.track);

/** How far to turn for the hoops ahead. */
const hoopTurn = (f: Flight) => {
  const o = atDistance(f.route.s + 600);
  return wrapPi(Math.atan2(o.x - f.a.x, o.y - f.a.y) - f.a.track);
};
/** After the birds, high up, inside the hoops and going their way. Then they know better than anybody how to get to the river. */
const inHoops = (f: Flight) => !f.challenge && f.start !== "river" && f.a.ra > 500 * FT && Math.abs(f.route.off) < 150 && Math.abs(hoopTurn(f)) < 35 * DEG;
/** Where the arrow points after the birds: along the hoops for somebody who is in them, else to the river. */
export const wayTurn = (f: Flight, hoops: boolean) => (hoops && inHoops(f) ? hoopTurn(f) : riverTurn(f.a));

/**
 * One line at a time, and only while it is true. First what kills: the stall, the wings, the river, the sink. Then the
 * next step of the story, for somebody who has not done it yet. tools/people.ts lets a crowd of modeled beginners fly
 * by nothing else.
 */
export class Hints {
  /** The takeoff is behind them, wheels and flaps are in. */
  tookOff = false;
  private readonly now: Say = { text: "" };
  /** What wants to be said, and since when. */
  private text = "";
  private at = 0;
  /** Knots a second, smoothed. */
  private trend = 0;
  private was = 0;
  private guided = false;
  /** Until then the speed, or the nose, is already on its way to where it should be. */
  private mending = -1;
  private lever: Lever | undefined;
  private notch: number | undefined;
  private fill: number | undefined;
  private urgent = false;
  private wants = "";
  private since = 0;
  // What is going on, each with a way out that is a little further than the way in.
  private stall = false;
  private slowLow = false;
  private bank = 0;
  private off = 0;
  private sink = false;
  // How far the story has come.
  private rolled = false;
  private hooped = false;
  private lostAt = -99;
  private toOne = false;
  private toNone = false;
  private slow = false;
  private fast = false;
  private settled = false;
  private followed = 0;
  private landing = false;
  private flapped = false;
  private marked = false;
  private climbing = 0;
  private hanging = 0;
  private nose = false;
  private t = 0;

  say(f: Flight, who: Learner): Say {
    const dt = clamp(f.t - this.t, 0, 0.1);
    this.t = f.t;
    this.text = "";
    this.lever = this.notch = this.fill = undefined;
    this.urgent = false;
    const kt = f.a.cas / KT;
    if (dt > 0) this.trend += (clamp((kt - this.was) / dt, -9, 9) - this.trend) * Math.min(1, dt / 0.6);
    this.was = kt;
    this.guided = who.hoops && f.struck && inHoops(f);
    if (!f.ending && !f.a.touchdown && !f.over) this.pick(f, who, dt);
    if (this.text !== this.wants) {
      this.wants = this.text;
      this.since = f.t;
    }
    const { now } = this;
    // A breath before anything new, so nothing flickers. What has stopped being true goes at once.
    const old = now.text;
    now.text = this.urgent || f.t - this.since >= 0.3 || this.text === old ? this.text : "";
    // Nor does it flash up for a frame: what was said can be read, unless a lever has just done it.
    if (!now.text && old && !now.lever && f.t - this.at < 0.8 && !f.ending && !f.a.touchdown && !f.over) {
      now.text = old;
      return now;
    }
    if (now.text !== old) this.at = f.t;
    now.lever = now.text ? this.lever : undefined;
    now.notch = now.text ? this.notch : undefined;
    now.fill = now.text ? this.fill : undefined;
    now.urgent = this.urgent;
    return now;
  }

  private put(text: string, fill?: number, lever?: Lever, notch?: number): true {
    this.text = text;
    this.fill = fill === undefined ? undefined : clamp(fill, 0, 1);
    this.lever = lever;
    this.notch = notch;
    return true;
  }

  private pick(f: Flight, who: Learner, dt: number) {
    const { challenge } = f;
    if (this.stalling(f)) return;
    if (challenge && f.t < 3) return this.put(challenge.rule);
    if (challenge?.lock?.bare) return;
    if (this.danger(f, who)) return;
    if (challenge?.counts) return;
    if (!f.struck) return (who.tookOff && !this.tookOff) || f.start !== "runway" ? undefined : this.climb(f, who);
    if (who.passed || f.returning) return;
    if (f.start === "river" || (f.committed && f.a.ra < (this.landing ? 650 : 500) * FT)) {
      this.landing = true;
      this.land(f, who, dt);
    } else this.glide(f);
  }

  private stalling(f: Flight): boolean {
    const { a } = f;
    const ft = a.ra / FT;
    const up = a.airborne && !a.onGround;
    this.stall = up && ft > 130 && a.margin < (this.stall ? 3.5 : 2.2);
    this.slowLow = up && ft > 30 && ft <= 130 && a.margin < (this.slowLow ? 2.5 : 1.5);
    if (!this.stall && !this.slowLow) return false;
    this.urgent = true;
    return this.put(this.stall ? "Stalling. Nose |down| a little" : "Too slow. |Ease| off");
  }

  private danger(f: Flight, who: Learner): boolean {
    const { a } = f;
    const ft = a.ra / FT;
    if (!a.airborne || a.onGround) return false;
    const fpm = (-a.vs / FT) * 60;
    // Low down the sink kills first, then the wings.
    if (ft < CUE_FROM && this.sinking(f, ft, fpm)) return true;
    // Still clean this low: nothing else will slow her down in time.
    if (f.struck && f.committed && !f.challenge && !who.passed && f.c.flaps < 2 && ft > CUE_FROM && ft < 450 && a.cas < 210 * KT) return this.askFlaps(who);
    const deg = a.phi / DEG;
    this.bank = ft < 200 && Math.abs(deg) > (this.bank ? 4 : 10) ? Math.sign(deg) : 0;
    // Somebody who is rolling out of it already needs no word.
    if (this.bank && f.struck && a.p * this.bank > -3 * DEG) return this.put(this.bank > 0 ? "Right wing low. |Level| it" : "Left wing low. |Level| it");
    if (ft < 30) return false;

    // Land under the place six seconds from here. The side is the one the middle of the river is really on.
    if (f.struck && !this.guided && !f.returning && ft < 1500 && (f.committed || ft < 900) && !f.wetAt(a.x + a.ve * 6, a.y + a.vn * 6)) {
      const y = a.y + (Math.cos(a.track) < 0 ? -1300 : 1300);
      const turn = wrapPi(Math.atan2(riverX(y) - a.x, y - a.y) - a.track);
      // Nearly dead ahead there is no side: the one that was said stays.
      if (!this.off || Math.abs(turn) > 4 * DEG) this.off = Math.sign(turn) || 1;
      if (a.phi * this.off < 15 * DEG && (ft < 500 || Math.abs(turn) > 6 * DEG)) return this.put(this.off > 0 ? "Turn |right|, back to the river" : "Turn |left|, back to the river");
    } else this.off = 0;

    return ft >= CUE_FROM && this.sinking(f, ft, fpm);
  }

  private sinking(f: Flight, ft: number, fpm: number): boolean {
    const { a } = f;
    const k = this.sink ? 0.8 : 1;
    if (ft > CUE_FROM) this.sink = fpm > 3500 * k || (fpm > 500 && (ft / fpm) * 60 < 8 / k);
    else this.sink = ft > (this.sink ? 12 : 30) && f.struck && fpm > k * (1.6 * want(ft, a.cas / KT) + 200);
    if (!this.sink || a.nz > 1.25) return false;
    return this.put(a.margin < 4 ? "Sinking fast. Ease |back|" : "Sinking too fast. |Pull| up");
  }

  private climb(f: Flight, who: Learner) {
    const { a, c } = f;
    const { touch, way } = who;
    const kt = a.cas / KT;
    const ft = a.ra / FT;
    if (a.onGround || !a.airborne) {
      if (c.brakes) return this.put(touch ? "Tap |BRAKES| to let go" : "|B| to let go of the brakes", undefined, "brakes");
      if (c.throttle < 0.9 && a.gs < 45) return this.put(touch ? "Slide THRUST |up|" : "Hold |+| for thrust", undefined, "thrust", 1);
      // A little early: by the time it is read, it is true.
      if (!(this.rolled ||= kt > 138)) return this.put("Wait for |140|", kt / 140);
      if (a.theta > 8 * DEG) return;
      return this.put(way === "tilt" ? "Tilt |back|, gently" : way === "touch" ? "Pull |down|, gently" : "Pull |back|, gently");
    }
    if (c.gearDown) return ft > 50 ? this.put(touch ? "Tap |GEAR|" : "|G| for gear up", undefined, "gear") : undefined;
    if (ft > 500) {
      if (c.flaps > 1) {
        if ((this.toOne ||= kt > 165)) return this.put(touch ? "Slide FLAPS to |1|" : "|V| for flaps 1", undefined, "flaps", 1);
      } else if (c.flaps > 0) {
        if ((this.toNone ||= kt > 200 || (kt > 190 && f.radio.clock > FLAPS_UP))) return this.put(touch ? "Slide FLAPS to |0|" : "|V| for flaps up", undefined, "flaps", 0);
      } else this.tookOff = true;
    }
    if (f.kept * f.hoopTime > 8 || a.z > 1500 * FT) this.hooped = true;
    if (Math.abs(f.route.off) > 250) {
      if (f.t - this.lostAt > 15) this.lostAt = f.t;
      if (f.t - this.lostAt > 4) return;
      const o = atDistance(f.route.s + 600);
      const turn = wrapPi(Math.atan2(o.x - a.x, o.y - a.y) - a.psi);
      if (Math.abs(turn) > 90 * DEG) return this.put(turn > 0 ? "Turn |right| to the hoops" : "Turn |left| to the hoops");
      if (Math.abs(turn) > 6 * DEG) return this.put(turn > 0 ? "Hoops are |right|" : "Hoops are |left|");
      return;
    }
    if (!this.hooped) this.put("Keep the |circle| in the hoop");
  }

  private glide(f: Flight) {
    const { a } = f;
    const kt = a.cas / KT;
    const ft = a.z / FT;
    if (f.since < 2) return;
    if (f.since < 9) return this.put("No engines. Hold |200| knots");
    const way = this.trend * (kt < 210 ? 1 : -1);
    if (way > 0.4 || (kt < 210 && a.vs < -900 * (FT / 60))) this.mending = f.t + 4;
    this.slow = ft > 600 && f.c.flaps === 0 && kt < (this.slow ? 192 : 185);
    // Not while it is coming back already.
    if (this.slow && f.t > this.mending) return this.put("Too slow. Nose |down|");
    this.fast = ft > 600 && a.margin > 5 && kt > (this.fast ? 222 : 235);
    if (this.fast && f.t > this.mending) return this.put("Too fast. Nose |up|");
    if (this.guided) return f.since < 16 ? this.put("Follow the |hoops| to the river") : undefined;
    // Over the bridge, if this is where they are going.
    const t = Math.abs(a.vn) > 5 ? (GWB.y - a.y) / a.vn : -1;
    if (t > 0 && t < 25 && Math.abs(a.x + a.ve * t - GWB.x) < GWB.half + 150 && ft + (a.vs / FT) * t < 700) return this.put("Bridge ahead. Stay |above| it");
    const turn = riverTurn(a);
    if (Math.abs(turn) < 30 * DEG) this.settled = true;
    else if (Math.abs(turn) > 50 * DEG) this.settled = false;
    if (!this.settled && a.phi * Math.sign(turn) < 12 * DEG) return this.put(turn > 0 ? "Turn |right|, to the river" : "Turn |left|, to the river");
    if (this.settled && f.committed && ft > 500) {
      this.followed ||= f.t;
      if (f.t - this.followed < 5) this.put("Follow the |river| down");
    }
  }

  private askFlaps(who: Learner): true {
    return this.put(who.touch ? "Slide FLAPS to |3|" : "|F| until the flaps say 3", undefined, "flaps", 3);
  }

  private land(f: Flight, who: Learner, dt: number) {
    const { a, c } = f;
    const ft = a.ra / FT;
    const kt = a.cas / KT;
    const fpm = (-a.vs / FT) * 60;
    if (f.start === "river" && !f.challenge && f.t < 5) return f.t > 0.7 ? this.put("Keep the |circle| on the river") : undefined;
    // Without them there is no landing under 160 knots, so this comes before everything else, however late.
    if (c.flaps >= 3 || f.challenge?.lock?.flaps || (c.flaps === 2 && ft < 110)) this.flapped = true;
    if (ft > 650) return;
    if (!this.flapped && kt < 210 && ft > CUE_FROM) return this.askFlaps(who);

    if (ft > CUE_FROM) {
      if (kt > (this.fast ? DOWN_AT : FAST)) {
        this.fast = true;
        return this.put(`Hold this height until |${DOWN_AT}|`, (195 - kt) / (195 - DOWN_AT));
      }
      this.fast = false;
      return fpm < 700 ? this.put("Now |down| to the water") : undefined;
    }
    // From here on the marks decide, and the words only say what they show.
    const side = lies(ft, kt, fpm);
    if (ft < 40) this.marked = true;
    this.climbing = side < 0 && fpm < -150 ? this.climbing + dt : 0;
    if (this.climbing > 0.6) return this.put("Climbing. |Ease| off");
    this.hanging = side < 0 && (this.marked || kt < 140) ? this.hanging + dt : 0;
    if (this.hanging > (this.marked ? 0.5 : 2)) return this.put("Too high. Ease |down|");
    if (!this.marked) return this.put("Circle between the |marks|");
    if (side < 0) return;
    this.nose = ft < 30 && a.theta > (this.nose ? 15 : 15.5) * DEG && kt > 118;
    if (this.nose) return this.put("Nose too |high|. Hold it");
    if (ft > 25 && kt > 135) return;
    if (kt > 120) return this.put("Hold it off until |120|", (140 - kt) / 20);
    if (ft <= 15 && fpm > 0) this.put("Keep |easing| back until she touches");
  }
}

import { clamp } from "../sim/math.ts";
import { CALL, CALLS, OWN, type Call } from "./calls.ts";
import { REAL } from "./track.ts";

/**
 * Plays the real radio in step with a flight that is never quite the real one.
 *
 * Speech is never stretched. What bends is the silence between transmissions. After the bird
 * strike a "story clock" runs from the recorder's strike time toward its splash time, faster or
 * slower so that it arrives when this airplane will. A transmission is due when the story clock
 * reaches the moment it was really made, and some also wait for the thing they talk about:
 *
 * - "hit birds" cannot play before the birds.
 * - "over the George Washington Bridge" waits for the bridge, or is left out.
 * - "we're gonna be in the Hudson" waits until the river is the only place left to go.
 * - "radar contact is lost" waits until the airplane is low enough to lose.
 * - "Unable" is only said by a crew that isn't gliding straight at the runway they were offered.
 * - The story clock stops short of the splash until the airplane has really touched the water,
 *   so nothing said afterward can ever be heard before.
 *
 * On a flight that matches the real one, every call lands within a fraction of a second of when it
 * was made. tests/radio.test.ts holds it to that.
 */
export interface Moment {
  /** Feet above the river, and feet per second up. */
  alt: number;
  climb: number;
  airborne: boolean;
  /** Seconds until the airplane reaches the birds; only used before the strike. */
  toStrike: number;
  /** Predicted seconds until the water. */
  toWater: number;
  /** Meters from the bridge. */
  bridge: number;
  /** Over the bridge now, or crossed it in the last half minute. */
  overBridge: boolean;
  /** New Jersey is off the right wing. */
  jerseyRight: boolean;
  /** Newark is ahead and to the right, as the controller will say. */
  newarkRight: boolean;
  /** Heading down the Hudson with nowhere else to land. */
  committed: boolean;
  /** Going back to LaGuardia, and high enough to get there. */
  returning: boolean;
  /** Stopped, or stopping, on a runway. */
  landed: boolean;
  struck: boolean;
  splashed: boolean;
  /** Hit something that isn't the river or a runway, or hit the river too hard to answer. */
  crashed: boolean;
}

export interface RadioEvents {
  start(c: Call): void;
  cut(c: Call): void;
}

type Prio = 1 | 2 | 3;
interface Rule {
  p: Prio;
  /** Calls that make no sense without the ones before them share a chain. */
  chain?: string;
  /** Hold until true. */
  gate?: (m: Moment) => boolean;
  /** Give up instead of holding. */
  skip?: (m: Moment) => boolean;
  /** Makes no sense unless this was heard. */
  needs?: string;
  /** Would be a lie now: drop it and what follows from it, even mid-conversation. */
  lie?: (m: Moment) => boolean;
}

/** From the jetlink's first word to the strike on the real tape. The strike is locked to it. */
export const STRIKE_LEAD = REAL.strike - CALL.jl5000.t;

const RULES: Record<string, Rule> = {
  turn270: { p: 3 },
  mayday: { p: 3, gate: (m) => m.struck },
  return220: { p: 3 },
  rb220: { p: 3 },
  stopdep: { p: 2, chain: "lga" },
  whoisit: { p: 2, chain: "lga" },
  birdstrike: { p: 2, chain: "lga" },
  whicheng: { p: 2, chain: "lga" },
  botheng: { p: 2, chain: "lga" },
  gotit: { p: 2, chain: "lga" },
  rwy13: { p: 3 },
  unable1: { p: 3, skip: (m) => m.returning },
  jl070: { p: 1, chain: "jl1" },
  jl070rb: { p: 1, chain: "jl1" },
  rwy31: { p: 3, chain: "offer1", skip: (m) => m.returning },
  unable2: { p: 3, chain: "offer1", lie: (m) => m.returning },
  whatneed: { p: 3, chain: "offer1" },
  rwy4: { p: 3, chain: "offer2", skip: (m) => m.returning },
  notsure: { p: 3, chain: "offer2", lie: (m) => !m.jerseyRight || m.returning },
  tebright: { p: 3, chain: "offer2", lie: (m) => !m.jerseyRight },
  wannatry: { p: 3, chain: "offer2", lie: (m) => m.returning },
  yes: { p: 3, chain: "offer2", lie: (m) => m.returning },
  tebcall: { p: 2, chain: "teb", needs: "yes", gate: (m) => m.overBridge, skip: (m) => m.bridge > 4500 || m.returning },
  goahead: { p: 2, chain: "teb" },
  overgwb: { p: 2, chain: "teb", gate: (m) => m.overBridge },
  assist: { p: 2, chain: "teb" },
  rwy1q: { p: 2, chain: "teb" },
  rwy1ok: { p: 2, chain: "teb" },
  turn280: { p: 3, chain: "offer2", lie: (m) => !m.jerseyRight },
  cantdoit: { p: 3, chain: "offer2", gate: (m) => m.committed },
  whichrwy: { p: 3, chain: "offer2", needs: "cantdoit" },
  hudson: { p: 3, gate: (m) => m.committed },
  sayagain: { p: 3, needs: "hudson" },
  jl1268: { p: 1, chain: "jl2" },
  jl1268rb: { p: 1, chain: "jl2" },
  radarlost: { p: 3, gate: (m) => m.alt < 480, lie: (m) => !m.newarkRight },
  eg210: { p: 2, chain: "eg1" },
  ithink: { p: 2, chain: "eg1", needs: "hudson" },
  stillon: { p: 3 },
  newark29: { p: 2, skip: (m) => m.toWater < 8, lie: (m) => !m.newarkRight },
  eg12k: { p: 1, chain: "eg2", skip: (m) => m.toWater < 6 },
  eg12krb: { p: 1, chain: "eg2" },
  egmissed: { p: 1, chain: "eg2" },
};

const GLIDE = CALLS.filter((c) => c.id in RULES);
/** How late a call may run before it is left out, seconds of story time. */
const PATIENCE: Record<Prio, number> = { 1: 1.6, 2: 5, 3: 1e9 };
/** Groups given up, in this order, when the water is coming too fast to fit everything in. */
const EXPENDABLE = ["offer1", "offer2"];
/** The end of "we're unable, we may end up in the Hudson". */
const SETTLED = CALL.unable1.t + CALL.unable1.dur;

export class Radio {
  /** The recorder's clock at this point of this flight, seconds after thrust set. */
  clock = 0;
  /** What is on the air. */
  now: Call | null = null;
  /** Seconds into it. */
  into = 0;
  /** Seconds since something was last on the air. */
  quiet = 9;
  readonly played = new Set<string>();
  readonly log: { id: string; at: number; clock: number }[] = [];
  /** Set when the jetlink checks in: seconds until the birds, exactly as on the tape. */
  strikeIn: number | null = null;
  /** Story seconds per real second, for the debug record. */
  rate = 1;
  /** Seconds until somebody talks again, as far as anyone can tell. */
  free = 99;

  private i = 0;
  private dropped = new Set<string>();
  private queue: { c: Call; wait: number }[] = [];
  private after = -1;
  /** A line whose moment has not come. It steps aside after a while and is said when it does. */
  private waiting: Call[] = [];
  private held = 0;
  private T = 0;
  private ended = false;
  private readonly out: RadioEvents;

  constructor(out: RadioEvents) {
    this.out = out;
  }

  /** Begin at a point of the flight: "roll" at the runway, "strike" just before the birds, or later. */
  begin(at: "roll" | "strike" | number) {
    this.clock = at === "roll" ? 0 : at === "strike" ? CALL.jl5000.t : at;
    this.now = null;
    this.into = 0;
    this.quiet = 9;
    this.played.clear();
    this.log.length = 0;
    this.dropped.clear();
    this.queue = [];
    this.after = -1;
    this.waiting = [];
    this.held = 0;
    this.strikeIn = null;
    this.T = 0;
    this.ended = false;
    this.i = 0;
    if (typeof at === "number") {
      while (this.i < GLIDE.length && GLIDE[this.i].t < at) this.played.add(GLIDE[this.i++].id);
      // Nobody answers a question that nobody heard.
      const open = this.i > 0 ? RULES[GLIDE[this.i - 1].id].chain : undefined;
      while (open && this.i < GLIDE.length && RULES[GLIDE[this.i].id].chain === open) this.played.add(GLIDE[this.i++].id);
    }
    if (at === "roll") this.queue.push({ c: CALL.clear, wait: 1.2 }, { c: CALL.clear_rb, wait: gapBefore("clear_rb") });
    else for (const id of ["clear", "handoff", "checkin"]) this.played.add(id);
  }

  update(m: Moment, dt: number) {
    this.T += dt;
    if (this.now) {
      this.into += dt;
      // Back-to-back calls overlap by the hiss at their edges, as they did on the tape.
      const over = this.into - (this.now.dur - lap(this.now.id));
      if (over >= 0) {
        this.now = null;
        this.quiet = over;
      }
    } else this.quiet += dt;

    if (this.strikeIn !== null && !m.struck) this.strikeIn -= dt;

    if ((m.splashed || m.crashed || m.landed) && !this.ended) this.end(m);
    if (this.ended) {
      this.after += dt;
      this.clock = Math.max(this.clock, REAL.splash) + dt;
    } else if (m.struck) this.glide(m, dt);
    else this.climb(m, dt);

    // Anything queued plays in order, each after its own stretch of silence.
    const q = this.queue[0];
    if (q && !this.now && this.quiet >= q.wait) {
      this.queue.shift();
      this.say(q.c);
    }
    this.free = this.room(m);
  }

  private room(m: Moment): number {
    if (this.now) return 0;
    const q = this.queue[0];
    if (q) return Math.max(0, q.wait - this.quiet);
    if (!m.struck) return this.strikeIn === null ? Math.max(0, m.toStrike - STRIKE_LEAD) : 99;
    let best = 99;
    for (let k = this.i; k < GLIDE.length; k++) {
      const c = GLIDE[k];
      const r = RULES[c.id];
      if (this.played.has(c.id) || (r.chain && this.dropped.has(r.chain)) || r.lie?.(m)) continue;
      const due = Math.max(0, (c.t - this.clock) / Math.max(this.rate, 0.3));
      if (!r.gate || r.gate(m)) return Math.min(best, due);
      // Waiting for something to be true, which could be any moment.
      best = Math.min(best, Math.max(due, 4));
    }
    return best;
  }

  private climb(m: Moment, dt: number) {
    this.clock += dt;
    // The birds are due whether or not anybody climbed to where they really were.
    if (!this.played.has("jl5000") && m.toStrike <= STRIKE_LEAD && !this.now) {
      this.queue.length = 0;
      this.say(CALL.jl5000);
      this.strikeIn = STRIKE_LEAD;
      this.clock = CALL.jl5000.t;
      this.queue.push({ c: CALL.jl10k, wait: gapBefore("jl10k") }, { c: CALL.jl10krb, wait: gapBefore("jl10krb") });
      return;
    }
    if (this.queue.length || m.toStrike < STRIKE_LEAD + 12) return;
    if (!this.played.has("handoff")) {
      if (m.airborne && m.alt > 360) this.queue.push({ c: CALL.handoff, wait: 0.2 }, { c: CALL.goodday, wait: gapBefore("goodday") });
      return;
    }
    if (!this.played.has("checkin")) {
      // Say "seven hundred" as the altimeter gets there: the words come 1.4 s into the call.
      if (m.alt + m.climb * 1.4 >= 700) this.queue.push({ c: CALL.checkin, wait: 0.25 }, { c: CALL.radar, wait: gapBefore("radar") }, { c: CALL.radar_rb, wait: gapBefore("radar_rb") });
      return;
    }
  }

  private glide(m: Moment, dt: number) {
    if (this.clock < REAL.strike) this.clock = REAL.strike;
    // The first minute stays in real time. Whatever is different about this glide is absorbed
    // after "we may end up in the Hudson", unless there isn't enough of it left.
    const lock = Math.max(0, SETTLED - this.clock);
    const rest = m.toWater - lock;
    const want = lock > 0 && rest > 70 ? 1 : (REAL.splash - this.clock) / Math.max(m.toWater, 0.5);
    // A tenth too fast or too slow is left alone. It grows as the river comes closer, and is taken up there, where
    // there are more silences to take it from. Until then every call comes on the second it was made.
    const off = want - 1;
    this.rate += (clamp(1 + Math.sign(off) * Math.max(0, Math.abs(off) - 0.1), 0.3, 5) - this.rate) * Math.min(1, dt / 1.2);
    // Creep toward the splash, never past it.
    this.clock = Math.min(this.clock + dt * this.rate, REAL.splash - 0.05);
    if (this.now || this.queue.length) return;
    // Low over the river much sooner than they were, and nobody has said so. That line comes first, and what was due
    // before it is left out.
    if (m.committed && (m.alt < 150 || m.toWater < 18) && !this.played.has("hudson") && this.played.has("mayday") && this.quiet > 0.3) {
      this.i = GLIDE.indexOf(CALL.hudson) + 1;
      this.waiting.length = 0;
      this.held = 0;
      this.clock = Math.max(this.clock, CALL.hudson.t);
      this.say(CALL.hudson);
      return;
    }
    const w = this.waiting[0];
    if (w && this.quiet > 0.4 && RULES[w.id].gate!(m)) {
      this.waiting.shift();
      this.say(w);
      return;
    }

    // Off the real route there can be nothing true left to say. Then somebody fills the silence, as people do.
    if (this.quiet > 14 && this.clock > REAL.mayday + 60) {
      const c = ["whatneed", "stillon", "jl1268", "jl1268rb", "eg12k", "eg12krb"].map((k) => CALL[k]).find((c) => !this.played.has(c.id));
      if (c) {
        this.say(c);
        const j = c.id === "jl1268" ? CALL.jl1268rb : c.id === "eg12k" ? CALL.eg12krb : null;
        if (j) this.queue.push({ c: j, wait: gapBefore(j.id) });
        return;
      }
    }
    const need = this.makeRoom(m);
    while (this.i < GLIDE.length) {
      const c = GLIDE[this.i];
      const r = RULES[c.id];
      const late = this.clock - c.t;
      if (this.played.has(c.id) || (r.chain && this.dropped.has(r.chain))) {
        this.i++;
        continue;
      }
      if (late < 0) return;
      if (r.lie?.(m)) {
        if (r.chain) this.dropped.add(r.chain);
        this.i++;
        continue;
      }
      if (r.needs && !this.played.has(r.needs)) {
        if (r.chain) this.dropped.add(r.chain);
        this.i++;
        continue;
      }
      if (r.skip?.(m) || late > PATIENCE[r.p] || (r.p < 3 && need + chainTime(r.chain, c) > m.toWater)) {
        if (r.chain && !this.midChain(r.chain)) this.dropped.add(r.chain);
        if (!r.chain || this.dropped.has(r.chain)) {
          this.i++;
          continue;
        }
      }
      if (r.gate && !r.gate(m)) {
        // Only a call that must be heard may hold the frequency. The rest give up when they are late.
        this.held += dt;
        if (r.p === 3 ? this.held < 10 : late <= PATIENCE[r.p]) return;
        this.held = 0;
        if (r.p === 3) {
          this.waiting.push(c);
          this.i++;
          continue;
        }
        if (r.chain) this.dropped.add(r.chain);
        this.i++;
        continue;
      }
      // Answers come fast, new business takes a breath.
      const gap = late > 0.6 ? Math.min(0.3, gapBefore(c.id)) : 0;
      if (this.quiet < gap) return;
      this.i++;
      this.held = 0;
      this.say(c);
      return;
    }
  }

  /** A conversation that has started is finished. */
  private midChain(chain: string) {
    return GLIDE.some((c) => RULES[c.id].chain === chain && this.played.has(c.id));
  }

  /** If the river is coming up too fast for every call, let the least important offers go. */
  private makeRoom(m: Moment): number {
    let need = 1;
    for (let k = this.i; k < GLIDE.length; k++) {
      const r = RULES[GLIDE[k].id];
      if (r.p === 3 && !(r.chain && this.dropped.has(r.chain))) need += GLIDE[k].dur + 0.35;
    }
    for (const g of EXPENDABLE) {
      if (need <= m.toWater) return need;
      if (this.dropped.has(g) || this.midChain(g)) continue;
      const rest = GLIDE.slice(this.i).filter((c) => RULES[c.id].chain === g);
      if (!rest.length) continue;
      this.dropped.add(g);
      need -= rest.reduce((a, c) => a + c.dur + 0.35, 0);
    }
    return need;
  }

  /** The airplane is down. The rest of the world does not know yet. */
  private end(m: Moment) {
    this.ended = true;
    this.after = 0;
    this.queue = [];
    if (this.now && (this.now.who === OWN || m.crashed)) {
      this.out.cut(this.now);
      this.now = null;
      this.quiet = 0;
    }
    const missed = this.played.has("egmissed");
    this.clock = REAL.splash;
    // Silences count from the touchdown, not from the last call.
    this.quiet = 0;
    // Before the birds nobody has anything to ask about, and nobody asks a parked airplane.
    if (!m.struck || m.landed) return;
    if (m.splashed && !m.crashed) {
      if (missed) this.queue.push({ c: CALL.eg280, wait: 1.2 }, { c: CALL.eg220, wait: gapBefore("eg220") }, { c: CALL.eg220rb, wait: gapBefore("eg220rb") });
      else if (!this.played.has("stillon")) this.queue.push({ c: CALL.stillon, wait: 3.2 });
      this.queue.push({ c: CALL.tappan, wait: 13 }, { c: CALL.gwbafter, wait: gapBefore("gwbafter") });
    } else if (this.played.has("mayday")) {
      // He asks. If he has asked already, what he told somebody later, not knowing either.
      if (!this.played.has("stillon")) this.queue.push({ c: CALL.stillon, wait: 3.2 });
      else this.queue.push({ c: CALL.uknow, wait: 3.2 }, { c: CALL.double, wait: gapBefore("double") });
    }
  }

  private say(c: Call) {
    this.now = c;
    this.into = 0;
    this.played.add(c.id);
    this.log.push({ id: c.id, at: this.T, clock: this.clock });
    this.out.start(c);
  }
}

/** The silence that really came before a call. */
export function gapBefore(id: string): number {
  const i = CALLS.findIndex((c) => c.id === id);
  return Math.max(0, CALLS[i].t - (CALLS[i - 1].t + CALLS[i - 1].dur));
}

/** How much of a clip's quiet tail the next call really talked over, seconds. */
export function lap(id: string): number {
  const i = CALLS.findIndex((c) => c.id === id);
  const next = CALLS[i + 1];
  return next ? clamp(CALLS[i].t + CALLS[i].dur - next.t, 0, 0.5) : 0;
}

function chainTime(chain: string | undefined, c: Call): number {
  if (!chain) return c.dur + 0.3;
  return GLIDE.reduce((a, x) => (RULES[x.id].chain === chain && x.t >= c.t ? a + x.dur + 0.2 : a), 0);
}

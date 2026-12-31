import { CHALLENGES, medal, type Challenge } from "../game/challenges.ts";
import type { Flight, Start } from "../game/flight.ts";
import type { Say } from "../game/hints.ts";
import { page, type Book, type Medals, type Settings } from "../game/settings.ts";
import { RANK_NAME, rankOf } from "../game/score.ts";
import { FT } from "../sim/math.ts";
import type { Call } from "../story/calls.ts";
import type { Cockpit } from "../story/cockpit.ts";
import { button, el, put, show } from "./dom.ts";
import { disc, medalOf, partLine } from "./line.ts";
import { aim, amount, fillResults, goal, short, type After, type Outcome } from "./results.ts";
import { Slider } from "./slider.ts";

export interface Hooks extends After {
  begin(): void;
  /** The line about what is new was read. */
  told(): void;
  /** Show this start on the first screen. */
  pick(s: Start): void;
  challenge(c: Challenge): void;
  today(): Challenge;
  pause(on: boolean): void;
  settings(): void;
  sensitivity(degrees: number): void;
  view(): void;
  finish(): void;
  flaps(i: number): void;
  throttle(v: number): void;
  speedbrake(v: number): void;
  trim(v: number): void;
  gear(): void;
  brakes(): void;
  tick(): void;
  stick(v: { x: number; y: number } | null): void;
  drag(dx: number, dy: number, zoom: number): void;
}

const STARTS: { id: Start; name: string; note: string }[] = [
  { id: "runway", name: "Takeoff", note: "The whole flight" },
  { id: "birds", name: "Bird strike", note: "Both engines gone" },
  { id: "river", name: "Landing", note: "The last minute" },
];
const FLAPS = ["0", "1", "2", "3", "FULL"];
export const TILTS: [number, string][] = [
  [36, "Calm"],
  [26, "Normal"],
  [18, "Quick"],
];
const NOTHING: Say = { text: "" };

/** Longer lines are turned over like pages, as in a film. */
const PAGE = 84;
const PAGE_LOW = 46;
/** Pages of about the same length, turned after a sentence or a comma if there is one near. */
export function pages(s: string, most: number): string[] {
  const o: string[] = [];
  for (let n = Math.ceil(s.length / most); s.length > most; n = Math.max(2, Math.ceil(s.length / most))) {
    const ideal = s.length / n;
    let best = most;
    let cost = 1e9;
    for (let k = 1; k <= most && k < s.length; k++) {
      if (s[k] !== " ") continue;
      const c = Math.abs(k - ideal) - (/[.?]/.test(s[k - 1]) ? 14 : s[k - 1] === "," ? 9 : 0);
      if (c < cost) [cost, best] = [c, k];
    }
    o.push(s.slice(0, best).trim());
    s = s.slice(best).trim();
  }
  return s ? [...o, s] : o;
}
/** A page on two lines of about the same length, broken here and not by the browser: its box would stay as wide as it may be. */
export function lines(s: string): string {
  if (s.length <= PAGE_LOW) return s;
  const [a, ...b] = pages(s, Math.max(PAGE_LOW, Math.ceil(s.length * 0.62)));
  return b.length ? `${a}\n${b.join(" ")}` : a;
}
/** Calls to, from or about this flight. Near the water nothing else is worth reading. */
export const ours = (c: Call) => c.who === "Cactus 1549" || /Cactus|Hudson|bird strike/i.test(c.cap);

/** Everything on the glass that is not the picture itself. */
export class Ui {
  readonly root: HTMLElement;
  readonly trim: Slider;
  readonly throttle: Slider;
  readonly speedbrake: Slider;
  readonly flaps: Slider;
  private readonly h: Hooks;
  private readonly levers: HTMLElement;
  private readonly gear: HTMLButtonElement;
  private readonly brakes: HTMLButtonElement;
  private readonly caption: HTMLElement;
  private readonly who: HTMLElement;
  private readonly words: HTMLElement;
  private readonly tip: HTMLElement;
  private readonly tipLine: HTMLElement;
  private readonly tipBar: HTMLElement;
  private readonly tipFill: HTMLElement;
  private readonly counted: HTMLElement;
  private readonly countNow: HTMLElement;
  private readonly countGoal: HTMLElement;
  private readonly home: HTMLElement;
  private readonly story: HTMLElement;
  private readonly keys: HTMLElement;
  private readonly news: HTMLAnchorElement;
  private readonly how: HTMLElement;
  private readonly nodes: HTMLButtonElement[] = [];
  private readonly wins: HTMLElement;
  private readonly tests: HTMLElement;
  private readonly results: HTMLElement;
  private readonly paused: HTMLElement;
  private readonly tilts: HTMLElement;
  private readonly loading: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly loadNote: HTMLElement;
  private readonly pad: HTMLElement;
  private readonly nub: HTMLElement;
  private readonly pauseButton: HTMLElement;
  private readonly viewButton: HTMLElement;
  private readonly skip: HTMLElement;
  private readonly night: HTMLElement;
  private readonly rise: HTMLElement;
  private readonly watchBar: HTMLElement;
  readonly orbiting: HTMLElement;
  private captions = true;
  private allLevers = false;
  private medals: Medals = {};
  /** Under 150 feet with the river ahead: one line, and only about this flight. */
  private low = false;
  private call: Call | null = null;
  /** The caption's pages, the one that shows, seconds until the next, and seconds a letter. */
  private leaves: string[] = [];
  private leaf = 0;
  private turn = 0;
  private each = 0;
  /** Seconds the caption stays, and whose words it holds. */
  private quiet = 0;
  private cabin = false;
  /** That line stays to its end, and what the radio said in the meantime. */
  private firm = false;
  private later: { c: Call; left: number } | null = null;
  private saying: Say = { text: "" };
  private filled = -1;

  constructor(root: HTMLElement, h: Hooks) {
    this.root = root;
    this.h = h;
    this.trim = new Slider({ kind: "trim", slot: [46, 118], name: "TRIM", full: "Trim", up: true, ends: ["UP", "DN"], value: (v) => (Math.abs(v - 0.5) < 0.005 ? "0" : `${v > 0.5 ? "+" : "\u2212"}${Math.abs(v * 20 - 10).toFixed(1)}`), cls: "left top", onMove: (v) => h.trim(v * 2 - 1) });
    this.trim.set(0.5);
    this.throttle = new Slider({ kind: "thrust", slot: [69, 157], name: "THRUST", full: "Thrust", ends: ["TOGA", "IDLE"], value: (v) => String(Math.round(v * 100)), dead: "NO THRUST", up: true, cls: "left low", onMove: (v) => h.throttle(v) });
    this.speedbrake = new Slider({ kind: "speedbrake", slot: [47, 111], name: "SPEED BRAKE", full: "Speed brake", ends: ["RET", "FULL"], up: false, cls: "right top", onMove: (v) => h.speedbrake(v) });
    this.flaps = new Slider({ kind: "flaps", slot: [46, 166], name: "FLAPS", full: "Flaps", up: false, stops: 4, labels: FLAPS, cls: "right low", onMove: (i) => h.flaps(i), onStop: () => h.tick() });
    this.gear = button("key gear", "Landing gear", () => h.gear(), el("b", "", "GEAR"), el("i", "lamp"), el("i", "lamp"), el("i", "lamp"), el("i", "tire"));
    this.brakes = button("key brakes", "Brakes", () => h.brakes(), el("b", "", "BRAKES"), el("u", "", "ON"));
    // Anywhere that is not a lever steers, for people who would rather not tilt.
    this.nub = el("div", "nub");
    this.pad = el("div", "pad off", this.nub);
    this.levers = el("div", "levers off", this.pad, this.trim.root, this.throttle.root, this.speedbrake.root, this.flaps.root, this.brakes, this.gear);
    this.steerPad();

    this.who = el("b");
    this.words = el("span");
    this.caption = el("div", "caption off", this.who, this.words);
    this.caption.setAttribute("aria-live", "polite");
    this.tipLine = el("p");
    this.tipLine.setAttribute("aria-live", "assertive");
    this.tipFill = el("i");
    this.tipBar = el("div", "fill", this.tipFill);
    this.tip = el("div", "tip off", el("div", "said", this.tipLine, this.tipBar));
    this.counted = el("div", "count off", (this.countNow = el("b")), (this.countGoal = el("span")));

    // The first screen: a picture, a line, and one place to go.
    this.story = el("p", "story");
    this.keys = el("p", "keys");
    this.news = el("a", "news off", "New in 1.0: challenges, and marks for the last 150 feet");
    Object.assign(this.news, { href: "https://github.com/au12/Unable/blob/main/CHANGELOG.md", target: "_blank", rel: "noopener" });
    this.news.addEventListener("click", (e) => {
      e.stopPropagation();
      h.told();
      show(this.news, false);
    });
    this.how = el("small");
    this.wins = el("small");
    for (const s of STARTS) this.nodes.push(button("node", s.name, () => h.pick(s.id)));
    const starts = el("section", "starts", el("h3", "", "Where do you want to start?"), el("div", "", ...this.nodes));
    starts.setAttribute("role", "group");
    starts.setAttribute("aria-label", "Where to start");
    // A tap that just misses a card is not a tap on Fly.
    starts.addEventListener("click", (e) => e.stopPropagation());
    this.home = el(
      "div",
      "home off",
      el("h1", "", "Unable"),
      this.story,
      this.keys,
      el("nav", "", button("word", "Challenges", () => this.showTests(true), "Challenges", this.wins), button("word", "Settings and help", () => h.settings(), "Settings")),
      this.news,
      starts,
      button("go", "Fly", () => h.begin(), el("b", "", "Fly"), this.how),
    );
    // A second finger never makes a click, and one thumb may be resting on the glass already. That thumb is no tap when
    // it lifts after the other one chose something.
    let chose = -1e9;
    for (const b of this.nodes) b.addEventListener("pointerup", (e) => !e.isPrimary && (chose = e.timeStamp), true);
    this.home.addEventListener("click", (e) => e.timeStamp - chose > 800 && h.begin());
    this.home.addEventListener("pointerup", (e) => e.pointerType === "touch" && !e.isPrimary && !(e.target as Element).closest("button, a, .starts") && h.begin());
    this.tests = el("div", "tests off");

    this.results = el("div", "results off");
    this.orbiting = el("div", "orbit off");
    this.watchBar = el("div", "watchbar off");
    this.tilts = el("div", "tilts");
    this.paused = el(
      "div",
      "paused off",
      this.why,
      this.tilts,
      el("nav", "more", button("word", "Start over", () => h.retry()), button("word", "Settings and help", () => h.settings(), "Settings"), button("word", "Home", () => h.home())),
      button("go", "Go on", () => h.pause(false), el("b", "", "Go on")),
    );
    this.pauseButton = button("pause off", "Pause", () => h.pause(true), el("i"), el("i"));
    this.viewButton = button("eye off", "Look from outside", () => h.view(), eyeIcon());
    // While she still slides a tap anywhere goes to the numbers.
    this.skip = el("div", "skip off");
    this.skip.addEventListener("click", () => h.finish());
    this.night = el("div", "night off");
    this.night.addEventListener("click", () => h.finish());
    // Whoever wants to go again needn't hear him out.
    this.rise = button("go rise", "Again", () => h.retry(), el("b", "", "Again"));
    this.night.append(this.rise);

    this.bar = el("i");
    this.loadNote = el("p", "", "January 15, 2009, 3:24 in the afternoon.");
    this.loading = el("div", "loading", el("h1", "", "Unable"), this.loadNote, el("div", "bar", this.bar));
    root.append(this.night, this.orbiting, this.levers, this.tip, this.counted, this.caption, this.skip, this.pauseButton, this.viewButton, this.home, this.tests, this.results, this.watchBar, this.paused, this.loading);
    this.orbitPad();
  }

  progress(p: number) {
    this.bar.style.transform = `scaleX(${p})`;
  }
  loaded() {
    this.loading.classList.add("gone");
    setTimeout(() => this.loading.remove(), 700);
  }
  failed(what: string) {
    this.loading.classList.add("bad");
    put(this.loadNote, what);
    this.loading.append(button("big", "Try again", () => location.reload()));
  }

  /** The screen before a flight. */
  showHome(s: Settings, start: Start, how: string, keys: string, book: Book, medals: Medals, news: boolean) {
    this.clear();
    show(this.news, news);
    // Keys need room and stand up there. One line about the sound finds it by the button.
    this.keys.classList.toggle("by", keys.length < 60);
    this.medals = medals;
    this.captions = s.captions;
    this.allLevers = s.allLevers;
    const flown = Object.values(book).some((r) => r.tries > 0);
    const top = book[page(start, s.law)]?.best?.points ?? 0;
    const next = rankOf(top) === "good";
    this.story.innerHTML = "";
    this.story.append(el("span", "", "January 15, 2009, 3:24 in the afternoon."), "Geese stop both engines.", el("br"), next ? "Next: PERFECT, 95." : flown ? "Put it in the Hudson." : "Land it on the river.");
    put(this.how, how);
    put(this.keys, keys);
    STARTS.forEach((x, i) => {
      const b = this.nodes[i];
      const on = x.id === start;
      const best = book[page(x.id, s.law)]?.best?.points ?? 0;
      const m = medalOf(best);
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
      b.setAttribute("aria-label", `${x.name}, ${x.note.toLowerCase()}${best >= 10 ? `, best ${best}` : ""}${m ? `, ${m}` : ""}`);
      b.innerHTML = "";
      b.append(partLine(x.id), el("b", "", x.name, m && disc(m)), el("small", "", best >= 10 ? `${RANK_NAME[rankOf(best)]} ${best}` : x.note), !flown && x.id === "birds" ? el("em", "", "Start here") : "");
    });
    let n = 0;
    for (const c of CHALLENGES) if (this.mine(c) !== null && medal(c, this.mine(c))) n++;
    put(this.wins, n ? `${n} of ${CHALLENGES.length}` : "");
    show(this.home, true);
  }
  /** The best number in a challenge, or null. */
  private mine(c: Challenge): number | null {
    const v = this.medals[c.id]?.value;
    return v === undefined || v < 0 || v >= 1e9 ? null : v;
  }

  /** The challenges, over the first screen. */
  showTests(on: boolean) {
    show(this.tests, on);
    show(this.home, !on);
    if (!on) return;
    const t = this.tests;
    t.innerHTML = "";
    const row = (c: Challenge) => {
      const v = this.mine(c);
      const m = medal(c, v);
      const to = m === "gold" ? "Gold" : aim(c, m);
      const plain = c.rule.replaceAll("|", "");
      return button("test", `${c.name}. ${plain}. ${v === null ? "No medal yet" : `Best ${amount(v)} ${c.unit}`}. ${to}`, () => this.h.challenge(c), disc(m), el("span", "words", el("b", "", c.name), el("small", "", plain)), el("span", "num", v !== null && el("b", "", short(c, v)), el("small", "", to)));
    };
    t.append(el("header", "", el("h2", "", "Challenges"), button("word", "Home", () => this.showTests(false))), el("div", "grid", ...CHALLENGES.map(row), row(this.h.today())));
  }
  get testing() {
    return !this.tests.classList.contains("off");
  }

  /** Every screen away. */
  private clear() {
    for (const e of [this.home, this.tests, this.results, this.watchBar, this.orbiting, this.skip, this.pauseButton, this.viewButton, this.levers]) show(e, false);
    this.showPaused(false);
    this.say(null);
    this.coach(NOTHING);
    this.count(null, null);
    this.low = false;
    this.still = 0;
    this.caption.classList.remove("low");
    (document.activeElement as HTMLElement | null)?.blur?.();
  }

  showFlying(touchStick: boolean, lock = false) {
    this.clear();
    show(this.levers, true);
    this.nub.classList.remove("on", "rest");
    show(this.pad, touchStick);
    this.flaps.root.classList.toggle("locked", lock);
    show(this.viewButton, true);
    show(this.pauseButton, true);
  }

  private readonly why = el("h2", "", "Paused");
  /** Nothing to press while the picture is being made again. */
  busy(why: string) {
    put(this.why, why || "Paused");
    this.paused.classList.toggle("busy", !!why);
  }
  /** `tilt`: degrees for full stick, for somebody who tilts. */
  showPaused(on: boolean, tilt: number | null = null) {
    if (on) {
      this.tilts.innerHTML = "";
      show(this.tilts, tilt !== null);
      if (tilt !== null) this.tilts.append(el("span", "", "Tilt"), choice("Tilt", TILTS, tilt, (d) => this.h.sensitivity(d)));
    }
    show(this.paused, on);
    this.root.classList.toggle("is-paused", on);
  }

  hideFlying() {
    show(this.levers, false);
    show(this.viewButton, false);
    this.coach(NOTHING);
    this.count(null, null);
  }
  /** Black. The radio goes on. */
  black(on: boolean) {
    show(this.night, on);
    show(this.rise, on);
  }

  /** Follow the airplane. */
  sync(f: Flight) {
    const { c, a } = f;
    const all = this.allLevers;
    this.trim.set((c.trim + 1) / 2);
    this.throttle.set(c.throttle);
    this.speedbrake.set(c.speedbrake);
    this.flaps.set(c.flaps / 4);
    this.gear.dataset.s = a.gear > 0.98 ? "down" : a.gear < 0.02 ? "up" : "moving";
    this.brakes.dataset.s = c.brakes ? "on" : "off";
    show(this.trim.root, all);
    show(this.speedbrake.root, all);
    show(this.brakes, (all && !f.struck && a.ra < 60) || f.ending === "runway");
    // Nobody lowers the wheels for a river.
    show(this.gear, a.airborne && (a.gear > 0.02 || (all && !f.committed)));
    // Dead, it says so for as long as that takes to read, and leaves.
    show(this.throttle.root, !f.struck || (f.start !== "river" && f.since < 6));
    this.throttle.root.classList.toggle("dead", f.struck);
    const low = f.struck && a.ra < 150 * FT;
    if (low === this.low) return;
    this.low = low;
    this.caption.classList.toggle("low", low);
    // What is on the glass at that moment is cut to one line, or goes.
    if (!low || !this.call || this.cabin) return;
    if (ours(this.call)) this.open(this.leaves.slice(this.leaf).join(" "), this.quiet);
    else this.say(null);
  }
  /** Once a frame, on every screen. */
  tick(dt: number) {
    if (this.still > 0) this.still -= dt;
    this.trim.tick(dt);
    this.throttle.tick(dt);
    this.speedbrake.tick(dt);
    this.flaps.tick(dt);
    if (this.later) this.later.left -= dt;
    if (this.quiet <= 0) return;
    if ((this.quiet -= dt) <= 0) return this.say(null);
    if (this.leaf < this.leaves.length - 1 && (this.turn -= dt) <= 0) this.leafTo(this.leaf + 1);
  }
  /** How far in from the side of the screen the levers reach, as a share of its width. */
  edge(): number {
    const r = this.flaps.root.getBoundingClientRect();
    return r.width ? 1 - r.left / Math.max(innerWidth, 1) : 0.106;
  }

  /** Put words up, page by page, over so many seconds. */
  private open(s: string, seconds: number) {
    this.leaves = pages(s, this.low ? PAGE_LOW : PAGE);
    this.each = seconds / Math.max(s.length, 1);
    this.leafTo(0);
  }
  private leafTo(i: number) {
    this.leaf = i;
    this.turn = (this.leaves[i]?.length ?? 0) * this.each;
    put(this.words, lines(this.leaves[i] ?? ""));
  }

  /** Nothing to read for so long: the picture is enough, and the voice goes on. */
  hush(seconds: number) {
    this.cabin = false;
    this.say(null);
    this.still = seconds;
  }
  private still = 0;

  say(c: Call | null) {
    if (c && this.still > 0) return;
    if (c && this.cabin && this.firm) {
      this.later = { c, left: c.dur };
      return;
    }
    this.later = null;
    if (!c || !this.captions || !this.results.classList.contains("off") || (this.low && !ours(c))) {
      show(this.caption, false);
      this.quiet = 0;
      this.cabin = false;
      this.call = null;
      return;
    }
    this.cabin = false;
    this.call = c;
    this.caption.classList.remove("cabin");
    put(this.who, c.who);
    this.open(c.cap, c.dur);
    show(this.caption, true);
    this.quiet = c.dur + 0.7;
  }
  /** What the crew said to each other. It was never released as sound, so it is marked for what it is. */
  word(w: Cockpit["now"]) {
    if (!w) {
      if (!this.cabin) return;
      const l = this.later;
      this.cabin = false;
      this.say(l && l.left > 0.8 ? l.c : null);
      if (l && this.quiet) this.quiet = l.left + 0.7;
      return;
    }
    if (this.still > 0 || !this.captions || !this.results.classList.contains("off")) return;
    put(this.who, `${w.who}, from the cockpit transcript`);
    this.leaves = [];
    put(this.words, this.low ? w.text : lines(w.text));
    this.caption.classList.add("cabin");
    show(this.caption, true);
    this.cabin = true;
    this.firm = !!w.firm;
    this.quiet = 9;
  }

  /** The one instruction, the lever it names, and how much of the wait is over. Asked every frame, new only now and then. */
  coach(s: Say) {
    const was = this.saying;
    if (s.text !== was.text) {
      if (s.text) {
        this.tipLine.innerHTML = "";
        this.tipLine.append(...s.text.split("|").map((x, i) => el(i % 2 ? "b" : "span", "", x)));
      }
      show(this.tip, !!s.text);
      this.tip.classList.toggle("urgent", !!s.urgent);
      was.text = s.text;
      this.sided = /\|(left|right)\|/i.test(s.text);
    }
    const lever = s.text ? s.lever : undefined;
    const notch = lever ? s.notch : undefined;
    if (lever !== was.lever || notch !== was.notch) {
      this.throttle.call(lever === "thrust", notch);
      this.flaps.call(lever === "flaps", notch);
      this.gear.classList.toggle("called", lever === "gear");
      this.brakes.classList.toggle("called", lever === "brakes");
      was.lever = lever;
      was.notch = notch;
    }
    const fill = s.text && s.fill !== undefined ? Math.min(Math.max(s.fill, 0), 1) : -1;
    if (fill < 0 !== this.filled < 0) this.tipBar.classList.toggle("on", fill >= 0);
    else if (Math.abs(fill - this.filled) < 0.004) return;
    if (fill >= 0) this.tipFill.style.transform = `scaleX(${fill.toFixed(3)})`;
    this.filled = fill;
  }

  /** The line names a side. */
  sided = false;
  toast(s: string) {
    const t = el("div", "toast", s);
    t.setAttribute("role", "status");
    this.root.append(t);
    setTimeout(() => t.remove(), 1800);
  }

  /** What a challenge has counted so far, and the next medal. */
  count(c: Challenge | null, v: number | null) {
    show(this.counted, !!c && v !== null);
    if (!c || v === null) return;
    const m = medal(c, v);
    put(this.countNow, short(c, v));
    put(this.countGoal, goal(c, m).toLowerCase() || "gold");
    this.counted.dataset.m = m ?? "";
  }

  /**
   * What it was worth. First only the headline, while she still slides (`early`), then the rest comes in under it,
   * over the same picture.
   */
  showResults(o: Outcome, early: boolean) {
    const r = this.results;
    if (r.classList.contains("off")) {
      const c = o.challenge;
      fillResults(r, o, this.h, c ? c.c.name : STARTS.find((x) => x.id === o.f.start)!.note);
      r.classList.toggle("black", o.wreck);
      show(this.rise, false);
      show(r, true);
    } else if (early) return;
    r.classList.toggle("early", early);
    show(this.skip, early);
    if (early) return;
    show(this.pauseButton, false);
    this.cabin = false;
    this.say(null);
  }

  showLook(on: boolean, label = "Drag to look around") {
    show(this.orbiting, on);
    show(this.watchBar, on);
    if (!on) return;
    show(this.results, false);
    this.watchBar.innerHTML = "";
    this.watchBar.append(el("span", "", label), button("word", "Back", () => this.h.look()), button("word", "Again", () => this.h.retry()));
  }
  backToResults() {
    show(this.orbiting, false);
    show(this.watchBar, false);
    show(this.results, true);
  }

  // ---- Keys and a controller, wherever there is something to press.

  /** On to the next thing that can be pressed, or back to the one before. */
  move(by: number) {
    const top = document.querySelector(".settings") ?? (this.paused.classList.contains("off") ? this.root : this.paused);
    const all = [...top.querySelectorAll<HTMLElement>("button, a, select, input")].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
    if (!all.length) return;
    const i = all.indexOf(document.activeElement as HTMLElement);
    const e = all[i < 0 ? (by > 0 ? 0 : all.length - 1) : (i + by + all.length) % all.length];
    e.focus({ focusVisible: true } as FocusOptions);
    e.scrollIntoView({ block: "nearest" });
  }
  /** Press what is marked. False when nothing is. */
  press(): boolean {
    const e = document.activeElement as HTMLElement | null;
    if (!e || !this.root.contains(e) || !e.matches("button:focus-visible, a:focus-visible") || !e.getClientRects().length) return false;
    e.click();
    return true;
  }

  private steerPad() {
    let id: number | null = null;
    let x0 = 0;
    let y0 = 0;
    const R = 62;
    this.pad.addEventListener("pointerdown", (e) => {
      if (id !== null) return;
      id = e.pointerId;
      this.pad.setPointerCapture(id);
      x0 = e.clientX;
      y0 = e.clientY;
      this.nub.style.transform = `translate(${x0}px, ${y0}px)`;
      this.nub.classList.add("on");
      this.h.stick({ x: 0, y: 0 });
      e.preventDefault();
    });
    this.pad.addEventListener("pointermove", (e) => {
      if (e.pointerId !== id) return;
      const k = Math.max(1, Math.hypot(e.clientX - x0, e.clientY - y0) / R);
      const x = (e.clientX - x0) / R / k;
      const y = (e.clientY - y0) / R / k;
      this.nub.style.setProperty("--x", `${x * R * 0.6}px`);
      this.nub.style.setProperty("--y", `${y * R * 0.6}px`);
      this.h.stick({ x, y });
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      this.nub.classList.remove("on");
      this.nub.style.setProperty("--x", "0px");
      this.nub.style.setProperty("--y", "0px");
      this.h.stick(null);
      // Where the thumb was, for when it comes back.
      this.nub.classList.add("rest");
    };
    this.pad.addEventListener("pointerup", up);
    this.pad.addEventListener("pointercancel", up);
  }

  private orbitPad() {
    const pts = new Map<number, { x: number; y: number }>();
    const spread = () => {
      const [a, b] = [...pts.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    this.orbiting.addEventListener("pointerdown", (e) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.orbiting.setPointerCapture(e.pointerId);
    });
    this.orbiting.addEventListener("pointermove", (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const was = spread();
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (pts.size > 1) this.h.drag(0, 0, was && spread() ? was / spread() : 1);
      else this.h.drag(dx, dy, 1);
    });
    const up = (e: PointerEvent) => pts.delete(e.pointerId);
    this.orbiting.addEventListener("pointerup", up);
    this.orbiting.addEventListener("pointercancel", up);
    this.orbiting.addEventListener("wheel", (e) => this.h.drag(0, 0, Math.exp(e.deltaY * 0.0012)), { passive: true });
  }
}

function eyeIcon() {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  // The airplane, from behind.
  s.innerHTML = '<circle cx="12" cy="12.5" r="3" /><path d="M9 13 1.5 11.2M15 13l7.5-1.8M12 9.5V3.5M8.8 8.2h6.4" />';
  return s;
}

/** A few words side by side, one of them chosen. */
export function choice<T extends string | number>(name: string, options: readonly [T, string][], now: T, set: (v: T) => void) {
  const all = options.map(([v, label]) => {
    const b = button(v === now ? "on" : "", `${name}: ${label}`, () => {
      for (const x of all) {
        x.classList.toggle("on", x === b);
        x.setAttribute("aria-pressed", String(x === b));
      }
      set(v);
    }, label);
    b.setAttribute("aria-pressed", String(v === now));
    return b;
  });
  return el("div", "pick", ...all);
}

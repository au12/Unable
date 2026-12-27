import type { Flight, Start } from "../game/flight.ts";
import { coach, RANK_NAME, REAL_LANDING, verdict, type Item, type Score } from "../game/score.ts";
import type { Record_, Settings } from "../game/settings.ts";
import { FT } from "../sim/math.ts";
import type { Call } from "../story/calls.ts";
import type { Cockpit } from "../story/cockpit.ts";
import { FIXES } from "../story/track.ts";
import { button, el, put, show } from "./dom.ts";
import { Slider } from "./slider.ts";

export interface Hooks {
  begin(): void;
  retry(): void;
  pick(s: Start): void;
  pause(on: boolean): void;
  home(): void;
  settings(): void;
  watch(): void;
  look(): void;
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
  { id: "runway", name: "Runway", note: "the whole flight" },
  { id: "birds", name: "Birds", note: "from the strike" },
  { id: "river", name: "River", note: "the landing" },
];
const FLAPS = ["0", "1", "2", "3", "FULL"];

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
  private readonly ready: HTMLElement;
  private readonly readyLine: HTMLElement;
  private readonly readyKeys: HTMLElement;
  private readonly tabs: HTMLElement[] = [];
  private readonly results: HTMLElement;
  private readonly paused: HTMLElement;
  private readonly loading: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly loadNote: HTMLElement;
  private readonly pad: HTMLElement;
  private readonly nub: HTMLElement;
  private readonly pauseButton: HTMLElement;
  private readonly viewButton: HTMLElement;
  private readonly slide: HTMLElement;
  private readonly night: HTMLElement;
  private readonly ready2: HTMLElement;
  private readonly watchBar: HTMLElement;
  private captions = true;
  /** Seconds the caption stays, and whose words it holds. */
  private quiet = 0;
  private cabin = false;
  /** That line stays to its end, and what the radio said in the meantime. */
  private firm = false;
  private later: { c: Call; left: number } | null = null;
  private tipSays = "";
  readonly orbiting: HTMLElement;

  constructor(root: HTMLElement, h: Hooks) {
    this.root = root;
    this.h = h;
    this.trim = new Slider({ name: "TRIM", full: "Trim", up: true, middle: true, value: (v) => (Math.abs(v - 0.5) < 0.005 ? "0" : `${v > 0.5 ? "+" : "\u2212"}${Math.abs(v * 20 - 10).toFixed(1)}`), cls: "left top", onMove: (v) => h.trim(v * 2 - 1) });
    this.trim.set(0.5);
    this.throttle = new Slider({ name: "THRUST", full: "Thrust", value: (v) => String(Math.round(v * 100)), dead: "NO THRUST", up: true, cls: "left low", onMove: (v) => h.throttle(v) });
    this.speedbrake = new Slider({ name: "SPEED BRAKE", full: "Speed brake", up: false, cls: "right top", onMove: (v) => h.speedbrake(v) });
    this.flaps = new Slider({ name: "FLAPS", full: "Flaps", up: false, stops: 4, labels: FLAPS, cls: "right low", onMove: (i) => h.flaps(i), onStop: () => h.tick() });
    this.gear = button("key gear", "Landing gear", () => h.gear(), "GEAR");
    this.brakes = button("key brakes", "Brakes", () => h.brakes(), "BRAKES");
    // Anywhere that is not a lever steers, for people who would rather not tilt.
    this.nub = el("div", "nub");
    this.pad = el("div", "pad off", this.nub);
    this.levers = el("div", "levers off", this.pad, this.trim.root, this.throttle.root, this.speedbrake.root, this.flaps.root, this.brakes, this.gear);
    this.steerPad();

    this.who = el("b");
    this.words = el("span");
    this.caption = el("div", "caption off", this.who, this.words);
    this.caption.setAttribute("aria-live", "polite");
    this.tip = el("div", "tip off");

    this.readyLine = el("p", "line");
    this.readyKeys = el("p", "keys");
    const tabs = el("div", "tabs");
    for (const s of STARTS) {
      const b = button("tab", s.name, () => h.pick(s.id), el("b", "", s.name), el("small", "", s.note));
      this.tabs.push(b);
      tabs.append(b);
    }
    this.ready2 = el("div", "go", this.readyLine, this.readyKeys);
    this.ready = el("div", "ready off", el("h1", "", "Unable"), el("p", "what", "January 15, 2009. Geese stop both engines. Put it in the Hudson."), tabs, this.ready2, el("div", "corner", button("quiet", "Settings and help", () => h.settings(), gearIcon())));
    this.ready.addEventListener("click", () => h.begin());
    // A second finger never makes a click, and one thumb may be resting on the glass already.
    this.ready.addEventListener("pointerup", (e) => e.pointerType === "touch" && !e.isPrimary && !(e.target as Element).closest("button") && h.begin());

    this.results = el("div", "results off");
    this.orbiting = el("div", "orbit off");
    this.watchBar = el("div", "watchbar off");
    this.paused = el(
      "div",
      "paused off",
      el("div", "sheet", this.why, button("big", "Go on", () => h.pause(false)), button("mid", "Start over", () => h.retry()), button("mid", "Settings and help", () => h.settings()), button("mid", "Leave this flight", () => h.home())),
    );
    this.pauseButton = button("pause off", "Pause", () => h.pause(true), el("i"), el("i"));
    this.viewButton = button("eye off", "Look from outside", () => h.view(), eyeIcon());
    // While she still slides: what it was worth, and the way back up. Anywhere else goes to the numbers.
    this.slide = el("div", "slide off");
    this.slide.addEventListener("click", () => h.finish());
    this.night = el("div", "night off");
    this.night.addEventListener("click", () => h.finish());

    this.bar = el("i");
    this.loadNote = el("p", "", "January 15, 2009, 3:24 in the afternoon.");
    this.loading = el("div", "loading", el("h1", "", "Unable"), this.loadNote, el("div", "bar", this.bar));
    root.append(this.night, this.orbiting, this.levers, this.slide, this.caption, this.tip, this.pauseButton, this.viewButton, this.ready, this.results, this.watchBar, this.paused, this.loading);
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

  /** The screen before a flight: the runway or the river is already out there, waiting. */
  showReady(s: Settings, start: Start, how: string, keys: string) {
    show(this.ready, true);
    show(this.results, false);
    this.showPaused(false);
    show(this.pauseButton, false);
    show(this.viewButton, false);
    show(this.slide, false);
    show(this.watchBar, false);
    show(this.orbiting, false);
    this.levers.classList.add("idle");
    show(this.levers, true);
    STARTS.forEach((x, i) => this.tabs[i].classList.toggle("on", x.id === start));
    this.readyLine.innerHTML = "";
    for (const part of how.split("\n")) this.readyLine.append(el("span", "", part));
    put(this.readyKeys, keys);
    this.captions = s.captions;
    this.say(null);
    this.coachLine("");
  }

  showFlying(touchStick: boolean) {
    show(this.ready, false);
    show(this.results, false);
    this.showPaused(false);
    show(this.watchBar, false);
    show(this.orbiting, false);
    show(this.levers, true);
    this.levers.classList.remove("idle");
    show(this.pad, touchStick);
    show(this.slide, false);
    show(this.viewButton, true);
    show(this.pauseButton, true);
  }

  private readonly why = el("h2", "", "Paused");
  /** Nothing to press while the picture is being made again. */
  busy(why: string) {
    put(this.why, why || "Paused");
    this.paused.classList.toggle("busy", !!why);
  }
  showPaused(on: boolean) {
    show(this.paused, on);
    this.root.classList.toggle("is-paused", on);
  }

  hideFlying() {
    show(this.levers, false);
    show(this.viewButton, false);
    this.coachLine("");
  }
  /** Black. The radio goes on. */
  black(on: boolean) {
    show(this.night, on);
  }
  showSlide(f: Flight, s: Score | null) {
    if (!this.slide.classList.contains("off")) return;
    this.slide.innerHTML = "";
    this.slide.dataset.rank = s?.rank ?? "safe";
    const name = s ? RANK_NAME[s.rank] : f.struck ? "BACK" : "TOO SOON";
    this.slide.append(el("h2", "", name, s ? el("span", "", String(s.points)) : null), this.again(f, ""), el("p", "", "Tap for the numbers"));
    show(this.slide, true);
  }

  /** The same button in the same place on both screens. */
  private again(f: Flight, how: string) {
    return button("again", "Again", () => this.h.retry(), el("b", "", "Again"), el("small", "", how || STARTS.find((x) => x.id === f.start)!.note));
  }

  /** Follow the airplane. */
  sync(f: Flight) {
    const { c, a } = f;
    this.trim.set((c.trim + 1) / 2);
    this.throttle.set(c.throttle);
    this.speedbrake.set(c.speedbrake);
    this.flaps.set(c.flaps / 4);
    this.gear.dataset.s = a.gear > 0.98 ? "down" : a.gear < 0.02 ? "up" : "moving";
    this.brakes.dataset.s = c.brakes ? "on" : "off";
    show(this.brakes, (!f.struck && a.ra < 60) || f.ending === "runway");
    // Nobody lowers the wheels for a river.
    show(this.gear, !f.committed || a.gear > 0.02);
    this.throttle.root.classList.toggle("dead", f.struck);
  }
  /** Once a frame, on every screen. */
  tick(dt: number) {
    if (this.later) this.later.left -= dt;
    if (this.quiet > 0 && (this.quiet -= dt) <= 0) this.say(null);
  }
  /** How far in from the side of the screen the levers reach, as a share of its width. */
  edge(): number {
    return this.throttle.root.getBoundingClientRect().right / Math.max(innerWidth, 1);
  }

  say(c: Call | null) {
    if (c && this.cabin && this.firm) {
      this.later = { c, left: c.dur };
      return;
    }
    this.later = null;
    if (!c || !this.captions || !this.results.classList.contains("off")) {
      show(this.caption, false);
      this.quiet = 0;
      this.cabin = false;
      return;
    }
    this.cabin = false;
    this.caption.classList.remove("cabin");
    put(this.who, c.who);
    put(this.words, c.cap);
    this.caption.classList.toggle("own", c.who === "Cactus 1549");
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
    if (!this.captions) return;
    put(this.who, `${w.who}, from the cockpit transcript`);
    put(this.words, w.text);
    this.caption.classList.remove("own");
    this.caption.classList.add("cabin");
    show(this.caption, true);
    this.cabin = true;
    this.firm = !!w.firm;
    this.quiet = 9;
  }

  coachLine(s: string) {
    // Asked every frame, and new only a few times a flight.
    if (s === this.tipSays) return;
    this.tipSays = s;
    if (s) this.tip.innerHTML = "";
    if (s) this.tip.append(...s.split("|").map((x, i) => el(i % 2 ? "b" : "span", "", x)));
    show(this.tip, !!s);
  }

  showResults(f: Flight, s: Score | null, rec: { r: Record_; best: boolean } | null, wreck: boolean, how: string) {
    show(this.slide, false);
    show(this.pauseButton, false);
    const d = f.a.touchdown;
    const r = this.results;
    r.innerHTML = "";
    const water = f.ending === "water" && s && d;
    const early = !f.struck && (f.ending === "water" || f.ending === "runway");
    const title = water ? RANK_NAME[s.rank] : early ? "TOO SOON" : f.ending === "runway" ? "BACK" : "CRASH";
    r.dataset.rank = water ? s.rank : early ? "safe" : f.ending === "runway" ? "good" : "crash";
    const head = el("header", "", el("h2", "", title), water ? el("strong", "", String(s.points)) : null, el("p", "", verdict(f.ending!, s, f.struck)));
    r.append(head);
    if (water) {
      const row = (k: Item, name: string, mine: string, real: string) => {
        const bar = el("i");
        bar.style.width = `${s.grades[k]}%`;
        return el("tr", s.worst === k && s.points < 95 ? "worst" : "", el("th", "", name), el("td", "mine", mine), el("td", "bar", bar), el("td", "real", real));
      };
      const side = (v: number) => (Math.abs(v) < 0.95 ? "level" : `${Math.abs(v).toFixed(0)}\u00b0 ${v > 0 ? "right" : "left"}`);
      const t = el(
        "table",
        "",
        el("tr", "", el("th"), el("td", "mine", "you"), el("td"), el("td", "real", "the real one")),
        row("speed", "Speed", `${d.kt.toFixed(0)} kt`, String(REAL_LANDING.kt)),
        row("sink", "Sink", `${Math.max(0, d.fpm).toFixed(0)} ft/min`, String(REAL_LANDING.fpm)),
        row("nose", "Nose", `${Math.abs(d.pitch).toFixed(0)}\u00b0 ${d.pitch < -0.5 ? "down" : "up"}`, `${REAL_LANDING.pitch}`),
        row("wings", "Wings", side(d.roll), "level"),
      );
      r.append(el("section", "numbers", t, el("p", "rule", s.passed ? "Under 120 knots and under 250 feet a minute." : "Your worst number is your score. The mark on the bars is GOOD: under 120 kt, under 250 ft/min.")));
      r.append(el("section", "path", sideView(f)));
      r.append(el("p", "coach", el("small", "", "Next time"), coach(s, d, f.tail)));
    } else if (early) r.append(el("p", "coach", "Climb away and follow the hoops. The birds come after about six miles."));
    else r.append(el("p", "coach", f.ending === "runway" ? `You touched down at ${d ? d.kt.toFixed(0) : "?"} knots, ${Math.round(f.since)} seconds after the birds.` : crashAdvice(f)));
    const foot = el("footer", "", this.again(f, how));
    const more = el("div", "more", button("mid", "Watch it", () => this.h.watch()), wreck ? null : button("mid", "Look around", () => this.h.look()));
    for (const x of STARTS) if (x.id !== f.start) more.append(button("mid", x.name, () => this.h.pick(x.id)));
    foot.append(more);
    if (rec) {
      const bits = [rec.best && rec.r.best && rec.r.best.points >= 40 ? "Your best yet." : rec.r.best && rec.r.best.points >= 10 ? `Best ${rec.r.best.points}` : "", rec.r.row > 1 ? `${rec.r.row} safe in a row` : rec.r.longest > 1 ? `Longest run ${rec.r.longest}` : "", `Try ${rec.r.tries}`];
      foot.append(el("p", "tally", bits.filter(Boolean).join("  \u00b7  ")));
    }
    r.append(foot);
    this.say(null);
    show(r, true);
  }

  showLook(on: boolean, label = "Drag to look around") {
    show(this.orbiting, on);
    show(this.watchBar, on);
    if (on) {
      show(this.results, false);
      this.watchBar.innerHTML = "";
      this.watchBar.append(el("span", "", label), button("mid", "Back", () => this.h.look()), button("mid", "Again", () => this.h.retry()));
    }
  }
  backToResults() {
    show(this.orbiting, false);
    show(this.watchBar, false);
    show(this.results, true);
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

const crashAdvice = (f: Flight) =>
  f.ending === "bridge" ? "Cross it high, or go well under it." : f.start === "runway" && !f.struck ? "Flaps down one notch, throttle all the way up, and pull at 140 knots." : "The river is the only runway long enough. Turn down it early and stay over it.";

function gearIcon() {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.innerHTML = '<path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" />';
  return s;
}

/** The last stretch from the side: this landing, and the real one. */
function sideView(f: Flight): SVGSVGElement {
  const W = 330;
  const H = 132;
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", `0 0 ${W} ${H}`);
  s.setAttribute("role", "img");
  s.setAttribute("aria-label", "Height over the last mile and a half: this landing and the real one");
  const end = f.tail.length ? f.tail[f.tail.length - 1][0] : 0;
  const span = 2600;
  const top = 400;
  const X = (back: number) => W - 6 - (back / span) * (W - 12);
  const Y = (ft: number) => H - 16 - (Math.min(ft, top * 1.1) / top) * (H - 26);
  const path = (pts: [number, number][], cls: string) => {
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("class", cls);
    p.setAttribute("d", pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(""));
    s.append(p);
  };
  const text = (x: number, y: number, t: string, cls: string, a = "start") => {
    const e = document.createElementNS("http://www.w3.org/2000/svg", "text");
    e.setAttribute("x", String(x));
    e.setAttribute("y", String(y));
    e.setAttribute("class", cls);
    e.setAttribute("text-anchor", a);
    e.textContent = t;
    s.append(e);
  };
  path([[4, H - 16], [W - 4, H - 16]], "water");
  const last = FIXES[FIXES.length - 1].s;
  path(FIXES.filter((q) => q.s > last - span).map((q) => [X(last - q.s), Y(q.z / FT)]), "real");
  path(f.tail.filter((q) => q[0] > end - span && q[1] < top * 1.08).map((q) => [X(end - q[0]), Y(q[1])]), "mine");
  for (let k = f.tail.length - 1; k > 0; k--) {
    const [d, ft, kt] = f.tail[k];
    if (kt >= 120 && f.tail[k][1] > 3 && f.tail[Math.min(k + 1, f.tail.length - 1)][2] < 120) {
      const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c.setAttribute("cx", X(end - d).toFixed(1));
      c.setAttribute("cy", Y(ft).toFixed(1));
      c.setAttribute("r", "3.2");
      s.append(c);
      text(X(end - d) - 6, Y(ft) - 7, `120 kt at ${ft.toFixed(0)} ft`, "mark", "end");
      break;
    }
  }
  // Each line says whose it is, where the two are farthest apart.
  const label = (pts: readonly (readonly [number, number])[], t: string, cls: string, up: number) => {
    const q = pts.find(([x]) => x > W * 0.12);
    // Never down among the words under the water line.
    if (q) text(q[0], Math.max(11, q[1] + (q[1] > H - 46 ? -6 : up)), t, cls);
  };
  const theirs = FIXES.filter((q) => q.s > last - span).map((q) => [X(last - q.s), Y(q.z / FT)] as const);
  const mine = f.tail.filter((q) => q[0] > end - span && q[1] < top * 1.08).map((q) => [X(end - q[0]), Y(q[1])] as const);
  const above = (mine.find(([x]) => x > W * 0.12)?.[1] ?? 0) < (theirs.find(([x]) => x > W * 0.12)?.[1] ?? 0);
  label(theirs, "the real one", "dim", above ? 14 : -6);
  label(mine, "you", "you", above ? -6 : 14);
  text(6, H - 4, "1.6 miles out", "dim");
  text(W - 6, H - 4, "touchdown", "dim", "end");
  return s;
}

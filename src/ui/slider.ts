import { clamp } from "../sim/math.ts";
import { el, put } from "./dom.ts";

export interface SliderOptions {
  /** Which panel this is: its pictures are public/controls/KIND.webp and KIND-lever.webp. */
  kind: "thrust" | "flaps" | "speedbrake" | "trim";
  /** Where the middle of the lever stands at the top and at the bottom of its slot. A panel is 60 of these wide. */
  slot: readonly [top: number, bottom: number];
  /** Engraved on the panel, in full. Two words stand on two lines. */
  name: string;
  /** For people who listen to the screen. */
  full: string;
  /** What the little window in the panel says. */
  value?(v: number): string;
  /** Words at the ends of the slot, top and bottom, for a lever without stops. */
  ends?: readonly [string, string];
  /** Which way is more: up for throttle and trim, down for flaps and speedbrake, as in the cockpit. */
  up: boolean;
  /** Stops along the way, or 0 for smooth travel. */
  stops?: number;
  /** What each stop is called, beside its line. The one it stands at is lit. */
  labels?: string[];
  /** What it says once it does nothing anymore. */
  dead?: string;
  cls: string;
  onMove(v: number): void;
  onStop?(i: number): void;
}

/** Seconds until a lever that nobody touches steps back. */
const REST = 4;

/**
 * A lever under a thumb. It moves by how far the thumb moves, from wherever the thumb lands, so
 * nothing jumps and nobody has to look.
 */
export class Slider {
  readonly root: HTMLElement;
  value = 0;
  private readonly knob: HTMLElement;
  private readonly note: HTMLElement;
  private readonly o: SliderOptions;
  private readonly marks: HTMLElement[] = [];
  private called = false;
  private notch = -1;
  /** The trim wheel's rim, in eight steps from one rib to the next. */
  private strip: HTMLElement | null = null;
  /** Seconds since anybody touched it. */
  private rest = 0;
  private held: number | null = null;
  private y0 = 0;
  private v0 = 0;
  private stop = 0;

  constructor(o: SliderOptions) {
    this.o = o;
    this.note = el("small");
    this.knob = o.kind === "trim" ? el("div", "wheel", (this.strip = el("i"))) : el("div", "knob");
    const face = el("div", "face", el("b", "", o.name), o.value ? this.note : null, el("i", "goal"));
    this.root = el("div", `slider ${o.kind} ${o.cls}`, face);
    this.root.style.setProperty("--s0", String(o.slot[0]));
    this.root.style.setProperty("--s1", String(o.slot[1] - o.slot[0]));
    this.root.setAttribute("role", "slider");
    this.root.setAttribute("aria-label", o.full);
    this.root.setAttribute("aria-orientation", "vertical");
    this.root.setAttribute("aria-valuemin", "0");
    this.root.setAttribute("aria-valuemax", "1");
    if (o.stops) for (let i = 0; i <= o.stops; i++) face.append(this.mark(i / o.stops, o.labels?.[i] ?? ""));
    o.ends?.forEach((x, i) => face.append(el("i", i ? "end last" : "end", x)));
    face.append(this.knob);
    if (o.kind === "trim") face.append(el("i", "index"));
    if (o.dead) face.append(el("em", "", o.dead));
    this.root.addEventListener("pointerdown", (e) => {
      if (this.held !== null) return;
      this.held = e.pointerId;
      this.root.setPointerCapture(e.pointerId);
      this.y0 = e.clientY;
      this.v0 = this.value;
      this.wake();
      this.root.classList.add("held");
      e.preventDefault();
    });
    this.root.addEventListener("pointermove", (e) => {
      if (e.pointerId !== this.held) return;
      const run = ((o.slot[1] - o.slot[0]) / 60) * this.root.clientWidth;
      const d = ((this.y0 - e.clientY) / Math.max(run, 1)) * (this.o.up ? 1 : -1);
      this.move(clamp(this.v0 + d, 0, 1), true);
    });
    const drop = (e: PointerEvent) => {
      if (e.pointerId !== this.held) return;
      this.held = null;
      this.root.classList.remove("held");
      if (this.o.stops) this.set(this.stop / this.o.stops);
    };
    this.root.addEventListener("pointerup", drop);
    this.root.addEventListener("pointercancel", drop);
    this.set(0);
  }

  /** Nobody needs it now, so it steps back. */
  tick(dt: number) {
    if (this.held !== null || this.called || this.rest > REST) return;
    if ((this.rest += dt) > REST) this.root.classList.add("asleep");
  }
  private wake() {
    if (this.rest > REST) this.root.classList.remove("asleep");
    this.rest = 0;
  }

  private mark(p: number, name: string): HTMLElement {
    const m = Object.assign(el("i", "stop", name), { style: `--p:${p}` });
    m.setAttribute("aria-hidden", "true");
    this.marks.push(m);
    return m;
  }

  /**
   * The words on the glass name this lever: it lights up, and so does the place to put it. `notch` is a stop, or 0 to 1
   * for a lever without stops. Asked every frame.
   */
  call(on: boolean, notch = -1) {
    if (on === this.called && notch === this.notch) return;
    this.called = on;
    this.wake();
    this.notch = notch;
    this.root.classList.toggle("called", on);
    const goal = on && notch >= 0;
    this.root.classList.toggle("aimed", goal);
    if (goal) {
      const p = this.o.stops ? notch / this.o.stops : notch;
      this.root.style.setProperty("--g", String(this.o.up ? 1 - p : p));
    }
    this.marks.forEach((m, i) => m.classList.toggle("lit", goal && i === notch));
  }

  private move(v: number, mine: boolean) {
    this.value = v;
    if (this.o.stops) {
      const s = Math.round(v * this.o.stops);
      if (s !== this.stop) {
        this.stop = s;
        this.o.onStop?.(s);
        if (mine) this.o.onMove(s);
      }
    } else if (mine) this.o.onMove(v);
    this.paint();
  }

  /** Follow the airplane when something else moved the lever. */
  set(v: number) {
    if (this.held !== null) return;
    if (Math.abs(v - this.value) > 0.004) this.wake();
    this.value = v;
    if (this.o.stops) this.stop = Math.round(v * this.o.stops);
    this.paint();
  }

  private paint() {
    const v = this.o.up ? 1 - this.value : this.value;
    this.root.style.setProperty("--v", String(v));
    // Forty-eight units of radius, a rib every 0.115 of it.
    if (this.strip) this.strip.style.transform = `translateY(${-12.5 * (Math.round((v * (this.o.slot[1] - this.o.slot[0]) * 8) / 5.52) & 7)}%)`;
    if (this.o.value) put(this.note, this.o.value(this.value));
    if (this.o.labels) {
      this.marks.forEach((m, i) => m.classList.toggle("under", i === this.stop));
      this.root.setAttribute("aria-valuetext", this.o.labels[this.stop] ?? "");
    }
    this.root.setAttribute("aria-valuenow", this.value.toFixed(2));
  }
}

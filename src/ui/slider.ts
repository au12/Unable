import { clamp } from "../sim/math.ts";
import { el, put } from "./dom.ts";

export interface SliderOptions {
  /** On the lever, in full. Two words stand on two lines. */
  name: string;
  /** For people who listen to the screen. */
  full: string;
  /** What the lever says it stands at. Without it the word at the stop, or nothing. */
  value?(v: number): string;
  /** A line across the middle, for levers that rest there. */
  middle?: boolean;
  /** Which way is more: up for throttle and trim, down for flaps and speedbrake, as in the cockpit. */
  up: boolean;
  /** Stops along the way, or 0 for smooth travel. */
  stops?: number;
  /** What each stop is called: on the lever, and beside its line. */
  labels?: string[];
  /** What it says once it does nothing anymore. */
  dead?: string;
  cls: string;
  onMove(v: number): void;
  onStop?(i: number): void;
}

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
  private held: number | null = null;
  private y0 = 0;
  private v0 = 0;
  private stop = 0;

  constructor(o: SliderOptions) {
    this.o = o;
    this.note = el("small");
    this.knob = el("div", "knob", el("b", "", o.name), this.note, o.dead ? el("em", "", o.dead) : null);
    this.root = el("div", `slider ${o.cls}${o.middle ? " middle" : ""}`);
    this.root.setAttribute("role", "slider");
    this.root.setAttribute("aria-label", o.full);
    this.root.setAttribute("aria-orientation", "vertical");
    this.root.setAttribute("aria-valuemin", "0");
    this.root.setAttribute("aria-valuemax", "1");
    if (o.stops) for (let i = 0; i <= o.stops; i++) this.root.append(this.mark(i / o.stops, o.labels?.[i] ?? ""));
    this.root.append(this.knob);
    this.root.addEventListener("pointerdown", (e) => {
      if (this.held !== null) return;
      this.held = e.pointerId;
      this.root.setPointerCapture(e.pointerId);
      this.y0 = e.clientY;
      this.v0 = this.value;
      this.root.classList.add("held");
      e.preventDefault();
    });
    this.root.addEventListener("pointermove", (e) => {
      if (e.pointerId !== this.held) return;
      const run = this.root.clientHeight - this.knob.offsetHeight;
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
    this.notch = notch;
    this.root.classList.toggle("called", on);
    const goal = on && notch >= 0;
    this.root.classList.toggle("goal", goal);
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
    this.value = v;
    if (this.o.stops) this.stop = Math.round(v * this.o.stops);
    this.paint();
  }

  private paint() {
    this.knob.style.setProperty("--v", String(this.o.up ? 1 - this.value : this.value));
    put(this.note, this.o.value?.(this.value) ?? this.o.labels?.[this.stop] ?? "");
    if (this.o.labels) {
      this.marks.forEach((m, i) => m.classList.toggle("under", i === this.stop));
      this.root.setAttribute("aria-valuetext", this.o.labels[this.stop] ?? "");
    }
    this.root.setAttribute("aria-valuenow", this.value.toFixed(2));
  }
}

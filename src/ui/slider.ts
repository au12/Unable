import { clamp } from "../sim/math.ts";
import { el, put } from "./dom.ts";

export interface SliderOptions {
  /** On the lever, short as in the cockpit. */
  name: string;
  /** The same in full, for people who listen to the screen. */
  full: string;
  /** Which way is more: up for throttle and trim, down for flaps and speedbrake, as in the cockpit. */
  up: boolean;
  /** Stops along the way, or 0 for smooth travel. */
  stops?: number;
  /** Springs back to this when let go. */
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
  private held: number | null = null;
  private y0 = 0;
  private v0 = 0;
  private stop = 0;

  constructor(o: SliderOptions) {
    this.o = o;
    this.note = el("small");
    this.knob = el("div", "knob", el("b", "", o.name), this.note, o.dead ? el("em", "", o.dead) : null);
    this.root = el("div", `slider ${o.cls}`, this.knob);
    this.root.setAttribute("role", "slider");
    this.root.setAttribute("aria-label", o.full);
    this.root.setAttribute("aria-orientation", "vertical");
    this.root.setAttribute("aria-valuemin", "0");
    this.root.setAttribute("aria-valuemax", "1");
    if (o.stops) for (let i = 0; i <= o.stops; i++) this.root.append(Object.assign(el("i", "stop"), { style: `--p:${i / o.stops}` }));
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

  // STUB:slider, Kenji's lights it properly
  call(on: boolean, notch?: number) {
    this.root.classList.toggle("called", on);
    if (this.o.stops) this.root.querySelectorAll<HTMLElement>(".stop").forEach((e, i) => e.classList.toggle("target", on && i === notch));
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
    if (this.o.labels) {
      put(this.note, this.o.labels[this.stop] ?? "");
      this.root.setAttribute("aria-valuetext", this.o.labels[this.stop] ?? "");
    }
    this.root.setAttribute("aria-valuenow", this.value.toFixed(2));
  }
}

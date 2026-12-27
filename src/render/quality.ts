import { clamp } from "../sim/math.ts";

/**
 * Keeps frames on time by choosing how sharp to draw. The screen's own beat is measured, so a phone
 * that holds everything to 30 to save its battery is not mistaken for a slow one. It gives way within
 * half a second, by as much as the lateness asks for, and it never tries for more near the water.
 */
export class Quality {
  /** Share of full sharpness to hold, or 0 to decide by itself. */
  fixed: number;
  /** Pixels drawn per CSS pixel. */
  scale: number;
  readonly best: number;
  /** For the report: how often the picture had to give way, and the frame rate. */
  drops = 0;
  fps = 60;
  /** Five seconds a line while flying: frames a second, share of late frames, sharpness. For the report. */
  readonly history: { fps: number; late: number; scale: number }[] = [];
  /** When fewer pixels did not help: leave something else out, or put it back. False if there is nothing more to do. */
  thinner: (out: boolean) => boolean = () => false;
  /** How long frames took when something was last left out, to see whether that helped. */
  private tried = 0;
  private hN = 0;
  private hT = 0;
  private hLate = 0;
  private readonly canvas: HTMLCanvasElement;
  /** Seconds a frame takes here when nothing is late. */
  private beat = 1 / 60;
  /** The least that can be, by the screen: a 90 Hz one has no even 60, only 90 or 45. */
  private floor = 1 / 60;
  private ceiling: number;
  private n = 0;
  private sum = 0;
  private late = 0;
  private good = 0;
  /** Seconds of clean running before trying a sharper picture. Doubles each time that was a mistake. */
  private patience = 10;
  /** Where the picture stood before a run of drops, and how long frames took there. */
  private was: { scale: number; mean: number; ceiling: number; tries: number } | null = null;
  private near = 1;
  private readonly out = { width: 0, height: 0 };

  /** `most`: pixels drawn per CSS pixel, at the sharpest. Two is past what eyes ask of a moving river. More only makes heat. */
  constructor(canvas: HTMLCanvasElement, fixed: number, most = 2, start = 0) {
    this.canvas = canvas;
    this.fixed = fixed;
    const d = globalThis.devicePixelRatio || 1;
    this.best = Math.min(d, most < 2 ? most : 3);
    this.ceiling = Math.min(d, most);
    this.scale = clamp(start || this.ceiling, 0.7, this.ceiling);
  }

  /** The screen's own beat in milliseconds. From 105 Hz up every other beat is drawn, which is 60 or so again. */
  screen(ms: number) {
    this.beat = this.floor = ms > 9.6 && ms < 15 ? ms / 1000 : 1 / 60;
  }

  /** `height`: meters above the river. Low down the water fills the picture and costs twice as much. */
  tick(dt: number, live: boolean, height = 1e3) {
    if (dt <= 0) return;
    this.fps += (1 / dt - this.fps) * 0.03;
    if (live) {
      this.hN++;
      this.hT += dt;
      if (dt > this.beat * 1.4) this.hLate++;
      if (this.hT >= 5) {
        this.history.push({ fps: this.hN / this.hT, late: this.hLate / this.hN, scale: this.scale });
        if (this.history.length > 240) this.history.shift();
        this.hN = this.hT = this.hLate = 0;
      }
    }
    if (!live || this.fixed) {
      this.n = this.sum = this.late = 0;
      if (!live) this.near = 1;
      return;
    }
    // Only for a phone that has already had to give way once.
    this.near = !this.drops || height > 130 ? 1 : height < 45 ? 0.78 : 0.88;
    this.n++;
    this.sum += dt;
    if (dt > this.beat * 1.4) this.late++;
    if (this.sum < 0.75 && !(this.late > 7 && this.late > this.n * 0.5)) return;
    const mean = this.sum / this.n;
    const share = this.late / this.n;
    this.sum = this.late = this.n = 0;
    // Faster than we thought it could be: the battery saver went off.
    if (mean < this.beat * 0.7) this.beat = Math.max(mean, this.floor);
    if (share <= 0.05) {
      this.was = null;
      this.good += 0.75;
      if (this.good > this.patience && height > 200 && this.scale < this.ceiling * 0.99) {
        this.scale = Math.min(this.ceiling, this.scale * 1.08);
        this.good = 0;
      }
      return;
    }
    this.good = 0;
    const w = this.was;
    if (w && w.tries >= 2 && mean > w.mean * 0.96) {
      // A quarter of the pixels and not a bit faster: it is not the picture that is slow.
      this.scale = w.scale;
      this.ceiling = w.ceiling;
      this.was = null;
      if (this.tried && mean > this.tried * 0.96) {
        // Nor did fewer shapes: a battery saver holds it to 30, or something else keeps the phone busy. They come back.
        this.thinner(false);
        this.tried = 0;
        this.beat = mean;
      } else if (this.thinner(true)) this.tried = mean;
      else this.beat = mean;
      return;
    }
    if (w) w.tries++;
    else this.was = { scale: this.scale, mean, ceiling: this.ceiling, tries: 1 };
    this.drops++;
    if (this.scale > this.ceiling * 0.9) this.ceiling = this.scale * 0.95;
    this.patience = Math.min(80, this.patience * 1.6);
    this.scale = Math.max(0.7, this.scale * clamp(Math.sqrt((0.86 * this.beat) / mean), 0.72, 0.93));
  }

  /** Size the canvas for this frame. */
  fit() {
    const k = this.fixed ? clamp(this.fixed, 0.3, 1) * this.best : this.scale * this.near;
    const c = this.canvas;
    const w = Math.max(2, Math.round(c.clientWidth * k));
    const h = Math.max(2, Math.round(c.clientHeight * k));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    this.out.width = w;
    this.out.height = h;
    return this.out;
  }
}

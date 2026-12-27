import { clamp } from "../sim/math.ts";

/**
 * Keeps the picture smooth by choosing how sharp to draw it. It starts where the screen suggests,
 * steps down as soon as frames run late, and tries one step up again after a long good stretch.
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
  private readonly canvas: HTMLCanvasElement;
  private late = 0;
  private n = 0;
  private good = 0;
  private ceiling: number;
  private readonly out = { width: 0, height: 0 };
  private worst = 0;

  constructor(canvas: HTMLCanvasElement, fixed: number) {
    this.canvas = canvas;
    this.fixed = fixed;
    const d = globalThis.devicePixelRatio || 1;
    this.best = Math.min(d, 3);
    // Two pixels per point is past what eyes ask of a moving river; start there on dense screens.
    this.scale = Math.min(d, 2);
    this.ceiling = this.best;
  }

  tick(dt: number, live: boolean) {
    if (dt <= 0) return;
    this.fps += (1 / dt - this.fps) * 0.03;
    if (!live || this.fixed) return;
    this.n++;
    if (dt > 0.0215) this.late++;
    this.worst = Math.max(this.worst, dt);
    if (this.n < 50) return;
    const share = this.late / this.n;
    if (share > 0.22) {
      this.drops++;
      this.ceiling = this.scale;
      this.scale = Math.max(0.6, this.scale * (share > 0.7 ? 0.75 : 0.86));
      this.good = 0;
    } else if (share < 0.02) {
      if (++this.good > 9 && this.scale < this.ceiling * 0.99) {
        this.scale = Math.min(this.ceiling * 0.97, this.scale * 1.12);
        this.good = 0;
      }
    } else this.good = 0;
    this.n = this.late = 0;
    this.worst = 0;
  }

  /** Size the canvas for this frame. */
  fit() {
    const k = this.fixed ? clamp(this.fixed, 0.3, 1) * this.best : this.scale;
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

import type { Controls } from "../sim/airplane.ts";
import { approach, clamp, DEG } from "../sim/math.ts";

export type Way = "tilt" | "touch" | "mouse" | "keys" | "pad";

/**
 * Takes the tremor out of a hand and leaves the movement in (the One Euro filter). At rest it is some 40 milliseconds
 * behind, in a quick pull under ten.
 */
class Steady {
  on = false;
  private x = 0;
  private v = 0;
  next(x: number, dt: number): number {
    if (!this.on || dt <= 0) {
      if (!this.on) {
        this.x = x;
        this.v = 0;
      }
      this.on = true;
      return this.x;
    }
    const mix = (hz: number) => 1 - Math.exp(-2 * Math.PI * hz * dt);
    this.v += ((x - this.x) / dt - this.v) * mix(2);
    this.x += (x - this.x) * mix(4 + 0.4 * (Math.abs(this.v) / DEG));
    return this.x;
  }
}
/** The middle is half a degree wide, without an edge to feel. */
const MIDDLE = 0.5 * DEG;
const soft = (x: number) => Math.sign(x) * (Math.sqrt(x * x + MIDDLE * MIDDLE) - MIDDLE);

/**
 * Turns whatever the player holds into a stick. Tilt reads the direction of gravity, so it works in
 * any chair and at any angle: wherever the phone was when the flight started is the middle.
 */
export class Input {
  /** Which way is in use now. */
  way: Way = "keys";
  /** Degrees of tilt for full stick. */
  full = 26;
  invert = false;
  /** Stick position, before it goes to the airplane. */
  pitch = 0;
  roll = 0;
  /** True once the motion sensor has spoken. */
  tilting = false;
  /** Raw gravity in screen axes: right, up, out of the glass. */
  readonly up = { x: 0, y: 0.7, z: 0.7 };
  readonly keys = new Set<string>();
  /** Set by the on-screen stick while a thumb is on it. */
  touch: { x: number; y: number } | null = null;
  mouse: { x: number; y: number } | null = null;
  /** Something wants attention: a tap on flaps, gear and so on. */
  onAction: (a: Action) => void = () => {};
  private zeroPitch = 45 * DEG;
  private zeroRoll = 0;
  private padHeld = 0;
  /** A game controller is there. Browsers say so only once a button on it was pressed. */
  hasPad = false;
  /** One came, or went: out of reach, or its battery is flat. */
  onPad: (there: boolean) => void = () => {};

  listen(target: Window) {
    // The phone apps measure tilt themselves, with less delay, and say which way is up in the glass's axes.
    (globalThis as unknown as { unableTilt: (x: number, y: number, z: number) => void }).unableTilt = (x, y, z) => {
      this.native = true;
      this.heard(x, y, z);
    };
    target.addEventListener("deviceorientation", (e) => {
      if (this.native || e.beta === null || e.gamma === null) return;
      this.gravity(e.beta * DEG, e.gamma * DEG, screen.orientation?.angle ?? (target as unknown as { orientation?: number }).orientation ?? 0);
    });
    target.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.closest?.("input, select, textarea")) return;
      const a = KEYS[e.code];
      if (a) {
        if (!e.repeat || /^(trim|throttle)/.test(a)) this.onAction(a);
        e.preventDefault();
      } else if (STICK[e.code]) {
        this.keys.add(STICK[e.code]);
        this.way = "keys";
        e.preventDefault();
      }
    });
    target.addEventListener("keyup", (e) => STICK[e.code] && this.keys.delete(STICK[e.code]));
    target.addEventListener("blur", () => this.keys.clear());
  }

  /** Orientation angles to "which way is up" on the glass, whichever way it is turned. */
  gravity(beta: number, gamma: number, angle: number) {
    const x = -Math.cos(beta) * Math.sin(gamma);
    const y = Math.sin(beta);
    const z = Math.cos(beta) * Math.cos(gamma);
    const a = angle * DEG;
    const c = Math.cos(a);
    const s = Math.sin(a);
    this.heard(x * c - y * s, x * s + y * c, z);
  }

  private readonly steadyP = new Steady();
  private readonly steadyR = new Steady();
  private native = false;
  /** Readings a second, for the report. */
  rate = 0;
  private count = 0;
  private since = 0;
  private heard(x: number, y: number, z: number) {
    this.count++;
    const now = performance.now();
    if (now - this.since > 1000) {
      this.rate = this.since && now - this.since < 3000 ? Math.round((this.count * 1000) / (now - this.since)) : 0;
      this.count = 0;
      this.since = now;
    }
    this.up.x = x;
    this.up.y = y;
    this.up.z = z;
    if (!this.tilting) {
      this.tilting = true;
      this.center();
    }
  }

  /** How far the top edge leans back, and how far the left edge is lifted, radians. */
  private lean() {
    const { x, y, z } = this.up;
    return { p: Math.atan2(z, y), r: Math.asin(clamp(x, -1, 1)) };
  }

  /** This is how I hold it. */
  center() {
    this.steadyP.on = this.steadyR.on = false;
    const l = this.lean();
    this.zeroPitch = l.p;
    this.zeroRoll = Math.abs(l.r) < 25 * DEG ? l.r : 0;
  }

  private settling = 0;
  private sumP = 0;
  private sumR = 0;
  private samples = 0;
  /** The tap that starts a flight jolts the phone. So the middle is the average of the half second after it. */
  centerSoon() {
    this.center();
    this.settling = 0.55;
    this.sumP = this.sumR = this.samples = 0;
  }
  private settle(dt: number) {
    this.settling -= dt;
    // The first tenth is the jolt itself.
    if (this.settling < 0.45) {
      const l = this.lean();
      this.sumP += l.p;
      this.sumR += l.r;
      this.samples++;
    }
    if (this.settling > 0 || !this.samples) return;
    this.steadyP.on = this.steadyR.on = false;
    this.zeroPitch = this.sumP / this.samples;
    const r = this.sumR / this.samples;
    this.zeroRoll = Math.abs(r) < 25 * DEG ? r : 0;
  }

  /** Ask iPhones for the motion sensor. Must follow a tap. */
  async askForTilt(): Promise<boolean> {
    const D = (globalThis as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    if (!D) return false;
    if (!D.requestPermission) return true;
    try {
      return (await D.requestPermission()) === "granted";
    } catch {
      return false;
    }
  }

  /** Read the stick for this frame. */
  sample(c: Controls, dt: number) {
    this.pad();
    let p = 0;
    let r = 0;
    if (this.way === "tilt" && this.settling > 0) this.settle(dt);
    else if (this.way === "tilt") {
      const l = this.lean();
      const f = this.full * DEG;
      // Pull the top edge toward you, like a stick, and the nose comes up. Right edge down banks right.
      let dp = this.zeroPitch - l.p;
      dp = Math.atan2(Math.sin(dp), Math.cos(dp));
      p = soft(this.steadyP.next(dp, dt)) / f;
      r = soft(this.steadyR.next(this.zeroRoll - l.r, dt)) / (f * 1.25);
    } else if (this.way === "touch") {
      p = this.touch?.y ?? 0;
      r = this.touch?.x ?? 0;
    } else if (this.way === "mouse") {
      p = this.mouse?.y ?? 0;
      r = this.mouse?.x ?? 0;
    } else if (this.way === "pad") {
      p = this.padP;
      r = this.padR;
    } else {
      const k = this.keys;
      const wp = +k.has("up") - +k.has("down");
      const wr = +k.has("right") - +k.has("left");
      p = approach(this.pitch, wp, dt * (wp ? 1.5 : 3.2));
      r = approach(this.roll, wr, dt * (wr ? 2.4 : 4.5));
    }
    this.pitch = clamp(this.invert && this.way !== "tilt" ? -p : p, -1, 1);
    this.roll = clamp(r, -1, 1);
    c.pitch = this.pitch;
    c.roll = this.roll;
    c.rudder = approach(c.rudder, +this.keys.has("ruddr") - +this.keys.has("ruddl"), dt * 2);
  }

  private padP = 0;
  private padR = 0;
  /** Hear the controller. Called with the stick in the air, and once a frame everywhere else. */
  pad() {
    // Only what a browser knows as a gamepad. Pedals and throttles rest at one end, and would hold the stick over.
    const g = navigator.getGamepads?.().find((x) => x?.connected && x.mapping === "standard");
    if (!g) {
      if (!this.hasPad) return;
      this.hasPad = false;
      this.padP = this.padR = this.padHeld = 0;
      return this.onPad(false);
    }
    const dead = (v: number) => (Math.abs(v) < 0.09 ? 0 : (v - Math.sign(v) * 0.09) / 0.91);
    this.padR = dead(g.axes[0] ?? 0);
    this.padP = dead(g.axes[1] ?? 0);
    if (Math.abs(this.padP) + Math.abs(this.padR) > 0.25) this.way = "pad";
    let held = 0;
    g.buttons.forEach((b, i) => b.pressed && (held |= 1 << i));
    const fresh = held & ~this.padHeld;
    this.padHeld = held;
    if (!this.hasPad) {
      // The button that woke it is no order.
      this.hasPad = true;
      return this.onPad(true);
    }
    for (const [i, a] of PAD) if (fresh & (1 << i)) this.onAction(a);
  }
}

export type Action = "go" | "retry" | "pause" | "flaps+" | "flaps-" | "gear" | "brakes" | "throttle+" | "throttle-" | "sbrk" | "trim+" | "trim-" | "view" | "mark";
const STICK: Record<string, string> = { ArrowDown: "up", ArrowUp: "down", ArrowLeft: "left", ArrowRight: "right", KeyS: "up", KeyW: "down", KeyA: "left", KeyD: "right", KeyQ: "ruddl", KeyE: "ruddr" };
const KEYS: Record<string, Action> = {
  Space: "go",
  Enter: "go",
  KeyR: "retry",
  Escape: "pause",
  KeyP: "pause",
  KeyF: "flaps+",
  KeyV: "flaps-",
  KeyG: "gear",
  KeyB: "brakes",
  Equal: "throttle+",
  Minus: "throttle-",
  PageUp: "throttle+",
  PageDown: "throttle-",
  Slash: "sbrk",
  BracketRight: "trim+",
  BracketLeft: "trim-",
  KeyC: "view",
  KeyM: "mark",
};
const PAD: [number, Action][] = [
  [0, "go"],
  [1, "brakes"],
  [2, "gear"],
  [3, "view"],
  [4, "flaps-"],
  [5, "flaps+"],
  [6, "sbrk"],
  [8, "retry"],
  [9, "pause"],
  [12, "trim-"],
  [13, "trim+"],
  [14, "throttle-"],
  [15, "throttle+"],
];

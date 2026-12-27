import { host } from "../native/host.ts";
import { forget, load, save } from "../ui/dom.ts";

/**
 * What happened, one line per event: UTC time, a category, the facts. Warnings are always kept.
 * Everything else only while debug mode is on, and debug mode turns itself off after a week.
 * Nothing about the person or their network goes in: this game knows neither.
 */
export interface Line {
  t: number;
  k: string;
  s: string;
}
const WEEK = 7 * 864e5;
const MAX = 1400;
const KEEP = 60;

class Recorder {
  private lines: Line[] = [];
  private trouble: Line[] = load<Line[]>("trouble", []);
  /** When debug mode was switched on, or 0. */
  since = load<number>("debug", 0);
  /** How the last run ended, if it did not end well. */
  readonly lastEnd: string;
  private dirty = 0;

  constructor() {
    if (this.since && Date.now() - this.since > WEEK) this.debug(false);
    if (this.on) this.lines = load<Line[]>("record", []);
    const run = load<{ t: number; at: string } | null>("running", null);
    this.lastEnd = run ? `The run of ${stamp(run.t)} stopped without closing, while ${run.at}.` : "";
    if (this.lastEnd) this.warn("ended", this.lastEnd);
    host.onLog = (s) => this.add("app", s);
    addEventListener("error", (e) => this.warn("error", `${e.message} at ${tail(e.filename)}:${e.lineno}:${e.colno} ${(e.error as Error | undefined)?.stack?.split("\n").slice(1, 5).map(tail).join(" < ") ?? ""}`));
    addEventListener("unhandledrejection", (e) => this.warn("promise", String((e.reason as Error)?.stack ?? e.reason).slice(0, 600)));
    addEventListener("pagehide", () => {
      this.flush();
      forget("running");
    });
  }

  get on() {
    return this.since > 0;
  }
  debug(on: boolean) {
    this.since = on ? Date.now() : 0;
    save("debug", this.since);
    if (!on) {
      this.lines = [];
      forget("record");
    }
    this.add("debug", on ? "on" : "off");
  }

  add(k: string, s: string) {
    if (!this.on) return;
    this.lines.push({ t: Date.now(), k, s: s.slice(0, 700) });
    if (this.lines.length > MAX) this.lines.splice(0, this.lines.length - MAX);
    if (++this.dirty >= 40) this.flush();
  }

  warn(k: string, s: string) {
    const l = { t: Date.now(), k, s: s.slice(0, 900) };
    this.trouble.push(l);
    if (this.trouble.length > KEEP) this.trouble.splice(0, this.trouble.length - KEEP);
    save("trouble", this.trouble);
    if (this.on) this.lines.push(l);
    host.note(`${k}: ${l.s}`);
  }

  /** What the game is doing, so that a run the phone kills can say so next time. */
  doing(at: string) {
    save("running", { t: Date.now(), at });
  }

  flush() {
    if (this.on && this.dirty) save("record", this.lines);
    this.dirty = 0;
  }

  erase() {
    this.lines = [];
    this.trouble = [];
    forget("record");
    forget("trouble");
  }

  get warnings(): readonly Line[] {
    return this.trouble;
  }
  get timeline(): readonly Line[] {
    return this.lines;
  }
}

export const stamp = (t: number) => new Date(t).toISOString().replace("T", " ");
const tail = (s: string) => s.trim().replace(/https?:\/\/[^/]+\//g, "").replace(/\?[^:]*/g, "");
export const record = new Recorder();

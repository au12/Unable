import { Sound } from "./audio/engine.ts";
import type { Subject } from "./debug/check.ts";
import { record } from "./debug/record.ts";
import { medal, today, type Challenge } from "./game/challenges.ts";
import { Flight, type Start } from "./game/flight.ts";
import { Hints, type Learner } from "./game/hints.ts";
import { grade, RANK_NAME, type Score } from "./game/score.ts";
import { DEFAULTS, enter, page, readBook, readMedals, readSettings, win, writeSettings, type Entry } from "./game/settings.ts";
import { sinking } from "./game/warnings.ts";
import { Tape } from "./game/tape.ts";
import { View } from "./game/view.ts";
import { Input, type Action } from "./input/input.ts";
import { host } from "./native/host.ts";
import { openContext, type GL } from "./render/gl.ts";
import { lost } from "./render/lost.ts";
import { Quality } from "./render/quality.ts";
import { pickFormat, Scene } from "./render/scene.ts";
import { clamp, FT, KT } from "./sim/math.ts";
import { el, load, save } from "./ui/dom.ts";
import { closeSettings, openSettings, settingsOpen, type SettingsContext } from "./ui/settings-page.ts";
import { against, amount, type Outcome } from "./ui/results.ts";
import { H, makePicture, W } from "./ui/share.ts";
import { Ui } from "./ui/ui.ts";
import { WorldLoader } from "./world/load.ts";
import type { World } from "./world/unfold.ts";

declare const __DEV__: boolean;
/**
 * ready: the first screen. flying: hands on. after: down, or over, and still moving. results: the
 * numbers. look and watch: from outside, now or again. paused: over whatever was going on.
 */
type State = "loading" | "ready" | "flying" | "after" | "results" | "look" | "watch" | "paused";

/** The heights the airplane reads out by itself, feet. */
const HEIGHTS = [
  [1000, "h1000"],
  [500, "h500"],
  [200, "h200"],
  [100, "h100"],
  [50, "h50"],
  [40, "h40"],
  [30, "h30"],
  [20, "h20"],
  [10, "h10"],
] as const;

const coarse = () => matchMedia("(pointer: coarse)").matches;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** From the first screen into the seat, seconds. */
const MOVE = 0.9;
/** Words stand on the left there, so the airplane stands this share of the width right of the middle. */
const ASIDE = 0.18;
/** Beside the numbers there is less room: farther right, and from farther away. */
const BESIDE = { side: 0.24, d: 74 };

class Game {
  state: State = "loading";
  readonly settings = readSettings();
  readonly book = readBook();
  /** Somebody who played before 1.0 is told once what is new. Asked before anything is written. */
  private news = load("seen", "") === "" && (Object.keys(load("book", {})).length > 0 || Object.keys(load("settings", {})).length > 0);
  readonly medals = readMedals();
  readonly sound = new Sound();
  readonly input = new Input();
  readonly tape = new Tape();
  readonly canvas = document.getElementById("sky") as HTMLCanvasElement;
  readonly gl: GL;
  readonly quality: Quality;
  readonly ui: Ui;
  scene!: Scene;
  view!: View;
  world!: World;
  flight!: Flight;
  /** True once somebody has touched the page, so sound and motion are allowed. The apps are allowed from the start. */
  private woken = false;
  private starting = false;
  /** Out of sight: another app, another tab, a phone call. */
  private asleep = false;
  /** Frames drawn since the picture stopped moving. */
  private stillFor = 0;
  /** Milliseconds between the screen's own beats, and when the last one was. */
  private pace = 16;
  private seen = 0;
  private last = 0;
  /** Seconds left of the breath between "Go on" and going on, and how much of full speed time runs at after it. */
  private breath = 0;
  private pacing = 1;
  /** Seconds left of the way into the seat. */
  private moving = 0;
  /** What is being flown when it is not simply one of the three starts. */
  private challenge: Challenge | null = null;
  private replayT = 0;
  private score: Score | null = null;
  /** Height at the last frame, and the heights already read out. */
  private said = 0;
  private readonly called = new Set<number>();
  /** No warning about the sink rate before this. */
  private warned = 0;
  private before: State = "ready";
  /** This flight's own line, distance and feet, for the page after a crash. */
  private readonly track: [number, number][] = [];
  /** The shot from outside after the splash has begun. */
  private outside = false;
  private dark = 0;

  constructor() {
    // The screen comes first: without WebGL 2 there has to be somebody to say so.
    this.quality = new Quality(this.canvas, this.settings.sharp, lost.simpler ? 1 : 2);
    this.ui = new Ui(document.getElementById("ui")!, {
      begin: () => void this.begin(),
      told: () => this.told(),
      retry: () => this.retry(),
      pick: (s) => this.toReady(s),
      from: (s) => this.go(s, null),
      challenge: (c) => this.go("river", c),
      today: () => today(new Date()),
      pause: (on) => this.pause(on),
      home: (challenges) => {
        this.toReady(this.settings.start);
        if (challenges) this.ui.showTests(true);
      },
      settings: () => this.openSettings(),
      share: () => void this.share(),
      sensitivity: (d) => {
        this.settings.tilt = d;
        this.settingsChanged();
      },
      watch: () => this.watch(),
      look: () => this.toggleLook(),
      view: () => this.act("view"),
      finish: () => this.finish(),
      flaps: (i) => this.flaps(i),
      throttle: (v) => (this.flight.c.throttle = v),
      speedbrake: (v) => (this.flight.c.speedbrake = v),
      trim: (v) => (this.flight.c.trim = v),
      gear: () => this.act("gear"),
      brakes: () => this.act("brakes"),
      tick: () => this.settings.haptics && host.haptic("tick"),
      stick: (v) => (this.input.touch = v),
      drag: (dx, dy, z) => this.drag(dx, dy, z),
    });
    try {
      if (typeof OffscreenCanvas === "undefined") throw new Error("This browser is too old. Unable needs iOS 16.4 or Chrome 100, or later.");
      if (lost.enough) {
        lost.asked();
        throw new Error("The picture keeps breaking off. Closing other apps can help.");
      }
      this.gl = openContext(this.canvas, !lost.simpler);
    } catch (e) {
      this.ui.failed((e as Error).message);
      throw e;
    }
    document.getElementById("ui")!.append(el("div", "turn", el("h1", "", "Unable"), el("p", "", "Turn the phone on its side.")));
    this.input.listen(window);
    this.input.onAction = (a) => this.act(a);
    this.input.onPad = (there) => {
      this.steerBy();
      if (this.state === "ready") this.invite();
      else if (!there) this.pause(true);
    };
    // Off the glass the arrows walk from one thing to press to the next.
    window.addEventListener("keydown", (e) => {
      if (this.state === "flying" || this.state === "after" || !e.code.startsWith("Arrow") || (e.target as HTMLElement)?.closest?.("input, select, textarea")) return;
      this.ui.move(e.code === "ArrowRight" || e.code === "ArrowDown" ? 1 : -1);
    });
    window.addEventListener("mousemove", (e) => {
      const w = innerWidth;
      const h = innerHeight;
      const r = h * 0.36;
      this.input.mouse = { x: clamp((e.clientX - w / 2) / r, -1, 1), y: clamp((e.clientY - h / 2) / r, -1, 1) };
      if (this.input.way === "keys" && this.input.keys.size === 0 && Math.abs(e.movementX) + Math.abs(e.movementY) > 2) this.steerBy();
    });
    document.addEventListener("visibilitychange", () => (document.hidden ? this.leave() : this.comeBack()));
    window.addEventListener("blur", () => this.leave());
    window.addEventListener("focus", () => this.comeBack());
    window.addEventListener("resize", () => {
      this.stillFor = 0;
      if (this.view) this.view.edge = this.ui.edge();
      // A browser turns the page upright in a steep bank, and then the picture is covered. The flight waits.
      if (matchMedia("(orientation: portrait) and (max-width: 700px)").matches) this.pause(true);
    });
    host.onPause = () => this.leave();
    host.onResume = () => this.comeBack();
    host.onBack = () => this.back();
  }

  async load() {
    const { ui } = this;
    const beats: number[] = [];
    let was = 0;
    const beat = (t: number) => {
      if (was) beats.push(t - was);
      was = t;
      if (this.state === "loading") requestAnimationFrame(beat);
    };
    requestAnimationFrame(beat);
    const sound = this.sound.fetch("").catch((e) => host.log(`sound: ${e}`));
    await this.build((p) => ui.progress(p));
    // New York is here. The recordings nearly always are too, but if they can't be opened the flight goes without.
    await Promise.race([sound, new Promise((r) => setTimeout(r, 6000))]);
    if (host.native) {
      this.woken = true;
      this.levels();
      void this.sound.unlock();
    }
    this.quality.screen(beats.sort((a, b) => a - b)[beats.length >> 1] ?? 17);
    if (!this.news) this.told();
    // Until somebody has flown, it begins at the birds, whatever an older version wrote down.
    if (!Object.keys(this.book).length && !Object.keys(this.medals).length) this.settings.start = DEFAULTS.start;
    this.toReady(this.settings.start);
    ui.loaded();
    host.ready();
    // Installed to a home screen it then starts without a network. The apps carry everything anyway.
    if (!__DEV__ && !host.native && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((e) => host.log(`offline copy: ${e}`));
    requestAnimationFrame((t) => {
      this.last = t;
      this.frame(t);
    });
  }

  /** New York, onto the chip: at the start, and again when the phone took it away in the middle of a flight. */
  private async build(progress: (share: number) => void): Promise<void> {
    const { gl } = this;
    const loader = new WorldLoader("", () => new Worker("worker.js"));
    loader.onProgress = progress;
    const format = pickFormat(gl, lost.plain || load("plain", "") === host.version);
    let scene: Scene | null = null;
    const early: [number, Uint8Array][] = [];
    loader.onTile = (k, d) => (scene ? scene.putTile(k, d) : early.push([k, d]));
    const l = await loader.start(format);
    await front();
    scene = new Scene(gl, l, format, lost.simpler);
    for (const [k, d] of early) scene.putTile(k, d);
    // The chip has its own copy of the shapes now: 37 MB the page can have back.
    l.world.chunks.length = 0;
    l.world.terrain.vertices = new ArrayBuffer(0);
    l.world.terrain.indices = new Uint32Array(0);
    if (this.scene) scene.buildings.detail = this.scene.buildings.detail;
    else if (lost.simpler) scene.buildings.thinner();
    const view = new View(gl, scene);
    await l.pictures;
    // Look whether it all arrived, and send again what didn't.
    const all = l.world.tiles.length;
    await front();
    let gone = scene.missing();
    for (let i = 0; i < 2 && gone.length && !gl.isContextLost(); i++) {
      host.tell(`ground ${format}, ${gone.length} of ${all} pieces lost on the way to the chip, sent again: ${gone.join(" ")}`);
      await l.again(gone);
      await front();
      gone = scene.missing();
    }
    host.tell(`ground ${format}, ${all - gone.length} of ${all} pieces on the chip`);
    if (gone.length && !gl.isContextLost()) {
      record.warn("graphics", `${gone.length} of ${all} pieces of the ground are black, with ${format} pictures`);
      if (format !== "rgba") {
        // The chip took them and shows nothing. Plain ones, then, now and at every start until the next version.
        save("plain", host.version);
        if (load("plain", "") === host.version) location.reload();
        return new Promise(() => {});
      }
    }
    const e = gl.getError();
    if (e) record.warn("graphics", `error ${e} while loading, with ${format} pictures`);
    view.warm();
    this.world = l.world;
    this.scene = scene;
    this.view = view;
    this.quality.thinner = (out) => this.scene.buildings.thinner(out);
  }

  /** The phone took the picture away: memory, a long call, a driver that tripped. Nobody can fly what they can't see. */
  blind = false;
  goneDark() {
    this.blind = true;
    this.pause(true);
    if (this.state === "paused") this.ui.busy("One moment. The phone took the picture away.");
  }
  /** It gave it back, empty. The flight is still here, so New York is drawn again behind the pause screen. Anywhere else the page just starts again. */
  async comeToLight() {
    if (this.state !== "paused" || lost.simpler) return again();
    await this.build(() => {});
    if (this.gl.isContextLost()) return;
    this.view.hoops = this.settings.hoops && !this.challenge;
    this.view.edge = this.ui.edge();
    this.blind = false;
    this.stillFor = 0;
    this.ui.busy("");
    record.add("graphics", "the picture is back, and so is the flight");
  }

  /** Which way to steer, given the setting and the device. */
  private steerBy() {
    const s = this.settings.steer;
    this.input.way = s === "auto" ? (this.input.hasPad ? "pad" : coarse() ? (this.input.tilting || !this.woken ? "tilt" : "touch") : "mouse") : s;
    this.input.full = this.settings.tilt;
  }

  private fresh(start: Start, challenge: Challenge | null = null) {
    const { sound, view, ui } = this;
    this.challenge = challenge;
    this.tape.clear();
    this.score = null;
    this.hints = new Hints();
    // Of this start alone: a GOOD at the river says nothing about finding it from LaGuardia.
    this.who.passed = Object.entries(this.book).some(([k, r]) => k.startsWith(start) && (r.counts.good ?? 0) + (r.counts.perfect ?? 0) > 0);
    this.said = 0;
    this.called.clear();
    this.warned = 0;
    this.dark = 0;
    this.breath = 0;
    this.pacing = 1;
    this.moving = 0;
    this.idle = 0;
    this.marked = -9;
    this.outside = false;
    this.track.length = 0;
    view.reset();
    view.side = 0;
    view.bare = !!challenge?.lock?.bare;
    view.hoops = this.settings.hoops && !challenge;
    sound.cut();
    ui.black(false);
    this.flight = new Flight(
      start,
      this.world,
      {
        call: (c) => {
          host.log(`radio ${c.id}`);
          sound.play(c);
          // Looking around has its own line there.
          if (this.state !== "look") ui.say(c);
        },
        cut: () => {
          sound.cut();
          ui.say(null);
        },
        word: (w) => ui.word(w),
        happen: (what, force) => this.happen(what, force),
      },
      this.settings.law,
      Math.floor(Math.random() * 1e9),
      challenge ?? undefined,
    );
  }

  toReady(start: Start) {
    // Left while she was still sliding: that one counts too.
    this.count();
    this.settings.start = start;
    writeSettings(this.settings);
    this.fresh(start);
    this.state = "ready";
    this.view.side = ASIDE;
    this.sound.update(this.still());
    this.invite();
  }

  /** Say what steers and how to start. One tap does everything. */
  private invite() {
    this.steerBy();
    const w = this.input.way;
    const how = { tilt: "Tilt to steer", touch: "Drag to steer", mouse: "The mouse steers", keys: "Arrow keys steer", pad: "The left stick steers" }[w];
    const more = w === "pad" ? "A fly   RB LB flaps   cross thrust   X gear   Y outside   View again   Menu pause" : w === "mouse" || w === "keys" ? "F V flaps   + \u2212 thrust   G gear   C outside   R again   P pause" : this.woken ? "" : "Sound on. The radio is the real one.";
    this.ui.showHome(this.settings, this.flight.start, how, more, this.book, this.medals, this.news);
    this.ui.sync(this.flight);
    this.view.edge = this.ui.edge();
  }

  /** The first tap also wakes sound and motion, which browsers allow only then. */
  private async begin() {
    if (this.state !== "ready" || this.starting) return;
    this.starting = true;
    try {
      if (!this.woken) await this.wake();
    } finally {
      this.starting = false;
    }
    if (this.state !== "ready") return;
    void this.sound.pause(false);
    this.fly(true);
  }

  /** Straight to another flight, from a list or from the results. */
  private async go(start: Start, challenge: Challenge | null) {
    if (this.starting) return;
    this.count();
    this.sound.cut();
    if (this.state !== "ready") this.state = "ready";
    if (!challenge) {
      this.settings.start = start;
      writeSettings(this.settings);
    }
    this.starting = true;
    try {
      if (!this.woken) await this.wake();
    } finally {
      this.starting = false;
    }
    this.fresh(start, challenge);
    void this.sound.pause(false);
    this.fly();
  }

  private async wake() {
    this.woken = true;
    const tilt = this.settings.steer === "auto" || this.settings.steer === "tilt" ? this.input.askForTilt() : Promise.resolve(false);
    this.levels();
    // During a call the sound may not answer until it is over. The flight starts without it.
    await Promise.race([this.sound.unlock(), new Promise((r) => setTimeout(r, 1200))]);
    // Give the sensor a moment to speak before deciding there is none.
    if ((await tilt) && coarse()) for (const end = performance.now() + 500; !this.input.tilting && performance.now() < end; ) await new Promise((r) => setTimeout(r, 25));
  }

  /** `move`: from the picture on the first screen, in one go. Again is quicker than that. */
  private fly(move = false) {
    this.steerBy();
    this.input.centerSoon();
    this.state = "flying";
    this.note = 0;
    record.doing(`flying from the ${this.flight.start}`);
    host.log(`start ${this.challenge?.id ?? this.flight.start} ${this.flight.c.law} ${this.input.way}`);
    host.flying(true);
    this.ui.showFlying(this.input.way === "touch", !!this.challenge?.lock?.flaps);
    this.ui.sync(this.flight);
    this.view.edge = this.ui.edge();
    this.view.side = 0;
    this.moving = move && !calm() ? MOVE : 0;
    this.view.enter(this.moving);
  }

  retry() {
    this.count();
    this.sound.cut();
    this.fresh(this.flight.start, this.challenge);
    void this.sound.pause(false);
    this.fly();
  }

  private levels() {
    const s = this.settings;
    this.sound.volume.radio = s.radio;
    this.sound.volume.world = s.world;
    this.sound.volume.voice = s.callouts || s.warnings ? 0.9 : 0;
  }

  private leave() {
    this.asleep = true;
    this.pause(true);
    void this.sound.pause(true);
  }
  private backAt = -1e9;
  /** Out of sight, or only just back. What the phone takes then is its right, and no sign of trouble. */
  get away() {
    return this.asleep || document.hidden || performance.now() - this.backAt < 3000;
  }
  private comeBack() {
    if (!this.asleep || document.hidden) return;
    this.asleep = false;
    this.backAt = performance.now();
    this.stillFor = 0;
    if (this.woken && this.state !== "paused") void this.sound.pause(false);
  }

  pause(on: boolean) {
    if (on) {
      if (this.state !== "flying" && this.state !== "after" && this.state !== "watch") return;
      this.before = this.state;
      this.state = "paused";
      void this.sound.pause(true);
      host.flying(false);
      this.ui.showPaused(true, this.input.way === "tilt" ? this.settings.tilt : null);
    } else if (this.state === "paused" && !this.blind) {
      this.state = this.before;
      this.ui.showPaused(false);
      host.flying(true);
      // The hands have moved. A moment to settle, where the phone is then is the middle again, and time picks up slowly.
      if (this.state === "flying") {
        this.breath = 0.5;
        this.pacing = calm() ? 1 : 0;
        this.input.centerSoon();
      } else void this.sound.pause(false);
    }
  }

  /** Back closes what is open, then pauses, then goes to the first screen. From there it leaves. */
  private back(): boolean {
    if (settingsOpen()) closeSettings(this.settingsContext);
    else if (this.state === "look" || this.state === "watch") this.toggleLook();
    else if (this.state === "ready" && this.ui.testing) this.ui.showTests(false);
    else if (this.state === "flying" || this.state === "after") this.pause(true);
    else if (this.state === "paused" || this.state === "results") this.toReady(this.settings.start);
    else return false;
    return true;
  }

  private openSettings() {
    this.pause(true);
    openSettings(this.settingsContext);
  }
  private readonly settingsContext: SettingsContext = {
    s: this.settings,
    book: this.book,
    medals: this.medals,
    subject: this.subject(),
    changed: () => this.settingsChanged(),
    closed: () => {
      // What was changed in there shows on the pause screen, too.
      if (this.state === "paused") this.ui.showPaused(true, this.input.way === "tilt" ? this.settings.tilt : null);
      if (this.state === "ready") this.toReady(this.settings.start);
    },
    stick: () => {
      this.input.sample({ pitch: 0, roll: 0, rudder: 0 } as never, 0.05);
      return { x: this.input.roll, y: this.input.pitch, way: this.input.way };
    },
    center: () => this.input.center(),
  };

  /** What the self-check and the report may look at. */
  private subject(): Subject {
    const name = () => {
      const x = this.gl.getExtension("WEBGL_debug_renderer_info");
      return String(this.gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : this.gl.RENDERER));
    };
    return {
      graphics: () => ({ renderer: name(), format: this.scene?.kind ?? "?", size: `${this.canvas.width} by ${this.canvas.height}`, scale: this.quality.scale, fps: this.quality.fps, drops: this.quality.drops, lost: this.gl.isContextLost(), simpler: lost.simpler, history: this.quality.history }),
      sound: () => {
        const c = this.sound.ctx;
        return { state: this.woken ? (c?.state ?? "not started") : "waiting", tape: this.sound.ready, volume: this.settings.radio, delay: c ? Math.round(((c.outputLatency || 0) + (c.baseLatency || 0)) * 1000) : 0 };
      },
      motion: () => ({ heard: this.input.tilting, asked: this.woken, rate: this.input.rate, way: this.input.way, up: `${this.input.up.x.toFixed(2)} ${this.input.up.y.toFixed(2)} ${this.input.up.z.toFixed(2)}` }),
      world: () => ({ tiles: this.world?.tiles.length ?? 0, black: this.scene && !this.gl.isContextLost() ? this.scene.missing().length : 0, ok: this.state !== "loading" }),
      flights: () => ({ tries: Object.values(this.book).reduce((a, r) => a + r.tries, 0), last: this.flight?.ending ?? "none" }),
      wakeSound: async () => {
        this.woken = true;
        await this.sound.unlock();
        this.levels();
      },
      askMotion: () => this.input.askForTilt(),
    };
  }

  private settingsChanged() {
    writeSettings(this.settings);
    this.levels();
    this.quality.fixed = this.settings.sharp;
    this.view.hoops = this.settings.hoops && !this.challenge;
    this.steerBy();
  }

  private flaps(i: number) {
    if (this.challenge?.lock?.flaps) this.ui.sync(this.flight);
    else this.flight.c.flaps = i;
  }

  private act(a: Action) {
    const c = this.flight?.c;
    if (settingsOpen()) {
      if (a === "pause") closeSettings(this.settingsContext);
      return;
    }
    if (!c || this.blind) return;
    // Off the glass a controller's cross walks about, and one button goes back.
    if (this.state !== "flying" && this.state !== "after") {
      if (a === "throttle+" || a === "trim+") return this.ui.move(1);
      if (a === "throttle-" || a === "trim-") return this.ui.move(-1);
      if (a === "brakes" && this.input.way === "pad") return void this.back();
    }
    const flying = this.state === "flying";
    if (a === "go") {
      if (this.state !== "flying" && this.ui.press()) return;
      if (this.state === "ready") {
        if (!this.ui.testing) void this.begin();
      }
      else if (this.state === "results") this.retry();
      else if (this.state === "after") this.finish();
      else if (this.state === "paused") this.pause(false);
    } else if (a === "retry" && this.state !== "ready" && this.state !== "loading") this.retry();
    else if (a === "pause" && this.state === "ready" && this.ui.testing) this.ui.showTests(false);
    else if (a === "pause") this.pause(this.state !== "paused");
    else if (a === "view" && (this.state === "results" || this.state === "look")) this.toggleLook();
    if (!flying) return;
    const step = (v: number, d: number, lo: number, hi: number) => clamp(v + d, lo, hi);
    if (a === "flaps+") this.flaps(step(c.flaps, 1, 0, 4));
    else if (a === "flaps-") this.flaps(step(c.flaps, -1, 0, 4));
    else if (a === "gear") {
      if (!this.flight.a.onGround) c.gearDown = !c.gearDown;
    } else if (a === "brakes") c.brakes = !c.brakes;
    else if (a === "throttle+") c.throttle = step(c.throttle, 0.25, 0, 1);
    else if (a === "throttle-") c.throttle = step(c.throttle, -0.25, 0, 1);
    else if (a === "sbrk") c.speedbrake = c.speedbrake > 0.5 ? 0 : 1;
    else if (a === "trim+") c.trim = step(c.trim, 0.04, -1, 1);
    else if (a === "trim-") c.trim = step(c.trim, -0.04, -1, 1);
    else if (a === "view") this.view.chase(this.view.look !== "outside");
    else if (a === "mark") record.warn("mark", "marked by hand");
    this.ui.sync(this.flight);
  }

  /** Once a second while debug mode is on: enough to retrace a flight. */
  private note = 0;
  private trace() {
    const f = this.flight;
    if (!record.on || f.t - this.note < 1) return;
    this.note = f.t;
    const a = f.a;
    record.add("fly", `t ${f.t.toFixed(0)} clock ${f.radio.clock.toFixed(0)} ${(a.cas / KT).toFixed(0)}kt ${(a.z / FT).toFixed(0)}ft ${((a.vs / FT) * 60).toFixed(0)}fpm pitch ${(a.theta * 57.3).toFixed(0)} bank ${(a.phi * 57.3).toFixed(0)} aoa ${(a.alpha * 57.3).toFixed(1)} flaps ${f.c.flaps} stick ${f.c.pitch.toFixed(2)},${f.c.roll.toFixed(2)} off ${f.route.off.toFixed(0)}m ${this.quality.fps.toFixed(0)}fps`);
  }

  private happen(what: string, force: number) {
    const { sound, view } = this;
    const buzz = (k: "tick" | "light" | "heavy") => this.settings.haptics && host.haptic(k);
    if (what === "bird") {
      sound.thump(force, 62 + Math.random() * 40, 0.42);
      view.jolt(force * 4.5);
      buzz("heavy");
    } else if (what === "wheels") {
      sound.thump(0.25 + 0.6 * force, 55, 0.2);
      view.jolt(force * 0.6);
      buzz(force > 0.5 ? "heavy" : "light");
    } else if (what === "touch") {
      sound.splash(force);
      view.jolt(2.6 + force * 5);
      view.touched(force);
      buzz("heavy");
      const d = this.flight.a.touchdown;
      if (d?.water && this.flight.struck && grade(d).points >= 70) sound.good();
    } else if (what === "near") {
      sound.whoosh(force);
      view.jolt(0.5 * force);
      buzz("light");
    } else if (what === "skip") {
      sound.splash(force * 0.6);
      view.jolt(1.6 + force * 2);
      buzz("heavy");
    } else if (what === "crash") {
      sound.cut();
      sound.thump(1, 40, 0.9);
      sound.burst(1, 500, 1.6, 0.2);
      view.jolt(8);
      buzz("heavy");
    }
    host.log(`event ${what} ${force.toFixed(2)}`);
  }

  private still() {
    const a = this.flight.a;
    return { n1: a.n1, tas: a.tas, gs: a.gs, gear: a.gear, flap: a.flap, sbrk: a.sbrk, onGround: a.onGround, inWater: a.inWater, margin: a.airborne && !a.onGround ? a.margin : 99, kt: a.cas / KT, ft: a.ra / FT, overWater: this.flight.overWater, outside: this.view.look === "outside", struck: this.flight.struck ? this.flight.since : 0, still: this.dark > 0 };
  }

  /** What the airplane says by itself: heights on the way down, the stall, and the chimes and warnings of that afternoon. */
  private callouts(dt: number) {
    const f = this.flight;
    const h = f.a.ra / FT;
    if (!f.a.airborne || f.a.touchdown || !f.struck) {
      this.said = h;
      return;
    }
    if (this.settings.callouts)
      for (const [ft, w] of HEIGHTS) {
        // Climbed well away again: then it is due again. Rooftops going by underneath are not that.
        if (h > ft * 1.25 + 60) this.called.delete(ft);
        if (this.said <= ft || h > ft || this.called.has(ft)) continue;
        this.called.add(ft);
        // The tape comes first. High up a height is left out while somebody talks. The last hundred feet are
        // flown by them, so those are said, only softer.
        const busy = this.sound.talking || f.radio.free < 1.3;
        if (ft <= 100 || !busy) this.sound.say(w, busy ? 0.42 : 1);
        break;
      }
    this.said = h;
    if (!this.settings.warnings) return;
    if (f.a.margin < 1.2 && f.a.tas > 25) this.sound.say("stall");
    // What this airplane is doing, and not what the real one did: that comes below.
    else if (!this.sound.talking || h < 400) {
      const w = sinking(h, (-f.a.vs / FT) * 60);
      if (w && f.t > this.warned) {
        this.sound.say(w, this.sound.talking ? 0.5 : 1);
        this.warned = f.t + (w === "pullup" ? 1.6 : 2.6);
      }
    }
    // As the recorder has them, on the story's clock: chimes for the first minute, then the ground warnings,
    // until there is something more useful to hear.
    const now = f.radio.clock;
    const was = now - dt * f.radio.rate;
    const due = (t: number) => was < t && now >= t;
    for (const t of [145.4, 147.4, 149.5, 153, 158.7, 164.4, 170.1, 175.8, 181.5]) if (due(t)) this.sound.chime();
    if (h > 260 && h < 1100 && f.committed && !this.sound.talking && f.radio.free > 1.3) {
      if (due(280) || due(284)) this.sound.say("toolow");
      if (due(288)) this.sound.say("terrain");
    }
  }

  private readonly ruled = { text: "" };
  /** A challenge says first what it wants. */
  private rule() {
    this.ruled.text = this.challenge!.rule;
    return this.ruled;
  }
  private hints = new Hints();
  private readonly who: Learner = { touch: false, way: "tilt", tookOff: false, passed: false, hoops: true };
  private teach() {
    const { who, hints, settings } = this;
    who.touch = coarse();
    who.way = this.input.way;
    who.tookOff = settings.tookOff;
    who.hoops = this.view.hoops;
    this.ui.coach(this.flight.t < 3 && this.challenge ? this.rule() : hints.say(this.flight, who));
    // One of them at a time says where to turn.
    this.view.sided = this.ui.sided;
    if (!hints.tookOff || settings.tookOff) return;
    settings.tookOff = true;
    writeSettings(settings);
  }

  /** The moment the flight is over: what it was worth, and what to show of it. */
  private ended() {
    const f = this.flight;
    const d = f.a.touchdown;
    this.state = "after";
    // Without the birds it is not this flight, however soft: nothing to grade and nothing to count.
    this.score = f.ending === "water" && d && f.struck ? grade(d) : null;
    const rank = this.score?.rank;
    this.view.saved = rank === "safe" || rank === "good" || rank === "perfect";
    this.view.hard = rank === "hard";
    this.ui.hideFlying();
    if (this.wreck) {
      // Black, and then the controller asks. Nothing more needs to be seen.
      this.dark = 0.001;
      this.ui.black(true);
    }
    this.counted = false;
    if (d) host.log(`touchdown ${f.ending} ${d.kt.toFixed(1)} kt ${d.fpm.toFixed(0)} fpm pitch ${d.pitch.toFixed(1)} roll ${d.roll.toFixed(1)} flaps ${d.flaps}`);
  }
  /** Seconds since a challenge was over in the air, or since the shot from outside began. */
  private idle = 0;
  private marked = 0;
  private get wreck() {
    const f = this.flight;
    return f.ending !== null && f.ending !== "runway" && (f.ending !== "water" || f.wrecked);
  }

  private told() {
    this.news = false;
    save("seen", host.version);
  }
  private counted = true;
  private out: Outcome | null = null;
  /** Into the book, once, even if somebody is too quick to read the results. */
  private count() {
    const f = this.flight;
    if (this.counted || !f || !(f.ending || f.over)) return;
    this.counted = true;
    this.told();
    const { challenge: c, score: s, wreck } = this;
    const d = f.a.touchdown;
    let rec: Entry | null = null;
    let won: Outcome["challenge"] = null;
    if (c) {
      const v = c.counts ? f.value : wreck ? null : (s?.points ?? null);
      const o = this.medals[c.id];
      const had = o && o.value >= 0 && o.value < 1e9 ? o.value : null;
      won = { c, medal: medal(c, v), best: win(this.medals, c.id, v, c.more), had };
    } else if (f.struck || (f.ending !== "water" && f.ending !== "runway")) {
      const rank = s?.rank ?? (f.ending === "runway" ? "good" : "crash");
      rec = enter(this.book, page(f.start, this.settings.law), rank, s && d ? { points: s.points, kt: d.kt, fpm: d.fpm } : null);
    }
    const whole = Object.entries(this.book).some(([k, r]) => k.startsWith("runway") && r.tries > 0);
    const offer = !c && f.start !== "runway" && f.ending === "water" && !wreck && !whole;
    // Asked once, after the first landing everybody walks away from. From then on it is a button.
    const ask = offer && (s?.points ?? 0) >= 40 && !load("asked", false);
    if (ask) save("asked", true);
    this.out = { f, s, rec, wreck, track: this.track, challenge: won, offer, ask };
  }

  /** The headline, over the picture of her sliding. */
  private early() {
    this.count();
    if (this.out) this.ui.showResults(this.out, true);
  }

  private finish() {
    if (this.state !== "after") return;
    this.count();
    this.state = "results";
    record.doing("reading the results");
    host.flying(false);
    this.view.side = BESIDE.side;
    if (this.out) this.ui.showResults(this.out, false);
  }

  /** One picture of this landing, made here, for whoever it is sent to. */
  private sharing = false;
  private async share() {
    const { out, view, canvas } = this;
    if (!out || out.wreck || this.sharing || this.blind) return;
    this.sharing = true;
    try {
      const { f, s, challenge: x } = out;
      const d = f.a.touchdown;
      const own = x && (!f.ending || x.c.counts);
      const day = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const cap = (m: string) => m[0].toUpperCase() + m.slice(1);
      const beat = s && s.points >= 40 && d ? against(d.kt, d.fpm) : "";
      const numbers = d && s ? `${d.kt.toFixed(0)} knots \u00b7 ${Math.max(0, d.fpm).toFixed(0)} feet a minute` : "";
      const name = x ? (x.c.id === "today" ? `Today, ${day}` : x.c.name) : "";
      const value = own ? `${f.value === null ? "" : amount(f.value)} ${x.c.unit}` : s ? String(s.points) : "";
      const head = own ? name : s ? RANK_NAME[s.rank] : "BACK";
      // Drawn at its own size, in one go with taking it: a canvas is empty again once its frame is over.
      const hud = view.hud;
      canvas.width = W;
      canvas.height = H;
      view.hud = 0;
      view.draw(f, 0, W, H);
      const made = makePicture(canvas, {
        head,
        value,
        color: s && s.points >= 70 ? "#7CFF66" : s && s.points < 40 ? "#FFC247" : "#F4F7F9",
        lines: [x && !own ? [name, x.medal && cap(x.medal)].filter(Boolean).join(" \u00b7 ") : x?.medal ? cap(x.medal) : "", numbers, beat].filter(Boolean),
        small: "Unable \u00b7 The Hudson, January 15, 2009",
        tail: s ? f.tail : null,
      });
      view.hud = hud;
      const { width: w, height: h } = this.quality.fit();
      view.draw(f, 0, w, h);
      const blob = await made;
      if (!blob) return;
      const kept = await host.sharePicture(`unable-${(own ? x.c.id : head).toLowerCase()}-${own ? amount(f.value ?? 0) : (s?.points ?? 0)}.jpg`, blob, `${head} ${value} ${own ? "in Unable" : "on the Hudson"}. Your turn. https://au12.github.io/Unable/`);
      // Where nothing opens somebody has to say that it worked.
      if (kept && !host.native && !("canShare" in navigator && coarse())) this.ui.toast("Picture saved");
    } catch (e) {
      record.warn("share", String(e));
    } finally {
      this.sharing = false;
    }
  }

  /** Where the replay begins: with the real one in sight, or half a minute before the end. */
  private opening() {
    const { flight: f, tape } = this;
    const d = f.a.touchdown;
    return Math.max(tape.start, d?.water && f.struck ? d.t - 14 : tape.end - Math.min(f.after, 14) - 38);
  }
  private watch() {
    if (this.state !== "results") return;
    this.state = "watch";
    host.flying(true);
    this.ui.black(false);
    this.replayT = this.opening();
    this.keep();
    this.view.rewind();
    this.view.side = 0;
    Object.assign(this.view.orbit, { a: 2.2, e: 0.1, d: 88 });
    this.ui.showLook(true, this.flight.a.touchdown?.water && this.flight.struck ? "You, and the real one beside you" : "Your flight");
  }

  /** Where the camera stood beside the numbers, for when they come back. */
  private readonly kept = { a: 0, e: 0, d: 0 };
  private keep() {
    const { a, e, d } = this.view.orbit;
    Object.assign(this.kept, { a, e, d });
  }

  private toggleLook() {
    if (this.state === "results") {
      if (this.wreck) return;
      this.keep();
      this.view.side = 0;
      this.state = "look";
      host.flying(true);
      this.ui.showLook(true);
    } else if (this.state === "look" || this.state === "watch") {
      this.state = "results";
      host.flying(false);
      this.view.look = "outside";
      Object.assign(this.view.orbit, this.kept);
      this.view.side = BESIDE.side;
      if (this.wreck) this.ui.black(true);
      this.ui.backToResults();
    }
  }

  private drag(dx: number, dy: number, zoom: number) {
    const o = this.view.orbit;
    o.a += dx * 0.006;
    o.e = clamp(o.e + dy * 0.004, 0.02, 1.3);
    o.d = clamp(o.d * zoom, 40, 420);
  }

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    // A 120 Hz screen gets every other beat: an even 60 looks better than an uneven 80, and stays cooler.
    this.pace += (Math.min(now - this.seen, 17) - this.pace) * 0.05;
    this.seen = now;
    if (this.pace < 9.6 && now - this.last < 12) return;
    const dt = clamp((now - this.last) / 1000, 0, 0.1);
    this.last = now;
    // Behind the pause screen and the settings nothing moves: the last picture stays, and the chip rests.
    this.stillFor = this.state === "paused" || settingsOpen() ? this.stillFor + 1 : 0;
    // In the air the stick is read with the controls. Everywhere else a controller's buttons still have to be heard.
    if (this.state !== "flying" && this.state !== "after") this.input.pad();
    if (this.stillFor < 4 && !this.blind) this.step(dt);
  };

  /** One frame. Kept apart from the browser's clock so tests can drive it. */
  step(dt: number) {
    const { flight: f, view, ui, input } = this;
    ui.tick(dt);
    // The first screen and the results move, too. A slow phone has found its sharpness there before anybody flies.
    this.quality.tick(dt, this.state !== "paused", f.a.ra);
    const { width: w, height: h } = this.quality.fit();
    if (this.state === "flying" && (this.breath > 0 || this.moving > 0)) {
      // On the way into the seat, or just back: the airplane waits, and the hands find their middle.
      const sat = this.moving > 0;
      if (sat && (this.moving -= dt) <= 0) view.enter(0);
      if (!sat) this.breath -= dt;
      input.sample(f.c, dt);
      if (!sat && this.breath <= 0) void this.sound.pause(false);
      view.hud = sat ? clamp(1 - this.moving / 0.3, 0, 1) : 1;
      view.draw(f, dt, w, h);
    } else if (this.state === "flying" || this.state === "after") {
      if (!f.ending || f.ending === "runway") input.sample(f.c, dt);
      else {
        // The river has her. The stick goes back to the middle, and the nose comes down.
        const k = Math.exp(-dt * 2.5);
        f.c.pitch *= k;
        f.c.roll *= k;
        f.c.rudder *= k;
        input.pad();
      }
      if (this.pacing < 1) this.pacing = Math.min(1, this.pacing + dt / 0.8);
      // Over without a landing: she stays where she is.
      const held = !!f.over && !f.ending;
      if (!held) f.update(dt * this.pacing);
      if (held) this.idle += dt;
      this.tape.add(f.t, f.radio.clock, f.a);
      this.trace();
      this.callouts(dt);
      ui.sync(f);
      this.teach();
      if (this.challenge?.counts === "skim") ui.count(this.challenge, f.ending || f.over ? null : f.value);
      // The geese are not to be missed.
      if (view.chasing && f.radio.strikeIn !== null && !f.struck && f.radio.strikeIn < 3) view.chase(false);
      if (f.t - this.marked > 0.8 || this.track.length === 0) {
        this.marked = f.t;
        if (!f.ending) this.track.push([f.flown, f.a.z / FT]);
      }
      if ((f.ending || f.over) && this.state === "flying") this.ended();
      if (this.state === "after") this.after(dt);
      if (this.outside) this.ease(dt);
      // A hop of a hand's breadth is no flying: the instruments come back only if she really leaves the river.
      else view.hud = f.a.touchdown && f.a.ra < 1.5 ? 0.35 : 1;
      this.sound.update(this.still());
      if (this.dark < 0.35) view.draw(f, dt, w, h);
    } else if (this.state === "watch") {
      const end = this.wreck ? this.tape.end - f.after : this.tape.end;
      this.replayT += dt;
      if (this.replayT > end + (this.wreck ? 1.2 : 0)) this.replayT = this.opening();
      const d = f.a.touchdown;
      view.replay(this.tape, Math.min(this.replayT, end), w, h, dt, d?.water && f.struck ? { t: d.t, x: d.x, y: d.y, track: d.track } : null);
    } else if (!(this.state === "results" && this.wreck)) {
      // Waiting, reading or paused: the river still moves.
      if (this.state === "ready") return view.home(f.start, dt, w, h, f);
      if (this.state !== "paused") {
        if (f.ending) f.update(dt);
        this.sound.update(this.still());
        view.look = "outside";
        if (this.state === "results") this.ease(dt);
      }
      view.hud = 0;
      view.draw(f, this.state === "paused" ? 0 : dt, w, h);
    }
  }

  /** From the end of the flight to the results. A tap goes there at once. */
  private after(dt: number) {
    const { flight: f, view } = this;
    if (this.wreck) {
      this.dark += dt;
      // Long enough for what is said then.
      if (this.dark > 11 || (this.dark > 3.6 && !f.radio.now && f.radio.quiet > 1.2)) this.finish();
      return;
    }
    view.hud = 0.35 * clamp(1 - f.after / 0.8, 0, 1);
    if (!f.ending) {
      // A challenge without a landing: a look at her from outside, and what it was worth.
      if (!this.outside && this.idle > 0.7) this.shot();
      else if (this.outside && this.idle > 2) this.finish();
      return;
    }
    // A moment in the seat with the river on the glass, then one shot from outside that stays until somebody flies again.
    if (f.ending === "water" && f.after > 0.5 && (view.washed > 1.2 || f.after > 2) && !this.outside) this.shot();
    if (f.ending === "runway" && f.after > 2.4 && !this.outside) this.shot();
    if (!this.outside) return;
    this.idle += dt;
    if (this.idle > 2) this.early();
    if (this.idle > 5.5) this.finish();
  }
  /** Back from close beside her to where the numbers leave room. */
  private ease(dt: number) {
    const o = this.view.orbit;
    if (o.d < BESIDE.d) o.d += (BESIDE.d - o.d) * (1 - Math.exp(-dt * 0.6));
  }
  private shot() {
    this.outside = true;
    this.idle = 0;
    this.view.splashShot();
    this.ui.hush(3);
    this.view.side = BESIDE.side;
  }
}

const game = new Game();
(window as unknown as { unable: Game }).unable = game;
record.doing("loading");
// Just after going on, waking can take a slow phone longer than a moment. Only what stays silent pauses the flight.
game.sound.onSilenced = () => void setTimeout(() => game.sound.ctx?.state !== "running" && game.pause(true), 1200);
game.sound.onError = (e) => record.warn("sound", e);
/** Start the page again, but not where nobody sees it. */
/** Once the game is in front, or after a while anyway. A phone may refuse to draw for an app that isn't. */
function front(): Promise<void> {
  return new Promise((go) => {
    if (!document.hidden) return go();
    document.addEventListener("visibilitychange", () => go(), { once: true });
    setTimeout(go, 60_000);
  });
}
const again = () => (document.hidden ? document.addEventListener("visibilitychange", again, { once: true }) : location.reload());
/** The picture is not always given back. */
let patience = 0;
const wait = () => {
  clearTimeout(patience);
  patience = window.setTimeout(() => {
    if (!game.gl.isContextLost()) return;
    if (document.hidden) document.addEventListener("visibilitychange", wait, { once: true });
    else location.reload();
  }, 4000);
};
game.canvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  if (!game.away) lost.again();
  record.warn("graphics", `the picture was lost while ${game.state}, ${lost.times} times lately ${(e as WebGLContextEvent).statusMessage}`);
  game.goneDark();
  wait();
});
game.canvas.addEventListener("webglcontextrestored", () => {
  clearTimeout(patience);
  game.comeToLight().catch((e) => {
    record.warn("graphics", `not drawn again: ${e?.stack ?? e}`);
    if (!game.gl.isContextLost()) again();
  });
});
game.load().catch((e) => {
  record.warn("load", String(e?.stack ?? e));
  // Then it is not the page's fault, and it is about to start again.
  if (game.gl.isContextLost()) return;
  // What a browser calls a download that broke off, in three dialects.
  game.ui.failed(/fetch|load failed|network/i.test(String(e?.message)) ? "The download broke off." : String(e?.message ?? e));
});

import { Sound } from "./audio/engine.ts";
import { Flight, type Start } from "./game/flight.ts";
import { grade, type Score } from "./game/score.ts";
import { enter, page, readBook, readSettings, writeSettings } from "./game/settings.ts";
import { Tape } from "./game/tape.ts";
import { View } from "./game/view.ts";
import { Input, type Action } from "./input/input.ts";
import { host } from "./native/host.ts";
import { openContext, type GL } from "./render/gl.ts";
import { pickFormat, Scene } from "./render/scene.ts";
import { Quality } from "./render/quality.ts";
import { clamp, FT } from "./sim/math.ts";
import { el } from "./ui/dom.ts";
import { backInSettings, closeSettings, openSettings, settingsOpen, type SettingsContext } from "./ui/settings-page.ts";
import { record } from "./debug/record.ts";
import type { Subject } from "./debug/check.ts";
import { Ui } from "./ui/ui.ts";
import { WorldLoader } from "./world/load.ts";
import type { World } from "./world/unfold.ts";

declare const __DEV__: boolean;
type State = "loading" | "ready" | "flying" | "after" | "results" | "look" | "watch" | "paused";

class Game {
  state: State = "loading";
  readonly settings = readSettings();
  readonly book = readBook();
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
  private wokenAt = -1e9;
  /** Out of sight: another app, another tab, a phone call. */
  private asleep = false;
  /** Frames drawn since the picture stopped moving. */
  private stillFor = 0;
  /** Milliseconds between the screen's own beats, and when the last one was. */
  private pace = 16;
  private seen = 0;
  private last = 0;
  private replayT = 0;
  private score: Score | null = null;
  private said = 0;
  private before: State = "ready";
  private thumbs = new Set<number>();
  private lesson = 0;

  constructor() {
    this.gl = openContext(this.canvas, true);
    this.quality = new Quality(this.canvas, this.settings.sharp);
    this.ui = new Ui(document.getElementById("ui")!, {
      begin: () => void this.begin(),
      retry: () => this.retry(),
      pick: (s) => this.pick(s),
      pause: (on) => this.pause(on),
      home: () => this.toReady(this.flight.start),
      settings: () => this.openSettings(),
      watch: () => this.watch(),
      look: () => this.toggleLook(),
      flaps: (i) => (this.flight.c.flaps = i),
      throttle: (v) => (this.flight.c.throttle = v),
      speedbrake: (v) => (this.flight.c.speedbrake = v),
      trim: (v) => (this.flight.c.trim = v),
      gear: () => this.act("gear"),
      brakes: () => this.act("brakes"),
      tick: () => this.settings.haptics && host.haptic("tick"),
      stick: (v) => (this.input.touch = v),
      drag: (dx, dy, z) => this.drag(dx, dy, z),
    });
    document.getElementById("ui")!.append(el("div", "turn", el("h1", "", "Unable"), el("p", "", "Turn the phone on its side.")));
    this.input.listen(window);
    this.input.onAction = (a) => this.act(a);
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
    window.addEventListener("resize", () => (this.stillFor = 0));
    host.onPause = () => this.leave();
    host.onResume = () => this.comeBack();
    host.onBack = () => this.back();
    // Both thumbs down is the way to start on a phone: hands are then where they will be flying.
    window.addEventListener("pointerdown", (e) => {
      // A finger on a button means the button.
      if (e.pointerType !== "touch" || (e.target as Element).closest?.("button")) return;
      this.thumbs.add(e.pointerId);
      if (this.woken && this.thumbs.size >= 2 && this.state === "ready") void this.begin();
      else if (this.woken && this.thumbs.size >= 2 && this.state === "results") this.retry();
    });
    for (const n of ["pointerup", "pointercancel"] as const)
      window.addEventListener(n, (e) => {
        this.thumbs.delete(e.pointerId);
        // Seen enough of the slide.
        if (n === "pointerup" && this.state === "after" && this.flight.after > 1.2 && !(e.target as Element).closest?.("button")) return this.finish();
        // Two thumbs at once never make a click, and they are how a flight starts. So the first touch of any kind wakes the page.
        if (n === "pointerup" && e.pointerType === "touch" && !this.woken && this.state === "ready" && !(e.target as Element).closest?.("button")) void this.begin();
      });
  }

  async load() {
    const { gl, ui } = this;
    const loader = new WorldLoader("", () => new Worker("worker.js"));
    loader.onProgress = (p) => ui.progress(p);
    const format = pickFormat(gl);
    const early: [number, Uint8Array][] = [];
    loader.onTile = (k, d) => (this.scene ? this.scene.putTile(k, d) : early.push([k, d]));
    const sound = this.sound.fetch("").catch((e) => host.log(`sound: ${e}`));
    const l = await loader.start(format);
    this.world = l.world;
    this.scene = new Scene(gl, l, format);
    for (const [k, d] of early) this.scene.putTile(k, d);
    // The chip has its own copy of the shapes now: 37 MB the page can have back.
    l.world.chunks.length = 0;
    l.world.terrain.vertices = new ArrayBuffer(0);
    l.world.terrain.indices = new Uint32Array(0);
    this.view = new View(gl, this.scene);
    await Promise.all([l.pictures, sound]);
    this.scene.tilesDone();
    this.view.warm();
    if (host.native) {
      this.woken = true;
      void this.sound.unlock().then(() => this.levels());
    }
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

  /** Which way to steer, given the setting and the device. */
  private steerBy() {
    const s = this.settings.steer;
    const touch = matchMedia("(pointer: coarse)").matches;
    this.input.way = s === "auto" ? (touch ? (this.input.tilting || !this.woken ? "tilt" : "touch") : "mouse") : s;
    this.input.full = this.settings.tilt;
  }

  private fresh(start: Start) {
    const { sound, view, ui } = this;
    this.tape.clear();
    this.score = null;
    this.said = 1e9;
    this.lesson = 0;
    view.reset();
    view.hoops = this.settings.hoops;
    sound.cut();
    this.flight = new Flight(
      start,
      this.world,
      {
        call: (c) => {
          host.log(`radio ${c.id}`);
          sound.play(c);
          ui.say(c);
        },
        cut: () => sound.cut(),
        happen: (what, force) => this.happen(what, force),
      },
      this.settings.law,
      Math.floor(Math.random() * 1e9),
    );
  }

  private toReady(start: Start) {
    this.settings.start = start;
    writeSettings(this.settings);
    this.fresh(start);
    this.state = "ready";
    this.sound.update(this.still());
    this.invite();
  }

  /** Say how to start and what steers. */
  private invite() {
    this.steerBy();
    const start = this.flight.start;
    const w = this.input.way;
    const how = !this.woken
      ? w === "mouse" || w === "keys"
        ? "The mouse is the stick. Pull back to climb.\nClick to fly."
        : "Turn the sound on.\nTap to begin."
      : w === "tilt"
        ? "Hold the phone the way you like to hold it.\nBoth thumbs down when ready."
        : w === "touch"
          ? "Drag anywhere to steer.\nBoth thumbs down when ready."
          : w === "mouse"
            ? "The mouse is the stick. Pull back to climb.\nClick to fly."
            : "Arrow keys steer. Down is pull.\nPress space to fly.";
    const keys = w === "mouse" || w === "keys" ? "F flaps   +/- throttle   G gear   B brakes   [ ] trim   / speedbrake   R again   P pause" : "";
    this.ui.showReady(this.settings, start, how, keys);
    this.ui.sync(this.flight);
  }

  private pick(start: Start) {
    this.toReady(start);
  }

  /** The first touch wakes sound and motion. After that a flight begins at once. */
  private async begin() {
    // The click that belongs to the waking touch comes right after it, and must not start the flight as well.
    if (this.state !== "ready" || performance.now() - this.wokenAt < 400) return;
    if (!this.woken) {
      const waking = this.wake();
      if (matchMedia("(pointer: coarse)").matches) return;
      await waking;
      if (this.state !== "ready") return;
    }
    void this.sound.pause(false);
    this.steerBy();
    this.input.center();
    this.fly();
  }

  private async wake() {
    this.woken = true;
    this.wokenAt = performance.now();
    const tilt = this.settings.steer === "auto" || this.settings.steer === "tilt" ? this.input.askForTilt() : Promise.resolve(false);
    await this.sound.unlock();
    this.levels();
    // Give the sensor a moment to speak before deciding there is none.
    if (await tilt) await new Promise((r) => setTimeout(r, 160));
    // Somebody quick is flying by now, and must not be sent back.
    if (this.state === "ready") this.invite();
  }

  private fly() {
    this.state = "flying";
    this.note = 0;
    record.doing(`flying from the ${this.flight.start}`);
    host.log(`start ${this.flight.start} ${this.settings.law} ${this.input.way}`);
    host.flying(true);
    this.ui.showFlying(this.input.way === "touch");
  }

  retry() {
    this.sound.cut();
    this.fresh(this.flight.start);
    this.steerBy();
    this.input.center();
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
  private comeBack() {
    if (!this.asleep || document.hidden) return;
    this.asleep = false;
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
      this.ui.showPaused(true);
    } else if (this.state === "paused") {
      this.state = this.before;
      this.ui.showPaused(false);
      void this.sound.pause(false);
      host.flying(true);
      // The hands have moved. Where the phone is now is the middle again.
      if (this.input.way === "tilt") this.input.center();
    }
  }

  /** Back closes what is open, then pauses, then goes to the first screen. From there it leaves. */
  private back(): boolean {
    if (settingsOpen()) backInSettings(this.settingsContext);
    else if (this.state === "look" || this.state === "watch") this.toggleLook();
    else if (this.state === "flying" || this.state === "after") this.pause(true);
    else if (this.state === "paused" || this.state === "results") this.toReady(this.flight.start);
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
    subject: this.subject(),
    changed: () => this.settingsChanged(),
    closed: () => {
      if (this.state === "ready") this.toReady(this.flight.start);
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
      graphics: () => ({ renderer: name(), format: this.scene?.kind ?? "?", size: `${this.canvas.width} by ${this.canvas.height}`, scale: this.quality.scale, fps: this.quality.fps, drops: this.quality.drops, lost: this.gl.isContextLost() }),
      sound: () => ({ state: this.sound.ctx?.state ?? "not started", tape: this.sound.ready || !this.woken, volume: this.settings.radio }),
      motion: () => ({ heard: this.input.tilting, way: this.input.way, up: `${this.input.up.x.toFixed(2)} ${this.input.up.y.toFixed(2)} ${this.input.up.z.toFixed(2)}` }),
      world: () => ({ tiles: this.world?.tiles.length ?? 0, ok: this.state !== "loading" }),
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
    this.view.hoops = this.settings.hoops;
    this.steerBy();
  }

  private act(a: Action) {
    const c = this.flight?.c;
    if (settingsOpen()) {
      if (a === "pause") closeSettings(this.settingsContext);
      return;
    }
    if (!c) return;
    const flying = this.state === "flying";
    if (a === "go") {
      if (this.state === "ready") void this.begin();
      else if (this.state === "results") this.retry();
      else if (this.state === "after" && this.flight.after > 1.2) this.finish();
      else if (this.state === "paused") this.pause(false);
    } else if (a === "retry" && this.state !== "ready" && this.state !== "loading") {
      if (this.state === "paused") this.ui.showPaused(false);
      this.retry();
    } else if (a === "pause") this.pause(this.state !== "paused");
    else if (a === "view" && (this.state === "results" || this.state === "look")) this.toggleLook();
    if (!flying) return;
    const step = (v: number, d: number, lo: number, hi: number) => clamp(v + d, lo, hi);
    if (a === "flaps+") c.flaps = step(c.flaps, 1, 0, 4);
    else if (a === "flaps-") c.flaps = step(c.flaps, -1, 0, 4);
    else if (a === "gear") {
      if (!this.flight.a.onGround) c.gearDown = !c.gearDown;
    } else if (a === "brakes") c.brakes = !c.brakes;
    else if (a === "throttle+") c.throttle = step(c.throttle, 0.25, 0, 1);
    else if (a === "throttle-") c.throttle = step(c.throttle, -0.25, 0, 1);
    else if (a === "sbrk") c.speedbrake = c.speedbrake > 0.5 ? 0 : 1;
    else if (a === "trim+") c.trim = step(c.trim, 0.04, -1, 1);
    else if (a === "trim-") c.trim = step(c.trim, -0.04, -1, 1);
    this.ui.sync(this.flight);
  }

  /** Once a second while debug mode is on: enough to retrace a flight. */
  private note = 0;
  private trace() {
    const f = this.flight;
    if (!record.on || f.t - this.note < 1) return;
    this.note = f.t;
    const a = f.a;
    record.add("fly", `t ${f.t.toFixed(0)} clock ${f.radio.clock.toFixed(0)} ${(a.cas / 0.514444).toFixed(0)}kt ${(a.z / FT).toFixed(0)}ft ${((a.vs / FT) * 60).toFixed(0)}fpm pitch ${(a.theta * 57.3).toFixed(0)} bank ${(a.phi * 57.3).toFixed(0)} aoa ${(a.alpha * 57.3).toFixed(1)} flaps ${f.c.flaps} stick ${f.c.pitch.toFixed(2)},${f.c.roll.toFixed(2)} off ${f.route.off.toFixed(0)}m ${this.quality.fps.toFixed(0)}fps`);
  }

  private happen(what: string, force: number) {
    const { sound, view } = this;
    const buzz = (k: "tick" | "light" | "heavy") => this.settings.haptics && host.haptic(k);
    if (what === "bird") {
      sound.thump(force, 62 + Math.random() * 40, 0.42);
      view.jolt(force * 0.9);
      buzz("heavy");
    } else if (what === "wheels") {
      sound.thump(0.25 + 0.6 * force, 55, 0.2);
      view.jolt(force * 0.6);
      buzz(force > 0.5 ? "heavy" : "light");
    } else if (what === "touch") {
      sound.splash(force);
      view.jolt(0.5 + force * 2);
      buzz("heavy");
      this.burst(force);
    } else if (what === "skip") {
      sound.splash(force * 0.6);
      view.jolt(0.4 + force);
      buzz("heavy");
      this.burst(force * 0.6);
    } else if (what === "crash") {
      sound.cut();
      sound.thump(1, 40, 0.9);
      sound.burst(1, 500, 1.6, 0.2);
      view.jolt(4);
      buzz("heavy");
    }
    host.log(`event ${what} ${force.toFixed(2)}`);
  }

  private burst(force: number) {
    const a = this.flight.a;
    for (const s of [-1, 1]) this.view.spray.throw(60 + Math.floor(120 * force), a.x + Math.cos(a.psi) * 6 * s, a.y - Math.sin(a.psi) * 6 * s, 0.3, a.ve * 0.6 + Math.cos(a.psi) * s * 14, a.vn * 0.6 - Math.sin(a.psi) * s * 14, 9 + 12 * force, 6, 2 + 2.4 * force, 2);
  }

  private still() {
    const a = this.flight.a;
    return { n1: a.n1, tas: a.tas, gs: a.gs, gear: a.gear, flap: a.flap, sbrk: a.sbrk, onGround: a.onGround, inWater: a.inWater, margin: a.airborne && !a.onGround ? a.margin : 99, outside: this.view.look === "outside", struck: this.flight.struck ? this.flight.since : 0, still: false };
  }

  /** Heights spoken on the way down, as the real airplane does. */
  private callouts() {
    const f = this.flight;
    const h = f.a.ra / FT;
    if (!f.a.airborne || f.ending || !f.struck) {
      this.said = h;
      return;
    }
    if (this.settings.callouts)
      for (const [ft, w] of [
        [1000, "h1000"],
        [500, "h500"],
        [200, "h200"],
        [100, "h100"],
        [50, "h50"],
        [40, "h40"],
        [30, "h30"],
        [20, "h20"],
        [10, "h10"],
      ] as const)
        if (this.said > ft && h <= ft) {
          this.sound.say(w);
          break;
        }
    if (this.settings.warnings && f.a.margin < 1.2 && f.a.tas > 25) this.sound.say("stall");
    this.said = h > this.said ? Math.min(h, this.said + 40) : h;
  }

  /** One line at a time for somebody who has never taken off. Each goes when it is done. */
  private teach() {
    const f = this.flight;
    const c = f.c;
    const a = f.a;
    if (f.start !== "runway" || f.struck || f.ending || a.z > 230) return this.ui.coachLine("");
    const touch = matchMedia("(pointer: coarse)").matches;
    const w = this.input.way;
    let s = "";
    if (a.gs < 2 && c.flaps === 0) s = touch ? "Slide |FLAP| down one or two notches" : "Press |F| for flaps, once or twice";
    else if (c.throttle < 0.9 && a.gs < 45) s = touch ? "Slide |THROT| all the way up" : "Hold |+| for full throttle";
    else if (c.brakes) s = touch ? "Tap |BRAKES| to let go" : "Press |B| to let go of the brakes";
    else if (a.onGround && a.cas < 65) s = "Wait for |140| knots";
    else if (a.onGround) s = w === "tilt" ? "Pull the top of the phone |toward you|" : w === "mouse" ? "|Pull back|, gently" : "|Pull|, gently";
    else if (c.gearDown) s = touch ? "Tap |GEAR|, then follow the hoops" : "|G| for gear up, then follow the hoops";
    else if (a.z < 200) s = "Follow the hoops. They are the |real| flight path.";
    this.ui.coachLine(s);
    void this.lesson;
  }

  private watch() {
    if (this.state !== "results") return;
    this.state = "watch";
    this.replayT = Math.max(this.tape.start, this.tape.end - this.flight.after - 38);
    this.view.orbit.a = 2.5;
    this.view.orbit.e = 0.1;
    this.view.orbit.d = 92;
    this.ui.showLook(true, "You, and the real one as a ghost");
  }

  private toggleLook() {
    if (this.state === "results") {
      this.state = "look";
      this.ui.showLook(true);
    } else if (this.state === "look" || this.state === "watch") {
      this.state = "results";
      this.view.look = "outside";
      this.ui.backToResults();
    }
  }

  private drag(dx: number, dy: number, zoom: number) {
    const o = this.view.orbit;
    o.a += dx * 0.006;
    o.e = clamp(o.e + dy * 0.004, 0.02, 1.3);
    o.d = clamp(o.d * zoom, 34, 420);
  }

  private finish() {
    const f = this.flight;
    const d = f.a.touchdown;
    // Without the birds it is not this flight, however soft: nothing to grade and nothing to count.
    this.score = f.ending === "water" && d && f.struck ? grade(d) : null;
    const rank = this.score?.rank ?? (f.ending === "runway" ? "good" : "crash");
    const rec = !f.struck && (f.ending === "water" || f.ending === "runway") ? null : enter(this.book, page(f.start, this.settings.law), rank, this.score && d ? { points: this.score.points, kt: d.kt, fpm: d.fpm } : null);
    this.state = "results";
    record.doing("reading the results");
    host.flying(false);
    this.ui.showResults(f, this.score, rec, this.input.way === "tilt" ? "or both thumbs down" : this.input.way === "touch" ? "or both thumbs down" : "or press space");
    if (d) host.log(`touchdown ${f.ending} ${d.kt.toFixed(1)} kt ${d.fpm.toFixed(0)} fpm pitch ${d.pitch.toFixed(1)} roll ${d.roll.toFixed(1)} flaps ${d.flaps}`);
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
    if (this.stillFor < 4) this.step(dt, now);
  };

  /** One frame. Kept apart from the browser's clock so tests can drive it. */
  step(dt: number, now = performance.now()) {
    const { flight: f, view, ui, input } = this;
    this.quality.tick(dt, this.state === "flying", f.a.ra);
    const { width: w, height: h } = this.quality.fit();
    if (this.state === "flying" || this.state === "after") {
      if (!f.ending || f.ending === "runway") input.sample(f.c, dt);
      f.update(dt);
      this.tape.add(f.t, f.radio.clock, f.a);
      this.trace();
      this.callouts();
      ui.sync(f);
      this.teach();
      if (f.ending && this.state === "flying") {
        this.state = "after";
        ui.hideFlying();
      }
      if (this.state === "after") {
        const wet = f.ending === "water";
        view.hud = clamp(1 - f.after / 1.2, 0, 1);
        // Stay in the seat until the river has come over the glass, then watch her slow down from outside.
        if (wet && (view.washed > 2.2 || f.after > 7)) view.look = "outside";
        if (f.after > (wet ? 20 : f.ending === "runway" ? 5 : 1.8) || (wet && f.after > 5 && f.a.gs < 7)) this.finish();
      } else view.hud = 1;
      this.sound.update(this.still());
      view.draw(f, dt, w, h);
    } else if (this.state === "watch") {
      this.replayT += dt;
      if (this.replayT > this.tape.end) this.replayT = Math.max(this.tape.start, this.tape.end - f.after - 38);
      view.replay(this.tape, this.replayT, w, h, dt, true);
    } else {
      // Waiting, reading or paused: the river still moves.
      if (this.state !== "paused" && this.state !== "ready") {
        f.update(dt);
        this.sound.update(this.still());
        view.look = "outside";
        if (this.state === "results") view.orbit.a += dt * 0.02;
      }
      view.hud = this.state === "ready" ? 0 : 1;
      view.draw(f, this.state === "paused" ? 0 : dt, w, h);
    }
    void now;
  }
}

const game = new Game();
(window as unknown as { unable: Game }).unable = game;
record.doing("loading");
game.sound.onSilenced = () => game.pause(true);
game.sound.onError = (e) => record.warn("sound", e);
game.canvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  record.warn("graphics", `the picture was lost while ${game.state}`);
});
game.canvas.addEventListener("webglcontextrestored", () => location.reload());
game.load().catch((e) => {
  record.warn("load", String(e?.stack ?? e));
  game.ui.failed(String(e?.message ?? e));
});

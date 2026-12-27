/** What the phone apps add to the page: haptics, staying awake, a place for the record. In a browser it does what it can. */
interface Bridge {
  post(m: object): void;
}
declare const __VERSION__: string;
const w = globalThis as unknown as {
  webkit?: { messageHandlers?: { unable?: { postMessage(m: object): void } } };
  UnableHost?: { postMessage(json: string): void };
  __UNABLE_HOST__?: { platform: string; version: string; device: string; system: string };
};
const bridge: Bridge | null = w.webkit?.messageHandlers?.unable ? { post: (m) => w.webkit!.messageHandlers!.unable!.postMessage(m) } : w.UnableHost ? { post: (m) => w.UnableHost!.postMessage(JSON.stringify(m)) } : null;

class Host {
  readonly info = w.__UNABLE_HOST__ ?? null;
  readonly native = !!bridge;
  readonly version = typeof __VERSION__ === "string" ? __VERSION__ : "dev";
  onPause: () => void = () => {};
  onResume: () => void = () => {};
  /** Android's back gesture. True when the page had something to close. */
  onBack: () => boolean = () => false;
  /** Newest lines of the record; the debug page takes over from here. */
  onLog: (line: string) => void = () => {};
  private lock: { release(): Promise<void> } | null = null;

  ready() {
    bridge?.post({ do: "ready" });
  }
  haptic(k: "tick" | "light" | "heavy") {
    if (bridge) bridge.post({ do: "haptic", k });
    else navigator.vibrate?.(k === "tick" ? 8 : k === "light" ? 20 : 45);
  }
  /** Keep the screen on while somebody is flying. */
  flying(on: boolean) {
    if (bridge) return bridge.post({ do: "awake", on });
    const wl = (navigator as unknown as { wakeLock?: { request(k: string): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (on && !this.lock) wl?.request("screen").then((l) => (this.lock = l), () => {});
    else if (!on) {
      this.lock?.release().catch(() => {});
      this.lock = null;
    }
  }
  /** Hand a text file to the person: the share sheet in the apps, a download in a browser. */
  async share(name: string, text: string) {
    if (bridge) return bridge.post({ do: "share", name, text });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: "text/markdown" })), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 20_000);
  }
  /** Hand a picture to the person: the share sheet where there is one, a download on a computer. False when it was called off. */
  async sharePicture(name: string, picture: Blob, words: string): Promise<boolean> {
    if (bridge) {
      const b = new Uint8Array(await picture.arrayBuffer());
      let s = "";
      for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
      bridge.post({ do: "share", name, b64: btoa(s), text: words });
      return true;
    }
    const files = [new File([picture], name, { type: picture.type })];
    if (navigator.canShare?.({ files }) && matchMedia("(pointer: coarse)").matches)
      return navigator.share({ files, text: words }).then(
        () => true,
        () => false,
      );
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(picture), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 20_000);
    return true;
  }
  /** Trouble, told to the app around the page as well: a page that goes down takes its own record with it. */
  note(text: string) {
    bridge?.post({ do: "note", text });
  }
  /** A fact for both records. */
  tell(line: string) {
    this.log(line);
    this.note(line);
  }
  log(line: string) {
    this.onLog(line);
  }
}
export const host = new Host();
(globalThis as unknown as { unablePause: () => void }).unablePause = () => host.onPause();
(globalThis as unknown as { unableBack: () => boolean }).unableBack = () => host.onBack();
(globalThis as unknown as { unableResume: () => void }).unableResume = () => host.onResume();

/** The few DOM helpers the game needs. */
type Kid = Node | string | null | undefined | false;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) if (k) e.append(k);
  return e;
}
export const button = (cls: string, label: string, act: () => void, ...kids: Kid[]) => {
  const b = el("button", cls, ...(kids.length ? kids : [label]));
  b.type = "button";
  b.setAttribute("aria-label", label);
  // Browsers make a click for the first finger only, and while somebody flies one thumb is often down already.
  let acted = -1e9;
  b.addEventListener("pointerup", (e) => {
    if (e.pointerType !== "touch" || e.isPrimary || !b.contains(document.elementFromPoint(e.clientX, e.clientY))) return;
    acted = performance.now();
    // Whatever lies under it must not hear of it, too.
    e.stopPropagation();
    act();
  });
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    if (performance.now() - acted > 500) act();
  });
  return b;
};
/** Write text only when it changed, so nothing is laid out for nothing. */
export const put = (e: HTMLElement, s: string) => {
  if (e.textContent !== s) e.textContent = s;
};
export const show = (e: HTMLElement, on: boolean) => e.classList.toggle("off", !on);

const store = "unable.";
export function load<T>(key: string, or: T): T {
  try {
    const s = localStorage.getItem(store + key);
    return s === null ? or : (JSON.parse(s) as T);
  } catch {
    return or;
  }
}
export function save(key: string, v: unknown) {
  try {
    localStorage.setItem(store + key, JSON.stringify(v));
  } catch {
    // Private windows have no storage. The game works without it.
  }
}
export const forget = (key: string) => {
  try {
    localStorage.removeItem(store + key);
  } catch {
    // As above.
  }
};

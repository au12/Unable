/** Keeps the whole game in the browser, so it starts without a network. Only where the page came over https. */
declare const __FILES__: [path: string, hash: string][];
interface Later extends Event {
  waitUntil(p: Promise<unknown>): void;
}
interface Asked extends Event {
  request: Request;
  respondWith(r: Promise<Response>): void;
}
const sw = self as unknown as { addEventListener(n: string, f: (e: never) => void): void; skipWaiting(): Promise<void>; clients: { claim(): Promise<void> }; registration: { scope: string } };

const files = new Map(__FILES__);
const NAME = `unable-${hashOf([...files.values()].join())}`;
const key = (path: string) => new URL(`${path}?${files.get(path)}`, sw.registration.scope).href;

/** Short, for the name of the cache only. */
function hashOf(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

sw.addEventListener("install", (e: Later) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(NAME);
      const old = await Promise.all((await caches.keys()).filter((k) => k.startsWith("unable-") && k !== NAME).map((k) => caches.open(k)));
      for (const [path, hash] of files) {
        if (await cache.match(key(path))) continue;
        // What hasn't changed is taken over from the version before.
        let r: Response | undefined;
        for (const o of old) r ??= await o.match(key(path));
        if (!r) {
          const got = await fetch(new URL(path, sw.registration.scope), { cache: "no-cache" });
          if (!got.ok) throw new Error(`${path}: ${got.status}`);
          const body = await got.arrayBuffer();
          // A server that is just being updated could hand out the next version's file. Then this waits for another visit.
          const sum = [...new Uint8Array(await crypto.subtle.digest("SHA-256", body))].map((b) => b.toString(16).padStart(2, "0")).join("");
          if (!sum.startsWith(hash)) throw new Error(`${path} is from another version`);
          r = new Response(body, { headers: { "content-type": got.headers.get("content-type") ?? "application/octet-stream" } });
        }
        await cache.put(key(path), r);
      }
      await sw.skipWaiting();
    })(),
  );
});

sw.addEventListener("activate", (e: Later) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith("unable-") && k !== NAME) await caches.delete(k);
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener("fetch", (e: Asked) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || !u.href.startsWith(sw.registration.scope)) return;
  const path = u.href.slice(sw.registration.scope.length).replace(/[?#].*$/, "") || "index.html";
  if (!files.has(path)) return;
  e.respondWith(caches.open(NAME).then(async (c) => (await c.match(key(path))) ?? fetch(e.request)));
});

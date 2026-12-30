// Keeps previews and page files in the browser. Their addresses change with their content, so a kept
// one is never out of date. The page and the list come from the network, the kept copy stands in without one.
const FILES = "files-1", PICTURES = "pictures-1", MOST = 2000;

// the first visit is loaded before this file runs: fetch the page and what belongs to it once more, mostly from the browser's cache
async function first() {
  const base = self.registration.scope, cache = await caches.open(FILES);
  const page = await fetch(base);
  if (page.status !== 200) return;
  const parts = [...(await page.clone().text()).matchAll(/(?:href|src)="([^":]+\?v=[^"]+)"/g)].map(m => new URL(m[1], base).href);
  await cache.addAll([...new Set(parts), new URL("list.json", base).href]);
  await cache.put(base, page);
}
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(first().catch(() => {})); });
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name !== FILES && name !== PICTURES) await caches.delete(name);
  await trim(FILES, 24); await trim(PICTURES, MOST);
  await self.clients.claim();
})()));

async function trim(name, most) {
  const cache = await caches.open(name), keys = await cache.keys();
  for (const key of keys.slice(0, keys.length - most)) await cache.delete(key);
}

async function keep(name, request, answer) {
  try { await (await caches.open(name)).put(request, answer); } catch {} // no room: go on without
}

let added = 0;
async function kept(name, e) {
  const found = await caches.match(e.request, { cacheName: name });
  if (found) return found;
  const answer = await fetch(e.request);
  if (answer.status === 200) {
    const copy = answer.clone();
    e.waitUntil(keep(name, e.request, copy).then(() => ++added % 50 || trim(FILES, 24).then(() => trim(PICTURES, MOST))));
  }
  return answer;
}

async function fresh(e, key) {
  try {
    const answer = await fetch(e.request);
    if (answer.status === 200) { e.waitUntil(keep(FILES, key, answer.clone())); return answer; }
    return await caches.match(key, { cacheName: FILES }) ?? answer;
  } catch (error) {
    const found = await caches.match(key, { cacheName: FILES });
    if (found) return found;
    throw error;
  }
}

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url), base = new URL(self.registration.scope);
  if (e.request.method !== "GET" || url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  const path = url.pathname.slice(base.pathname.length);
  if (e.request.mode === "navigate") { if (!path || path === "index.html") e.respondWith(fresh(e, base.href)); }
  else if (path === "list.json") e.respondWith(fresh(e, base.href + "list.json"));
  else if (url.searchParams.has("v")) e.respondWith(kept(path.startsWith("previews/") ? PICTURES : FILES, e));
});

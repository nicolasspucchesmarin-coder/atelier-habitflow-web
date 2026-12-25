/* Service worker: la app funciona sin conexión y, con conexión, abre siempre la última versión.
   Si cambias archivos de vendor/ o icons/, sube el número de CACHE. */
const CACHE = "habitflow-pro-v9";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./privacidad.html",
  "./src/styles.css",
  "./src/variant.css",
  "./src/variant.js",
  "./src/duels.js",
  "./src/directory.js",
  "./src/arena.js",
  "./src/arena.css",
  "./src/race.js",
  "./src/race.css",
  "./src/year.js",
  "./src/year.css",
  "./src/firebase-config.js",
  "./src/core.js",
  "./src/sync.js",
  "./src/auth.js",
  "./src/app.js",
  "./vendor/chart.umd.min.js",
  "./vendor/firebase-app-compat.js",
  "./vendor/firebase-auth-compat.js",
  "./vendor/firebase-firestore-compat.js",
  "./vendor/fonts/bodoni-moda-latin-standard-normal.woff2",
  "./vendor/fonts/jost-latin-wght-normal.woff2",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable.png"
];
const SLOW_NETWORK = 3000;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE)
    .then(cache => cache.addAll(ASSETS.map(url => new Request(url, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  // Solo se borran las cachés de esta app: otras webs del mismo dominio pueden tener las suyas.
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("habitflow-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function fromNetwork(request) {
  const response = await fetch(request.url, { cache: "no-cache", credentials: "same-origin" });
  if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
  return response;
}
async function respond(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  const stable = /\/(vendor|icons)\//.test(new URL(request.url).pathname);
  if (stable && cached) return cached;
  const network = fromNetwork(request);
  try {
    if (!cached) return await network;
    // Con la red muy lenta se abre la copia guardada y la nueva queda lista para la próxima vez.
    const slow = new Promise(resolve => setTimeout(() => resolve(cached), SLOW_NETWORK));
    network.catch(() => {});
    const response = await Promise.race([network, slow]);
    return response.ok ? response : cached;
  } catch {
    if (cached) return cached;
    if (request.mode === "navigate") return (await caches.match("./index.html")) || Response.error();
    return Response.error();
  }
}
self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method === "GET" && new URL(request.url).origin === self.location.origin) event.respondWith(respond(request));
});

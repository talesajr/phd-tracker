/* Service worker do PhD Tracker: deixa o app abrir sem internet (campo).
 * Só cuida dos arquivos do próprio site — chamadas ao Firebase/Supabase passam direto. */
const CACHE = "phd-tracker-v7";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./vendor/leaflet/leaflet.min.js",
  "./vendor/leaflet/leaflet.min.css",
  "./vendor/leaflet/images/layers.png",
  "./vendor/leaflet/images/layers-2x.png",
  "./mapa/amazonia.json",
  "./vendor/jspdf/jspdf.umd.min.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const reqUrl = new URL(req.url);
  if (reqUrl.origin !== self.location.origin) return; // Firebase, Supabase e afins: rede direta

  // Navegação: rede com limite de 2,5 s (pega atualizações sem travar em sinal fraco), cache como reserva offline.
  if (req.mode === "navigate") {
    let putDone = Promise.resolve();
    const resposta = (async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      try {
        const res = await fetch(req, { signal: ctrl.signal });
        clearTimeout(timer);
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        const mesmaOrigem = !res.url || new URL(res.url).origin === self.location.origin;
        if (res.ok && mesmaOrigem && ct.includes("text/html")) {
          const copy = res.clone();
          putDone = caches.open(CACHE).then((c) => c.put("./index.html", copy)).catch(() => {});
          return res;
        }
        const cached = (await caches.match("./index.html")) || (await caches.match("./"));
        return cached || res;
      } catch {
        clearTimeout(timer);
        const cached = (await caches.match("./index.html")) || (await caches.match("./"));
        return cached || Response.error();
      }
    })();
    e.respondWith(resposta);
    e.waitUntil(resposta.then(() => putDone).catch(() => {}));
    return;
  }

  // Demais arquivos: cache primeiro, atualizando em segundo plano.
  const esperaAsset = /\.(js|css|json|webmanifest|png|jpg|jpeg|svg|ico)$/i.test(reqUrl.pathname);
  let putDone = Promise.resolve();
  const net = fetch(req)
    .then((res) => {
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      const mesmaOrigem = !res.url || new URL(res.url).origin === self.location.origin;
      if (res.ok && mesmaOrigem && !(esperaAsset && ct.includes("text/html"))) {
        const copy = res.clone();
        putDone = caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    });
  e.respondWith(
    caches.match(req).then((hit) => hit || net.catch(() => Response.error()))
  );
  e.waitUntil(net.then(() => putDone).catch(() => {}));
});

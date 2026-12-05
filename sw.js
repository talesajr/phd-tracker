/* Service worker do PhD Tracker: deixa o app abrir sem internet (campo).
 * Só cuida dos arquivos do próprio site — chamadas ao Firebase/Supabase passam direto. */
const CACHE = "phd-tracker-v14";
const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./data/academic-helpers.js",
  "./data/expedition-playbooks.js",
  "./data/hemiptera_ophiocordyceps.json",
  "./data/checklist-helpers.js",
  "./js/app.js",
  "./js/config.js",
  "./js/norm.js",
  "./js/state.js",
  "./js/icons.js",
  "./js/drawer.js",
  "./js/skiper.js",
  "./js/ui.js",
  "./js/sync.js",
  "./js/geo.js",
  "./js/gbif.js",
  "./js/export.js",
  "./js/field-pdf.js",
  "./js/import.js",
  "./js/views/dash.js",
  "./js/views/cron.js",
  "./js/views/courses.js",
  "./js/views/coll.js",
  "./js/views/cultures.js",
  "./js/views/fund.js",
  "./js/views/manu.js",
  "./js/views/taxonomy.js",
  "./js/views/dossier.js",
  "./js/views/trip.js",
  "./js/views/mapa.js",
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

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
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
  // Bloqueia cache de respostas HTML para .js/.css/assets (protege módulos ES contra portais cativos).
  const esperaAsset = /\.(js|mjs|css|json|webmanifest|png|jpg|jpeg|svg|ico)$/i.test(reqUrl.pathname);
  const esperaJsOuCss = /\.(js|mjs|css)$/i.test(reqUrl.pathname);
  let putDone = Promise.resolve();
  const net = fetch(req)
    .then((res) => {
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      const mesmaOrigem = !res.url || new URL(res.url).origin === self.location.origin;
      const ehHtml = ct.includes("text/html") || ct.includes("application/xhtml");
      const validoParaCache = res.ok && mesmaOrigem && !(esperaAsset && ehHtml) && !(esperaJsOuCss && (!ct || ehHtml));
      if (validoParaCache) {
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

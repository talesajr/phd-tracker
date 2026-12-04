/* ================= aba: mapa e localidades de campo =================
 * Localidades (Ducke, ZF-2…) com coordenada e raio; as coletas se ligam a elas por
 * escolha manual, pela coordenada (dentro do raio) ou pelo texto da localidade.
 * O mapa mostra o bioma Amazônia (IBGE no Brasil + ecorregiões de floresta úmida fora),
 * rios, localidades, coletas e uma grade de cobertura. Por padrão só espécimes em Hemiptera. */
import {
  PREF_MAPA_FUNDO,
  PREF_MAPA_HEMI,
  SITE_RAIO_PADRAO,
} from "../config.js";
import {
  carregarGeo,
  celulasDentro,
  celulasPlanejadas,
  chaveCelula,
  getGeoAmazonia,
  getMapaCelula,
  kmTxt,
  nomeLacuna,
  rankLacunas,
  setMapaCelula,
} from "../geo.js";
import {
  coordPar,
  distKm,
  ehHemiptera,
  esc,
  fmtDate,
  normCell,
  normTxt,
  uid,
} from "../norm.js";
import {
  lsGet,
  lsSet,
  pontoDaColeta,
  proximaViagem,
  siteDe,
  sitePlanejado,
  sitesDaViagem,
  siteVisitadoPorViagem,
  state,
} from "../state.js";
import {
  $,
  capturarGPS,
  markDirty,
  openModal,
  registerView,
  switchView,
  toast,
} from "../ui.js";
import { setCollFilter } from "./coll.js";
import { tripFields } from "./trip.js";

let mapaSoHemiptera = lsGet(PREF_MAPA_HEMI) !== "todos";
let mapaGradeVazia = false;
let mapaMostrarLacunas = true;

let leafletPronto = null;
let mapa = null;
let camadasDados = null;
let mapaRenderer = null;
let marcadorEu = null;
let mapaEnquadrarTimer = null;
let mapaFocoPendente = null;
let lacunasAtuais = [];

/* Ponto de extensão para a Fase 1B (dossiê completo da localidade). */
let siteDossierHook = null;
export function setOpenSiteDossier(fn) {
  siteDossierHook = typeof fn === "function" ? fn : null;
}
export function openSiteDossier(id) {
  if (siteDossierHook) return siteDossierHook(id);
  return editarSite(id);
}

const coletasDoMapa = () => state.collections.filter(c => !mapaSoHemiptera || ehHemiptera(c));

function carregarLeaflet() {
  if (window.L) return Promise.resolve();
  if (leafletPronto) return leafletPronto;
  leafletPronto = new Promise((ok, falha) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "./vendor/leaflet/leaflet.min.css";
    document.head.appendChild(css);
    const js = document.createElement("script");
    js.src = "./vendor/leaflet/leaflet.min.js";
    js.onload = () => ok();
    js.onerror = () => { leafletPronto = null; falha(new Error("não consegui carregar o mapa")); };
    document.head.appendChild(js);
  });
  return leafletPronto;
}

function calcularCobertura() {
  const tam = getMapaCelula();
  const amaz = celulasDentro(tam);
  const coletadas = new Map(), planejadas = new Set();
  coletasDoMapa().forEach(c => {
    const p = pontoDaColeta(c);
    if (!p) return;
    const k = chaveCelula(p.lat, p.lon, tam);
    coletadas.set(k, (coletadas.get(k) || 0) + 1);
  });
  celulasPlanejadas(tam).forEach(k => { if (!coletadas.has(k)) planejadas.add(k); });
  const naAmaz = k => amaz.has(k);
  return {
    tam, amaz, coletadas, planejadas,
    nAmaz: amaz.size,
    nColetadas: [...coletadas.keys()].filter(naAmaz).length,
    nPlanejadas: [...planejadas].filter(naAmaz).length,
  };
}

function contagemPorSite() {
  const m = new Map();
  coletasDoMapa().forEach(c => { const v = siteDe(c); if (v) m.set(v.s.id, (m.get(v.s.id) || 0) + 1); });
  return m;
}

function descreverLacuna(l) {
  return `<div class="coords" style="white-space:normal">a ${kmTxt(l.dGap)} da área amostrada mais próxima`
    + (l.rio ? ` · rio ${esc(l.rio)} a ${kmTxt(l.dRio)}` : "")
    + (l.cidade ? ` · ${esc(l.cidade)} a ${kmTxt(l.dCid)}` : "") + `</div>`;
}

function renderLacunas() {
  const el = $("#lacunas-lista");
  if (!el) return;
  el.innerHTML = lacunasAtuais.length
    ? `<div class="imp-note">Células da Amazônia ainda sem coleta nem viagem planejada, ordenadas pela distância até a área já amostrada
        mais próxima e pelo acesso (rio grande ou cidade por perto). Uma sugestão por região — ao planejar uma, a lista se recalcula.</div>`
      + lacunasAtuais.map((l, i) => `<div class="lacuna-item">
        <span class="lacuna-num">${i + 1}</span>
        <div class="lacuna-txt"><b>${esc(nomeLacuna(l).replace(/^./, c => c.toUpperCase()))}</b>${descreverLacuna(l)}</div>
        <button type="button" class="btn ghost sm" data-ver-lacuna="${i}">Ver no mapa</button>
        <button type="button" class="btn primary sm" data-planejar-lacuna="${i}">Planejar viagem aqui</button></div>`).join("")
    : `<div class="empty">Sem lacunas para sugerir nesta grade.</div>`;
}

function renderResumoMapa(cob, contagem) {
  const total = coletasDoMapa();
  const noMapa = total.filter(c => pontoDaColeta(c)).length;
  const pct = cob.nAmaz ? (100 * cob.nColetadas / cob.nAmaz) : 0;
  const br = (n, d) => n.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
  $("#mapa-resumo").innerHTML = `
    <div class="mapa-num"><b>${cob.nColetadas}</b><span>${cob.nColetadas === 1 ? "célula com coleta" : "células com coleta"}</span></div>
    <div class="mapa-num"><b>${br(pct, pct < 1 && pct > 0 ? 2 : 1)}%</b><span>da Amazônia coberta (células de ${br(cob.tam, cob.tam < 1 ? (cob.tam === 0.25 ? 2 : 1) : 0)}°, ${cob.nAmaz.toLocaleString("pt-BR")} no total)</span></div>
    <div class="mapa-num"><b>${cob.nPlanejadas}</b><span>${cob.nPlanejadas === 1 ? "célula só planejada" : "células só planejadas"}</span></div>
    <div class="mapa-num"><b>${noMapa}/${total.length}</b><span>${mapaSoHemiptera ? "espécimes em Hemiptera" : "coletas"} localizáveis no mapa</span></div>`;
  const sites = [...state.sites].sort((a, b) => (contagem.get(b.id) || 0) - (contagem.get(a.id) || 0) || a.name.localeCompare(b.name));
  const porModo = s => {
    const r = { manual: 0, coordenada: 0, texto: 0 };
    coletasDoMapa().forEach(c => { const v = siteDe(c); if (v && v.s.id === s.id) r[v.modo]++; });
    return r;
  };
  $("#sites-tabela").innerHTML = sites.length ? `<tr><th>Localidade</th><th>Situação</th><th class="num">${mapaSoHemiptera ? "Hemiptera" : "Coletas"}</th><th>Ligadas por</th><th class="num">Raio</th><th></th></tr>`
    + sites.map(s => {
      const n = contagem.get(s.id) || 0, m = porModo(s);
      const prox = proximaViagem(s.id);
      const sit = (n || siteVisitadoPorViagem(s) ? `<span class="badge b-good"><i></i>visitada</span> ` : "")
        + (prox ? `<span class="badge b-blue"><i></i>viagem ${prox.start ? fmtDate(prox.start) : "sem data"}</span>`
          : s.plan === "planejada" ? `<span class="badge b-blue"><i></i>planejada (sem viagem)</span>`
          : n || siteVisitadoPorViagem(s) ? "" : `<span class="badge"><i></i>registrada</span>`);
      const ligadas = [m.coordenada && `${m.coordenada} coordenada`, m.texto && `${m.texto} texto`, m.manual && `${m.manual} manual`].filter(Boolean).join(" · ") || "—";
      const ps = coordPar(s.lat, s.lon);
      const semCoord = !ps;
      return `<tr>
        <td><b>${esc(s.name)}</b>${s.aliases ? `<div class="coords">${esc(s.aliases)}</div>` : ""}${semCoord ? `<div class="coords">⚠ sem coordenada</div>` : `<div class="coords">${ps[0].toFixed(4)}, ${ps[1].toFixed(4)}</div>`}</td>
        <td>${sit}</td><td class="num">${n}</td><td class="coords" style="white-space:normal">${ligadas}</td>
        <td class="num">${+s.radius || SITE_RAIO_PADRAO} km</td>
        <td class="num"><button class="btn ghost sm" data-ir-site="${s.id}" ${semCoord ? "disabled" : ""}>Ver no mapa</button>
          <button class="btn ghost sm" data-coletas-site="${s.id}">Coletas</button>
          <button class="btn ghost sm" data-editar-site="${s.id}">Editar</button></td></tr>`;
    }).join("")
    : `<tr><td class="empty" style="border:0">Nenhuma localidade ainda — use “+ Localidade”, busque pelo nome ou clique no mapa.</td></tr>`;
  $("#mapa-filtro-hemi").checked = !mapaSoHemiptera;
  $("#mapa-celula").value = String(getMapaCelula());
}

export function desenharDadosMapa() {
  if (!mapa || !camadasDados) return;
  camadasDados.clearLayers();
  const cob = calcularCobertura();
  const t = cob.tam;
  const ret = (k, estilo, dica) => {
    const [i, j] = k.split(",").map(Number);
    const r = window.L.rectangle([[i * t, j * t], [(i + 1) * t, (j + 1) * t]], { ...estilo, weight: 0.6 });
    if (dica) r.bindTooltip(dica);
    camadasDados.addLayer(r);
  };
  if (mapaGradeVazia) cob.amaz.forEach(k => { if (!cob.coletadas.has(k) && !cob.planejadas.has(k)) ret(k, { color: "#898781", fillOpacity: 0, opacity: 0.35, interactive: false }); });
  cob.planejadas.forEach(k => ret(k, { color: "#3987e5", fillColor: "#3987e5", fillOpacity: 0.35 }, "Célula planejada (sem coletas ainda)"));
  cob.coletadas.forEach((n, k) => ret(k, { color: "#0ca30c", fillColor: "#0ca30c", fillOpacity: 0.45 }, `${n} ${n === 1 ? "coleta" : "coletas"} nesta célula`));

  // localidades: círculo do raio + ponto central
  const contagem = contagemPorSite();
  state.sites.forEach(s => {
    const ps = coordPar(s.lat, s.lon);
    if (!ps) return;
    const n = contagem.get(s.id) || 0;
    const prox = proximaViagem(s.id);
    const cor = n ? "#0ca30c" : sitePlanejado(s) ? "#3987e5" : "#898781";
    camadasDados.addLayer(window.L.circle(ps, { radius: (+s.radius || SITE_RAIO_PADRAO) * 1000, color: cor, weight: 1.5, fillOpacity: 0.08, interactive: false }));
    const m = window.L.circleMarker(ps, { radius: 7, color: "#ffffff", weight: 2, fillColor: cor, fillOpacity: 1 });
    m.bindTooltip(`${esc(s.name)} · ${n} ${n === 1 ? "coleta" : "coletas"}`, { direction: "top", offset: [0, -6] });
    m.bindPopup(`<div class="pop"><b>${esc(s.name)}</b><br>${n} ${n === 1 ? "coleta" : "coletas"}${mapaSoHemiptera ? " em Hemiptera" : ""} ·
      ${prox ? `viagem: ${esc(prox.title || "")}${prox.start ? " · " + fmtDate(prox.start) : ""}` : sitePlanejado(s) ? "planejada (sem viagem)" : n || siteVisitadoPorViagem(s) ? "visitada" : "registrada"}<br>
      <button type="button" class="btn ghost sm" data-editar-site="${s.id}">Editar</button>
      <button type="button" class="btn ghost sm" data-coletas-site="${s.id}">Ver coletas</button></div>`);
    camadasDados.addLayer(m);
  });
  // coletas com coordenada própria
  coletasDoMapa().forEach(c => {
    const pc = coordPar(c.lat, c.lon);
    if (!pc) return;
    const d = window.L.circleMarker(pc, { radius: 4, color: "#1a1a19", weight: 1, fillColor: ehHemiptera(c) ? "#e87ba4" : "#fcfcfb", fillOpacity: 1 });
    d.bindTooltip(`${esc(c.code || "")} · ${esc(c.currentId || "sem ID")}${c.host ? " · " + esc(c.host) : ""}`, { direction: "top" });
    camadasDados.addLayer(d);
  });
  lacunasAtuais = rankLacunas(cob.tam);
  if (mapaMostrarLacunas) lacunasAtuais.forEach((l, i) => {
    const m = window.L.marker([l.lat, l.lon], { icon: window.L.divIcon({ className: "lacuna-icone", html: `<span>${i + 1}</span>`, iconSize: [24, 24] }) });
    m.bindPopup(`<div class="pop"><b>Lacuna ${i + 1}</b>${descreverLacuna(l)}
      <button type="button" class="btn primary sm" data-planejar-lacuna="${i}">Planejar viagem aqui</button></div>`);
    camadasDados.addLayer(m);
  });
  if (marcadorEu) marcadorEu.addTo(camadasDados);
  renderResumoMapa(cob, contagem);
  renderLacunas();
}

function enquadrarMapa() {
  if (!mapa) return;
  // enquadra o bioma uma única vez quando o mapa já tem tamanho real (ou aplica foco pendente
  // vindo de "Ver no mapa" numa viagem) sem resetar o zoom escolhido pelo usuário ao voltar à aba
  clearTimeout(mapaEnquadrarTimer);
  const enquadrar = (tentativa = 0) => {
    if (!mapa) return;
    mapa.invalidateSize();
    const t = mapa.getSize();
    if (t.x < 50 || t.y < 50) {
      if (tentativa < 30) mapaEnquadrarTimer = setTimeout(() => enquadrar(tentativa + 1), 100);
      return;
    }
    if (mapaFocoPendente) {
      const fn = mapaFocoPendente;
      mapaFocoPendente = null;
      fn();
      mapa._enquadrado = true;
    } else if (!mapa._enquadrado) {
      mapa.fitBounds([[-18.5, -79.5], [9.5, -44.5]], { padding: [10, 10], maxZoom: 6 });
      mapa._enquadrado = true;
    }
  };
  mapaEnquadrarTimer = setTimeout(enquadrar, 80);
}

export async function iniciarMapa() {
  const status = $("#mapa-status");
  try {
    if (status) status.textContent = "carregando o mapa…";
    await carregarLeaflet();
    await carregarGeo();
  } catch (e) {
    if (status) status.textContent = "Não foi possível carregar o mapa: " + e.message;
    return;
  }
  if (status) status.textContent = "";
  const L = window.L;
  if (!mapa) {
    mapaRenderer = L.canvas({ padding: 0.3 });
    mapa = L.map("mapa-area", { renderer: mapaRenderer, zoomSnap: 0.5, minZoom: 3, worldCopyJump: false, attributionControl: true })
      .setView([-4.5, -62], 4);
    const satelite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 18, attribution: "Imagens © Esri, Maxar, Earthstar Geographics" });
    const ruas = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      { maxZoom: 18, attribution: "© colaboradores do OpenStreetMap" });
    const nenhum = L.layerGroup();
    const fundo = lsGet(PREF_MAPA_FUNDO) || "satelite";
    ({ satelite, ruas, nenhum }[fundo] || satelite).addTo(mapa);
    const base = { "Satélite": satelite, "Ruas (OpenStreetMap)": ruas, "Sem fundo (offline)": nenhum };
    L.control.layers(base, null, { position: "topright", collapsed: true }).addTo(mapa);
    mapa.on("baselayerchange", e => {
      const k = e.layer === ruas ? "ruas" : e.layer === nenhum ? "nenhum" : "satelite";
      lsSet(PREF_MAPA_FUNDO, k);
      $("#mapa-area").classList.toggle("fundo-claro", k !== "satelite");
    });
    $("#mapa-area").classList.toggle("fundo-claro", fundo !== "satelite");
    L.control.scale({ imperial: false, position: "bottomleft" }).addTo(mapa);
    mapa.attributionControl.addAttribution("Bioma: IBGE, RESOLVE 2017 · Limites: RAISG · Rios: Natural Earth");

    // camadas fixas: estados, países, rios, limite RAISG
    const g = getGeoAmazonia();
    L.geoJSON(g.estados, { style: { color: "#c3c2b7", weight: 0.6, dashArray: "3 3", fill: false, opacity: 0.6 }, interactive: false }).addTo(mapa);
    L.geoJSON(g.paises, { style: { color: "#e1e0d9", weight: 1.2, fill: false, opacity: 0.85 }, interactive: false }).addTo(mapa);
    L.geoJSON(g.rios, {
      style: f => ({ color: "#5598e7", weight: f.properties.r <= 4 ? 2.2 : f.properties.r <= 7 ? 1.4 : 0.9, opacity: 0.9 }),
      onEachFeature: (f, l) => f.properties.n && l.bindTooltip(f.properties.n, { sticky: true }),
    }).addTo(mapa);
    L.geoJSON(g.limite, { style: { color: "#fab219", weight: 2.2, fillColor: "#fab219", fillOpacity: 0.06 }, interactive: false }).addTo(mapa);
    camadasDados = L.layerGroup().addTo(mapa);

    // clique no mapa: oferece criar localidade ali
    mapa.on("click", e => {
      const lat = e.latlng.lat.toFixed(5), lon = e.latlng.lng.toFixed(5);
      L.popup().setLatLng(e.latlng).setContent(`<div class="pop">${lat}, ${lon}<br>
        <button type="button" class="btn primary sm" data-nova-site="${lat},${lon}">+ Localidade aqui</button></div>`).openOn(mapa);
    });
    $("#mapa-area").addEventListener("click", e => {
      const b = e.target.closest("[data-nova-site]");
      if (!b) return;
      const [lat, lon] = b.dataset.novaSite.split(",");
      mapa.closePopup();
      editarSite(null, { lat, lon });
    });
  }
  enquadrarMapa();
  desenharDadosMapa();
}

export function renderMapa() {
  return iniciarMapa();
}

function onShowMapa() {
  if (!mapa) return iniciarMapa();
  enquadrarMapa();
}

/* ---- localidades: criar / editar ---- */
function siteFields() {
  return [
    { key: "name", label: "Nome da localidade (ex.: Reserva Ducke)", required: true },
    { key: "buscar", label: "🔎 Buscar coordenada pelo nome (OpenStreetMap)", type: "button", status: true },
    { key: "aliases", label: "Outros nomes, separados por vírgula — usados para ligar coletas pelo texto (ex.: ducke, rfad)" },
    { key: "lat", label: "Latitude", half: true, inputmode: "decimal" },
    { key: "lon", label: "Longitude", half: true, inputmode: "decimal" },
    { key: "gps", label: "📍 Usar o GPS do aparelho", type: "button", status: true },
    { key: "radius", label: "Raio da localidade (km)", half: true, inputmode: "decimal", default: String(SITE_RAIO_PADRAO) },
    { key: "plan", label: "Planejamento", type: "select", half: true, options: [["", "Pelas viagens de campo"], ["planejada", "Planejada (ideia, ainda sem viagem)"]] },
    { key: "notes", label: "Notas (acesso, logística, permissões…)", type: "textarea" },
  ];
}

async function buscarLugar() {
  const nome = $("#modal-fields [name=name]")?.value.trim();
  const st = $('#modal-fields [data-status="buscar"]');
  const msg = t => { if (st) st.textContent = t; };
  if (!nome) { msg("escreva o nome primeiro"); return; }
  msg("buscando…");
  try {
    const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=pt-BR"
      + "&countrycodes=br,co,pe,bo,ec,ve,gy,sr,gf&q=" + encodeURIComponent(nome);
    const r = await (await fetch(url, { headers: { Accept: "application/json" } })).json();
    if (!r.length) { msg("não encontrado — tente outro nome, o GPS ou clique no mapa"); return; }
    $("#modal-fields [name=lat]").value = (+r[0].lat).toFixed(5);
    $("#modal-fields [name=lon]").value = (+r[0].lon).toFixed(5);
    msg("✓ " + r[0].display_name.split(",").slice(0, 3).join(","));
  } catch { msg("sem conexão para buscar — use o GPS ou digite a coordenada"); }
}

export function editarSite(id, inicial = {}) {
  const s = id ? state.sites.find(x => x.id === id) : null;
  const nomeAntigo = s?.name || "";
  openModal({
    title: s ? "Editar localidade" : "Nova localidade de campo",
    fields: siteFields(),
    values: s || inicial,
    dirtyLists: ["sites"],
    saveViews: ["mapa", "trip", "coll", "dash"],
    onAction: act => { if (act === "buscar") buscarLugar(); else if (act === "gps") capturarGPS(); },
    onSave: d => {
      const dados = {
        ...d,
        name: String(d.name || "").trim(),
        lat: normCell({ norm: "coord" }, d.lat),
        lon: normCell({ norm: "coord" }, d.lon),
        radius: String(Math.max(0.1, parseFloat(String(d.radius).replace(",", ".")) || SITE_RAIO_PADRAO)),
      };
      if (!dados.name) { toast("Preencha o nome da localidade."); return false; }
      if (s) {
        Object.assign(s, dados);
        // coletas ligadas manualmente acompanham a troca de nome
        if (nomeAntigo && normTxt(nomeAntigo) !== normTxt(dados.name)) {
          state.collections.forEach(c => {
            if (c.siteId === s.id || normTxt(c.site) === normTxt(nomeAntigo)) {
              c.site = dados.name;
            }
          });
        }
      } else {
        state.sites.push({ id: uid(), ...dados });
      }
    },
    onDelete: s ? () => {
      state.sites = state.sites.filter(x => x.id !== s.id);
      state.collections.forEach(c => {
        if (c.siteId === s.id || normTxt(c.site) === normTxt(s.name)) {
          c.site = "";
          if (c.siteId === s.id) c.siteId = "";
        }
      });
    } : null,
  });
}

function verColetasDoSite(id) {
  const s = state.sites.find(x => x.id === id);
  if (!s) return;
  setCollFilter({
    id: "site:" + id,
    rotulo: `Localidade ${s.name}${mapaSoHemiptera ? " (Hemiptera)" : ""}`,
    fn: c => siteDe(c)?.s.id === id && (!mapaSoHemiptera || ehHemiptera(c)),
  });
  switchView("coll");
}

function planejarNaLacuna(lac) {
  if (!lac) return;
  const perto = nomeLacuna(lac);
  const tam = getMapaCelula();
  openModal({
    title: "Planejar viagem para a lacuna",
    fields: tripFields(),
    values: {
      type: "campo",
      status: "ideia",
      title: `Expedição — lacuna ${perto}`.trim(),
      location: [lac.cidade, lac.rio ? `rio ${lac.rio}` : ""].filter(Boolean).join(", "),
      notes: `Lacuna de amostragem: a ${kmTxt(lac.dGap)} da área amostrada mais próxima`
        + (lac.rio ? `; rio ${lac.rio} a ${kmTxt(lac.dRio)}` : "")
        + (lac.cidade ? `; ${lac.cidade} a ${kmTxt(lac.dCid)}.` : "."),
      siteIds: [],
    },
    dirtyLists: ["sites", "trips"],
    saveViews: ["mapa", "trip", "dash"],
    onSave: d => {
      const title = String(d.title || "").trim();
      if (!title) { toast("Preencha o título da viagem."); return false; }
      const site = {
        id: uid(),
        name: `Lacuna — ${perto}`,
        aliases: "",
        lat: lac.lat.toFixed(4),
        lon: lac.lon.toFixed(4),
        radius: String(Math.round(tam * 55 / 2)),
        plan: "",
      };
      state.sites.push(site);
      state.trips.push({ id: uid(), sisbio: false, sisgen: false, ...d, title, siteIds: [...(d.siteIds || []), site.id] });
      toast(`Viagem e localidade “${site.name}” criadas em Campo & Viagens.`);
    },
  });
}

export function verViagemNoMapa(tripId) {
  const t = state.trips.find(x => x.id === tripId);
  if (!t) return;
  const pts = sitesDaViagem(t).ids
    .map(id => state.sites.find(s => s.id === id))
    .map(s => s && coordPar(s.lat, s.lon))
    .filter(Boolean);
  if (pts.length) {
    mapaFocoPendente = () => {
      if (pts.length === 1) mapa.setView(pts[0], 9);
      else mapa.fitBounds(pts, { padding: [60, 60], maxZoom: 9 });
    };
  }
  switchView("mapa");
}

let inited = false;
export function initMapa() {
  if (inited) return;
  inited = true;

  registerView("mapa", renderMapa, { onShow: onShowMapa });

  $("#btn-nova-site")?.addEventListener("click", () => editarSite(null));

  $("#mapa-filtro-hemi")?.addEventListener("change", e => {
    mapaSoHemiptera = !e.target.checked;
    lsSet(PREF_MAPA_HEMI, mapaSoHemiptera ? "hemi" : "todos");
    desenharDadosMapa();
  });

  $("#mapa-celula")?.addEventListener("change", e => {
    setMapaCelula(+e.target.value);
    markDirty("trip");
    desenharDadosMapa();
  });

  $("#mapa-grade-vazia")?.addEventListener("change", e => {
    mapaGradeVazia = e.target.checked;
    desenharDadosMapa();
  });

  $("#mapa-lacunas")?.addEventListener("change", e => {
    mapaMostrarLacunas = e.target.checked;
    desenharDadosMapa();
  });

  $("#btn-minha-posicao")?.addEventListener("click", () => {
    if (!mapa || !navigator.geolocation) return;
    const st = $("#mapa-status");
    st.textContent = "buscando sua posição…";
    navigator.geolocation.getCurrentPosition(p => {
      const ll = [p.coords.latitude, p.coords.longitude];
      if (marcadorEu) marcadorEu.remove();
      marcadorEu = window.L.circleMarker(ll, { radius: 8, color: "#ffffff", weight: 3, fillColor: "#e34948", fillOpacity: 1 })
        .bindTooltip(`Você (±${Math.round(p.coords.accuracy)} m)`, { permanent: false });
      marcadorEu.addTo(camadasDados);
      mapa.setView(ll, Math.max(mapa.getZoom(), 11));
      const perto = state.sites.filter(s => {
        const ps = coordPar(s.lat, s.lon);
        return ps && distKm(ll[0], ll[1], ps[0], ps[1]) <= (+s.radius || SITE_RAIO_PADRAO);
      });
      st.textContent = `±${Math.round(p.coords.accuracy)} m` + (perto.length ? ` · dentro de: ${perto.map(s => s.name).join(", ")}` : "");
    }, err => {
      st.textContent = err.code === 1 ? "permissão de localização negada" : "sem sinal de GPS";
    }, { enableHighAccuracy: true, timeout: 20000 });
  });

  document.addEventListener("click", e => {
    const doss = e.target.closest("[data-dossier-site]");
    if (doss) { mapa?.closePopup(); openSiteDossier(doss.dataset.dossierSite); return; }
    const ed = e.target.closest("[data-editar-site]");
    if (ed) { mapa?.closePopup(); editarSite(ed.dataset.editarSite); return; }
    const vc = e.target.closest("[data-coletas-site]");
    if (vc) { mapa?.closePopup(); verColetasDoSite(vc.dataset.coletasSite); return; }
    const ir = e.target.closest("[data-ir-site]");
    if (ir && mapa) {
      const s = state.sites.find(x => x.id === ir.dataset.irSite);
      const ps = s && coordPar(s.lat, s.lon);
      if (ps) { mapa.setView(ps, 11); $("#mapa-area").scrollIntoView({ behavior: "smooth", block: "center" }); }
      return;
    }
    if (e.target.closest("[data-ir-lacunas]")) {
      switchView("mapa");
      setTimeout(() => $("#lacunas-titulo")?.scrollIntoView({ behavior: "smooth", block: "start" }), 400);
      return;
    }
    const lac = e.target.closest("[data-planejar-lacuna]");
    if (lac) { mapa?.closePopup(); planejarNaLacuna(lacunasAtuais[+lac.dataset.planejarLacuna]); return; }
    const verLac = e.target.closest("[data-ver-lacuna]");
    if (verLac && mapa) {
      const l = lacunasAtuais[+verLac.dataset.verLacuna];
      if (l) { mapa.setView([l.lat, l.lon], 8); $("#mapa-area").scrollIntoView({ behavior: "smooth", block: "center" }); }
      return;
    }
    const vm = e.target.closest("[data-mapa-viagem]");
    if (vm) verViagemNoMapa(vm.dataset.mapaViagem);
  });
}

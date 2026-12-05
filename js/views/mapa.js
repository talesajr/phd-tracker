/* ================= aba: mapa e localidades de campo =================
 * Localidades (Ducke, ZF-2…) com coordenada, raio, estágio e dossiê completo; as coletas
 * se ligam a elas por escolha manual, pela coordenada (dentro do raio) ou pelo texto.
 * O mapa mostra o bioma Amazônia (IBGE no Brasil + ecorregiões de floresta úmida fora),
 * rios, localidades com cores por estágio, coletas, lacunas prioritárias e grade de cobertura. */
import {
  BIOGEOG_INTERFLUVES,
  SITE_STAGES,
  scoreCandidateSite,
} from "../../data/expedition-playbooks.js";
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
  siteCoverageContext,
} from "../geo.js";
import {
  coordPar,
  distKm,
  ehHemiptera,
  esc,
  fmtDate,
  uid,
} from "../norm.js";
import {
  effectiveSiteStage,
  lsGet,
  lsSet,
  onSave,
  pontoDaColeta,
  proximaViagem,
  save,
  siteDe,
  sitesDaViagem,
  state,
} from "../state.js";
import {
  $,
  icon,
  markDirty,
  registerView,
  renderDirty,
  switchView,
  toast,
} from "../ui.js";
import { setCollFilter } from "./coll.js";
import {
  openSiteDossier as openSiteDossierDefault,
  openSiteEditor,
  openTripEditor,
} from "./dossier.js";

const STAGE_MAP = new Map(SITE_STAGES.map(st => [st.id, st]));
const PLANNED_STAGES = new Set(SITE_STAGES.filter(st => st.countsAsPlanned).map(st => st.id));
const BIOGEOG_MAP = new Map(BIOGEOG_INTERFLUVES.map(b => [b.id, b.shortLabel]));

let mapaSoHemiptera = lsGet(PREF_MAPA_HEMI) !== "todos";
let mapaGradeVazia = false;
let mapaMostrarLacunas = true;
let mapaFundo = lsGet(PREF_MAPA_FUNDO) || "satelite";

let leafletPronto = null;
let mapa = null;
let camadasDados = null;
let mapaRenderer = null;
let marcadorEu = null;
let mapaEnquadrarTimer = null;
let mapaFocoPendente = null;
let lacunasAtuais = [];

/* Ponto de extensão (hook) preservado; por padrão abre o dossiê completo em dossier.js. */
let siteDossierHook = null;
export function setOpenSiteDossier(fn) {
  siteDossierHook = typeof fn === "function" ? fn : null;
}
export function openSiteDossier(id) {
  if (siteDossierHook) return siteDossierHook(id);
  return openSiteDossierDefault(id);
}

export function editarSite(id, inicial = {}) {
  const s = id ? state.sites.find(x => x.id === id) : null;
  if (s) return openSiteEditor(s);
  const draft = inicial && Object.keys(inicial).length ? inicial : null;
  return openSiteEditor(draft);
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

function siteStageForMap(s, n) {
  if (n > 0) return "amostrada";
  const eff = effectiveSiteStage(s, { hemiOnly: mapaSoHemiptera });
  if (s.stage === "candidato" && eff === "agendada") {
    const temViagemAtiva = state.trips.some(t =>
      t && t.type === "campo"
      && (t.status === "planejada" || t.status === "confirmada")
      && sitesDaViagem(t).ids.includes(s.id)
    );
    if (!temViagemAtiva) return "candidato";
  }
  return eff;
}

/* Cores botânicas por estágio (sempre via L.circleMarker / L.circle — nunca PNGs padrão):
 * - Amostrada (n > 0): musgo #1f5c44 (#2e8b57 sobre satélite para contraste nítido)
 * - Candidato de lacuna (stage === "candidato" e n === 0): ocre esporo #a86820 (#d69b52 sobre satélite)
 * - Planejada / licença pedida / acesso aberto / agendada (ou legado plan === "planejada"): verde-petróleo #2b7a78
 * - Outras sem coleta: ardósia #898781 */
function corAmostradaMapa() {
  return mapaFundo === "satelite" ? "#2e8b57" : "#1f5c44";
}

function corCandidatoMapa() {
  return mapaFundo === "satelite" ? "#d69b52" : "#a86820";
}

function siteCorMapa(s, n, stage) {
  if (n > 0) return corAmostradaMapa();
  if (stage === "candidato") return corCandidatoMapa();
  if (PLANNED_STAGES.has(stage) || (!s.stage && s.plan === "planejada")) return "#2b7a78";
  return "#898781";
}

function stageBadgeHtml(stage) {
  const meta = STAGE_MAP.get(stage) || { label: stage || "Mapeando", color: "#6c756e" };
  return `<span class="badge"><i style="background:${esc(meta.color)}"></i>${esc(meta.label)}</span>`;
}

function scorePillHtml(sc) {
  if (!sc) return `<span class="coords">—</span>`;
  const tip = Object.values(sc.breakdown || {})
    .map(b => `${b.score}/${b.max} — ${b.reason}`)
    .join(" · ");
  return `<span class="score-pill" title="${esc(tip)}">${sc.total}<span style="opacity:.65;font-weight:500">/100</span></span>`;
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

function nomeLacunaCap(l) {
  return nomeLacuna(l).replace(/^./, c => c.toUpperCase());
}

function renderLacunas() {
  const el = $("#lacunas-lista");
  if (!el) return;
  el.innerHTML = lacunasAtuais.length
    ? `<div class="hint" style="margin-bottom:4px;">Células sem coleta nem viagem, priorizadas por distância e acesso fluvial/urbano.</div>`
      + lacunasAtuais.map((l, i) => `<div class="lacuna-item">
        <span class="lacuna-num">${i + 1}</span>
        <div class="lacuna-txt">
          <b>${esc(nomeLacunaCap(l))}</b> · <button type="button" class="link-btn" data-ver-lacuna="${i}">Ver no mapa</button>
          ${descreverLacuna(l)}
        </div>
        <button type="button" class="btn ghost sm" data-salvar-candidato-lacuna="${i}" title="Salvar como candidato (não infla a cobertura planejada)">+ Candidato</button>
        <button type="button" class="btn primary sm" data-planejar-lacuna="${i}">Planejar</button></div>`).join("")
    : `<div class="fila-empty">Sem lacunas para sugerir nesta grade.</div>`;
}

function renderResumoMapa(cob, contagem, scores, stages) {
  const total = coletasDoMapa();
  const noMapa = total.filter(c => pontoDaColeta(c)).length;
  const pct = cob.nAmaz ? (100 * cob.nColetadas / cob.nAmaz) : 0;
  const br = (n, d) => n.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const nCandidatos = state.sites.filter(s => (contagem.get(s.id) || 0) === 0 && stages.get(s.id) === "candidato").length;
  const tamTxt = br(cob.tam, cob.tam < 1 ? (cob.tam === 0.25 ? 2 : 1) : 0);

  $("#mapa-resumo").innerHTML = `
    <div class="metric-cell">
      <span class="label">${cob.nColetadas === 1 ? "Célula com coleta" : "Células com coleta"}</span>
      <span class="value">${cob.nColetadas}</span>
      <span class="note">grade de ${tamTxt}° na Amazônia</span>
    </div>
    <div class="metric-cell">
      <span class="label">Cobertura Amazônia</span>
      <span class="value">${br(pct, pct < 1 && pct > 0 ? 2 : 1)}%</span>
      <span class="note">${cob.nColetadas} de ${cob.nAmaz.toLocaleString("pt-BR")} células do bioma</span>
    </div>
    <div class="metric-cell">
      <span class="label">Planejadas &amp; candidatos</span>
      <span class="value">${cob.nPlanejadas}</span>
      <span class="note">${cob.nPlanejadas === 1 ? "só planejada" : "só planejadas"} · ${nCandidatos} ${nCandidatos === 1 ? "candidato" : "candidatos"} (fora da %)</span>
    </div>
    <div class="metric-cell">
      <span class="label">Localizáveis no mapa</span>
      <span class="value">${noMapa}/${total.length}</span>
      <span class="note">${mapaSoHemiptera ? "espécimes em Hemiptera" : "coletas"} com coordenada</span>
    </div>`;

  const sites = [...state.sites].sort((a, b) =>
    (contagem.get(b.id) || 0) - (contagem.get(a.id) || 0)
    || (scores.get(b.id)?.total ?? -1) - (scores.get(a.id)?.total ?? -1)
    || a.name.localeCompare(b.name)
  );
  const porModo = s => {
    const r = { manual: 0, coordenada: 0, texto: 0 };
    coletasDoMapa().forEach(c => { const v = siteDe(c); if (v && v.s.id === s.id) r[v.modo]++; });
    return r;
  };
  $("#sites-tabela").innerHTML = sites.length
    ? `<thead><tr><th>Localidade</th><th>Estágio</th><th class="num">Prioridade</th><th class="num">${mapaSoHemiptera ? "Hemiptera" : "Coletas"}</th><th class="num">Raio</th><th></th></tr></thead><tbody>`
      + sites.map(s => {
        const n = contagem.get(s.id) || 0;
        const stage = stages.get(s.id) || siteStageForMap(s, n);
        const sc = scores.get(s.id) || null;
        const prox = proximaViagem(s.id);
        const m = n > 0 ? porModo(s) : null;
        const ligadas = m ? [m.coordenada && `${m.coordenada} coord.`, m.texto && `${m.texto} texto`, m.manual && `${m.manual} manual`].filter(Boolean).join(" · ") : "";
        const ps = coordPar(s.lat, s.lon);
        const semCoord = !ps;
        const bioLbl = s.biogeog && BIOGEOG_MAP.get(s.biogeog) ? BIOGEOG_MAP.get(s.biogeog) : "";
        const sitExtra = prox
          ? `<div class="coords" style="margin-top:3px;">viagem ${prox.start ? fmtDate(prox.start) : "sem data"}</div>`
          : "";
        const countHtml = n > 0
          ? `<button type="button" class="link-btn" data-coletas-site="${esc(s.id)}" title="Ver coletas desta localidade">${n}</button>`
          : `${n}`;
        return `<tr>
          <td>
            <button type="button" class="link-btn" data-dossier-site="${esc(s.id)}" style="text-align:left;color:var(--ink-1);">${esc(s.name)}</button>
            ${bioLbl ? ` <span class="tag-chip" style="margin-left:4px;">${esc(bioLbl)}</span>` : ""}
            ${s.aliases ? `<div class="coords">${esc(s.aliases)}</div>` : ""}
            ${semCoord
              ? `<div class="coords" style="display:inline-flex;align-items:center;gap:4px;color:var(--ochre);">${icon("alert", { size: 12 })} sem coordenada</div>`
              : `<div class="coords">${ps[0].toFixed(4)}, ${ps[1].toFixed(4)}</div>`}
          </td>
          <td>${stageBadgeHtml(stage)}${sitExtra}</td>
          <td class="num">${n === 0 ? scorePillHtml(sc) : `<span class="coords">—</span>`}</td>
          <td class="num">${countHtml}${ligadas ? `<div class="coords">${esc(ligadas)}</div>` : ""}</td>
          <td class="num">${+s.radius || SITE_RAIO_PADRAO} km</td>
          <td class="num" style="white-space:nowrap;">
            <button type="button" class="btn ghost sm" data-dossier-site="${esc(s.id)}">Dossiê</button>
            <button type="button" class="btn ghost sm" data-ir-site="${esc(s.id)}" ${semCoord ? "disabled" : ""}>Mapa</button>
            <button type="button" class="btn ghost sm" data-editar-site="${esc(s.id)}">Editar</button>
          </td></tr>`;
      }).join("") + `</tbody>`
    : `<tbody><tr><td class="fila-empty" style="border:0;padding:4px 0;">Nenhuma localidade ainda — use “+ Localidade”, clique no mapa ou carregue modelos em Campo &amp; Viagens.</td></tr></tbody>`;

  const cbHemi = $("#mapa-filtro-hemi");
  if (cbHemi) cbHemi.checked = !mapaSoHemiptera;
  const selCel = $("#mapa-celula");
  if (selCel) selCel.value = String(getMapaCelula());
}

export function desenharDadosMapa() {
  if (!mapa || !camadasDados) return;
  camadasDados.clearLayers();
  const cob = calcularCobertura();
  const t = cob.tam;
  const corColetada = corAmostradaMapa();
  const ret = (k, estilo, dica) => {
    const [i, j] = k.split(",").map(Number);
    const r = window.L.rectangle([[i * t, j * t], [(i + 1) * t, (j + 1) * t]], { ...estilo, weight: 0.6 });
    if (dica) r.bindTooltip(dica);
    camadasDados.addLayer(r);
  };
  if (mapaGradeVazia) cob.amaz.forEach(k => { if (!cob.coletadas.has(k) && !cob.planejadas.has(k)) ret(k, { color: "#898781", fillOpacity: 0, opacity: 0.35, interactive: false }); });
  cob.planejadas.forEach(k => ret(k, { color: "#2b7a78", fillColor: "#2b7a78", fillOpacity: 0.36 }, "Célula planejada (sem coletas ainda)"));
  cob.coletadas.forEach((n, k) => ret(k, { color: corColetada, fillColor: corColetada, fillOpacity: 0.44 }, `${n} ${n === 1 ? "coleta" : "coletas"} nesta célula`));

  // localidades: círculo do raio + ponto central com cor por estágio; clique abre Dossiê
  const contagem = contagemPorSite();
  const covCtx = siteCoverageContext({ hemiOnly: mapaSoHemiptera });
  const scores = new Map();
  const stages = new Map();

  state.sites.forEach(s => {
    const n = contagem.get(s.id) || 0;
    const stage = siteStageForMap(s, n);
    stages.set(s.id, stage);
    const sc = n === 0 ? scoreCandidateSite(s, covCtx) : null;
    if (sc) scores.set(s.id, sc);

    const ps = coordPar(s.lat, s.lon);
    if (!ps) return;
    const cor = siteCorMapa(s, n, stage);
    const stMeta = STAGE_MAP.get(stage);
    const isCand = n === 0 && stage === "candidato";

    camadasDados.addLayer(window.L.circle(ps, {
      radius: (+s.radius || SITE_RAIO_PADRAO) * 1000,
      color: cor,
      weight: 1.5,
      dashArray: isCand ? "5 4" : null,
      fillOpacity: isCand ? 0.11 : 0.08,
      interactive: false,
    }));

    const m = window.L.circleMarker(ps, {
      radius: isCand ? 6.5 : 7,
      color: "#fcfbf7",
      weight: 2,
      fillColor: cor,
      fillOpacity: 1,
    });
    const tipParts = [
      esc(s.name),
      stMeta ? esc(stMeta.label) : "",
      n > 0 ? `${n} ${n === 1 ? "coleta" : "coletas"}` : sc ? `prioridade ${sc.total}/100` : "",
    ].filter(Boolean);
    m.bindTooltip(`${tipParts.join(" · ")} (clique p/ dossiê)`, { direction: "top", offset: [0, -6] });
    m.on("click", e => {
      window.L.DomEvent.stopPropagation(e);
      if (e.originalEvent) e.originalEvent._phdMarkerHandled = true;
      openSiteDossier(s.id);
    });
    camadasDados.addLayer(m);
  });

  // coletas com coordenada própria
  coletasDoMapa().forEach(c => {
    const pc = coordPar(c.lat, c.lon);
    if (!pc) return;
    const d = window.L.circleMarker(pc, { radius: 4, color: "#1a201c", weight: 1, fillColor: ehHemiptera(c) ? "#c25c35" : "#fcfbf7", fillOpacity: 1 });
    d.bindTooltip(`${esc(c.code || "")} · ${esc(c.currentId || "sem ID")}${c.host ? " · " + esc(c.host) : ""}`, { direction: "top" });
    camadasDados.addLayer(d);
  });

  lacunasAtuais = rankLacunas(cob.tam);
  if (mapaMostrarLacunas) lacunasAtuais.forEach((l, i) => {
    const m = window.L.marker([l.lat, l.lon], { icon: window.L.divIcon({ className: "lacuna-icone", html: `<span>${i + 1}</span>`, iconSize: [24, 24] }) });
    m.bindPopup(`<div class="pop"><b>Lacuna ${i + 1} — ${esc(nomeLacunaCap(l))}</b>${descreverLacuna(l)}
      <div style="display:flex;flex-wrap:wrap;gap:4px;">
        <button type="button" class="btn primary sm" data-salvar-candidato-lacuna="${i}">+ Candidato</button>
        <button type="button" class="btn ghost sm" data-planejar-lacuna="${i}">Planejar</button>
      </div></div>`);
    camadasDados.addLayer(m);
  });
  if (marcadorEu) marcadorEu.addTo(camadasDados);
  renderResumoMapa(cob, contagem, scores, stages);
  renderLacunas();
}

let mapaInitPromise = null;
let mapaResizeObs = null;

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

export function invalidateMapaSize() {
  if (!mapa) return false;
  try {
    mapa.invalidateSize();
  } catch {}
  enquadrarMapa();
  return true;
}

function observeMapaResize(areaEl) {
  if (!areaEl || mapaResizeObs || typeof ResizeObserver !== "function") return;
  let rafId = null;
  mapaResizeObs = new ResizeObserver(() => {
    if (!mapa || rafId !== null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (!mapa) return;
      const rect = areaEl.getBoundingClientRect();
      if (rect.width >= 50 && rect.height >= 50) {
        try { mapa.invalidateSize(); } catch {}
      }
    });
  });
  mapaResizeObs.observe(areaEl);
}

export async function iniciarMapa() {
  if (mapaInitPromise) {
    await mapaInitPromise;
    if (mapa) {
      enquadrarMapa();
      desenharDadosMapa();
    }
    return;
  }

  const area = $("#mapa-area");
  if (!area) return;

  const status = $("#mapa-status");
  mapaInitPromise = (async () => {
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
      mapaFundo = lsGet(PREF_MAPA_FUNDO) || "satelite";
      ({ satelite, ruas, nenhum }[mapaFundo] || satelite).addTo(mapa);
      const base = { "Satélite": satelite, "Ruas (OpenStreetMap)": ruas, "Sem fundo (offline)": nenhum };
      L.control.layers(base, null, { position: "topright", collapsed: true }).addTo(mapa);
      mapa.on("baselayerchange", e => {
        const k = e.layer === ruas ? "ruas" : e.layer === nenhum ? "nenhum" : "satelite";
        mapaFundo = k;
        lsSet(PREF_MAPA_FUNDO, k);
        $("#mapa-area")?.classList.toggle("fundo-claro", k !== "satelite");
        desenharDadosMapa();
      });
      $("#mapa-area")?.classList.toggle("fundo-claro", mapaFundo !== "satelite");
      L.control.scale({ imperial: false, position: "bottomleft" }).addTo(mapa);
      mapa.attributionControl.addAttribution("Bioma: IBGE, RESOLVE 2017 · Limites: RAISG · Rios: Natural Earth");

      // camadas fixas: estados, países, rios, limite RAISG
      const g = getGeoAmazonia();
      L.geoJSON(g.estados, { style: { color: "#c3c2b7", weight: 0.6, dashArray: "3 3", fill: false, opacity: 0.6 }, interactive: false }).addTo(mapa);
      L.geoJSON(g.paises, { style: { color: "#e1e0d9", weight: 1.2, fill: false, opacity: 0.85 }, interactive: false }).addTo(mapa);
      L.geoJSON(g.rios, {
        style: f => ({ color: "#4a8999", weight: f.properties.r <= 4 ? 2.2 : f.properties.r <= 7 ? 1.4 : 0.9, opacity: 0.88 }),
        onEachFeature: (f, l) => f.properties.n && l.bindTooltip(f.properties.n, { sticky: true }),
      }).addTo(mapa);
      L.geoJSON(g.limite, { style: { color: "#d69b52", weight: 2.2, fillColor: "#d69b52", fillOpacity: 0.06 }, interactive: false }).addTo(mapa);
      camadasDados = L.layerGroup().addTo(mapa);

      // clique ou clique direito no mapa: oferece salvar candidato, planejar viagem ou criar localidade
      const abrirPopupCriacao = e => {
        if (e.originalEvent?._phdMarkerHandled) return;
        const lat = e.latlng.lat.toFixed(5), lon = e.latlng.lng.toFixed(5);
        L.popup().setLatLng(e.latlng).setContent(`<div class="pop"><b>${lat}, ${lon}</b>
          <div style="display:flex;flex-wrap:wrap;gap:4px;">
            <button type="button" class="btn primary sm" data-salvar-candidato-coord="${lat},${lon}">+ Candidato</button>
            <button type="button" class="btn ghost sm" data-planejar-coord="${lat},${lon}">Planejar</button>
            <button type="button" class="btn ghost sm" data-nova-site="${lat},${lon}">+ Localidade</button>
          </div></div>`).openOn(mapa);
      };
      mapa.on("click", abrirPopupCriacao);
      mapa.on("contextmenu", e => {
        L.DomEvent.preventDefault(e);
        abrirPopupCriacao(e);
      });

      observeMapaResize(area);
    }
    enquadrarMapa();
    desenharDadosMapa();
  })();

  try {
    await mapaInitPromise;
  } finally {
    mapaInitPromise = null;
  }
}

export function renderMapa() {
  return iniciarMapa();
}

function onShowMapa() {
  if (!mapa) return iniciarMapa();
  invalidateMapaSize();
}

function verColetasDoSite(id) {
  const s = state.sites.find(x => x.id === id);
  if (!s) return;
  setCollFilter({
    id: "site:" + id,
    rotulo: `Localidade ${s.name}${mapaSoHemiptera ? " (Hemiptera)" : ""}`,
    fn: c => siteDe(c)?.s.id === id && (!mapaSoHemiptera || ehHemiptera(c)),
  });
  switchView("acervo", { sub: "mine" });
}

function salvarCandidatoDaLacuna(lac) {
  if (!lac) return;
  const perto = nomeLacunaCap(lac);
  const notas = `Lacuna algorítmica: a ${kmTxt(lac.dGap)} da área amostrada mais próxima`
    + (lac.rio ? `; rio ${lac.rio} a ${kmTxt(lac.dRio)}` : "")
    + (lac.cidade ? `; ${lac.cidade} a ${kmTxt(lac.dCid)}.` : ".");
  openSiteEditor({
    name: `Lacuna — ${perto}`,
    lat: lac.lat.toFixed(4),
    lon: lac.lon.toFixed(4),
    stage: "candidato",
    radius: 15,
    notes: notas,
  });
}

function vincularSiteAoSalvarViagem({ name, lat, lon, radius }) {
  const prevTripIds = new Set(state.trips.map(t => t.id));
  const unsub = onSave(({ dirtyLists }) => {
    if (!dirtyLists?.includes("trips")) return;
    unsub();
    const added = state.trips.find(t => t && !prevTripIds.has(t.id));
    if (!added || (Array.isArray(added.siteIds) && added.siteIds.length)) return;
    const site = {
      id: uid(),
      name,
      aliases: "",
      lat: Number(lat).toFixed(4),
      lon: Number(lon).toFixed(4),
      radius: String(radius),
      stage: added.status === "planejada" || added.status === "confirmada" ? "agendada" : "candidato",
      plan: "",
    };
    state.sites.push(site);
    added.siteIds = [site.id];
    added.siteIdsManual = true;
    save({ dirtyLists: ["sites", "trips"], views: ["campo", "mapa", "trip", "hoje", "dash"] });
    markDirty(["campo", "mapa", "trip", "hoje", "dash"]);
    renderDirty();
    toast(`Viagem e localidade “${site.name}” criadas em Campo.`);
  });
  const dlg = $("#modal")?.open ? $("#modal") : null;
  dlg?.addEventListener("close", () => setTimeout(unsub, 0), { once: true });
}

function planejarNaLacuna(lac) {
  if (!lac) return;
  const perto = nomeLacuna(lac);
  const tam = getMapaCelula();
  const nearby = state.sites.find(s => {
    const ps = coordPar(s.lat, s.lon);
    return ps && distKm(lac.lat, lac.lon, ps[0], ps[1]) <= Math.max(15, +s.radius || SITE_RAIO_PADRAO);
  });
  openTripEditor(null, {
    type: "campo",
    status: "planejada",
    budgetBucket: "campo",
    title: `Expedição — lacuna ${perto}`.trim(),
    location: [lac.cidade, lac.rio ? `rio ${lac.rio}` : ""].filter(Boolean).join(", "),
    siteIds: nearby ? [nearby.id] : [],
    notes: `Lacuna de amostragem: a ${kmTxt(lac.dGap)} da área amostrada mais próxima`
      + (lac.rio ? `; rio ${lac.rio} a ${kmTxt(lac.dRio)}` : "")
      + (lac.cidade ? `; ${lac.cidade} a ${kmTxt(lac.dCid)}.` : "."),
  });
  if (!nearby) {
    vincularSiteAoSalvarViagem({
      name: `Lacuna — ${nomeLacunaCap(lac)}`,
      lat: lac.lat,
      lon: lac.lon,
      radius: Math.max(15, Math.round(tam * 55 / 2)),
    });
  }
}

function planejarNaCoordenada(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  const nearby = state.sites.find(s => {
    const ps = coordPar(s.lat, s.lon);
    return ps && distKm(lat, lon, ps[0], ps[1]) <= Math.max(15, +s.radius || SITE_RAIO_PADRAO);
  });
  const coordTxt = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  openTripEditor(null, {
    type: "campo",
    status: "planejada",
    budgetBucket: "campo",
    title: nearby ? `Expedição — ${nearby.name}` : `Expedição — ${coordTxt}`,
    location: nearby ? nearby.name : coordTxt,
    siteIds: nearby ? [nearby.id] : [],
    notes: `Coordenada selecionada no mapa: ${coordTxt}.`,
  });
  if (!nearby) {
    vincularSiteAoSalvarViagem({
      name: `Ponto ${coordTxt}`,
      lat,
      lon,
      radius: 15,
    });
  }
}

export function verViagemNoMapa(tripOrId) {
  const t = typeof tripOrId === "string"
    ? state.trips.find(x => x.id === tripOrId)
    : (tripOrId && typeof tripOrId === "object" ? tripOrId : null);
  if (!t) return;
  const pts = sitesDaViagem(t).ids
    .map(id => state.sites.find(s => s.id === id))
    .map(s => s && coordPar(s.lat, s.lon))
    .filter(Boolean);
  if (pts.length) {
    mapaFocoPendente = () => {
      if (!mapa) return;
      if (pts.length === 1) mapa.setView(pts[0], 9);
      else mapa.fitBounds(pts, { padding: [60, 60], maxZoom: 9 });
    };
  }
  switchView("campo", { sub: "mapa" });
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => invalidateMapaSize());
  } else {
    invalidateMapaSize();
  }
}

let inited = false;
export function initMapa() {
  if (inited) return;
  inited = true;

  registerView("mapa", renderMapa, { onShow: onShowMapa });

  $("#btn-nova-site")?.addEventListener("click", () => openSiteEditor(null));

  $("#mapa-filtro-hemi")?.addEventListener("change", e => {
    mapaSoHemiptera = !e.target.checked;
    lsSet(PREF_MAPA_HEMI, mapaSoHemiptera ? "hemi" : "todos");
    desenharDadosMapa();
  });

  $("#mapa-celula")?.addEventListener("change", e => {
    setMapaCelula(+e.target.value);
    markDirty(["campo", "trip"]);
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
    if (st) st.textContent = "buscando sua posição…";
    navigator.geolocation.getCurrentPosition(p => {
      const ll = [p.coords.latitude, p.coords.longitude];
      if (marcadorEu) marcadorEu.remove();
      marcadorEu = window.L.circleMarker(ll, { radius: 8, color: "#fcfbf7", weight: 3, fillColor: "#c25c35", fillOpacity: 1 })
        .bindTooltip(`Você (±${Math.round(p.coords.accuracy)} m)`, { permanent: false });
      marcadorEu.addTo(camadasDados);
      mapa.setView(ll, Math.max(mapa.getZoom(), 11));
      const perto = state.sites.filter(s => {
        const ps = coordPar(s.lat, s.lon);
        return ps && distKm(ll[0], ll[1], ps[0], ps[1]) <= (+s.radius || SITE_RAIO_PADRAO);
      });
      if (st) st.textContent = `±${Math.round(p.coords.accuracy)} m` + (perto.length ? ` · dentro de: ${perto.map(s => s.name).join(", ")}` : "");
    }, err => {
      if (st) st.textContent = err.code === 1 ? "permissão de localização negada" : "sem sinal de GPS";
    }, { enableHighAccuracy: true, timeout: 20000 });
  });

  // Ações locais da sub-aba Mapa (escopadas em #campo-mapa para não duplicar cliques no pilar Campo)
  const mapHost = $("#campo-mapa") || $("#view-mapa");
  mapHost?.addEventListener("click", e => {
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
      if (ps) { mapa.setView(ps, 11); $("#mapa-area")?.scrollIntoView({ behavior: "smooth", block: "center" }); }
      return;
    }
    const candLac = e.target.closest("[data-salvar-candidato-lacuna]");
    if (candLac) { mapa?.closePopup(); salvarCandidatoDaLacuna(lacunasAtuais[+candLac.dataset.salvarCandidatoLacuna]); return; }
    const candCoord = e.target.closest("[data-salvar-candidato-coord]");
    if (candCoord) {
      const [lat, lon] = candCoord.dataset.salvarCandidatoCoord.split(",");
      mapa?.closePopup();
      openSiteEditor({ name: "", lat, lon, stage: "candidato", radius: 15 });
      return;
    }
    const planCoord = e.target.closest("[data-planejar-coord]");
    if (planCoord) {
      const [lat, lon] = planCoord.dataset.planejarCoord.split(",");
      mapa?.closePopup();
      planejarNaCoordenada(Number(lat), Number(lon));
      return;
    }
    const novaSite = e.target.closest("[data-nova-site]");
    if (novaSite) {
      const [lat, lon] = novaSite.dataset.novaSite.split(",");
      mapa?.closePopup();
      openSiteEditor({ lat, lon });
      return;
    }
    const lac = e.target.closest("[data-planejar-lacuna]");
    if (lac) { mapa?.closePopup(); planejarNaLacuna(lacunasAtuais[+lac.dataset.planejarLacuna]); return; }
    const verLac = e.target.closest("[data-ver-lacuna]");
    if (verLac && mapa) {
      const l = lacunasAtuais[+verLac.dataset.verLacuna];
      if (l) { mapa.setView([l.lat, l.lon], 8); $("#mapa-area")?.scrollIntoView({ behavior: "smooth", block: "center" }); }
    }
  });

  // Atalhos entre abas (Campo → sub-aba Mapa)
  document.addEventListener("click", e => {
    if (e.target.closest("[data-ir-lacunas]")) {
      switchView("campo", { sub: "mapa" });
      setTimeout(() => $("#lacunas-titulo")?.scrollIntoView({ behavior: "smooth", block: "start" }), 400);
      return;
    }
    const vm = e.target.closest("[data-mapa-viagem]");
    if (vm) verViagemNoMapa(vm.dataset.mapaViagem);
  });
}


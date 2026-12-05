/* ================= pilar: Campo (Expedições, Sítios & Licenças, Quando ir? e Mapa) =================
 * Abordagem D — Unifica Expedições (Skiper Hover-Expand .hx-deck), Sítios & Licenças (#locais-seg),
 * Matriz 12 meses "Quando ir?" (integrada às disciplinas que bloqueiam campo) e Mapa Leaflet.
 *
 * DAG estritamente acíclico: importa ./mapa.js e ./dossier.js (NENHUM deles importa trip.js). */
import {
  BIOGEOG_INTERFLUVES,
  HABITATS,
  JURISDICTIONS,
  MONTHS_PT,
  PERMIT_STATUSES,
  PROPOSAL_BUCKETS,
  SITE_STAGES,
  STARTER_HERBARIA,
  STARTER_PERMITS,
  STARTER_SITES,
  buildBudgetFromRateCard,
  evaluateSiteMonth,
  scoreCandidateSite,
} from "../../data/expedition-playbooks.js";
import { TRIP_STATUS, TRIP_TYPES } from "../config.js";
import { downloadFieldDossierPDF } from "../field-pdf.js";
import {
  avisoEstacao,
  carregarGeo,
  celulasComEsforco,
  celulasDentro,
  celulasPlanejadas,
  contribuicaoDaViagem,
  getGeoAmazonia,
  getMapaCelula,
} from "../geo.js";
import { esc, fmtDate, isSafeHttpUrl, normTxt } from "../norm.js";
import {
  effectiveSiteStage,
  expensesForTrip,
  getUsdBrl,
  lsGet,
  lsSet,
  permitsForSite,
  save,
  siteById,
  sitesDaViagem,
  state,
  viagemEncerrada,
} from "../state.js";
import {
  $,
  activeView,
  animateNumbers,
  bindHoverExpand,
  icon,
  markDirty,
  refreshDynamicIsland,
  registerView,
  renderDirty,
  renderRollingNumber,
  switchView,
  toast,
  tripTypeIcon,
} from "../ui.js";
import {
  budgetItemToBrl,
  buildAcademicBusyMonths,
  buildSiteScoreCtx,
  daysDiffISO,
  expenseToBrl,
  fmtBrl,
  fmtUsd,
  getActionQueue,
  grantSourceLabel,
  inferTripBucket,
  loadStarterTemplates,
  openPermitEditor,
  openSiteDossier,
  openSiteEditor,
  openTripEditor,
  openTripPlanner,
  siteSamplingStats,
  tripActualBrl,
  tripChecklistProgress,
  tripPermitSummary,
  tripPlannedBrl,
} from "./dossier.js";
import { invalidateMapaSize, renderMapa } from "./mapa.js";

const PREF_TRIP_SUB = "phd-trip-sub";
const PREF_LOCAIS_SUB = "phd-locais-sub";
const VALID_SUBS = new Set(["expedicoes", "locais", "quando", "mapa"]);
const VALID_LOCAIS_SUBS = new Set(["sitios", "licencas"]);

function normalizeSubTarget(raw) {
  const key = String(raw || "").trim().toLowerCase();
  if (key === "expedicoes") return { sub: "expedicoes", inner: null };
  if (key === "locais") return { sub: "locais", inner: null };
  if (key === "sitios" || key === "sites") return { sub: "locais", inner: "sitios" };
  if (key === "licencas" || key === "permits") return { sub: "locais", inner: "licencas" };
  if (key === "quando") return { sub: "quando", inner: null };
  if (key === "mapa") return { sub: "mapa", inner: null };
  return null;
}

function normalizeLocaisSub(raw) {
  const key = String(raw || "").trim().toLowerCase();
  if (key === "sitios" || key === "sites") return "sitios";
  if (key === "licencas" || key === "permits") return "licencas";
  return null;
}

let tripSub = (() => {
  const saved = lsGet(PREF_TRIP_SUB);
  if (saved === "licencas") return "locais";
  return VALID_SUBS.has(saved) ? saved : "expedicoes";
})();

let locaisSub = (() => {
  if (lsGet(PREF_TRIP_SUB) === "licencas") return "licencas";
  const saved = normalizeLocaisSub(lsGet(PREF_LOCAIS_SUB));
  return saved && VALID_LOCAIS_SUBS.has(saved) ? saved : "sitios";
})();

let expFilter = "todas";     // "todas" | "campo" | "herbario" | "eventos"
let siteStageFilter = "todos"; // "todos" | stageId
let permitFilter = "todas";  // "todas" | "aprovadas" | "em_curso" | "relatorios"
let quandoYear = Math.min(2030, Math.max(2026, new Date().getFullYear()));
let quandoShowCandidates = true;
let hxActiveTripId = "";

function isCampoActive() {
  const v = activeView();
  return v === "campo" || v === "trip";
}

function ensureCampoStyles() {
  if (typeof document === "undefined" || !document.head) return;
  if (document.getElementById("campo-hx-styles")) return;
  const style = document.createElement("style");
  style.id = "campo-hx-styles";
  style.textContent = `
:where(#trip-cards .hx-deck) {
  grid-column: 1 / -1;
}
:where(.hx-index) {
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.04em;
  flex: 0 0 auto;
}
:where(.hx-status-dot) {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: var(--muted);
  flex: 0 0 auto;
  box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 14%, transparent);
}
:where(.hx-status-dot.is-good) { background: var(--accent); color: var(--accent); }
:where(.hx-status-dot.is-info) { background: var(--sky, #0369a1); color: var(--sky, #0369a1); }
:where(.hx-status-dot.is-warn) { background: var(--ochre); color: var(--ochre); }
:where(.hx-status-dot.is-crit) { background: var(--critical); color: var(--critical); }
:where(.hx-collapsed .hx-vertical-title) {
  max-height: 196px;
  overflow: hidden;
  text-overflow: ellipsis;
}
:where(.hx-body-top) {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
:where(.hx-body-head) {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}
:where(.hx-body-title) {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  min-width: 0;
  flex: 1 1 auto;
}
:where(.hx-body-title h4) {
  margin: 0;
  font-size: 15.5px;
  font-weight: 650;
  letter-spacing: -0.015em;
  line-height: 1.3;
  color: var(--ink-1);
  overflow-wrap: anywhere;
}
:where(.hx-body-title .ico) {
  margin-top: 2px;
  color: var(--muted);
  flex: 0 0 auto;
}
:where(.hx-meta) {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
:where(.hx-meta b) {
  color: var(--ink-1);
  font-weight: 600;
}
:where(.hx-metrics) {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  border-radius: 11px;
  background: color-mix(in srgb, var(--surface-2) 72%, var(--surface-1));
  border: 1px solid var(--border);
  min-width: 0;
}
:where(.hx-metric-row) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
  color: var(--ink-2);
  flex-wrap: wrap;
}
:where(.hx-metric-row b) {
  color: var(--ink-1);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
:where(.hx-pbar) {
  width: 100%;
  height: 5px;
}
:where(.hx-lic-note) {
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.35;
  overflow-wrap: anywhere;
}
:where(.hx-foot) {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  padding-top: 10px;
  border-top: 1px solid var(--grid);
}
:where(.quando-toolbar) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
@media (max-width: 860px) {
  :where(.hx-collapsed) {
    gap: 10px;
    justify-content: flex-start;
  }
  :where(.hx-collapsed .hx-vertical-title) {
    max-height: none;
    flex: 1 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}
`;
  document.head.appendChild(style);
}

/* Mantido exportado por compatibilidade com referências legadas. */
export function tripFields() {
  return [
    { key: "title", label: "Título", required: true },
    { key: "type", label: "Tipo", type: "select", half: true, options: Object.entries(TRIP_TYPES) },
    { key: "status", label: "Status", type: "select", half: true, options: Object.entries(TRIP_STATUS).map(([k, v]) => [k, v[1]]) },
    { key: "location", label: "Local" },
    { key: "start", label: "Início", type: "date", half: true },
    { key: "end", label: "Fim (opcional)", type: "date", half: true },
    {
      key: "siteIds",
      label: "Localidades do mapa (viagens de campo)",
      type: "checks",
      options: [...state.sites].sort((a, b) => a.name.localeCompare(b.name)).map(x => [x.id, x.name, x.plan === "planejada" ? "planejada" : ""]),
      vazio: "Nenhuma localidade cadastrada — crie em Sítios & Licenças ou no Mapa.",
    },
    { key: "notes", label: "Notas / logística", type: "textarea" },
  ];
}

export function setLocaisSub(sub) {
  const norm = normalizeLocaisSub(sub);
  if (!norm) return;
  locaisSub = norm;
  lsSet(PREF_LOCAIS_SUB, locaisSub);
  syncSubViewUI();
  if (tripSub === "locais") {
    if (locaisSub === "sitios") renderLocaisPane();
    else renderLicencasPane();
  }
}

export function setTripSub(sub) {
  const target = normalizeSubTarget(sub);
  if (!target) return;
  tripSub = target.sub;
  lsSet(PREF_TRIP_SUB, tripSub);
  if (target.inner) {
    locaisSub = target.inner;
    lsSet(PREF_LOCAIS_SUB, locaisSub);
  }
  syncSubViewUI();
  renderTrips();
}

function allStartersLoaded() {
  const sites = state.sites || [];
  const permits = state.permits || [];
  const trips = state.trips || [];

  const siteKeys = new Set(sites.map(s => s?.templateKey).filter(Boolean));
  const siteNames = new Set(sites.map(s => normTxt(s?.name || "")).filter(Boolean));
  const hasSites = STARTER_SITES.every(tpl => siteKeys.has(tpl.templateKey) || siteNames.has(normTxt(tpl.name)));
  if (!hasSites) return false;

  const permitKeys = new Set(permits.map(p => p?.templateKey).filter(Boolean));
  const permitTitles = new Set(permits.map(p => normTxt(p?.title || "")).filter(Boolean));
  const hasPermits = STARTER_PERMITS.every(tpl => permitKeys.has(tpl.templateKey) || permitTitles.has(normTxt(tpl.title)));
  if (!hasPermits) return false;

  const tripKeys = new Set(trips.map(t => t?.templateKey).filter(Boolean));
  const tripTitles = new Set(trips.map(t => normTxt(t?.title || "")).filter(Boolean));
  return STARTER_HERBARIA.every(h => tripKeys.has(h.templateKey) || tripTitles.has(normTxt(`Visita ao ${h.name}`)));
}

function syncSubViewUI() {
  document.querySelectorAll("#trip-seg button[data-sub]").forEach(b => {
    const active = b.dataset.sub === tripSub;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });

  document.querySelectorAll("#locais-seg button[data-locais-sub]").forEach(b => {
    const active = b.dataset.locaisSub === locaisSub;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });

  const paneExpedicoes = $("#campo-expedicoes");
  const paneLocais = $("#campo-locais");
  const paneQuando = $("#quando-matrix-card");
  const paneMapa = $("#campo-mapa");

  if (paneExpedicoes) paneExpedicoes.hidden = tripSub !== "expedicoes";
  if (paneLocais) paneLocais.hidden = tripSub !== "locais";
  if (paneQuando) paneQuando.hidden = tripSub !== "quando";
  if (paneMapa) paneMapa.hidden = tripSub !== "mapa";

  const siteBox = $("#site-dossiers");
  const permitBox = $("#permit-hub");
  if (siteBox) siteBox.hidden = locaisSub !== "sitios";
  if (permitBox) permitBox.hidden = locaisSub !== "licencas";

  // Contextual Single Primary CTA no cabeçalho do pilar Campo
  const setBtn = (btn, visible, primary = false) => {
    if (!btn) return;
    btn.hidden = !visible;
    if (visible) {
      btn.classList.toggle("primary", primary);
      btn.classList.toggle("ghost", !primary);
    }
  };

  const isExp = tripSub === "expedicoes";
  const isSites = tripSub === "locais" && locaisSub === "sitios";
  const isPermits = tripSub === "locais" && locaisSub === "licencas";
  const isQuando = tripSub === "quando";
  const isMapa = tripSub === "mapa";

  setBtn($("#btn-add-trip"), isExp || isQuando, true);
  setBtn($("#btn-trip-new-site"), isSites, true);
  setBtn($("#btn-trip-new-permit"), isPermits, true);
  setBtn($("#btn-minha-posicao"), isMapa, false);
  setBtn($("#btn-nova-site"), isMapa, true);

  const btnLoad = $("#btn-load-starters");
  if (btnLoad) {
    btnLoad.textContent = "Modelos";
    btnLoad.classList.add("ghost", "sm");
    btnLoad.classList.remove("primary");
    btnLoad.hidden = !(isExp || isSites) || allStartersLoaded();
  }
}

/* Aviso sazonal e hidrológico respeitando wetMonths / blockedMonths específicos dos sítios ligados (via geo.js). */
function avisoEstacaoDaViagem(t) {
  const text = avisoEstacao(t);
  if (!text) return { text: "", tone: "" };
  return { text, tone: text.includes("bloqueio") ? "b-crit" : "b-warn" };
}

function statusDotClass(status, permSum, isField) {
  if (status === "cancelada") return "is-neutral";
  if (status === "concluida") return "is-good";
  if (isField && permSum?.tone === "b-crit") return "is-crit";
  if (status === "confirmada") return "is-good";
  if (isField && permSum?.tone === "b-warn") return "is-warn";
  if (status === "planejada") return "is-info";
  return "is-neutral";
}

function compactHxTitle(title) {
  let s = String(title || "Expedição").trim();
  s = s.replace(/^(?:Expedi[cç][aã]o|Sa[ií]da(?:\s+de\s+campo)?)\s*[—–-]\s*/i, "").trim();
  if (s.length > 26) s = s.slice(0, 25).trimEnd() + "…";
  return s || "Expedição";
}

/* ================= 4-Cell KPI Metric Strip ================= */

function renderTripKPIs() {
  const el = $("#trip-kpis");
  if (!el) return;
  const usdBrl = getUsdBrl();
  const sites = state.sites || [];

  // 1. Pipeline de Sítios
  let acessoAberto = 0;
  let agendadas = 0;
  let licPedida = 0;
  let candidatos = 0;
  let amostradas = 0;
  sites.forEach(s => {
    const st = effectiveSiteStage(s);
    if (st === "acesso_aberto") acessoAberto++;
    else if (st === "agendada") agendadas++;
    else if (st === "licenca_pedida") licPedida++;
    else if (st === "candidato") candidatos++;
    else if (st === "amostrada") amostradas++;
  });

  // 2. Orçamento de Campo (somente rubrica "campo" — exclui herbários e congressos!)
  const fieldCapUsd = PROPOSAL_BUCKETS.find(b => b.id === "campo")?.usd || 10000;
  let fieldPlannedBrl = 0;
  (state.trips || []).forEach(t => {
    if (!t || t.status === "cancelada") return;
    const defaultBucket = inferTripBucket(t);
    (Array.isArray(t.budgetItems) ? t.budgetItems : []).forEach(it => {
      const b = it.bucket || defaultBucket;
      if (b === "campo") fieldPlannedBrl += budgetItemToBrl(it, usdBrl);
    });
  });
  let fieldActualBrl = 0;
  (state.expenses || []).forEach(e => {
    if (e && e.bucket === "campo") fieldActualBrl += expenseToBrl(e, usdBrl);
  });
  const fieldPlanUsd = fieldPlannedBrl / usdBrl;
  const fieldActUsd = fieldActualBrl / usdBrl;
  const fieldPct = Math.min(100, Math.round((100 * Math.max(fieldPlanUsd, fieldActUsd)) / fieldCapUsd));

  // 3. Próxima Ação
  const queue = getActionQueue();
  const nextAct = queue[0] || null;
  const actBadgeCls = nextAct?.severity === "err" ? "b-crit" : nextAct?.severity === "warn" ? "b-warn" : "b-blue";

  // 4. Cobertura Amazônia
  let cobVal = "—";
  let cobNote = `${candidatos} ${candidatos === 1 ? "candidato" : "candidatos"} salvos`;
  if (getGeoAmazonia()) {
    const tam = getMapaCelula();
    const amaz = celulasDentro(tam);
    const esf = [...celulasComEsforco(tam)].filter(k => amaz.has(k));
    const plan = [...celulasPlanejadas(tam)].filter(k => amaz.has(k) && !esf.includes(k));
    const pct = amaz.size ? (100 * esf.length / amaz.size) : 0;
    cobVal = `${pct.toLocaleString("pt-BR", { maximumFractionDigits: pct < 1 && pct > 0 ? 2 : 1 })}%`;
    cobNote = `${esf.length} cél. c/ coleta · +${plan.length} planej. · ${candidatos} cand.`;
  } else {
    carregarGeo().then(() => {
      if (isCampoActive()) renderTripKPIs();
      else markDirty(["campo", "trip"]);
    }).catch(() => {});
  }

  // Destaque ecológico rápido (habitats prioritários sem coleta)
  const scoreCtx = buildSiteScoreCtx();
  const unsampledRare = HABITATS.filter(h => h.priorityGap && (!scoreCtx.sampledHabitats || !scoreCtx.sampledHabitats.has(h.id)));
  const ecoGapHint = unsampledRare.length
    ? `Lacunas: ${unsampledRare.map(h => h.shortLabel).slice(0, 2).join(", ")}`
    : `${amostradas} sítio(s) amostrados`;

  el.innerHTML = `
    <div class="metric-cell clickable" data-kpi-sub="sitios" title="Abrir Sítios & Licenças">
      <div class="label">Pipeline de sítios</div>
      <div class="value">${renderRollingNumber(acessoAberto + agendadas, { key: "campo-ready" })}<span style="font-size:15px; color:var(--muted); font-weight:500;"> / ${sites.length}</span></div>
      <div class="note">${acessoAberto} janelas abertas · ${licPedida} lic. em curso · ${candidatos} cand.</div>
    </div>
    <div class="metric-cell clickable" data-kpi-sub="expedicoes" title="Orçamento exclusivo da rubrica Expedições de Campo (exclui herbários e congressos)">
      <div class="label">Orçamento de campo</div>
      <div class="value sm">${fmtUsd(fieldPlanUsd)} <span style="font-size:12.5px; color:var(--muted); font-weight:500;">/ ${fmtUsd(fieldCapUsd)}</span></div>
      <div class="pbar"><i style="width:${fieldPct}%"></i></div>
      <div class="note">Plan. ${fmtBrl(fieldPlannedBrl)}${fieldActualBrl > 0 ? ` · Real ${fmtBrl(fieldActualBrl)}` : ""}</div>
    </div>
    <div class="metric-cell clickable${nextAct ? "" : " highlight"}" data-kpi-action="0" title="${nextAct ? esc(nextAct.detail) : "Nenhuma pendência urgente"}">
      <div class="label">Próxima ação</div>
      ${nextAct
        ? `<div class="value xs">${esc(nextAct.title)}</div>
           <div class="note"><span class="badge ${actBadgeCls}"><i></i>${fmtDate(nextAct.dueISO)}</span>${queue.length > 1 ? ` +${queue.length - 1} na fila` : ""}</div>`
        : `<div class="value xs">Tudo em dia</div>
           <div class="note">Sem prazos nos próximos 45d</div>`}
    </div>
    <div class="metric-cell">
      <div class="label">Cobertura Amazônia</div>
      <div class="value">${cobVal}</div>
      <div class="note">${cobNote} · ${esc(ecoGapHint)} · <button type="button" class="link-btn" data-ir-lacunas>Mapa →</button></div>
    </div>`;

  animateNumbers(el);
}

/* Mantido por compatibilidade (oculto pois substituído pela faixa de 4 KPIs). */
export function renderCoberturaCampo() {
  const el = $("#campo-cobertura");
  if (el) el.hidden = true;
}

/* ================= Sub-aba 1: Expedições (Skiper Hover-Expand Deck + Airy Cards) ================= */

function matchesExpFilter(t) {
  if (expFilter === "todas") return true;
  if (expFilter === "campo") return t.type === "campo";
  if (expFilter === "herbario") return t.type === "herbário";
  if (expFilter === "eventos") return t.type === "estágio" || t.type === "congresso" || t.type === "outra";
  return true;
}

function buildTripCardModel(t, usdBrl, fieldCapUsd) {
  const [cls, lbl] = TRIP_STATUS[t.status] || ["", t.status];
  const isField = t.type === "campo";
  const { ids, sugerido } = sitesDaViagem(t);
  const linkedSites = ids.map(siteById).filter(Boolean);
  const grantLbl = grantSourceLabel(t.grantId);
  const planBrl = tripPlannedBrl(t, usdBrl);
  const actBrl = tripActualBrl(t, usdBrl);
  const expCount = expensesForTrip(t.id).length;
  const permSum = tripPermitSummary(t);
  const est = isField ? avisoEstacaoDaViagem(t) : { text: "", tone: "" };
  const chk = isField ? tripChecklistProgress(t) : null;
  const chkPct = chk && chk.total ? Math.round((100 * chk.done) / chk.total) : 0;

  let budgetBarPct = 0;
  if (planBrl > 0 && actBrl > 0) {
    budgetBarPct = Math.min(100, Math.round((100 * actBrl) / planBrl));
  } else if (planBrl > 0) {
    const capBrl = Math.max(1, fieldCapUsd * usdBrl);
    budgetBarPct = Math.min(100, Math.max(8, Math.round((100 * planBrl) / capBrl)));
  }

  let contribHtml = "";
  if (isField && ids.length && !viagemEncerrada(t)) {
    const { novas, revisitas } = contribuicaoDaViagem(t);
    contribHtml = novas
      ? `<span class="badge b-good"><i></i>preenche ${novas} ${novas === 1 ? "lacuna" : "lacunas"}</span>`
      : revisitas ? `<span class="badge"><i></i>revisita</span>` : "";
  }

  const siteLinksHtml = linkedSites.length
    ? linkedSites
        .map(s => `<button type="button" class="link-btn" style="font-size:12px;" data-open-site="${esc(s.id)}">${esc(s.name)}</button>`)
        .join(`<span aria-hidden="true" style="color:var(--baseline);">·</span>`)
      + (sugerido ? `<span class="coords">(sugerido)</span>` : "")
    : (isField ? `<span class="coords">sem sítio vinculado</span>` : "");

  const tagParts = [
    isField ? `<span class="badge ${permSum.tone}" title="${esc(permSum.detail)}"><i></i>${esc(permSum.label)}</span>` : "",
    est.text ? `<span class="badge ${est.tone}"><i></i>${esc(est.text)}</span>` : "",
    contribHtml,
    grantLbl ? `<span class="coords" style="white-space:normal; overflow-wrap:anywhere;">${esc(grantLbl)}</span>` : "",
    siteLinksHtml,
  ].filter(Boolean);

  return {
    cls,
    lbl,
    isField,
    planBrl,
    actBrl,
    expCount,
    permSum,
    chk,
    chkPct,
    budgetBarPct,
    tagParts,
    dotCls: statusDotClass(t.status, permSum, isField),
  };
}

function renderHoverExpandDeck(wrap, filtered, usdBrl, fieldCapUsd) {
  let activeIndex = filtered.findIndex(t => t.id === hxActiveTripId);
  if (activeIndex < 0) activeIndex = 0;
  hxActiveTripId = filtered[activeIndex]?.id || "";

  const panelsHtml = filtered.map((t, idx) => {
    const m = buildTripCardModel(t, usdBrl, fieldCapUsd);
    const numStr = String(idx + 1).padStart(2, "0");
    const dateRange = `${fmtDate(t.start)}${t.end ? " → " + fmtDate(t.end) : ""}`;
    const durStr = t.days || t.teamSize ? ` · ${Number(t.days) || 1}d · ${Number(t.teamSize) || 1} pess.` : "";
    const isActive = idx === activeIndex;

    return `<article class="hx-panel${isActive ? " is-active" : ""}" data-hx-trip="${esc(t.id)}" tabindex="0" aria-expanded="${isActive ? "true" : "false"}">
      <div class="hx-collapsed hx-spine">
        <span class="hx-index">${numStr}</span>
        <span class="hx-vertical-title" title="${esc(t.title)}">${esc(compactHxTitle(t.title))}</span>
        <span class="hx-status-dot ${m.dotCls}" title="${esc(m.lbl)}" aria-hidden="true"></span>
      </div>
      <div class="hx-body">
        <div class="hx-body-top">
          <div class="hx-body-head">
            <div class="hx-body-title">
              <span class="hx-index">${numStr}</span>
              ${tripTypeIcon(t.type, { size: 15 })}
              <h4>${esc(t.title)}</h4>
            </div>
            <span class="badge ${m.cls}"><i></i>${esc(m.lbl)}</span>
          </div>
          <div class="hx-meta">
            <b>${esc(t.location || "Destino a definir")}</b> · ${dateRange}${durStr}
          </div>
          ${m.tagParts.length ? `<div class="tag-row">${m.tagParts.join("")}</div>` : ""}
        </div>

        <div class="hx-metrics">
          <div class="hx-metric-row">
            <span>Orçamento: <b>${m.planBrl > 0 ? fmtBrl(m.planBrl) : "—"}</b>${m.planBrl > 0 ? ` <span class="coords">(${fmtUsd(m.planBrl / usdBrl)})</span>` : ""}</span>
            ${m.actBrl > 0 ? `<span>Real: <b>${fmtBrl(m.actBrl, 2)}</b>${m.expCount ? ` <span class="coords">(${m.expCount})</span>` : ""}</span>` : ""}
          </div>
          ${m.planBrl > 0 ? `<div class="pbar hx-pbar"><i style="width:${m.budgetBarPct}%"></i></div>` : ""}
          ${m.isField && m.permSum.detail ? `<div class="hx-lic-note">${esc(m.permSum.detail)}</div>` : ""}
          ${m.isField && m.chk ? `<div class="hx-metric-row">
            <span>Checklist 3 Fases: <b>${m.chk.done}/${m.chk.total}</b></span>
            <span class="pbar" style="width:96px; height:4px;"><i style="width:${m.chkPct}%"></i></span>
          </div>` : ""}
        </div>

        <div class="hx-foot">
          <button type="button" class="btn primary sm" data-plan-trip="${esc(t.id)}">Abrir Side Peek ↗</button>
          ${m.isField ? `<button type="button" class="btn ghost sm" data-pdf-trip="${esc(t.id)}" title="Baixar Dossiê de Campo offline em PDF">${icon("fileText", { size: 13 })} PDF</button>` : ""}
          <button type="button" class="btn ghost sm" data-edit-trip="${esc(t.id)}">Editar</button>
          ${m.isField ? `<button type="button" class="css-link" style="margin-left:auto;" data-mapa-viagem="${esc(t.id)}">Mapa <span class="link-arrow link-arrow-e" aria-hidden="true">→</span></button>` : ""}
        </div>
      </div>
    </article>`;
  }).join("");

  wrap.innerHTML = `<div class="hx-deck" id="trip-hx-deck">${panelsHtml}</div>`;
  const deckEl = $("#trip-hx-deck");
  if (deckEl) {
    bindHoverExpand(deckEl, {
      activeIndex,
      onActivate: panel => {
        hxActiveTripId = panel?.dataset?.hxTrip || "";
      },
    });
  }
}

function renderExpedicoesPane() {
  ensureCampoStyles();
  const controls = $("#trip-sub-controls");
  const all = state.trips || [];
  const counts = {
    campo: all.filter(t => t.type === "campo").length,
    herbario: all.filter(t => t.type === "herbário").length,
    eventos: all.filter(t => t.type === "estágio" || t.type === "congresso" || t.type === "outra").length,
    todas: all.length,
  };
  if (controls) {
    controls.innerHTML = [
      ["campo", `Campo (${counts.campo})`],
      ["herbario", `Herbários (${counts.herbario})`],
      ["eventos", `Estágio & Congressos (${counts.eventos})`],
      ["todas", `Todas (${counts.todas})`],
    ].map(([k, lbl]) => `<button type="button" class="pill-btn ${expFilter === k ? "active" : ""}" data-exp-filter="${k}">${lbl}</button>`).join("");
  }

  const wrap = $("#trip-cards");
  if (!wrap) return;
  const usdBrl = getUsdBrl();
  const fieldCapUsd = PROPOSAL_BUCKETS.find(b => b.id === "campo")?.usd || 10000;
  const filtered = all
    .filter(matchesExpFilter)
    .sort((a, b) => {
      const aDone = viagemEncerrada(a) ? 1 : 0;
      const bDone = viagemEncerrada(b) ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return (a.start || "9999").localeCompare(b.start || "9999");
    });

  if (!filtered.length) {
    wrap.innerHTML = `<div class="empty" style="grid-column:1/-1;">
      Nenhuma expedição ou viagem neste filtro.
      <div style="margin-top:10px; display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
        <button type="button" class="btn primary sm" data-quick-new-trip>+ Nova expedição</button>
        <button type="button" class="btn ghost sm" data-quick-load-starters>Carregar modelos do projeto</button>
      </div>
    </div>`;
    return;
  }

  const useHoverDeck = (expFilter === "campo" || expFilter === "todas") && filtered.length >= 2 && filtered.length <= 6;
  if (useHoverDeck) {
    renderHoverExpandDeck(wrap, filtered, usdBrl, fieldCapUsd);
    return;
  }

  wrap.innerHTML = filtered.map(t => {
    const m = buildTripCardModel(t, usdBrl, fieldCapUsd);
    return `<div class="card ecard">
      <div class="top">
        <h4>${tripTypeIcon(t.type, { size: 15 })}<span>${esc(t.title)}</span></h4>
        <span class="badge ${m.cls}"><i></i>${esc(m.lbl)}</span>
      </div>
      <div class="meta">
        <b>${esc(t.location || "Destino a definir")}</b> · ${fmtDate(t.start)}${t.end ? " → " + fmtDate(t.end) : ""}${t.days || t.teamSize ? ` · ${Number(t.days) || 1}d · ${Number(t.teamSize) || 1} pess.` : ""}
      </div>
      ${m.tagParts.length ? `<div class="tag-row">${m.tagParts.join("")}</div>` : ""}
      <div class="trip-budget-strip">
        <span>Planejado: <b>${m.planBrl > 0 ? fmtBrl(m.planBrl) : "—"}</b>${m.planBrl > 0 ? ` <span class="coords">(${fmtUsd(m.planBrl / usdBrl)})</span>` : ""}</span>
        ${m.actBrl > 0 ? `<span>Real: <b>${fmtBrl(m.actBrl, 2)}</b>${m.expCount ? ` <span class="coords">(${m.expCount})</span>` : ""}</span>` : ""}
        ${m.isField && m.chk ? `<span class="trip-chk-row" style="margin-left:auto;">
          <span>Checklist <b>${m.chk.done}/${m.chk.total}</b></span>
          <span class="pbar" style="width:68px;"><i style="width:${m.chkPct}%"></i></span>
        </span>` : ""}
      </div>
      ${t.notes ? `<details class="inline-disclosure"><summary>Notas</summary><div class="inline-disclosure-body">${esc(t.notes)}</div></details>` : ""}
      <div class="foot">
        <button type="button" class="btn primary sm" data-plan-trip="${esc(t.id)}">Abrir Side Peek ↗</button>
        ${m.isField ? `<button type="button" class="btn ghost sm" data-pdf-trip="${esc(t.id)}" title="Baixar Dossiê de Campo offline em PDF">${icon("fileText", { size: 13 })} PDF</button>` : ""}
        <button type="button" class="btn ghost sm" data-edit-trip="${esc(t.id)}">Editar</button>
        ${m.isField ? `<button type="button" class="css-link" style="margin-left:auto;" data-mapa-viagem="${esc(t.id)}">Mapa <span class="link-arrow link-arrow-e" aria-hidden="true">→</span></button>` : ""}
      </div>
    </div>`;
  }).join("");
}

/* ================= Sub-aba 2A: Sítios & Dossiês ================= */

const STAGE_SORT_ORDER = {
  acesso_aberto: 0,
  agendada: 1,
  licenca_pedida: 2,
  mapeando: 3,
  candidato: 4,
  amostrada: 5,
};

function renderLocaisPane() {
  const sites = state.sites || [];
  const scoreCtx = buildSiteScoreCtx();
  const usdBrl = getUsdBrl();

  const enriched = sites.map(s => {
    const stageId = effectiveSiteStage(s);
    const score = scoreCandidateSite(s, scoreCtx);
    return { s, stageId, score };
  });

  const stageCounts = {};
  enriched.forEach(x => { stageCounts[x.stageId] = (stageCounts[x.stageId] || 0) + 1; });

  const filterOrder = [
    ["todos", `Todos (${sites.length})`],
    ["acesso_aberto", `Acesso aberto (${stageCounts.acesso_aberto || 0})`],
    ...(stageCounts.agendada ? [["agendada", `Agendada (${stageCounts.agendada})`]] : []),
    ["licenca_pedida", `Licença pedida (${stageCounts.licenca_pedida || 0})`],
    ["candidato", `Candidato (${stageCounts.candidato || 0})`],
    ["mapeando", `Mapeando (${stageCounts.mapeando || 0})`],
    ["amostrada", `Amostrada (${stageCounts.amostrada || 0})`],
  ];

  const controls = $("#locais-sub-controls");
  if (controls) {
    controls.innerHTML = filterOrder
      .map(([k, lbl]) => `<button type="button" class="pill-btn ${siteStageFilter === k ? "active" : ""}" data-site-filter="${k}">${lbl}</button>`)
      .join("");
  }

  const wrap = $("#site-dossiers");
  if (!wrap) return;

  const list = enriched
    .filter(x => siteStageFilter === "todos" || x.stageId === siteStageFilter)
    .sort((a, b) =>
      (STAGE_SORT_ORDER[a.stageId] ?? 9) - (STAGE_SORT_ORDER[b.stageId] ?? 9)
      || b.score.total - a.score.total
      || a.s.name.localeCompare(b.s.name)
    );

  if (!list.length) {
    wrap.innerHTML = `<div class="empty" style="grid-column:1/-1;">
      ${sites.length ? "Nenhum sítio neste estágio." : "Nenhum sítio cadastrado ainda. Crie um sítio manualmente ou carregue os modelos opt-in da proposta (Ducke, ZF-2, PDBFF, Campina, Alto Rio Negro e lacunas amazônicas)."}
      <div style="margin-top:10px; display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
        <button type="button" class="btn primary sm" data-quick-load-starters>Carregar modelos do projeto</button>
        <button type="button" class="btn ghost sm" data-quick-new-site>+ Novo sítio</button>
      </div>
    </div>`;
    return;
  }

  wrap.innerHTML = list.map(({ s, stageId, score }) => {
    const stageObj = SITE_STAGES.find(x => x.id === stageId) || SITE_STAGES[1];
    const jur = JURISDICTIONS.find(j => j.id === s.jurisdiction);
    const bio = BIOGEOG_INTERFLUVES.find(b => b.id === s.biogeog);
    const stats = siteSamplingStats(s.id);
    const perms = permitsForSite(s, { includeUmbrella: false });
    const rc = s.rateCard;
    let est4d = 0;
    if (rc && Object.values(rc).some(v => typeof v === "number" && v > 0)) {
      est4d = buildBudgetFromRateCard(rc, rc.defaultDays || 4, rc.defaultTeam || 2).reduce((sum, it) => sum + it.plannedBrl, 0);
    }
    const habTags = (Array.isArray(s.habitats) ? s.habitats : []).slice(0, 4).map(hid => {
      const h = HABITATS.find(x => x.id === hid);
      return h ? `<span class="tag-chip${h.priorityGap ? " gap" : ""}"${h.priorityGap ? ' title="Habitat prioritário (lacuna)"' : ""}>${esc(h.shortLabel)}</span>` : "";
    }).join("");
    const scoreTip = Object.values(score.breakdown).map(b => `${b.score}/${b.max}: ${b.reason}`).join(" | ");

    return `<div class="card ecard site-card" data-open-site-card="${esc(s.id)}">
      <div class="top">
        <h4>${esc(s.name)}</h4>
        <span class="badge"><i style="background:${stageObj.color}"></i>${esc(stageObj.label)}</span>
        <span class="score-pill" title="${esc(scoreTip)}">${score.total}/100</span>
      </div>
      <div class="meta">
        <b>${esc(jur ? jur.shortLabel : "Jurisdição n/d")}</b>${bio ? ` · ${esc(bio.shortLabel)}` : ""}${s.stateCountry ? ` · ${esc(s.stateCountry)}` : ""}${s.travelTime ? `<div class="coords" style="white-space:normal; margin-top:2px;">${esc(s.travelTime)}</div>` : ""}
      </div>
      ${habTags ? `<div class="tag-row">${habTags}</div>` : ""}
      ${s.highValueNote ? `<div class="site-hv">${esc(s.highValueNote)}</div>` : ""}
      <div class="trip-budget-strip">
        <span>Hemiptera: <b>${stats.totalHemi}</b></span>
        <span>Licenças: <b>${perms.length}</b></span>
        <span>Est. (${rc?.defaultDays || 4}d): <b>${est4d > 0 ? fmtBrl(est4d) : "—"}</b>${est4d > 0 ? ` <span class="coords">(${fmtUsd(est4d / usdBrl)})</span>` : ""}</span>
      </div>
      <div class="foot">
        <button type="button" class="btn primary sm" data-open-site="${esc(s.id)}">Abrir dossiê ↗</button>
        <button type="button" class="btn ghost sm" data-plan-site="${esc(s.id)}">+ Expedição</button>
        <button type="button" class="btn ghost sm" data-edit-site="${esc(s.id)}">Editar</button>
      </div>
    </div>`;
  }).join("");
}

/* ================= Sub-aba 2B: Licenças ================= */

function renderLicencasPane() {
  const all = state.permits || [];
  const counts = {
    todas: all.length,
    aprovadas: all.filter(p => p.status === "aprovada").length,
    em_curso: all.filter(p => p.status === "nao_iniciada" || p.status === "em_preparo" || p.status === "solicitada" || p.status === "renovacao").length,
    relatorios: all.filter(p => p.reportDue && !p.reportDone).length,
  };
  const controls = $("#locais-sub-controls");
  if (controls) {
    controls.innerHTML = [
      ["todas", `Todas (${counts.todas})`],
      ["aprovadas", `Aprovadas (${counts.aprovadas})`],
      ["em_curso", `Em curso / Pendentes (${counts.em_curso})`],
      ["relatorios", `Relatórios pendentes (${counts.relatorios})`],
    ].map(([k, lbl]) => `<button type="button" class="pill-btn ${permitFilter === k ? "active" : ""}" data-permit-filter="${k}">${lbl}</button>`).join("");
  }

  const wrap = $("#permit-hub");
  if (!wrap) return;

  const list = all.filter(p => {
    if (permitFilter === "aprovadas") return p.status === "aprovada";
    if (permitFilter === "em_curso") return p.status === "nao_iniciada" || p.status === "em_preparo" || p.status === "solicitada" || p.status === "renovacao";
    if (permitFilter === "relatorios") return Boolean(p.reportDue && !p.reportDone);
    return true;
  });

  if (!list.length) {
    wrap.innerHTML = `<div class="empty">
      ${all.length ? "Nenhuma licença neste filtro." : "Nenhuma licença cadastrada ainda. Cadastre SISBIO, SisGen, INPA/DISER, SEMA-AM ou carregue os modelos do projeto."}
      <div style="margin-top:10px; display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
        <button type="button" class="btn primary sm" data-quick-new-permit>+ Nova licença</button>
        <button type="button" class="btn ghost sm" data-quick-load-starters>Carregar modelos do projeto</button>
      </div>
    </div>`;
    return;
  }

  wrap.innerHTML = `<div class="permit-grid">${list.map(p => {
    const st = PERMIT_STATUSES.find(x => x.id === p.status) || PERMIT_STATUSES[0];
    const linkedSites = (Array.isArray(p.siteIds) ? p.siteIds : []).map(siteById).filter(Boolean);
    const expDiff = p.validTo ? daysDiffISO(p.validTo) : null;
    const expWarn = expDiff !== null && expDiff <= 45
      ? `<span class="badge ${expDiff < 0 || expDiff <= 14 ? "b-crit" : "b-warn"}"><i></i>${expDiff < 0 ? `expirada há ${Math.abs(expDiff)}d` : `vence em ${expDiff}d`}</span>`
      : "";
    const repDiff = p.reportDue && !p.reportDone ? daysDiffISO(p.reportDue) : null;
    const repBadge = p.reportDone
      ? `<span class="badge b-good"><i></i>entregue</span>`
      : repDiff !== null && repDiff < 0
        ? `<span class="badge b-crit"><i></i>atrasado ${Math.abs(repDiff)}d</span>`
        : repDiff !== null && repDiff <= 45
          ? `<span class="badge b-warn"><i></i>vence em ${repDiff}d</span>`
          : "";

    return `<div class="card ecard permit-card">
      <div class="top">
        <h4>${esc(p.title)}</h4>
        <span class="badge ${st.tone}"><i></i>${esc(st.label)}</span>
      </div>
      <div class="meta">
        <b>${esc(p.agency || "Órgão não informado")}</b>${p.protocolNo ? ` · Prot. <span class="code-mono">${esc(p.protocolNo)}</span>` : ""}${p.leadDays ? ` · Prazo pedido: ${p.leadDays}d` : ""}
      </div>
      <div class="tag-row">
        ${p.allBrazil ? `<span class="tag-chip gap">${icon("globe", { size: 12 })} Brasil inteiro (guarda-chuva)</span>` : ""}
        ${linkedSites.map(s => `<button type="button" class="tag-chip link-chip" data-open-site="${esc(s.id)}">${esc(s.name)}</button>`).join("")}
        ${!p.allBrazil && !linkedSites.length ? `<span class="coords">sem sítios vinculados</span>` : ""}
      </div>
      <div class="meta" style="display:flex; flex-wrap:wrap; gap:6px 10px; align-items:center;">
        <span>Vigência: <b>${p.validFrom || p.validTo ? `${fmtDate(p.validFrom)} → ${fmtDate(p.validTo)}` : "não definida"}</b></span>
        ${expWarn}
      </div>
      <div class="permit-report-row">
        <span>Relatório pós-campo: <b>${p.reportDue ? fmtDate(p.reportDue) : "sem prazo definido"}</b> ${repBadge}</span>
        <label class="checkline"><input type="checkbox" data-toggle-report="${esc(p.id)}" ${p.reportDone ? "checked" : ""}> Entregue</label>
      </div>
      ${p.notes ? `<div class="notes">${esc(p.notes)}</div>` : ""}
      <div class="foot">
        <button type="button" class="btn ghost sm" data-edit-permit="${esc(p.id)}">Editar</button>
        ${isSafeHttpUrl(p.portalUrl) ? `<a class="btn ghost sm" href="${esc(p.portalUrl)}" target="_blank" rel="noopener">Portal ↗</a>` : ""}
        ${isSafeHttpUrl(p.docLink) ? `<a class="btn ghost sm" href="${esc(p.docLink)}" target="_blank" rel="noopener">PDF Drive ↗</a>` : ""}
      </div>
    </div>`;
  }).join("")}</div>`;
}

/* ================= Sub-aba 3: Matriz "Quando ir?" ================= */

function renderQuandoPane() {
  ensureCampoStyles();
  const years = [2026, 2027, 2028, 2029, 2030];
  const card = $("#quando-matrix-card");
  if (!card) return;

  const toolbarHtml = `
    <div class="quando-toolbar">
      <div class="seg seg-sm">${years.map(y => `<button type="button" class="${y === quandoYear ? "active" : ""}" data-quando-year="${y}">${y}</button>`).join("")}</div>
      <label class="checkline"><input type="checkbox" id="quando-inc-cand" ${quandoShowCandidates ? "checked" : ""}> Incluir candidatos</label>
    </div>`;

  const sites = [...(state.sites || [])]
    .filter(s => quandoShowCandidates || effectiveSiteStage(s) !== "candidato")
    .sort((a, b) =>
      (STAGE_SORT_ORDER[effectiveSiteStage(a)] ?? 9) - (STAGE_SORT_ORDER[effectiveSiteStage(b)] ?? 9)
      || a.name.localeCompare(b.name)
    );

  if (!sites.length) {
    card.innerHTML = `${toolbarHtml}<div class="empty">
      Cadastre ou carregue os sítios amazônicos para visualizar a matriz 12 meses de sazonalidade, hidrologia, licenças e agenda acadêmica.
      <div style="margin-top:10px;"><button type="button" class="btn primary sm" data-quick-load-starters>Carregar modelos do projeto</button></div>
    </div>`;
    return;
  }

  const busyMonths = buildAcademicBusyMonths(quandoYear);
  const now = new Date();
  const curY = now.getFullYear();
  const curM = now.getMonth() + 1;

  const thMonths = MONTHS_PT.map((mLbl, idx) => {
    const m = idx + 1;
    const isCur = quandoYear === curY && m === curM;
    return `<th class="${isCur ? "cur" : ""}">${mLbl}</th>`;
  }).join("");

  const acadCells = MONTHS_PT.map((_, idx) => {
    const m = idx + 1;
    const ym = `${quandoYear}-${String(m).padStart(2, "0")}`;
    const busy = busyMonths.get(ym);
    if (!busy) return `<td class="qm" title="Livre de bloqueios acadêmicos">·</td>`;
    const shortTxt = busy.length > 12 ? busy.slice(0, 11) + "…" : busy;
    return `<td class="qm qm-busy" title="${esc(busy)}">${esc(shortTxt)}</td>`;
  }).join("");

  const siteRows = sites.map(s => {
    const jur = JURISDICTIONS.find(j => j.id === s.jurisdiction);
    const st = SITE_STAGES.find(x => x.id === effectiveSiteStage(s));
    const cells = MONTHS_PT.map((mLbl, idx) => {
      const m = idx + 1;
      const ev = evaluateSiteMonth(s, quandoYear, m, state.permits || [], busyMonths);
      const clickable = ev.code === "go" || ev.code === "pedir";
      const txt = ev.code === "go"
        ? "GO ✓"
        : ev.code === "pedir"
          ? (ev.deadlineISO ? `${ev.deadlineISO.slice(8, 10)}/${ev.deadlineISO.slice(5, 7)}` : "Pedir")
          : ev.code === "parcial"
            ? "Parcial"
            : "—";
      const tip = `${s.name} · ${mLbl}/${quandoYear} — ${ev.label}: ${ev.detail}${clickable ? " (clique para planejar expedição)" : ""}`;
      return `<td class="qm qm-${ev.code} ${clickable ? "clickable" : ""}" ${clickable ? `data-quando-plan="${esc(s.id)}|${quandoYear}|${m}"` : ""} title="${esc(tip)}">${esc(txt)}</td>`;
    }).join("");
    return `<tr>
      <td class="act" style="cursor:pointer;" data-open-site="${esc(s.id)}" title="Abrir dossiê de ${esc(s.name)}">
        <span class="milestone">${esc(s.name)}</span>
        <span class="act-sub">${esc(jur ? jur.shortLabel : "Sem jurisdição")} · ${esc(st ? st.label : "")}</span>
      </td>
      ${cells}
    </tr>`;
  }).join("");

  card.innerHTML = `
    ${toolbarHtml}
    <div class="hint" style="margin-bottom:10px; font-size:12.5px; color:var(--muted);">
      Estação chuvosa, hidrologia, licenças, disciplinas e agenda acadêmica (${quandoYear}) — clique em <b>GO</b> ou <b>Pedir</b> para planejar.
    </div>
    <div class="gantt-scroll">
      <table class="gantt quando-table">
        <thead><tr><th>Sítio / Calendário (${quandoYear})</th>${thMonths}</tr></thead>
        <tbody>
          <tr class="acad-row">
            <td class="act"><b>Agenda acadêmica</b><span class="act-sub">Disciplinas · UCPH · herbários · congressos</span></td>
            ${acadCells}
          </tr>
          ${siteRows}
        </tbody>
      </table>
    </div>
    <div class="gantt-legend">
      <span><i class="qm-go"></i> GO — janela aberta</span>
      <span><i class="qm-pedir"></i> Viável — pedir licença até data</span>
      <span><i class="qm-parcial"></i> Seca / parcial</span>
      <span><i class="qm-bloqueado"></i> Bloqueado (cheia / ramal / prazo / agenda)</span>
      <span><i class="qm-busy"></i> Disciplina / compromisso acadêmico</span>
    </div>`;
}

/* ================= Render principal & Inicialização ================= */

function activateMapaSubPane() {
  const res = renderMapa();
  const kickResize = () => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => invalidateMapaSize());
    } else {
      invalidateMapaSize();
    }
  };
  kickResize();
  if (res && typeof res.then === "function") {
    res.then(kickResize).catch(() => {});
  }
}

export function renderTrips() {
  ensureCampoStyles();
  syncSubViewUI();
  renderCoberturaCampo();
  if (tripSub === "expedicoes") {
    renderTripKPIs();
    renderExpedicoesPane();
  } else if (tripSub === "locais") {
    if (locaisSub === "sitios") renderLocaisPane();
    else renderLicencasPane();
  } else if (tripSub === "quando") {
    renderQuandoPane();
  } else if (tripSub === "mapa") {
    activateMapaSubPane();
  }
}

export const renderTrip = renderTrips;

function onShowCampo() {
  syncSubViewUI();
  if (tripSub === "mapa") {
    activateMapaSubPane();
  }
}

let inited = false;
export function initTrip() {
  if (inited) return;
  inited = true;
  registerView("campo", renderTrip, { onShow: onShowCampo });
  registerView("trip", renderTrip, { onShow: onShowCampo });

  // Deep-link vindo de Hoje, Dynamic Island, ⌘K ou Mapa (window CustomEvent("phd:trip-sub", { detail }))
  window.addEventListener("phd:trip-sub", e => {
    const raw = typeof e.detail === "string"
      ? e.detail
      : (e.detail?.sub || e.detail?.subview);
    const target = normalizeSubTarget(raw);
    if (!target) return;
    tripSub = target.sub;
    lsSet(PREF_TRIP_SUB, tripSub);
    if (target.inner) {
      locaisSub = target.inner;
      lsSet(PREF_LOCAIS_SUB, locaisSub);
    }
    syncSubViewUI();
    if (isCampoActive()) renderTrips();
    else markDirty(["campo", "trip"]);
  });

  // Botões contextuais do topo de Campo
  $("#btn-add-trip")?.addEventListener("click", () => openTripEditor(null));
  $("#btn-trip-new-site")?.addEventListener("click", () => openSiteEditor(null));
  $("#btn-trip-new-permit")?.addEventListener("click", () => openPermitEditor(null));
  $("#btn-load-starters")?.addEventListener("click", () => {
    loadStarterTemplates();
    refreshDynamicIsland();
  });

  // Expandable Tabs principais (#trip-seg: expedicoes | locais | quando | mapa)
  $("#trip-seg")?.addEventListener("click", e => {
    const btn = e.target.closest("button[data-sub]");
    if (btn) setTripSub(btn.dataset.sub);
  });

  // Segmented control interno de Sítios & Licenças (#locais-seg: sitios | licencas)
  $("#locais-seg")?.addEventListener("click", e => {
    const btn = e.target.closest("button[data-locais-sub]");
    if (btn) setLocaisSub(btn.dataset.locaisSub);
  });

  // Filtros de Expedições (#trip-sub-controls)
  $("#trip-sub-controls")?.addEventListener("click", e => {
    const ef = e.target.closest("[data-exp-filter]");
    if (ef) {
      expFilter = ef.dataset.expFilter;
      renderExpedicoesPane();
    }
  });

  // Filtros de Sítios & Licenças (#locais-sub-controls)
  $("#locais-sub-controls")?.addEventListener("click", e => {
    const sf = e.target.closest("[data-site-filter]");
    if (sf) {
      siteStageFilter = sf.dataset.siteFilter;
      renderLocaisPane();
      return;
    }
    const pf = e.target.closest("[data-permit-filter]");
    if (pf) {
      permitFilter = pf.dataset.permitFilter;
      renderLicencasPane();
    }
  });

  // KPI strip click navigation
  $("#trip-kpis")?.addEventListener("click", e => {
    if (e.target.closest("[data-ir-lacunas]")) return;
    const subTile = e.target.closest("[data-kpi-sub]");
    if (subTile) { setTripSub(subTile.dataset.kpiSub); return; }
    const actTile = e.target.closest("[data-kpi-action]");
    if (actTile) {
      const item = getActionQueue()[0];
      if (!item?.action) return;
      const act = item.action;
      if (act.view === "trip" || act.view === "campo") {
        if (act.subview) setTripSub(act.subview);
        if (act.kind === "permit" && act.id) openPermitEditor(act.id);
        else if (act.kind === "site" && act.id) openSiteDossier(act.id);
        else if (act.kind === "trip" && act.id) openTripPlanner(act.id, "orcamento");
      } else {
        switchView(act.view, { sub: act.subview || null });
      }
    }
  });

  // Delegação de eventos dentro de #view-campo
  const viewCampo = $("#view-campo") || $("#view-trip");
  viewCampo?.addEventListener("change", e => {
    if (e.target.id === "quando-inc-cand") {
      quandoShowCandidates = e.target.checked;
      renderQuandoPane();
      return;
    }
    // Toggle rápido de relatório pós-campo entregue na sub-aba Licenças
    if (e.target.dataset.toggleReport) {
      const p = (state.permits || []).find(x => x.id === e.target.dataset.toggleReport);
      if (p) {
        p.reportDone = e.target.checked;
        save({ dirtyLists: ["permits"], views: ["campo", "trip", "hoje", "dash"] });
        markDirty(["campo", "trip", "hoje", "dash"]);
        renderDirty();
        refreshDynamicIsland();
      }
    }
  });

  viewCampo?.addEventListener("click", e => {
    // Eventos internos do Mapa pertencem à delegação dedicada de mapa.js em #campo-mapa
    if (e.target.closest("#campo-mapa")) return;

    if (e.target.closest("[data-quick-load-starters]")) {
      loadStarterTemplates();
      refreshDynamicIsland();
      return;
    }
    if (e.target.closest("[data-quick-new-trip]")) { openTripEditor(null); return; }
    if (e.target.closest("[data-quick-new-site]")) { openSiteEditor(null); return; }
    if (e.target.closest("[data-quick-new-permit]")) { openPermitEditor(null); return; }

    const qy = e.target.closest("[data-quando-year]");
    if (qy) {
      quandoYear = Number(qy.dataset.quandoYear) || quandoYear;
      renderQuandoPane();
      return;
    }

    const planTrip = e.target.closest("[data-plan-trip]");
    if (planTrip) { openTripPlanner(planTrip.dataset.planTrip, "orcamento"); return; }

    const pdfTrip = e.target.closest("[data-pdf-trip]");
    if (pdfTrip) {
      const trip = (state.trips || []).find(t => t.id === pdfTrip.dataset.pdfTrip);
      if (!trip || pdfTrip.disabled) return;
      const prevHtml = pdfTrip.innerHTML;
      pdfTrip.disabled = true;
      pdfTrip.textContent = "Gerando PDF…";
      downloadFieldDossierPDF(trip, "trip")
        .then(() => { toast("Dossiê de campo baixado em PDF."); })
        .catch(err => {
          console.error("Erro ao gerar Dossiê de Campo PDF:", err);
          toast(err?.message
            ? `Não foi possível gerar o PDF offline: ${err.message}`
            : "Não foi possível gerar o PDF offline — verifique se os arquivos do app estão em cache.");
        })
        .finally(() => {
          pdfTrip.disabled = false;
          pdfTrip.innerHTML = prevHtml;
        });
      return;
    }

    const editTrip = e.target.closest("[data-edit-trip]");
    if (editTrip) { openTripEditor(editTrip.dataset.editTrip); return; }

    const editPermit = e.target.closest("[data-edit-permit]");
    if (editPermit) { openPermitEditor(editPermit.dataset.editPermit); return; }

    const editSite = e.target.closest("[data-edit-site]");
    if (editSite) { openSiteEditor(editSite.dataset.editSite); return; }

    const planSite = e.target.closest("[data-plan-site]");
    if (planSite) {
      const s = siteById(planSite.dataset.planSite);
      if (s) {
        openTripEditor(null, {
          title: `Expedição — ${s.name}`,
          type: "campo",
          status: "planejada",
          location: s.name,
          days: s.rateCard?.defaultDays || 4,
          teamSize: s.rateCard?.defaultTeam || 2,
          siteIds: [s.id],
          grantId: s.defaultGrant || "",
          budgetBucket: "campo",
        });
      }
      return;
    }

    const openSite = e.target.closest("[data-open-site]");
    if (openSite) { openSiteDossier(openSite.dataset.openSite); return; }

    const qPlan = e.target.closest("[data-quando-plan]");
    if (qPlan) {
      const [sid, y, m] = qPlan.dataset.quandoPlan.split("|");
      const s = siteById(sid);
      if (s) {
        openTripEditor(null, {
          title: `Expedição — ${s.name}`,
          type: "campo",
          status: "planejada",
          location: s.name,
          start: `${y}-${String(m).padStart(2, "0")}-01`,
          days: s.rateCard?.defaultDays || 4,
          teamSize: s.rateCard?.defaultTeam || 2,
          siteIds: [s.id],
          grantId: s.defaultGrant || "",
          budgetBucket: "campo",
        });
      }
      return;
    }

    // Clique em qualquer área livre do cartão de sítio abre o dossiê no Side Peek
    const siteCard = e.target.closest("[data-open-site-card]");
    if (siteCard && !e.target.closest("button, a, input, label")) {
      openSiteDossier(siteCard.dataset.openSiteCard);
    }
  });
}

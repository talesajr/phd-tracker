/* ================= módulo compartilhado: Dossiês de Sítios, Licenças, Planejador e Gastos =================
 * Mantém o grafo de imports estritamente acíclico: NÃO importa trip.js, mapa.js, fund.js nem dash.js.
 * Fornece modais e helpers compartilhados entre Campo & Viagens, Mapa, Financiamentos e Painel. */
import { courseBusyMonths } from "../../data/academic-helpers.js";
import {
  ACCESS_MODES,
  BIOGEOG_INTERFLUVES,
  BUDGET_CATEGORIES,
  CHECKLIST_PHASES,
  FIELD_CHECKLIST_TEMPLATE,
  FUNDING_SOURCES_DEFAULT,
  HABITATS,
  JURISDICTIONS,
  MONTHS_PT,
  PERMIT_PLAYBOOKS,
  PERMIT_STATUSES,
  PROPOSAL_BUCKETS,
  SITE_STAGES,
  STARTER_HERBARIA,
  STARTER_PERMITS,
  STARTER_SITES,
  buildBudgetFromRateCard,
  calcLeadDeadline,
  evaluateSiteMonth,
  scoreCandidateSite,
} from "../../data/expedition-playbooks.js";
import { SITE_RAIO_PADRAO, TRIP_STATUS, TRIP_TYPES } from "../config.js";
import { csvDownload } from "../export.js";
import { downloadFieldDossierPDF } from "../field-pdf.js";
import {
  coordPar,
  ehHemiptera,
  esc,
  fmtDate,
  hojeLocal,
  isFungusGenomeReady,
  isSafeHttpUrl,
  normCell,
  normTxt,
  uid,
} from "../norm.js";
import {
  collectionById,
  dueCourseTasksState,
  dueCultures,
  dueHerbariumLoans,
  dueMeetingActionsState,
  effectiveSiteStage,
  expensesForTrip,
  getUsdBrl,
  permitsForSite,
  permitsForTrip,
  pontoDaColeta,
  save,
  siteById,
  siteDe,
  sitesDaViagem,
  state,
  viagemEncerrada,
} from "../state.js";
import {
  $,
  capturarGPS,
  closeDrawer,
  confirmDialog,
  icon,
  isDrawerOpen,
  markDirty,
  openDrawer,
  openModal,
  refreshDynamicIsland,
  renderDirty,
  switchView,
  toast,
  tripTypeIcon,
  updateDrawer,
} from "../ui.js";
import { setCollFilter, setCollSub } from "./coll.js";

/* ================= constantes de apoio ================= */

export const PERMIT_TYPES = [
  ["sisbio", "SISBIO / ICMBio (coleta e transporte)"],
  ["sisgen_acesso", "SisGen — Acesso ao Patrimônio Genético"],
  ["sisgen_remessa", "SisGen — Remessa ao exterior + TTM"],
  ["inpa_diser", "INPA / DISER (Ducke, ZF-2, Campina)"],
  ["pdbff", "PDBFF (INPA / Smithsonian)"],
  ["sema_am", "SEMA-AM (UC Estadual do Amazonas)"],
  ["funai_ti", "FUNAI / FOIRN / CNPq (Terra Indígena)"],
  ["exterior", "Exterior (ANLA / MAATE / MMAyA + MTA)"],
  ["herbario", "Herbário / Curadoria / Empréstimo"],
  ["outro", "Outra autorização"],
];

export const EXPENSE_PAYERS = [
  ["Bolso próprio (reembolsar)", "Bolso próprio (reembolsar)"],
  ["Bolsista/Grant próprio", "Bolsista/Grant próprio"],
  ["Projeto/Orientador (Villum / Amazônia+10)", "Projeto/Orientador (Villum / Amazônia+10)"],
  ["Outro", "Outro"],
];

export const REIMBURSE_STATUSES = [
  ["não aplicável", "Não aplicável"],
  ["pendente", "Pendente de reembolso"],
  ["reembolsado", "Reembolsado"],
  ["prestado contas", "Prestado contas ✓"],
];

const DEFAULT_WET_MONTHS = [11, 12, 1, 2, 3, 4, 5, 6];
const DAY_MS = 86400000;

/* ================= formatação, números e datas UTC-safe ================= */

export function parseNum(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (v === null || v === undefined) return NaN;
  let s = String(v).trim().replace(/[R$US\s]/gi, "");
  if (!s) return NaN;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (hasComma) {
    s = s.replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function fmtBrl(n, decimals = 0) {
  const val = Number(n) || 0;
  return "R$ " + val.toLocaleString("pt-BR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function fmtUsd(n, decimals = 0) {
  const val = Number(n) || 0;
  return "US$ " + val.toLocaleString("pt-BR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function parseUTCDateMs(iso) {
  if (!iso || typeof iso !== "string") return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : 1);
}

export function daysDiffISO(targetISO, refISO = hojeLocal()) {
  const a = parseUTCDateMs(targetISO);
  const b = parseUTCDateMs(refISO);
  if (a === null || b === null) return null;
  return Math.round((a - b) / DAY_MS);
}

function calcTripDays(startISO, endISO) {
  const a = parseUTCDateMs(startISO);
  const b = parseUTCDateMs(endISO);
  if (a === null || b === null || b < a) return null;
  return Math.max(1, Math.round((b - a) / DAY_MS) + 1);
}

/* ================= helpers de fomento, orçamento e gastos ================= */

export function grantSourceOptions() {
  const opts = [["", "A definir / múltiplas fontes"]];
  const seen = new Set();
  (state.grants || []).forEach(g => {
    if (!g || !g.id || seen.has(g.id)) return;
    seen.add(g.id);
    opts.push([g.id, g.agency ? `${g.name} (${g.agency})` : g.name]);
  });
  FUNDING_SOURCES_DEFAULT.forEach(f => {
    if (seen.has(f.id)) return;
    seen.add(f.id);
    opts.push([f.id, f.label]);
  });
  return opts;
}

export function grantSourceLabel(idOrLabel) {
  if (!idOrLabel) return "";
  const g = (state.grants || []).find(x => x && x.id === idOrLabel);
  if (g) return g.name;
  const f = FUNDING_SOURCES_DEFAULT.find(x => x.id === idOrLabel);
  if (f) return f.label;
  return String(idOrLabel);
}

export function inferTripBucket(trip) {
  if (!trip) return "campo";
  if (trip.budgetBucket && PROPOSAL_BUCKETS.some(b => b.id === trip.budgetBucket)) {
    return trip.budgetBucket;
  }
  if (trip.type === "campo") return "campo";
  if (trip.type === "congresso") return "congresso";
  if (trip.type === "herbário") {
    const txt = normTxt(`${trip.title || ""} ${trip.location || ""} ${trip.templateKey || ""}`);
    if (/\b(kew|herb_k|herb_c|herb_cbs|copenhague|copenhagen|ucph|nhmd|utrecht|cbs|londres|london|dinamarca|reino unido|paises baixos)\b/.test(txt)) {
      return "herbario_int";
    }
    return "herbario_nac";
  }
  if (trip.type === "estágio") return "herbario_int";
  return "campo";
}

export function budgetItemToBrl(it, usdBrl = getUsdBrl()) {
  if (!it) return 0;
  const qty = Number(it.qty);
  const unitCost = it.unitCost !== undefined && it.unitCost !== "" ? Number(it.unitCost) : NaN;
  if (Number.isFinite(qty) && qty > 0 && Number.isFinite(unitCost)) {
    const raw = qty * unitCost;
    return it.currency === "USD" ? raw * usdBrl : raw;
  }
  if (Number.isFinite(Number(it.plannedBrl)) && Number(it.plannedBrl) > 0) {
    return Number(it.plannedBrl);
  }
  const q = Number(it.qty) || 1;
  const u = Number(it.unitBrl) || 0;
  return q * u;
}

export function budgetItemToUsd(it, usdBrl = getUsdBrl()) {
  const rate = usdBrl > 0 ? usdBrl : 5.17;
  if (!it) return 0;
  const qty = Number(it.qty);
  const unitCost = it.unitCost !== undefined && it.unitCost !== "" ? Number(it.unitCost) : NaN;
  if (Number.isFinite(qty) && qty > 0 && Number.isFinite(unitCost) && it.currency === "USD") {
    return qty * unitCost;
  }
  return budgetItemToBrl(it, rate) / rate;
}

export function expenseToBrl(exp, usdBrl = getUsdBrl()) {
  if (!exp) return 0;
  const amt = parseNum(exp.amount);
  if (!Number.isFinite(amt) || amt <= 0) return 0;
  return exp.currency === "USD" ? amt * usdBrl : amt;
}

export function expenseToUsd(exp, usdBrl = getUsdBrl()) {
  if (!exp) return 0;
  const amt = parseNum(exp.amount);
  if (!Number.isFinite(amt) || amt <= 0) return 0;
  const rate = usdBrl > 0 ? usdBrl : 5.17;
  return exp.currency === "USD" ? amt : amt / rate;
}

export function tripPlannedBrl(trip, usdBrl = getUsdBrl()) {
  const items = Array.isArray(trip?.budgetItems) ? trip.budgetItems : [];
  return items.reduce((sum, it) => sum + budgetItemToBrl(it, usdBrl), 0);
}

export function tripActualBrl(trip, usdBrl = getUsdBrl()) {
  return expensesForTrip(trip).reduce((sum, e) => sum + expenseToBrl(e, usdBrl), 0);
}

function normalizeRateCardBudgetItems(rawItems, defaultBucket = "campo", usdBrl = getUsdBrl()) {
  return (rawItems || []).map(it => {
    const qty = Number(it.qty) || 1;
    const unitBrl = Number(it.unitBrl) || 0;
    const plannedBrl = Math.round(qty * unitBrl);
    const source = it.grantId || it.fundingSource || "";
    const text = it.label || it.item || "";
    return {
      id: uid(),
      category: it.category || "taxas_contingencia",
      item: text,
      label: text,
      qty,
      unit: it.unit || "un",
      unitCost: unitBrl,
      unitBrl,
      plannedBrl,
      currency: "BRL",
      fundingSource: source,
      grantId: source,
      bucket: it.bucket || defaultBucket,
      notes: "",
    };
  });
}

/* ================= helpers de prontidão, checklist, amostragem e agenda ================= */

export function tripChecklistProgress(trip) {
  const extras = Array.isArray(trip?.checklistExtra) ? trip.checklistExtra : [];
  const validIds = new Set([
    ...FIELD_CHECKLIST_TEMPLATE.map(i => i.id),
    ...extras.map(i => i.id),
  ]);
  const doneSet = new Set((Array.isArray(trip?.checklistDone) ? trip.checklistDone : []).filter(id => validIds.has(id)));
  return { done: doneSet.size, total: validIds.size };
}

export function tripPermitSummary(trip) {
  if (!trip) return { tone: "", label: "—", detail: "", ready: false };
  const linked = permitsForTrip(trip, { includeUmbrella: true });
  const today = hojeLocal();
  const refDate = (trip.start && String(trip.start).slice(0, 10)) || today;

  const isPermitValidForTrip = p => {
    if (!p || p.status !== "aprovada") return false;
    if (p.validTo && String(p.validTo).slice(0, 10) < refDate) return false;
    return true;
  };

  const approved = linked.filter(isPermitValidForTrip);
  const pending = linked.filter(p => p.status === "solicitada" || p.status === "renovacao" || p.status === "em_preparo");
  const expired = linked.filter(p => p.status === "expirada" || (p.status === "aprovada" && p.validTo && String(p.validTo).slice(0, 10) < refDate));

  // Fallback legado se o usuário ainda não usa state.permits
  if (!linked.length && !(state.permits || []).length) {
    if (trip.sisbio && trip.sisgen) {
      return { tone: "b-good", label: "SISBIO + SisGen ✓", detail: "Marcado no modo simples (cadastre em Licenças para alertas de prazo)", ready: true };
    }
    if (trip.sisbio || trip.sisgen) {
      return { tone: "b-warn", label: trip.sisbio ? "SISBIO ✓ · falta SisGen" : "SisGen ✓ · falta SISBIO", detail: "Completar licenças pendentes", ready: false };
    }
    return { tone: "b-warn", label: "Sem licença vinculada", detail: "Cadastre SISBIO e autorização local na aba Licenças", ready: false };
  }

  // Avalia cobertura de licenças específicas dos sítios + guarda-chuva
  const siteIds = sitesDaViagem(trip).ids;
  const sites = siteIds.map(siteById).filter(Boolean);
  const needsSitePermit = sites.some(s => {
    const sp = permitsForSite(s, { includeUmbrella: false });
    if (sp.some(isPermitValidForTrip)) return false;
    return s.stage !== "acesso_aberto";
  });
  const isBrazilTrip = !sites.length || sites.some(s => s.jurisdiction !== "exterior");
  const umbrellaField = (state.permits || []).filter(p => p.allBrazil === true && p.type !== "sisgen_acesso" && p.type !== "sisgen_remessa");
  const missingUmbrella = isBrazilTrip && umbrellaField.length > 0 && !umbrellaField.some(isPermitValidForTrip);

  if (approved.length && !needsSitePermit && !missingUmbrella) {
    return {
      tone: "b-good",
      label: `Licenças ok (${approved.length})`,
      detail: approved.map(p => p.title).join(" · "),
      ready: true,
    };
  }
  if (expired.length) {
    return {
      tone: "b-crit",
      label: `Licença vencida (${expired.length})`,
      detail: expired.map(p => p.title).join(" · "),
      ready: false,
    };
  }
  if (pending.length) {
    return {
      tone: "b-blue",
      label: `Licença em curso (${pending.length})`,
      detail: pending.map(p => p.title).join(" · "),
      ready: false,
      pending: true,
    };
  }
  // Calcula prazo-limite de solicitação se houver data
  const maxLead = Math.max(
    ...sites.map(s => PERMIT_PLAYBOOKS[s.jurisdiction]?.leadDays || 30),
    ...linked.map(p => Number(p.leadDays) || 0),
    30,
  );
  if (trip.start) {
    const dl = calcLeadDeadline(trip.start, maxLead, today);
    if (dl.overdue) {
      return {
        tone: "b-crit",
        label: "Sem licença (prazo passou)",
        detail: `Recomendado pedir ${maxLead}d antes (até ${fmtDate(dl.deadlineISO)})`,
        ready: false,
      };
    }
    if (dl.deadlineISO) {
      return {
        tone: dl.urgent ? "b-warn" : "b-blue",
        label: `Pedir até ${fmtDate(dl.deadlineISO)}`,
        detail: `Antecedência estimada: ${maxLead} dias`,
        ready: false,
      };
    }
  }
  return {
    tone: "b-warn",
    label: "Licença pendente",
    detail: "Nenhuma autorização aprovada vinculada",
    ready: false,
  };
}

export function siteSamplingStats(siteId) {
  const all = (state.collections || []).filter(c => siteDe(c)?.s.id === siteId);
  const hemi = all.filter(ehHemiptera);
  const suborders = {
    Auchenorrhyncha: 0,
    Heteroptera: 0,
    Sternorrhyncha: 0,
    "Indet./Outro": 0,
  };
  let culturesIsolated = 0;
  let culturesActive = 0;
  let genbank = 0;
  let genomes = 0;
  let surface = 0;
  let subterranean = 0;
  let emergent = 0;
  let surveyUnset = 0;
  hemi.forEach(c => {
    const g = String(c.hostGroup || "");
    if (/auchenorrhyncha/i.test(g)) suborders.Auchenorrhyncha++;
    else if (/heteroptera/i.test(g)) suborders.Heteroptera++;
    else if (/sternorrhyncha/i.test(g)) suborders.Sternorrhyncha++;
    else suborders["Indet./Outro"]++;
    if (c.culture === "isolada") culturesIsolated++;
    else if (c.culture === "em andamento") culturesActive++;
    if (String(c.genbank || "").trim() || String(c.hostGenbank || "").trim()) genbank++;
    if (isFungusGenomeReady(c)) genomes++;
  });
  const surveyPool = hemi.length ? hemi : all;
  surveyPool.forEach(c => {
    const sm = normTxt(c.surveyMode || "");
    if (sm.includes("subterr") || sm.includes("solo") || Number(c.emergenceDepthCm) > 0) subterranean++;
    else if (sm.includes("emerg") || sm.includes("teneral")) emergent++;
    else if (sm.includes("superf")) surface++;
    else surveyUnset++;
  });
  return {
    totalAll: all.length,
    totalHemi: hemi.length,
    suborders,
    culturesIsolated,
    culturesActive,
    genbank,
    genomes,
    surface,
    subterranean,
    emergent,
    surveyUnset,
  };
}

export function buildSiteScoreCtx() {
  const hemi = (state.collections || []).filter(ehHemiptera);
  const base = hemi.length ? hemi : (state.collections || []);
  const sampledPoints = [];
  const sampledInterfluves = new Set();
  const interfluveCounts = {};
  const sampledHabitats = new Set();

  base.forEach(c => {
    const pt = pontoDaColeta(c);
    if (pt) sampledPoints.push([pt.lat, pt.lon]);
    const match = siteDe(c);
    if (match?.s) {
      if (match.s.biogeog && match.s.biogeog !== "fora_amazonia") {
        sampledInterfluves.add(match.s.biogeog);
        interfluveCounts[match.s.biogeog] = (interfluveCounts[match.s.biogeog] || 0) + 1;
      }
      if (Array.isArray(match.s.habitats)) {
        match.s.habitats.forEach(h => sampledHabitats.add(h));
      }
    }
  });

  const activeGrantIds = new Set();
  (state.grants || []).forEach(g => {
    if (!g || g.status !== "ativo") return;
    activeGrantIds.add(g.id);
    const txt = normTxt(`${g.name || ""} ${g.agency || ""}`);
    if (txt.includes("villum")) activeGrantIds.add("villum");
    if (txt.includes("tsiino") || txt.includes("amazonia 10") || txt.includes("amazonia10")) activeGrantIds.add("tsiino_hiwiida");
    if (txt.includes("fapeam")) activeGrantIds.add("fapeam");
    if (txt.includes("pdse")) activeGrantIds.add("capes_pdse");
    if (txt.includes("cnpq") || txt.includes("capes")) activeGrantIds.add("cnpq_capes");
  });

  return {
    sampledPoints,
    sampledInterfluves,
    interfluveCounts,
    sampledHabitats: base.length ? sampledHabitats : undefined,
    activeGrantIds: (state.grants || []).some(g => g.status === "ativo") ? activeGrantIds : undefined,
    permits: state.permits || [],
  };
}

/* Meses ocupados por compromissos acadêmicos/viagens não-campo (ex.: estágio UCPH, qualificação, congressos).
 * Retorna Map<"YYYY-MM", string> com rótulo legível para a matriz "Quando ir?". */
export function buildAcademicBusyMonths(year) {
  const map = new Map();
  const addReason = (ym, label) => {
    const prev = map.get(ym);
    if (!prev) map.set(ym, label);
    else if (!prev.includes(label)) map.set(ym, `${prev}; ${label}`);
  };

  // 1. Viagens não-campo (estágio UCPH, herbários, congressos) que não estejam canceladas
  (state.trips || []).forEach(t => {
    if (!t || t.type === "campo" || t.status === "cancelada" || !t.start) return;
    const sY = Number(t.start.slice(0, 4));
    const sM = Number(t.start.slice(5, 7));
    const endIso = t.end || t.start;
    const eY = Number(endIso.slice(0, 4));
    const eM = Number(endIso.slice(5, 7));
    if (!sY || !sM || !eY || !eM) return;
    for (let m = 1; m <= 12; m++) {
      const val = year * 12 + m;
      if (val >= sY * 12 + sM && val <= eY * 12 + eM) {
        const ym = `${year}-${String(m).padStart(2, "0")}`;
        const tag = TRIP_TYPES[t.type] || "Viagem";
        addReason(ym, `${tag}: ${t.title}`);
      }
    }
  });

  // 2. Atividades do cronograma que bloqueiam saídas de campo (estágio UCPH/PDSE, qualificação, defesa, disciplinas)
  const BLOCKER_RE = /(estagio|sanduiche|pdse|ucph|dinamarca|qualificac|defesa|disciplin|credito|congresso|herbario)/i;
  (state.activities || []).forEach(a => {
    if (!a || !a.quarters) return;
    const isBlocker = a.blocksField === true || BLOCKER_RE.test(normTxt(a.name || ""));
    if (!isBlocker) return;
    for (let q = 1; q <= 4; q++) {
      const qk = `${year}Q${q}`;
      if (!a.quarters[qk]) continue;
      for (let m = (q - 1) * 3 + 1; m <= q * 3; m++) {
        const ym = `${year}-${String(m).padStart(2, "0")}`;
        addReason(ym, a.name);
      }
    }
  });

  // 3. Disciplinas do doutorado (em_curso / planejada com blocksField === true)
  const coursesMap = courseBusyMonths(state.courses || [], year);
  coursesMap.forEach((labels, m) => {
    const ym = `${year}-${String(m).padStart(2, "0")}`;
    (Array.isArray(labels) ? labels : []).forEach(lbl => {
      if (lbl) addReason(ym, lbl);
    });
  });

  return map;
}

/* ================= carregamento opt-in e idempotente de modelos do projeto ================= */

export function loadStarterTemplates() {
  let addedSites = 0;
  let addedPermits = 0;
  let addedHerbaria = 0;

  const existingSiteByKey = new Map();
  const existingSiteByName = new Map();
  (state.sites || []).forEach(s => {
    if (s?.templateKey) existingSiteByKey.set(s.templateKey, s);
    if (s?.name) existingSiteByName.set(normTxt(s.name), s);
  });

  STARTER_SITES.forEach(tpl => {
    const hit = existingSiteByKey.get(tpl.templateKey) || existingSiteByName.get(normTxt(tpl.name));
    if (hit) {
      if (!hit.templateKey) hit.templateKey = tpl.templateKey;
      existingSiteByKey.set(tpl.templateKey, hit);
      return;
    }
    const created = {
      id: uid(),
      ...structuredClone(tpl),
      lat: String(tpl.lat),
      lon: String(tpl.lon),
      radius: String(tpl.radius || SITE_RAIO_PADRAO),
      plan: "",
    };
    state.sites.push(created);
    existingSiteByKey.set(tpl.templateKey, created);
    existingSiteByName.set(normTxt(created.name), created);
    addedSites++;
  });

  const existingPermitKeys = new Set((state.permits || []).map(p => p?.templateKey).filter(Boolean));
  const existingPermitTitles = new Set((state.permits || []).map(p => normTxt(p?.title || "")));

  STARTER_PERMITS.forEach(tpl => {
    if (existingPermitKeys.has(tpl.templateKey) || existingPermitTitles.has(normTxt(tpl.title))) return;
    const resolvedSiteIds = (tpl.siteTemplateKeys || [])
      .map(k => existingSiteByKey.get(k)?.id)
      .filter(Boolean);
    const created = {
      id: uid(),
      ...structuredClone(tpl),
      siteIds: resolvedSiteIds,
    };
    state.permits.push(created);
    existingPermitKeys.add(tpl.templateKey);
    existingPermitTitles.add(normTxt(tpl.title));
    addedPermits++;
  });

  const existingTripKeys = new Set((state.trips || []).map(t => t?.templateKey).filter(Boolean));
  const existingTripTitles = new Set((state.trips || []).map(t => normTxt(t?.title || "")));
  const usdBrl = getUsdBrl();

  STARTER_HERBARIA.forEach(h => {
    const title = `Visita ao ${h.name}`;
    if (existingTripKeys.has(h.templateKey) || existingTripTitles.has(normTxt(title))) return;
    const estUsd = Number(h.estCostUsd) || 0;
    const plannedBrl = Math.round(estUsd * usdBrl);
    const created = {
      id: uid(),
      templateKey: h.templateKey,
      title,
      type: "herbário",
      status: "ideia",
      location: h.location,
      start: "",
      end: "",
      days: h.bucket === "herbario_int" ? 7 : 5,
      teamSize: 1,
      siteIds: [],
      siteIdsManual: true,
      permitIds: [],
      grantId: h.defaultGrant || "",
      budgetBucket: h.bucket,
      budgetItems: estUsd > 0 ? [{
        id: uid(),
        category: "aereo_bagagem",
        item: `Estimativa da proposta — ${h.code} (${h.institution})`,
        label: `Estimativa da proposta — ${h.code} (${h.institution})`,
        qty: 1,
        unit: "viagem",
        unitCost: estUsd,
        unitBrl: plannedBrl,
        plannedBrl,
        currency: "USD",
        fundingSource: h.defaultGrant || "",
        grantId: h.defaultGrant || "",
        bucket: h.bucket,
        notes: h.targetMaterial || "",
      }] : [],
      sisbio: false,
      sisgen: false,
      notes: [h.targetMaterial, h.notes].filter(Boolean).join("\n\n"),
    };
    state.trips.push(created);
    existingTripKeys.add(h.templateKey);
    existingTripTitles.add(normTxt(title));
    addedHerbaria++;
  });

  const totalAdded = addedSites + addedPermits + addedHerbaria;
  if (totalAdded > 0) {
    save({ dirtyLists: ["sites", "permits", "trips"], views: "all" });
    markDirty("all");
    renderDirty();
    const parts = [
      addedSites && `+${addedSites} sítios`,
      addedHerbaria && `+${addedHerbaria} herbários`,
      addedPermits && `+${addedPermits} licenças`,
    ].filter(Boolean).join(", ");
    if (typeof document !== "undefined") toast(`Modelos do projeto carregados: ${parts}.`);
  } else if (typeof document !== "undefined") {
    toast("Todos os modelos do projeto já estavam carregados.");
  }
  return { addedSites, addedHerbaria, addedPermits };
}

/* ================= busca Nominatim compartilhada ================= */

async function buscarCoordenadaNominatim() {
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
    const latEl = $("#modal-fields [name=lat]");
    const lonEl = $("#modal-fields [name=lon]");
    if (latEl) latEl.value = (+r[0].lat).toFixed(5);
    if (lonEl) lonEl.value = (+r[0].lon).toFixed(5);
    msg("✓ " + r[0].display_name.split(",").slice(0, 3).join(","));
  } catch {
    msg("sem conexão para buscar — use o GPS ou digite a coordenada");
  }
}

/* ================= gerenciador único do Side-Peek Drawer (#side-peek) ================= */

const CHECK_SVG = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4 6.5 11.7 12.8 4.8"/></svg>`;
const boundDossierDrawers = new WeakSet();
let dossierCtx = null; // { mode: "site"|"trip", id, year?, tab? }

function ensureDossierDrawerStyles() {
  if (typeof document === "undefined" || !document.head) return;
  if (document.getElementById("dossier-drawer-styles")) return;
  const style = document.createElement("style");
  style.id = "dossier-drawer-styles";
  style.textContent = `
:where(#side-peek-body > *) {
  flex-shrink: 0;
}
:where(#side-peek .dossier-drawer-title) {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
:where(#side-peek .dossier-drawer-sub) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin-top: 4px;
}
:where(#side-peek .coords) {
  white-space: normal;
  overflow-wrap: anywhere;
}
:where(#side-peek .dossier-seg) {
  display: flex;
  flex-wrap: wrap;
  overflow: visible;
  width: 100%;
  max-width: 100%;
}
:where(#side-peek .dossier-seg button) {
  flex: 1 1 auto;
  text-align: center;
  padding: 6px 10px;
  font-size: 12px;
}
:where(#side-peek .dossier-sec-head .seg) {
  width: auto;
}
:where(#side-peek:not(.is-wide) .month-strip) {
  grid-template-columns: repeat(6, minmax(0, 1fr));
}
:where(#side-peek:not(.is-wide) .rate-grid) {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
:where(#side-peek:not(.is-wide) .dossier-kv) {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
:where(#side-peek .side-peek-foot .btn.left) {
  margin-right: auto;
}
:where(#side-peek .sk-chk-native) {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
  margin: 0;
  pointer-events: none;
}
:where(#side-peek .checklist-item.sk-check),
:where(#side-peek .checklist-item.sk-check-row) {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 4px;
  border-top: 1px solid var(--grid);
}
:where(#side-peek .checklist-item.sk-check:first-of-type),
:where(#side-peek .checklist-item.sk-check-row:first-of-type) {
  border-top: 0;
}
:where(#side-peek .checklist-item.sk-check .sk-check-box),
:where(#side-peek .checklist-item.sk-check-row .sk-check-box) {
  margin-top: 2px;
}
:where(#side-peek .checklist-item.done .chk-txt) {
  text-decoration: none;
}
:where(#side-peek .checklist-item .sk-check:focus-within .sk-check-box),
:where(#side-peek .checklist-item.sk-check:focus-within .sk-check-box) {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
:where(#side-peek table.budget-tbl) {
  min-width: 900px;
}
:where(#side-peek table.budget-tbl [data-bi-field="category"]) { min-width: 132px; }
:where(#side-peek table.budget-tbl [data-bi-field="item"]) { min-width: 156px; }
:where(#side-peek table.budget-tbl [data-bi-field="qty"]) { min-width: 58px; }
:where(#side-peek table.budget-tbl [data-bi-field="unitCost"]) { min-width: 80px; }
:where(#side-peek table.budget-tbl [data-bi-field="currency"]) { min-width: 86px; }
:where(#side-peek table.budget-tbl [data-bi-field="fundingSource"]) { min-width: 136px; }
:where(#side-peek table.budget-tbl [data-bi-field="notes"]) { min-width: 116px; }
`;
  document.head.appendChild(style);
}

function closeDossierDrawer() {
  dossierCtx = null;
  closeDrawer();
}

function refreshActiveDossierDrawer(kind, targetId, { deleted = false } = {}) {
  if (!dossierCtx || !isDrawerOpen()) return;

  if (dossierCtx.mode === "site") {
    if (kind === "site" && deleted && dossierCtx.id === targetId) {
      closeDossierDrawer();
      return;
    }
    if ((kind === "site" && dossierCtx.id === targetId) || kind === "permit" || kind === "trip") {
      const site = siteById(dossierCtx.id);
      if (site) renderSiteDossierDrawer(site, dossierCtx.year, { update: true });
      else closeDossierDrawer();
    }
    return;
  }

  if (dossierCtx.mode === "trip") {
    if (kind === "trip" && deleted && dossierCtx.id === targetId) {
      closeDossierDrawer();
      return;
    }
    if ((kind === "trip" && dossierCtx.id === targetId) || kind === "expense" || kind === "permit") {
      const trip = (state.trips || []).find(t => t.id === dossierCtx.id);
      if (trip) renderTripPlannerDrawer(trip, dossierCtx.tab, { update: true });
      else closeDossierDrawer();
    }
  }
}

async function triggerFieldPdfDownload(btn, target, mode) {
  if (!target || btn?.disabled) return;
  const prevHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Gerando PDF…";
  }
  try {
    await downloadFieldDossierPDF(target, mode);
    toast("Dossiê de campo baixado em PDF.");
  } catch (err) {
    console.error("Erro ao gerar Dossiê de Campo PDF:", err);
    toast(err?.message
      ? `Não foi possível gerar o PDF offline: ${err.message}`
      : "Não foi possível gerar o PDF offline — verifique se os arquivos do app estão em cache.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = prevHtml;
    }
  }
}

function bindDossierDrawerEvents() {
  if (typeof document === "undefined") return;
  const drawer = $("#side-peek");
  if (!drawer || boundDossierDrawers.has(drawer)) return;
  boundDossierDrawers.add(drawer);

  drawer.addEventListener("click", e => {
    if (!dossierCtx || !isDrawerOpen()) return;

    if (e.target.closest("[data-dossier-close]")) {
      closeDossierDrawer();
      return;
    }

    // ---- Ações do Dossiê de Sítio ----
    if (dossierCtx.mode === "site") {
      const site = siteById(dossierCtx.id);
      if (!site) return;

      const addPerm = e.target.closest("[data-site-new-permit]");
      if (addPerm) {
        const pb = PERMIT_PLAYBOOKS[site.jurisdiction];
        openPermitEditor(null, {
          siteIds: [site.id],
          jurisdiction: site.jurisdiction || "",
          leadDays: pb?.leadDays || 30,
          agency: pb?.who?.split("+")[0]?.trim() || "",
        });
        return;
      }

      const editPerm = e.target.closest("[data-site-edit-permit]");
      if (editPerm) {
        openPermitEditor(editPerm.dataset.siteEditPermit);
        return;
      }

      const saveRc = e.target.closest("[data-save-ratecard]");
      if (saveRc) {
        const updated = readRateCardForm(site.rateCard || {});
        site.rateCard = updated;
        save({ dirtyLists: ["sites"], views: ["campo", "trip", "mapa", "recursos", "fund"] });
        markDirty(["campo", "trip", "mapa", "recursos", "fund"]);
        renderDirty();
        toast("Tabela de custos do sítio salva.");
        renderSiteDossierDrawer(site, dossierCtx.year, { update: true, keepRateCardOpen: true });
        return;
      }

      const yrBtn = e.target.closest("[data-site-year]");
      if (yrBtn) {
        dossierCtx.year = Number(yrBtn.dataset.siteYear) || dossierCtx.year;
        renderSiteDossierDrawer(site, dossierCtx.year, { update: true });
        return;
      }

      const moCell = e.target.closest("[data-site-plan-month]");
      if (moCell) {
        const [y, m] = moCell.dataset.sitePlanMonth.split("-").map(Number);
        const startISO = `${y}-${String(m).padStart(2, "0")}-01`;
        closeDossierDrawer();
        openTripEditor(null, {
          title: `Expedição — ${site.name}`,
          type: "campo",
          status: "planejada",
          location: site.name,
          start: startISO,
          days: site.rateCard?.defaultDays || 4,
          teamSize: site.rateCard?.defaultTeam || 2,
          siteIds: [site.id],
          grantId: site.defaultGrant || "",
          budgetBucket: "campo",
        });
        return;
      }

      if (e.target.closest("[data-site-edit]")) {
        openSiteEditor(site);
        return;
      }

      if (e.target.closest("[data-site-plan-trip]")) {
        closeDossierDrawer();
        openTripEditor(null, {
          title: `Expedição — ${site.name}`,
          type: "campo",
          status: "planejada",
          location: site.name,
          days: site.rateCard?.defaultDays || 4,
          teamSize: site.rateCard?.defaultTeam || 2,
          siteIds: [site.id],
          grantId: site.defaultGrant || "",
          budgetBucket: "campo",
        });
        return;
      }

      if (e.target.closest("[data-site-view-coll]")) {
        closeDossierDrawer();
        setCollSub("mine");
        setCollFilter({
          id: "site:" + site.id,
          rotulo: `Localidade ${site.name}`,
          fn: c => siteDe(c)?.s.id === site.id,
        });
        switchView("acervo", { sub: "mine" });
        return;
      }

      const openTripBtn = e.target.closest("[data-open-trip-planner]");
      if (openTripBtn) {
        openTripPlanner(openTripBtn.dataset.openTripPlanner, "orcamento");
        return;
      }

      const sitePdfBtn = e.target.closest("[data-site-pdf]");
      if (sitePdfBtn) {
        triggerFieldPdfDownload(sitePdfBtn, site, "site");
        return;
      }
      return;
    }

    // ---- Ações do Planejador de Expedição ----
    if (dossierCtx.mode === "trip") {
      const trip = (state.trips || []).find(t => t.id === dossierCtx.id);
      if (!trip) return;

      const tabBtn = e.target.closest("[data-planner-tab]");
      if (tabBtn) {
        dossierCtx.tab = tabBtn.dataset.plannerTab;
        renderTripPlannerDrawer(trip, dossierCtx.tab, { update: true });
        return;
      }

      const tripPdfBtn = e.target.closest("[data-planner-pdf]");
      if (tripPdfBtn) {
        triggerFieldPdfDownload(tripPdfBtn, trip, "trip");
        return;
      }

      if (e.target.closest("[data-planner-edit-trip]")) {
        openTripEditor(trip);
        return;
      }

      if (e.target.closest("[data-planner-seed-rc]")) {
        const linkedSites = sitesDaViagem(trip).ids.map(siteById).filter(s => s && s.rateCard);
        if (!linkedSites.length) {
          toast("Vincule um sítio com tabela de custos (rate card) para gerar automaticamente.");
          return;
        }
        const site = linkedSites[0];
        if (Array.isArray(trip.budgetItems) && trip.budgetItems.length > 0) {
          if (!confirmDialog(`Substituir os ${trip.budgetItems.length} itens atuais pela estimativa base de “${site.name}”?`)) return;
        }
        const days = Number(trip.days) || calcTripDays(trip.start, trip.end) || site.rateCard.defaultDays || 4;
        const team = Number(trip.teamSize) || site.rateCard.defaultTeam || 2;
        const raw = buildBudgetFromRateCard(site.rateCard, days, team, trip.grantId || site.defaultGrant || "");
        trip.budgetItems = normalizeRateCardBudgetItems(raw, inferTripBucket(trip));
        save({ dirtyLists: ["trips"], views: ["campo", "trip", "recursos", "fund", "hoje", "dash"] });
        markDirty(["campo", "trip", "recursos", "fund", "hoje", "dash"]);
        renderDirty();
        refreshDynamicIsland();
        toast(`Orçamento gerado para ${site.name} (${days}d · ${team} pess.).`);
        renderTripPlannerDrawer(trip, "orcamento", { update: true });
        return;
      }

      if (e.target.closest("[data-planner-add-bi]")) {
        if (!Array.isArray(trip.budgetItems)) trip.budgetItems = [];
        const bucket = inferTripBucket(trip);
        const src = trip.grantId || "";
        trip.budgetItems.push({
          id: uid(),
          category: "transporte_terrestre",
          item: "",
          label: "",
          qty: 1,
          unit: "un",
          unitCost: 0,
          unitBrl: 0,
          plannedBrl: 0,
          currency: "BRL",
          fundingSource: src,
          grantId: src,
          bucket,
          notes: "",
        });
        save({ dirtyLists: ["trips"], views: ["campo", "trip", "recursos", "fund", "hoje", "dash"] });
        renderTripPlannerDrawer(trip, "orcamento", { update: true });
        return;
      }

      const delBi = e.target.closest("[data-planner-del-bi]");
      if (delBi) {
        const idx = Number(delBi.dataset.plannerDelBi);
        if (Array.isArray(trip.budgetItems) && idx >= 0 && idx < trip.budgetItems.length) {
          trip.budgetItems.splice(idx, 1);
          save({ dirtyLists: ["trips"], views: ["campo", "trip", "recursos", "fund", "hoje", "dash"] });
          markDirty(["campo", "trip", "recursos", "fund", "hoje", "dash"]);
          renderDirty();
          refreshDynamicIsland();
          renderTripPlannerDrawer(trip, "orcamento", { update: true });
        }
        return;
      }

      if (e.target.closest("[data-planner-add-exp]")) {
        openExpenseEditor(null, {
          tripId: trip.id,
          bucket: inferTripBucket(trip),
          grantId: trip.grantId || "",
        });
        return;
      }

      const editExp = e.target.closest("[data-planner-edit-exp]");
      if (editExp) {
        openExpenseEditor(editExp.dataset.plannerEditExp);
        return;
      }

      if (e.target.closest("[data-planner-csv-exp]")) {
        const slug = normTxt(trip.title || "expedicao").replace(/\s+/g, "-").slice(0, 32) || "expedicao";
        exportExpensesCSV(expensesForTrip(trip.id), `prestacao-${slug}`);
        return;
      }

      if (e.target.closest("[data-planner-add-chk]")) {
        const txtEl = $("#planner-chk-text");
        const phaseEl = $("#planner-chk-phase");
        const txt = String(txtEl?.value || "").trim();
        if (!txt) { toast("Escreva o item da checklist antes de adicionar."); return; }
        if (!Array.isArray(trip.checklistExtra)) trip.checklistExtra = [];
        trip.checklistExtra.push({ id: "x_" + uid(), phase: phaseEl?.value || "pre", text: txt });
        save({ dirtyLists: ["trips"], views: ["campo", "trip", "hoje", "dash"] });
        markDirty(["campo", "trip", "hoje", "dash"]);
        renderDirty();
        refreshDynamicIsland();
        renderTripPlannerDrawer(trip, "checklist", { update: true });
        return;
      }

      const delChk = e.target.closest("[data-planner-del-chk]");
      if (delChk) {
        const cid = delChk.dataset.plannerDelChk;
        trip.checklistExtra = (trip.checklistExtra || []).filter(x => x.id !== cid);
        trip.checklistDone = (trip.checklistDone || []).filter(id => id !== cid);
        save({ dirtyLists: ["trips"], views: ["campo", "trip", "hoje", "dash"] });
        markDirty(["campo", "trip", "hoje", "dash"]);
        renderDirty();
        refreshDynamicIsland();
        renderTripPlannerDrawer(trip, "checklist", { update: true });
        return;
      }
    }
  });

  // Atalho Enter ao digitar novo item de checklist
  drawer.addEventListener("keydown", e => {
    if (!dossierCtx || !isDrawerOpen() || dossierCtx.mode !== "trip") return;
    if (e.key === "Enter" && e.target?.id === "planner-chk-text") {
      e.preventDefault();
      drawer.querySelector("[data-planner-add-chk]")?.click();
    }
  });

  // Live preview do rateCard no dossiê e live cálculo dos itens de orçamento no planejador
  drawer.addEventListener("input", e => {
    if (!dossierCtx || !isDrawerOpen()) return;
    if (dossierCtx.mode === "site" && e.target.closest("#dossier-rate-form")) {
      const site = siteById(dossierCtx.id);
      if (site) updateRateCardPreview(readRateCardForm(site.rateCard || {}));
      return;
    }
    if (dossierCtx.mode === "trip" && e.target.closest("[data-bi-idx]")) {
      const trip = (state.trips || []).find(t => t.id === dossierCtx.id);
      if (trip) handleBudgetInputChange(trip, e.target, false);
    }
  });

  drawer.addEventListener("change", e => {
    if (!dossierCtx || !isDrawerOpen() || dossierCtx.mode !== "trip") return;
    const trip = (state.trips || []).find(t => t.id === dossierCtx.id);
    if (!trip) return;

    if (e.target.closest("[data-bi-idx]")) {
      handleBudgetInputChange(trip, e.target, true);
      return;
    }

    const chk = e.target.closest("[data-chk-id]");
    if (chk) {
      const id = chk.dataset.chkId;
      const done = new Set(Array.isArray(trip.checklistDone) ? trip.checklistDone : []);
      if (chk.checked) done.add(id);
      else done.delete(id);
      trip.checklistDone = [...done];
      save({ dirtyLists: ["trips"], views: ["campo", "trip", "hoje", "dash"] });
      markDirty(["campo", "trip", "hoje", "dash"]);
      renderDirty();
      refreshDynamicIsland();
      renderTripPlannerDrawer(trip, "checklist", { update: true });
    }
  });
}

/* ================= 1. openSiteDossier(siteId) ================= */

function readRateCardForm(base = {}) {
  const form = $("#dossier-rate-form");
  if (!form) return base;
  const num = k => {
    const el = form.querySelector(`[name="${k}"]`);
    const v = parseNum(el?.value);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  };
  const contPct = num("contingencyPct");
  return {
    ...base,
    groundPerTrip: num("groundPerTrip"),
    groundPerDay: num("groundPerDay"),
    boatPerTrip: num("boatPerTrip"),
    boatPerDay: num("boatPerDay"),
    airPerPerson: num("airPerPerson"),
    guidePerDay: num("guidePerDay"),
    foodPerPersonDay: num("foodPerPersonDay"),
    lodgingPerPersonDay: num("lodgingPerPersonDay"),
    consumablesPerTrip: num("consumablesPerTrip"),
    consumablesPerDay: num("consumablesPerDay"),
    feesPerTrip: num("feesPerTrip"),
    contingencyPct: Math.max(0, Math.min(1, contPct / 100)),
  };
}

function updateRateCardPreview(rc) {
  const box = $("#dossier-rate-preview");
  const sumEl = $("#dossier-rate-summary");
  if (!box && !sumEl) return;
  const usdBrl = getUsdBrl();
  const days = 4;
  const team = Number(rc.defaultTeam) || 2;
  const items = buildBudgetFromRateCard(rc, days, team);
  const totalBrl = items.reduce((s, it) => s + it.plannedBrl, 0);
  const totalUsd = totalBrl / usdBrl;
  if (sumEl) {
    sumEl.textContent = totalBrl > 0
      ? `${fmtBrl(totalBrl)} (${fmtUsd(totalUsd)}) · ${days}d · ${team} pess.`
      : "Sem custos definidos";
  }
  if (box) {
    box.innerHTML = totalBrl > 0
      ? `<span>Simulação rápida (<b>${days} dias · ${team} pessoas</b>): <b>${fmtBrl(totalBrl)}</b> · <b>${fmtUsd(totalUsd)}</b> <span class="coords">(US$ 1 = R$ ${usdBrl.toFixed(2).replace(".", ",")})</span></span>`
      : `<span class="coords">Preencha os custos unitários acima para simular uma expedição de 4 dias.</span>`;
  }
}

function buildSiteDossierDrawerPayload(site, year, { keepRateCardOpen = false } = {}) {
  const stageId = effectiveSiteStage(site);
  const stageObj = SITE_STAGES.find(s => s.id === stageId) || SITE_STAGES[1];
  const jurObj = JURISDICTIONS.find(j => j.id === site.jurisdiction);
  const bioObj = BIOGEOG_INTERFLUVES.find(b => b.id === site.biogeog);
  const playbook = PERMIT_PLAYBOOKS[site.jurisdiction];
  const scoreCtx = buildSiteScoreCtx();
  const score = scoreCandidateSite(site, scoreCtx);
  const stats = siteSamplingStats(site.id);
  const ps = coordPar(site.lat, site.lon);
  const permits = permitsForSite(site, { includeUmbrella: true });
  const linkedTrips = (state.trips || []).filter(t => sitesDaViagem(t).ids.includes(site.id));
  const rc = site.rateCard || {};
  const busyMonths = buildAcademicBusyMonths(year);
  const years = [2026, 2027, 2028, 2029, 2030];

  const usdBrl = getUsdBrl();
  const simDays = 4;
  const simTeam = Number(rc.defaultTeam) || 2;
  const simTotalBrl = buildBudgetFromRateCard(rc, simDays, simTeam).reduce((s, it) => s + it.plannedBrl, 0);
  const simSummaryText = simTotalBrl > 0
    ? `${fmtBrl(simTotalBrl)} (${fmtUsd(simTotalBrl / usdBrl)}) · ${simDays}d · ${simTeam} pess.`
    : "Sem custos definidos";

  const habLabels = (Array.isArray(site.habitats) ? site.habitats : []).map(id => {
    const h = HABITATS.find(x => x.id === id);
    return h ? `<span class="tag-chip${h.priorityGap ? " gap" : ""}"${h.priorityGap ? ' title="Habitat prioritário (lacuna)"' : ""}>${esc(h.shortLabel)}</span>` : "";
  }).filter(Boolean).join("");

  const accLabels = (Array.isArray(site.accessModes) ? site.accessModes : []).map(id => {
    const a = ACCESS_MODES.find(x => x.id === id);
    return a ? `<span class="tag-chip">${esc(a.shortLabel)}</span>` : "";
  }).filter(Boolean).join("");

  const contactsHtml = (Array.isArray(site.contacts) && site.contacts.length)
    ? site.contacts.map(c => `<div class="contact-item"><b>${esc(c.name || "Contato")}</b>${c.role ? ` <span class="coords">(${esc(c.role)})</span>` : ""}${c.info ? `<div>${esc(c.info)}</div>` : ""}</div>`).join("")
    : `<div class="coords" style="white-space:normal">Nenhum contato registrado — clique em “Editar” para adicionar.</div>`;

  const eyebrow = `Dossiê de Sítio · ${jurObj ? jurObj.shortLabel : "Sem jurisdição"}`;

  const subtitleHTML = `<div class="dossier-drawer-sub">
    <span class="badge"><i style="background:${stageObj.color}"></i>${esc(stageObj.label)}</span>
    ${stats.totalHemi === 0 ? `<span class="score-pill" title="${esc(Object.values(score.breakdown).map(b => `${b.score}/${b.max}: ${b.reason}`).join(" | "))}">Prioridade ${score.total}/100</span>` : ""}
    ${site.stateCountry ? `<span>${esc(site.stateCountry)}</span>` : ""}
    ${ps ? `<span class="coords">${ps[0].toFixed(4)}, ${ps[1].toFixed(4)} · raio ${+site.radius || SITE_RAIO_PADRAO} km</span>` : `<span class="coords" style="display:inline-flex; align-items:center; gap:4px; color:var(--ochre);">${icon("alert", { size: 12 })} sem coordenada</span>`}
  </div>`;

  // Seção 2: Roteiro de autorização + licenças
  const playbookHtml = playbook ? `
    <div class="dossier-kv">
      <div><span class="k">Jurisdição</span><span class="v"><b>${esc(playbook.label)}</b></span></div>
      <div><span class="k">Antecedência recomendada</span><span class="v"><b>${playbook.leadDays} dias corridos</b></span></div>
      <div style="grid-column: 1 / -1;"><span class="k">Quem / Órgão responsável</span><span class="v">${esc(playbook.who)}</span></div>
    </div>
    <div class="callout warn"><b>Nuance crítica:</b> ${esc(playbook.nuances)}</div>
    ${playbook.portals?.length ? `<div class="tag-row"><span class="coords">Portais:</span>${playbook.portals.filter(p => isSafeHttpUrl(p.url)).map(p => `<a class="tag-chip link-chip" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)} ↗</a>`).join("")}</div>` : ""}
    <details class="mais-campos">
      <summary>Documentos exigidos (${playbook.requiredDocs.length}) &amp; Passo a passo (${playbook.steps.length})</summary>
      <div class="mais-corpo">
        <div><b style="font-size:12px;">Documentos:</b><ul class="playbook-list">${playbook.requiredDocs.map(d => `<li>${esc(d)}</li>`).join("")}</ul></div>
        <div><b style="font-size:12px;">Passo a passo:</b><ol class="playbook-list">${playbook.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol></div>
      </div>
    </details>
    <div class="callout"><b>Obrigação pós-campo:</b> ${esc(playbook.postTripDuty)}</div>`
    : `<div class="callout">Defina a <b>jurisdição</b> em “Editar” para carregar automaticamente o roteiro de licenciamento (INPA/DISER, PDBFF, SEMA-AM, ICMBio, FUNAI/FOIRN ou Exterior).</div>`;

  const permitsHtml = permits.length
    ? permits.map(p => {
      const st = PERMIT_STATUSES.find(x => x.id === p.status) || PERMIT_STATUSES[0];
      const valTxt = p.validFrom || p.validTo ? `${fmtDate(p.validFrom)} → ${fmtDate(p.validTo)}` : "sem vigência definida";
      return `<div class="contact-item" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
        <span class="badge ${st.tone}"><i></i>${esc(st.label)}</span>
        <b style="flex:1; min-width:140px;">${esc(p.title)}</b>
        ${p.allBrazil ? `<span class="tag-chip">Brasil inteiro</span>` : ""}
        ${p.protocolNo ? `<span class="coords">Prot. ${esc(p.protocolNo)}</span>` : ""}
        <span class="coords">${valTxt}</span>
        ${isSafeHttpUrl(p.docLink) ? `<a class="btn ghost sm" href="${esc(p.docLink)}" target="_blank" rel="noopener">PDF ↗</a>` : ""}
        <button type="button" class="btn ghost sm" data-site-edit-permit="${esc(p.id)}">Editar</button>
      </div>`;
    }).join("")
    : `<div class="coords" style="white-space:normal">Nenhuma licença cadastrada para este sítio ainda.</div>`;

  // Seção 4: Calendário 12 meses
  const monthCells = MONTHS_PT.map((label, idx) => {
    const m = idx + 1;
    const ev = evaluateSiteMonth(site, year, m, state.permits || [], busyMonths);
    const cls = `qm-${ev.code}`;
    const clickable = ev.code === "go" || ev.code === "pedir";
    const shortTag = ev.code === "go" ? "GO" : ev.code === "pedir" ? (ev.deadlineISO ? `até ${ev.deadlineISO.slice(8, 10)}/${ev.deadlineISO.slice(5, 7)}` : "Pedir") : ev.code === "parcial" ? "Parcial" : "Bloq.";
    const tip = `${label}/${year} — ${ev.label}: ${ev.detail}${clickable ? " (clique para planejar expedição)" : ""}`;
    if (clickable) {
      return `<button type="button" class="month-cell ${cls}" data-site-plan-month="${year}-${m}" title="${esc(tip)}"><span>${label}</span><small>${esc(shortTag)}</small></button>`;
    }
    return `<div class="month-cell ${cls}" title="${esc(tip)}"><span>${label}</span><small>${esc(shortTag)}</small></div>`;
  }).join("");

  const wetTxt = (Array.isArray(site.wetMonths) && site.wetMonths.length ? site.wetMonths : DEFAULT_WET_MONTHS)
    .map(m => MONTHS_PT[m - 1]).filter(Boolean).join(", ");
  const blkTxt = Array.isArray(site.blockedMonths) && site.blockedMonths.length
    ? site.blockedMonths.map(m => MONTHS_PT[m - 1]).filter(Boolean).join(", ")
    : "nenhum bloqueio físico fixo";

  // Seção 5: Raio-X de amostragem
  const subParts = Object.entries(stats.suborders)
    .map(([k, n]) => `<span class="tag-chip ${n === 0 && k !== "Indet./Outro" ? "gap" : ""}">${esc(k)}: <b>${n}</b></span>`).join("");

  const tripsHtml = linkedTrips.length
    ? `<div class="tag-row"><span class="coords">Expedições vinculadas:</span>${linkedTrips.map(t => `<button type="button" class="tag-chip link-chip" data-open-trip-planner="${esc(t.id)}">${esc(t.title)} (${t.start ? fmtDate(t.start) : "sem data"})</button>`).join("")}</div>`
    : "";

  const bodyHTML = `
    <!-- 1. Acesso, Jurisdição & Ecologia -->
    <section class="dossier-sec">
      <div class="dossier-sec-head"><h4>1. Acesso, Jurisdição &amp; Ecologia</h4></div>
      <div class="dossier-kv">
        <div><span class="k">Jurisdição</span><span class="v">${esc(jurObj ? jurObj.label : "Não definida")}</span></div>
        <div><span class="k">Interflúvio biogeográfico</span><span class="v">${esc(bioObj ? bioObj.label : "Não definido")}</span></div>
        <div><span class="k">Tempo de deslocamento</span><span class="v">${esc(site.travelTime || "—")}</span></div>
        <div><span class="k">Fonte de fomento sugerida</span><span class="v">${esc(grantSourceLabel(site.defaultGrant) || "—")}</span></div>
      </div>
      ${habLabels ? `<div class="tag-row"><span class="coords">Habitats:</span>${habLabels}</div>` : ""}
      ${accLabels ? `<div class="tag-row"><span class="coords">Acesso:</span>${accLabels}</div>` : ""}
      ${site.highValueNote ? `<div class="callout good"><b>Alvo científico:</b> ${esc(site.highValueNote)}</div>` : ""}
      ${site.accessNotes ? `<div class="callout"><b>Logística &amp; hidrologia:</b> ${esc(site.accessNotes)}</div>` : ""}
      ${site.notes ? `<div class="coords" style="white-space:pre-wrap">${esc(site.notes)}</div>` : ""}
      <div><span class="coords" style="display:block; margin-bottom:5px; font-weight:650;">Contatos locais</span>${contactsHtml}</div>
    </section>

    <!-- 2. Roteiro de Autorização & Licenças -->
    <section class="dossier-sec">
      <div class="dossier-sec-head">
        <h4>2. Roteiro de Autorização (Permit Playbook)</h4>
        <button type="button" class="btn primary sm" data-site-new-permit>+ Nova licença</button>
      </div>
      ${playbookHtml}
      <div style="display:flex; flex-direction:column; gap:6px;">
        <span class="coords" style="font-weight:650;">Licenças vinculadas / guarda-chuva (${permits.length})</span>
        ${permitsHtml}
      </div>
    </section>

    <!-- 3. Tabela de Custos Base (Rate Card) -->
    <details class="calm-details" id="dossier-rate-details"${keepRateCardOpen ? " open" : ""}>
      <summary style="flex-wrap:wrap;">
        <span>3. Tabela de Custos Base (Rate Card — R$)</span>
        <span class="coords" id="dossier-rate-summary" style="margin-left:auto; margin-right:6px;">${esc(simSummaryText)}</span>
      </summary>
      <div class="calm-details-body">
        <div class="rate-grid" id="dossier-rate-form">
          <div class="field"><label>Combustível / carro (viagem)</label><input name="groundPerTrip" inputmode="decimal" value="${esc(rc.groundPerTrip ?? "")}"></div>
          <div class="field"><label>Aluguel 4x4 (/dia)</label><input name="groundPerDay" inputmode="decimal" value="${esc(rc.groundPerDay ?? "")}"></div>
          <div class="field"><label>Barco / traslado (viagem)</label><input name="boatPerTrip" inputmode="decimal" value="${esc(rc.boatPerTrip ?? "")}"></div>
          <div class="field"><label>Voadeira + 2T (/dia)</label><input name="boatPerDay" inputmode="decimal" value="${esc(rc.boatPerDay ?? "")}"></div>
          <div class="field"><label>Aéreo (/pessoa)</label><input name="airPerPerson" inputmode="decimal" value="${esc(rc.airPerPerson ?? "")}"></div>
          <div class="field"><label>Parabotânico / mateiro (/dia)</label><input name="guidePerDay" inputmode="decimal" value="${esc(rc.guidePerDay ?? "")}"></div>
          <div class="field"><label>Alimentação (/pess·dia)</label><input name="foodPerPersonDay" inputmode="decimal" value="${esc(rc.foodPerPersonDay ?? "")}"></div>
          <div class="field"><label>Alojamento / base (/pess·noite)</label><input name="lodgingPerPersonDay" inputmode="decimal" value="${esc(rc.lodgingPerPersonDay ?? "")}"></div>
          <div class="field"><label>Consumíveis kit (viagem)</label><input name="consumablesPerTrip" inputmode="decimal" value="${esc(rc.consumablesPerTrip ?? "")}"></div>
          <div class="field"><label>Consumíveis (/dia)</label><input name="consumablesPerDay" inputmode="decimal" value="${esc(rc.consumablesPerDay ?? "")}"></div>
          <div class="field"><label>Taxas / seguros (viagem)</label><input name="feesPerTrip" inputmode="decimal" value="${esc(rc.feesPerTrip ?? "")}"></div>
          <div class="field"><label>Contingência (%)</label><input name="contingencyPct" inputmode="decimal" value="${esc(rc.contingencyPct !== undefined ? Math.round(rc.contingencyPct * 100) : 10)}"></div>
        </div>
        <div class="rate-preview">
          <div id="dossier-rate-preview"></div>
          <button type="button" class="btn primary sm" data-save-ratecard>Salvar tabela de custos</button>
        </div>
        ${rc.notes ? `<div class="coords" style="white-space:normal">${esc(rc.notes)}</div>` : ""}
      </div>
    </details>

    <!-- 4. Calendário "Quando ir?" -->
    <section class="dossier-sec">
      <div class="dossier-sec-head">
        <h4>4. Calendário “Quando ir?” (${year})</h4>
        <div class="seg seg-sm">${years.map(y => `<button type="button" class="${y === year ? "active" : ""}" data-site-year="${y}">${y}</button>`).join("")}</div>
      </div>
      <div class="month-strip">${monthCells}</div>
      <div class="coords" style="white-space:normal">Estação chuvosa do sítio: <b>${esc(wetTxt)}</b> · Restrições físicas/cheia: <b>${esc(blkTxt)}</b>. Clique num mês azul/verde para planejar uma expedição.</div>
    </section>

    <!-- 5. Raio-X de Amostragem -->
    <section class="dossier-sec">
      <div class="dossier-sec-head"><h4>5. Raio-X de Amostragem</h4></div>
      <div class="metric-strip cols-3 planner-summary">
        <div class="metric-cell"><div class="label">Espécimes Hemiptera</div><div class="value sm">${stats.totalHemi}</div><div class="note">${stats.totalAll !== stats.totalHemi ? `${stats.totalAll} coletas totais no sítio` : "vinculadas via siteDe()"}</div></div>
        <div class="metric-cell"><div class="label">Culturas vivas</div><div class="value sm">${stats.culturesIsolated}</div><div class="note">${stats.culturesActive ? `+ ${stats.culturesActive} em andamento` : "isoladas em BOD"}</div></div>
        <div class="metric-cell"><div class="label">GenBank / Genomas</div><div class="value sm">${stats.genbank} / ${stats.genomes}</div><div class="note">acessos GenBank · genomas</div></div>
      </div>
      <div class="tag-row"><span class="coords">Subordens (Hemiptera):</span>${subParts}</div>
      ${stats.totalAll > 0 ? `<div class="tag-row"><span class="coords">Estratégia de busca:</span><span class="tag-chip">Superfície: <b>${stats.surface}</b></span><span class="tag-chip ${stats.subterranean === 0 ? "gap" : ""}">${stats.subterranean === 0 ? `${icon("alert", { size: 12 })} 0 subterrânea (Cicadidae)` : `Solo/subterrâneo: <b>${stats.subterranean}</b>`}</span>${stats.emergent ? `<span class="tag-chip">Emergente/teneral: <b>${stats.emergent}</b></span>` : ""}${stats.surveyUnset ? `<span class="tag-chip">Sem modo: <b>${stats.surveyUnset}</b></span>` : ""}</div>` : ""}
      ${tripsHtml}
    </section>
  `;

  const footerHTML = `
    <button type="button" class="btn ghost sm left" data-site-pdf title="Baixar dossiê de campo imprimível/offline em PDF">${icon("fileText", { size: 14 })} PDF Dossiê</button>
    <button type="button" class="btn ghost sm" data-site-view-coll ${stats.totalAll ? "" : "disabled"}>Ver coletas${stats.totalAll ? ` (${stats.totalAll})` : ""}</button>
    <button type="button" class="btn ghost sm" data-site-edit>Editar</button>
    <button type="button" class="btn primary sm" data-site-plan-trip>+ Expedição</button>`;

  return {
    eyebrow,
    title: site.name || "Sítio de campo",
    subtitleHTML,
    bodyHTML,
    footerHTML,
    rc,
  };
}

function renderSiteDossierDrawer(site, year, { update = false, keepRateCardOpen = false } = {}) {
  ensureDossierDrawerStyles();
  const payload = buildSiteDossierDrawerPayload(site, year, { keepRateCardOpen });
  const ctx = update && dossierCtx?.mode === "site" && dossierCtx.id === site.id
    ? dossierCtx
    : { mode: "site", id: site.id, year };
  ctx.year = year;
  dossierCtx = ctx;

  const opts = {
    eyebrow: payload.eyebrow,
    title: payload.title,
    subtitleHTML: payload.subtitleHTML,
    bodyHTML: payload.bodyHTML,
    footerHTML: payload.footerHTML,
    onMount: () => {
      bindDossierDrawerEvents();
      updateRateCardPreview(payload.rc);
    },
    onClose: () => {
      if (dossierCtx === ctx) dossierCtx = null;
    },
  };

  if (update && isDrawerOpen()) {
    return updateDrawer(opts);
  }
  return openDrawer({ ...opts, wide: false });
}

export function openSiteDossier(siteId) {
  const site = typeof siteId === "string" ? siteById(siteId) : siteId;
  if (!site) { toast("Sítio não encontrado."); return; }
  const nowY = new Date().getFullYear();
  const year = Math.min(2030, Math.max(2026, nowY));
  return renderSiteDossierDrawer(site, year, { update: false });
}

/* ================= 2. openSiteEditor(siteOrDraft, opts?) ================= */

function contactsToText(contacts) {
  if (!Array.isArray(contacts) || !contacts.length) return "";
  return contacts.map(c => [c?.name || "", c?.role || "", c?.info || ""].map(x => String(x).trim()).join(" | ")).join("\n");
}

function textToContacts(text) {
  return String(text || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
    const parts = line.split("|").map(p => p.trim());
    if (parts.length >= 3) return { name: parts[0], role: parts[1], info: parts.slice(2).join(" | ") };
    if (parts.length === 2) return { name: parts[0], role: "", info: parts[1] };
    return { name: parts[0], role: "", info: "" };
  });
}

export function openSiteEditor(siteOrDraft = null, opts = {}) {
  const existing = typeof siteOrDraft === "string"
    ? siteById(siteOrDraft)
    : (siteOrDraft?.id ? siteById(siteOrDraft.id) : null);
  const draft = existing || (siteOrDraft && typeof siteOrDraft === "object" ? siteOrDraft : {});
  const oldName = existing?.name || "";
  const rc = draft.rateCard || {};
  const monthOpts = MONTHS_PT.map((m, i) => [String(i + 1), m]);

  const wetInit = (Array.isArray(draft.wetMonths) && draft.wetMonths.length ? draft.wetMonths : DEFAULT_WET_MONTHS).map(String);
  const blkInit = (Array.isArray(draft.blockedMonths) ? draft.blockedMonths : []).map(String);

  const fields = [
    { key: "name", label: "Nome do sítio / localidade (ex.: Reserva Ducke)", required: true },
    { key: "buscar", label: "Buscar coordenada pelo nome (OpenStreetMap)", type: "button", status: true },
    { key: "aliases", label: "Outros nomes (separados por vírgula — para ligar coletas pelo texto)" },
    { key: "lat", label: "Latitude", half: true, inputmode: "decimal" },
    { key: "lon", label: "Longitude", half: true, inputmode: "decimal" },
    { key: "gps", label: "Usar o GPS do aparelho", type: "button", status: true },
    { key: "radius", label: "Raio da localidade (km)", half: true, inputmode: "decimal", default: String(SITE_RAIO_PADRAO) },
    { key: "stage", label: "Estágio no pipeline", type: "select", half: true, options: SITE_STAGES.map(s => [s.id, s.label]) },
    { key: "jurisdiction", label: "Jurisdição (carrega roteiro de licenças)", type: "select", half: true, options: [["", "— Não definida —"], ...JURISDICTIONS.map(j => [j.id, j.shortLabel])] },
    { key: "biogeog", label: "Interflúvio biogeográfico", type: "select", half: true, options: [["", "— Não definido —"], ...BIOGEOG_INTERFLUVES.map(b => [b.id, b.shortLabel])] },
    { key: "stateCountry", label: "Estado / País (ex.: AM, Brasil)", half: true },
    { key: "travelTime", label: "Tempo de deslocamento", half: true },
    { key: "habitats", label: "Habitats presentes", type: "checks", options: HABITATS.map(h => [h.id, h.shortLabel, h.priorityGap ? "lacuna prioritária" : ""]) },
    { key: "accessModes", label: "Modos de acesso", type: "checks", options: ACCESS_MODES.map(a => [a.id, a.shortLabel]) },
    { key: "highValueNote", label: "Alvo científico / relevância para a tese (localidade-tipo, Cicadidae, etc.)" },
    { key: "accessNotes", label: "Notas de acesso, hidrologia e estradas", type: "textarea" },

    // Mais campos: sazonalidade, contatos, tabela de custos e notas gerais
    { key: "wetMonths", label: "Meses de estação chuvosa (frutificação favorável)", type: "checks", options: monthOpts, more: true },
    { key: "blockedMonths", label: "Meses bloqueados (cheia severa / ramal intransitável)", type: "checks", options: monthOpts, more: true },
    { key: "contactsText", label: "Contatos (1 por linha: Nome | Papel | E-mail / telefone / obs.)", type: "textarea", more: true },
    { key: "defaultGrant", label: "Fonte de fomento padrão", type: "select", options: grantSourceOptions(), more: true },
    { key: "rc_groundPerTrip", label: "Combustível / carro (R$/viagem)", half: true, inputmode: "decimal", more: true },
    { key: "rc_groundPerDay", label: "Aluguel 4x4 (R$/dia)", half: true, inputmode: "decimal", more: true },
    { key: "rc_boatPerTrip", label: "Barco / traslado fluvial (R$/viagem)", half: true, inputmode: "decimal", more: true },
    { key: "rc_boatPerDay", label: "Voadeira + 2T (R$/dia)", half: true, inputmode: "decimal", more: true },
    { key: "rc_airPerPerson", label: "Aéreo (R$/pessoa)", half: true, inputmode: "decimal", more: true },
    { key: "rc_guidePerDay", label: "Parabotânico / mateiro (R$/dia)", half: true, inputmode: "decimal", more: true },
    { key: "rc_foodPerPersonDay", label: "Alimentação (R$/pess·dia)", half: true, inputmode: "decimal", more: true },
    { key: "rc_lodgingPerPersonDay", label: "Alojamento / base (R$/pess·noite)", half: true, inputmode: "decimal", more: true },
    { key: "rc_consumablesPerTrip", label: "Consumíveis kit base (R$/viagem)", half: true, inputmode: "decimal", more: true },
    { key: "rc_consumablesPerDay", label: "Consumíveis diários (R$/dia)", half: true, inputmode: "decimal", more: true },
    { key: "rc_feesPerTrip", label: "Taxas / manutenção (R$/viagem)", half: true, inputmode: "decimal", more: true },
    { key: "rc_contingencyPct", label: "Contingência (%)", half: true, inputmode: "decimal", more: true },
    { key: "notes", label: "Notas gerais", type: "textarea", more: true },
  ];

  const values = {
    name: draft.name || "",
    aliases: draft.aliases || "",
    lat: draft.lat ?? "",
    lon: draft.lon ?? "",
    radius: draft.radius ?? String(SITE_RAIO_PADRAO),
    stage: draft.stage || (draft.plan === "planejada" ? "licenca_pedida" : "mapeando"),
    jurisdiction: draft.jurisdiction || "",
    biogeog: draft.biogeog || "",
    stateCountry: draft.stateCountry || "",
    travelTime: draft.travelTime || "",
    habitats: Array.isArray(draft.habitats) ? draft.habitats : [],
    accessModes: Array.isArray(draft.accessModes) ? draft.accessModes : [],
    highValueNote: draft.highValueNote || "",
    accessNotes: draft.accessNotes || "",
    wetMonths: wetInit,
    blockedMonths: blkInit,
    contactsText: contactsToText(draft.contacts),
    defaultGrant: draft.defaultGrant || "",
    rc_groundPerTrip: rc.groundPerTrip ?? "",
    rc_groundPerDay: rc.groundPerDay ?? "",
    rc_boatPerTrip: rc.boatPerTrip ?? "",
    rc_boatPerDay: rc.boatPerDay ?? "",
    rc_airPerPerson: rc.airPerPerson ?? "",
    rc_guidePerDay: rc.guidePerDay ?? "",
    rc_foodPerPersonDay: rc.foodPerPersonDay ?? "",
    rc_lodgingPerPersonDay: rc.lodgingPerPersonDay ?? "",
    rc_consumablesPerTrip: rc.consumablesPerTrip ?? "",
    rc_consumablesPerDay: rc.consumablesPerDay ?? "",
    rc_feesPerTrip: rc.feesPerTrip ?? "",
    rc_contingencyPct: rc.contingencyPct !== undefined ? String(Math.round(rc.contingencyPct * 100)) : "10",
    notes: draft.notes || "",
  };

  openModal({
    title: existing ? "Editar sítio de campo" : (draft.stage === "candidato" ? "Novo sítio candidato (lacuna)" : "Novo sítio de campo"),
    fields,
    values,
    dirtyLists: ["sites", "collections"],
    saveViews: ["trip", "mapa", "coll", "dash"],
    onOpen: wrap => {
      ["wetMonths", "blockedMonths"].forEach(k => {
        const box = wrap.querySelector(`input[name="${k}"]`)?.closest(".checks");
        if (box) box.classList.add("checks-months");
      });
      const buscarBtn = wrap.querySelector('[data-action="buscar"]');
      if (buscarBtn) {
        buscarBtn.style.whiteSpace = "normal";
        buscarBtn.style.textAlign = "left";
        buscarBtn.insertAdjacentHTML("afterbegin", icon("search", { size: 13 }) + " ");
      }
      const gpsBtn = wrap.querySelector('[data-action="gps"]');
      if (gpsBtn) {
        gpsBtn.style.whiteSpace = "normal";
        gpsBtn.style.textAlign = "left";
        gpsBtn.insertAdjacentHTML("afterbegin", icon("crosshair", { size: 13 }) + " ");
      }
    },
    onAction: act => {
      if (act === "buscar") buscarCoordenadaNominatim();
      else if (act === "gps") capturarGPS();
    },
    onSave: d => {
      const name = String(d.name || "").trim();
      if (!name) { toast("Preencha o nome do sítio."); return false; }

      const numOrZero = v => {
        const n = parseNum(v);
        return Number.isFinite(n) && n >= 0 ? n : 0;
      };
      const contRaw = parseNum(d.rc_contingencyPct);
      const nextRc = {
        ...rc,
        groundPerTrip: numOrZero(d.rc_groundPerTrip),
        groundPerDay: numOrZero(d.rc_groundPerDay),
        boatPerTrip: numOrZero(d.rc_boatPerTrip),
        boatPerDay: numOrZero(d.rc_boatPerDay),
        airPerPerson: numOrZero(d.rc_airPerPerson),
        guidePerDay: numOrZero(d.rc_guidePerDay),
        foodPerPersonDay: numOrZero(d.rc_foodPerPersonDay),
        lodgingPerPersonDay: numOrZero(d.rc_lodgingPerPersonDay),
        consumablesPerTrip: numOrZero(d.rc_consumablesPerTrip),
        consumablesPerDay: numOrZero(d.rc_consumablesPerDay),
        feesPerTrip: numOrZero(d.rc_feesPerTrip),
        contingencyPct: Number.isFinite(contRaw) ? Math.max(0, Math.min(1, contRaw / 100)) : 0.10,
      };
      const hasAnyRate = [
        nextRc.groundPerTrip, nextRc.groundPerDay, nextRc.boatPerTrip, nextRc.boatPerDay,
        nextRc.airPerPerson, nextRc.guidePerDay, nextRc.foodPerPersonDay, nextRc.lodgingPerPersonDay,
        nextRc.consumablesPerTrip, nextRc.consumablesPerDay, nextRc.feesPerTrip,
      ].some(x => x > 0);

      const stage = d.stage || "mapeando";
      const stageMeta = SITE_STAGES.find(s => s.id === stage);
      const wetMonths = (Array.isArray(d.wetMonths) ? d.wetMonths : []).map(Number).filter(n => n >= 1 && n <= 12);
      const blockedMonths = (Array.isArray(d.blockedMonths) ? d.blockedMonths : []).map(Number).filter(n => n >= 1 && n <= 12);

      const payload = {
        name,
        aliases: String(d.aliases || "").trim(),
        lat: normCell({ norm: "coord" }, d.lat),
        lon: normCell({ norm: "coord" }, d.lon),
        radius: String(Math.max(0.1, parseNum(d.radius) || SITE_RAIO_PADRAO)),
        stage,
        plan: stageMeta?.countsAsPlanned ? "planejada" : "",
        jurisdiction: d.jurisdiction || "",
        biogeog: d.biogeog || "",
        stateCountry: String(d.stateCountry || "").trim(),
        travelTime: String(d.travelTime || "").trim(),
        habitats: Array.isArray(d.habitats) ? d.habitats : [],
        accessModes: Array.isArray(d.accessModes) ? d.accessModes : [],
        highValueNote: String(d.highValueNote || "").trim(),
        accessNotes: String(d.accessNotes || "").trim(),
        wetMonths: wetMonths.length ? wetMonths : DEFAULT_WET_MONTHS,
        blockedMonths,
        contacts: textToContacts(d.contactsText),
        defaultGrant: d.defaultGrant || "",
        rateCard: hasAnyRate ? nextRc : (existing?.rateCard || {}),
        notes: String(d.notes || "").trim(),
      };

      let saved;
      if (existing) {
        Object.assign(existing, payload);
        saved = existing;
        if (oldName && normTxt(oldName) !== normTxt(name)) {
          (state.collections || []).forEach(c => {
            if (c.siteId === existing.id || normTxt(c.site) === normTxt(oldName)) {
              c.site = name;
            }
          });
        }
      } else {
        saved = { id: uid(), ...payload };
        state.sites.push(saved);
      }

      if (typeof opts.onAfterSave === "function") {
        setTimeout(() => opts.onAfterSave(saved), 0);
      } else {
        setTimeout(() => refreshActiveDossierDrawer("site", saved.id), 0);
      }
    },
    onDelete: existing ? () => {
      state.sites = state.sites.filter(x => x.id !== existing.id);
      (state.collections || []).forEach(c => {
        if (c.siteId === existing.id || normTxt(c.site) === normTxt(existing.name)) {
          c.site = "";
          if (c.siteId === existing.id) c.siteId = "";
        }
      });
      (state.trips || []).forEach(t => {
        if (Array.isArray(t.siteIds)) t.siteIds = t.siteIds.filter(id => id !== existing.id);
      });
      (state.permits || []).forEach(p => {
        if (Array.isArray(p.siteIds)) p.siteIds = p.siteIds.filter(id => id !== existing.id);
      });
      if (typeof opts.onAfterDelete === "function") {
        setTimeout(() => opts.onAfterDelete(), 0);
      } else {
        setTimeout(() => refreshActiveDossierDrawer("site", existing.id, { deleted: true }), 0);
      }
    } : null,
  });
}

/* ================= 3. openPermitEditor(permit?, defaults?) ================= */

export function openPermitEditor(permit = null, defaults = {}) {
  const existing = typeof permit === "string"
    ? (state.permits || []).find(p => p.id === permit)
    : (permit?.id ? (state.permits || []).find(p => p.id === permit.id) : null);
  const init = existing || (permit && typeof permit === "object" ? permit : {}) || {};
  const merged = { ...defaults, ...init };

  const siteOpts = [...(state.sites || [])]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(s => [s.id, s.name, s.stateCountry || ""]);

  const fields = [
    { key: "title", label: "Título da autorização / licença", required: true },
    { key: "type", label: "Tipo", type: "select", half: true, options: PERMIT_TYPES },
    { key: "status", label: "Status", type: "select", half: true, options: PERMIT_STATUSES.map(s => [s.id, s.label]) },
    { key: "agency", label: "Órgão / instituição", half: true },
    { key: "protocolNo", label: "Nº do protocolo / licença", half: true },
    { key: "leadDays", label: "Antecedência para pedir (dias)", type: "number", half: true, default: "30" },
    { key: "requestedAt", label: "Data da solicitação", type: "date", half: true },
    { key: "validFrom", label: "Vigência — início", type: "date", half: true },
    { key: "validTo", label: "Vigência — validade (fim)", type: "date", half: true },
    { key: "reportDue", label: "Prazo do relatório pós-campo", type: "date", half: true },
    { key: "reportDone", label: "Relatório pós-campo", type: "select", half: true, options: [["nao", "Pendente"], ["sim", "Entregue ✓"]] },
    {
      key: "allBrazil",
      label: "Abrangência guarda-chuva",
      type: "select",
      options: [
        ["nao", "Apenas sítios selecionados abaixo"],
        ["sim", "Brasil inteiro (guarda-chuva — ex.: SISBIO / SisGen)"],
      ],
    },
    {
      key: "siteIds",
      label: "Sítios cobertos por esta licença",
      type: "checks",
      options: siteOpts,
      vazio: "Nenhum sítio cadastrado ainda.",
    },
    { key: "contactName", label: "Contato (nome / setor)", half: true, more: true },
    { key: "contactEmail", label: "E-mail / telefone do contato", half: true, more: true },
    { key: "portalUrl", label: "Link do portal oficial (https://...)", more: true },
    { key: "docLink", label: "Link do PDF / comprovante no Drive (https://...)", more: true },
    { key: "notes", label: "Notas, exigências e observações", type: "textarea" },
  ];

  const values = {
    title: merged.title || "",
    type: merged.type || "sisbio",
    status: merged.status || "nao_iniciada",
    agency: merged.agency || "",
    protocolNo: merged.protocolNo || "",
    leadDays: merged.leadDays !== undefined && merged.leadDays !== "" ? String(merged.leadDays) : "30",
    requestedAt: merged.requestedAt || "",
    validFrom: merged.validFrom || "",
    validTo: merged.validTo || "",
    reportDue: merged.reportDue || "",
    reportDone: merged.reportDone ? "sim" : "nao",
    allBrazil: merged.allBrazil ? "sim" : "nao",
    siteIds: Array.isArray(merged.siteIds) ? merged.siteIds : [],
    contactName: merged.contactName || "",
    contactEmail: merged.contactEmail || "",
    portalUrl: merged.portalUrl || "",
    docLink: merged.docLink || "",
    notes: merged.notes || "",
  };

  openModal({
    title: existing ? "Editar licença / autorização" : "Nova licença / autorização",
    fields,
    values,
    dirtyLists: ["permits"],
    saveViews: ["trip", "dash", "mapa"],
    onSave: d => {
      const title = String(d.title || "").trim();
      if (!title) { toast("Preencha o título da licença."); return false; }
      const portalUrl = String(d.portalUrl || "").trim();
      const docLink = String(d.docLink || "").trim();
      if (portalUrl && !isSafeHttpUrl(portalUrl)) {
        toast("Link do portal deve começar com https:// ou http://.");
        return false;
      }
      if (docLink && !isSafeHttpUrl(docLink)) {
        toast("Link do PDF no Drive deve começar com https:// ou http://.");
        return false;
      }
      const payload = {
        title,
        type: d.type || "outro",
        agency: String(d.agency || "").trim(),
        protocolNo: String(d.protocolNo || "").trim(),
        status: d.status || "nao_iniciada",
        contactName: String(d.contactName || "").trim(),
        contactEmail: String(d.contactEmail || "").trim(),
        portalUrl,
        leadDays: Math.max(0, Math.round(Number(d.leadDays) || 0)),
        requestedAt: d.requestedAt || "",
        validFrom: d.validFrom || "",
        validTo: d.validTo || "",
        reportDue: d.reportDue || "",
        reportDone: d.reportDone === "sim",
        allBrazil: d.allBrazil === "sim",
        siteIds: Array.isArray(d.siteIds) ? d.siteIds : [],
        docLink,
        notes: String(d.notes || "").trim(),
      };
      if (existing) {
        Object.assign(existing, payload);
      } else {
        state.permits.push({
          id: uid(),
          jurisdiction: defaults.jurisdiction || "",
          ...payload,
        });
      }
      if (typeof defaults._onAfterSave === "function") {
        setTimeout(() => defaults._onAfterSave(), 0);
      } else {
        setTimeout(() => refreshActiveDossierDrawer("permit", existing?.id || ""), 0);
      }
    },
    onDelete: existing ? () => {
      state.permits = state.permits.filter(p => p.id !== existing.id);
      (state.trips || []).forEach(t => {
        if (Array.isArray(t.permitIds)) t.permitIds = t.permitIds.filter(id => id !== existing.id);
      });
      if (typeof defaults._onAfterSave === "function") {
        setTimeout(() => defaults._onAfterSave(), 0);
      } else {
        setTimeout(() => refreshActiveDossierDrawer("permit", existing.id, { deleted: true }), 0);
      }
    } : null,
  });
}

/* ================= 4. openTripEditor(trip?, defaults?) ================= */

export function openTripEditor(trip = null, defaults = {}) {
  const existing = typeof trip === "string"
    ? (state.trips || []).find(t => t.id === trip)
    : (trip?.id ? (state.trips || []).find(t => t.id === trip.id) : null);
  const merged = existing ? { ...existing, siteIds: sitesDaViagem(existing).ids } : {
    type: "campo",
    status: "planejada",
    days: 4,
    teamSize: 2,
    budgetBucket: "campo",
    siteIds: [],
    permitIds: [],
    ...defaults,
  };

  let shouldSeedFromRateCard = false;

  const siteOpts = [...(state.sites || [])]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(s => {
      const st = SITE_STAGES.find(x => x.id === effectiveSiteStage(s));
      return [s.id, s.name, st ? st.label : ""];
    });

  const permitOpts = [...(state.permits || [])]
    .sort((a, b) => a.title.localeCompare(b.title))
    .map(p => {
      const st = PERMIT_STATUSES.find(x => x.id === p.status);
      return [p.id, p.title, [st?.label, p.allBrazil ? "Brasil" : ""].filter(Boolean).join(" · ")];
    });

  const fields = [
    { key: "title", label: "Título da expedição / viagem", required: true },
    { key: "type", label: "Tipo", type: "select", half: true, options: Object.entries(TRIP_TYPES) },
    { key: "status", label: "Status", type: "select", half: true, options: Object.entries(TRIP_STATUS).map(([k, v]) => [k, v[1]]) },
    { key: "location", label: "Local / destino" },
    { key: "start", label: "Início", type: "date", half: true },
    { key: "end", label: "Fim (opcional)", type: "date", half: true },
    { key: "days", label: "Duração (dias)", type: "number", half: true, default: "4" },
    { key: "teamSize", label: "Equipe (pessoas)", type: "number", half: true, default: "2" },
    { key: "budgetBucket", label: "Rubrica do orçamento", type: "select", half: true, options: PROPOSAL_BUCKETS.map(b => [b.id, `${b.label} (US$ ${b.usd.toLocaleString("pt-BR")})`]) },
    { key: "grantId", label: "Fonte / Grant principal", type: "select", half: true, options: grantSourceOptions() },
    {
      key: "siteIds",
      label: "Sítios vinculados (campo)",
      type: "checks",
      options: siteOpts,
      vazio: "Nenhum sítio cadastrado — crie em Locais & Dossiês ou no Mapa.",
    },
    {
      key: "seedBudget",
      label: "Gerar orçamento do sítio ao salvar",
      type: "button",
      status: true,
    },
    {
      key: "permitIds",
      label: "Licenças vinculadas",
      type: "checks",
      options: permitOpts,
      vazio: "Nenhuma licença cadastrada ainda — crie na sub-aba Licenças.",
      more: true,
    },
    { key: "notes", label: "Notas / logística / alvos", type: "textarea" },
  ];

  const values = {
    title: merged.title || "",
    type: merged.type || "campo",
    status: merged.status || "planejada",
    location: merged.location || "",
    start: merged.start || "",
    end: merged.end || "",
    days: merged.days ? String(merged.days) : (calcTripDays(merged.start, merged.end) ? String(calcTripDays(merged.start, merged.end)) : "4"),
    teamSize: merged.teamSize ? String(merged.teamSize) : "2",
    budgetBucket: merged.budgetBucket || inferTripBucket(merged),
    grantId: merged.grantId || "",
    siteIds: Array.isArray(merged.siteIds) ? merged.siteIds : [],
    permitIds: Array.isArray(merged.permitIds) ? merged.permitIds : [],
    notes: merged.notes || "",
  };

  openModal({
    title: existing ? "Editar expedição / viagem" : "Nova expedição / viagem",
    fields,
    values,
    dirtyLists: ["trips"],
    saveViews: ["trip", "dash", "mapa", "fund"],
    onOpen: wrap => {
      const seedBtn = wrap.querySelector('[data-action="seedBudget"]');
      if (seedBtn) {
        seedBtn.style.whiteSpace = "normal";
        seedBtn.style.textAlign = "left";
        seedBtn.insertAdjacentHTML("afterbegin", icon("spark", { size: 13 }) + " ");
      }
    },
    onAction: act => {
      if (act !== "seedBudget") return;
      const checkedSites = [...document.querySelectorAll('#modal-fields input[name="siteIds"]:checked')].map(i => i.value);
      const siteWithRc = checkedSites.map(siteById).find(s => s && s.rateCard && Object.values(s.rateCard).some(v => typeof v === "number" && v > 0));
      const st = $('#modal-fields [data-status="seedBudget"]');
      if (!siteWithRc) {
        if (st) st.textContent = "marque um sítio com tabela de custos primeiro";
        return;
      }
      const dVal = Math.max(1, Number($("#modal-fields [name=days]")?.value) || siteWithRc.rateCard.defaultDays || 4);
      const tVal = Math.max(1, Number($("#modal-fields [name=teamSize]")?.value) || siteWithRc.rateCard.defaultTeam || 2);
      const preview = buildBudgetFromRateCard(siteWithRc.rateCard, dVal, tVal);
      const total = preview.reduce((s, it) => s + it.plannedBrl, 0);
      shouldSeedFromRateCard = true;
      if (st) st.textContent = `✓ ${preview.length} itens de ${siteWithRc.name} (~${fmtBrl(total)}) serão gerados ao salvar`;
    },
    onSave: d => {
      const title = String(d.title || "").trim();
      if (!title) { toast("Preencha o título da expedição."); return false; }
      const computedDays = Number(d.days) || calcTripDays(d.start, d.end) || 1;
      const teamSize = Math.max(1, Math.round(Number(d.teamSize) || 1));
      const siteIds = Array.isArray(d.siteIds) ? d.siteIds : [];
      const permitIds = Array.isArray(d.permitIds) ? d.permitIds : [];
      const bucket = d.budgetBucket || inferTripBucket({ type: d.type, title, location: d.location });

      let budgetItems = existing && Array.isArray(existing.budgetItems) ? existing.budgetItems : [];
      if (shouldSeedFromRateCard) {
        const siteWithRc = siteIds.map(siteById).find(s => s && s.rateCard);
        if (siteWithRc) {
          const raw = buildBudgetFromRateCard(siteWithRc.rateCard, computedDays, teamSize, d.grantId || siteWithRc.defaultGrant || "");
          budgetItems = normalizeRateCardBudgetItems(raw, bucket);
        }
      }

      const payload = {
        title,
        type: d.type || "campo",
        status: d.status || "planejada",
        location: String(d.location || "").trim(),
        start: d.start || "",
        end: d.end || "",
        days: computedDays,
        teamSize,
        budgetBucket: bucket,
        grantId: d.grantId || "",
        siteIds,
        permitIds,
        budgetItems,
        notes: String(d.notes || "").trim(),
      };

      let savedTripId = existing?.id || "";
      if (existing) {
        Object.assign(existing, payload, state.sites.length ? { siteIdsManual: true } : {});
      } else {
        savedTripId = uid();
        state.trips.push({
          id: savedTripId,
          sisbio: false,
          sisgen: false,
          checklistDone: [],
          checklistExtra: [],
          ...payload,
          ...(siteIds.length ? { siteIdsManual: true } : {}),
        });
      }

      if (typeof defaults._onAfterSave === "function") {
        setTimeout(() => defaults._onAfterSave(), 0);
      } else {
        setTimeout(() => refreshActiveDossierDrawer("trip", savedTripId), 0);
      }
    },
    onDelete: existing ? () => {
      state.trips = state.trips.filter(t => t.id !== existing.id);
      if (typeof defaults._onAfterDelete === "function") {
        setTimeout(() => defaults._onAfterDelete(), 0);
      } else {
        setTimeout(() => refreshActiveDossierDrawer("trip", existing.id, { deleted: true }), 0);
      }
    } : null,
  });
}

/* ================= 5. openTripPlanner(tripId, initialTab?) ================= */

function handleBudgetInputChange(trip, target, shouldSave) {
  const tr = target.closest("[data-bi-idx]");
  if (!tr) return;
  const idx = Number(tr.dataset.biIdx);
  const field = target.dataset.biField;
  if (!Array.isArray(trip.budgetItems) || !trip.budgetItems[idx] || !field) return;
  const it = trip.budgetItems[idx];
  const usdBrl = getUsdBrl();

  if (field === "qty") {
    const v = parseNum(target.value);
    it.qty = Number.isFinite(v) && v >= 0 ? v : 0;
  } else if (field === "unitCost") {
    const v = parseNum(target.value);
    it.unitCost = Number.isFinite(v) && v >= 0 ? v : 0;
  } else if (field === "item") {
    it.item = target.value;
    it.label = target.value;
  } else if (field === "fundingSource") {
    it.fundingSource = target.value;
    it.grantId = target.value;
  } else {
    it[field] = target.value;
  }

  const cur = it.currency === "USD" ? "USD" : "BRL";
  it.currency = cur;
  it.unitBrl = cur === "USD" ? (Number(it.unitCost) || 0) * usdBrl : (Number(it.unitCost) || 0);
  it.plannedBrl = Math.round((Number(it.qty) || 0) * it.unitBrl);
  if (!it.bucket) it.bucket = inferTripBucket(trip);

  const totalCell = tr.querySelector("[data-bi-total]");
  if (totalCell) {
    const b = budgetItemToBrl(it, usdBrl);
    const u = budgetItemToUsd(it, usdBrl);
    totalCell.innerHTML = `${fmtBrl(b)}<div class="coords">${fmtUsd(u)}</div>`;
  }
  updatePlannerBudgetSummary(trip);

  const tabBtn = $('#side-peek [data-planner-tab="orcamento"]');
  if (tabBtn) {
    tabBtn.textContent = `Orçamento Planejado (${fmtBrl(tripPlannedBrl(trip, usdBrl))})`;
  }

  if (shouldSave) {
    save({ dirtyLists: ["trips"], views: ["campo", "trip", "recursos", "fund", "hoje", "dash"] });
    markDirty(["campo", "trip", "recursos", "fund", "hoje", "dash"]);
    renderDirty();
    refreshDynamicIsland();
  }
}

function updatePlannerBudgetSummary(trip) {
  const el = $("#planner-budget-summary");
  if (!el) return;
  const usdBrl = getUsdBrl();
  const items = Array.isArray(trip.budgetItems) ? trip.budgetItems : [];
  const totalBrl = items.reduce((s, it) => s + budgetItemToBrl(it, usdBrl), 0);
  const totalUsd = totalBrl / usdBrl;
  const bucketObj = PROPOSAL_BUCKETS.find(b => b.id === inferTripBucket(trip));

  // Breakdown por fonte
  const bySrc = new Map();
  items.forEach(it => {
    const key = grantSourceLabel(it.fundingSource || it.grantId) || "A definir";
    bySrc.set(key, (bySrc.get(key) || 0) + budgetItemToBrl(it, usdBrl));
  });
  const srcPills = [...bySrc.entries()]
    .map(([k, v]) => `<span class="tag-chip"><b>${esc(k)}</b>: ${fmtBrl(v)}</span>`).join("");

  el.innerHTML = `
    <div class="metric-strip cols-3 planner-summary">
      <div class="metric-cell"><div class="label">Orçamento planejado (R$)</div><div class="value sm">${fmtBrl(totalBrl)}</div><div class="note">${items.length} ${items.length === 1 ? "item" : "itens"} · cotação ${usdBrl.toFixed(2).replace(".", ",")}</div></div>
      <div class="metric-cell"><div class="label">Equivalente (US$)</div><div class="value sm">${fmtUsd(totalUsd)}</div><div class="note">${bucketObj ? `Rubrica: ${esc(bucketObj.label)}` : "Estimativa de planejamento"}</div></div>
      <div class="metric-cell"><div class="label">Por pessoa / dia</div><div class="value sm">${fmtBrl(totalBrl / Math.max(1, (Number(trip.days) || 1) * (Number(trip.teamSize) || 1)))}</div><div class="note">${Number(trip.days) || 1}d · ${Number(trip.teamSize) || 1} pessoa(s)</div></div>
    </div>
    ${srcPills ? `<div class="tag-row" style="margin-top:8px;"><span class="coords">Por fonte:</span>${srcPills}</div>` : ""}`;
}

function buildTripPlannerDrawerPayload(trip, activeTab) {
  const usdBrl = getUsdBrl();
  const [stCls, stLbl] = TRIP_STATUS[trip.status] || ["", trip.status];
  const plannedBrl = tripPlannedBrl(trip, usdBrl);
  const tripExps = expensesForTrip(trip.id).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const actualBrl = tripExps.reduce((s, e) => s + expenseToBrl(e, usdBrl), 0);
  const chk = tripChecklistProgress(trip);
  const bucketObj = PROPOSAL_BUCKETS.find(b => b.id === inferTripBucket(trip));
  const linkedSitesWithRc = sitesDaViagem(trip).ids.map(siteById).filter(s => s && s.rateCard && Object.values(s.rateCard).some(v => typeof v === "number" && v > 0));
  const typeLabel = TRIP_TYPES[trip.type] || trip.type || "Expedição";

  const eyebrow = `Planejamento · ${typeLabel}`;
  const titleHTML = `<span class="dossier-drawer-title">${tripTypeIcon(trip.type, { size: 17 })}<span>${esc(trip.title || "Expedição")}</span></span>`;
  const subtitleHTML = `<div class="dossier-drawer-sub">
    <span class="badge ${stCls}"><i></i>${esc(stLbl)}</span>
    ${bucketObj ? `<span class="tag-chip">${esc(bucketObj.label)}</span>` : ""}
    <span>${esc(trip.location || "Sem local")} · ${fmtDate(trip.start)}${trip.end ? " → " + fmtDate(trip.end) : ""}</span>
    <span class="coords">${Number(trip.days) || 1}d · ${Number(trip.teamSize) || 1} pess.</span>
  </div>`;

  const tabBar = `
    <div class="seg dossier-seg" role="tablist" aria-label="Abas do planejamento da expedição">
      <button type="button" role="tab" aria-selected="${activeTab === "orcamento" ? "true" : "false"}" data-planner-tab="orcamento" class="${activeTab === "orcamento" ? "active" : ""}">Orçamento Planejado (${fmtBrl(plannedBrl)})</button>
      <button type="button" role="tab" aria-selected="${activeTab === "gastos" ? "true" : "false"}" data-planner-tab="gastos" class="${activeTab === "gastos" ? "active" : ""}">Gastos Reais (${tripExps.length})</button>
      <button type="button" role="tab" aria-selected="${activeTab === "checklist" ? "true" : "false"}" data-planner-tab="checklist" class="${activeTab === "checklist" ? "active" : ""}">Checklist 3 Fases (${chk.done}/${chk.total})</button>
    </div>`;

  let bodyHtml = "";

  if (activeTab === "orcamento") {
    const items = Array.isArray(trip.budgetItems) ? trip.budgetItems : [];
    const srcOpts = grantSourceOptions();
    const catOpts = BUDGET_CATEGORIES;

    const rowsHtml = items.map((it, idx) => {
      const b = budgetItemToBrl(it, usdBrl);
      const u = budgetItemToUsd(it, usdBrl);
      const cur = it.currency === "USD" ? "USD" : "BRL";
      const srcVal = it.fundingSource || it.grantId || "";
      const hasSrc = srcOpts.some(o => o[0] === srcVal);
      const uCost = it.unitCost !== undefined && it.unitCost !== "" ? it.unitCost : (it.unitBrl ?? 0);
      return `<tr data-bi-idx="${idx}">
        <td style="min-width:138px;"><select data-bi-field="category">${catOpts.map(c => `<option value="${esc(c.id)}" ${c.id === it.category ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select></td>
        <td style="min-width:164px;"><input data-bi-field="item" value="${esc(it.item || it.label || "")}" placeholder="Descrição do item"></td>
        <td style="min-width:66px;"><input data-bi-field="qty" inputmode="decimal" value="${esc(it.qty ?? 1)}"></td>
        <td style="min-width:88px;"><input data-bi-field="unitCost" inputmode="decimal" value="${esc(uCost)}"></td>
        <td style="min-width:94px;"><select data-bi-field="currency"><option value="BRL" ${cur === "BRL" ? "selected" : ""}>BRL</option><option value="USD" ${cur === "USD" ? "selected" : ""}>USD</option></select></td>
        <td class="num" style="min-width:86px;" data-bi-total>${fmtBrl(b)}<div class="coords">${fmtUsd(u)}</div></td>
        <td style="min-width:144px;"><select data-bi-field="fundingSource">${(!hasSrc && srcVal ? `<option value="${esc(srcVal)}" selected>${esc(srcVal)}</option>` : "")}${srcOpts.map(o => `<option value="${esc(o[0])}" ${o[0] === srcVal ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select></td>
        <td style="min-width:124px;"><input data-bi-field="notes" value="${esc(it.notes || "")}" placeholder="Obs."></td>
        <td style="min-width:38px;"><button type="button" class="btn danger sm" data-planner-del-bi="${idx}" title="Remover item" aria-label="Remover item">${icon("x", { size: 12 })}</button></td>
      </tr>`;
    }).join("");

    bodyHtml = `
      <div class="hint" style="font-size:12.5px; color:var(--muted);">Estimativa de custos por item (fomento dos orientadores ou grant próprio).</div>
      <div id="planner-budget-summary"></div>
      <div class="tag-row" style="justify-content:space-between;">
        <div class="tag-row">
          <button type="button" class="btn primary sm" style="white-space:normal; text-align:left;" data-planner-seed-rc ${linkedSitesWithRc.length ? "" : "disabled"} title="${linkedSitesWithRc.length ? `Usar tabela de custos de ${linkedSitesWithRc[0].name}` : "Vincule um sítio com tabela de custos em Editar viagem"}">${icon("spark", { size: 13 })} Gerar custos do sítio</button>
          <button type="button" class="btn ghost sm" data-planner-add-bi>+ Adicionar item</button>
        </div>
      </div>
      ${items.length ? `<div class="tblwrap"><table class="budget-tbl">
        <thead><tr><th>Categoria</th><th>Item</th><th>Qtd</th><th>Unit.</th><th>Moeda</th><th class="num">Total</th><th>Fonte</th><th>Notas</th><th></th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table></div>` : `<div class="empty">Nenhum item no orçamento planejado ainda. Use “Gerar custos do sítio” ou “+ Adicionar item”.</div>`}`;
  } else if (activeTab === "gastos") {
    const pendReimbBrl = tripExps.filter(e => e.reimbursed === "pendente").reduce((s, e) => s + expenseToBrl(e, usdBrl), 0);
    const diffBrl = plannedBrl - actualBrl;
    const rows = tripExps.map(e => {
      const cat = BUDGET_CATEGORIES.find(c => c.id === e.category)?.label || e.category || "—";
      const b = expenseToBrl(e, usdBrl);
      const u = expenseToUsd(e, usdBrl);
      const rTone = e.reimbursed === "pendente" ? "b-warn" : (e.reimbursed === "reembolsado" || e.reimbursed === "prestado contas") ? "b-good" : "";
      const refHtml = isSafeHttpUrl(e.receiptRef)
        ? `<a href="${esc(e.receiptRef)}" target="_blank" rel="noopener">Abrir recibo ↗</a>`
        : esc(e.receiptRef || "—");
      return `<tr>
        <td class="coords">${fmtDate(e.date)}</td>
        <td><b>${esc(e.description)}</b><div class="coords">${esc(cat)}</div></td>
        <td>${esc(e.payer || "—")}${e.fundingSource ? `<div class="coords">${esc(e.fundingSource)}</div>` : ""}</td>
        <td class="coords">${refHtml}</td>
        <td><span class="badge ${rTone}"><i></i>${esc(e.reimbursed || "não aplicável")}</span></td>
        <td class="num"><b>${fmtBrl(b, 2)}</b><div class="coords">${fmtUsd(u, 2)}</div></td>
        <td class="num"><button type="button" class="btn ghost sm" data-planner-edit-exp="${esc(e.id)}">Editar</button></td>
      </tr>`;
    }).join("");

    const diffTone = pendReimbBrl > 0 ? " warn" : (actualBrl > 0 && diffBrl < 0 ? " crit" : "");
    bodyHtml = `
      <div class="hint" style="font-size:12.5px; color:var(--muted);">Opcional — registre despesas para reembolso ou prestação de contas.</div>
      <div class="metric-strip cols-3 planner-summary">
        <div class="metric-cell"><div class="label">Orçamento planejado</div><div class="value sm">${fmtBrl(plannedBrl)}</div><div class="note">${fmtUsd(plannedBrl / usdBrl)}</div></div>
        <div class="metric-cell"><div class="label">Gastos reais</div><div class="value sm">${fmtBrl(actualBrl, 2)}</div><div class="note">${tripExps.length} lançamento(s) · ${fmtUsd(actualBrl / usdBrl, 2)}</div></div>
        <div class="metric-cell${diffTone}"><div class="label">${pendReimbBrl > 0 ? "Pendente de reembolso" : "Diferença (plan. − real)"}</div><div class="value sm">${pendReimbBrl > 0 ? fmtBrl(pendReimbBrl, 2) : (actualBrl > 0 ? fmtBrl(diffBrl) : "—")}</div><div class="note">${pendReimbBrl > 0 ? "aguardando reembolso" : (actualBrl > 0 ? (diffBrl >= 0 ? "abaixo do planejado" : "acima do planejado") : "nenhum gasto lançado")}</div></div>
      </div>
      <div class="tag-row">
        <button type="button" class="btn primary sm" data-planner-add-exp>+ Registrar gasto real</button>
        <button type="button" class="btn ghost sm" data-planner-csv-exp ${tripExps.length ? "" : "disabled"}>Exportar prestação de contas (CSV)</button>
      </div>
      ${tripExps.length ? `<div class="tblwrap"><table class="tbl">
        <tr><th>Data</th><th>Descrição</th><th>Pagador / Fonte</th><th>NF / Recibo</th><th>Status</th><th class="num">Valor</th><th></th></tr>
        ${rows}
      </table></div>` : `<div class="empty">Nenhum gasto real lançado para esta expedição (totalmente opcional).</div>`}`;
  } else {
    const doneSet = new Set(Array.isArray(trip.checklistDone) ? trip.checklistDone : []);
    const extras = Array.isArray(trip.checklistExtra) ? trip.checklistExtra : [];
    const pct = chk.total ? Math.round((100 * chk.done) / chk.total) : 0;

    const phasesHtml = CHECKLIST_PHASES.map(ph => {
      const tplItems = FIELD_CHECKLIST_TEMPLATE.filter(i => i.phase === ph.id);
      const exItems = extras.filter(i => i.phase === ph.id);
      const phaseTotal = tplItems.length + exItems.length;
      const phaseDone = [...tplItems, ...exItems].filter(i => doneSet.has(i.id)).length;
      return `<div class="dossier-sec checklist-phase">
        <div class="checklist-phase-head">
          <h4>${esc(ph.label)} (${phaseDone}/${phaseTotal})</h4>
          <span class="hint">${esc(ph.subtitle)}</span>
        </div>
        ${tplItems.map(item => {
          const isDone = doneSet.has(item.id);
          return `<label class="checklist-item sk-check ${isDone ? "done is-checked" : ""}">
            <input class="sk-chk-native" type="checkbox" data-chk-id="${esc(item.id)}" ${isDone ? "checked" : ""}>
            <span class="sk-check-box" aria-hidden="true">${CHECK_SVG}</span>
            <span class="chk-txt"><span class="tag-chip" style="margin-right:6px;">${esc(item.tag)}</span><span class="sk-strike">${esc(item.text)}</span></span>
          </label>`;
        }).join("")}
        ${exItems.map(item => {
          const isDone = doneSet.has(item.id);
          return `<div class="checklist-item sk-check-row ${isDone ? "done is-checked" : ""}">
            <label class="sk-check ${isDone ? "is-checked" : ""}" style="flex:1; min-width:0; align-items:flex-start;">
              <input class="sk-chk-native" type="checkbox" data-chk-id="${esc(item.id)}" ${isDone ? "checked" : ""}>
              <span class="sk-check-box" aria-hidden="true">${CHECK_SVG}</span>
              <span class="chk-txt"><span class="tag-chip gap" style="margin-right:6px;">Extra</span><span class="sk-strike">${esc(item.text)}</span></span>
            </label>
            <button type="button" class="btn danger sm" data-planner-del-chk="${esc(item.id)}" title="Remover item personalizado" aria-label="Remover item">${icon("x", { size: 12 })}</button>
          </div>`;
        }).join("")}
      </div>`;
    }).join("");

    bodyHtml = `
      <div style="display:flex; align-items:center; gap:10px;">
        <div class="pbar" style="flex:1;"><i style="width:${pct}%"></i></div>
        <span class="coords"><b>${chk.done}/${chk.total}</b> (${pct}%)</span>
      </div>
      ${phasesHtml}
      <div class="checklist-add">
        <select id="planner-chk-phase">${CHECKLIST_PHASES.map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join("")}</select>
        <input id="planner-chk-text" placeholder="Adicionar item específico desta expedição (ex.: levar botas extra, gelo seco…)">
        <button type="button" class="btn ghost sm" data-planner-add-chk>+ Adicionar item</button>
      </div>`;
  }

  const footerHTML = `
    <button type="button" class="btn ghost sm left" data-planner-pdf title="Baixar dossiê de campo imprimível/offline em PDF">${icon("fileText", { size: 14 })} PDF Dossiê</button>
    <button type="button" class="btn ghost sm" data-planner-edit-trip>Editar viagem</button>
    <button type="button" class="btn primary sm" data-close-drawer>Fechar</button>`;

  return {
    eyebrow,
    titleHTML,
    subtitleHTML,
    bodyHTML: `${tabBar}${bodyHtml}`,
    footerHTML,
  };
}

function renderTripPlannerDrawer(trip, activeTab, { update = false } = {}) {
  ensureDossierDrawerStyles();
  const tab = ["orcamento", "gastos", "checklist"].includes(activeTab) ? activeTab : "orcamento";
  const payload = buildTripPlannerDrawerPayload(trip, tab);
  const ctx = update && dossierCtx?.mode === "trip" && dossierCtx.id === trip.id
    ? dossierCtx
    : { mode: "trip", id: trip.id, tab };
  ctx.tab = tab;
  dossierCtx = ctx;

  const opts = {
    eyebrow: payload.eyebrow,
    titleHTML: payload.titleHTML,
    subtitleHTML: payload.subtitleHTML,
    bodyHTML: payload.bodyHTML,
    footerHTML: payload.footerHTML,
    onMount: () => {
      bindDossierDrawerEvents();
      if (tab === "orcamento") updatePlannerBudgetSummary(trip);
    },
    onClose: () => {
      if (dossierCtx === ctx) dossierCtx = null;
    },
  };

  if (update && isDrawerOpen()) {
    return updateDrawer(opts);
  }
  return openDrawer({ ...opts, wide: true });
}

export function openTripPlanner(tripId, initialTab = "orcamento") {
  const trip = typeof tripId === "string"
    ? (state.trips || []).find(t => t.id === tripId)
    : tripId;
  if (!trip) { toast("Expedição não encontrada."); return; }
  return renderTripPlannerDrawer(trip, initialTab, { update: false });
}

/* ================= 6. openExpenseEditor(expense?, defaults?) ================= */

export function openExpenseEditor(expense = null, defaults = {}) {
  const existing = typeof expense === "string"
    ? (state.expenses || []).find(e => e.id === expense)
    : (expense?.id ? (state.expenses || []).find(e => e.id === expense.id) : null);
  const merged = existing ? { ...existing } : {
    date: hojeLocal(),
    currency: "BRL",
    bucket: "campo",
    category: "transporte_terrestre",
    payer: "Bolso próprio (reembolsar)",
    reimbursed: "não aplicável",
    ...defaults,
  };

  const tripOpts = [["", "— Sem expedição vinculada —"], ...[...(state.trips || [])]
    .sort((a, b) => (b.start || "").localeCompare(a.start || ""))
    .map(t => [t.id, `${t.title}${t.start ? ` (${fmtDate(t.start)})` : ""}`])];

  const fields = [
    { key: "date", label: "Data", type: "date", half: true, default: hojeLocal() },
    { key: "currency", label: "Moeda", type: "select", half: true, options: [["BRL", "R$ (BRL)"], ["USD", "US$ (USD)"]] },
    { key: "amount", label: "Valor", half: true, inputmode: "decimal", required: true },
    { key: "bucket", label: "Rubrica da proposta", type: "select", half: true, options: PROPOSAL_BUCKETS.map(b => [b.id, b.label]) },
    { key: "description", label: "Descrição (ex.: Combustível AM-010, Diária mateiro)", required: true },
    { key: "category", label: "Categoria", type: "select", half: true, options: BUDGET_CATEGORIES.map(c => [c.id, c.label]) },
    { key: "tripId", label: "Expedição vinculada (opcional)", type: "select", half: true, options: tripOpts },
    { key: "payer", label: "Pagador", type: "select", half: true, options: EXPENSE_PAYERS },
    { key: "grantId", label: "Fonte / Grant", type: "select", half: true, options: grantSourceOptions() },
    { key: "receiptRef", label: "NF / Recibo / Link Drive", half: true },
    { key: "reimbursed", label: "Status de reembolso / prestação", type: "select", half: true, options: REIMBURSE_STATUSES },
    { key: "notes", label: "Notas (opcional)", type: "textarea" },
  ];

  const values = {
    date: merged.date || hojeLocal(),
    currency: merged.currency === "USD" ? "USD" : "BRL",
    amount: merged.amount !== undefined && merged.amount !== "" ? String(merged.amount) : "",
    bucket: merged.bucket || "campo",
    description: merged.description || "",
    category: merged.category || "transporte_terrestre",
    tripId: merged.tripId || "",
    payer: merged.payer || "Bolso próprio (reembolsar)",
    grantId: merged.grantId || "",
    receiptRef: merged.receiptRef || "",
    reimbursed: merged.reimbursed || "não aplicável",
    notes: merged.notes || "",
  };

  openModal({
    title: existing ? "Editar gasto real" : "Registrar gasto real (opcional)",
    fields,
    values,
    dirtyLists: ["expenses"],
    saveViews: ["fund", "trip", "dash"],
    onSave: d => {
      const description = String(d.description || "").trim();
      if (!description) { toast("Preencha a descrição do gasto."); return false; }
      const amount = parseNum(d.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        toast("Informe um valor numérico maior que zero.");
        return false;
      }
      const grantId = d.grantId || "";
      const payload = {
        date: d.date || hojeLocal(),
        tripId: d.tripId || "",
        bucket: d.bucket || "campo",
        category: d.category || "transporte_terrestre",
        description,
        amount: Math.round(amount * 100) / 100,
        currency: d.currency === "USD" ? "USD" : "BRL",
        grantId,
        fundingSource: grantSourceLabel(grantId),
        payer: d.payer || "Outro",
        receiptRef: String(d.receiptRef || "").trim(),
        reimbursed: d.reimbursed || "não aplicável",
        notes: String(d.notes || "").trim(),
      };
      if (existing) {
        Object.assign(existing, payload);
      } else {
        state.expenses.push({ id: uid(), ...payload });
      }
      if (typeof defaults._onAfterSave === "function") {
        setTimeout(() => defaults._onAfterSave(), 0);
      } else {
        setTimeout(() => refreshActiveDossierDrawer("expense", existing?.id || ""), 0);
      }
    },
    onDelete: existing ? () => {
      state.expenses = state.expenses.filter(e => e.id !== existing.id);
      if (typeof defaults._onAfterSave === "function") {
        setTimeout(() => defaults._onAfterSave(), 0);
      } else {
        setTimeout(() => refreshActiveDossierDrawer("expense", existing.id, { deleted: true }), 0);
      }
    } : null,
  });
}

/* ================= 7. exportExpensesCSV(expenses, filenamePrefix?) ================= */

export function exportExpensesCSV(expenses = state.expenses, filenamePrefix = "prestacao-de-contas") {
  const list = Array.isArray(expenses) ? expenses : [];
  if (!list.length) {
    toast("Nenhum gasto real registrado para exportar.");
    return false;
  }
  const usdBrl = getUsdBrl();
  const fmtCsvDec = n => Number(n || 0).toFixed(2).replace(".", ",");
  const header = [
    "Data",
    "Expedição",
    "Rubrica",
    "Categoria",
    "Descrição",
    "Valor original",
    "Moeda",
    "Valor (R$)",
    "Valor (US$)",
    "Cotação USD/BRL",
    "Pagador",
    "Fonte / Grant",
    "NF / Recibo / Link",
    "Status reembolso",
    "Notas",
  ];
  const sorted = [...list].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const rows = sorted.map(e => {
    const trip = e.tripId ? (state.trips || []).find(t => t.id === e.tripId) : null;
    const bucketLbl = PROPOSAL_BUCKETS.find(b => b.id === e.bucket)?.label || e.bucket || "";
    const catLbl = BUDGET_CATEGORIES.find(c => c.id === e.category)?.label || e.category || "";
    const brl = expenseToBrl(e, usdBrl);
    const usd = expenseToUsd(e, usdBrl);
    return [
      e.date || "",
      trip ? trip.title : "",
      bucketLbl,
      catLbl,
      e.description || "",
      fmtCsvDec(parseNum(e.amount) || 0),
      e.currency === "USD" ? "USD" : "BRL",
      fmtCsvDec(brl),
      fmtCsvDec(usd),
      fmtCsvDec(usdBrl),
      e.payer || "",
      e.fundingSource || grantSourceLabel(e.grantId) || "",
      e.receiptRef || "",
      e.reimbursed || "",
      e.notes || "",
    ];
  });
  csvDownload(`${filenamePrefix}-${hojeLocal()}.csv`, header, rows);
  toast(`Prestação de contas CSV: ${rows.length} ${rows.length === 1 ? "lançamento exportado" : "lançamentos exportados"}.`);
  return true;
}

/* ================= 8. getActionQueue() ================= */

/**
 * Inspeciona state.permits, state.trips, state.sites, state.grants, state.cultures,
 * state.samples, state.courses e state.meetings e retorna fila ordenada de pendências
 * acionáveis para o painel Hoje ("Fila da semana") e KPI de Campo.
 *
 * @returns {Array<{ severity: "err"|"warn"|"info", title: string, detail: string, dueISO: string, tag?: string, action: { view: string, subview?: string, id?: string, kind?: string, taskId?: string, actionId?: string } }>}
 */
export function getActionQueue(todayISO = hojeLocal()) {
  const alerts = [];

  // 1. Relatórios pós-campo obrigatórios (atrasados ou vencendo em até 45d)
  (state.permits || []).forEach(p => {
    if (!p || !p.reportDue || p.reportDone) return;
    const diff = daysDiffISO(p.reportDue, todayISO);
    if (diff === null || diff > 45) return;
    alerts.push({
      severity: diff <= 14 ? "err" : "warn",
      title: diff < 0 ? `Relatório atrasado: ${p.title}` : `Relatório pós-campo: ${p.title}`,
      detail: diff < 0
        ? `Venceu há ${Math.abs(diff)}d (${fmtDate(p.reportDue)}) — risco de bloqueio em renovações`
        : diff === 0
          ? `Vence hoje (${fmtDate(p.reportDue)})`
          : `Vence em ${diff}d (${fmtDate(p.reportDue)})`,
      dueISO: p.reportDue,
      tag: "Licença",
      action: { view: "trip", subview: "licencas", id: p.id, kind: "permit" },
    });
  });

  // 2. Licenças expirando em até 45d ou já expiradas
  (state.permits || []).forEach(p => {
    if (!p || !p.validTo) return;
    if (p.status !== "aprovada" && p.status !== "renovacao" && p.status !== "expirada") return;
    const diff = daysDiffISO(p.validTo, todayISO);
    if (diff === null || diff > 45) return;
    alerts.push({
      severity: diff <= 14 ? "err" : "warn",
      title: diff < 0 ? `Licença expirada: ${p.title}` : `Licença vencendo: ${p.title}`,
      detail: diff < 0
        ? `Expirou em ${fmtDate(p.validTo)} — renovar antes da próxima saída`
        : `Validade até ${fmtDate(p.validTo)} (${diff}d restantes)`,
      dueISO: p.validTo,
      tag: "Licença",
      action: { view: "trip", subview: "licencas", id: p.id, kind: "permit" },
    });
  });

  // 3. Expedições de campo futuras sem licença aprovada (<= 30d) ou prazo "Pedir até" (<= 30d / vencido)
  (state.trips || []).forEach(t => {
    if (!t || t.type !== "campo" || viagemEncerrada(t) || !t.start) return;
    const daysToStart = daysDiffISO(t.start, todayISO);
    if (daysToStart === null || daysToStart < 0) return;
    const summary = tripPermitSummary(t);
    if (summary.ready) return;

    const sites = sitesDaViagem(t).ids.map(siteById).filter(Boolean);
    const linked = permitsForTrip(t, { includeUmbrella: true });
    const maxLead = Math.max(
      ...sites.map(s => PERMIT_PLAYBOOKS[s.jurisdiction]?.leadDays || 30),
      ...linked.map(p => Number(p.leadDays) || 0),
      30,
    );
    const dl = calcLeadDeadline(t.start, maxLead, todayISO);

    if (daysToStart <= 30) {
      alerts.push({
        severity: "err",
        title: `Campo sem licença aprovada: ${t.title}`,
        detail: `Saída em ${daysToStart}d (${fmtDate(t.start)}) · ${summary.label}`,
        dueISO: t.start,
        tag: "Campo",
        action: { view: "trip", subview: "expedicoes", id: t.id, kind: "trip" },
      });
    } else if (summary.pending) {
      if (daysToStart <= 45) {
        alerts.push({
          severity: "info",
          title: `Acompanhar licença: ${t.title}`,
          detail: `${summary.label} · saída em ${daysToStart}d (${fmtDate(t.start)})`,
          dueISO: t.start,
          tag: "Licença",
          action: { view: "trip", subview: "licencas", id: t.id, kind: "trip" },
        });
      }
    } else if (dl.daysRemaining !== null && dl.daysRemaining <= 30) {
      alerts.push({
        severity: dl.overdue ? "err" : dl.urgent ? "warn" : "info",
        title: `Pedir licença: ${t.title}`,
        detail: dl.overdue
          ? `Prazo (${maxLead}d antes) passou em ${fmtDate(dl.deadlineISO)} · saída ${fmtDate(t.start)}`
          : `Pedir até ${fmtDate(dl.deadlineISO)} (${dl.daysRemaining}d) · saída ${fmtDate(t.start)}`,
        dueISO: dl.deadlineISO,
        tag: "Licença",
        action: { view: "trip", subview: "licencas", id: t.id, kind: "trip" },
      });
    }
  });

  // 4. Prazos de financiamentos / editais (próximos 30d ou recém-vencidos há <= 7d)
  (state.grants || []).forEach(g => {
    if (!g || !g.deadline || g.status === "encerrado" || g.status === "negado") return;
    const diff = daysDiffISO(g.deadline, todayISO);
    if (diff === null || diff > 30 || diff < -7) return;
    alerts.push({
      severity: diff < 0 ? "err" : diff <= 10 ? "warn" : "info",
      title: `Prazo de fomento: ${g.name}`,
      detail: `${diff < 0 ? `Venceu há ${Math.abs(diff)}d` : diff === 0 ? "Vence hoje" : `Vence em ${diff}d`} (${fmtDate(g.deadline)})${g.agency ? ` · ${g.agency}` : ""}`,
      dueISO: g.deadline,
      tag: "Fomento",
      action: { view: "fund", id: g.id, kind: "grant" },
    });
  });

  // 5. Checagens BOD 25 °C / RT, decisão da Semana 12+ e repiques de manutenção (Obj. 2)
  dueCultures(todayISO).forEach(c => {
    const info = c.info;
    if (!info) return;
    const parent = c.collectionId ? collectionById(c.collectionId) : null;
    const code = c.code || parent?.code || "sem código";

    if (info.isActive && info.isOverdue) {
      alerts.push({
        severity: "err",
        title: `Checagem BOD atrasada: ${code}`,
        detail: [parent?.code, `Sem ${info.week}/12`, `${info.daysSinceCheck}d sem checar`].filter(Boolean).join(" · "),
        dueISO: todayISO,
        tag: "BOD",
        action: { view: "coll", subview: "cult", kind: "culture-check", id: c.id },
      });
    } else if (info.isActive && info.isDue && !info.isWeek12Prompt) {
      alerts.push({
        severity: "warn",
        title: `Checar cultura hoje: ${code}`,
        detail: `Sem ${info.week}/12 · ${c.media || "PDA"}`,
        dueISO: todayISO,
        tag: "BOD",
        action: { view: "coll", subview: "cult", kind: "culture-check", id: c.id },
      });
    }

    if (info.isWeek12Prompt) {
      alerts.push({
        severity: "warn",
        title: `Semana ${info.week}/12 na BOD: ${code}`,
        detail: "Decidir: arquivar ou tentar meio alternativo (SDEYA/TrePY/Grace's)",
        dueISO: todayISO,
        tag: "BOD",
        action: { view: "coll", subview: "cult", kind: "culture", id: c.id },
      });
    }

    if (info.subcultureDue) {
      const dLeft = info.subcultureDaysLeft;
      alerts.push({
        severity: dLeft < 0 ? "warn" : "info",
        title: `Repique de manutenção: ${code}`,
        detail: dLeft < 0
          ? `Atrasado há ${Math.abs(dLeft)}d (${fmtDate(c.nextSubcultureDue)})`
          : dLeft === 0
            ? "Vence hoje"
            : `Vence em ${dLeft}d`,
        dueISO: c.nextSubcultureDue || todayISO,
        tag: "BOD",
        action: { view: "coll", subview: "cult", kind: "culture", id: c.id },
      });
    }
  });

  // 6. Prazos de devolução de empréstimos de herbário (<= 30d ou vencidos)
  dueHerbariumLoans(30, todayISO).forEach(s => {
    const label = s.collection || s.code || s.catalogNumber || "Amostra";
    if (s.daysLeft < 0) {
      alerts.push({
        severity: "err",
        title: `Empréstimo de herbário vencido: ${label}`,
        detail: [s.currentId, `venceu em ${fmtDate(s.loanReturnDate)}`].filter(Boolean).join(" · "),
        dueISO: s.loanReturnDate,
        tag: "Herbário",
        action: { view: "coll", subview: "ext", kind: "sample", id: s.id },
      });
    } else {
      alerts.push({
        severity: "warn",
        title: s.daysLeft === 0
          ? `Devolução de empréstimo hoje: ${label}`
          : `Devolução de empréstimo em ${s.daysLeft}d: ${label}`,
        detail: [s.currentId, `prazo ${fmtDate(s.loanReturnDate)}`].filter(Boolean).join(" · "),
        dueISO: s.loanReturnDate,
        tag: "Herbário",
        action: { view: "coll", subview: "ext", kind: "sample", id: s.id },
      });
    }
  });

  // 7. Leituras, entregas, seminários e provas de disciplinas (próximos 14d ou atrasados)
  dueCourseTasksState(14, todayISO).forEach(t => {
    if (!t || !t.task) return;
    alerts.push({
      severity: t.overdue || t.daysLeft <= 2 ? "err" : t.daysLeft <= 7 ? "warn" : "info",
      title: t.task.title,
      detail: `${t.courseCode || t.courseName} · ${t.task.type}`,
      dueISO: t.task.dueDate,
      tag: "Disciplina",
      action: {
        view: "academico",
        subview: "courses",
        kind: "course-task",
        id: t.courseId,
        taskId: t.task.id,
      },
    });
  });

  // 8. Encaminhamentos de reuniões de orientação (JPMA & CEZ — próximos 14d ou atrasados)
  dueMeetingActionsState(14, todayISO).forEach(a => {
    if (!a || !a.action) return;
    alerts.push({
      severity: a.overdue || a.daysLeft <= 2 ? "err" : "warn",
      title: a.action.text,
      detail: a.meetingTitle ? `Orientação · ${a.meetingTitle}` : "Orientação",
      dueISO: a.action.dueDate,
      tag: "Orientação",
      action: {
        view: "academico",
        subview: "meetings",
        kind: "meeting-action",
        id: a.meetingId,
        actionId: a.action.id,
      },
    });
  });

  const sevRank = { err: 0, warn: 1, info: 2 };
  alerts.sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9) || (a.dueISO || "9999").localeCompare(b.dueISO || "9999"));
  return alerts;
}

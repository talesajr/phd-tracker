/* ================= Dossiê de Campo Imprimível / Offline (PDF A4 via vendor/jspdf) =================
 * Grafo de imports estritamente acíclico: importa APENAS data/expedition-playbooks.js,
 * norm.js, state.js e geo.js (zero dependências externas além de ./vendor/jspdf/jspdf.umd.min.js).
 * `buildFieldDossierData()` é 100% puro/testável em Node sem DOM nem jsPDF. */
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
  buildBudgetFromRateCard,
} from "../data/expedition-playbooks.js";
import { avisoEstacao } from "./geo.js";
import {
  coordPar,
  fmtDate,
  grauMinSeg,
  hojeLocal,
  normTxt,
  stripAccents,
} from "./norm.js";
import {
  effectiveSiteStage,
  expensesForTrip,
  getUsdBrl,
  permitsForSite,
  permitsForTrip,
  siteById,
  sitesDaViagem,
  state,
} from "./state.js";

/* ================= constantes locais (sem importar config.js) ================= */

const DOSSIER_SUBTITLE = "Dossiê de Campo — Ophiocordyceps em Hemiptera (INPA)";
const DEFAULT_WET_MONTHS = [11, 12, 1, 2, 3, 4, 5, 6];
const DAY_MS = 86400000;

const TRIP_STATUS_LABELS = {
  ideia: "Ideia",
  planejada: "Planejada",
  confirmada: "Confirmada",
  concluida: "Concluída",
  cancelada: "Cancelada",
};

const TRIP_TYPE_LABELS = {
  campo: "Expedição de campo",
  "herbário": "Visita a herbário",
  congresso: "Congresso científico",
  "estágio": "Estágio doutoral",
  outra: "Outra viagem",
};

const CHECKLIST_GROUP_META = [
  { id: "pre", group: "Pré-Campo", subtitle: CHECKLIST_PHASES[0]?.subtitle || "T-60d → T-1d" },
  { id: "campo", group: "Em Campo", subtitle: CHECKLIST_PHASES[1]?.subtitle || "Protocolo diário" },
  { id: "pos", group: "Pós-Campo", subtitle: CHECKLIST_PHASES[2]?.subtitle || "D+0 → D+30" },
];

const PERMIT_STATUS_ORDER = {
  aprovada: 0,
  solicitada: 1,
  renovacao: 2,
  em_preparo: 3,
  nao_iniciada: 4,
  expirada: 5,
  negada: 6,
};

/* ================= helpers puros de formatação, câmbio e datas ================= */

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function parseNum(v) {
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

function fmtBrl(n, decimals) {
  const val = Number(n) || 0;
  const d = decimals !== undefined ? decimals : (Math.abs(val - Math.round(val)) < 0.005 ? 0 : 2);
  return "R$ " + val.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
}

function fmtUsd(n, decimals) {
  const val = Number(n) || 0;
  const d = decimals !== undefined ? decimals : (Math.abs(val - Math.round(val)) < 0.005 ? 0 : 2);
  return "US$ " + val.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
}

function parseUTCDateMs(iso) {
  if (!iso || typeof iso !== "string") return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : 1);
}

function calcTripDays(startISO, endISO) {
  const a = parseUTCDateMs(startISO);
  const b = parseUTCDateMs(endISO);
  if (a === null || b === null || b < a) return null;
  return Math.max(1, Math.round((b - a) / DAY_MS) + 1);
}

function grantSourceLabel(idOrLabel) {
  if (!idOrLabel) return "";
  const g = (state.grants || []).find(x => x && x.id === idOrLabel);
  if (g) return g.agency ? `${g.name} (${g.agency})` : g.name;
  const f = FUNDING_SOURCES_DEFAULT.find(x => x.id === idOrLabel);
  if (f) return f.label;
  return String(idOrLabel).trim();
}

function inferTripBucket(trip) {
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

function budgetItemToBrl(it, usdBrl) {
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

function budgetItemToUsd(it, usdBrl) {
  const rate = usdBrl > 0 ? usdBrl : 5.17;
  if (!it) return 0;
  const qty = Number(it.qty);
  const unitCost = it.unitCost !== undefined && it.unitCost !== "" ? Number(it.unitCost) : NaN;
  if (Number.isFinite(qty) && qty > 0 && Number.isFinite(unitCost) && it.currency === "USD") {
    return qty * unitCost;
  }
  return budgetItemToBrl(it, rate) / rate;
}

function expenseToBrl(exp, usdBrl) {
  if (!exp) return 0;
  const amt = parseNum(exp.amount);
  if (!Number.isFinite(amt) || amt <= 0) return 0;
  return exp.currency === "USD" ? amt * usdBrl : amt;
}

function formatMonthList(months) {
  const uniq = [...new Set((Array.isArray(months) ? months : [])
    .map(Number)
    .filter(m => Number.isInteger(m) && m >= 1 && m <= 12))];
  return uniq.map(m => MONTHS_PT[m - 1]).filter(Boolean).join(", ");
}

function hasPositiveRateCard(rc) {
  if (!rc || typeof rc !== "object") return false;
  return [
    rc.groundPerTrip, rc.groundPerDay, rc.boatPerTrip, rc.boatPerDay,
    rc.airPerPerson, rc.guidePerDay, rc.foodPerPersonDay, rc.lodgingPerPersonDay,
    rc.consumablesPerTrip, rc.consumablesPerDay, rc.feesPerTrip,
  ].some(v => Number(v) > 0);
}

/**
 * Sanitiza o nome de arquivo do PDF no padrão `dossie-campo-<slug>-<YYYY-MM-DD>.pdf`.
 */
export function sanitizeDossierFilename(title, todayISO = hojeLocal()) {
  const slug = stripAccents(String(title || "expedicao"))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "") || "expedicao";
  const datePart = String(todayISO || hojeLocal()).replace(/[^0-9-]/g, "").slice(0, 10) || hojeLocal();
  return `dossie-campo-${slug}-${datePart}.pdf`;
}

/**
 * Converte texto UTF-8 para caracteres seguros em WinAnsiEncoding (Helvetica nativa do jsPDF),
 * preservando integralmente a acentuação do português e evitando glifos quebrados na impressão.
 */
function pdfText(str) {
  return String(str ?? "")
    .replace(/\u00A0/g, " ")
    .replace(/→/g, "->")
    .replace(/←/g, "<-")
    .replace(/↔/g, "<->")
    .replace(/↗/g, "->")
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .replace(/−/g, "-")
    .replace(/[✓✔]/g, "[OK]")
    .replace(/⚠/g, "[!]")
    .replace(/★/g, "*")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, "...")
    .replace(/•/g, "-")
    .replace(/[^\t\n\r\x20-\x7E\xA0-\xFF\u2013\u2014\u20AC]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/* ================= 1. Construtor puro de dados do Dossiê de Campo ================= */

function buildSiteEntry(s) {
  const stageId = effectiveSiteStage(s);
  const stageObj = SITE_STAGES.find(x => x.id === stageId);
  const jurObj = JURISDICTIONS.find(j => j.id === s.jurisdiction);
  const bioObj = BIOGEOG_INTERFLUVES.find(b => b.id === s.biogeog);
  const pb = s.jurisdiction ? PERMIT_PLAYBOOKS[s.jurisdiction] || null : null;
  const ps = coordPar(s.lat, s.lon);
  const dmsLat = ps ? grauMinSeg(ps[0], "lat") : "";
  const dmsLon = ps ? grauMinSeg(ps[1], "lon") : "";

  const habitats = (Array.isArray(s.habitats) ? s.habitats : [])
    .map(id => HABITATS.find(h => h.id === id)?.shortLabel || id)
    .filter(Boolean);
  const accessModes = (Array.isArray(s.accessModes) ? s.accessModes : [])
    .map(id => ACCESS_MODES.find(a => a.id === id)?.shortLabel || id)
    .filter(Boolean);

  const contacts = (Array.isArray(s.contacts) ? s.contacts : [])
    .filter(c => c && (c.name || c.info || c.role))
    .map(c => ({
      name: String(c.name || "Contato").trim(),
      role: String(c.role || "").trim(),
      info: String(c.info || "").trim(),
    }));

  const wetList = Array.isArray(s.wetMonths) && s.wetMonths.length ? s.wetMonths : DEFAULT_WET_MONTHS;
  const wetMonthsText = formatMonthList(wetList);
  const blockedMonthsText = Array.isArray(s.blockedMonths) && s.blockedMonths.length
    ? formatMonthList(s.blockedMonths)
    : "";
  const seasonality = blockedMonthsText
    ? `Estação chuvosa: ${wetMonthsText} · Restrições (cheia/ramal): ${blockedMonthsText}`
    : `Estação chuvosa: ${wetMonthsText} · Sem bloqueio físico fixo`;

  return {
    id: s.id || "",
    name: String(s.name || "Sítio sem nome").trim(),
    stateCountry: String(s.stateCountry || "").trim(),
    stage: stageObj ? stageObj.label : stageId,
    jurisdictionId: s.jurisdiction || "",
    jurisdiction: jurObj ? jurObj.label : (pb ? pb.label : "Não definida"),
    jurisdictionShort: jurObj ? jurObj.shortLabel : "Não definida",
    coordinates: {
      hasCoords: Boolean(ps),
      lat: ps ? ps[0] : null,
      lon: ps ? ps[1] : null,
      decimal: ps ? `${ps[0].toFixed(5)}, ${ps[1].toFixed(5)}` : "Sem coordenadas",
      dms: ps && dmsLat && dmsLon ? `${dmsLat} ${dmsLon}` : "",
      radiusKm: Number(s.radius) || 5,
    },
    biogeog: bioObj ? bioObj.label : "",
    biogeogShort: bioObj ? bioObj.shortLabel : "",
    habitats,
    accessModes,
    travelTime: String(s.travelTime || "").trim(),
    contacts,
    wetMonths: wetMonthsText,
    blockedMonths: blockedMonthsText,
    seasonality,
    accessNotes: String(s.accessNotes || "").trim(),
    highValueNote: String(s.highValueNote || "").trim(),
    notes: String(s.notes || "").trim(),
    playbook: pb ? {
      id: pb.id,
      label: pb.label,
      who: pb.who,
      leadDays: pb.leadDays,
      nuances: pb.nuances,
      postTripDuty: pb.postTripDuty,
      requiredDocs: Array.isArray(pb.requiredDocs) ? [...pb.requiredDocs] : [],
    } : null,
  };
}

function buildPermitEntry(p) {
  const st = PERMIT_STATUSES.find(x => x.id === p.status) || PERMIT_STATUSES[0];
  const validFrom = String(p.validFrom || "").trim();
  const validTo = String(p.validTo || "").trim();
  const validityWindow = validFrom || validTo
    ? `${validFrom ? fmtDate(validFrom) : "?"} → ${validTo ? fmtDate(validTo) : "indeterminado"}`
    : "Sem vigência definida";
  const reportDue = String(p.reportDue || "").trim();
  return {
    id: p.id || "",
    title: String(p.title || "Autorização sem título").trim(),
    type: String(p.type || "").trim(),
    agency: String(p.agency || "").trim() || "—",
    protocolNo: String(p.protocolNo || "").trim(),
    statusId: p.status || "nao_iniciada",
    status: st ? st.label : (p.status || "Não iniciada"),
    validFrom,
    validTo,
    validityWindow,
    reportDue,
    reportDueFormatted: reportDue ? fmtDate(reportDue) : "",
    reportDone: Boolean(p.reportDone),
    allBrazil: Boolean(p.allBrazil),
    contactName: String(p.contactName || "").trim(),
    contactEmail: String(p.contactEmail || "").trim(),
    notes: String(p.notes || "").trim(),
  };
}

function collectPermitsForDossier(entity, linkedSites, mode) {
  const seen = new Set();
  const raw = [];
  const add = p => {
    if (!p) return;
    const key = p.id || `${p.title || ""}|${p.protocolNo || ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    raw.push(p);
  };

  if (mode === "site") {
    permitsForSite(entity, { includeUmbrella: true }).forEach(add);
  } else {
    permitsForTrip(entity, { includeUmbrella: true }).forEach(add);
    // Se a viagem não tiver sítios ligados (ou incluir algum sítio no Brasil), garante guarda-chuva `allBrazil`
    const isBrazilTrip = !linkedSites.length || linkedSites.some(s => s.jurisdiction !== "exterior");
    if (isBrazilTrip) {
      (state.permits || []).forEach(p => {
        if (p && p.allBrazil === true) add(p);
      });
    }
  }

  return raw
    .map(buildPermitEntry)
    .sort((a, b) =>
      (PERMIT_STATUS_ORDER[a.statusId] ?? 9) - (PERMIT_STATUS_ORDER[b.statusId] ?? 9)
      || (a.allBrazil === b.allBrazil ? 0 : a.allBrazil ? 1 : -1)
      || a.title.localeCompare(b.title, "pt-BR")
    );
}

function buildBudgetRow(it, usdBrl) {
  const catObj = BUDGET_CATEGORIES.find(c => c.id === it.category);
  const cur = it.currency === "USD" ? "USD" : "BRL";
  const rawQty = Number(it.qty);
  const qty = Number.isFinite(rawQty) && rawQty >= 0 ? rawQty : 1;
  const rawUnit = it.unitCost !== undefined && it.unitCost !== "" ? Number(it.unitCost) : Number(it.unitBrl);
  const unitCost = Number.isFinite(rawUnit) ? rawUnit : 0;
  const totalBRL = round2(budgetItemToBrl(it, usdBrl));
  const totalUSD = round2(budgetItemToUsd(it, usdBrl));
  return {
    categoryId: it.category || "taxas_contingencia",
    category: catObj ? catObj.label : (it.category || "Outros"),
    item: String(it.item || it.label || "").trim() || "Item sem descrição",
    qty,
    unit: String(it.unit || "un").trim(),
    unitCost: round2(unitCost),
    currency: cur,
    fundingSource: grantSourceLabel(it.fundingSource || it.grantId) || "",
    totalBRL,
    totalUSD,
    notes: String(it.notes || "").trim(),
  };
}

function buildChecklistGroups(tripOrNull) {
  const doneSet = new Set(Array.isArray(tripOrNull?.checklistDone) ? tripOrNull.checklistDone : []);
  const extras = Array.isArray(tripOrNull?.checklistExtra) ? tripOrNull.checklistExtra : [];
  const checklist = {};
  let doneCount = 0;
  let totalCount = 0;

  CHECKLIST_GROUP_META.forEach(ph => {
    const tpl = FIELD_CHECKLIST_TEMPLATE.filter(i => i.phase === ph.id).map(i => ({
      id: i.id,
      tag: i.tag || "",
      done: doneSet.has(i.id),
      text: i.text,
      extra: false,
    }));
    const ex = extras
      .filter(i => i && (i.phase === ph.id || (!CHECKLIST_GROUP_META.some(g => g.id === i.phase) && ph.id === "pre")))
      .map(i => ({
        id: i.id || "",
        tag: "Extra",
        done: Boolean(i.id && doneSet.has(i.id)),
        text: String(i.text || "").trim(),
        extra: true,
      }))
      .filter(i => i.text);

    const combined = [...tpl, ...ex];
    checklist[ph.group] = combined;
    totalCount += combined.length;
    doneCount += combined.filter(i => i.done).length;
  });

  return { checklist, summary: { done: doneCount, total: totalCount } };
}

/**
 * Monta todos os dados estruturados do Dossiê de Campo (100% puro / testável em Node sem DOM).
 *
 * @param {object|string} tripOrSite Objeto de expedição (`state.trips`) ou sítio (`state.sites`), ou seu `id`.
 * @param {"trip"|"site"} [mode="trip"] Modo de geração.
 * @param {{ todayISO?: string, usdBrl?: number }} [opts] Overrides opcionais para testes determinísticos.
 */
export function buildFieldDossierData(tripOrSite, mode = "trip", opts = {}) {
  const resolvedMode = mode === "site" ? "site" : "trip";
  const entity = typeof tripOrSite === "string"
    ? (resolvedMode === "site"
      ? siteById(tripOrSite)
      : (state.trips || []).find(t => t && t.id === tripOrSite) || null)
    : tripOrSite;

  if (!entity || typeof entity !== "object") {
    throw new Error(resolvedMode === "site"
      ? "Sítio não encontrado para gerar o dossiê."
      : "Expedição não encontrada para gerar o dossiê.");
  }

  const todayISO = opts.todayISO || hojeLocal();
  const usdBrlRaw = Number(opts.usdBrl);
  const usdBrl = Number.isFinite(usdBrlRaw) && usdBrlRaw > 0 ? usdBrlRaw : getUsdBrl();

  let rawSites = [];
  if (resolvedMode === "site") {
    rawSites = [entity];
  } else {
    rawSites = sitesDaViagem(entity).ids.map(siteById).filter(Boolean);
  }
  const sites = rawSites.map(buildSiteEntry);
  const permits = collectPermitsForDossier(entity, rawSites, resolvedMode);

  // Orçamento planejado (trip.budgetItems ou simulação rateCard no modo site)
  let rawBudgetItems = [];
  let isEstimate = false;
  let days = null;
  let teamSize = null;

  if (resolvedMode === "trip") {
    days = Number(entity.days) || calcTripDays(entity.start, entity.end) || null;
    teamSize = Number(entity.teamSize) || null;
    rawBudgetItems = Array.isArray(entity.budgetItems) ? entity.budgetItems : [];
  } else {
    const rc = entity.rateCard;
    if (hasPositiveRateCard(rc)) {
      days = Math.max(1, Number(rc.defaultDays) || 4);
      teamSize = Math.max(1, Number(rc.defaultTeam) || 2);
      rawBudgetItems = buildBudgetFromRateCard(rc, days, teamSize, entity.defaultGrant || "");
      isEstimate = true;
    }
  }

  const budget = rawBudgetItems.map(it => buildBudgetRow(it, usdBrl));
  const plannedTotalBRL = round2(budget.reduce((sum, r) => sum + r.totalBRL, 0));
  const plannedTotalUSD = round2(usdBrl > 0 ? plannedTotalBRL / usdBrl : 0);

  // Breakdown por fonte de fomento
  const srcTotals = new Map();
  budget.forEach(r => {
    const k = r.fundingSource || "A definir";
    srcTotals.set(k, (srcTotals.get(k) || 0) + r.totalBRL);
  });
  const bySource = [...srcTotals.entries()].map(([source, brl]) => ({
    source,
    totalBRL: round2(brl),
    totalUSD: round2(usdBrl > 0 ? brl / usdBrl : 0),
  }));

  // Gastos reais opcionais (somente no modo trip)
  const actualExps = resolvedMode === "trip" && entity.id ? expensesForTrip(entity.id) : [];
  const actualTotalBRL = round2(actualExps.reduce((sum, e) => sum + expenseToBrl(e, usdBrl), 0));
  const actualTotalUSD = round2(usdBrl > 0 ? actualTotalBRL / usdBrl : 0);

  // Checklist 3 fases
  const { checklist, summary: checklistSummary } = buildChecklistGroups(resolvedMode === "trip" ? entity : null);

  // Metadados do cabeçalho
  const bucketId = resolvedMode === "trip" ? inferTripBucket(entity) : "campo";
  const bucketObj = PROPOSAL_BUCKETS.find(b => b.id === bucketId);
  const fundingSource = grantSourceLabel(resolvedMode === "trip" ? entity.grantId : entity.defaultGrant) || "A definir";

  const dates = resolvedMode === "trip"
    ? (entity.start && entity.end
      ? `${fmtDate(entity.start)} → ${fmtDate(entity.end)}`
      : entity.start
        ? fmtDate(entity.start)
        : "Datas a definir")
    : "";

  const status = resolvedMode === "trip"
    ? (TRIP_STATUS_LABELS[entity.status] || entity.status || "Planejada")
    : (sites[0]?.stage || "Mapeando");

  const header = {
    mode: resolvedMode,
    title: String(resolvedMode === "trip" ? (entity.title || "Expedição de Campo") : (entity.name || "Sítio de Campo")).trim(),
    subtitle: DOSSIER_SUBTITLE,
    generatedAt: todayISO,
    generatedDate: fmtDate(todayISO),
    location: resolvedMode === "trip"
      ? (String(entity.location || "").trim() || sites.map(s => s.name).join(" · ") || "A definir")
      : ([entity.stateCountry, sites[0]?.biogeogShort].filter(Boolean).join(" · ") || String(entity.name || "").trim()),
    tripType: resolvedMode === "trip" ? (TRIP_TYPE_LABELS[entity.type] || entity.type || "Campo") : "Dossiê de sítio",
    start: resolvedMode === "trip" ? String(entity.start || "").trim() : "",
    end: resolvedMode === "trip" ? String(entity.end || "").trim() : "",
    dates,
    days,
    teamSize,
    status,
    bucket: bucketObj ? bucketObj.label : "Expedições de campo",
    fundingSource,
    seasonWarning: resolvedMode === "trip" ? avisoEstacao(entity) : "",
    usdBrl,
    plannedTotalBRL,
    plannedTotalUSD,
    plannedIsEstimate: isEstimate,
    actualCount: actualExps.length,
    actualTotalBRL,
    actualTotalUSD,
    legacySisbio: resolvedMode === "trip" ? Boolean(entity.sisbio) : false,
    legacySisgen: resolvedMode === "trip" ? Boolean(entity.sisgen) : false,
    notes: String(entity.notes || "").trim(),
  };

  const budgetSummary = {
    isEstimate,
    itemCount: budget.length,
    totalBRL: plannedTotalBRL,
    totalUSD: plannedTotalUSD,
    usdBrl,
    perPersonDayBRL: days && teamSize && plannedTotalBRL > 0 ? round2(plannedTotalBRL / (days * teamSize)) : null,
    bySource,
    actualCount: actualExps.length,
    actualTotalBRL,
    actualTotalUSD,
    diffBRL: actualExps.length > 0 ? round2(plannedTotalBRL - actualTotalBRL) : null,
  };

  return {
    header,
    sites,
    permits,
    budget,
    budgetSummary,
    checklist,
    checklistSummary,
  };
}

/* ================= 2. Lazy-loader offline de ./vendor/jspdf/jspdf.umd.min.js ================= */

let jspdfPronto = null;

export function carregarJsPDF() {
  if (typeof window !== "undefined" && window.jspdf?.jsPDF) return Promise.resolve(window.jspdf);
  if (jspdfPronto) return jspdfPronto;
  jspdfPronto = new Promise((ok, falha) => {
    if (typeof document === "undefined") {
      jspdfPronto = null;
      falha(new Error("gerador de PDF indisponível fora do navegador"));
      return;
    }
    const js = document.createElement("script");
    js.src = "./vendor/jspdf/jspdf.umd.min.js";
    js.onload = () => {
      if (window.jspdf?.jsPDF) ok(window.jspdf);
      else {
        jspdfPronto = null;
        falha(new Error("biblioteca jsPDF carregada sem window.jspdf.jsPDF"));
      }
    };
    js.onerror = () => {
      jspdfPronto = null;
      falha(new Error("não consegui carregar o gerador de PDF offline"));
    };
    document.head.appendChild(js);
  });
  return jspdfPronto;
}

/* ================= 3. Renderizador A4 Retrato (jsPDF, ink-friendly) ================= */

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 14;
const CONTENT_W = PAGE_W - 2 * MARGIN_X; // 182 mm
const TOP_Y = 16;
const MAX_Y = 278;

const COLOR_INK = [20, 26, 24];
const COLOR_MUTED = [82, 92, 88];
const COLOR_ACCENT = [22, 94, 64];
const COLOR_RULE = [202, 210, 206];
const COLOR_BG_SOFT = [245, 247, 246];
const COLOR_BG_HEAD = [234, 240, 237];
const COLOR_WARN_BORDER = [175, 102, 24];
const COLOR_WARN_BG = [253, 247, 236];

/**
 * Gera o documento jsPDF (A4 retrato) a partir do objeto retornado por `buildFieldDossierData`.
 * Exportado para permitir testes automatizados sem DOM/download.
 */
export function renderFieldDossierPDF(data, jsPDFCtor) {
  const Ctor = jsPDFCtor || (typeof window !== "undefined" ? window.jspdf?.jsPDF : null);
  if (typeof Ctor !== "function") {
    throw new Error("Construtor jsPDF indisponível.");
  }

  const doc = new Ctor({ unit: "mm", format: "a4", orientation: "portrait" });
  doc.setProperties({
    title: pdfText(`${data.header.title} — Dossiê de Campo`),
    subject: pdfText(data.header.subtitle),
    creator: "PhD Tracker (INPA)",
  });

  let y = TOP_Y;

  const setColor = rgb => doc.setTextColor(rgb[0], rgb[1], rgb[2]);
  const setDraw = rgb => doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
  const setFill = rgb => doc.setFillColor(rgb[0], rgb[1], rgb[2]);

  function addNewPage() {
    doc.addPage();
    y = 18;
  }

  function ensureSpace(neededMm) {
    if (y + neededMm > MAX_Y) {
      addNewPage();
      return true;
    }
    return false;
  }

  function drawSectionTitle(numLabel, title, rightMeta = "") {
    ensureSpace(16);
    y += 2;
    setFill(COLOR_ACCENT);
    doc.rect(MARGIN_X, y - 3.4, 2.2, 4.6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    setColor(COLOR_INK);
    doc.text(pdfText(`${numLabel}. ${title}`), MARGIN_X + 4.2, y);
    if (rightMeta) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      setColor(COLOR_MUTED);
      doc.text(pdfText(rightMeta), MARGIN_X + CONTENT_W, y, { align: "right" });
    }
    y += 1.8;
    setDraw(COLOR_RULE);
    doc.setLineWidth(0.3);
    doc.line(MARGIN_X, y, MARGIN_X + CONTENT_W, y);
    y += 4.2;
  }

  function drawKeyValueRow(label, value, { x = MARGIN_X, w = CONTENT_W, size = 8.5, lineH = 3.8 } = {}) {
    const lbl = pdfText(label);
    const val = pdfText(value);
    if (!val) return;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(size);
    const lblW = doc.getTextWidth(lbl + " ");
    const firstLineMax = Math.max(25, w - lblW);
    doc.setFont("helvetica", "normal");
    const wrapped = doc.splitTextToSize(val, w);

    // Se couber em 1 linha ao lado do rótulo, imprime inline; senão quebra limpo abaixo
    if (wrapped.length === 1 && doc.getTextWidth(val) <= firstLineMax) {
      ensureSpace(lineH + 1);
      doc.setFont("helvetica", "bold");
      setColor(COLOR_MUTED);
      doc.text(lbl, x, y);
      doc.setFont("helvetica", "normal");
      setColor(COLOR_INK);
      doc.text(val, x + lblW, y);
      y += lineH;
      return;
    }

    const lines = doc.splitTextToSize(`${lbl} ${val}`, w);
    ensureSpace(lines.length * lineH + 1);
    lines.forEach((ln, idx) => {
      if (idx === 0 && ln.startsWith(lbl)) {
        doc.setFont("helvetica", "bold");
        setColor(COLOR_MUTED);
        doc.text(lbl, x, y);
        const rest = ln.slice(lbl.length);
        doc.setFont("helvetica", "normal");
        setColor(COLOR_INK);
        doc.text(rest, x + doc.getTextWidth(lbl), y);
      } else {
        doc.setFont("helvetica", "normal");
        setColor(COLOR_INK);
        doc.text(ln, x, y);
      }
      y += lineH;
    });
  }

  function drawCallout(label, body, { warn = false } = {}) {
    const txt = pdfText(body);
    if (!txt) return;
    const prefix = pdfText(label);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    const innerW = CONTENT_W - 7;
    const lines = doc.splitTextToSize(`${prefix} ${txt}`, innerW);
    const lineH = 3.6;
    const boxH = lines.length * lineH + 4.4;
    ensureSpace(boxH + 2);

    setFill(warn ? COLOR_WARN_BG : COLOR_BG_SOFT);
    setDraw(warn ? COLOR_WARN_BORDER : COLOR_RULE);
    doc.setLineWidth(0.25);
    doc.rect(MARGIN_X, y, CONTENT_W, boxH, "FD");
    setFill(warn ? COLOR_WARN_BORDER : COLOR_ACCENT);
    doc.rect(MARGIN_X, y, 1.4, boxH, "F");

    let ty = y + 3.8;
    lines.forEach((ln, idx) => {
      if (idx === 0 && ln.startsWith(prefix)) {
        doc.setFont("helvetica", "bold");
        setColor(warn ? COLOR_WARN_BORDER : COLOR_INK);
        doc.text(prefix, MARGIN_X + 3.6, ty);
        doc.setFont("helvetica", "normal");
        setColor(COLOR_INK);
        doc.text(ln.slice(prefix.length), MARGIN_X + 3.6 + doc.getTextWidth(prefix), ty);
      } else {
        doc.setFont("helvetica", "normal");
        setColor(COLOR_INK);
        doc.text(ln, MARGIN_X + 3.6, ty);
      }
      ty += lineH;
    });
    y += boxH + 2.5;
  }

  /* ---- 0. CABEÇALHO PRINCIPAL ---- */
  const h = data.header;
  setFill(COLOR_ACCENT);
  doc.rect(MARGIN_X, 10, CONTENT_W, 1.3, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  setColor(COLOR_ACCENT);
  doc.text(pdfText(h.subtitle), MARGIN_X, 15.2);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  setColor(COLOR_MUTED);
  doc.text(pdfText(`Gerado em ${h.generatedDate}`), MARGIN_X + CONTENT_W, 15.2, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  setColor(COLOR_INK);
  const titleLines = doc.splitTextToSize(pdfText(h.title), CONTENT_W);
  y = 21.5;
  titleLines.forEach(ln => {
    doc.text(ln, MARGIN_X, y);
    y += 5.8;
  });

  // Caixa de resumo de metadados (2 colunas)
  const periodBits = [
    h.dates || (h.mode === "site" ? "Dossiê de planejamento de sítio" : "Datas a definir"),
    h.days ? `${h.days}d` : "",
    h.teamSize ? `${h.teamSize} pess.` : "",
  ].filter(Boolean).join(" · ");

  const budgetLabel = h.plannedTotalBRL > 0
    ? `${fmtBrl(h.plannedTotalBRL)} (${fmtUsd(h.plannedTotalUSD)})${h.plannedIsEstimate ? " [est. rate card]" : ""}`
    : "Não estimado";

  const actualLabel = h.actualCount > 0
    ? `${fmtBrl(h.actualTotalBRL, 2)} (${fmtUsd(h.actualTotalUSD, 2)} · ${h.actualCount} lanç.)`
    : `${h.tripType} · Câmbio 1 USD = R$ ${h.usdBrl.toFixed(2).replace(".", ",")}`;

  const metaLeft = [
    ["Local:", h.location || "A definir"],
    ["Período / Equipe:", periodBits],
    ["Orçamento planejado:", budgetLabel],
  ];
  const metaRight = [
    [h.mode === "site" ? "Estágio:" : "Status:", h.status || "—"],
    ["Fomento / Rubrica:", `${h.fundingSource} · ${h.bucket}`],
    [h.actualCount > 0 ? "Gasto real registrado:" : "Referência:", actualLabel],
  ];

  const colW = (CONTENT_W - 8) / 2;
  const lineHMeta = 3.8;
  doc.setFontSize(8.2);
  const prepareMetaCol = pairs => pairs.map(([k, v]) => {
    doc.setFont("helvetica", "normal");
    const wrapped = doc.splitTextToSize(pdfText(`${k} ${v}`), colW);
    return { k: pdfText(k), wrapped };
  });
  const leftPrepared = prepareMetaCol(metaLeft);
  const rightPrepared = prepareMetaCol(metaRight);
  const leftLinesTotal = leftPrepared.reduce((s, p) => s + p.wrapped.length, 0);
  const rightLinesTotal = rightPrepared.reduce((s, p) => s + p.wrapped.length, 0);
  const metaBoxH = Math.max(leftLinesTotal, rightLinesTotal) * lineHMeta + 5.2;

  setFill(COLOR_BG_SOFT);
  setDraw(COLOR_RULE);
  doc.setLineWidth(0.3);
  doc.rect(MARGIN_X, y, CONTENT_W, metaBoxH, "FD");

  const drawMetaCol = (prepared, xStart) => {
    let cy = y + 4.3;
    prepared.forEach(({ k, wrapped }) => {
      wrapped.forEach((ln, idx) => {
        if (idx === 0 && ln.startsWith(k)) {
          doc.setFont("helvetica", "bold");
          setColor(COLOR_MUTED);
          doc.text(k, xStart, cy);
          doc.setFont("helvetica", "normal");
          setColor(COLOR_INK);
          doc.text(ln.slice(k.length), xStart + doc.getTextWidth(k), cy);
        } else {
          doc.setFont("helvetica", "normal");
          setColor(COLOR_INK);
          doc.text(ln, xStart, cy);
        }
        cy += lineHMeta;
      });
    });
  };
  drawMetaCol(leftPrepared, MARGIN_X + 3);
  drawMetaCol(rightPrepared, MARGIN_X + 3 + colW + 4);
  y += metaBoxH + 3;

  if (h.seasonWarning) {
    drawCallout("Aviso sazonal / acesso:", h.seasonWarning, { warn: true });
  }
  if (h.notes) {
    drawCallout("Notas da expedição:", h.notes, { warn: false });
  }

  /* ---- 1. SÍTIOS, COORDENADAS & LOGÍSTICA ---- */
  let secNum = 1;
  drawSectionTitle(secNum++, "Sítios, Coordenadas & Logística", `${data.sites.length} ${data.sites.length === 1 ? "sítio" : "sítios"}`);

  if (!data.sites.length) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    setColor(COLOR_MUTED);
    doc.text(pdfText("Nenhum sítio vinculado a esta expedição — vincule localidades em Editar expedição."), MARGIN_X, y);
    y += 5.5;
  } else {
    data.sites.forEach((s, idx) => {
      ensureSpace(28);
      if (idx > 0) {
        y += 1.5;
        setDraw(COLOR_RULE);
        doc.setLineWidth(0.2);
        doc.line(MARGIN_X, y, MARGIN_X + CONTENT_W, y);
        y += 4;
      }

      // Título do sítio + estágio
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      setColor(COLOR_INK);
      const siteHead = pdfText(`${s.name}${s.stateCountry ? ` (${s.stateCountry})` : ""}`);
      const siteHeadLines = doc.splitTextToSize(siteHead, CONTENT_W - 34);
      siteHeadLines.forEach((ln, i) => {
        doc.text(ln, MARGIN_X, y);
        if (i === 0 && s.stage) {
          doc.setFont("helvetica", "bold");
          doc.setFontSize(8);
          setColor(COLOR_ACCENT);
          doc.text(pdfText(`[${s.stage}]`), MARGIN_X + CONTENT_W, y, { align: "right" });
          doc.setFont("helvetica", "bold");
          doc.setFontSize(10);
          setColor(COLOR_INK);
        }
        y += 4.2;
      });

      const coordText = s.coordinates.hasCoords
        ? `${s.coordinates.decimal}${s.coordinates.dms ? `  |  DMS: ${s.coordinates.dms}` : ""}  (raio ${s.coordinates.radiusKm} km)`
        : "Sem coordenadas cadastradas";

      drawKeyValueRow("Coordenadas (WGS84):", coordText);
      drawKeyValueRow("Jurisdição:", s.jurisdiction);
      if (s.biogeog) drawKeyValueRow("Interflúvio biogeográfico:", s.biogeog);
      if (s.habitats.length) drawKeyValueRow("Habitats:", s.habitats.join(" · "));
      if (s.accessModes.length || s.travelTime) {
        const acc = [s.accessModes.join(", "), s.travelTime].filter(Boolean).join(" — ");
        drawKeyValueRow("Acesso / deslocamento:", acc);
      }
      drawKeyValueRow("Sazonalidade:", s.seasonality);
      if (s.accessNotes) drawKeyValueRow("Notas de acesso e hidrologia:", s.accessNotes);
      if (s.highValueNote) drawKeyValueRow("Alvo científico:", s.highValueNote);

      // Contatos locais
      if (s.contacts.length) {
        const contactStr = s.contacts
          .map(c => `${c.name}${c.role ? ` (${c.role})` : ""}${c.info ? `: ${c.info}` : ""}`)
          .join("  |  ");
        drawKeyValueRow("Contatos locais:", contactStr);
      }

      // Resumo do Roteiro de Licenciamento (Permit Playbook)
      if (s.playbook) {
        y += 1;
        const pb = s.playbook;
        const pbBody = [
          `Órgão/Contato: ${pb.who} (antecedência recomendada: ${pb.leadDays}d).`,
          pb.nuances ? `Atenção: ${pb.nuances}` : "",
          pb.postTripDuty ? `Pós-campo: ${pb.postTripDuty}` : "",
        ].filter(Boolean).join(" ");
        drawCallout(`Roteiro (${s.jurisdictionShort}):`, pbBody, { warn: true });
      } else {
        y += 1.5;
      }
    });
  }

  /* ---- 2. LICENÇAS & AUTORIZAÇÕES (COMPROVAÇÃO OFFLINE) ---- */
  drawSectionTitle(secNum++, "Licenças & Autorizações (Uso Offline — ICMBio / DISER / SEMA / FUNAI)", `${data.permits.length} ${data.permits.length === 1 ? "licença" : "licenças"}`);

  if (!data.permits.length) {
    const legacyBits = [];
    if (h.legacySisbio) legacyBits.push("SISBIO marcado (modo simples)");
    if (h.legacySisgen) legacyBits.push("SisGen marcado (modo simples)");
    const msg = legacyBits.length
      ? `${legacyBits.join(" · ")}. Cadastre protocolos completos na aba Licenças para exibir nº e vigência offline.`
      : "Nenhuma licença cadastrada/vinculada ainda — cadastre SISBIO, SisGen e autorização local na aba Licenças.";
    drawCallout("Licenciamento:", msg, { warn: true });
  } else {
    const cols = [
      { key: "title", label: "Autorização / Licença", w: 50, align: "left" },
      { key: "agency", label: "Órgão", w: 28, align: "left" },
      { key: "protocolNo", label: "Protocolo / Nº", w: 30, align: "left" },
      { key: "status", label: "Status", w: 20, align: "left" },
      { key: "validity", label: "Vigência", w: 32, align: "left" },
      { key: "report", label: "Relatório", w: 22, align: "left" },
    ];
    // Total: 50 + 28 + 30 + 20 + 32 + 22 = 182 mm

    const drawPermitHeader = () => {
      ensureSpace(12);
      setFill(COLOR_BG_HEAD);
      setDraw(COLOR_RULE);
      doc.setLineWidth(0.25);
      doc.rect(MARGIN_X, y, CONTENT_W, 6.2, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.6);
      setColor(COLOR_INK);
      let cx = MARGIN_X;
      cols.forEach(col => {
        doc.text(pdfText(col.label), cx + 1.5, y + 4.2);
        cx += col.w;
      });
      y += 6.2;
    };

    drawPermitHeader();

    data.permits.forEach((p, idx) => {
      const titleTxt = pdfText(`${p.title}${p.allBrazil ? " [Brasil inteiro]" : ""}`);
      const agencyTxt = pdfText(p.agency || "—");
      const protTxt = pdfText(p.protocolNo || "—");
      const statusTxt = pdfText(p.status);
      const valTxt = pdfText(p.validityWindow);
      const repTxt = pdfText(p.reportDueFormatted
        ? `${p.reportDueFormatted}${p.reportDone ? " [OK]" : ""}`
        : (p.reportDone ? "Entregue [OK]" : "—"));

      doc.setFontSize(7.6);
      const cellTexts = [titleTxt, agencyTxt, protTxt, statusTxt, valTxt, repTxt];
      const wrappedCols = cellTexts.map((txt, ci) => {
        doc.setFont("helvetica", ci === 0 || ci === 2 ? "bold" : "normal");
        return doc.splitTextToSize(txt, cols[ci].w - 3);
      });
      const maxLines = Math.max(1, ...wrappedCols.map(a => a.length));
      const rowH = maxLines * 3.3 + 2.8;

      if (ensureSpace(rowH + 1)) {
        drawPermitHeader();
      }
      if (idx % 2 === 1) {
        setFill(COLOR_BG_SOFT);
        doc.rect(MARGIN_X, y, CONTENT_W, rowH, "F");
      }
      setDraw(COLOR_RULE);
      doc.setLineWidth(0.2);
      doc.rect(MARGIN_X, y, CONTENT_W, rowH, "S");

      let cx = MARGIN_X;
      wrappedCols.forEach((lines, ci) => {
        doc.setFont("helvetica", ci === 0 || ci === 2 ? "bold" : "normal");
        doc.setFontSize(7.6);
        setColor(ci === 3 && p.statusId === "aprovada" ? COLOR_ACCENT : COLOR_INK);
        lines.forEach((ln, li) => {
          doc.text(ln, cx + 1.5, y + 3.6 + li * 3.3);
        });
        cx += cols[ci].w;
      });
      y += rowH;
    });
    y += 3;
  }

  /* ---- 3. ORÇAMENTO PLANEJADO ---- */
  const bs = data.budgetSummary;
  const budgetSecTitle = bs.isEstimate
    ? `Orçamento Estimado (Rate Card · ${h.days || 4}d · ${h.teamSize || 2} pess.)`
    : "Orçamento Planejado";
  drawSectionTitle(secNum++, budgetSecTitle, `${bs.itemCount} ${bs.itemCount === 1 ? "item" : "itens"} · câmbio ${bs.usdBrl.toFixed(2).replace(".", ",")}`);

  if (!data.budget.length) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    setColor(COLOR_MUTED);
    doc.text(pdfText("Nenhum item de orçamento planejado cadastrado ainda."), MARGIN_X, y);
    y += 5.5;
  } else {
    const bCols = [
      { label: "Categoria", w: 32, align: "left" },
      { label: "Item / Descrição", w: 58, align: "left" },
      { label: "Qtd", w: 14, align: "right" },
      { label: "Unitário", w: 22, align: "right" },
      { label: "Fonte", w: 30, align: "left" },
      { label: "Total (R$)", w: 26, align: "right" },
    ];
    // Total: 32 + 58 + 14 + 22 + 30 + 26 = 182 mm

    const drawBudgetHeader = () => {
      ensureSpace(12);
      setFill(COLOR_BG_HEAD);
      setDraw(COLOR_RULE);
      doc.setLineWidth(0.25);
      doc.rect(MARGIN_X, y, CONTENT_W, 6.2, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.6);
      setColor(COLOR_INK);
      let cx = MARGIN_X;
      bCols.forEach(col => {
        if (col.align === "right") doc.text(pdfText(col.label), cx + col.w - 1.5, y + 4.2, { align: "right" });
        else doc.text(pdfText(col.label), cx + 1.5, y + 4.2);
        cx += col.w;
      });
      y += 6.2;
    };

    drawBudgetHeader();

    data.budget.forEach((row, idx) => {
      const qtyTxt = `${Number.isInteger(row.qty) ? row.qty : row.qty.toLocaleString("pt-BR")}`;
      const unitTxt = row.currency === "USD" ? fmtUsd(row.unitCost) : fmtBrl(row.unitCost);
      const totTxt = fmtBrl(row.totalBRL);
      const cells = [
        pdfText(row.category),
        pdfText(row.notes ? `${row.item} (${row.notes})` : row.item),
        pdfText(qtyTxt),
        pdfText(unitTxt),
        pdfText(row.fundingSource || "—"),
        pdfText(totTxt),
      ];

      doc.setFontSize(7.6);
      const wrappedCols = cells.map((txt, ci) => {
        doc.setFont("helvetica", ci === 5 ? "bold" : "normal");
        return doc.splitTextToSize(txt, bCols[ci].w - 3);
      });
      const maxLines = Math.max(1, ...wrappedCols.map(a => a.length));
      const rowH = maxLines * 3.3 + 2.6;

      if (ensureSpace(rowH + 1)) {
        drawBudgetHeader();
      }
      if (idx % 2 === 1) {
        setFill(COLOR_BG_SOFT);
        doc.rect(MARGIN_X, y, CONTENT_W, rowH, "F");
      }
      setDraw(COLOR_RULE);
      doc.setLineWidth(0.2);
      doc.rect(MARGIN_X, y, CONTENT_W, rowH, "S");

      let cx = MARGIN_X;
      wrappedCols.forEach((lines, ci) => {
        const col = bCols[ci];
        doc.setFont("helvetica", ci === 5 ? "bold" : "normal");
        doc.setFontSize(7.6);
        setColor(COLOR_INK);
        lines.forEach((ln, li) => {
          const ty = y + 3.5 + li * 3.3;
          if (col.align === "right") doc.text(ln, cx + col.w - 1.5, ty, { align: "right" });
          else doc.text(ln, cx + 1.5, ty);
        });
        cx += col.w;
      });
      y += rowH;
    });

    // Linha de totais do orçamento
    ensureSpace(12);
    setFill(COLOR_BG_HEAD);
    setDraw(COLOR_ACCENT);
    doc.setLineWidth(0.3);
    doc.rect(MARGIN_X, y, CONTENT_W, 7, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.3);
    setColor(COLOR_INK);
    const leftTotal = pdfText(`TOTAL PLANEJADO (${bs.itemCount} itens)${bs.perPersonDayBRL ? `  ·  ${fmtBrl(bs.perPersonDayBRL)} / pessoa·dia` : ""}`);
    const rightTotal = pdfText(`${fmtBrl(bs.totalBRL)}  (${fmtUsd(bs.totalUSD)})`);
    doc.text(leftTotal, MARGIN_X + 2, y + 4.7);
    doc.text(rightTotal, MARGIN_X + CONTENT_W - 2, y + 4.7, { align: "right" });
    y += 9;

    if (bs.bySource.length > 1) {
      drawKeyValueRow(
        "Distribuição por fonte:",
        bs.bySource.map(s => `${s.source}: ${fmtBrl(s.totalBRL)} (${fmtUsd(s.totalUSD)})`).join("  ·  "),
        { size: 8, lineH: 3.5 },
      );
    }
    if (bs.actualCount > 0) {
      drawKeyValueRow(
        "Gastos reais registrados (opcional):",
        `${fmtBrl(bs.actualTotalBRL, 2)} (${fmtUsd(bs.actualTotalUSD, 2)} · ${bs.actualCount} lanç.) · Diferença (plan. - real): ${fmtBrl(bs.diffBRL, 2)}`,
        { size: 8, lineH: 3.5 },
      );
    }
    y += 1.5;
  }

  /* ---- 4. CHECKLIST DE CAMPO (3 FASES — PROTOCOLO 3 PARTES) ---- */
  const cs = data.checklistSummary;
  drawSectionTitle(secNum++, "Checklist de Campo — Protocolo 3 Partes & Isolamento", `${cs.done}/${cs.total} concluídos`);

  CHECKLIST_GROUP_META.forEach(ph => {
    const items = data.checklist[ph.group] || [];
    if (!items.length) return;
    const phDone = items.filter(i => i.done).length;

    ensureSpace(14);
    setFill(COLOR_BG_SOFT);
    setDraw(COLOR_RULE);
    doc.setLineWidth(0.2);
    doc.rect(MARGIN_X, y, CONTENT_W, 5.6, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.4);
    setColor(COLOR_ACCENT);
    doc.text(pdfText(`${ph.group} (${phDone}/${items.length})`), MARGIN_X + 2, y + 3.9);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    setColor(COLOR_MUTED);
    doc.text(pdfText(ph.subtitle), MARGIN_X + CONTENT_W - 2, y + 3.9, { align: "right" });
    y += 7.4;

    items.forEach(item => {
      const boxTxt = item.done ? "[x]" : "[ ]";
      const tagPrefix = item.tag ? `${item.tag}: ` : "";
      const fullTxt = pdfText(`${tagPrefix}${item.text}`);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      const textW = CONTENT_W - 9.5;
      const lines = doc.splitTextToSize(fullTxt, textW);
      const lineH = 3.5;
      const blockH = lines.length * lineH + 1.2;

      ensureSpace(blockH + 1);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.2);
      setColor(item.done ? COLOR_ACCENT : COLOR_INK);
      doc.text(boxTxt, MARGIN_X + 1.2, y);

      const cleanTag = pdfText(tagPrefix);
      lines.forEach((ln, li) => {
        if (li === 0 && cleanTag && ln.startsWith(cleanTag)) {
          doc.setFont("helvetica", "bold");
          doc.setFontSize(8);
          setColor(item.done ? COLOR_MUTED : COLOR_INK);
          doc.text(cleanTag, MARGIN_X + 8.5, y);
          doc.setFont("helvetica", "normal");
          doc.text(ln.slice(cleanTag.length), MARGIN_X + 8.5 + doc.getTextWidth(cleanTag), y);
        } else {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8);
          setColor(item.done ? COLOR_MUTED : COLOR_INK);
          doc.text(ln, MARGIN_X + 8.5, y);
        }
        y += lineH;
      });
      y += 1.0;
    });
    y += 2;
  });

  /* ---- 5. ÚLTIMA PÁGINA: PLANILHA EM BRANCO DE CAMPO (10 LINHAS — 3 PARTES CASADAS) ---- */
  addNewPage();
  y = 17;

  setFill(COLOR_ACCENT);
  doc.rect(MARGIN_X, 11, CONTENT_W, 1.1, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  setColor(COLOR_INK);
  doc.text(pdfText("Folha de Coleta em Campo — Protocolo 3 Partes Casadas (Backup Offline)"), MARGIN_X, y);
  y += 4.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  setColor(COLOR_MUTED);
  doc.text(
    pdfText("Backup em papel para chuva / bateria descarregada: registrar foto in situ + fungo (estroma) + hospedeiro (pernas/cabeça p/ DNA) + substrato."),
    MARGIN_X,
    y,
  );
  y += 4.8;

  // Faixa para preenchimento manual no topo da prancheta
  setFill(COLOR_BG_SOFT);
  setDraw(COLOR_RULE);
  doc.setLineWidth(0.25);
  doc.rect(MARGIN_X, y, CONTENT_W, 11.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  setColor(COLOR_INK);
  doc.text(pdfText(`Expedição / Sítio: ${h.title.slice(0, 56)}`), MARGIN_X + 2.2, y + 4.3);
  doc.setFont("helvetica", "normal");
  doc.text(pdfText("Equipe: _______________________________"), MARGIN_X + CONTENT_W - 2.2, y + 4.3, { align: "right" });
  doc.text(pdfText("Trilha / Parcela / Microhabitat: ________________________________________"), MARGIN_X + 2.2, y + 9.3);
  doc.text(pdfText("Clima / Folha: ____ / ____"), MARGIN_X + CONTENT_W - 2.2, y + 9.3, { align: "right" });
  y += 14.5;

  // Tabela de 10 linhas — 9 colunas exatas somando 182 mm
  const tallyCols = [
    { label: "Código TAJ", w: 19 },
    { label: "Data", w: 16 },
    { label: "Modo\n(Sup/Sub)", w: 20 },
    { label: "Prof.\n(cm)", w: 14 },
    { label: "Hospedeiro", w: 28 },
    { label: "Estágio", w: 16 },
    { label: "Sílica/\nCTAB", w: 17 },
    { label: "Foto", w: 13 },
    { label: "GPS / Notas", w: 39 },
  ];
  // Soma: 19 + 16 + 20 + 14 + 28 + 16 + 17 + 13 + 39 = 182 mm

  const tallyHeadH = 9.5;
  setFill(COLOR_BG_HEAD);
  setDraw(COLOR_INK);
  doc.setLineWidth(0.3);
  doc.rect(MARGIN_X, y, CONTENT_W, tallyHeadH, "FD");

  let cx = MARGIN_X;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.4);
  setColor(COLOR_INK);
  tallyCols.forEach((col, i) => {
    if (i > 0) doc.line(cx, y, cx, y + tallyHeadH);
    const parts = col.label.split("\n");
    if (parts.length === 1) {
      doc.text(pdfText(parts[0]), cx + col.w / 2, y + 5.8, { align: "center" });
    } else {
      doc.text(pdfText(parts[0]), cx + col.w / 2, y + 4.0, { align: "center" });
      doc.text(pdfText(parts[1]), cx + col.w / 2, y + 7.4, { align: "center" });
    }
    cx += col.w;
  });
  y += tallyHeadH;

  const TALLY_ROWS = 10;
  const tallyRowH = 19.2; // 10 * 19.2 = 192 mm — espaço generoso para escrita a lápis na floresta

  for (let r = 0; r < TALLY_ROWS; r++) {
    if (r % 2 === 1) {
      setFill([250, 251, 250]);
      doc.rect(MARGIN_X, y, CONTENT_W, tallyRowH, "F");
    }
    setDraw([130, 138, 134]);
    doc.setLineWidth(0.25);
    doc.rect(MARGIN_X, y, CONTENT_W, tallyRowH, "S");

    // Linhas divisórias verticais + guia discreta de número de linha e opções rápidas
    let xCol = MARGIN_X;
    tallyCols.forEach((col, ci) => {
      if (ci > 0) doc.line(xCol, y, xCol, y + tallyRowH);
      if (ci === 0) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        setColor([170, 178, 174]);
        doc.text(String(r + 1), xCol + 1.2, y + 3.2);
      } else if (ci === 2) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.2);
        setColor([175, 182, 178]);
        doc.text("Sup / Sub", xCol + col.w / 2, y + tallyRowH - 1.5, { align: "center" });
      } else if (ci === 6) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.2);
        setColor([175, 182, 178]);
        doc.text("S / C / F", xCol + col.w / 2, y + tallyRowH - 1.5, { align: "center" });
      }
      xCol += col.w;
    });
    y += tallyRowH;
  }

  y += 3.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  setColor(COLOR_MUTED);
  const legendLines = doc.splitTextToSize(
    pdfText("Legenda: Modo = Sup (superfície 0-2 m), Sub (solo/escavação Cicadidae), Em (emergente)  |  Estágio = Tel (teleomorfo), Ana (anamorfo), Amb, Estéril  |  Sílica/CTAB = S (sílica), C (CTAB), F (fresco refrigerado p/ BOD 25 °C)  |  Foto = nº RAW / in situ OK."),
    CONTENT_W,
  );
  legendLines.forEach(ln => {
    doc.text(ln, MARGIN_X, y);
    y += 3.2;
  });

  // Espaço de anotações rápidas de campo / emergência
  y += 2;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  setColor(COLOR_INK);
  doc.text(pdfText("Anotações rápidas / Ocorrências / Emergência:"), MARGIN_X, y);
  setDraw(COLOR_RULE);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X, y + 5, MARGIN_X + CONTENT_W, y + 5);
  doc.line(MARGIN_X, y + 10.5, MARGIN_X + CONTENT_W, y + 10.5);

  /* ---- 6. CABEÇALHOS E RODAPÉS DE TODAS AS PÁGINAS ---- */
  const totalPages = doc.getNumberOfPages();
  const runningTitle = pdfText(`Dossiê de Campo · ${h.title}`).slice(0, 88);
  const footerLeft = pdfText(`PhD Tracker · INPA — Dossiê offline de campo (${h.generatedDate})`);

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    if (p > 1 && p < totalPages) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      setColor(COLOR_MUTED);
      doc.text(runningTitle, MARGIN_X, 10.5);
      setDraw(COLOR_RULE);
      doc.setLineWidth(0.2);
      doc.line(MARGIN_X, 12.2, MARGIN_X + CONTENT_W, 12.2);
    }
    setDraw(COLOR_RULE);
    doc.setLineWidth(0.25);
    doc.line(MARGIN_X, PAGE_H - 12, MARGIN_X + CONTENT_W, PAGE_H - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    setColor(COLOR_MUTED);
    doc.text(footerLeft, MARGIN_X, PAGE_H - 8);
    doc.text(pdfText(`Página ${p} / ${totalPages}`), MARGIN_X + CONTENT_W, PAGE_H - 8, { align: "right" });
  }

  return doc;
}

/* ================= 4. Ação principal de download offline ================= */

/**
 * Monta o Dossiê de Campo em PDF A4 e dispara o download offline (`dossie-campo-<slug>-<YYYY-MM-DD>.pdf`).
 *
 * @param {object|string} tripOrSite Expedição ou sítio (objeto ou `id`).
 * @param {"trip"|"site"} [mode="trip"] Modo do dossiê.
 * @returns {Promise<{ filename: string, data: object, pageCount: number }>}
 */
export async function downloadFieldDossierPDF(tripOrSite, mode = "trip") {
  const data = buildFieldDossierData(tripOrSite, mode);
  await carregarJsPDF();
  const doc = renderFieldDossierPDF(data, window.jspdf.jsPDF);
  const filename = sanitizeDossierFilename(data.header.title, data.header.generatedAt);
  doc.save(filename);
  return { filename, data, pageCount: doc.getNumberOfPages() };
}

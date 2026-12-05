/* ================= aba coletas -> sub-aba: culturas vivas & incubadora BOD 25 °C (Obj. 2) ================= */
import {
  CULTURE_CHECK_STATUS,
  CULTURE_MEDIA,
  CULTURE_METHODS,
  CULTURE_PHASES,
  CULTURE_VALIDATION,
  PREF_CULT_FILTER,
} from "../config.js";
import {
  cultureIncubationInfo,
  esc,
  fmtDate,
  grupoCurto,
  hojeLocal,
  italico,
  nextCultureCode,
  normBusca,
  uid,
} from "../norm.js";
import {
  collectionById,
  lsGet,
  lsSet,
  save,
  state,
} from "../state.js";
import {
  icon,
  markDirty,
  openModal,
  refreshDynamicIsland,
  renderDirty,
  toast,
} from "../ui.js";

const PHASE_RT = CULTURE_PHASES[0];         // "RT diário (estereomicroscópio)"
const PHASE_BOD = CULTURE_PHASES[1];        // "BOD 25 °C escuro (semanal)"
const PHASE_PURA = CULTURE_PHASES[2];       // "Pura / mantida"
const PHASE_DEPOSITADA = CULTURE_PHASES[3]; // "Depositada"
const PHASE_ENCERRADA = CULTURE_PHASES[4];  // "Encerrada / descartada"

const ALT_MEDIA_ORDER = ["SDEYA", "TrePY", "Grace's + FBS"];

const FILTER_DEFS = [
  ["todas", "Todas"],
  ["checar", "Para checar"],
  ["incubacao", "Em incubação"],
  ["sem12", "Semana 12+"],
  ["validadas", "Validadas"],
  ["depositadas", "Depositadas"],
  ["encerradas", "Encerradas"],
];
const VALID_FILTERS = new Set(FILTER_DEFS.map(([k]) => k));

const SUBORDER_ORDER = [
  "Auchenorrhyncha",
  "Heteroptera",
  "Sternorrhyncha",
  "Coleorrhyncha",
  "Hemiptera (indet.)",
];

let cultFilter = (() => {
  const saved = lsGet(PREF_CULT_FILTER);
  return VALID_FILTERS.has(saved) ? saved : "todas";
})();
let cultQuery = "";

const boundContainers = new WeakSet();

/* ================= helpers de domínio ================= */

function getValidationStatus(c) {
  const raw = String(c?.validationStatus || c?.matchesSource || c?.validation || "pendente").trim();
  return CULTURE_VALIDATION.includes(raw) ? raw : (raw || "pendente");
}

function isDeposited(c) {
  return Boolean(String(c?.inpaFungosCode || "").trim()) || c?.phase === PHASE_DEPOSITADA;
}

function isPureOrDeposited(c) {
  return c?.phase === PHASE_PURA || c?.phase === PHASE_DEPOSITADA;
}

function isClosed(c) {
  return c?.phase === PHASE_ENCERRADA;
}

function isDueForCheck(info) {
  return Boolean((info.isActive && (info.isDue || info.isOverdue)) || info.subcultureDue);
}

function sortedChecksDesc(cult) {
  const raw = Array.isArray(cult?.checks) ? cult.checks : [];
  return raw
    .map((ch, idx) => ({ ch, idx }))
    .filter(({ ch }) => ch && typeof ch === "object")
    .sort((a, b) => {
      const da = String(a.ch.d || "");
      const db = String(b.ch.d || "");
      if (da !== db) return db.localeCompare(da);
      return b.idx - a.idx;
    })
    .map(({ ch }) => ch);
}

function shortMethodLabel(method) {
  const s = String(method || "").trim();
  if (!s) return "";
  if (s.startsWith("Ascósporos")) return "Ascósporos";
  if (s.startsWith("Conídios")) return "Conídios / corpos hifais";
  if (s.startsWith("Tecido de estroma")) return "Estroma";
  return s;
}

function phaseBadge(phase) {
  if (phase === PHASE_RT) return `<span class="badge b-blue"><i></i>RT diário</span>`;
  if (phase === PHASE_BOD) return `<span class="badge b-blue"><i></i>BOD 25 °C</span>`;
  if (phase === PHASE_PURA) return `<span class="badge b-good"><i></i>Pura / mantida</span>`;
  if (phase === PHASE_DEPOSITADA) return `<span class="badge b-good"><i></i>Depositada</span>`;
  if (phase === PHASE_ENCERRADA) return `<span class="badge"><i></i>Encerrada</span>`;
  return `<span class="badge"><i></i>${esc(phase || "—")}</span>`;
}

function validationBadge(cult) {
  const status = getValidationStatus(cult);
  const locus = String(cult?.validationLocus || "").trim();
  const suffix = locus ? ` (${esc(locus)})` : "";
  if (status === "confirmado") {
    return `<span class="badge b-good" title="Validada por sequência contra o espécime de origem"><i></i>Seq. confirmada ✓${suffix}</span>`;
  }
  if (status === "contaminante") {
    return `<span class="badge b-crit" title="Sequência revelou contaminante"><i></i>Contaminante${suffix}</span>`;
  }
  const cls = isPureOrDeposited(cult) ? "b-warn" : "";
  return `<span class="badge ${cls}" title="Validação molecular ainda pendente"><i></i>Seq. pendente${suffix}</span>`;
}

function incubationBadges(info) {
  if (!info.isActive) return "";
  const wkCls = info.isWeek12Prompt ? "b-warn" : "b-blue";
  const wkBadge = `<span class="badge ${wkCls}" title="${info.daysSinceStart} dia(s) desde o isolamento"><i></i>Sem ${info.week}/12</span>`;
  let checkBadge;
  if (info.isOverdue) {
    const dias = info.daysSinceCheck ?? 0;
    checkBadge = `<span class="badge b-crit" title="${dias} dia(s) desde a última checagem"><i></i>Atrasada ${dias}d</span>`;
  } else if (info.isDue) {
    checkBadge = `<span class="badge b-warn" title="Inspeção prevista para hoje"><i></i>Checar hoje</span>`;
  } else {
    checkBadge = `<span class="badge b-good" title="Inspeção em dia"><i></i>OK</span>`;
  }
  return `${wkBadge} ${checkBadge}`;
}

function subcultureChip(cult, info) {
  const due = String(cult?.nextSubcultureDue || "").trim();
  if (!due) return "";
  if (info.subcultureDaysLeft !== null && info.subcultureDaysLeft < 0) {
    const atraso = Math.abs(info.subcultureDaysLeft);
    return `<span class="badge b-crit" title="Repique de manutenção atrasado"><i></i>Repique vencido (${atraso}d · ${fmtDate(due)})</span>`;
  }
  if (info.subcultureDue) {
    const label = info.subcultureDaysLeft === 0 ? "hoje" : `em ${info.subcultureDaysLeft}d`;
    return `<span class="badge b-warn" title="Repique de manutenção próximo"><i></i>Repique ${label} (${fmtDate(due)})</span>`;
  }
  return `<span class="tag-chip" title="Próximo repique de manutenção">Repique: ${fmtDate(due)}</span>`;
}

function hostSuborderOf(cult, parent) {
  const hg = String(parent?.hostGroup || cult?.hostGroup || "").trim();
  if (!hg) return "Sem hospedeiro / indet.";
  if (hg.startsWith("Hemiptera — ")) return hg.slice("Hemiptera — ".length).trim() || "Hemiptera (indet.)";
  if (hg.startsWith("Hemiptera")) return "Hemiptera (indet.)";
  return grupoCurto(hg);
}

function suggestAlternativeMedia(cult) {
  const tried = new Set();
  if (cult?.media) tried.add(String(cult.media).trim());
  if (cult?.collectionId) {
    (state.cultures || []).forEach(c => {
      if (c && c.collectionId === cult.collectionId && c.media) {
        tried.add(String(c.media).trim());
      }
    });
  }
  const untried = ALT_MEDIA_ORDER.find(m => !tried.has(m));
  if (untried) return untried;
  const idx = ALT_MEDIA_ORDER.indexOf(String(cult?.media || "").trim());
  return ALT_MEDIA_ORDER[(idx + 1) % ALT_MEDIA_ORDER.length];
}

function urgencyRank(cult, info) {
  if (info.isActive && info.isOverdue) return 0;
  if (info.subcultureDue && info.subcultureDaysLeft !== null && info.subcultureDaysLeft < 0) return 1;
  if (info.isActive && info.isDue) return 2;
  if (info.isWeek12Prompt) return 3;
  if (info.isActive) return 4;
  if (isPureOrDeposited(cult)) return 5;
  return 6;
}

function compareCultures(a, b) {
  const ra = urgencyRank(a.cult, a.info);
  const rb = urgencyRank(b.cult, b.info);
  if (ra !== rb) return ra - rb;
  if (ra === 0 || ra === 2) {
    const dc = (b.info.daysSinceCheck ?? -1) - (a.info.daysSinceCheck ?? -1);
    if (dc !== 0) return dc;
    return b.info.week - a.info.week;
  }
  if (ra === 1) {
    return (a.info.subcultureDaysLeft ?? 9999) - (b.info.subcultureDaysLeft ?? 9999);
  }
  if (ra === 3 || ra === 4) {
    const wk = b.info.week - a.info.week;
    if (wk !== 0) return wk;
    return (b.info.daysSinceCheck ?? -1) - (a.info.daysSinceCheck ?? -1);
  }
  if (ra === 5) {
    const sa = a.info.subcultureDue ? (a.info.subcultureDaysLeft ?? 9999) : 99999;
    const sb = b.info.subcultureDue ? (b.info.subcultureDaysLeft ?? 9999) : 99999;
    if (sa !== sb) return sa - sb;
  }
  const sd = String(b.cult.startDate || "").localeCompare(String(a.cult.startDate || ""));
  if (sd !== 0) return sd;
  return String(a.cult.code || "").localeCompare(String(b.cult.code || ""));
}

function matchesFilter(entry, filterKey) {
  const { cult, info } = entry;
  switch (filterKey) {
    case "checar": return isDueForCheck(info);
    case "incubacao": return info.isActive;
    case "sem12": return info.isWeek12Prompt;
    case "validadas": return getValidationStatus(cult) === "confirmado";
    case "depositadas": return isDeposited(cult);
    case "encerradas": return isClosed(cult);
    default: return true;
  }
}

function matchesQuery(entry, query) {
  const q = normBusca(query).trim();
  if (!q) return true;
  const { cult, parent } = entry;
  const checkTxt = (Array.isArray(cult.checks) ? cult.checks : [])
    .map(ch => `${ch?.s || ""} ${ch?.n || ""}`)
    .join(" ");
  const hay = [
    cult.code,
    cult.method,
    cult.media,
    cult.antibiotics,
    cult.phase,
    getValidationStatus(cult),
    cult.validationLocus,
    cult.inpaFungosCode,
    cult.intlDupCode,
    cult.preservation,
    cult.notes,
    checkTxt,
    parent?.code,
    parent?.currentId,
    parent?.host,
    parent?.hostGroup,
    parent?.locality,
  ].filter(Boolean).join(" ");
  return normBusca(hay).includes(q);
}

/* Sincroniza resumo no espécime pai em state.collections (culture + cultureCode INPA-Fungos). */
function syncParentCollection(collectionId, prevInpaCode = "") {
  const parent = collectionById(collectionId);
  if (!parent) return false;
  const linked = (state.cultures || []).filter(c => c && c.collectionId === parent.id);
  const oldCode = String(prevInpaCode || "").trim();

  const clearIfMatchingOld = () => {
    if (oldCode && String(parent.cultureCode || "").trim() === oldCode) {
      parent.cultureCode = "";
      return true;
    }
    return false;
  };

  if (!linked.length) {
    return clearIfMatchingOld();
  }

  const nonContamPure = linked.filter(c => isPureOrDeposited(c) && getValidationStatus(c) !== "contaminante");
  const active = linked.filter(c => c.phase === PHASE_RT || c.phase === PHASE_BOD);

  let changed = false;
  if (nonContamPure.length) {
    const rankPure = c => {
      let score = 0;
      if (String(c.inpaFungosCode || "").trim()) score += 4;
      if (c.phase === PHASE_DEPOSITADA) score += 2;
      if (getValidationStatus(c) === "confirmado") score += 1;
      return score;
    };
    const best = [...nonContamPure].sort((a, b) => rankPure(b) - rankPure(a))[0];
    if (parent.culture !== "isolada") {
      parent.culture = "isolada";
      changed = true;
    }
    const nextInpaCode = String(best.inpaFungosCode || "").trim();
    if (nextInpaCode) {
      if (parent.cultureCode !== nextInpaCode) {
        parent.cultureCode = nextInpaCode;
        changed = true;
      }
    } else if (clearIfMatchingOld()) {
      changed = true;
    }
  } else if (active.length) {
    if (parent.culture !== "em andamento") {
      parent.culture = "em andamento";
      changed = true;
    }
    if (clearIfMatchingOld()) changed = true;
  } else {
    if (!parent.culture || parent.culture === "em andamento") {
      parent.culture = "falhou";
      changed = true;
    }
    if (clearIfMatchingOld()) changed = true;
  }
  return changed;
}

/* ================= renderização: KPIs, cartões e matriz de sucesso ================= */

function renderKPIs(entries) {
  const rtCount = entries.filter(e => e.cult.phase === PHASE_RT).length;
  const bodCount = entries.filter(e => e.cult.phase === PHASE_BOD).length;
  const activeCount = rtCount + bodCount;

  const overdueCount = entries.filter(e => e.info.isActive && e.info.isOverdue).length;
  const dueTodayCount = entries.filter(e => e.info.isActive && e.info.isDue && !e.info.isOverdue).length;
  const subOverdueCount = entries.filter(e => e.info.subcultureDue && e.info.subcultureDaysLeft < 0).length;
  const subDueCount = entries.filter(e => e.info.subcultureDue).length;
  const toCheckCount = entries.filter(e => isDueForCheck(e.info)).length;
  const week12Count = entries.filter(e => e.info.isWeek12Prompt).length;

  const validatedCount = entries.filter(e => getValidationStatus(e.cult) === "confirmado").length;
  const pureNonContamCount = entries.filter(
    e => isPureOrDeposited(e.cult) && getValidationStatus(e.cult) !== "contaminante",
  ).length;
  const pendingValCount = entries.filter(
    e => isPureOrDeposited(e.cult) && getValidationStatus(e.cult) === "pendente",
  ).length;

  const depositedCount = entries.filter(e => isDeposited(e.cult)).length;
  const intlCount = entries.filter(e => Boolean(String(e.cult.intlDupCode || "").trim())).length;

  const hasCrit = overdueCount > 0 || subOverdueCount > 0;
  const hasWarn = !hasCrit && toCheckCount > 0;
  const checkTone = hasCrit ? " crit" : hasWarn ? " warn" : "";

  const checkParts = [];
  if (overdueCount) checkParts.push(`${overdueCount} atrasada${overdueCount === 1 ? "" : "s"}`);
  if (dueTodayCount) checkParts.push(`${dueTodayCount} hoje`);
  if (subDueCount) checkParts.push(`${subDueCount} repique${subDueCount === 1 ? "" : "s"}`);
  const checkNote = checkParts.length
    ? checkParts.join(" · ")
    : (week12Count ? `Sem atrasos · ${week12Count} em Sem 12+` : "Incubadora em dia");

  return `
    <div class="metric-strip cult-kpis">
      <button type="button" class="metric-cell clickable" data-cult-kpi-filter="incubacao" title="Filtrar culturas ativas em incubação">
        <span class="label">Ativas em incubação</span>
        <span class="value">${activeCount}</span>
        <span class="note">${rtCount} RT · ${bodCount} BOD 25 °C${week12Count ? ` · ${week12Count} Sem 12+` : ""}</span>
      </button>
      <button type="button" class="metric-cell clickable${checkTone}" data-cult-kpi-filter="checar" title="Filtrar culturas para checar hoje ou atrasadas">
        <span class="label">Para checar / atrasadas</span>
        <span class="value">${toCheckCount}</span>
        <span class="note">${esc(checkNote)}</span>
      </button>
      <button type="button" class="metric-cell clickable${validatedCount > 0 ? " highlight" : ""}" data-cult-kpi-filter="validadas" title="Filtrar culturas puras e validadas por sequência">
        <span class="label">Puras &amp; validadas (seq.)</span>
        <span class="value">${validatedCount}</span>
        <span class="note">${pureNonContamCount} pura${pureNonContamCount === 1 ? "" : "s"}${pendingValCount ? ` · ${pendingValCount} aguardando seq.` : ""}</span>
      </button>
      <button type="button" class="metric-cell clickable${depositedCount > 0 ? " highlight" : ""}" data-cult-kpi-filter="depositadas" title="Filtrar culturas depositadas (INPA-Fungos)">
        <span class="label">Depositadas (INPA-Fungos)</span>
        <span class="value">${depositedCount}</span>
        <span class="note">${intlCount ? `${intlCount} com duplicata intl.` : "Coleção INPA-Fungos"}</span>
      </button>
    </div>`;
}

function renderCultureCard(entry) {
  const { cult, parent, info } = entry;
  const checks = sortedChecksDesc(cult);
  const lastCheck = checks[0] || null;
  const recentFive = checks.slice(0, 5);
  const altMedia = suggestAlternativeMedia(cult);

  const hostGroupShort = parent?.hostGroup
    ? grupoCurto(parent.hostGroup)
    : (cult.hostGroup ? grupoCurto(cult.hostGroup) : "");

  const parentMeta = parent
    ? `<div class="meta">
         <span class="code-mono">${esc(parent.code || "sem código")}</span>
         ${parent.currentId ? ` · ${italico(parent.currentId)}` : ""}
         ${parent.host ? ` · ${esc(parent.host)}` : ""}
         ${hostGroupShort ? ` <span style="color:var(--muted);">(${esc(hostGroupShort)})</span>` : ""}
       </div>`
    : `<div class="meta" style="color:var(--muted);">Sem espécime vinculado${hostGroupShort ? ` · ${esc(hostGroupShort)}` : ""}</div>`;

  const methodShort = shortMethodLabel(cult.method);
  const lastCheckTxt = lastCheck
    ? `${fmtDate(lastCheck.d)} · Sem ${lastCheck.wk || "?"} · <b>${esc(lastCheck.s || "—")}</b>`
    : `Sem checagens desde ${fmtDate(cult.startDate)}`;

  const protocolItems = [];
  if (methodShort) protocolItems.push(`<span title="${esc(cult.method)}">${esc(methodShort)}</span>`);
  if (cult.media) protocolItems.push(`<b>${esc(cult.media)}</b>`);
  if (cult.antibiotics) protocolItems.push(`<span title="Antibiótico no meio">${esc(cult.antibiotics)}</span>`);

  const depositItems = [];
  if (cult.inpaFungosCode) {
    depositItems.push(`<span style="display:inline-flex;align-items:center;gap:4px;" title="Código na coleção INPA-Fungos">${icon("archive", { size: 13 })} <span class="code-mono">${esc(cult.inpaFungosCode)}</span></span>`);
  }
  if (cult.intlDupCode) {
    depositItems.push(`<span style="display:inline-flex;align-items:center;gap:4px;" title="Duplicata internacional">${icon("globe", { size: 13 })} <span class="code-mono">${esc(cult.intlDupCode)}</span></span>`);
  }
  if (cult.preservation) {
    depositItems.push(`<span style="display:inline-flex;align-items:center;gap:4px;" title="Método de preservação">${icon("snowflake", { size: 13 })} ${esc(cult.preservation)}</span>`);
  }
  const subChip = subcultureChip(cult, info);

  const week12Banner = info.isWeek12Prompt
    ? `<div class="callout warn cult-week12">
         <div><b>Semana ${info.week}/12 na incubadora — decisão recomendada:</b> sem isolamento concluído após 12 semanas em <b>${esc(cult.media || "meio atual")}</b>. Arquive a placa ou teste um meio alternativo para linhagens recalcitrantes.</div>
         <div class="cult-week12-actions">
           <button type="button" class="btn ghost sm" data-cult-archive="${esc(cult.id)}">Arquivar (sem crescimento)</button>
           <button type="button" class="btn primary sm" data-cult-alt="${esc(cult.id)}">Tentar meio alternativo (${esc(altMedia)})</button>
         </div>
       </div>`
    : "";

  const historyHtml = checks.length
    ? `<details class="cult-checks">
         <summary>Histórico de checagens (${checks.length})</summary>
         <ul class="cult-checks-list">
           ${recentFive.map(ch => `
             <li class="cult-check-row">
               <span class="coords">${fmtDate(ch.d)}</span>
               <span><b>Sem ${esc(ch.wk ?? "?")}</b></span>
               <span>${esc(ch.s || "—")}${ch.n ? ` · ${esc(ch.n)}` : ""}</span>
             </li>`).join("")}
         </ul>
         ${checks.length > 5 ? `<div class="coords" style="margin-top:6px;">Mostrando as 5 mais recentes de ${checks.length} checagens.</div>` : ""}
       </details>`
    : "";

  const checkBtnCls = (info.isActive && (info.isDue || info.isOverdue)) || info.subcultureDue
    ? "btn primary sm"
    : "btn ghost sm";

  const cardTone = (info.isActive && info.isOverdue) || (info.subcultureDue && info.subcultureDaysLeft < 0)
    ? " overdue"
    : info.isWeek12Prompt || (info.isActive && info.isDue) || info.subcultureDue
      ? " due"
      : getValidationStatus(cult) === "confirmado"
        ? " validated"
        : "";

  return `
    <article class="ecard cult-card${cardTone}" data-cult-id="${esc(cult.id)}">
      <div class="top">
        <h4><span class="code-mono">${esc(cult.code || "Sem código")}</span></h4>
        ${phaseBadge(cult.phase)}
        ${incubationBadges(info)}
      </div>
      ${parentMeta}
      <div class="ms-metrics">
        ${protocolItems.length ? `<span>${protocolItems.join(" · ")}</span>` : ""}
        ${validationBadge(cult)}
        ${depositItems.join("")}
        ${subChip}
      </div>
      <div class="meta">
        Início: <span class="when">${fmtDate(cult.startDate)}</span> · Última checagem: ${lastCheckTxt}
      </div>
      ${week12Banner}
      ${cult.notes ? `<div class="notes">${esc(cult.notes)}</div>` : ""}
      <div class="foot">
        <button type="button" class="${checkBtnCls}" data-cult-check="${esc(cult.id)}">${icon("check", { size: 13 })} Checar hoje</button>
        <button type="button" class="btn ghost sm" data-cult-edit="${esc(cult.id)}">Editar</button>
      </div>
      ${historyHtml}
    </article>`;
}

function renderMediaSuccessMatrix(entries) {
  if (!entries.length) return "";
  const map = new Map();
  let totalAttempts = 0;
  let totalPure = 0;
  let totalValidated = 0;

  entries.forEach(({ cult, parent }) => {
    const suborder = hostSuborderOf(cult, parent);
    const media = String(cult.media || "Não informado").trim() || "Não informado";
    const key = `${suborder}\u0000${media}`;
    if (!map.has(key)) {
      map.set(key, { suborder, media, attempts: 0, pure: 0, validated: 0 });
    }
    const row = map.get(key);
    const valStatus = getValidationStatus(cult);
    const pureOk = isPureOrDeposited(cult) && valStatus !== "contaminante";
    const valOk = valStatus === "confirmado";
    row.attempts++;
    if (pureOk) row.pure++;
    if (valOk) row.validated++;

    totalAttempts++;
    if (pureOk) totalPure++;
    if (valOk) totalValidated++;
  });

  const subRank = s => {
    const i = SUBORDER_ORDER.indexOf(s);
    return i >= 0 ? i : 100;
  };
  const medRank = m => {
    const i = CULTURE_MEDIA.indexOf(m);
    return i >= 0 ? i : 100;
  };

  const rows = [...map.values()].sort((a, b) => {
    const sr = subRank(a.suborder) - subRank(b.suborder);
    if (sr !== 0) return sr;
    const sc = a.suborder.localeCompare(b.suborder);
    if (sc !== 0) return sc;
    const mr = medRank(a.media) - medRank(b.media);
    if (mr !== 0) return mr;
    return a.media.localeCompare(b.media);
  });

  const fmtPct = (num, den) => (den ? Math.round((100 * num) / den) : 0);
  const fmtRateCell = (pure, val, att) => {
    const pPct = fmtPct(pure, att);
    const vPct = fmtPct(val, att);
    return val > 0 ? `<b>${pPct}%</b> <span class="coords">(${vPct}% val.)</span>` : `<b>${pPct}%</b>`;
  };
  const totalPurePct = fmtPct(totalPure, totalAttempts);

  return `
    <details class="calm-details">
      <summary>
        <span>Matriz de sucesso (Subordem × Meio) · ${totalAttempts} ${totalAttempts === 1 ? "tentativa" : "tentativas"} · ${totalPurePct}% puras</span>
      </summary>
      <div class="calm-details-body">
        <div class="hint">Pronta para tabela do Manuscrito 1 e tese (taxa = puras não contaminantes / tentativas).</div>
        <div class="tblwrap">
          <table class="tbl">
            <thead>
              <tr>
                <th>Subordem do hospedeiro</th>
                <th>Meio</th>
                <th class="num">Tentativas</th>
                <th class="num">Puras</th>
                <th class="num">Validadas (seq.)</th>
                <th class="num">Taxa de sucesso (%)</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(r => `
                <tr>
                  <td>${esc(r.suborder)}</td>
                  <td><b>${esc(r.media)}</b></td>
                  <td class="num">${r.attempts}</td>
                  <td class="num">${r.pure}</td>
                  <td class="num">${r.validated}</td>
                  <td class="num">${fmtRateCell(r.pure, r.validated, r.attempts)}</td>
                </tr>`).join("")}
              <tr style="border-top:2px solid var(--baseline); font-weight:650;">
                <td>Total geral</td>
                <td>Todos os meios</td>
                <td class="num">${totalAttempts}</td>
                <td class="num">${totalPure}</td>
                <td class="num">${totalValidated}</td>
                <td class="num">${fmtRateCell(totalPure, totalValidated, totalAttempts)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </details>`;
}

function buildEntries() {
  const today = hojeLocal();
  const list = Array.isArray(state.cultures) ? state.cultures : [];
  return list
    .filter(Boolean)
    .map(cult => ({
      cult,
      parent: collectionById(cult.collectionId),
      info: cultureIncubationInfo(cult, today),
    }))
    .sort(compareCultures);
}

function renderResultsBody(entries) {
  const filtered = entries.filter(e => matchesFilter(e, cultFilter) && matchesQuery(e, cultQuery));
  if (!filtered.length) {
    return `
      <div class="empty">
        Nenhuma cultura encontrada para este filtro${cultQuery.trim() ? ` (“${esc(cultQuery.trim())}”)` : ""}.
        <div style="margin-top:10px;">
          <button type="button" class="btn ghost sm" data-cult-action="reset-filters">Limpar filtros</button>
        </div>
      </div>`;
  }
  return `
    <div class="grid cols-2">
      ${filtered.map(renderCultureCard).join("")}
    </div>
    <div class="count-note">${filtered.length} de ${entries.length} cultura${entries.length === 1 ? "" : "s"} exibida${filtered.length === 1 ? "" : "s"}.</div>`;
}

function archiveCultureNoGrowth(cultId, containerEl) {
  const cult = (state.cultures || []).find(c => c && c.id === cultId);
  if (!cult) return;
  const today = hojeLocal();
  const info = cultureIncubationInfo(cult, today);
  if (!Array.isArray(cult.checks)) cult.checks = [];
  cult.checks.push({
    d: today,
    wk: info.week,
    s: "sem crescimento",
    n: "Arquivada após 12 semanas sem crescimento.",
  });
  cult.phase = PHASE_ENCERRADA;
  syncParentCollection(cult.collectionId, cult.inpaFungosCode);
  save({ dirtyLists: ["cultures", "collections"], views: ["acervo", "hoje", "coll", "dash"] });
  markDirty(["acervo", "hoje", "coll", "dash"]);
  refreshDynamicIsland();
  toast("Cultura arquivada (sem crescimento)");
  if (containerEl) renderCultures(containerEl);
  else renderDirty();
}

function bindContainerEvents(containerEl) {
  if (boundContainers.has(containerEl)) return;
  boundContainers.add(containerEl);

  const applyFilter = key => {
    if (!VALID_FILTERS.has(key)) return;
    cultFilter = key;
    lsSet(PREF_CULT_FILTER, key);
    renderCultures(containerEl);
  };

  containerEl.addEventListener("click", e => {
    const filterBtn = e.target.closest("[data-cult-filter]");
    if (filterBtn) {
      applyFilter(filterBtn.dataset.cultFilter);
      return;
    }
    const kpiBtn = e.target.closest("[data-cult-kpi-filter]");
    if (kpiBtn) {
      applyFilter(kpiBtn.dataset.cultKpiFilter);
      return;
    }
    const actionBtn = e.target.closest("[data-cult-action]");
    if (actionBtn) {
      const act = actionBtn.dataset.cultAction;
      if (act === "new") openCultureEditor(null);
      else if (act === "reset-filters") {
        cultFilter = "todas";
        cultQuery = "";
        lsSet(PREF_CULT_FILTER, "todas");
        renderCultures(containerEl);
      }
      return;
    }
    const checkBtn = e.target.closest("[data-cult-check]");
    if (checkBtn) {
      openCultureCheckModal(checkBtn.dataset.cultCheck);
      return;
    }
    const editBtn = e.target.closest("[data-cult-edit]");
    if (editBtn) {
      const cult = (state.cultures || []).find(c => c && c.id === editBtn.dataset.cultEdit);
      if (cult) openCultureEditor(cult);
      return;
    }
    const archiveBtn = e.target.closest("[data-cult-archive]");
    if (archiveBtn) {
      archiveCultureNoGrowth(archiveBtn.dataset.cultArchive, containerEl);
      return;
    }
    const altBtn = e.target.closest("[data-cult-alt]");
    if (altBtn) {
      const cult = (state.cultures || []).find(c => c && c.id === altBtn.dataset.cultAlt);
      if (!cult) return;
      const info = cultureIncubationInfo(cult);
      const altMedia = suggestAlternativeMedia(cult);
      openCultureEditor(null, {
        collectionId: cult.collectionId || "",
        method: cult.method || CULTURE_METHODS[0],
        media: altMedia,
        antibiotics: cult.antibiotics || "",
        phase: PHASE_RT,
        notes: `Tentativa alternativa após ${cult.code || "isolamento anterior"} (${cult.media || "meio anterior"}, Sem ${info.week}/12).`,
      });
    }
  });

  containerEl.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.target.tagName === "BUTTON" || e.target.tagName === "INPUT") return;
    const kpiBtn = e.target.closest("[data-cult-kpi-filter]");
    if (kpiBtn) {
      e.preventDefault();
      applyFilter(kpiBtn.dataset.cultKpiFilter);
    }
  });

  containerEl.addEventListener("input", e => {
    const search = e.target.closest("[data-cult-search]");
    if (!search) return;
    cultQuery = search.value;
    const zone = containerEl.querySelector("[data-cult-results]");
    if (zone) {
      zone.innerHTML = renderResultsBody(buildEntries());
    }
  });
}

/* ================= export 1: renderCultures ================= */

export function renderCultures(containerEl) {
  if (!containerEl) return;
  bindContainerEvents(containerEl);

  const entries = buildEntries();

  if (!entries.length) {
    containerEl.innerHTML = `
      ${renderKPIs(entries)}
      <div class="card">
        <div class="empty">
          <div style="font-weight:650; color:var(--ink-1); margin-bottom:4px;">Coleção de culturas vivas (BOD 25 °C · Objetivo 2)</div>
          <div>Acompanhe isolamentos por ascósporos, conídios ou estroma em RT diário e incubadora BOD 25 °C por 12 semanas, com validação molecular e depósito na coleção INPA-Fungos.</div>
          <div style="margin-top:12px;">
            <button type="button" class="btn primary sm" data-cult-action="new">+ Registrar primeiro isolamento</button>
          </div>
        </div>
      </div>`;
    return;
  }

  const filterCounts = {};
  FILTER_DEFS.forEach(([k]) => {
    filterCounts[k] = entries.filter(e => matchesFilter(e, k)).length;
  });

  containerEl.innerHTML = `
    ${renderKPIs(entries)}
    <div class="trip-bar" style="margin-bottom:12px;">
      <div class="trip-sub-controls" role="group" aria-label="Filtrar culturas">
        ${FILTER_DEFS.map(([k, lbl]) => `
          <button type="button" class="pill-btn${cultFilter === k ? " active" : ""}" data-cult-filter="${k}">
            ${esc(lbl)} (${filterCounts[k]})
          </button>`).join("")}
      </div>
      <div style="display:flex; gap:8px; align-items:center; flex:1 1 220px; min-width:0;">
        <input type="search" data-cult-search value="${esc(cultQuery)}"
          placeholder="Buscar código, espécime, meio, INPA-Fungos…"
          style="flex:1; min-width:160px; font-family:inherit; font-size:13px; padding:7px 11px; border:1px solid var(--border); border-radius:9px; background:var(--surface-1); color:var(--ink-1);">
      </div>
    </div>
    <div data-cult-results>
      ${renderResultsBody(entries)}
    </div>
    ${renderMediaSuccessMatrix(entries)}`;
}

/* ================= export 2: openCultureEditor ================= */

function collectionOptions() {
  const sorted = [...(state.collections || [])]
    .filter(Boolean)
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))
      || String(b.code || "").localeCompare(String(a.code || "")));
  return [
    ["", "— Nenhum espécime vinculado —"],
    ...sorted.map(c => {
      const idTxt = c.currentId ? ` — ${c.currentId}` : "";
      const hostTxt = c.host ? ` (${c.host})` : (c.hostGroup ? ` (${grupoCurto(c.hostGroup)})` : "");
      return [c.id, `${c.code || "sem código"}${idTxt}${hostTxt}`];
    }),
  ];
}

export function openCultureEditor(cult = null, defaults = {}) {
  const isEdit = Boolean(cult && cult.id);
  const initCollId = isEdit ? (cult.collectionId || "") : (defaults.collectionId || "");
  const initParent = collectionById(initCollId);
  const suggestedCode = nextCultureCode(state.cultures || [], initParent?.code || "");

  const values = isEdit
    ? {
        ...cult,
        validationStatus: getValidationStatus(cult),
      }
    : {
        collectionId: initCollId,
        code: defaults.code ?? suggestedCode,
        startDate: defaults.startDate || hojeLocal(),
        method: defaults.method || CULTURE_METHODS[0],
        media: defaults.media || CULTURE_MEDIA[0],
        antibiotics: defaults.antibiotics ?? "",
        phase: defaults.phase || PHASE_RT,
        validationStatus: defaults.validationStatus || CULTURE_VALIDATION[0],
        validationLocus: defaults.validationLocus ?? "",
        inpaFungosCode: defaults.inpaFungosCode ?? "",
        intlDupCode: defaults.intlDupCode ?? "",
        preservation: defaults.preservation ?? "",
        nextSubcultureDue: defaults.nextSubcultureDue ?? "",
        notes: defaults.notes ?? "",
      };

  const prevCollId = isEdit ? (cult.collectionId || "") : "";
  const prevInpaCode = isEdit ? String(cult.inpaFungosCode || "").trim() : "";

  openModal({
    title: isEdit ? `Editar cultura · ${cult.code || ""}` : "Nova cultura viva",
    values,
    dirtyLists: ["cultures", "collections"],
    saveViews: ["acervo", "hoje", "coll", "dash"],
    fields: [
      { key: "collectionId", label: "Espécime de origem (Minhas coletas)", type: "select", options: collectionOptions() },
      { key: "code", label: "Código da cultura", half: true },
      { key: "startDate", label: "Data do isolamento", type: "date", half: true, default: hojeLocal() },
      { key: "method", label: "Método de isolamento", type: "select", half: true, options: CULTURE_METHODS.map(v => [v, v]) },
      { key: "media", label: "Meio de cultura", type: "select", half: true, options: CULTURE_MEDIA.map(v => [v, v]) },
      { key: "antibiotics", label: "Antibióticos", half: true },
      { key: "phase", label: "Fase atual", type: "select", half: true, options: CULTURE_PHASES.map(v => [v, v]) },
      { key: "validationStatus", label: "Validação por sequência", type: "select", half: true, options: CULTURE_VALIDATION.map(v => [v, v]) },
      { key: "validationLocus", label: "Locus de validação", half: true },
      { key: "inpaFungosCode", label: "Código INPA-Fungos", half: true },
      { key: "intlDupCode", label: "Duplicata internacional", half: true },
      { key: "preservation", label: "Preservação", half: true },
      { key: "nextSubcultureDue", label: "Próximo repique (manutenção)", type: "date", half: true },
      { key: "notes", label: "Notas / morfologia em cultura", type: "textarea" },
    ],
    onOpen: wrap => {
      const ph = (name, text) => {
        const el = wrap.querySelector(`[name=${name}]`);
        if (el) el.placeholder = text;
      };
      ph("code", suggestedCode || "TAJ142-C1");
      ph("antibiotics", "Ex.: Cloranfenicol 50 mg/L");
      ph("validationLocus", "Ex.: TEF1-α ou Genoma");
      ph("inpaFungosCode", "Ex.: INPA-Fungos 0001");
      ph("intlDupCode", "Ex.: CBS ... / UCPH ...");
      ph("preservation", "Ex.: Castellani / Glicerol -80 °C / Óleo mineral");

      if (!isEdit) {
        const collSel = wrap.querySelector("[name=collectionId]");
        const codeInput = wrap.querySelector("[name=code]");
        let lastAuto = String(codeInput?.value || "").trim();
        collSel?.addEventListener("change", () => {
          if (!codeInput) return;
          const cur = codeInput.value.trim();
          if (!cur || cur === lastAuto) {
            const p = collectionById(collSel.value);
            const next = nextCultureCode(state.cultures || [], p?.code || "");
            codeInput.value = next;
            lastAuto = next;
          }
        });
      }
    },
    onSave: data => {
      if (!Array.isArray(state.cultures)) state.cultures = [];
      const collId = String(data.collectionId || "").trim();
      const parent = collectionById(collId);
      let code = String(data.code || "").trim();
      if (!code) {
        code = nextCultureCode(state.cultures, parent?.code || "");
      }
      if (!code) {
        toast("Informe o código da cultura.");
        return false;
      }

      const valStatus = CULTURE_VALIDATION.includes(data.validationStatus)
        ? data.validationStatus
        : CULTURE_VALIDATION[0];

      const recordFields = {
        collectionId: collId,
        code,
        startDate: String(data.startDate || "").trim() || hojeLocal(),
        method: String(data.method || "").trim() || CULTURE_METHODS[0],
        media: String(data.media || "").trim() || CULTURE_MEDIA[0],
        antibiotics: String(data.antibiotics || "").trim(),
        phase: String(data.phase || "").trim() || PHASE_RT,
        validationStatus: valStatus,
        matchesSource: valStatus,
        validation: valStatus,
        validationLocus: String(data.validationLocus || "").trim(),
        inpaFungosCode: String(data.inpaFungosCode || "").trim(),
        intlDupCode: String(data.intlDupCode || "").trim(),
        preservation: String(data.preservation || "").trim(),
        nextSubcultureDue: String(data.nextSubcultureDue || "").trim(),
        notes: String(data.notes || "").trim(),
      };

      if (isEdit) {
        if (!Array.isArray(cult.checks)) cult.checks = [];
        Object.assign(cult, recordFields);
      } else {
        state.cultures.push({
          id: uid(),
          ...recordFields,
          checks: [],
        });
      }

      if (collId) syncParentCollection(collId, prevInpaCode);
      if (prevCollId && prevCollId !== collId) syncParentCollection(prevCollId, prevInpaCode);
      refreshDynamicIsland();
      setTimeout(() => refreshDynamicIsland(), 0);
      toast(isEdit ? "Cultura atualizada" : "Cultura registrada");
    },
    onDelete: isEdit
      ? () => {
          const idx = (state.cultures || []).findIndex(c => c && c.id === cult.id);
          if (idx >= 0) state.cultures.splice(idx, 1);
          if (prevCollId) syncParentCollection(prevCollId, prevInpaCode);
          refreshDynamicIsland();
          setTimeout(() => refreshDynamicIsland(), 0);
          toast("Cultura excluída");
        }
      : undefined,
  });
}

/* ================= export 3: openCultureCheckModal ================= */

export function openCultureCheckModal(cultId) {
  const cult = (state.cultures || []).find(c => c && c.id === cultId);
  if (!cult) {
    toast("Cultura não encontrada.");
    return;
  }

  const today = hojeLocal();
  const info = cultureIncubationInfo(cult, today);
  const parent = collectionById(cult.collectionId);
  const prev = sortedChecksDesc(cult)[0] || null;
  const origPhase = cult.phase || PHASE_RT;

  openModal({
    title: `Checar cultura · ${cult.code || "Cultura"} (Sem ${info.week}/12)`,
    values: {
      d: today,
      s: "crescimento lento",
      phase: origPhase,
      n: "",
    },
    dirtyLists: ["cultures", "collections"],
    saveViews: ["acervo", "hoje", "coll", "dash"],
    fields: [
      { key: "d", label: "Data da checagem", type: "date", half: true, required: true, default: today },
      { key: "s", label: "Status observado", type: "select", half: true, options: CULTURE_CHECK_STATUS.map(v => [v, v]) },
      { key: "phase", label: "Fase (transição opcional)", type: "select", options: CULTURE_PHASES.map(v => [v, v]) },
      { key: "n", label: "Nota curta de observação", type: "textarea" },
    ],
    onOpen: wrap => {
      const summary = document.createElement("div");
      summary.className = `callout${info.isOverdue ? " crit" : info.isWeek12Prompt ? " warn" : ""}`;
      summary.innerHTML = `
        <div>
          <b>${esc(cult.code || "")}</b>
          ${parent?.code ? ` · Espécime <b>${esc(parent.code)}</b>` : ""}
          · <b>Sem ${info.week}/12</b> · ${esc(cult.media || "—")}
        </div>
        <div style="margin-top:3px;">
          ${prev
            ? `Última checagem: <b>${fmtDate(prev.d)}</b> (Sem ${esc(prev.wk ?? "?")}) · ${esc(prev.s || "—")}${prev.n ? ` — ${esc(prev.n)}` : ""}`
            : `Primeira checagem desde o isolamento em ${fmtDate(cult.startDate)}.`}
        </div>`;
      wrap.prepend(summary);

      const noteEl = wrap.querySelector("[name=n]");
      if (noteEl) noteEl.placeholder = "Ex.: hifas hialinas emergindo dos ascósporos; sem contaminação.";

      const statusSel = wrap.querySelector("[name=s]");
      const phaseSel = wrap.querySelector("[name=phase]");
      let manualPhase = false;

      phaseSel?.addEventListener("change", () => {
        manualPhase = true;
      });

      statusSel?.addEventListener("change", () => {
        if (!phaseSel || manualPhase) return;
        const st = statusSel.value;
        let suggested = origPhase;
        if (st === "germinação" && origPhase === PHASE_RT) {
          suggested = PHASE_BOD;
        } else if (st === "pura" && origPhase !== PHASE_DEPOSITADA) {
          suggested = PHASE_PURA;
        }
        if (phaseSel.value !== suggested) {
          phaseSel.value = suggested;
          phaseSel.classList.remove("ajustado");
          void phaseSel.offsetWidth;
          phaseSel.classList.add("ajustado");
        }
      });
    },
    onSave: data => {
      const d = String(data.d || "").trim() || hojeLocal();
      const s = String(data.s || "").trim() || "crescimento lento";
      const n = String(data.n || "").trim();
      const nextPhase = String(data.phase || "").trim() || origPhase;
      const wk = cultureIncubationInfo(cult, d).week;

      if (!Array.isArray(cult.checks)) cult.checks = [];
      cult.checks.push({ d, wk, s, n });
      if (nextPhase && nextPhase !== cult.phase) {
        cult.phase = nextPhase;
      }
      if (cult.collectionId) {
        syncParentCollection(cult.collectionId, cult.inpaFungosCode);
      }
      refreshDynamicIsland();
      setTimeout(() => refreshDynamicIsland(), 0);
      toast("Checagem registrada");
    },
  });
}

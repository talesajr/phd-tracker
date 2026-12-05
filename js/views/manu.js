/* ================= aba: manuscritos, checklist global e taxonomia integrativa ================= */
import {
  FOSSIL_CALIBRATIONS,
  MANUSCRIPT_TEMPLATES,
  OA_STRATEGIES,
  evaluateTaxonReadiness,
} from "../../data/checklist-helpers.js";
import { STAGES } from "../config.js";
import { esc, normTxt, uid } from "../norm.js";
import {
  collectionById,
  cophylogenyStats,
  culturesForCollection,
  getSetting,
  lsGet,
  lsSet,
  save,
  setSetting,
  state,
} from "../state.js";
import {
  $,
  animateNumbers,
  bindHoverExpand,
  markDirty,
  openModal,
  registerView,
  renderDirty,
  renderRollingNumber,
  toast,
} from "../ui.js";
import {
  getChecklistStats,
  normalizeCulturesForReadiness,
  normalizeTaxonForReadiness,
  openImageJModal,
  openTaxonEditor,
  renderChecklist,
  renderTaxa,
} from "./taxonomy.js";

const PREF_MANU_SUB = "phd-manu-sub";
const VALID_SUBS = new Set(["manu", "checklist", "taxa"]);
const SUB_ALIASES = {
  manu: "manu",
  manuscritos: "manu",
  checklist: "checklist",
  taxa: "taxa",
  taxons: "taxa",
};
const OA_BY_ID = Object.fromEntries(OA_STRATEGIES.map(o => [o.id, o]));

const SUB_HINTS = {
  manu: "Passe o cursor ou clique num painel para expandir; arraste a barra para atualizar o progresso.",
  checklist: "40 espécies descritas de Ophiocordyceps em Hemiptera (Apêndice 1). Clique numa linha para anotar tipo, GenBank e datasets.",
  taxa: "Espécies candidatas (sp. nov.) e táxons focais — concordância integrativa, prontidão ICN/MycoBank e morfometria ImageJ2.",
};

let manuSub = (() => {
  const saved = lsGet(PREF_MANU_SUB);
  return VALID_SUBS.has(saved) ? saved : "manu";
})();

let fossilsOpen = false;
let activeHxIdx = 0;
const progDebounceTimers = new Map();
const PROG_DEBOUNCE_MS = 240;

function normalizeManuSub(raw) {
  const key = String(raw || "").trim().toLowerCase();
  return SUB_ALIASES[key] || null;
}

export function setManuSub(sub) {
  const normalized = normalizeManuSub(sub);
  if (!normalized || !VALID_SUBS.has(normalized)) return;
  manuSub = normalized;
  lsSet(PREF_MANU_SUB, normalized);
}

export function manuFields() {
  return [
    { key: "title", label: "Título", required: true },
    { key: "period", label: "Período previsto", half: true },
    { key: "journals", label: "Periódicos-alvo", half: true },
    {
      key: "oaStrategy",
      label: "Estratégia de Acesso Aberto (OA)",
      type: "select",
      half: true,
      options: [["", "— (não definida)"], ...OA_STRATEGIES.map(o => [o.id, o.label])],
    },
    {
      key: "templateKey",
      label: "Vínculo com manuscrito do projeto (métricas ao vivo)",
      type: "select",
      half: true,
      options: [
        ["", "— (detecção automática / personalizado)"],
        ["ms1", "MS 1 · Taxonomia integrativa (Obj. 1–2)"],
        ["ms2", "MS 2 · Origem, datação & biogeografia (Obj. 3–4)"],
        ["ms3", "MS 3 · Cofilogenia & host switching (Obj. 3, 5)"],
      ],
    },
    { key: "notes", label: "Escopo / notas", type: "textarea" },
  ];
}

/* ================= Calibrações fósseis (Dataset 1 — Obj. 3) ================= */

function getFossilCalibMap() {
  const raw = getSetting("fossilCalib", {});
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

function countReadyFossils(map = getFossilCalibMap()) {
  return FOSSIL_CALIBRATIONS.filter(fc => Boolean(map[fc.id])).length;
}

export function renderFossils() {
  const box = $("#manu-fossils");
  if (!box) return;
  box.classList.remove("card", "fossil-box");
  const map = getFossilCalibMap();
  const done = countReadyFossils(map);
  const total = FOSSIL_CALIBRATIONS.length;
  const badgeCls = done === total ? "b-good" : "b-warn";

  box.innerHTML = `
    <details class="calm-details fossil-details" data-fossil-details ${fossilsOpen ? "open" : ""}>
      <summary>
        <span>Dataset 1 — Calibrações Fósseis Obrigatórias <span class="coords">(Obj. 3)</span></span>
        <span class="badge ${badgeCls}" style="margin-left:auto; margin-right:6px;"><i></i>${done}/${total} ${done === 1 ? "clado" : "clados"}</span>
      </summary>
      <div class="calm-details-body">
        <div class="fossil-grid" style="margin-top:0; padding-top:0; border-top:0;">
          ${FOSSIL_CALIBRATIONS.map(fc => {
            const checked = Boolean(map[fc.id]);
            return `<label class="fossil-item${checked ? " done" : ""}">
              <input type="checkbox" data-fossil-id="${esc(fc.id)}" ${checked ? "checked" : ""}>
              <span class="fossil-body">
                <span class="fossil-title">${esc(fc.label)}</span>
                <span class="fossil-meta">→ ${esc(fc.clade)}</span>
                <small>${esc(fc.reference)}</small>
              </span>
            </label>`;
          }).join("")}
        </div>
      </div>
    </details>`;
}

/* ================= Prontidão ao vivo dos Manuscritos 1–3 ================= */

function resolveManuscriptKind(m) {
  if (m?.templateKey === "ms1" || m?.templateKey === "ms2" || m?.templateKey === "ms3") {
    return m.templateKey;
  }
  const t = normTxt(m?.title || "");
  if (!t) return "";
  if (/(cospeciat|cophylog|cofilogen|host switch|troca de hospedeiro|coevolu)/.test(t)) return "ms3";
  if (/(origin|diversif|dispers|filogen|biogeog|datacao|dating)/.test(t)) return "ms2";
  if (/(taxonom|especie|species|nov\b|integrative|tratamento)/.test(t)) return "ms1";
  return "";
}

function evaluateScopedTaxaReadiness(manuscriptId) {
  const allTaxa = (state.taxa || []).filter(Boolean);
  const scoped = allTaxa.filter(t => !t.manuscriptId || t.manuscriptId === manuscriptId);
  const list = scoped.length ? scoped : allTaxa;
  let ready = 0;
  for (const t of list) {
    const linkedColls = (Array.isArray(t.collectionIds) ? t.collectionIds : [])
      .map(collectionById)
      .filter(Boolean);
    const seen = new Set();
    const linkedCults = [];
    linkedColls.forEach(c => {
      culturesForCollection(c.id).forEach(cu => {
        if (cu && cu.id && !seen.has(cu.id)) {
          seen.add(cu.id);
          linkedCults.push(cu);
        }
      });
    });
    const res = evaluateTaxonReadiness(
      normalizeTaxonForReadiness(t),
      linkedColls,
      normalizeCulturesForReadiness(linkedCults),
    );
    if (res.readyForPublication) ready += 1;
  }
  return { total: list.length, ready };
}

function renderDeliverableMetrics(m, cophStats, fossilDone, ckStats) {
  const kind = resolveManuscriptKind(m);
  if (!kind) return "";

  const kv = (label, value, tone = "", title = "") =>
    `<span${title ? ` title="${esc(title)}"` : ""}>${esc(label)} <b${tone ? ` class="${tone}"` : ""}>${esc(value)}</b></span>`;

  const items = [];
  if (kind === "ms1") {
    const { total, ready } = evaluateScopedTaxaReadiness(m.id);
    items.push(kv(
      "spp. nov. prontas",
      `${ready}/${total}`,
      total > 0 && ready === total ? "ms-ok" : "",
      "Espécies candidatas com prontidão ICN/MycoBank completa (evaluateTaxonReadiness)",
    ));
    items.push(kv(
      "Culturas validadas",
      String(cophStats.validatedCultures),
      cophStats.validatedCultures > 0 ? "ms-ok" : "",
      "Culturas de Hemiptera confirmadas por sequência",
    ));
    items.push(kv(
      "INPA-Fungos",
      String(cophStats.inpaFungos),
      cophStats.inpaFungos > 0 ? "ms-ok" : "",
      "Culturas depositadas na coleção INPA-Fungos",
    ));
  } else if (kind === "ms2") {
    items.push(kv(
      "Genomas fungo",
      String(cophStats.fungusGenome),
      cophStats.fungusGenome > 0 ? "ms-ok" : "",
      "Espécimes Hemiptera com genoma fúngico sequenciado/montado/BUSCO/GenBank",
    ));
    items.push(kv(
      "Seqs/NCBI",
      String(cophStats.publicSeqs),
      cophStats.publicSeqs > 0 ? "ms-ok" : "",
      "Coletas Hemiptera com acessos GenBank ou genoma depositado",
    ));
    items.push(kv(
      "Fósseis",
      `${fossilDone}/${FOSSIL_CALIBRATIONS.length}`,
      fossilDone === FOSSIL_CALIBRATIONS.length ? "ms-ok" : "ms-warn",
      "Clados das 2 calibrações fósseis obrigatórias no Dataset 1 (Obj. 3)",
    ));
    if (ckStats.dataset1Count > 0) {
      items.push(kv(
        "Dataset 1",
        `${ckStats.dataset1Count}/${ckStats.total}`,
        "",
        "Espécies do Checklist Global marcadas para o Dataset 1",
      ));
    }
  } else if (kind === "ms3") {
    items.push(kv(
      "Pares cofilogenia",
      String(cophStats.pairedReady),
      cophStats.pairedReady > 0 ? "ms-ok" : "ms-warn",
      "Cadáveres Hemiptera com genoma fúngico montado + genoma hospedeiro pronto (Obj. 5)",
    ));
    items.push(kv(
      "DNA hosp.",
      String(cophStats.hostDna),
      "",
      "Extrações de DNA do hospedeiro Hemiptera concluídas",
    ));
    items.push(kv(
      "Genomas hosp.",
      String(cophStats.hostGenome),
      cophStats.hostGenome > 0 ? "ms-ok" : "",
      "Genomas de hospedeiros Hemiptera sequenciados/montados",
    ));
  }

  return items.length
    ? `<div class="ms-metrics">${items.join(`<span aria-hidden="true" style="color:var(--baseline);">·</span>`)}</div>`
    : "";
}

function oaBadgeHtml(m) {
  const oa = m?.oaStrategy ? OA_BY_ID[m.oaStrategy] : null;
  if (!oa) return "";
  const txt = oa.id === "capes_padict" ? oa.label : oa.shortLabel;
  return `<span class="badge oa-badge ${oa.tone}" title="${esc(oa.label + " — " + oa.costNote)}"><i></i>${esc(txt)}</span>`;
}

function shortManuscriptLabel(m, idx) {
  const kind = resolveManuscriptKind(m);
  if (kind === "ms1") return "MS 1 · Taxonomia";
  if (kind === "ms2") return "MS 2 · Filogenômica";
  if (kind === "ms3") return "MS 3 · Cofilogenia";
  const raw = String(m?.title || "").trim().replace(/^MS\s*\d+\s*[:·—–-]\s*/i, "");
  const short = raw.length > 20 ? raw.slice(0, 19).trimEnd() + "…" : raw;
  return short ? `MS ${idx + 1} · ${short}` : `MS ${idx + 1}`;
}

function renderManuHoverPanel(m, idx, isActive, cophStats, fossilDone, ckStats) {
  const num = String(idx + 1).padStart(2, "0");
  const shortLabel = shortManuscriptLabel(m, idx);
  const oaHtml = oaBadgeHtml(m);
  const metricsHtml = renderDeliverableMetrics(m, cophStats, fossilDone, ckStats);
  const pct = Number(m.progress ?? 0);
  const pctTone = pct >= 100 ? " b-good" : pct > 0 ? " b-blue" : "";

  return `
    <article class="hx-panel${isActive ? " is-active" : ""}" data-manu-id="${esc(m.id)}" tabindex="0">
      <div class="hx-collapsed">
        <span class="code-mono" style="font-size:12px; font-weight:700; color:var(--muted);">${num}</span>
        <span class="hx-vertical-title">${esc(shortLabel)}</span>
        <span class="badge${pctTone}" data-hx-pct style="font-family:var(--font-mono); font-variant-numeric:tabular-nums;">${pct}%</span>
      </div>
      <div class="hx-body">
        <div style="display:flex; flex-direction:column; gap:10px; min-width:0;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; min-width:0;">
              <span class="code-mono" style="font-size:11.5px; font-weight:700; color:var(--accent-deep);">${num} · ${esc(shortLabel)}</span>
              ${oaHtml}
            </div>
            <span class="code-mono" style="font-size:14px; font-weight:700; color:var(--ink-1);">${renderRollingNumber(`${pct}%`, { cls: "hx-pct-roll", key: `manu-pct-${m.id}` }).replace("<span ", '<span data-hx-roll-pct ')}</span>
          </div>
          <h4 style="margin:0; font-size:16px; font-weight:650; line-height:1.35; color:var(--ink-1); overflow-wrap:anywhere;">${esc(m.title)}</h4>
          <div class="meta" style="font-size:12.5px; color:var(--ink-2); overflow-wrap:anywhere;">
            <b>${esc(m.period || "Período não definido")}</b>${m.journals ? ` · ${esc(m.journals)}` : ""}
          </div>
          ${metricsHtml}
        </div>
        <div style="display:flex; flex-direction:column; gap:10px; min-width:0;">
          <div class="pbar" style="height:4px;"><i style="width:${pct}%"></i></div>
          <div class="prog-row">
            <select class="stage-select" data-stage="${esc(m.id)}" aria-label="Estágio do manuscrito">
              ${STAGES.map(s => `<option value="${s}" ${s === m.stage ? "selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}
            </select>
            <input type="range" min="0" max="100" step="5" value="${pct}" data-prog="${esc(m.id)}" aria-label="Progresso percentual">
            <span class="pct">${pct}%</span>
          </div>
          ${m.notes ? `<details class="inline-disclosure"><summary>Escopo e notas</summary><div class="inline-disclosure-body">${esc(m.notes)}</div></details>` : ""}
          <div class="foot" style="display:flex; justify-content:flex-end; padding-top:4px; margin-top:0; border-top:0;">
            <button type="button" class="btn ghost sm" data-edit-manu="${esc(m.id)}">Editar</button>
          </div>
        </div>
      </div>
    </article>`;
}

function renderManuFallbackCard(m, cophStats, fossilDone, ckStats) {
  const oaHtml = oaBadgeHtml(m);
  const metricsHtml = renderDeliverableMetrics(m, cophStats, fossilDone, ckStats);
  const pct = Number(m.progress ?? 0);
  return `<div class="card ecard">
    <div class="top">
      <h4>${esc(m.title)}</h4>
      ${oaHtml}
    </div>
    <div class="meta">
      <b>${esc(m.period || "Período não definido")}</b>${m.journals ? ` · ${esc(m.journals)}` : ""}
    </div>
    ${metricsHtml}
    <div class="pbar" style="height:3px;"><i style="width:${pct}%"></i></div>
    <div class="prog-row">
      <select class="stage-select" data-stage="${esc(m.id)}" aria-label="Estágio do manuscrito">
        ${STAGES.map(s => `<option value="${s}" ${s === m.stage ? "selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}
      </select>
      <input type="range" min="0" max="100" step="5" value="${pct}" data-prog="${esc(m.id)}" aria-label="Progresso percentual">
      <span class="pct">${pct}%</span>
    </div>
    ${m.notes ? `<details class="inline-disclosure"><summary>Escopo e notas</summary><div class="inline-disclosure-body">${esc(m.notes)}</div></details>` : ""}
    <div class="foot"><button type="button" class="btn ghost sm" data-edit-manu="${esc(m.id)}">Editar</button></div>
  </div>`;
}

function syncProgressVisuals(card, val) {
  if (!card) return;
  const pctEl = card.querySelector(".pct");
  const barEl = card.querySelector(".pbar > i");
  const hxPct = card.querySelector("[data-hx-pct]");
  const rollEl = card.querySelector("[data-hx-roll-pct]");
  if (pctEl) pctEl.textContent = val + "%";
  if (barEl) barEl.style.width = val + "%";
  if (hxPct) {
    hxPct.textContent = val + "%";
    hxPct.className = `badge${val >= 100 ? " b-good" : val > 0 ? " b-blue" : ""}`;
  }
  if (rollEl) {
    rollEl.dataset.rollVal = val + "%";
    animateNumbers(rollEl);
  }
}

export function renderManuCards() {
  const wrap = $("#manu-cards");
  if (!wrap) return;
  const list = (state.manuscripts || []).filter(Boolean);
  if (!list.length) {
    wrap.classList.add("grid", "cols-2");
    wrap.innerHTML = `<div class="card empty" style="grid-column:1 / -1; display:flex; flex-direction:column; align-items:center; gap:10px;">
      <div>Nenhum manuscrito cadastrado ainda.</div>
      <button type="button" class="btn ghost sm" data-load-ms-inline>Carregar MS 1–3 do projeto</button>
    </div>`;
    return;
  }

  const cophStats = cophylogenyStats(true);
  const fossilDone = countReadyFossils();
  const ckStats = getChecklistStats();

  // Skiper Hover-Expand Panels para 2..4 manuscritos; fallback limpo para .ecard grid quando 1 ou >= 5
  const useHoverDeck = list.length >= 2 && list.length <= 4;
  if (useHoverDeck) {
    if (activeHxIdx < 0 || activeHxIdx >= list.length) activeHxIdx = 0;
    wrap.classList.remove("grid", "cols-2");
    wrap.innerHTML = `
      <div class="hx-deck" data-manu-hx-deck>
        ${list.map((m, idx) => renderManuHoverPanel(m, idx, idx === activeHxIdx, cophStats, fossilDone, ckStats)).join("")}
      </div>`;
    const deck = wrap.querySelector("[data-manu-hx-deck]");
    if (deck) {
      bindHoverExpand(deck, {
        activeIndex: activeHxIdx,
        onActivate: (_panel, idx) => { activeHxIdx = idx; },
      });
      animateNumbers(deck);
    }
    return;
  }

  wrap.classList.add("grid", "cols-2");
  wrap.innerHTML = list.map(m => renderManuFallbackCard(m, cophStats, fossilDone, ckStats)).join("");
}

/* ================= Carregamento idempotente de MS 1–3 ================= */

function allProposalManuscriptsLoaded() {
  const list = state.manuscripts || [];
  return MANUSCRIPT_TEMPLATES.every(tpl => {
    const tplNorm = normTxt(tpl.title);
    return list.some(m => m && (m.templateKey === tpl.id || (normTxt(m.title || "") === tplNorm)));
  });
}

export function loadProposalManuscripts() {
  if (!Array.isArray(state.manuscripts)) state.manuscripts = [];
  let added = 0;

  for (const tpl of MANUSCRIPT_TEMPLATES) {
    const tplNorm = normTxt(tpl.title);
    const exists = state.manuscripts.some(m => {
      if (!m) return false;
      if (m.templateKey === tpl.id) return true;
      const mNorm = normTxt(m.title || "");
      if (mNorm && mNorm === tplNorm) return true;
      return false;
    });
    if (exists) continue;
    state.manuscripts.push({
      id: uid(),
      templateKey: tpl.id,
      title: tpl.title,
      period: tpl.period,
      journals: tpl.journals,
      oaStrategy: tpl.defaultOaStrategy || "capes_padict",
      stage: "planejamento",
      progress: 0,
      notes: tpl.scope || "",
    });
    added += 1;
  }

  if (!added) {
    toast("Os 3 manuscritos do projeto (MS 1–3) já estão carregados.");
    return 0;
  }

  save({ dirtyLists: ["manuscripts"], views: ["pesquisa", "hoje", "manu", "dash"] });
  markDirty(["pesquisa", "hoje", "manu", "dash"]);
  renderDirty();
  toast(`${added} ${added === 1 ? "manuscrito do projeto carregado" : "manuscritos do projeto carregados"} (MS 1–3).`);
  return added;
}

/* ================= render principal da aba ================= */

export function renderManu() {
  const seg = $("#manu-seg");
  if (seg) {
    seg.querySelectorAll("button[data-sub]").forEach(btn => {
      const active = btn.dataset.sub === manuSub;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
  }

  const paneManu = $("#manu-pane");
  const paneChecklist = $("#manu-checklist");
  const paneTaxa = $("#manu-taxa");
  if (paneManu) paneManu.hidden = manuSub !== "manu";
  if (paneChecklist) paneChecklist.hidden = manuSub !== "checklist";
  if (paneTaxa) paneTaxa.hidden = manuSub !== "taxa";

  const btnAddTaxon = $("#btn-add-taxon");
  const btnAddManu = $("#btn-add-manu");
  const btnLoadMs = $("#btn-load-ms");
  if (btnAddTaxon) btnAddTaxon.hidden = manuSub !== "taxa";
  if (btnAddManu) btnAddManu.hidden = manuSub !== "manu";
  if (btnLoadMs) btnLoadMs.hidden = manuSub !== "manu" || allProposalManuscriptsLoaded();

  const hint = $("#manu-hint");
  if (hint && SUB_HINTS[manuSub]) hint.textContent = SUB_HINTS[manuSub];

  if (manuSub === "checklist") {
    renderChecklist(paneChecklist);
  } else if (manuSub === "taxa") {
    renderTaxa(paneTaxa);
  } else {
    renderFossils();
    renderManuCards();
  }
}

let inited = false;
export function initManu() {
  if (inited) return;
  inited = true;
  registerView("pesquisa", renderManu);
  registerView("manu", renderManu);

  $("#manu-seg")?.addEventListener("click", e => {
    const btn = e.target.closest("button[data-sub]");
    if (!btn) return;
    const sub = normalizeManuSub(btn.dataset.sub);
    if (!sub || !VALID_SUBS.has(sub) || sub === manuSub) return;
    setManuSub(sub);
    renderManu();
  });

  $("#btn-imagej")?.addEventListener("click", () => openImageJModal(null));
  $("#btn-add-taxon")?.addEventListener("click", () => openTaxonEditor(null));
  $("#btn-load-ms")?.addEventListener("click", () => loadProposalManuscripts());

  $("#manu-fossils")?.addEventListener("toggle", e => {
    if (e.target.matches("[data-fossil-details]")) {
      fossilsOpen = e.target.open;
    }
  }, true);

  $("#manu-fossils")?.addEventListener("change", e => {
    const fid = e.target?.dataset?.fossilId;
    if (!fid) return;
    const next = { ...getFossilCalibMap(), [fid]: Boolean(e.target.checked) };
    setSetting("fossilCalib", next, { views: ["pesquisa", "manu"] });
    renderFossils();
    renderManuCards();
  });

  $("#manu-cards")?.addEventListener("input", e => {
    const id = e.target?.dataset?.prog;
    if (!id) return;
    const val = Number(e.target.value);
    syncProgressVisuals(e.target.closest(".hx-panel, .ecard"), val);
    const m = state.manuscripts.find(x => x && x.id === id);
    if (!m) return;
    m.progress = val;
    const prevTimer = progDebounceTimers.get(id);
    if (prevTimer) clearTimeout(prevTimer);
    progDebounceTimers.set(id, setTimeout(() => {
      progDebounceTimers.delete(id);
      save({ dirtyLists: ["manuscripts"], views: ["hoje", "dash"] });
    }, PROG_DEBOUNCE_MS));
  });

  $("#manu-cards")?.addEventListener("change", e => {
    if (e.target.dataset.prog) {
      const id = e.target.dataset.prog;
      const pending = progDebounceTimers.get(id);
      if (pending) {
        clearTimeout(pending);
        progDebounceTimers.delete(id);
      }
      const val = Number(e.target.value);
      syncProgressVisuals(e.target.closest(".hx-panel, .ecard"), val);
      const m = state.manuscripts.find(x => x && x.id === id);
      if (m) {
        m.progress = val;
        save({ dirtyLists: ["manuscripts"], views: ["hoje", "dash"] });
      }
    } else if (e.target.dataset.stage) {
      const m = state.manuscripts.find(x => x && x.id === e.target.dataset.stage);
      if (m) {
        m.stage = e.target.value;
        save({ dirtyLists: ["manuscripts"], views: ["hoje", "dash"] });
      }
    }
  });

  $("#manu-cards")?.addEventListener("click", e => {
    if (e.target.closest("[data-load-ms-inline]")) {
      loadProposalManuscripts();
      return;
    }
    const id = e.target.closest("[data-edit-manu]")?.dataset.editManu;
    if (!id) return;
    const m = state.manuscripts.find(x => x && x.id === id);
    if (!m) return;
    openModal({
      title: "Editar manuscrito",
      fields: manuFields(),
      values: m,
      dirtyLists: ["manuscripts"],
      saveViews: ["pesquisa", "hoje", "manu", "dash"],
      onSave: d => {
        const title = String(d.title || "").trim();
        if (!title) { toast("Preencha o título do manuscrito."); return false; }
        Object.assign(m, d, { title });
      },
      onDelete: () => { state.manuscripts = state.manuscripts.filter(x => x.id !== id); },
    });
  });

  $("#btn-add-manu")?.addEventListener("click", () => {
    openModal({
      title: "Novo manuscrito",
      fields: manuFields(),
      dirtyLists: ["manuscripts"],
      saveViews: ["pesquisa", "hoje", "manu", "dash"],
      onSave: d => {
        const title = String(d.title || "").trim();
        if (!title) { toast("Preencha o título do manuscrito."); return false; }
        state.manuscripts.push({ id: uid(), stage: "planejamento", progress: 0, ...d, title });
      },
    });
  });

  if (typeof window !== "undefined") {
    window.addEventListener("phd:manu-sub", e => {
      const raw = typeof e?.detail === "string" ? e.detail : e?.detail?.sub;
      const sub = normalizeManuSub(raw);
      if (sub && VALID_SUBS.has(sub)) {
        setManuSub(sub);
        markDirty(["pesquisa", "manu"]);
        renderManu();
      }
    });
  }
}

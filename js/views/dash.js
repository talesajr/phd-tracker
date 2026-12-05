/* ================= aba: painel (dashboard) ================= */
import {
  CURQ,
  GRANT_STATUS,
  LOCI,
  PREF_DASH_LAB_HEMI,
  qLabel,
  TRIP_STATUS,
} from "../config.js";
import { ehHemiptera, esc, fmtDate, hojeLocal } from "../norm.js";
import { cophylogenyStats, lsGet, lsSet, state } from "../state.js";
import { $, icon, registerView, switchView, tripTypeIcon } from "../ui.js";
import { openCultureCheckModal } from "./cultures.js";
import {
  getActionQueue,
  openPermitEditor,
  openSiteDossier,
  openTripPlanner,
} from "./dossier.js";

/* Progresso do laboratório: uma barra por etapa, dividida em concluído / em andamento / falhou.
 * A base dos loci são as coletas com DNA extraído (ou todas, enquanto nenhuma tiver).
 * Por padrão considera só espécimes em Hemiptera (foco do doutorado), igual ao Mapa. */
let dashLabSoHemiptera = lsGet(PREF_DASH_LAB_HEMI) !== "todos";
let filaAtual = [];

function openTripSub(subview) {
  switchView("trip");
  if (subview) {
    window.dispatchEvent(new CustomEvent("phd:trip-sub", { detail: subview }));
  }
}

function openCollSub(subview, extra = {}) {
  switchView("coll");
  if (subview) {
    window.dispatchEvent(new CustomEvent("phd:coll-sub", { detail: { sub: subview, ...extra } }));
  }
}

function runQueueAction(act) {
  if (!act || typeof act !== "object") return;
  const { view, subview, id, kind } = act;

  if (view === "coll") {
    const extra = {};
    if (id) extra.id = id;
    if (kind) extra.kind = kind;
    if (kind === "culture" || kind === "culture-check") extra.filter = "todas";
    openCollSub(subview || "mine", extra);
    if (kind === "culture-check" && id) {
      openCultureCheckModal(id);
    }
    return;
  }

  if (kind === "permit" || (!kind && view === "trip" && subview === "licencas" && id)) {
    openTripSub("licencas");
    if (id) {
      const permit = (state.permits || []).find(p => p && p.id === id);
      if (permit) openPermitEditor(permit);
    }
    return;
  }
  if (kind === "site" || (!kind && ((view === "trip" && subview === "locais" && id) || (view === "mapa" && id)))) {
    if (view === "mapa") switchView("mapa");
    else openTripSub(subview || "locais");
    if (id) openSiteDossier(id);
    return;
  }
  if (
    kind === "trip"
    || kind === "trip-planner"
    || kind === "checklist"
    || kind === "budget"
    || (!kind && view === "trip" && (!subview || subview === "expedicoes") && id)
  ) {
    const targetSub = subview || "expedicoes";
    openTripSub(targetSub);
    // Só abre o planejador da expedição quando o alerta aponta para a expedição (não para a central de Licenças)
    if (id && targetSub !== "licencas") {
      const tab = kind === "checklist" ? "checklist" : kind === "budget" ? "orcamento" : undefined;
      openTripPlanner(id, tab);
    }
    return;
  }
  if (view === "trip") {
    openTripSub(subview || "expedicoes");
    return;
  }
  if (view) switchView(view);
}

export function renderDashFila() {
  const listEl = $("#dash-fila");
  const subEl = $("#dash-fila-sub");
  if (!listEl) return;
  const raw = getActionQueue();
  filaAtual = Array.isArray(raw) ? raw : [];
  const nErr = filaAtual.filter(x => x && x.severity === "err").length;

  if (subEl) {
    if (!filaAtual.length) {
      subEl.textContent = "";
    } else {
      const base = `${filaAtual.length} ${filaAtual.length === 1 ? "pendência" : "pendências"} nos próximos 45d`;
      subEl.textContent = nErr ? `${base} · ${nErr} ${nErr === 1 ? "urgente" : "urgentes"}` : base;
    }
  }

  if (!filaAtual.length) {
    listEl.innerHTML = `<div class="fila-empty">Tudo em dia nesta semana · sem pendências nos próximos 45d</div>`;
    return;
  }

  const sevMeta = {
    err: ["b-crit", "Urgente"],
    warn: ["b-warn", "Atenção"],
    info: ["b-blue", "Aviso"],
  };
  const renderRow = (it, i) => {
    const [cls, lbl] = sevMeta[it?.severity] || sevMeta.info;
    return `<button type="button" class="fila-row" data-fila-idx="${i}">
      <span class="badge ${cls}"><i></i>${lbl}</span>
      <span class="fila-body">
        <span class="fila-title">${esc(it?.title || "")}</span>
        ${it?.detail ? `<span class="fila-detail">${esc(it.detail)}</span>` : ""}
      </span>
      ${it?.dueISO ? `<span class="when">${fmtDate(it.dueISO)}</span>` : ""}
    </button>`;
  };

  const visible = filaAtual.slice(0, 4);
  const overflow = filaAtual.slice(4);
  const moreHtml = overflow.length
    ? `<details class="inline-disclosure" style="margin-top:6px;">
        <summary>Ver mais ${overflow.length} ${overflow.length === 1 ? "pendência" : "pendências"}</summary>
        <div class="fila-list">${overflow.map((it, idx) => renderRow(it, idx + 4)).join("")}</div>
      </details>`
    : "";

  listEl.innerHTML = `<div class="fila-list">${visible.map((it, i) => renderRow(it, i)).join("")}</div>${moreHtml}`;
}

export function renderDashDeliverables() {
  const box = $("#dash-deliverables");
  if (!box) return;
  const st = cophylogenyStats(true);
  const tiles = [
    {
      sub: "cult",
      label: "Culturas validadas (INPA-Fungos)",
      value: `${st.inpaFungos}`,
      note: `${st.validatedCultures} ${st.validatedCultures === 1 ? "validada por seq." : "validadas por seq."}`,
      highlight: st.inpaFungos > 0 || st.validatedCultures > 0,
    },
    {
      sub: "mine",
      label: "Sequências & Genomas (NCBI)",
      value: `${st.publicSeqs}`,
      note: `${st.fungusGenome} ${st.fungusGenome === 1 ? "genoma fúngico pronto" : "genomas fúngicos prontos"}`,
      highlight: st.publicSeqs > 0 || st.fungusGenome > 0,
    },
    {
      sub: "mine",
      label: "Vouchers em coleções BR",
      value: `${st.depositedVouchers}`,
      note: `de ${st.total} ${st.total === 1 ? "espécime Hemiptera" : "espécimes Hemiptera"}`,
      highlight: st.depositedVouchers > 0,
    },
    {
      sub: "mine",
      label: "Pares Cofilogenia (Fungo + Hospedeiro)",
      value: `${st.pairedReady}`,
      note: st.pairedReady > 0 ? "Par fungo + hospedeiro pronto" : "Genomas pareados (Obj. 5)",
      highlight: st.pairedReady > 0,
    },
  ];
  box.innerHTML = tiles.map(t => `
    <button type="button" class="metric-cell clickable${t.highlight ? " highlight" : ""}" data-dash-coll-sub="${t.sub}">
      <span class="label">${esc(t.label)}</span>
      <span class="value">${esc(t.value)}</span>
      <span class="note">${esc(t.note)}</span>
    </button>`).join("");
}

export function renderDashLab() {
  const cb = $("#dash-lab-hemi");
  if (cb) cb.checked = dashLabSoHemiptera;
  const C = dashLabSoHemiptera ? state.collections.filter(ehHemiptera) : state.collections;
  const total = C.length;
  const stats = cophylogenyStats(dashLabSoHemiptera);
  const comDNA = stats.fungusDna;
  const conta = (k, v) => C.filter(c => c[k] === v).length;
  const linha = (rotulo, base, ok, meio, falha, legenda, extraCls = "") => {
    const pct = n => (base ? (100 * n / base).toFixed(1) : 0);
    return `<div class="lab-linha${extraCls ? " " + extraCls : ""}" title="${esc(legenda)}">
      <span class="lab-rot">${esc(rotulo)}</span>
      <span class="lab-barra" role="img" aria-label="${esc(legenda)}">
        ${ok ? `<i class="ok" style="width:${pct(ok)}%"></i>` : ""}${meio ? `<i class="meio" style="width:${pct(meio)}%"></i>` : ""}${falha ? `<i class="falha" style="width:${pct(falha)}%"></i>` : ""}
      </span>
      <span class="lab-num">${ok}<small>/${base}</small></span></div>`;
  };
  const baseLoci = comDNA || total;
  const htmlLoci = LOCI.map(([k, rot]) => {
    const seq = conta(k, "sequenciado"), pcr = conta(k, "PCR ok"), f = conta(k, "falhou");
    return linha(rot, baseLoci, seq, pcr, f, `${rot}: ${seq} sequenciados, ${pcr} com PCR ok, ${f} falharam, de ${baseLoci}`);
  }).join("");
  const cult = conta("culture", "isolada"), cultAnd = conta("culture", "em andamento"), cultF = conta("culture", "falhou");
  const gen = stats.fungusGenome;
  const genEnv = conta("genome", "enviado");
  const hostDnaOk = stats.hostDna;
  const hostDnaFail = conta("hostDna", "falhou");
  const hostSeqOk = stats.hostGenome;
  const hostSeqMid = conta("hostSeq", "Illumina enviado") + conta("hostSeq", "Sanger/COI");
  const hostSeqFail = conta("hostSeq", "falhou");
  const paired = stats.pairedReady;
  const comAcesso = stats.publicSeqs;
  const pctPaired = total ? (100 * paired / total).toFixed(1) : 0;
  const pairedTip = `Pares Cofilogenia (Obj. 5): ${paired} de ${total} coletas com genoma do fungo montado e hospedeiro sequenciado/montado`;

  $("#dash-lab").innerHTML = total ? `
    ${linha("Cultura", total, cult, cultAnd, cultF, `Culturas: ${cult} isoladas, ${cultAnd} em andamento, ${cultF} falharam, de ${total} coletas`)}
    ${linha("DNA Fungo", total, comDNA, 0, conta("dna", "falhou"), `DNA fúngico: ${comDNA} extraídos de ${total} coletas`)}
    ${htmlLoci}
    ${linha("Genoma Fungo", baseLoci, gen, genEnv, 0, `Genoma fúngico: ${gen} sequenciados/montados/BUSCO/GenBank, ${genEnv} enviados`)}
    <div class="lab-sep" aria-hidden="true"></div>
    ${linha("DNA Hospedeiro", total, hostDnaOk, 0, hostDnaFail, `DNA do hospedeiro: ${hostDnaOk} extraídos, ${hostDnaFail} falharam, de ${total} coletas`)}
    ${linha("Genoma Hospedeiro", total, hostSeqOk, hostSeqMid, hostSeqFail, `Genoma do hospedeiro: ${hostSeqOk} montados/sequenciados, ${hostSeqMid} enviados/COI, ${hostSeqFail} falharam, de ${total} coletas`)}
    <div class="lab-linha lab-cophylo" title="${esc(pairedTip)}">
      <span class="lab-rot">Pares Cofilogenia${paired > 0 ? ` <span class="cophylo-badge">Obj. 5</span>` : ""}</span>
      <span class="lab-barra" role="img" aria-label="${esc(pairedTip)}">
        ${paired ? `<i class="ok" style="width:${pctPaired}%"></i>` : ""}
      </span>
      <span class="lab-num"><b>${paired}</b><small>/${total}</small></span>
    </div>
    <div class="lab-legenda"><span><i class="ok"></i>concluído</span><span><i class="meio"></i>em andamento / PCR ok</span><span><i class="falha"></i>falhou</span>
      <span class="lab-gb">GenBank: <b>${comAcesso}</b> ${comAcesso === 1 ? "coleta" : "coletas"} com acesso</span></div>`
    : `<div class="fila-empty">${dashLabSoHemiptera && state.collections.length ? "Nenhuma coleta em Hemiptera ainda — desmarque “Só Hemiptera” para ver todas." : "Nenhuma coleta registrada ainda."}</div>`;
}

export function renderDash() {
  const defense = new Date(2030, 5, 30);
  const now = new Date();
  const daysLeft = Math.max(0, Math.round((defense - now) / 86400000));
  const totalCells = state.activities.reduce((s, a) => s + Object.keys(a.quarters).length, 0);
  const doneCells = state.activities.reduce((s, a) => s + Object.values(a.quarters).filter(v => v === "done").length, 0);
  const pctDone = totalCells ? Math.round(100 * doneCells / totalCells) : 0;
  const activeGrants = state.grants.filter(g => g.status === "ativo").length;
  const nextTrip = [...state.trips]
    .filter(t => t.start && t.start >= hojeLocal() && t.status !== "cancelada" && t.status !== "concluida")
    .sort((a, b) => a.start < b.start ? -1 : 1)[0];

  const nColl = state.collections.length;
  const nFoto = state.collections.filter(c => c.photographed === "sim").length;
  const nVou = state.collections.filter(c => c.voucher).length;
  const nHemi = state.collections.filter(c => (c.hostGroup || "").startsWith("Hemiptera")).length;

  $("#dash-tiles").innerHTML = `
    <button type="button" class="metric-cell clickable" data-dash-nav="cron">
      <span class="label">Cronograma · defesa</span>
      <span class="value">${pctDone}%</span>
      <span class="note">${doneCells}/${totalCells} células · ${daysLeft.toLocaleString("pt-BR")}d até jun/2030</span>
      <span class="pbar"><i style="width:${pctDone}%"></i></span>
    </button>
    <button type="button" class="metric-cell clickable" data-dash-nav="fund">
      <span class="label">Financiamentos ativos</span>
      <span class="value">${activeGrants}</span>
      <span class="note">de ${state.grants.length} ${state.grants.length === 1 ? "cadastrado" : "cadastrados"}</span>
    </button>
    <button type="button" class="metric-cell clickable" ${nextTrip ? `data-dash-trip="${esc(nextTrip.id)}"` : `data-dash-nav="trip"`}>
      <span class="label">Próxima viagem</span>
      <span class="value sm">${nextTrip ? esc(nextTrip.title) : "—"}</span>
      <span class="note">${nextTrip ? fmtDate(nextTrip.start) + (nextTrip.location ? " · " + esc(nextTrip.location) : "") : "nada agendado"}</span>
    </button>
    <button type="button" class="metric-cell clickable" data-dash-nav="coll">
      <span class="label">Coletas no acervo</span>
      <span class="value">${nColl}</span>
      <span class="note">${nHemi} Hemiptera · ${state.samples.length} em coleções</span>
    </button>`;

  renderDashFila();
  renderDashDeliverables();

  const nowActs = state.activities.filter(a => a.quarters[CURQ]);
  const milestoneMark = `<span class="milestone-mark" style="color:var(--ochre);margin-right:4px;" title="Marco importante">${icon("spark", { size: 12 })}</span>`;
  $("#dash-now").innerHTML = nowActs.map(a => `<div class="dash-item dash-link" role="button" tabindex="0" data-dash-nav="cron">
    <span class="badge ${a.quarters[CURQ] === "done" ? "b-good" : "b-blue"}"><i></i>${a.quarters[CURQ] === "done" ? "Feito" : "Em curso"}</span>
    <span class="what">${a.milestone ? milestoneMark : ""}${esc(a.name)}</span></div>`).join("")
    || `<div class="fila-empty">Nenhuma atividade planejada para ${qLabel(CURQ)}.</div>`;

  const upcoming = [...state.trips]
    .filter(t => t.status !== "cancelada" && t.status !== "concluida" && t.start)
    .sort((a, b) => a.start < b.start ? -1 : 1)
    .slice(0, 5);
  $("#dash-trips").innerHTML = upcoming.map(t => `<div class="dash-item dash-link" role="button" tabindex="0" data-dash-trip="${esc(t.id)}">
    <span class="when">${fmtDate(t.start)}</span>
    ${tripTypeIcon(t.type, { size: 14 })}
    <span class="what">${esc(t.title)}</span>
    <span class="badge ${TRIP_STATUS[t.status]?.[0] || ""}"><i></i>${TRIP_STATUS[t.status]?.[1] || t.status}</span></div>`).join("")
    || `<div class="fila-empty">Nenhuma viagem futura agendada.</div>`;

  $("#dash-manu").innerHTML = state.manuscripts.map(m => `<div class="mini-pbar dash-link" role="button" tabindex="0" data-dash-nav="manu">
    <span class="t" title="${esc(m.title)}">${esc(m.title)}</span>
    <span class="pbar"><i style="width:${m.progress}%"></i></span>
    <span class="pct">${m.progress}%</span></div>`).join("")
    || `<div class="fila-empty">Nenhum manuscrito cadastrado ainda.</div>`;

  $("#dash-fund").innerHTML = state.grants.map(g => `<div class="dash-item dash-link" role="button" tabindex="0" data-dash-nav="fund">
    <span class="badge ${GRANT_STATUS[g.status]?.[0] || ""}"><i></i>${GRANT_STATUS[g.status]?.[1] || g.status}</span>
    <span class="what">${esc(g.name)}</span>
    ${g.deadline ? `<span class="when">até ${fmtDate(g.deadline)}</span>` : ""}</div>`).join("")
    || `<div class="fila-empty">Nenhum financiamento cadastrado ainda.</div>`;

  const recent = [...state.collections].sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 5);
  $("#dash-coll").innerHTML = recent.map(c => {
    const idHtml = c.currentId
      ? `<em class="sp-name">${esc(c.currentId)}</em>`
      : `<span style="color:var(--ink-2);">${esc(c.hostGroup || "sem ID")}</span>`;
    return `<div class="dash-item dash-link" role="button" tabindex="0" data-dash-nav="coll">
      <span class="when">${esc(c.date || "—")}</span>
      <span class="what"><span class="code-mono">${esc(c.code || "?")}</span> · ${idHtml}</span>
      <span class="when">${esc(c.locality || "")}</span></div>`;
  }).join("")
    || `<div class="fila-empty">Nenhuma coleta registrada ainda.</div>`;

  $("#dash-acervo").innerHTML = `
    <div class="dash-item dash-link" role="button" tabindex="0" data-dash-coll-sub="mine"><span class="what">Coletas próprias</span><span class="code-mono">${nColl}</span></div>
    <div class="dash-item dash-link" role="button" tabindex="0" data-dash-coll-sub="mine"><span class="what">Em Hemiptera</span><span class="code-mono">${nHemi}</span></div>
    <div class="dash-item dash-link" role="button" tabindex="0" data-dash-coll-sub="mine"><span class="what">Fotografadas</span><span class="code-mono">${nFoto}</span></div>
    <div class="dash-item dash-link" role="button" tabindex="0" data-dash-coll-sub="mine"><span class="what">Com voucher de herbário</span><span class="code-mono">${nVou}</span></div>
    <div class="dash-item dash-link" role="button" tabindex="0" data-dash-coll-sub="ext"><span class="what">Amostras em coleções</span><span class="code-mono">${state.samples.length}</span></div>`;
  renderDashLab();
}

function handleDashActivate(target) {
  const filaBtn = target.closest("[data-fila-idx]");
  if (filaBtn) {
    const item = filaAtual[Number(filaBtn.dataset.filaIdx)];
    if (item?.action) runQueueAction(item.action);
    return;
  }
  const collSubBtn = target.closest("[data-dash-coll-sub]");
  if (collSubBtn) {
    openCollSub(collSubBtn.dataset.dashCollSub);
    return;
  }
  const tripRow = target.closest("[data-dash-trip]");
  if (tripRow) {
    const id = tripRow.dataset.dashTrip;
    openTripSub("expedicoes");
    if (id) openTripPlanner(id);
    return;
  }
  const nav = target.closest("[data-dash-nav]");
  if (nav) {
    switchView(nav.dataset.dashNav);
  }
}

let inited = false;
export function initDash() {
  if (inited) return;
  inited = true;
  registerView("dash", renderDash);

  $("#dash-lab-hemi")?.addEventListener("change", e => {
    dashLabSoHemiptera = e.target.checked;
    lsSet(PREF_DASH_LAB_HEMI, dashLabSoHemiptera ? "hemi" : "todos");
    renderDashLab();
  });

  const view = $("#view-dash");
  view?.addEventListener("click", e => handleDashActivate(e.target));
  view?.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.target.tagName === "BUTTON" || e.target.tagName === "INPUT") return;
    if (!e.target.closest("[data-dash-nav], [data-dash-trip], [data-fila-idx], [data-dash-coll-sub]")) return;
    e.preventDefault();
    handleDashActivate(e.target);
  });
}


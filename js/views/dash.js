/* ================= aba: painel (dashboard) ================= */
import {
  CURQ,
  GRANT_STATUS,
  LOCI,
  PREF_DASH_LAB_HEMI,
  qLabel,
  TRIP_STATUS,
  TRIP_TYPES,
} from "../config.js";
import { ehHemiptera, esc, fmtDate, hojeLocal } from "../norm.js";
import { lsGet, lsSet, state } from "../state.js";
import { $, registerView } from "../ui.js";

/* Progresso do laboratório: uma barra por etapa, dividida em concluído / em andamento / falhou.
 * A base dos loci são as coletas com DNA extraído (ou todas, enquanto nenhuma tiver).
 * Por padrão considera só espécimes em Hemiptera (foco do doutorado), igual ao Mapa. */
let dashLabSoHemiptera = lsGet(PREF_DASH_LAB_HEMI) !== "todos";

export function renderDashLab() {
  const cb = $("#dash-lab-hemi");
  if (cb) cb.checked = dashLabSoHemiptera;
  const C = dashLabSoHemiptera ? state.collections.filter(ehHemiptera) : state.collections;
  const total = C.length;
  const comDNA = C.filter(c => c.dna === "extraído").length;
  const conta = (k, v) => C.filter(c => c[k] === v).length;
  const linha = (rotulo, base, ok, meio, falha, legenda) => {
    const pct = n => (base ? (100 * n / base).toFixed(1) : 0);
    return `<div class="lab-linha" title="${esc(legenda)}">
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
  const gen = conta("genome", "montado") + conta("genome", "sequenciado"), genEnv = conta("genome", "enviado");
  const comAcesso = C.filter(c => String(c.genbank || "").trim()).length;
  $("#dash-lab").innerHTML = total ? `
    ${linha("Cultura", total, cult, cultAnd, cultF, `Culturas: ${cult} isoladas, ${cultAnd} em andamento, ${cultF} falharam, de ${total} coletas`)}
    ${linha("DNA", total, comDNA, 0, conta("dna", "falhou"), `DNA: ${comDNA} extraídos de ${total} coletas`)}
    ${htmlLoci}
    ${linha("Genoma", baseLoci, gen, genEnv, 0, `Genoma: ${gen} sequenciados ou montados, ${genEnv} enviados`)}
    <div class="lab-legenda"><span><i class="ok"></i>concluído</span><span><i class="meio"></i>em andamento / PCR ok</span><span><i class="falha"></i>falhou</span>
      <span class="lab-gb">GenBank: <b>${comAcesso}</b> ${comAcesso === 1 ? "coleta" : "coletas"} com acesso</span></div>`
    : `<div class="empty">${dashLabSoHemiptera && state.collections.length ? "Nenhuma coleta em Hemiptera ainda — desmarque “Só Hemiptera” para ver todas." : "Nenhuma coleta ainda."}</div>`;
}

export function renderDash() {
  const defense = new Date(2030, 5, 30);
  const now = new Date();
  const daysLeft = Math.max(0, Math.round((defense - now) / 86400000));
  const totalCells = state.activities.reduce((s, a) => s + Object.keys(a.quarters).length, 0);
  const doneCells = state.activities.reduce((s, a) => s + Object.values(a.quarters).filter(v => v === "done").length, 0);
  const pctDone = totalCells ? Math.round(100 * doneCells / totalCells) : 0;
  const activeGrants = state.grants.filter(g => g.status === "ativo").length;
  const nextTrip = [...state.trips].filter(t => t.start && t.start >= hojeLocal() && t.status !== "cancelada" && t.status !== "concluida").sort((a, b) => a.start < b.start ? -1 : 1)[0];

  $("#dash-tiles").innerHTML = `
    <div class="card tile"><div class="label">Até a defesa</div><div class="value">${daysLeft.toLocaleString("pt-BR")}</div><div class="note">dias · previsão jun/2030</div></div>
    <div class="card tile"><div class="label">Cronograma cumprido</div><div class="value">${pctDone}%</div><div class="note">${doneCells} de ${totalCells} células concluídas</div></div>
    <div class="card tile"><div class="label">Financiamentos ativos</div><div class="value">${activeGrants}</div><div class="note">de ${state.grants.length} cadastrados</div></div>
    <div class="card tile"><div class="label">Próxima viagem</div><div class="value" style="font-size:17px; line-height:1.3; margin-top:6px;">${nextTrip ? esc(nextTrip.title) : "—"}</div><div class="note">${nextTrip ? fmtDate(nextTrip.start) + " · " + esc(nextTrip.location) : "nada agendado"}</div></div>`;

  const nowActs = state.activities.filter(a => a.quarters[CURQ]);
  $("#dash-now").innerHTML = nowActs.map(a => `<div class="dash-item">
    <span class="badge ${a.quarters[CURQ] === "done" ? "b-good" : "b-blue"}"><i></i>${a.quarters[CURQ] === "done" ? "Feito" : "Em curso"}</span>
    <span class="what">${a.milestone ? "★ " : ""}${esc(a.name)}</span></div>`).join("")
    || `<div class="empty">Nenhuma atividade planejada para ${qLabel(CURQ)}.</div>`;

  const upcoming = [...state.trips].filter(t => t.status !== "cancelada" && t.status !== "concluida" && t.start).sort((a, b) => a.start < b.start ? -1 : 1).slice(0, 5);
  $("#dash-trips").innerHTML = upcoming.map(t => `<div class="dash-item">
    <span class="when">${fmtDate(t.start)}</span>
    <span class="what">${TRIP_TYPES[t.type]?.split(" ")[0] || ""} ${esc(t.title)}</span>
    <span class="badge ${TRIP_STATUS[t.status]?.[0] || ""}"><i></i>${TRIP_STATUS[t.status]?.[1] || t.status}</span></div>`).join("")
    || `<div class="empty">Nenhuma viagem futura.</div>`;

  $("#dash-manu").innerHTML = state.manuscripts.map(m => `<div class="mini-pbar">
    <span class="t" title="${esc(m.title)}">${esc(m.title)}</span>
    <span class="pbar"><i style="width:${m.progress}%"></i></span>
    <span class="pct">${m.progress}%</span></div>`).join("");

  $("#dash-fund").innerHTML = state.grants.map(g => `<div class="dash-item">
    <span class="badge ${GRANT_STATUS[g.status]?.[0] || ""}"><i></i>${GRANT_STATUS[g.status]?.[1] || g.status}</span>
    <span class="what">${esc(g.name)}</span>
    ${g.deadline ? `<span class="when">até ${fmtDate(g.deadline)}</span>` : ""}</div>`).join("");

  const recent = [...state.collections].sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 5);
  $("#dash-coll").innerHTML = recent.map(c => `<div class="dash-item">
    <span class="when">${esc(c.date || "—")}</span>
    <span class="what"><b>${esc(c.code || "?")}</b> · ${esc(c.currentId || c.hostGroup || "sem ID")}</span>
    <span class="when">${esc(c.locality || "")}</span></div>`).join("")
    || `<div class="empty">Nenhuma coleta registrada ainda.</div>`;

  const nColl = state.collections.length;
  const nFoto = state.collections.filter(c => c.photographed === "sim").length;
  const nVou = state.collections.filter(c => c.voucher).length;
  const nHemi = state.collections.filter(c => (c.hostGroup || "").startsWith("Hemiptera")).length;
  $("#dash-acervo").innerHTML = `
    <div class="dash-item"><span class="what">Coletas próprias</span><b>${nColl}</b></div>
    <div class="dash-item"><span class="what">— em Hemiptera</span><b>${nHemi}</b></div>
    <div class="dash-item"><span class="what">— fotografadas</span><b>${nFoto}</b></div>
    <div class="dash-item"><span class="what">— com voucher de herbário</span><b>${nVou}</b></div>
    <div class="dash-item"><span class="what">Amostras em coleções</span><b>${state.samples.length}</b></div>`;
  renderDashLab();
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
}

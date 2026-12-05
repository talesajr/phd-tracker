/* ================= pilar: Recursos (financiamentos, custos e prestação de contas) ================= */
import {
  BUDGET_CATEGORIES,
  FUNDING_SOURCES_DEFAULT,
  PROPOSAL_BUCKETS,
} from "../../data/expedition-playbooks.js";
import { GRANT_STATUS, PREF_FUND_SUB } from "../config.js";
import { esc, fmtDate, isSafeHttpUrl, normTxt, uid } from "../norm.js";
import { getUsdBrl, lsGet, lsSet, setSetting, state } from "../state.js";
import {
  $,
  $$,
  icon,
  markDirty,
  openModal,
  refreshDynamicIsland,
  registerView,
  renderDirty,
  toast,
} from "../ui.js";
import { exportExpensesCSV, inferTripBucket, openExpenseEditor } from "./dossier.js";

const BUCKET_MAP = new Map(PROPOSAL_BUCKETS.map(b => [b.id, b]));
const CATEGORY_MAP = new Map(BUDGET_CATEGORIES.map(c => [c.id, c]));
const DEFAULT_SOURCE_MAP = new Map(FUNDING_SOURCES_DEFAULT.map(f => [f.id, f.label]));

const FUND_SUB_ALIASES = {
  grants: "grants",
  financiamentos: "grants",
  bolsas: "grants",
  orcamento: "orcamento",
  "orçamento": "orcamento",
  expenses: "orcamento",
  prestacao: "orcamento",
  "prestação": "orcamento",
  custos: "orcamento",
};

function normalizeFundSub(raw) {
  const key = String(raw || "").trim().toLowerCase();
  return FUND_SUB_ALIASES[key] || "";
}

let fundSub = (() => {
  const saved = normalizeFundSub(lsGet(PREF_FUND_SUB));
  return saved || "grants";
})();

const CURRENCY_OPTIONS = [
  ["", "—"],
  ["BRL", "BRL (R$)"],
  ["USD", "USD (US$)"],
  ["DKK", "DKK (kr)"],
];

const BUCKET_OPTIONS = [
  ["", "Automático / sem rubrica"],
  ...PROPOSAL_BUCKETS.map(b => [b.id, `${b.label} (US$ ${b.usd.toLocaleString("pt-BR")})`]),
];

const PAYER_LABELS = {
  bolso_proprio: "Bolso próprio (reembolsar)",
  bolsista_grant: "Bolsista / Grant próprio",
  projeto_orientador: "Projeto / Orientador",
  outro: "Outro",
};

const fmtFx = v => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtUsd = v => `US$ ${Math.round(Number(v) || 0).toLocaleString("pt-BR")}`;
const fmtBrl = v => `R$ ${Math.round(Number(v) || 0).toLocaleString("pt-BR")}`;
const fmtBrlExact = v => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function parseOptionalNumber(v) {
  const s = String(v ?? "").trim().replace(/\s+/g, "").replace(",", ".");
  if (!s) return "";
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : "";
}

function formatGrantAmount(g) {
  const txt = String(g?.amount || "").trim();
  const num = Number(g?.amountNum);
  const hasNum = g?.amountNum !== "" && g?.amountNum !== null && g?.amountNum !== undefined
    && Number.isFinite(num) && num > 0;
  if (txt && hasNum && g.currency) {
    const sym = g.currency === "USD" ? "US$ " : g.currency === "BRL" ? "R$ " : `${g.currency} `;
    const formatted = `${sym}${num.toLocaleString("pt-BR")}`;
    return txt.includes(String(Math.round(num))) ? txt : `${txt} (${formatted})`;
  }
  if (txt) return txt;
  if (hasNum) {
    const sym = g.currency === "USD" ? "US$ " : g.currency === "BRL" ? "R$ " : g.currency ? `${g.currency} ` : "";
    return `${sym}${num.toLocaleString("pt-BR")}`;
  }
  return "";
}

export function grantFields() {
  return [
    { key: "name", label: "Nome do grant / bolsa", required: true },
    { key: "agency", label: "Agência / fonte", half: true },
    { key: "holder", label: "Titular", half: true },
    { key: "status", label: "Status", type: "select", half: true, options: Object.entries(GRANT_STATUS).map(([k, v]) => [k, v[1]]) },
    { key: "deadline", label: "Prazo / deadline", type: "date", half: true },
    { key: "amount", label: "Valor (texto livre — opcional)" },
    { key: "amountNum", label: "Valor numérico (opcional)", half: true, inputmode: "decimal" },
    { key: "currency", label: "Moeda (opcional)", type: "select", half: true, options: CURRENCY_OPTIONS },
    { key: "covers", label: "O que cobre" },
    { key: "notes", label: "Notas", type: "textarea" },
  ];
}

function costFields() {
  return [
    { key: "item", label: "Descrição", required: true },
    { key: "usd", label: "Valor previsto na proposta (US$)", type: "number", step: "1", half: true },
    { key: "bucket", label: "Rubrica da proposta", type: "select", half: true, options: BUCKET_OPTIONS },
  ];
}

function inferCostBucket(cost) {
  if (cost?.bucket && BUCKET_MAP.has(cost.bucket)) return cost.bucket;
  const txt = normTxt(cost?.item || "");
  if (!txt) return "";
  if (/(herbar|colec)/.test(txt)) {
    if (/(inter|ext|kew|cbs|dinamarca|europa|ucph|londres)/.test(txt)) return "herbario_int";
    if (/(nac|brasil|flor|ian|mpeg|domest)/.test(txt)) return "herbario_nac";
    return Number(cost?.usd) >= 3500 ? "herbario_int" : "herbario_nac";
  }
  if (/(nuvem|cloud|aws|azure|comput|servidor|hpc)/.test(txt)) return "nuvem";
  if (/(congress|confer|evento|simpos|imc|cbmic)/.test(txt)) return "congresso";
  if (/(sequenc|illumina|laborat|lab\b|reagent|insum|consumiv|dna|pcr|cultur|genom)/.test(txt)) return "lab_campo";
  if (/(campo|expedi|field|viag)/.test(txt)) return "campo";
  return "";
}

function budgetItemAmounts(item, usdBrl) {
  if (!item || typeof item !== "object") return { brl: 0, usd: 0 };
  const cur = String(item.currency || "BRL").toUpperCase();
  const qRaw = Number(item.qty);
  const qty = Number.isFinite(qRaw) && qRaw > 0 ? qRaw : 1;

  if (item.unitCost !== undefined && item.unitCost !== "" && Number.isFinite(Number(item.unitCost))) {
    const raw = qty * Number(item.unitCost);
    return cur === "USD" ? { brl: raw * usdBrl, usd: raw } : { brl: raw, usd: raw / usdBrl };
  }
  if (item.amount !== undefined && item.amount !== "" && Number.isFinite(Number(item.amount))) {
    const raw = Number(item.amount);
    return cur === "USD" ? { brl: raw * usdBrl, usd: raw } : { brl: raw, usd: raw / usdBrl };
  }
  if (item.plannedBrl !== undefined && Number.isFinite(Number(item.plannedBrl))) {
    const brl = Number(item.plannedBrl);
    return { brl, usd: brl / usdBrl };
  }
  if (item.unitBrl !== undefined && Number.isFinite(Number(item.unitBrl))) {
    const brl = qty * Number(item.unitBrl);
    return { brl, usd: brl / usdBrl };
  }
  return { brl: 0, usd: 0 };
}

function expenseAmounts(e, usdBrl) {
  const raw = parseFloat(String(e?.amount ?? 0).replace(",", ".")) || 0;
  const cur = String(e?.currency || "BRL").toUpperCase();
  if (cur === "USD") return { brl: raw * usdBrl, usd: raw };
  return { brl: raw, usd: raw / usdBrl };
}

function aggregateByBucket(usdBrl) {
  const planned = new Map(); // bucket -> { brl, usd }
  const actual = new Map();
  const add = (map, key, amt) => {
    const k = key || "outro";
    const cur = map.get(k) || { brl: 0, usd: 0 };
    cur.brl += amt.brl;
    cur.usd += amt.usd;
    map.set(k, cur);
  };

  (state.trips || []).forEach(t => {
    if (!t || t.status === "cancelada" || !Array.isArray(t.budgetItems)) return;
    const tripBucket = inferTripBucket(t);
    t.budgetItems.forEach(item => {
      const amt = budgetItemAmounts(item, usdBrl);
      if (amt.brl <= 0 && amt.usd <= 0) return;
      const b = item.bucket && BUCKET_MAP.has(item.bucket) ? item.bucket : tripBucket;
      add(planned, b, amt);
    });
  });

  (state.expenses || []).forEach(e => {
    if (!e) return;
    const amt = expenseAmounts(e, usdBrl);
    if (amt.brl <= 0 && amt.usd <= 0) return;
    let b = e.bucket && BUCKET_MAP.has(e.bucket) ? e.bucket : "";
    if (!b && e.tripId) {
      const trip = (state.trips || []).find(t => t && t.id === e.tripId);
      if (trip) b = inferTripBucket(trip);
    }
    add(actual, b || "campo", amt);
  });

  return { planned, actual };
}

function resolveGrantSourceLabel(exp) {
  const raw = exp?.grantId || exp?.fundingSource || "";
  if (!raw) return "";
  const g = (state.grants || []).find(x => x && x.id === raw);
  if (g) return g.name;
  if (DEFAULT_SOURCE_MAP.has(raw)) return DEFAULT_SOURCE_MAP.get(raw);
  return String(raw);
}

function reimbBadgeHtml(raw) {
  const v = normTxt(raw || "");
  if (!v || v === "nao aplicavel" || v === "nao_aplicavel" || v === "na") {
    return `<span class="badge"><i></i>Não aplicável</span>`;
  }
  if (v === "pendente" || v === "pending") {
    return `<span class="badge b-warn"><i></i>Pendente</span>`;
  }
  if (v === "reembolsado" || v === "reimbursed") {
    return `<span class="badge b-good"><i></i>Reembolsado</span>`;
  }
  if (v.includes("prestado") || v === "accounted") {
    return `<span class="badge b-blue"><i></i>Prestado contas</span>`;
  }
  return `<span class="badge"><i></i>${esc(raw)}</span>`;
}

function isPendingReimb(raw) {
  const v = normTxt(raw || "");
  return v === "pendente" || v === "pending";
}

function burnBarsHtml(proposalUsd, planUsd, actualUsd) {
  if (!(proposalUsd > 0)) return "";
  const pctPlan = Math.max(0, (100 * planUsd) / proposalUsd);
  const pctReal = Math.max(0, (100 * actualUsd) / proposalUsd);
  const planCls = pctPlan > 100 ? "warn" : "";
  const realCls = pctReal > 100 ? "crit" : "good";
  return `<div style="margin-top:6px;display:grid;gap:4px;max-width:240px;">
    <div class="burn-bar" title="Planejado em expedições (${Math.round(pctPlan)}% do previsto)">
      <span class="coords" style="width:32px;">Plan.</span>
      <span class="pbar"><i class="${planCls}" style="width:${Math.min(100, pctPlan).toFixed(1)}%"></i></span>
      <span class="coords" style="width:34px;text-align:right;">${Math.round(pctPlan)}%</span>
    </div>
    <div class="burn-bar" title="Gasto real registrado (${Math.round(pctReal)}% do previsto)">
      <span class="coords" style="width:32px;">Real</span>
      <span class="pbar"><i class="${realCls}" style="width:${Math.min(100, pctReal).toFixed(1)}%"></i></span>
      <span class="coords" style="width:34px;text-align:right;">${Math.round(pctReal)}%</span>
    </div>
  </div>`;
}

/* ================= sub-abas Expandable Tabs (#fund-seg: grants | orcamento) ================= */

export function getFundSub() {
  return fundSub;
}

export function setFundSub(sub, { persist = true, render = true } = {}) {
  const normalized = normalizeFundSub(sub);
  if (!normalized) return fundSub;
  fundSub = normalized;
  if (persist) lsSet(PREF_FUND_SUB, fundSub);
  if (render) renderFund();
  return fundSub;
}

function syncFundSubUI() {
  if (typeof document === "undefined") return;
  const isGrants = fundSub === "grants";

  $$("#fund-seg button[data-sub]").forEach(btn => {
    const active = normalizeFundSub(btn.dataset.sub) === fundSub;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });

  const grantsPane = $("#fund-grants-pane");
  const orcPane = $("#fund-orcamento-pane");
  if (grantsPane) grantsPane.hidden = !isGrants;
  if (orcPane) orcPane.hidden = isGrants;

  const btnAddGrant = $("#btn-add-grant");
  const btnCsvExp = $("#btn-csv-exp");
  const btnAddExp = $("#btn-add-exp");
  if (btnAddGrant) btnAddGrant.hidden = !isGrants;
  if (btnCsvExp) btnCsvExp.hidden = isGrants;
  if (btnAddExp) btnAddExp.hidden = isGrants;
}

export function renderFxButton() {
  const btn = $("#btn-fx-rate");
  if (!btn) return;
  btn.textContent = `US$ 1 = R$ ${fmtFx(getUsdBrl())}`;
}

export function renderGrants() {
  const wrap = $("#grant-cards");
  if (!wrap) return;
  wrap.innerHTML = (state.grants || []).map(g => {
    const [cls, lbl] = GRANT_STATUS[g.status] || ["", g.status];
    const amtTxt = formatGrantAmount(g);
    const agencyParts = [
      g.agency ? `<b>${esc(g.agency)}</b>` : "",
      g.holder ? `Titular: ${esc(g.holder)}` : "",
    ].filter(Boolean).join(" · ");
    const amountParts = [
      amtTxt ? `Valor: <span class="code-mono">${esc(amtTxt)}</span>` : "",
      g.deadline ? `Prazo: <span class="when">${fmtDate(g.deadline)}</span>` : "",
    ].filter(Boolean).join(" · ");
    return `<div class="card ecard">
      <div class="top">
        <h4>${esc(g.name)}</h4>
        <span class="badge ${cls}"><i></i>${esc(lbl)}</span>
      </div>
      ${agencyParts ? `<div class="meta">${agencyParts}</div>` : ""}
      ${g.covers ? `<div class="meta">Cobre: ${esc(g.covers)}</div>` : ""}
      ${amountParts ? `<div class="meta">${amountParts}</div>` : ""}
      ${g.notes ? `<div class="notes">${esc(g.notes)}</div>` : ""}
      <div class="foot"><button class="btn ghost sm" data-edit-grant="${esc(g.id)}">Editar</button></div>
    </div>`;
  }).join("") || `<div class="card"><div class="fila-empty">Nenhum financiamento cadastrado ainda.</div></div>`;
}

export function renderCosts() {
  const t = $("#cost-table");
  if (!t) return;
  const usdBrl = getUsdBrl();
  const { planned, actual } = aggregateByBucket(usdBrl);

  const totalPrevUsd = (state.costs || []).reduce((s, c) => s + (Number(c.usd) || 0), 0);
  const sumMap = m => [...m.values()].reduce((acc, v) => ({ brl: acc.brl + v.brl, usd: acc.usd + v.usd }), { brl: 0, usd: 0 });
  const totPlan = sumMap(planned);
  const totReal = sumMap(actual);

  const shownPlan = new Set();
  const shownReal = new Set();

  const rows = (state.costs || []).map(c => {
    const usd = Number(c.usd) || 0;
    const brl = usd * usdBrl;
    const bId = inferCostBucket(c);
    const bMeta = bId ? BUCKET_MAP.get(bId) : null;
    const p = bId && !shownPlan.has(bId) ? (shownPlan.add(bId), planned.get(bId) || { brl: 0, usd: 0 }) : { brl: 0, usd: 0 };
    const r = bId && !shownReal.has(bId) ? (shownReal.add(bId), actual.get(bId) || { brl: 0, usd: 0 }) : { brl: 0, usd: 0 };

    return `<tr>
      <td>
        <b>${esc(c.item)}</b>
        ${bMeta ? ` <span class="tag-chip" style="margin-left:4px;">${esc(bMeta.label)}</span>` : ""}
        ${burnBarsHtml(usd, p.usd, r.usd)}
      </td>
      <td class="num">${fmtUsd(usd)}<div class="coords">≈ ${fmtBrl(brl)}</div></td>
      <td class="num">${p.brl > 0 ? `${fmtUsd(p.usd)}<div class="coords">${fmtBrl(p.brl)}</div>` : `<span class="coords">—</span>`}</td>
      <td class="num">${r.brl > 0 ? `${fmtUsd(r.usd)}<div class="coords">${fmtBrl(r.brl)}</div>` : `<span class="coords">—</span>`}</td>
      <td class="num"><button class="btn ghost sm" data-edit-cost="${esc(c.id)}">Editar</button></td>
    </tr>`;
  });

  // Se houver orçamentos planejados ou gastos reais em rubricas ainda sem linha em state.costs, exibe sem perder totais
  const unmatchedBuckets = new Set([...planned.keys(), ...actual.keys()].filter(k => !shownPlan.has(k) && !shownReal.has(k)));
  unmatchedBuckets.forEach(bId => {
    const bMeta = BUCKET_MAP.get(bId);
    const p = planned.get(bId) || { brl: 0, usd: 0 };
    const r = actual.get(bId) || { brl: 0, usd: 0 };
    if (p.brl <= 0 && r.brl <= 0) return;
    const refUsd = bMeta ? bMeta.usd : 0;
    rows.push(`<tr>
      <td>
        <span style="color:var(--ink-2);">${esc(bMeta ? bMeta.label : bId)}</span>
        <span class="coords" style="margin-left:6px;">(sem linha cadastrada acima)</span>
        ${refUsd ? burnBarsHtml(refUsd, p.usd, r.usd) : ""}
      </td>
      <td class="num"><span class="coords">${refUsd ? `ref. ${fmtUsd(refUsd)}` : "—"}</span></td>
      <td class="num">${p.brl > 0 ? `${fmtUsd(p.usd)}<div class="coords">${fmtBrl(p.brl)}</div>` : `<span class="coords">—</span>`}</td>
      <td class="num">${r.brl > 0 ? `${fmtUsd(r.usd)}<div class="coords">${fmtBrl(r.brl)}</div>` : `<span class="coords">—</span>`}</td>
      <td></td>
    </tr>`);
  });

  const bodyHtml = rows.length
    ? rows.join("")
    : `<tr><td colspan="5" class="fila-empty" style="border:0;padding:8px 2px;">Nenhum item de custo previsto cadastrado — adicione rubricas em “+ Item de custo”.</td></tr>`;

  t.innerHTML = `<thead><tr>
      <th>Item / Rubrica</th>
      <th class="num">Previsto (Proposta)</th>
      <th class="num" title="Soma dos orçamentos planejados das expedições (inclui viagens custeadas por projetos/orientadores)">Planejado (Expedições)</th>
      <th class="num" title="Soma dos lançamentos opcionais na tabela de Gastos reais / Prestação de contas">Gasto real (Opcional)</th>
      <th></th>
    </tr></thead>
    <tbody>${bodyHtml}</tbody>
    <tfoot><tr style="border-top:1px solid var(--baseline);">
      <td style="font-weight:650;">Total
        <div class="coords" style="white-space:normal;font-weight:400;">Planejado e Gasto real acompanhados em separado · US$ 1 = R$ ${fmtFx(usdBrl)}</div>
      </td>
      <td class="num" style="font-weight:650;">${fmtUsd(totalPrevUsd)}<div class="coords">≈ ${fmtBrl(totalPrevUsd * usdBrl)}</div></td>
      <td class="num" style="font-weight:650;">${totPlan.brl > 0 ? `${fmtUsd(totPlan.usd)}<div class="coords">${fmtBrl(totPlan.brl)}</div>` : "—"}</td>
      <td class="num" style="font-weight:650;">${totReal.brl > 0 ? `${fmtUsd(totReal.usd)}<div class="coords">${fmtBrl(totReal.brl)}</div>` : "—"}</td>
      <td></td>
    </tr></tfoot>`;
}

export function renderExpenses() {
  const t = $("#exp-table");
  const resumo = $("#exp-resumo");
  if (!t) return;
  const usdBrl = getUsdBrl();
  const exps = [...(state.expenses || [])].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  if (!exps.length) {
    if (resumo) {
      resumo.textContent = "";
      resumo.hidden = true;
    }
    t.innerHTML = `<tbody><tr><td class="fila-empty" style="border:0;padding:4px 0;">Nenhum gasto real lançado — controle opcional para reembolsos e prestação de contas (NF/recibo).</td></tr></tbody>`;
    return;
  }

  let totBrl = 0, totUsd = 0, pendCount = 0, pendBrl = 0;
  exps.forEach(e => {
    const a = expenseAmounts(e, usdBrl);
    totBrl += a.brl;
    totUsd += a.usd;
    if (isPendingReimb(e.reimbursed)) {
      pendCount++;
      pendBrl += a.brl;
    }
  });

  if (resumo) {
    resumo.hidden = false;
    resumo.innerHTML = `<b>${exps.length}</b> ${exps.length === 1 ? "lançamento" : "lançamentos"} · Total: <span class="code-mono">${fmtBrlExact(totBrl)}</span> (≈ ${fmtUsd(totUsd)} a R$ ${fmtFx(usdBrl)})`
      + (pendCount ? ` · <span class="badge b-warn"><i></i>${pendCount} ${pendCount === 1 ? "reembolso pendente" : "reembolsos pendentes"} (${fmtBrlExact(pendBrl)})</span>` : "");
  }

  const tripById = new Map((state.trips || []).map(tr => [tr.id, tr]));

  t.innerHTML = `<thead><tr>
      <th>Data</th>
      <th>Descrição / Expedição</th>
      <th>Rubrica / Categoria</th>
      <th>Pagador / Fonte</th>
      <th>NF / Recibo</th>
      <th>Reembolso</th>
      <th class="num">R$</th>
      <th class="num">≈ US$</th>
      <th></th>
    </tr></thead><tbody>`
    + exps.map(e => {
      const a = expenseAmounts(e, usdBrl);
      const trip = e.tripId ? tripById.get(e.tripId) : null;
      const bLbl = BUCKET_MAP.get(e.bucket)?.label || e.bucket || "—";
      const cLbl = CATEGORY_MAP.get(e.category)?.label || e.category || "";
      const payerLbl = PAYER_LABELS[e.payer] || e.payer || "—";
      const sourceLbl = resolveGrantSourceLabel(e);
      const refRaw = String(e.receiptRef || "").trim();
      const refHtml = refRaw
        ? (isSafeHttpUrl(refRaw)
          ? `<a href="${esc(refRaw)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:4px;">Comprovante ${icon("external", { size: 12 })}</a>`
          : `<span>${esc(refRaw)}</span>`)
        : `<span class="coords">—</span>`;

      return `<tr>
        <td class="when" style="white-space:nowrap;">${fmtDate(e.date)}</td>
        <td>
          <b>${esc(e.description || "Despesa sem descrição")}</b>
          ${trip ? `<div class="coords" style="white-space:normal;">${esc(trip.title)}</div>` : ""}
          ${e.notes ? `<div class="coords" style="white-space:normal;">${esc(e.notes)}</div>` : ""}
        </td>
        <td>
          <span>${esc(bLbl)}</span>
          ${cLbl ? `<div class="coords" style="white-space:normal;">${esc(cLbl)}</div>` : ""}
        </td>
        <td>
          <span>${esc(payerLbl)}</span>
          ${sourceLbl ? `<div class="coords" style="white-space:normal;">${esc(sourceLbl)}</div>` : ""}
        </td>
        <td style="max-width:160px;overflow-wrap:anywhere;">${refHtml}</td>
        <td>${reimbBadgeHtml(e.reimbursed)}</td>
        <td class="num">${fmtBrlExact(a.brl)}</td>
        <td class="num">${fmtUsd(a.usd)}</td>
        <td class="num"><button type="button" class="btn ghost sm" data-edit-exp="${esc(e.id)}">Editar</button></td>
      </tr>`;
    }).join("") + `</tbody>`;
}

export function renderFund() {
  if (typeof document === "undefined") return;
  syncFundSubUI();
  renderFxButton();
  renderGrants();
  renderCosts();
  renderExpenses();
}

let inited = false;
export function initFund() {
  if (inited) return;
  inited = true;

  registerView("recursos", renderFund);
  registerView("fund", renderFund);

  if (typeof document !== "undefined") {
    $("#fund-seg")?.addEventListener("click", e => {
      const btn = e.target?.closest?.("button[data-sub]");
      if (!btn) return;
      setFundSub(btn.dataset.sub);
    });

    $("#btn-fx-rate")?.addEventListener("click", () => {
      const cur = getUsdBrl();
      openModal({
        title: "Cotação USD → BRL",
        fields: [
          { key: "usdBrl", label: "Cotação (R$ por US$ 1,00 — sincronizada entre aparelhos)", type: "text", inputmode: "decimal", required: true },
        ],
        values: { usdBrl: String(cur).replace(".", ",") },
        dirtyLists: ["settings"],
        saveViews: ["recursos", "campo", "hoje"],
        onSave: d => {
          const val = parseFloat(String(d.usdBrl ?? "").trim().replace(",", "."));
          if (!Number.isFinite(val) || val <= 0 || val > 100) {
            toast("Informe uma cotação válida (ex.: 5,17).");
            return false;
          }
          setSetting("usdBrl", Math.round(val * 100) / 100, { views: ["recursos", "campo", "hoje"] });
          markDirty(["recursos", "campo", "hoje"]);
          renderDirty();
          toast(`Cotação atualizada: US$ 1 = R$ ${fmtFx(getUsdBrl())}.`);
          return "noop";
        },
      });
    });

    $("#grant-cards")?.addEventListener("click", e => {
      const id = e.target.closest("[data-edit-grant]")?.dataset.editGrant;
      if (!id) return;
      const g = (state.grants || []).find(x => x.id === id);
      if (!g) return;
      openModal({
        title: "Editar financiamento",
        fields: grantFields(),
        values: g,
        dirtyLists: ["grants"],
        saveViews: ["recursos", "hoje", "campo"],
        onSave: d => {
          const name = String(d.name || "").trim();
          if (!name) { toast("Preencha o nome do financiamento."); return false; }
          const amountNum = parseOptionalNumber(d.amountNum);
          Object.assign(g, d, {
            name,
            amountNum,
            currency: amountNum !== "" ? (d.currency || "") : (d.currency || ""),
          });
          setTimeout(() => { try { refreshDynamicIsland(); } catch {} }, 0);
        },
        onDelete: () => {
          state.grants = (state.grants || []).filter(x => x.id !== id);
          setTimeout(() => { try { refreshDynamicIsland(); } catch {} }, 0);
        },
      });
    });

    $("#btn-add-grant")?.addEventListener("click", () => {
      openModal({
        title: "Novo financiamento",
        fields: grantFields(),
        values: { status: "planejado" },
        dirtyLists: ["grants"],
        saveViews: ["recursos", "hoje", "campo"],
        onSave: d => {
          const name = String(d.name || "").trim();
          if (!name) { toast("Preencha o nome do financiamento."); return false; }
          const amountNum = parseOptionalNumber(d.amountNum);
          state.grants.push({
            id: uid(),
            ...d,
            name,
            amountNum,
          });
          setTimeout(() => { try { refreshDynamicIsland(); } catch {} }, 0);
        },
      });
    });

    $("#cost-table")?.addEventListener("click", e => {
      const id = e.target.closest("[data-edit-cost]")?.dataset.editCost;
      if (!id) return;
      const c = (state.costs || []).find(x => x.id === id);
      if (!c) return;
      openModal({
        title: "Editar item de custo",
        fields: costFields(),
        values: { ...c, bucket: c.bucket || inferCostBucket(c) },
        dirtyLists: ["costs"],
        saveViews: ["recursos", "hoje"],
        onSave: d => {
          const item = String(d.item || "").trim();
          if (!item) { toast("Preencha a descrição do item de custo."); return false; }
          c.item = item;
          c.usd = Number(d.usd) || 0;
          c.bucket = d.bucket || "";
        },
        onDelete: () => { state.costs = (state.costs || []).filter(x => x.id !== id); },
      });
    });

    $("#btn-add-cost")?.addEventListener("click", () => {
      openModal({
        title: "Novo item de custo",
        fields: costFields(),
        dirtyLists: ["costs"],
        saveViews: ["recursos", "hoje"],
        onSave: d => {
          const item = String(d.item || "").trim();
          if (!item) { toast("Preencha a descrição do item de custo."); return false; }
          state.costs.push({ id: uid(), item, usd: Number(d.usd) || 0, bucket: d.bucket || "" });
        },
      });
    });

    $("#btn-add-exp")?.addEventListener("click", () => openExpenseEditor(null));

    $("#btn-csv-exp")?.addEventListener("click", () => {
      exportExpensesCSV(state.expenses || [], "prestacao-de-contas");
    });

    $("#exp-table")?.addEventListener("click", e => {
      const id = e.target.closest("[data-edit-exp]")?.dataset.editExp;
      if (!id) return;
      const exp = (state.expenses || []).find(x => x && x.id === id);
      if (exp) openExpenseEditor(exp);
    });
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("phd:fund-sub", e => {
      const detail = e?.detail;
      const raw = typeof detail === "string" ? detail : detail?.sub;
      const targetSub = normalizeFundSub(raw);
      if (targetSub) {
        setFundSub(targetSub);
      }
    });
  }
}

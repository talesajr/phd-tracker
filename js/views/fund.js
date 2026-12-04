/* ================= aba: financiamentos e custos ================= */
import { GRANT_STATUS } from "../config.js";
import { esc, fmtDate, uid } from "../norm.js";
import { getUsdBrl, state } from "../state.js";
import { $, openModal, registerView, toast } from "../ui.js";

export function grantFields() {
  return [
    { key: "name", label: "Nome do grant / bolsa", required: true },
    { key: "agency", label: "Agência / fonte", half: true },
    { key: "holder", label: "Titular", half: true },
    { key: "status", label: "Status", type: "select", half: true, options: Object.entries(GRANT_STATUS).map(([k, v]) => [k, v[1]]) },
    { key: "deadline", label: "Prazo / deadline", type: "date", half: true },
    { key: "amount", label: "Valor (opcional)" },
    { key: "covers", label: "O que cobre" },
    { key: "notes", label: "Notas", type: "textarea" },
  ];
}

export function renderGrants() {
  const wrap = $("#grant-cards");
  wrap.innerHTML = state.grants.map(g => {
    const [cls, lbl] = GRANT_STATUS[g.status] || ["", g.status];
    return `<div class="card ecard">
      <div class="top">
        <h4>${esc(g.name)}</h4>
        <span class="badge ${cls}"><i></i>${esc(lbl)}</span>
      </div>
      <div class="meta"><b>${esc(g.agency)}</b> · Titular: ${esc(g.holder)}</div>
      ${g.covers ? `<div class="meta">Cobre: ${esc(g.covers)}</div>` : ""}
      <div class="meta">${g.amount ? `Valor: <b>${esc(g.amount)}</b> · ` : ""}Prazo: <b>${fmtDate(g.deadline)}</b></div>
      ${g.notes ? `<div class="notes">${esc(g.notes)}</div>` : ""}
      <div class="foot"><button class="btn ghost sm" data-edit-grant="${g.id}">Editar</button></div>
    </div>`;
  }).join("") || `<div class="empty">Nenhum financiamento cadastrado.</div>`;
}

export function renderCosts() {
  const t = $("#cost-table");
  const usdBrl = getUsdBrl();
  const total = state.costs.reduce((s, c) => s + (Number(c.usd) || 0), 0);
  t.innerHTML = `<tr><th>Item</th><th class="num">US$</th><th class="num">≈ R$</th><th></th></tr>` +
    state.costs.map(c => `<tr>
      <td>${esc(c.item)}</td>
      <td class="num">${(Number(c.usd) || 0).toLocaleString("pt-BR")}</td>
      <td class="num">${Math.round((Number(c.usd) || 0) * usdBrl).toLocaleString("pt-BR")}</td>
      <td class="num"><button class="btn ghost sm" data-edit-cost="${c.id}">Editar</button></td>
    </tr>`).join("") +
    `<tr><td style="font-weight:650;">Total</td><td class="num" style="font-weight:650;">${total.toLocaleString("pt-BR")}</td><td class="num" style="font-weight:650;">${Math.round(total * usdBrl).toLocaleString("pt-BR")}</td><td></td></tr>`;
}

export function renderFund() {
  renderGrants();
  renderCosts();
}

let inited = false;
export function initFund() {
  if (inited) return;
  inited = true;
  registerView("fund", renderFund);

  $("#grant-cards")?.addEventListener("click", e => {
    const id = e.target.closest("[data-edit-grant]")?.dataset.editGrant;
    if (!id) return;
    const g = state.grants.find(x => x.id === id);
    if (!g) return;
    openModal({
      title: "Editar financiamento",
      fields: grantFields(),
      values: g,
      dirtyLists: ["grants"],
      saveViews: ["fund", "dash"],
      onSave: d => {
        const name = String(d.name || "").trim();
        if (!name) { toast("Preencha o nome do financiamento."); return false; }
        Object.assign(g, d, { name });
      },
      onDelete: () => { state.grants = state.grants.filter(x => x.id !== id); },
    });
  });

  $("#btn-add-grant")?.addEventListener("click", () => {
    openModal({
      title: "Novo financiamento",
      fields: grantFields(),
      values: { status: "planejado" },
      dirtyLists: ["grants"],
      saveViews: ["fund", "dash"],
      onSave: d => {
        const name = String(d.name || "").trim();
        if (!name) { toast("Preencha o nome do financiamento."); return false; }
        state.grants.push({ id: uid(), ...d, name });
      },
    });
  });

  $("#cost-table")?.addEventListener("click", e => {
    const id = e.target.closest("[data-edit-cost]")?.dataset.editCost;
    if (!id) return;
    const c = state.costs.find(x => x.id === id);
    if (!c) return;
    openModal({
      title: "Editar item de custo",
      fields: [{ key: "item", label: "Descrição", required: true }, { key: "usd", label: "Valor (US$)", type: "number", step: "1" }],
      values: c,
      dirtyLists: ["costs"],
      saveViews: ["fund", "dash"],
      onSave: d => {
        const item = String(d.item || "").trim();
        if (!item) { toast("Preencha a descrição do item de custo."); return false; }
        c.item = item;
        c.usd = Number(d.usd) || 0;
      },
      onDelete: () => { state.costs = state.costs.filter(x => x.id !== id); },
    });
  });

  $("#btn-add-cost")?.addEventListener("click", () => {
    openModal({
      title: "Novo item de custo",
      fields: [{ key: "item", label: "Descrição", required: true }, { key: "usd", label: "Valor (US$)", type: "number", step: "1" }],
      dirtyLists: ["costs"],
      saveViews: ["fund", "dash"],
      onSave: d => {
        const item = String(d.item || "").trim();
        if (!item) { toast("Preencha a descrição do item de custo."); return false; }
        state.costs.push({ id: uid(), item, usd: Number(d.usd) || 0 });
      },
    });
  });
}

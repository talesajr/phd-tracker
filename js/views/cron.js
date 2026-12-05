/* ================= aba: cronograma (Gantt) ================= */
import { CURQ, QUARTERS } from "../config.js";
import { esc, uid } from "../norm.js";
import { save, state } from "../state.js";
import { $, icon, markDirty, openModal, registerView, renderDirty, toast } from "../ui.js";

export function renderGantt() {
  const t = $("#gantt");
  const years = {};
  QUARTERS.forEach(q => { const y = q.slice(0, 4); (years[y] ??= []).push(q); });
  let html = `<thead><tr><th style="text-align:left; position:sticky; left:0; z-index:3; background:var(--surface-1);">Atividade</th>`;
  html += Object.entries(years).map(([y, qs]) => `<th colspan="${qs.length}">${y}</th>`).join("");
  html += `</tr><tr><th style="position:sticky; left:0; z-index:3; background:var(--surface-1);"></th>`;
  html += QUARTERS.map(q => `<th class="${q === CURQ ? "cur" : ""}">Q${q.slice(-1)}</th>`).join("");
  html += `</tr></thead><tbody>`;
  const milestoneMark = `<span class="milestone-mark" style="color:var(--ochre);margin-right:5px;" title="Marco importante">${icon("spark", { size: 12 })}</span>`;
  state.activities.forEach(act => {
    html += `<tr><td class="act" data-edit="${act.id}" title="${esc(act.name)} — clique para renomear/excluir"><span class="${act.milestone ? "milestone" : ""}">${act.milestone ? milestoneMark : ""}${esc(act.name)}</span></td>`;
    QUARTERS.forEach(q => {
      const st = act.quarters[q] || "";
      html += `<td class="q ${st} ${q === CURQ ? "curq" : ""}" data-act="${act.id}" data-q="${q}"></td>`;
    });
    html += `</tr>`;
  });
  if (!state.activities.length) {
    html += `<tr><td class="act" style="color:var(--muted);">Nenhuma atividade</td><td colspan="${QUARTERS.length}" style="padding:10px 14px; color:var(--muted); font-size:12.5px;">Use “+ Atividade” para começar — ou entre na sua conta para carregar seus dados.</td></tr>`;
  }
  html += `</tbody>`;
  t.innerHTML = html;
}

export const renderCron = renderGantt;

let inited = false;
export function initCron() {
  if (inited) return;
  inited = true;
  registerView("cron", renderGantt);

  $("#gantt")?.addEventListener("click", e => {
    const cell = e.target.closest("td.q");
    if (cell) {
      const act = state.activities.find(a => a.id === cell.dataset.act);
      if (!act) return;
      const cur = act.quarters[cell.dataset.q] || "";
      const next = cur === "" ? "plan" : cur === "plan" ? "done" : "";
      if (next) act.quarters[cell.dataset.q] = next; else delete act.quarters[cell.dataset.q];
      save({ dirtyLists: ["activities"], views: ["cron", "dash"] });
      markDirty(["cron", "dash"]);
      renderDirty();
      return;
    }
    const name = e.target.closest("td.act");
    if (name && name.dataset.edit) {
      const act = state.activities.find(a => a.id === name.dataset.edit);
      if (!act) return;
      openModal({
        title: "Editar atividade",
        fields: [
          { key: "name", label: "Nome da atividade", required: true },
          { key: "milestone", label: "Marco importante", type: "select", options: [["no", "Não"], ["yes", "Sim"]] },
        ],
        values: { name: act.name, milestone: act.milestone ? "yes" : "no" },
        dirtyLists: ["activities"],
        saveViews: ["cron", "dash"],
        onSave: d => {
          const nome = String(d.name || "").trim();
          if (!nome) { toast("Preencha o nome da atividade."); return false; }
          act.name = nome;
          act.milestone = d.milestone === "yes";
        },
        onDelete: () => { state.activities = state.activities.filter(a => a.id !== act.id); },
      });
    }
  });

  $("#btn-add-activity")?.addEventListener("click", () => {
    openModal({
      title: "Nova atividade",
      fields: [
        { key: "name", label: "Nome da atividade", required: true },
        { key: "milestone", label: "Marco importante", type: "select", options: [["no", "Não"], ["yes", "Sim"]] },
      ],
      dirtyLists: ["activities"],
      saveViews: ["cron", "dash"],
      onSave: d => {
        const nome = String(d.name || "").trim();
        if (!nome) { toast("Preencha o nome da atividade."); return false; }
        state.activities.push({ id: uid(), name: nome, milestone: d.milestone === "yes", quarters: {} });
      },
    });
  });
}

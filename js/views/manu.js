/* ================= aba: manuscritos ================= */
import { STAGES } from "../config.js";
import { esc, uid } from "../norm.js";
import { save, state } from "../state.js";
import { $, openModal, registerView, toast } from "../ui.js";

export function manuFields() {
  return [
    { key: "title", label: "Título", required: true },
    { key: "period", label: "Período previsto", half: true },
    { key: "journals", label: "Periódicos-alvo", half: true },
    { key: "notes", label: "Escopo / notas", type: "textarea" },
  ];
}

export function renderManu() {
  const wrap = $("#manu-cards");
  wrap.innerHTML = state.manuscripts.map(m => `<div class="card ecard">
    <div class="top"><h4>${esc(m.title)}</h4></div>
    <div class="meta"><b>${esc(m.period)}</b></div>
    <div class="meta">Alvo: ${esc(m.journals)}</div>
    <div class="prog-row">
      <select class="stage-select" data-stage="${m.id}">
        ${STAGES.map(s => `<option value="${s}" ${s === m.stage ? "selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}
      </select>
      <input type="range" min="0" max="100" step="5" value="${m.progress}" data-prog="${m.id}">
      <span class="pct">${m.progress}%</span>
    </div>
    <div class="pbar"><i style="width:${m.progress}%"></i></div>
    ${m.notes ? `<div class="notes">${esc(m.notes)}</div>` : ""}
    <div class="foot"><button class="btn ghost sm" data-edit-manu="${m.id}">Editar</button></div>
  </div>`).join("") || `<div class="empty">Nenhum manuscrito.</div>`;
}

let inited = false;
export function initManu() {
  if (inited) return;
  inited = true;
  registerView("manu", renderManu);

  $("#manu-cards")?.addEventListener("input", e => {
    if (e.target.dataset.prog) {
      const val = Number(e.target.value);
      const card = e.target.closest(".ecard");
      card.querySelector(".pct").textContent = val + "%";
      card.querySelector(".pbar > i").style.width = val + "%";
    }
  });

  $("#manu-cards")?.addEventListener("change", e => {
    if (e.target.dataset.prog) {
      const m = state.manuscripts.find(x => x.id === e.target.dataset.prog);
      if (m) {
        m.progress = Number(e.target.value);
        save({ dirtyLists: ["manuscripts"], views: ["dash"] });
      }
    } else if (e.target.dataset.stage) {
      const m = state.manuscripts.find(x => x.id === e.target.dataset.stage);
      if (m) {
        m.stage = e.target.value;
        save({ dirtyLists: ["manuscripts"], views: ["dash"] });
      }
    }
  });

  $("#manu-cards")?.addEventListener("click", e => {
    const id = e.target.closest("[data-edit-manu]")?.dataset.editManu;
    if (!id) return;
    const m = state.manuscripts.find(x => x.id === id);
    if (!m) return;
    openModal({
      title: "Editar manuscrito",
      fields: manuFields(),
      values: m,
      dirtyLists: ["manuscripts"],
      saveViews: ["manu", "dash"],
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
      saveViews: ["manu", "dash"],
      onSave: d => {
        const title = String(d.title || "").trim();
        if (!title) { toast("Preencha o título do manuscrito."); return false; }
        state.manuscripts.push({ id: uid(), stage: "planejamento", progress: 0, ...d, title });
      },
    });
  });
}

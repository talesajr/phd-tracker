/* ================= aba: campo & viagens ================= */
import { TRIP_STATUS, TRIP_TYPES } from "../config.js";
import {
  carregarGeo,
  celulasComEsforco,
  celulasDentro,
  celulasPlanejadas,
  contribuicaoDaViagem,
  getGeoAmazonia,
  getMapaCelula,
} from "../geo.js";
import { esc, fmtDate, uid } from "../norm.js";
import {
  avisoEstacao,
  save,
  sitesDaViagem,
  state,
  viagemEncerrada,
} from "../state.js";
import { $, activeView, markDirty, openModal, registerView, toast } from "../ui.js";

export function tripFields() {
  return [
    { key: "title", label: "Título", required: true },
    { key: "type", label: "Tipo", type: "select", half: true, options: Object.entries(TRIP_TYPES) },
    { key: "status", label: "Status", type: "select", half: true, options: Object.entries(TRIP_STATUS).map(([k, v]) => [k, v[1]]) },
    { key: "location", label: "Local" },
    { key: "start", label: "Início", type: "date", half: true },
    { key: "end", label: "Fim (opcional)", type: "date", half: true },
    {
      key: "siteIds",
      label: "Localidades do mapa (viagens de campo)",
      type: "checks",
      options: [...state.sites].sort((a, b) => a.name.localeCompare(b.name)).map(x => [x.id, x.name, x.plan === "planejada" ? "planejada" : ""]),
      vazio: "Nenhuma localidade cadastrada — crie na aba Mapa (ou use “Planejar viagem aqui” numa lacuna).",
    },
    { key: "notes", label: "Notas / logística", type: "textarea" },
  ];
}

/* Linha de cada viagem de campo: localidades ligadas, aviso de estação e o que ela acrescenta à cobertura. */
function infoCampoViagem(t) {
  const { ids, sugerido } = sitesDaViagem(t);
  const nomes = ids.map(id => state.sites.find(s => s.id === id)?.name).filter(Boolean);
  const est = avisoEstacao(t);
  let contrib = "";
  if (ids.length && !viagemEncerrada(t)) {
    const { novas, revisitas } = contribuicaoDaViagem(t);
    contrib = novas
      ? `<span class="badge b-good"><i></i>preenche ${novas} ${novas === 1 ? "lacuna" : "lacunas"} da grade</span>`
      : revisitas ? `<span class="badge"><i></i>revisita área já amostrada</span>` : "";
  }
  return `<div class="foot">
    ${nomes.length ? nomes.map(n => `<span class="badge b-blue"><i></i>${esc(n)}</span>`).join("")
      + (sugerido ? ` <span class="coords">ligada pelo texto — confirme em Editar</span>` : "")
      : `<span class="coords">sem localidade no mapa — ligue em Editar para entrar na cobertura</span>`}
    ${est ? `<span class="badge b-warn"><i></i>${est}</span>` : ""}
    ${contrib}
  </div>`;
}

/* Resumo no topo de Campo & Viagens. */
export function renderCoberturaCampo() {
  const el = $("#campo-cobertura");
  if (!el) return;
  if (!getGeoAmazonia()) {
    carregarGeo().then(() => {
      if (activeView() === "trip") renderTrips();
      else markDirty("trip");
    }).catch(() => {});
    el.hidden = true;
    return;
  }
  const tam = getMapaCelula();
  const amaz = celulasDentro(tam);
  const esf = [...celulasComEsforco(tam)].filter(k => amaz.has(k));
  const plan = [...celulasPlanejadas(tam)].filter(k => amaz.has(k) && !esf.includes(k));
  const pct = n => (100 * n / amaz.size).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  el.hidden = false;
  el.innerHTML = `<b>Cobertura da Amazônia</b> (células de ${String(tam).replace(".", ",")}°): ${esf.length} com coletas (${pct(esf.length)}%)`
    + ` · ${plan.length} a mais com viagens planejadas (→ ${pct(esf.length + plan.length)}%).`
    + ` <button type="button" class="link-btn" data-ir-lacunas>Ver lacunas prioritárias no mapa →</button>`;
}

export function renderTrips() {
  const wrap = $("#trip-cards");
  const sorted = [...state.trips].sort((a, b) => (a.start || "9999") < (b.start || "9999") ? -1 : 1);
  wrap.innerHTML = sorted.map(t => {
    const [cls, lbl] = TRIP_STATUS[t.status] || ["", t.status];
    const isField = t.type === "campo";
    return `<div class="card ecard">
      <div class="top">
        <h4>${TRIP_TYPES[t.type]?.split(" ")[0] || "📌"} ${esc(t.title)}</h4>
        <span class="badge ${cls}"><i></i>${esc(lbl)}</span>
      </div>
      <div class="meta"><b>${esc(t.location)}</b> · ${fmtDate(t.start)}${t.end ? " → " + fmtDate(t.end) : ""}</div>
      ${isField ? infoCampoViagem(t) : ""}
      ${isField ? `<div class="foot">
        <label class="checkline"><input type="checkbox" data-permit="sisbio" data-trip="${t.id}" ${t.sisbio ? "checked" : ""}> Licença SISBIO/ICMBio</label>
        <label class="checkline"><input type="checkbox" data-permit="sisgen" data-trip="${t.id}" ${t.sisgen ? "checked" : ""}> Cadastro SisGen/MMA</label>
      </div>` : ""}
      ${t.notes ? `<div class="notes">${esc(t.notes)}</div>` : ""}
      <div class="foot"><button class="btn ghost sm" data-edit-trip="${t.id}">Editar</button>
        ${isField ? `<button class="btn ghost sm" data-mapa-viagem="${t.id}">Ver no mapa</button>` : ""}</div>
    </div>`;
  }).join("") || `<div class="empty">Nenhuma viagem planejada.</div>`;
  renderCoberturaCampo();
}

export const renderTrip = renderTrips;

let inited = false;
export function initTrip() {
  if (inited) return;
  inited = true;
  registerView("trip", renderTrips);

  $("#trip-cards")?.addEventListener("change", e => {
    if (e.target.dataset.permit) {
      const t = state.trips.find(x => x.id === e.target.dataset.trip);
      if (t) {
        t[e.target.dataset.permit] = e.target.checked;
        save({ dirtyLists: ["trips"], views: ["dash"] });
      }
    }
  });

  $("#trip-cards")?.addEventListener("click", e => {
    const id = e.target.closest("[data-edit-trip]")?.dataset.editTrip;
    if (!id) return;
    const t = state.trips.find(x => x.id === id);
    if (!t) return;
    openModal({
      title: "Editar viagem",
      fields: tripFields(),
      values: { ...t, siteIds: sitesDaViagem(t).ids },
      dirtyLists: ["trips"],
      saveViews: ["trip", "dash", "mapa"],
      onSave: d => {
        const title = String(d.title || "").trim();
        if (!title) { toast("Preencha o título da viagem."); return false; }
        Object.assign(t, d, { title }, state.sites.length ? { siteIdsManual: true } : {});
      },
      onDelete: () => { state.trips = state.trips.filter(x => x.id !== id); },
    });
  });

  $("#btn-add-trip")?.addEventListener("click", () => {
    openModal({
      title: "Nova viagem",
      fields: tripFields(),
      values: { type: "campo", status: "planejada" },
      dirtyLists: ["trips"],
      saveViews: ["trip", "dash", "mapa"],
      // sem nada marcado numa viagem nova, deixa o texto do local sugerir (não marca como manual)
      onSave: d => {
        const title = String(d.title || "").trim();
        if (!title) { toast("Preencha o título da viagem."); return false; }
        state.trips.push({
          id: uid(),
          sisbio: false,
          sisgen: false,
          ...d,
          title,
          ...(d.siteIds?.length ? { siteIdsManual: true } : {}),
        });
      },
    });
  });
}

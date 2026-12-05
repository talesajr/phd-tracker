/* ================= aba: coletas (lista, planilha editável, culturas, desfazer e qualidade) ================= */
import {
  COLL_TYPES,
  HOST_DNA_STATUS,
  HOST_FLAT,
  HOST_GROUPS,
  HOST_SEQ_STATUS,
  LAB_CULTURA,
  LAB_DNA,
  LAB_GENOMA,
  LAB_LOCUS,
  LOCI,
  MORPH_STAGES,
  MUSEOMICS_STATUS,
  PREF_COLL_HEMI,
  PREF_COLL_VIEW,
  PREF_CULT_FILTER,
  PREF_GRID_GRUPO,
  PREF_LAST_FIELD,
  PRIMERS_OPHIO,
  SURVEY_MODES,
  TYPE_STATUSES,
} from "../config.js";
import {
  abrirEtiquetas,
  abrirMaterial,
  exportarCSV,
  exportarDarwinCore,
  initExportModals,
} from "../export.js";
import { initGbifModal, sugerirGrupos } from "../gbif.js";
import { initImportModal, openImportModal } from "../import.js";
import {
  diffDaysISO,
  ehHemiptera,
  esc,
  fmtDate,
  hojeLocal,
  isCophylogenyReady,
  isSafeHttpUrl,
  nextCollCode,
  normBusca,
  normCell,
  normRecordCoords,
  normTxt,
  numOk,
  photoUrl,
  uid,
} from "../norm.js";
import {
  collectionById,
  culturesForCollection,
  dueHerbariumLoans,
  lsGet,
  lsSet,
  preencherGrupoAprendido,
  save,
  siteById,
  sitesDaViagem,
  state,
} from "../state.js";
import {
  $,
  capturarGPS,
  closeModal,
  confirmDialog,
  markDirty,
  openModal,
  registerView,
  renderDirty,
  setUndoHandler,
  switchView,
  toast,
} from "../ui.js";
import {
  openCultureCheckModal,
  openCultureEditor,
  renderCultures,
} from "./cultures.js";

let collSub = "mine";
let collQuery = "";
let collSoHemiptera = lsGet(PREF_COLL_HEMI) === "1";
let collView = lsGet(PREF_COLL_VIEW) === "planilha" ? "planilha" : "lista";
let collFiltro = null; // { id, rotulo, scope?, fn? } da verificação aplicada à lista/planilha
const collSort = { mine: { key: "date", dir: "desc" }, ext: { key: "collection", dir: "asc" } };

let listaDups = new Set();
let gridRows = [];          // linhas desenhadas (até o limite), na ordem da tela
let gridFiltered = [];      // todas as linhas que passam pela busca
const gridSel = new Set();  // ids selecionados
let gridAncora = null;      // índice do último clique, para Shift+clique
const gridNovos = new Set();// criados nesta sessão: continuam visíveis mesmo fora da busca
let gridFoco = null;        // { id, key } para devolver o cursor depois de redesenhar
let gridGrupo = lsGet(PREF_GRID_GRUPO) || "coleta";

const LARG_1A_COL = 98; // coluna fixa com caixinha, número e ↗

/* Celular/tablet: é o aparelho de campo. Lá o formulário mostra o essencial e o GPS
 * já começa a capturar sozinho; o resto se completa depois, no notebook. */
const modoCampo = () => matchMedia("(max-width: 700px)").matches || matchMedia("(pointer: coarse)").matches;

const gridLista = () => (collSub === "ext" ? "samples" : "collections");
const gridRec = id => state[gridLista()].find(x => x.id === id);
const gridSelecionados = () => gridFiltered.filter(r => gridSel.has(r.id));

const YES_SET = new Set(["sim", "s", "yes", "y", "true", "1", "x", "ok", "verdadeiro"]);

function normGridCell(col, valor) {
  if (col.simOnly) {
    const v = String(valor ?? "").trim();
    if (!v) return "";
    return YES_SET.has(normTxt(v)) ? "sim" : "";
  }
  return normCell(col, valor, state.sites.map(x => x.name));
}

function codigosDuplicados() {
  const cont = new Map();
  state.collections.forEach(c => { const k = normTxt(c.code); if (k) cont.set(k, (cont.get(k) || 0) + 1); });
  return new Set([...cont].filter(([, n]) => n > 1).map(([k]) => k));
}

function syncSiteId(dados) {
  if (!("site" in dados)) return dados;
  const nome = String(dados.site || "").trim();
  if (!nome) {
    dados.siteId = "";
  } else {
    const match = state.sites.find(s => normTxt(s.name) === normTxt(nome));
    if (match) dados.siteId = match.id;
  }
  return dados;
}

function normalizeMineRecord(d) {
  const dados = normRecordCoords(d, true);
  if ("altitude" in dados) dados.altitude = normCell({ norm: "num" }, dados.altitude);
  if ("emergenceDepthCm" in dados) dados.emergenceDepthCm = normCell({ norm: "num" }, dados.emergenceDepthCm);
  if ("silica" in dados) dados.silica = dados.silica === "sim" ? "sim" : "";
  if ("ctab" in dados) dados.ctab = dados.ctab === "sim" ? "sim" : "";
  return syncSiteId(dados);
}

function normalizeSampleRecord(d) {
  const dados = normRecordCoords(d, false);
  if ("loanReturned" in dados) dados.loanReturned = dados.loanReturned === "sim" ? "sim" : "";
  return dados;
}

function loadLastField() {
  try {
    const raw = JSON.parse(lsGet(PREF_LAST_FIELD) || "null");
    if (raw && typeof raw === "object") {
      return {
        repeat: raw.repeat !== false,
        date: String(raw.date || ""),
        locality: String(raw.locality || ""),
        site: String(raw.site || ""),
        siteId: String(raw.siteId || ""),
        tripId: String(raw.tripId || ""),
        surveyMode: String(raw.surveyMode || ""),
      };
    }
  } catch {}
  return { repeat: true, date: "", locality: "", site: "", siteId: "", tripId: "", surveyMode: "" };
}

function saveLastField(patch) {
  const next = { ...loadLastField(), ...patch };
  lsSet(PREF_LAST_FIELD, JSON.stringify(next));
  return next;
}

function hasLastFieldValues(lf) {
  return !!(lf && (lf.locality || lf.site || lf.siteId || lf.tripId || lf.surveyMode || lf.date));
}

function tripOptions(preferType = "campo") {
  const trips = [...(state.trips || [])].filter(Boolean).sort((a, b) => {
    const pa = a.type === preferType ? 0 : 1;
    const pb = b.type === preferType ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return String(b.start || "").localeCompare(String(a.start || ""));
  });
  return [
    ["", "— (sem vínculo)"],
    ...trips.map(t => {
      const rot = [t.title || t.location || "Viagem", t.start ? t.start.slice(0, 7) : ""].filter(Boolean).join(" · ");
      return [t.id, rot];
    }),
  ];
}

function wireTripPrefill(wrap) {
  const tripSel = wrap?.querySelector('[name="tripId"]');
  if (!tripSel) return;
  tripSel.addEventListener("change", () => {
    const trip = (state.trips || []).find(t => t && t.id === tripSel.value);
    if (!trip) return;
    const siteSel = wrap.querySelector('[name="site"]');
    const locInput = wrap.querySelector('[name="locality"]');
    const { ids } = sitesDaViagem(trip);
    const firstSite = ids.length ? siteById(ids[0]) : null;
    if (siteSel && !siteSel.value && firstSite?.name) {
      if ([...siteSel.options].some(o => o.value === firstSite.name)) {
        siteSel.value = firstSite.name;
        siteSel.classList.remove("ajustado");
        void siteSel.offsetWidth;
        siteSel.classList.add("ajustado");
      }
    }
    if (locInput && !locInput.value.trim()) {
      const fallbackLoc = firstSite?.name || trip.location || "";
      if (fallbackLoc) locInput.value = fallbackLoc;
    }
  });
}

function startModalGPS() {
  const statusEl = $('#modal-fields [data-status="gps"]');
  return capturarGPS(statusEl, fix => {
    const f = n => $(`#modal-fields [name="${n}"]`);
    if (!f("lat")) return false; // janela fechada
    f("lat").value = fix.lat.toFixed(6);
    f("lon").value = fix.lon.toFixed(6);
    if (f("gpsAcc")) f("gpsAcc").value = String(fix.acc);
    if (fix.alt != null) {
      if (f("altitude")) f("altitude").value = String(fix.alt);
      else if (f("alt")) f("alt").value = String(fix.alt);
    }
    return true;
  }, { showStop: true });
}

function collFields({ campo = false, editId = null } = {}) {
  const depois = campo; // no modo campo, estes vão para "Mais campos"
  const nCult = editId ? culturesForCollection(editId).length : 0;
  return [
    { key: "date", label: "Data", type: "date", half: true, default: hojeLocal() },
    { key: "code", label: "Coleta (código)", half: true, default: nextCollCode(state.collections) },
    { key: "tripId", label: "Expedição / viagem (campo)", type: "select", options: tripOptions("campo") },
    { key: "locality", label: "Localidade" },
    {
      key: "site",
      label: "Localidade de campo (mapa)",
      type: "select",
      options: [["", "Automática — pela coordenada ou pelo texto"], ...[...state.sites].sort((a, b) => a.name.localeCompare(b.name)).map(x => [x.name, x.name])],
    },
    { key: "lat", label: "Latitude (graus decimais)", half: true, inputmode: "decimal" },
    { key: "lon", label: "Longitude (graus decimais)", half: true, inputmode: "decimal" },
    { key: "gps", label: campo ? "📍 Recapturar GPS" : "📍 Capturar com o GPS do aparelho", type: "button", status: true },
    { key: "gpsAcc", label: "Precisão GPS (m)", half: true, inputmode: "decimal" },
    { key: "altitude", label: "Altitude (m)", half: true, inputmode: "decimal" },
    { key: "currentId", label: "ID atual (nome científico provisório)" },
    { key: "host", label: "Hospedeiro", half: true },
    { key: "hostGroup", label: "Grupo do hospedeiro", type: "select", groups: HOST_GROUPS, half: true },
    { key: "surveyMode", label: "Modo de busca (protocolo)", type: "select", half: true, options: [["", "—"], ...SURVEY_MODES.map(v => [v, v])] },
    { key: "emergenceDepthCm", label: "Profundidade solo (cm)", half: true, inputmode: "decimal" },
    { key: "morphStage", label: "Fase (morfo)", type: "select", half: true, options: [["", "—"], ...MORPH_STAGES.map(v => [v, v])] },
    { key: "photographed", label: "Fotografado", type: "select", half: true, options: [["nao", "Não"], ["sim", "Sim"]] },
    { key: "silica", label: "Backup DNA sílica-gel", type: "select", half: true, options: [["", "Não / —"], ["sim", "Sim"]] },
    { key: "ctab", label: "Backup úmido CTAB", type: "select", half: true, options: [["", "Não / —"], ["sim", "Sim"]] },
    { key: "substrate", label: "Substrato" },
    ...(editId ? [{
      key: "isolate",
      label: nCult ? `🧫 + Isolar cultura (${nCult} vinculada${nCult > 1 ? "s" : ""})` : "🧫 + Isolar cultura (BOD 25 °C)",
      type: "button",
      status: true,
    }] : []),
    { key: "colltype", label: "Tipo da coleção", type: "select", half: true, options: COLL_TYPES.map(t => [t, t]), more: depois },
    { key: "voucher", label: "Voucher de herbário", half: true, more: depois },
    { key: "barcode", label: "Barcode de herbário", half: true, more: depois },
    { key: "photos", label: "Pasta de fotos (link do Google Drive — opcional)", more: depois },
    { key: "drive", label: "🔍 Abrir as fotos desta coleta no Drive", type: "button", more: depois },
    { key: "notes", label: "Notas", type: "textarea" },
    { key: "family", label: "Família (ex.: Ophiocordycipitaceae)", half: true, more: true },
    { key: "author", label: "Autor do nome (ex.: (Mains) G.H. Sung et al.)", half: true, more: true },
    { key: "determiner", label: "Determinador (ex.: Alves Júnior, T.)", half: true, more: true },
    { key: "detDate", label: "Data de determinação", type: "date", half: true, more: true },
    { key: "country", label: "País", half: true, more: true, default: "Brasil" },
    { key: "stateProv", label: "Estado", half: true, more: true, default: "Amazonas" },
    { key: "municipality", label: "Município", half: true, more: true },
    { key: "addColl", label: "Coletores adicionais (ex.: Araújo, J.P.M.; Zartman, C.E.)", half: true, more: true },
    { key: "culture", label: "Cultura (status)", type: "select", half: true, more: true, options: [["", "—"], ...LAB_CULTURA.map(v => [v, v])] },
    { key: "cultureCode", label: "Código da cultura (INPA-Fungos …)", half: true, more: true },
    { key: "dna", label: "DNA fungo", type: "select", half: true, more: true, options: [["", "—"], ...LAB_DNA.map(v => [v, v])] },
    ...LOCI.map(([k, rot]) => ({ key: k, label: rot, type: "select", half: true, more: true, options: [["", "—"], ...LAB_LOCUS.map(v => [v, v])] })),
    { key: "genome", label: "Genoma fungo", type: "select", half: true, more: true, options: [["", "—"], ...LAB_GENOMA.map(v => [v, v])] },
    { key: "genbank", label: "GenBank fungo (acessos, separados por vírgula)", more: true },
    { key: "hostDna", label: "DNA hospedeiro (cofilogenia)", type: "select", half: true, more: true, options: [["", "—"], ...HOST_DNA_STATUS.map(v => [v, v])] },
    { key: "hostSeq", label: "Seq. hospedeiro (Illumina / COI)", type: "select", half: true, more: true, options: [["", "—"], ...HOST_SEQ_STATUS.map(v => [v, v])] },
    { key: "hostGenbank", label: "GenBank hospedeiro (acessos)", more: true },
  ];
}

function sampleFields() {
  return [
    { key: "collection", label: "Coleção / Herbário (ex: FLOR, IAN, K, C, CBS)", half: true },
    { key: "catalogNumber", label: "Nº de catálogo / voucher", half: true },
    { key: "source", label: "Fonte (ex: empréstimo, visita, doação)", half: true },
    { key: "typeStatus", label: "Status de tipo", type: "select", half: true, options: [["", "—"], ...TYPE_STATUSES.map(v => [v, v])] },
    { key: "currentId", label: "ID atual" },
    { key: "host", label: "Hospedeiro", half: true },
    { key: "hostGroup", label: "Grupo do hospedeiro", type: "select", groups: HOST_GROUPS, half: true },
    { key: "locality", label: "Localidade" },
    { key: "lat", label: "Latitude", half: true, inputmode: "decimal" },
    { key: "lon", label: "Longitude", half: true, inputmode: "decimal" },
    { key: "collector", label: "Coletor", half: true },
    { key: "collDate", label: "Data de coleta (ex: 1998-03-12 ou mar/1998)", half: true },
    { key: "determiner", label: "Determinador", half: true },
    { key: "detDate", label: "Data de determinação", half: true },
    { key: "loanReturnDate", label: "Prazo de devolução do empréstimo", type: "date", half: true },
    { key: "loanReturned", label: "Empréstimo devolvido", type: "select", half: true, options: [["", "Não / em posse"], ["sim", "Sim (devolvido)"]] },
    { key: "museomicsStatus", label: "Museômica / DNA histórico", type: "select", half: true, options: [["", "—"], ...MUSEOMICS_STATUS.map(v => [v, v])] },
    { key: "genbank", label: "GenBank (acessos)", half: true },
    { key: "tripId", label: "Visita a herbário (viagem)", type: "select", options: tripOptions("herbário") },
    { key: "photos", label: "Fotos / pasta no Drive (link https://…)" },
    { key: "drive", label: "🔍 Abrir fotos no Drive", type: "button" },
    { key: "notes", label: "Notas", type: "textarea" },
  ];
}

function makeModalAction(editId = null) {
  return act => {
    if (act === "isolate" && editId) {
      closeModal();
      openCultureEditor(null, { collectionId: editId });
      return;
    }
    if (act === "drive") { // abre o link salvo, ou procura pelo código no Drive
      const codigo = $("#modal-fields [name=code]")?.value?.trim()
        || $("#modal-fields [name=catalogNumber]")?.value?.trim()
        || $("#modal-fields [name=collection]")?.value?.trim()
        || "";
      const link = $("#modal-fields [name=photos]")?.value?.trim() || "";
      const url = photoUrl({ code: codigo, photos: link });
      if (!url || !isSafeHttpUrl(url)) {
        alert("Preencha o código da coleta (ou um link http/https da pasta) primeiro.");
        return;
      }
      window.open(url, "_blank", "noopener");
      return;
    }
    if (act === "gps") startModalGPS();
  };
}

function collMatches(obj, q) {
  const nq = normBusca(q).trim();
  if (!nq) return true;
  const hay = Object.entries(obj)
    .filter(([k]) => k !== "id" && k !== "_u" && k !== "siteId" && k !== "tripId")
    .map(([, v]) => v)
    .join(" ");
  return normBusca(hay).includes(nq);
}

function renderCophyloCell(rec) {
  if (isCophylogenyReady(rec)) {
    return `<span class="badge b-good cophylo-badge" title="Fungo montado e hospedeiro sequenciado/montado (Obj. 5)"><i></i>Par cofilogenia ✓</span>`;
  }
  if (rec.genome || rec.hostSeq || rec.hostDna) {
    return `<span class="coords">parcial</span>`;
  }
  return `<span class="coords">—</span>`;
}

function renderLoanStatus(s) {
  const parts = [];
  if (s.loanReturnDate) {
    if (s.loanReturned === "sim" || s.loanReturned === true) {
      parts.push(`<span class="badge b-good"><i></i>Devolvido</span>`);
    } else {
      const days = diffDaysISO(hojeLocal(), s.loanReturnDate);
      if (days !== null && days < 0) {
        parts.push(`<span class="badge b-crit" title="Empréstimo vencido em ${esc(fmtDate(s.loanReturnDate))}"><i></i>Vencido (${Math.abs(days)}d)</span>`);
      } else if (days !== null && days <= 30) {
        parts.push(`<span class="badge b-warn" title="Prazo de devolução: ${esc(fmtDate(s.loanReturnDate))}"><i></i>Devolver em ${days}d</span>`);
      } else {
        parts.push(`<span class="coords">Devol.: ${esc(fmtDate(s.loanReturnDate))}</span>`);
      }
    }
  }
  if (s.museomicsStatus && s.museomicsStatus !== "não tentado") {
    parts.push(`<span class="tag-chip">DNA: ${esc(s.museomicsStatus)}</span>`);
  }
  if (s.genbank) {
    parts.push(`<span class="coords" title="GenBank: ${esc(s.genbank)}">GB ✓</span>`);
  }
  if (isSafeHttpUrl(s.photos)) {
    parts.push(`<a href="${esc(s.photos)}" target="_blank" rel="noopener" title="Abrir fotos no Drive" style="text-decoration:none;">📷</a>`);
  }
  return parts.length ? `<div class="tag-row">${parts.join("")}</div>` : "—";
}

/* Colunas da tabela: cabeçalho, célula e ordenação definidos num lugar só.
 * type: "nat" = ordem natural (TAJ9 < TAJ30 < TAJ178), "date" = ISO, "txt" = alfabética. */
const COLL_COLS = {
  mine: [
    {
      key: "code", label: "Coleta", type: "nat",
      cell: c => `<span style="font-weight:650; white-space:nowrap;">${esc(c.code || "—")}</span>`
        + (listaDups.has(normTxt(c.code)) ? ` <span class="dup-tag" title="Código repetido — renumere um dos registros">⚠ repetido</span>` : "")
        + (c.morphStage ? `<div class="coords">${esc(c.morphStage)}</div>` : ""),
    },
    { key: "date", label: "Data", type: "date", cls: "num", cell: c => esc(c.date || "—") },
    { key: "colltype", label: "Tipo", type: "txt", cell: c => esc(c.colltype || "—") },
    { key: "currentId", label: "ID atual", type: "txt", cell: c => `<i>${esc(c.currentId || "—")}</i>` },
    { key: "host", label: "Hospedeiro", type: "txt", cell: c => esc(c.host || "—") },
    { key: "hostGroup", label: "Grupo", type: "txt", cell: c => esc(c.hostGroup || "—") },
    {
      key: "locality", label: "Localidade", type: "txt",
      cell: c => `${esc(c.locality || "—")}${(c.lat || c.lon || c.altitude)
        ? `<div class="coords">${[c.lat && c.lon ? `${c.lat}, ${c.lon}` : [c.lat, c.lon].filter(Boolean).join(", "), c.altitude ? `${c.altitude} m` : ""].filter(Boolean).map(esc).join(" · ")}</div>`
        : ""}`,
    },
    { key: "voucher", label: "Voucher / barcode", type: "nat", cell: c => `${esc(c.voucher || "—")}${c.barcode ? `<div class="coords">${esc(c.barcode)}</div>` : ""}` },
    {
      key: "_lab", label: "Lab / Cult.", type: "txt",
      sortVal: c => (isCophylogenyReady(c) ? "2" : culturesForCollection(c.id).length ? "1" : ""),
      cell: c => {
        const cults = culturesForCollection(c.id);
        const bits = [];
        if (isCophylogenyReady(c)) {
          bits.push(`<span class="badge b-good cophylo-badge" title="Fungo montado + hospedeiro sequenciado/montado (Obj. 5)"><i></i>Par cofilogenia ✓</span>`);
        }
        if (cults.length > 0) {
          bits.push(`<button type="button" class="tag-chip link-chip" data-isolate="${esc(c.id)}" title="${cults.length} cultura(s) vinculada(s) — clique para novo isolamento">🧫 ${cults.length} · + Isolar</button>`);
        } else {
          bits.push(`<button type="button" class="link-btn" data-isolate="${esc(c.id)}" title="Iniciar isolamento de cultura na BOD 25 °C" style="font-size:12px;">+ Isolar cultura</button>`);
        }
        return `<div class="tag-row">${bits.join("")}</div>`;
      },
    },
    {
      key: "photographed", label: "Foto", type: "txt", sortVal: c => (c.photographed === "sim" ? "1" : ""),
      cell: c => {
        const url = photoUrl(c), marcado = c.photographed === "sim";
        if (!url || !isSafeHttpUrl(url)) return marcado ? "📷" : "—";
        const dica = isSafeHttpUrl(c.photos) ? "Abrir a pasta de fotos no Drive" : `Procurar “${c.code}” no Google Drive`;
        return `<a href="${esc(url)}" target="_blank" rel="noopener" title="${esc(dica)}"
          style="text-decoration:none;">${marcado ? "📷" : "🔍"}</a>`;
      },
    },
  ],
  ext: [
    {
      key: "collection", label: "Coleção / Catálogo", type: "nat",
      cell: s => `<span style="font-weight:650; white-space:nowrap;">${esc(s.collection || "—")}</span>`
        + (s.catalogNumber ? `<div class="coords">${esc(s.catalogNumber)}</div>` : "")
        + (s.typeStatus && normTxt(s.typeStatus) !== "material adicional"
          ? `<div style="margin-top:2px;"><span class="badge b-blue"><i></i>${esc(s.typeStatus)}</span></div>` : ""),
    },
    { key: "source", label: "Fonte", type: "txt", cell: s => esc(s.source || "—") },
    { key: "currentId", label: "ID atual", type: "txt", cell: s => `<i>${esc(s.currentId || "—")}</i>` },
    { key: "host", label: "Hospedeiro", type: "txt", cell: s => esc(s.host || "—") },
    { key: "hostGroup", label: "Grupo", type: "txt", cell: s => esc(s.hostGroup || "—") },
    { key: "locality", label: "Localidade", type: "txt", cell: s => `${esc(s.locality || "—")}${(s.lat || s.lon) ? `<div class="coords">${esc(s.lat)}, ${esc(s.lon)}</div>` : ""}` },
    { key: "collector", label: "Coletor · data", type: "txt", cell: s => `${esc(s.collector || "—")}${s.collDate ? `<div class="coords">${esc(s.collDate)}</div>` : ""}` },
    { key: "determiner", label: "Determinador · data", type: "txt", cell: s => `${esc(s.determiner || "—")}${s.detDate ? `<div class="coords">${esc(s.detDate)}</div>` : ""}` },
    {
      key: "loanReturnDate", label: "Empréstimo / Lab", type: "date",
      sortVal: s => (s.loanReturned === "sim" || s.loanReturned === true ? "" : String(s.loanReturnDate || "")),
      cell: s => renderLoanStatus(s),
    },
  ],
};

/* Colunas da planilha: mostram todos os campos editáveis, não só o resumo da lista.
 * "norm" reaproveita os mesmos normalizadores do importador — dá para digitar
 * 28/02/2023 numa data, 2°55'47.2"S numa coordenada ou "auchen" num grupo. */
const GRID_COLS = {
  mine: [
    { key: "code", label: "Coleta", w: 92, type: "nat", stick: true },
    { key: "date", label: "Data", w: 108, type: "date", norm: "date" },
    { key: "currentId", label: "ID atual", w: 210, type: "txt" },
    { key: "host", label: "Hospedeiro", w: 165, type: "txt" },
    { key: "hostGroup", label: "Grupo do hospedeiro", w: 175, type: "txt", norm: "hostgroup", list: "dl-grupo" },
    { key: "locality", label: "Localidade", w: 230, type: "txt" },
    { key: "site", label: "Localidade de campo", w: 165, type: "txt", norm: "site", list: "dl-sites" },
    { key: "lat", label: "Latitude", w: 100, type: "txt", norm: "coord" },
    { key: "lon", label: "Longitude", w: 100, type: "txt", norm: "coord" },
    { key: "gpsAcc", label: "Precisão GPS (m)", w: 92, type: "nat", norm: "num" },
    { key: "altitude", label: "Altitude (m)", w: 92, type: "nat", norm: "num" },
    { key: "substrate", label: "Substrato", w: 155, type: "txt" },
    { key: "surveyMode", label: "Modo de busca", w: 175, type: "txt", norm: "lista", opcoes: SURVEY_MODES, list: "dl-survey" },
    { key: "emergenceDepthCm", label: "Profund. (cm)", w: 96, type: "nat", norm: "num" },
    { key: "morphStage", label: "Fase (morfo)", w: 112, type: "txt", norm: "lista", opcoes: MORPH_STAGES, list: "dl-morph" },
    { key: "silica", label: "Sílica", w: 68, type: "txt", simOnly: true, list: "dl-sim" },
    { key: "ctab", label: "CTAB", w: 68, type: "txt", simOnly: true, list: "dl-sim" },
    { key: "colltype", label: "Tipo da coleção", w: 175, type: "txt", norm: "colltype", list: "dl-tipo" },
    { key: "voucher", label: "Voucher", w: 115, type: "nat" },
    { key: "barcode", label: "Barcode", w: 115, type: "nat" },
    { key: "photographed", label: "Foto", w: 74, type: "txt", norm: "bool", list: "dl-simnao" },
    { key: "photos", label: "Pasta de fotos", w: 160, type: "txt" },
    { key: "notes", label: "Notas", w: 260, type: "txt" },
    { key: "_cophylo", label: "Cofilogenia", w: 148, type: "txt", lab: true, readonly: true, sortVal: r => (isCophylogenyReady(r) ? "1" : "") },
    { key: "culture", label: "Cultura", w: 120, type: "txt", norm: "lista", opcoes: LAB_CULTURA, list: "dl-cultura", lab: true },
    { key: "cultureCode", label: "Cód. cultura", w: 145, type: "txt", lab: true },
    { key: "dna", label: "DNA fungo", w: 100, type: "txt", norm: "lista", opcoes: LAB_DNA, list: "dl-dna", lab: true },
    ...LOCI.map(([k, rot]) => ({ key: k, label: rot, w: 108, type: "txt", norm: "lista", opcoes: LAB_LOCUS, list: "dl-locus", lab: true })),
    { key: "genome", label: "Genoma fungo", w: 120, type: "txt", norm: "lista", opcoes: LAB_GENOMA, list: "dl-genoma", lab: true },
    { key: "genbank", label: "GenBank fungo", w: 195, type: "txt", lab: true },
    { key: "hostDna", label: "DNA hospedeiro", w: 122, type: "txt", norm: "lista", opcoes: HOST_DNA_STATUS, list: "dl-host-dna", lab: true },
    { key: "hostSeq", label: "Seq. hospedeiro", w: 132, type: "txt", norm: "lista", opcoes: HOST_SEQ_STATUS, list: "dl-host-seq", lab: true },
    { key: "hostGenbank", label: "GenBank hospedeiro", w: 185, type: "txt", lab: true },
    { key: "family", label: "Família", w: 170, type: "txt", etq: true },
    { key: "author", label: "Autor do nome", w: 190, type: "txt", etq: true },
    { key: "determiner", label: "Determinador", w: 160, type: "txt", etq: true },
    { key: "detDate", label: "Data de det.", w: 108, type: "date", norm: "date", etq: true },
    { key: "country", label: "País", w: 100, type: "txt", etq: true },
    { key: "stateProv", label: "Estado", w: 110, type: "txt", etq: true },
    { key: "municipality", label: "Município", w: 150, type: "txt", etq: true },
    { key: "addColl", label: "Coletores adicionais", w: 230, type: "txt", etq: true },
  ],
  ext: [
    { key: "collection", label: "Coleção", w: 100, type: "nat", stick: true },
    { key: "catalogNumber", label: "Nº catálogo", w: 130, type: "nat" },
    { key: "typeStatus", label: "Status de tipo", w: 130, type: "txt", norm: "lista", opcoes: TYPE_STATUSES, list: "dl-type-status" },
    { key: "source", label: "Fonte", w: 130, type: "txt" },
    { key: "currentId", label: "ID atual", w: 210, type: "txt" },
    { key: "host", label: "Hospedeiro", w: 165, type: "txt" },
    { key: "hostGroup", label: "Grupo do hospedeiro", w: 175, type: "txt", norm: "hostgroup", list: "dl-grupo" },
    { key: "locality", label: "Localidade", w: 230, type: "txt" },
    { key: "lat", label: "Latitude", w: 100, type: "txt", norm: "coord" },
    { key: "lon", label: "Longitude", w: 100, type: "txt", norm: "coord" },
    { key: "collector", label: "Coletor", w: 150, type: "txt" },
    { key: "collDate", label: "Data de coleta", w: 120, type: "txt" },
    { key: "determiner", label: "Determinador", w: 150, type: "txt" },
    { key: "detDate", label: "Data de determinação", w: 130, type: "txt" },
    { key: "loanReturnDate", label: "Devol. empréstimo", w: 125, type: "date", norm: "date" },
    { key: "loanReturned", label: "Devolvido", w: 86, type: "txt", simOnly: true, list: "dl-sim" },
    { key: "museomicsStatus", label: "Museômica", w: 120, type: "txt", norm: "lista", opcoes: MUSEOMICS_STATUS, list: "dl-museomics" },
    { key: "genbank", label: "GenBank", w: 185, type: "txt" },
    { key: "photos", label: "Fotos (Drive)", w: 170, type: "txt" },
    { key: "notes", label: "Notas", w: 260, type: "txt" },
  ],
};

function gridColsVisiveis() {
  const todas = GRID_COLS[collSub] || GRID_COLS.mine;
  if (collSub !== "mine" || gridGrupo === "todas") return todas;
  if (gridGrupo === "lab") return todas.filter(c => ["code", "currentId", "host"].includes(c.key) || c.lab);
  if (gridGrupo === "etq") return todas.filter(c => ["code", "currentId", "date", "locality", "lat", "lon"].includes(c.key) || c.etq);
  return todas.filter(c => !c.lab && !c.etq);
}

function sortColl(rows, cols, sort) {
  const col = cols.find(c => c.key === sort.key) || cols[0];
  const val = r => String((col.sortVal ? col.sortVal(r) : r[col.key]) ?? "").trim();
  const fator = sort.dir === "desc" ? -1 : 1;
  return [...rows].sort((x, y) => {
    const a = val(x), b = val(y);
    if (!a || !b) return a === b ? 0 : (a ? -1 : 1); // vazios sempre no fim, nos dois sentidos
    const base = col.type === "nat"
      ? a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" })
      : col.type === "date" ? a.localeCompare(b)
      : a.localeCompare(b, "pt-BR", { sensitivity: "base" });
    return base * fator || String(x.code || x.collection || "").localeCompare(String(y.code || y.collection || ""), "pt-BR", { numeric: true });
  });
}

function collHeader(cols, sort, { todos = false, totalRows = 0 } = {}) {
  return `<tr><th class="col-sel" title="Selecionar todas as linhas visíveis (${totalRows})">`
    + `<input type="checkbox" class="lsel-todas" ${todos ? "checked" : ""} aria-label="Selecionar todas as linhas visíveis"></th>`
    + cols.map(c => {
      const atual = c.key === sort.key;
      const seta = atual ? (sort.dir === "asc" ? "▲" : "▼") : "▾";
      return `<th class="sortable ${atual ? "sorted" : ""} ${c.cls === "num" ? "num" : ""}" data-sort="${c.key}"
        aria-sort="${atual ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}"
        title="Ordenar por ${esc(c.label)}">${esc(c.label)}<span class="arrow">${seta}</span></th>`;
    }).join("") + "</tr>";
}

/* ================= qualidade dos dados ================= */
const isCultureValidated = cu =>
  cu && (cu.validationStatus === "confirmado" || cu.matchesSource === "confirmado" || cu.validation === "confirmado");
const isCulturePureOrDeposited = cu =>
  cu && (cu.phase === "Pura / mantida" || cu.phase === "Depositada");

function unvalidatedCulturesAudit() {
  const cults = (state.cultures || []).filter(Boolean);
  const validatedCollIds = new Set(cults.filter(cu => cu.collectionId && isCultureValidated(cu)).map(cu => cu.collectionId));
  const unvalCults = cults.filter(cu => isCulturePureOrDeposited(cu) && !isCultureValidated(cu));
  const unvalCultCollIds = new Set(unvalCults.map(cu => cu.collectionId).filter(Boolean));
  const unvalSpecimens = state.collections.filter(
    c => c && c.culture === "isolada" && !validatedCollIds.has(c.id) && !unvalCultCollIds.has(c.id),
  );
  const allFlaggedCollIds = new Set([
    ...unvalSpecimens.map(c => c.id),
    ...[...unvalCultCollIds].filter(id => Boolean(collectionById(id))),
  ]);
  return {
    total: unvalCults.length + unvalSpecimens.length,
    unvalCults,
    unvalSpecimens,
    allFlaggedCollIds,
  };
}

const VERIFICACOES = [
  { id: "dup", scope: "mine", nivel: "erro", rotulo: "Código de coleta repetido", fn: (c, d) => d.has(normTxt(c.code)) },
  { id: "semcod", scope: "mine", nivel: "erro", rotulo: "Sem código de coleta", fn: c => !String(c.code || "").trim() },
  {
    id: "coordfora", scope: "mine", nivel: "erro", rotulo: "Coordenada inválida ou fora da Amazônia",
    fn: c => (numOk(c.lat) || numOk(c.lon) || String(c.lat || c.lon || "").trim())
      && (!numOk(c.lat) || !numOk(c.lon) || +c.lat < -19 || +c.lat > 6 || +c.lon < -80 || +c.lon > -43),
  },
  { id: "datafut", scope: "mine", nivel: "erro", rotulo: "Data no futuro", fn: c => /^\d{4}-\d{2}-\d{2}$/.test(c.date || "") && c.date > hojeLocal() },
  { id: "datainv", scope: "mine", nivel: "erro", rotulo: "Data em formato não reconhecido", fn: c => String(c.date || "").trim() && !/^\d{4}-\d{2}-\d{2}$/.test(c.date) },
  { id: "grupofora", scope: "mine", nivel: "aviso", rotulo: "Grupo do hospedeiro fora da lista (veio de planilha)", fn: c => c.hostGroup && !HOST_FLAT.includes(c.hostGroup) },
  { id: "semgrupo", scope: "mine", nivel: "aviso", rotulo: "Hospedeiro sem grupo", fn: c => String(c.host || "").trim() && !String(c.hostGroup || "").trim() },
  { id: "idsemhost", scope: "mine", nivel: "aviso", rotulo: "Com identificação, mas sem hospedeiro", fn: c => String(c.currentId || "").trim() && !String(c.host || "").trim() },
  { id: "semdata", scope: "mine", nivel: "aviso", rotulo: "Sem data de coleta", fn: c => !String(c.date || "").trim() },
  { id: "semprec", scope: "mine", nivel: "aviso", rotulo: "Coordenada sem precisão do GPS", fn: c => numOk(c.lat) && numOk(c.lon) && !String(c.gpsAcc || "").trim() },
  { id: "fotosemlink", scope: "mine", nivel: "aviso", rotulo: "Fotografada, sem link direto da pasta no Drive", fn: c => c.photographed === "sim" && !String(c.photos || "").trim() },
  {
    id: "sembackup", scope: "mine", nivel: "aviso",
    rotulo: "Hemiptera sem backup molecular (nem sílica nem CTAB)",
    fn: c => ehHemiptera(c) && c.silica !== "sim" && c.ctab !== "sim",
  },
  {
    id: "subsemprof", scope: "mine", nivel: "aviso",
    rotulo: "Coleta subterrânea sem profundidade (cm)",
    fn: c => c.surveyMode === "Solo/subterrâneo (ninfa)" && !String(c.emergenceDepthCm ?? "").trim(),
  },
  {
    id: "cultsemval", scope: "cult", nivel: "aviso",
    rotulo: "Cultura isolada sem validação por sequência",
    countFn: () => unvalidatedCulturesAudit().total,
    filterFn: () => {
      const { allFlaggedCollIds } = unvalidatedCulturesAudit();
      return c => allFlaggedCollIds.has(c.id);
    },
  },
  {
    id: "emprestimo", scope: "ext", nivel: "aviso",
    rotulo: "Empréstimo de herbário próximo do vencimento / atrasado",
    nivelFn: () => (dueHerbariumLoans(30).some(l => l.isOverdue) ? "erro" : "aviso"),
    countFn: () => dueHerbariumLoans(30).length,
    filterFn: () => {
      const ids = new Set(dueHerbariumLoans(30).map(l => l.id));
      return s => ids.has(s.id);
    },
  },
];

function filtroQualidade() {
  if (!collFiltro) return null;
  const expectedSub = collFiltro.scope || "mine";
  if (collSub !== expectedSub) return null;
  if (collFiltro.fn) return collFiltro.fn;
  const v = VERIFICACOES.find(x => x.id === collFiltro.id);
  if (!v) return null;
  if (v.filterFn) return v.filterFn();
  const d = codigosDuplicados();
  return c => v.fn(c, d);
}

function levantarProblemas() {
  const d = codigosDuplicados();
  return VERIFICACOES.map(v => ({
    ...v,
    nivel: v.nivelFn ? v.nivelFn() : v.nivel,
    n: v.countFn ? v.countFn() : state.collections.filter(c => v.fn(c, d)).length,
  })).filter(v => v.n);
}

function atualizarBotaoQualidade() {
  const b = $("#btn-qual");
  if (!b) return;
  const p = levantarProblemas();
  const erros = p.filter(x => x.nivel === "erro").reduce((s, x) => s + x.n, 0);
  b.textContent = erros ? `⚠ Qualidade · ${erros}` : "Qualidade";
  b.title = erros ? `${erros} ${erros === 1 ? "problema provável" : "problemas prováveis"} nos dados` : "Verificar a qualidade dos dados";
}

function abrirQualidade() {
  const p = levantarProblemas();
  $("#qual-corpo").innerHTML = p.length
    ? p.map(v => `<button type="button" class="qual-item" data-qual="${v.id}">
        <span class="qual-nivel ${v.nivel}">${v.nivel === "erro" ? "erro" : "aviso"}</span>
        <span class="qual-rot">${esc(v.rotulo)}</span>
        <span class="qual-n">${v.n} ${v.n === 1 ? "registro" : "registros"} →</span></button>`).join("")
    : `<div class="empty">Nenhum problema encontrado nas coletas, culturas e empréstimos. 🎉</div>`;
  $("#qual-modal").showModal();
}

/* ================= cola de primers de bancada ================= */

function copyTextSafe(txt, msgOk) {
  const fallback = () => { toast("Não foi possível copiar automaticamente."); };
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard.writeText(txt).then(() => toast(msgOk)).catch(fallback);
  } else {
    fallback();
  }
}

function openPrimersModal() {
  const modal = $("#modal");
  const saveBtn = $("#modal-save");
  const cancelBtn = $("#modal-cancel");
  const restore = () => {
    if (saveBtn) saveBtn.style.display = "";
    if (cancelBtn) cancelBtn.textContent = "Cancelar";
    modal?.classList.remove("wide");
  };
  openModal({
    title: "Primers — Ophiocordyceps (5 loci)",
    fields: [],
    onSave: () => "noop",
    onOpen: wrap => {
      if (saveBtn) saveBtn.style.display = "none";
      if (cancelBtn) cancelBtn.textContent = "Fechar";
      modal?.classList.add("wide");
      modal?.addEventListener("close", restore, { once: true });
      const box = document.createElement("div");
      box.style.display = "grid";
      box.style.gap = "12px";
      box.innerHTML = `
        <div class="imp-note">
          Cola de bancada para PCR/Sanger (Dataset 1 — filogenia multilocus de <i>Ophiocordycipitaceae</i>).
        </div>
        <div class="tblwrap">
          <table class="tbl primer-table">
            <thead>
              <tr><th>Locus</th><th>Primers (F / R)</th><th>Referência</th><th>Notas</th><th></th></tr>
            </thead>
            <tbody>
              ${PRIMERS_OPHIO.map((p, i) => `<tr>
                <td style="font-weight:650; white-space:nowrap;">${esc(p.locus)}</td>
                <td style="font-family:ui-monospace, SFMono-Regular, Menlo, monospace; white-space:nowrap;">${esc(p.primers)}</td>
                <td style="font-size:12.5px;">${esc(p.ref)}</td>
                <td style="font-size:12.5px; color:var(--ink-2);">${esc(p.notes)}</td>
                <td><button type="button" class="btn ghost sm" data-copy-primer="${i}">Copiar</button></td>
              </tr>`).join("")}
            </tbody>
          </table>
        </div>
        <div style="display:flex; justify-content:flex-end;">
          <button type="button" class="btn ghost sm" data-copy-all-primers>Copiar todos os 5 pares</button>
        </div>`;
      box.addEventListener("click", ev => {
        const one = ev.target.closest("[data-copy-primer]");
        if (one) {
          const p = PRIMERS_OPHIO[Number(one.dataset.copyPrimer)];
          if (p) copyTextSafe(`${p.locus}: ${p.primers} (${p.ref})`, `Copiado: ${p.primers}`);
          return;
        }
        if (ev.target.closest("[data-copy-all-primers]")) {
          const all = PRIMERS_OPHIO.map(p => `${p.locus}\t${p.primers}\t${p.ref}`).join("\n");
          copyTextSafe(all, "Tabela de primers copiada.");
        }
      });
      wrap.appendChild(box);
    },
  });
}

/* ================= desfazer =================
 * Cada operação (uma célula, um preenchimento em lote, uma exclusão) é UM passo.
 * entries: [{ id, before, index }] — before = cópia do registro antes (null se foi criado). */
const undoStack = [];
const UNDO_MAX = 50;

export function pushUndo(label, lista, entries) {
  if (!entries.length) return;
  undoStack.push({ label, lista, entries: entries.map(en => ({ ...en, before: en.before ? JSON.parse(JSON.stringify(en.before)) : null })) });
  if (undoStack.length > UNDO_MAX) undoStack.shift();
}

export function undo() {
  const op = undoStack.pop();
  if (!op) return;
  const arr = state[op.lista];
  // exclusões guardam os índices em ordem decrescente; ao inverter, reinsere do menor para o maior
  [...op.entries].reverse().forEach(({ id, before, index }) => {
    const i = arr.findIndex(x => x.id === id);
    if (before === null) { if (i >= 0) arr.splice(i, 1); return; }
    const { _u, ...dados } = before;
    if (i >= 0) {
      Object.keys(arr[i]).forEach(k => { if (k !== "id" && k !== "_u") delete arr[i][k]; });
      Object.assign(arr[i], dados);
    } else {
      arr.splice(Math.min(index ?? arr.length, arr.length), 0, dados);
    }
  });
  save({ dirtyLists: [op.lista], views: ["coll", "dash", "mapa", "trip"] });
  markDirty(["coll", "dash", "mapa", "trip"]);
  renderDirty();
  toast(`Desfeito: ${op.label}`);
}

/* ================= filtragem e alvos de exportação ================= */

function collFiltradas({ incluirNovos = false } = {}) {
  if (collSub === "cult") return [];
  const mine = collSub === "mine";
  const base = mine ? state.collections : state.samples;
  const q = collQuery.trim();
  const fq = filtroQualidade();
  return base.filter(r => {
    if (incluirNovos && collView === "planilha" && gridNovos.has(r.id)) return true;
    if (collSoHemiptera && !ehHemiptera(r)) return false;
    if (fq && !fq(r)) return false;
    return collMatches(r, q);
  });
}

function matAlvos() {
  if (collSub === "cult") return [];
  if (gridSel.size) {
    const sel = gridSelecionados();
    if (sel.length) return sel;
  }
  return collFiltradas();
}

function matAlvosRotulo(fem = false, n = 2) {
  const pl = n !== 1;
  if (gridSel.size && gridSelecionados().length) return fem ? (pl ? " selecionadas" : " selecionada") : (pl ? " selecionados" : " selecionado");
  if (collQuery.trim() || filtroQualidade() || collSoHemiptera) return fem ? (pl ? " filtradas" : " filtrada") : (pl ? " filtrados" : " filtrado");
  return "";
}

/* ================= renderização ================= */

function renderGrid(rows, cols, sort, cap) {
  const wrapAntigo = $("#coll-grid .grid-wrap");
  const rolagem = wrapAntigo ? { top: wrapAntigo.scrollTop, left: wrapAntigo.scrollLeft } : null;
  const ativo = document.activeElement;
  if (!gridFoco && ativo && ativo.closest && ativo.closest("#coll-grid") && ativo.dataset.key) {
    gridFoco = { id: ativo.closest("tr").dataset.id, key: ativo.dataset.key };
  }

  gridFiltered = rows;
  gridRows = rows.slice(0, cap);
  const vivos = new Set(state[gridLista()].map(r => r.id));
  gridSel.forEach(id => { if (!vivos.has(id)) gridSel.delete(id); });
  const dups = collSub === "mine" ? codigosDuplicados() : new Set();
  const nSel = gridSelecionados().length;
  const todos = rows.length > 0 && nSel === rows.length;

  const dl = (id, itens) => `<datalist id="${id}">${itens.map(v => `<option value="${esc(v)}"></option>`).join("")}</datalist>`;
  const cabecalho = cols.map(c => {
    const atual = c.key === sort.key;
    const seta = atual ? (sort.dir === "asc" ? "▲" : "▼") : "▾";
    const fixo = c.stick ? `class="stick ${atual ? "sorted" : ""}" style="min-width:${c.w}px; left:${LARG_1A_COL}px"` : `class="${atual ? "sorted" : ""}" style="min-width:${c.w}px"`;
    return `<th data-sort="${c.key}" ${fixo} title="Ordenar por ${esc(c.label)}">${esc(c.label)}<span class="arrow">${seta}</span></th>`;
  }).join("");

  const celula = (rec, c, i, j, novo) => {
    const estilo = c.stick ? `min-width:${c.w}px; left:${LARG_1A_COL}px` : `min-width:${c.w}px`;
    if (c.readonly) {
      const html = novo ? "" : (c.key === "_cophylo" ? renderCophyloCell(rec) : "");
      return `<td data-readonly-key="${c.key}" style="${estilo}; padding:4px 8px; vertical-align:middle;">${html}</td>`;
    }
    const dup = c.key === "code" && dups.has(normTxt(rec.code));
    const val = c.key === "site" && !rec.site && rec.siteId ? (siteById(rec.siteId)?.name || "") : (rec[c.key] ?? "");
    return `<td class="${c.stick ? "stick" : ""}" style="${estilo}"><input value="${esc(val)}"
      data-r="${i}" data-c="${j}" data-key="${c.key}" ${novo ? 'data-new="1"' : ""} ${c.list ? `list="${c.list}"` : ""}
      ${dup ? 'class="dup" title="Código repetido — renumere um dos registros"' : ""}
      ${novo && j === 0 ? 'placeholder="+ nova linha"' : ""} autocomplete="off" spellcheck="false"></td>`;
  };
  const corpo = gridRows.map((rec, i) => `<tr data-id="${rec.id}" class="${gridSel.has(rec.id) ? "sel" : ""}">
      <td class="rownum stick" style="min-width:${LARG_1A_COL}px">
        <input type="checkbox" class="gsel" data-i="${i}" ${gridSel.has(rec.id) ? "checked" : ""} aria-label="Selecionar linha ${i + 1}">
        <span>${i + 1}</span>
        <button type="button" class="gabrir" title="Abrir o registro completo (GPS, fotos…)" aria-label="Abrir registro">↗</button>
      </td>${cols.map((c, j) => celula(rec, c, i, j, false)).join("")}</tr>`).join("")
    + `<tr class="novo" data-id=""><td class="rownum stick" style="min-width:${LARG_1A_COL}px"><span>+</span></td>`
    + cols.map((c, j) => celula({}, c, gridRows.length, j, true)).join("") + `</tr>`;

  const podeDesfazer = undoStack.length > 0;
  $("#coll-grid").innerHTML =
    dl("dl-grupo", HOST_FLAT) + dl("dl-tipo", COLL_TYPES) + dl("dl-simnao", ["sim", "nao"]) + dl("dl-sim", ["sim"])
    + dl("dl-sites", state.sites.map(x => x.name))
    + dl("dl-survey", SURVEY_MODES) + dl("dl-morph", MORPH_STAGES)
    + dl("dl-cultura", LAB_CULTURA) + dl("dl-dna", LAB_DNA) + dl("dl-locus", LAB_LOCUS) + dl("dl-genoma", LAB_GENOMA)
    + dl("dl-host-dna", HOST_DNA_STATUS) + dl("dl-host-seq", HOST_SEQ_STATUS)
    + dl("dl-type-status", TYPE_STATUSES) + dl("dl-museomics", MUSEOMICS_STATUS)
    + (collSub === "mine" ? `<div class="grid-bar"><span class="gsel-n">Colunas:</span>
        <div class="seg seg-sm" id="grid-grupos">
          ${[["coleta", "Coleta"], ["lab", "Laboratório"], ["etq", "Etiqueta"], ["todas", "Todas"]].map(([v, r]) =>
            `<button type="button" data-ggrupo="${v}" class="${gridGrupo === v ? "active" : ""}">${r}</button>`).join("")}
        </div></div>` : "")
    + `<div class="grid-bar">
        <span class="gsel-n">${nSel ? `<b>${nSel}</b> ${nSel === 1 ? "selecionada" : "selecionadas"}` : "Nenhuma linha selecionada"}</span>
        <button type="button" class="btn ghost sm" data-gacao="preencher" ${nSel ? "" : "disabled"}>Preencher coluna…</button>
        <button type="button" class="btn ghost sm" data-gacao="sugerir"
          title="${nSel ? "Nas linhas selecionadas" : "Em todas as linhas visíveis"} com hospedeiro e sem grupo">Sugerir grupo do hospedeiro</button>
        <button type="button" class="btn danger sm" data-gacao="excluir" ${nSel ? "" : "disabled"}>Excluir</button>
        ${nSel ? `<button type="button" class="btn ghost sm" data-gacao="limpar">Limpar seleção</button>` : ""}
        <span class="grow"></span>
        <button type="button" class="btn ghost sm" data-gacao="desfazer" ${podeDesfazer ? "" : "disabled"}
          title="${podeDesfazer ? "Desfazer: " + esc(undoStack[undoStack.length - 1].label) : "Nada para desfazer"}">↶ Desfazer</button>
      </div>`
    + `<div class="grid-wrap"><table class="grid"><thead><tr>
        <th class="stick" style="min-width:${LARG_1A_COL}px; cursor:default">
          <input type="checkbox" class="gsel-todas" ${todos ? "checked" : ""} title="Selecionar todas as linhas visíveis (${rows.length})" aria-label="Selecionar todas">
        </th>${cabecalho}</tr></thead>`
    + `<tbody>${corpo}</tbody></table></div>`
    + `<div class="grid-help">Edite direto nas células — cada alteração salva sozinha.
       <kbd>Enter</kbd>/<kbd>↓</kbd> desce · <kbd>Tab</kbd> avança · <kbd>Ctrl</kbd>+<kbd>D</kbd> repete o valor de cima ·
       <kbd>Ctrl</kbd>+<kbd>Z</kbd> desfaz · <kbd>Shift</kbd>+clique seleciona um intervalo.
       Datas, coordenadas e grupos são corrigidos ao sair da célula (a célula pisca quando isso acontece).</div>`;

  const cbTodas = $("#coll-grid .gsel-todas");
  if (cbTodas) cbTodas.indeterminate = nSel > 0 && !todos;
  const wrap = $("#coll-grid .grid-wrap");
  if (wrap && rolagem) { wrap.scrollTop = rolagem.top; wrap.scrollLeft = rolagem.left; }
  if (gridFoco) {
    const linha = gridFoco.id ? [...document.querySelectorAll("#coll-grid tbody tr")].find(t => t.dataset.id === gridFoco.id) : null;
    const alvo = linha && linha.querySelector(`input[data-key="${gridFoco.key}"]`);
    if (alvo) alvo.focus({ preventScroll: false });
    gridFoco = null;
  }
}

export function renderColl() {
  listaDups = codigosDuplicados();
  const isCult = collSub === "cult";
  const mine = collSub === "mine";

  document.querySelectorAll("#coll-seg button").forEach(b => b.classList.toggle("active", b.dataset.sub === collSub));
  const btnMine = $("#coll-seg [data-sub=mine]");
  const btnCult = $("#coll-seg [data-sub=cult]");
  const btnExt = $("#coll-seg [data-sub=ext]");
  if (btnMine) btnMine.textContent = `Minhas coletas (${state.collections.length})`;
  if (btnCult) btnCult.textContent = `Culturas (BOD) (${(state.cultures || []).length})`;
  if (btnExt) btnExt.textContent = `Amostras em coleções (${state.samples.length})`;

  const setHidden = (sel, hide) => {
    const el = $(sel);
    if (el) el.hidden = hide;
  };
  setHidden("#coll-view", isCult);
  setHidden("#coll-search", isCult);
  setHidden("#btn-coll-hemi", isCult);
  setHidden("#btn-qual", isCult);
  setHidden("#btn-add-coll", isCult);
  setHidden("#btn-imp-coll", isCult);
  setHidden("#btn-mat", isCult);
  setHidden("#btn-etq", isCult);
  setHidden("#btn-csv-coll", isCult);
  setHidden("#btn-dwc", isCult);
  setHidden("#btn-add-cult", !isCult);
  setHidden("#coll-cultures", !isCult);

  const tableCard = $("#coll-table")?.closest(".card");
  if (tableCard) tableCard.hidden = isCult;

  const hintEl = $("#coll-hint");
  if (hintEl) {
    hintEl.textContent = isCult
      ? "Culturas vivas e checagens semanais na BOD 25 °C (protocolo de 12 semanas)."
      : mine
        ? "Clique numa linha para ver/editar todos os campos."
        : "Espécimes examinados ou emprestados de herbários (FLOR, IAN, K, C, CBS…).";
  }

  if (isCult) {
    setHidden("#coll-filtro", true);
    setHidden("#coll-selbar", true);
    const cultEl = $("#coll-cultures");
    if (cultEl) renderCultures(cultEl);
    return;
  }

  const q = collQuery.trim();
  const btnAdd = $("#btn-add-coll");
  if (btnAdd) btnAdd.textContent = mine ? "+ Nova coleta" : "+ Nova amostra";
  const btnHemi = $("#btn-coll-hemi");
  if (btnHemi) btnHemi.setAttribute("aria-pressed", String(collSoHemiptera));
  const t = $("#coll-table"), empty = $("#coll-empty"), selBar = $("#coll-selbar");
  const CAP = 400; // desenha no máximo 400 linhas por vez: mantém a tela leve com milhares de registros
  const cols = COLL_COLS[collSub], sort = collSort[collSub];
  const base = mine ? state.collections : state.samples;
  const colsOrdem = collView === "planilha" ? GRID_COLS[collSub] : cols;
  const fq = filtroQualidade();
  const rows = sortColl(collFiltradas({ incluirNovos: true }), colsOrdem, sort);
  const chip = $("#coll-filtro");
  if (chip) {
    chip.hidden = !fq;
    if (fq) chip.innerHTML = `Mostrando só: <b>${esc(collFiltro.rotulo)}</b> <button type="button" data-limpar-filtro aria-label="Remover filtro">✕ remover filtro</button>`;
  }
  atualizarBotaoQualidade();
  document.querySelectorAll("#coll-view button").forEach(x => x.classList.toggle("active", x.dataset.view === collView));

  if (collView === "planilha") {
    if (selBar) selBar.hidden = true;
    t.closest(".tblwrap").style.display = "none";
    $("#coll-grid").style.display = "";
    renderGrid(rows, gridColsVisiveis(), sort, CAP); // sempre desenha: a linha em branco serve para cadastrar
    empty.style.display = "none";
    $("#coll-count").textContent = `${rows.length} de ${base.length} ${mine ? "coletas" : "amostras"}`
      + (rows.length > CAP ? ` · editando as ${CAP} primeiras — use a busca para filtrar` : "");
    return;
  }
  t.closest(".tblwrap").style.display = "";
  $("#coll-grid").style.display = "none";

  gridFiltered = rows;
  gridRows = rows.slice(0, CAP);
  const vivos = new Set(state[gridLista()].map(r => r.id));
  gridSel.forEach(id => { if (!vivos.has(id)) gridSel.delete(id); });
  const nSel = gridSelecionados().length;
  const nSelTotal = gridSel.size;
  const todos = rows.length > 0 && nSel === rows.length;

  if (selBar) {
    selBar.hidden = !nSelTotal;
    if (nSelTotal) {
      selBar.innerHTML = nSel
        ? `<span class="selbar-count"><b>${nSel}</b> ${nSel === 1 ? "selecionada" : "selecionadas"}${nSelTotal > nSel ? ` <span class="coords">(${nSelTotal} no total)</span>` : ""}</span>`
          + `<div class="selbar-actions">`
          + (mine ? `<button type="button" class="btn primary sm" data-lsel-acao="etq">Etiquetas</button>` : "")
          + `<button type="button" class="btn ghost sm" data-lsel-acao="mat">Material examinado</button>`
          + `<button type="button" class="btn ghost sm" data-lsel-acao="csv">CSV</button>`
          + `<button type="button" class="btn ghost sm" data-lsel-acao="limpar">Limpar seleção</button>`
          + `</div>`
        : `<span class="selbar-count"><b>${nSelTotal}</b> ${nSelTotal === 1 ? "selecionada" : "selecionadas"} fora do filtro atual</span>`
          + `<div class="selbar-actions"><button type="button" class="btn ghost sm" data-lsel-acao="limpar">Limpar seleção</button></div>`;
    } else {
      selBar.innerHTML = "";
    }
  }

  t.innerHTML = rows.length
    ? `<thead>${collHeader(cols, sort, { todos, totalRows: rows.length })}</thead><tbody>`
      + gridRows.map((r, i) => `<tr class="rowlink${gridSel.has(r.id) ? " sel" : ""}" data-kind="${collSub}" data-id="${r.id}">`
        + `<td class="col-sel"><input type="checkbox" class="lsel" data-i="${i}" ${gridSel.has(r.id) ? "checked" : ""} aria-label="Selecionar ${esc(r.code || r.collection || `linha ${i + 1}`)}"></td>`
        + cols.map(c => `<td class="${c.cls || ""}">${c.cell(r)}</td>`).join("") + `</tr>`).join("")
      + `</tbody>`
    : "";
  const cbTodas = t.querySelector(".lsel-todas");
  if (cbTodas) cbTodas.indeterminate = nSel > 0 && !todos;

  empty.style.display = rows.length ? "none" : "";
  const filtrado = !!(q || fq || collSoHemiptera);
  empty.textContent = filtrado
    ? (mine ? "Nenhuma coleta corresponde aos filtros atuais." : "Nenhuma amostra corresponde aos filtros atuais.")
    : (mine ? "Nenhuma coleta registrada ainda — use “+ Nova coleta” no campo." : "Nenhuma amostra de coleção cadastrada ainda.");
  $("#coll-count").textContent = `${rows.length} de ${base.length} ${mine ? "coletas" : "amostras"}`
    + (rows.length > CAP ? ` · mostrando as ${CAP} primeiras — use a busca para filtrar` : "");
}

/* ================= edição de célula e ações da planilha ================= */

const gridCols = () => GRID_COLS[collSub] || GRID_COLS.mine;

function gridCommit(input) {
  const col = gridCols().find(c => c.key === input.dataset.key);
  if (!col || col.readonly) return;
  const digitado = input.value.trim();
  const novo = normGridCell(col, input.value);
  const piscar = () => {
    if (!novo || novo === digitado) return;
    input.title = `Ajustado de “${digitado}”`;
    input.classList.remove("ajustado");
    void input.offsetWidth;
    input.classList.add("ajustado");
  };
  input.value = novo;

  if (input.dataset.new) { // linha em branco do fim: vira registro ao receber o primeiro valor
    if (!novo) return;
    const rec = { id: uid(), [col.key]: novo };
    if (collSub === "mine" && !rec.code) rec.code = nextCollCode(state.collections);
    if (col.key === "host") preencherGrupoAprendido(rec);
    if (col.key === "site") syncSiteId(rec);
    state[gridLista()].push(rec);
    gridNovos.add(rec.id);
    pushUndo("Nova linha", gridLista(), [{ id: rec.id, before: null }]);
    gridFoco = { id: rec.id, key: col.key };
    save({ dirtyLists: [gridLista()], views: ["coll", "dash", "mapa", "trip"] });
    markDirty(["coll", "dash", "mapa", "trip"]);
    renderDirty();
    return;
  }

  const tr = input.closest("tr");
  const rec = gridRec(tr?.dataset.id);
  if (!rec) return;
  if ((rec[col.key] ?? "") === novo) { piscar(); return; } // nada mudou: não sincroniza à toa
  const antes = { ...rec };
  rec[col.key] = novo;
  if (col.key === "site") syncSiteId(rec);
  let extra = "";
  if (col.key === "host" && preencherGrupoAprendido(rec)) {
    const celGrupo = tr.querySelector('input[data-key="hostGroup"]');
    if (celGrupo) celGrupo.value = rec.hostGroup;
    extra = ` (grupo: ${rec.hostGroup})`;
  }
  if (collSub === "mine" && (col.key === "genome" || col.key === "hostSeq" || col.key === "hostDna")) {
    const cophyloTd = tr?.querySelector('td[data-readonly-key="_cophylo"]');
    if (cophyloTd) cophyloTd.innerHTML = renderCophyloCell(rec);
  }
  pushUndo(`${col.label} de ${rec.code || rec.collection || "registro"}${extra}`, gridLista(), [{ id: rec.id, before: antes }]);
  if (col.key === "code") {
    save({ dirtyLists: [gridLista()], views: ["coll", "dash", "mapa", "trip"] });
    markDirty(["coll", "dash", "mapa", "trip"]);
    renderDirty();
    return; // pode criar/desfazer duplicidade
  }
  piscar();
  save({ dirtyLists: [gridLista()], views: ["dash", "mapa", "trip"] });
}

function gridExcluir() {
  const alvos = gridSelecionados();
  if (!alvos.length) return;
  const nome = collSub === "mine" ? "coleta" : "amostra";
  if (!confirmDialog(`Excluir ${alvos.length} ${nome}${alvos.length > 1 ? "s" : ""}?\n\n`
    + alvos.slice(0, 8).map(r => "• " + (r.code || r.collection || "(sem código)") + (r.currentId ? " — " + r.currentId : "")).join("\n")
    + (alvos.length > 8 ? `\n… e mais ${alvos.length - 8}` : "")
    + "\n\nDá para desfazer logo em seguida.")) return;
  const arr = state[gridLista()];
  const entries = alvos.map(r => ({ id: r.id, before: { ...r }, index: arr.findIndex(x => x.id === r.id) }))
    .sort((a, b) => b.index - a.index);
  entries.forEach(en => arr.splice(en.index, 1));
  pushUndo(`Exclusão de ${entries.length} ${nome}${entries.length > 1 ? "s" : ""}`, gridLista(), entries);
  gridSel.clear();
  save({ dirtyLists: [gridLista()], views: ["coll", "dash", "mapa", "trip"] });
  markDirty(["coll", "dash", "mapa", "trip"]);
  renderDirty();
  toast(`${entries.length} ${nome}${entries.length > 1 ? "s excluídas" : " excluída"}.`, true);
}

function gridPreencher() {
  const alvos = gridSelecionados();
  if (!alvos.length) return;
  const cols = (GRID_COLS[collSub] || GRID_COLS.mine).filter(c => !c.stick && !c.readonly);
  openModal({
    title: `Preencher coluna em ${alvos.length} ${alvos.length === 1 ? "linha" : "linhas"}`,
    fields: [
      { key: "col", label: "Coluna", type: "select", options: cols.map(c => [c.key, c.label]) },
      { key: "value", label: "Valor (datas, coordenadas e grupos são corrigidos automaticamente)" },
      {
        key: "overwrite",
        label: "Linhas que já têm valor nessa coluna",
        type: "select",
        options: [["nao", "Manter o valor que já existe (preenche só as vazias)"], ["sim", "Sobrescrever com o valor novo"]],
      },
    ],
    dirtyLists: [gridLista()],
    saveViews: ["coll", "dash", "mapa", "trip"],
    onSave: d => {
      const col = cols.find(c => c.key === d.col);
      const valor = normGridCell(col, d.value);
      const sobrescrever = d.overwrite === "sim";
      const mudar = alvos.filter(r => (sobrescrever || !String(r[col.key] ?? "").trim()) && (r[col.key] ?? "") !== valor);
      if (!mudar.length) { toast("Nada mudou — todas as linhas já tinham valor nessa coluna."); return "noop"; }
      const entries = mudar.map(r => ({ id: r.id, before: { ...r } }));
      mudar.forEach(r => {
        r[col.key] = valor;
        if (col.key === "site") syncSiteId(r);
      });
      pushUndo(`${col.label} em ${mudar.length} ${mudar.length === 1 ? "linha" : "linhas"}`, gridLista(), entries);
      const pulou = alvos.length - mudar.length;
      toast(`${col.label}: preenchido em ${mudar.length} ${mudar.length === 1 ? "linha" : "linhas"}`
        + (pulou ? (pulou === 1 ? " (1 já tinha valor e ficou como estava)" : ` (${pulou} já tinham valor e ficaram como estavam)`) : "") + ".", true);
    },
  });
}

/* ================= criação / edição por modal ================= */

const sampleTemDados = d => !!(
  String(d.collection || "").trim()
  || String(d.catalogNumber || "").trim()
  || String(d.currentId || "").trim()
  || String(d.source || "").trim()
  || String(d.locality || "").trim()
);

function openNewCollectionModal({ forceCampo = false } = {}) {
  const campo = forceCampo || modoCampo();
  const last = loadLastField();
  const hasLast = hasLastFieldValues(last);
  const resolvedLastSite = last.site || (last.siteId ? (siteById(last.siteId)?.name || "") : "");
  const usarUltimo = campo && last.repeat && hasLast;
  const initialValues = usarUltimo
    ? {
        date: last.date || hojeLocal(),
        locality: last.locality,
        site: resolvedLastSite,
        tripId: last.tripId,
        surveyMode: last.surveyMode,
      }
    : {};

  openModal({
    title: campo ? "Nova coleta · modo campo" : "Nova coleta",
    fields: collFields({ campo }),
    values: initialValues,
    onAction: makeModalAction(null),
    dirtyLists: ["collections"],
    saveViews: ["coll", "dash", "mapa", "trip"],
    onOpen: wrap => {
      wireTripPrefill(wrap);
      if (campo || hasLast) {
        const resumo = [last.locality || resolvedLastSite, last.date].filter(Boolean).join(" · ");
        const checked = campo ? last.repeat : false;
        const bar = document.createElement("label");
        bar.className = "checkline";
        bar.style.cssText = "padding:7px 10px; border:1px solid var(--border); border-radius:8px; background:var(--page);";
        bar.innerHTML = `<input type="checkbox" id="field-repeat-toggle" ${checked ? "checked" : ""}>`
          + `<span><b>Repetir última localidade/sítio/data</b>${resumo ? ` <span class="coords">(${esc(resumo)})</span>` : ""}</span>`;
        wrap.prepend(bar);
        const cb = bar.querySelector("#field-repeat-toggle");
        cb?.addEventListener("change", () => {
          if (campo) saveLastField({ repeat: cb.checked });
          const setVal = (name, v) => {
            const el = wrap.querySelector(`[name="${name}"]`);
            if (!el) return;
            if (el.tagName === "SELECT" && v && ![...el.options].some(o => o.value === v)) return;
            el.value = v;
          };
          if (cb.checked && hasLast) {
            setVal("date", last.date || hojeLocal());
            setVal("locality", last.locality);
            setVal("site", resolvedLastSite);
            setVal("tripId", last.tripId);
            setVal("surveyMode", last.surveyMode);
          } else if (!cb.checked) {
            setVal("date", hojeLocal());
            setVal("locality", "");
            setVal("site", "");
            setVal("tripId", "");
            setVal("surveyMode", "");
          }
        });
      }
      if (campo) startModalGPS(); // no notebook a posição seria a de casa: não captura sozinho
    },
    onSave: d => {
      const rec = { id: uid(), ...normalizeMineRecord(d) };
      preencherGrupoAprendido(rec);
      state.collections.push(rec);
      saveLastField({
        date: rec.date || "",
        locality: rec.locality || "",
        site: rec.site || "",
        siteId: rec.siteId || "",
        tripId: rec.tripId || "",
        surveyMode: rec.surveyMode || "",
      });
      pushUndo("Nova coleta " + (rec.code || ""), "collections", [{ id: rec.id, before: null }]);
    },
  });
}

/* Abre a janela completa de um registro. Ao salvar, procura o registro pelo id
 * (a sincronização pode ter trocado o objeto enquanto a janela estava aberta). */
export function openRecord(kind, id) {
  const mine = kind === "mine";
  const lista = mine ? "collections" : "samples";
  const rec = state[lista].find(x => x.id === id);
  if (!rec) return;
  const atual = () => state[lista].find(x => x.id === id);
  const initialValues = mine && !rec.site && rec.siteId
    ? { ...rec, site: siteById(rec.siteId)?.name || "" }
    : rec;
  openModal({
    title: mine ? "Editar coleta " + (rec.code || "") : "Editar amostra",
    fields: mine ? collFields({ editId: id }) : sampleFields(),
    values: initialValues,
    onAction: makeModalAction(mine ? id : null),
    dirtyLists: [lista],
    saveViews: ["coll", "dash", "mapa", "trip"],
    onOpen: wrap => {
      if (!mine) return;
      wireTripPrefill(wrap);
      const cults = culturesForCollection(id);
      const isoStatus = wrap.querySelector('[data-status="isolate"]');
      if (isoStatus && cults.length) {
        isoStatus.textContent = cults.map(c => c.inpaFungosCode || c.code).filter(Boolean).slice(0, 3).join(", ")
          + (cults.length > 3 ? ` (+${cults.length - 3})` : "");
      }
      if (isCophylogenyReady(rec)) {
        const banner = document.createElement("div");
        banner.className = "callout good";
        banner.innerHTML = "<b>Par cofilogenia ✓</b> — Genomas de fungo e hospedeiro prontos (Obj. 5).";
        wrap.prepend(banner);
      }
    },
    onSave: d => {
      const alvo = atual();
      if (!alvo) return "noop";
      if (!mine && !sampleTemDados(d)) {
        toast("Preencha ao menos a coleção, catálogo, fonte, ID atual ou localidade da amostra.");
        return false;
      }
      const dados = mine ? normalizeMineRecord(d) : normalizeSampleRecord(d);
      const antes = { ...alvo };
      Object.assign(alvo, dados);
      pushUndo(mine ? "Edição de " + (alvo.code || "coleta") : "Edição de amostra", lista, [{ id, before: antes }]);
    },
    onDelete: () => {
      const i = state[lista].findIndex(x => x.id === id);
      if (i < 0) return;
      pushUndo("Exclusão", lista, [{ id, before: { ...state[lista][i] }, index: i }]);
      state[lista].splice(i, 1);
    },
  });
}

/* ================= helpers externos (atalho PWA e filtro vindo do mapa/painel) ================= */

export function setCollSub(sub) {
  collSub = (sub === "ext" || sub === "cult") ? sub : "mine";
  gridSel.clear();
  gridAncora = null;
}

export function setCollFilter(filtro, { view, sub } = {}) {
  collFiltro = filtro;
  collSub = sub === "ext" || filtro?.scope === "ext" ? "ext" : "mine";
  gridSel.clear();
  gridAncora = null;
  collQuery = "";
  const search = $("#coll-search");
  if (search) search.value = "";
  if (view === "planilha" || view === "lista") {
    collView = view;
    lsSet(PREF_COLL_VIEW, collView);
  }
  markDirty("coll");
}

export function clearCollFilter() {
  collFiltro = null;
  renderColl();
}

let inited = false;
export function initColl() {
  if (inited) return;
  inited = true;

  registerView("coll", renderColl);
  setUndoHandler(undo);
  initGbifModal({ pushUndo });
  initExportModals({ openRecord, pushUndo });
  initImportModal();

  $("#coll-seg")?.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b || !b.dataset.sub) return;
    setCollSub(b.dataset.sub);
    renderColl();
  });

  $("#coll-search")?.addEventListener("input", e => {
    collQuery = e.target.value;
    gridAncora = null;
    renderColl();
  });

  $("#btn-coll-hemi")?.addEventListener("click", () => {
    collSoHemiptera = !collSoHemiptera;
    lsSet(PREF_COLL_HEMI, collSoHemiptera ? "1" : "0");
    gridAncora = null;
    renderColl();
  });

  $("#coll-view")?.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    collView = b.dataset.view;
    gridAncora = null;
    lsSet(PREF_COLL_VIEW, collView);
    renderColl();
  });

  $("#coll-filtro")?.addEventListener("click", e => {
    if (e.target.closest("[data-limpar-filtro]")) clearCollFilter();
  });

  $("#coll-selbar")?.addEventListener("click", e => {
    const acao = e.target.closest("[data-lsel-acao]")?.dataset.lselAcao;
    if (!acao || collSub === "cult") return;
    if (acao === "limpar") {
      gridSel.clear();
      gridAncora = null;
      renderColl();
      return;
    }
    const regs = matAlvos();
    if (acao === "etq") abrirEtiquetas({ regs, mine: collSub === "mine", rotulo: matAlvosRotulo(true, regs.length) });
    else if (acao === "mat") abrirMaterial({ regs, mine: collSub === "mine", rotulo: matAlvosRotulo(false, regs.length) });
    else if (acao === "csv") exportarCSV({ regs, mine: collSub === "mine" });
  });

  const toggleListaSelectAll = checked => {
    if (checked) gridFiltered.forEach(r => gridSel.add(r.id));
    else gridFiltered.forEach(r => gridSel.delete(r.id));
    gridAncora = null;
    renderColl();
  };

  const toggleListaRow = (i, marcar, shiftKey) => {
    if (!Number.isInteger(i) || !gridRows[i]) return;
    if (shiftKey && gridAncora !== null && gridRows[gridAncora]) {
      const [a, b] = [Math.min(gridAncora, i), Math.max(gridAncora, i)];
      for (let k = a; k <= b; k++) {
        if (marcar) gridSel.add(gridRows[k].id);
        else gridSel.delete(gridRows[k].id);
      }
    } else if (marcar) {
      gridSel.add(gridRows[i].id);
    } else {
      gridSel.delete(gridRows[i].id);
    }
    gridAncora = i;
    renderColl();
  };

  $("#coll-table")?.addEventListener("mousedown", e => {
    if (e.shiftKey && e.target.closest(".col-sel, input.lsel")) e.preventDefault();
  });

  $("#coll-table")?.addEventListener("click", e => {
    if (e.target.matches("input.lsel-todas")) {
      e.stopPropagation();
      toggleListaSelectAll(e.target.checked);
      return;
    }
    if (e.target.matches("input.lsel")) {
      e.stopPropagation();
      toggleListaRow(+e.target.dataset.i, e.target.checked, e.shiftKey);
      return;
    }
    const selCell = e.target.closest(".col-sel");
    if (selCell) {
      e.stopPropagation();
      const cbAll = selCell.querySelector("input.lsel-todas");
      if (cbAll) { toggleListaSelectAll(!cbAll.checked); return; }
      const cbRow = selCell.querySelector("input.lsel");
      if (cbRow) toggleListaRow(+cbRow.dataset.i, !cbRow.checked, e.shiftKey);
      return;
    }
    const th = e.target.closest("th[data-sort]");
    if (th) {
      const sort = collSort[collSub], key = th.dataset.sort;
      if (sort.key === key) sort.dir = sort.dir === "asc" ? "desc" : "asc";
      else { sort.key = key; sort.dir = key === "date" ? "desc" : "asc"; }
      gridAncora = null;
      renderColl();
      return;
    }
    const isoBtn = e.target.closest("[data-isolate]");
    if (isoBtn) {
      openCultureEditor(null, { collectionId: isoBtn.dataset.isolate });
      return;
    }
    if (e.target.closest("a")) return; // link de fotos: deixa abrir sem entrar na edição
    const row = e.target.closest("tr.rowlink");
    if (!row) return;
    openRecord(row.dataset.kind, row.dataset.id);
  });

  $("#coll-grid")?.addEventListener("change", e => {
    if (e.target.matches("input[data-key]")) gridCommit(e.target);
  });

  $("#coll-grid")?.addEventListener("keydown", e => {
    const el = e.target;
    if (!el.matches("input[data-key]")) return;
    const r = +el.dataset.r, c = +el.dataset.c;
    const ir = dr => {
      const alvo = $(`#coll-grid input[data-r="${r + dr}"][data-c="${c}"]`);
      if (!alvo) return;
      e.preventDefault();
      if (el.dataset.new && el.value.trim()) { gridCommit(el); return; } // a linha nova redesenha a grade
      gridCommit(el);
      alvo.focus();
      alvo.select();
    };
    if (e.key === "Enter" || e.key === "ArrowDown") ir(e.shiftKey && e.key === "Enter" ? -1 : 1);
    else if (e.key === "ArrowUp") ir(-1);
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") { // repete o valor de cima
      const acima = $(`#coll-grid input[data-r="${r - 1}"][data-c="${c}"]`);
      if (acima) { e.preventDefault(); el.value = acima.value; gridCommit(el); }
    } else if (e.key === "Escape") { // desfaz a digitação da célula
      const rec = gridRec(el.closest("tr")?.dataset.id || "");
      el.value = rec ? rec[el.dataset.key] ?? "" : "";
      el.blur();
    }
  });

  $("#coll-grid")?.addEventListener("click", e => {
    const th = e.target.closest("th[data-sort]");
    if (th) {
      const sort = collSort[collSub], key = th.dataset.sort;
      if (sort.key === key) sort.dir = sort.dir === "asc" ? "desc" : "asc";
      else { sort.key = key; sort.dir = key === "date" ? "desc" : "asc"; }
      renderColl();
      const w = $("#coll-grid .grid-wrap");
      if (w) w.scrollTop = 0;
      return;
    }
    if (e.target.closest(".gabrir")) { openRecord(collSub, e.target.closest("tr").dataset.id); return; }
    if (e.target.matches(".gsel-todas")) {
      if (e.target.checked) gridFiltered.forEach(r => gridSel.add(r.id)); else gridSel.clear();
      gridAncora = null;
      renderColl();
      return;
    }
    if (e.target.matches(".gsel")) {
      const i = +e.target.dataset.i;
      const marcar = e.target.checked;
      if (e.shiftKey && gridAncora !== null) {
        const [a, b] = [Math.min(gridAncora, i), Math.max(gridAncora, i)];
        for (let k = a; k <= b; k++) marcar ? gridSel.add(gridRows[k].id) : gridSel.delete(gridRows[k].id);
      } else marcar ? gridSel.add(gridRows[i].id) : gridSel.delete(gridRows[i].id);
      gridAncora = i;
      renderColl();
      return;
    }
    const grupo = e.target.closest("[data-ggrupo]")?.dataset.ggrupo;
    if (grupo) {
      gridGrupo = grupo;
      lsSet(PREF_GRID_GRUPO, grupo);
      renderColl();
      return;
    }
    const acao = e.target.closest("[data-gacao]")?.dataset.gacao;
    if (acao === "desfazer") undo();
    else if (acao === "limpar") { gridSel.clear(); renderColl(); }
    else if (acao === "excluir") gridExcluir();
    else if (acao === "preencher") gridPreencher();
    else if (acao === "sugerir") {
      sugerirGrupos({
        base: gridSel.size ? gridSelecionados() : gridFiltered,
        temSelecao: gridSel.size > 0,
        lista: gridLista(),
      });
    }
  });

  document.addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
    if (!$("#view-coll")?.classList.contains("active")) return;
    if (collSub === "cult") return;
    if (document.querySelector("dialog[open]") || !undoStack.length) return;
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) {
      const pendente = a.dataset?.key && !a.dataset.new && gridRec(a.closest("tr")?.dataset.id || "")
        ? String(gridRec(a.closest("tr").dataset.id)[a.dataset.key] ?? "") !== a.value
        : true;
      if (pendente) return; // deixa o desfazer de texto do próprio campo
    }
    e.preventDefault();
    undo();
  });

  $("#btn-add-coll")?.addEventListener("click", () => {
    if (collSub === "mine") {
      openNewCollectionModal();
    } else if (collSub === "ext") {
      openModal({
        title: "Nova amostra de coleção",
        fields: sampleFields(),
        onAction: makeModalAction(null),
        dirtyLists: ["samples"],
        saveViews: ["coll", "dash"],
        onSave: d => {
          if (!sampleTemDados(d)) {
            toast("Preencha ao menos a coleção, catálogo, fonte, ID atual ou localidade da amostra.");
            return false;
          }
          const rec = { id: uid(), ...normalizeSampleRecord(d) };
          state.samples.push(rec);
          pushUndo("Nova amostra " + (rec.collection || ""), "samples", [{ id: rec.id, before: null }]);
        },
      });
    }
  });

  $("#btn-add-cult")?.addEventListener("click", () => openCultureEditor(null));
  $("#btn-primers")?.addEventListener("click", openPrimersModal);

  $("#btn-imp-coll")?.addEventListener("click", () => {
    if (collSub === "cult") return;
    openImportModal(collSub);
  });
  $("#btn-csv-coll")?.addEventListener("click", () => {
    if (collSub === "cult") return;
    exportarCSV({ regs: matAlvos(), mine: collSub === "mine" });
  });
  $("#btn-dwc")?.addEventListener("click", () => {
    if (collSub === "cult") return;
    exportarDarwinCore({ regs: matAlvos(), mine: collSub === "mine" });
  });
  $("#btn-mat")?.addEventListener("click", () => {
    if (collSub === "cult") return;
    const regs = matAlvos();
    abrirMaterial({ regs, mine: collSub === "mine", rotulo: matAlvosRotulo(false, regs.length) });
  });
  $("#btn-etq")?.addEventListener("click", () => {
    if (collSub === "cult") return;
    const regs = matAlvos();
    abrirEtiquetas({ regs, mine: collSub === "mine", rotulo: matAlvosRotulo(true, regs.length) });
  });

  $("#btn-qual")?.addEventListener("click", abrirQualidade);
  $("#qual-fechar")?.addEventListener("click", () => $("#qual-modal").close());
  $("#qual-corpo")?.addEventListener("click", e => {
    const id = e.target.closest("[data-qual]")?.dataset.qual;
    if (!id) return;
    const v = VERIFICACOES.find(x => x.id === id);
    if (!v) return;
    $("#qual-modal").close();
    if (v.id === "cultsemval") {
      const { unvalCults } = unvalidatedCulturesAudit();
      if (unvalCults.length > 0) {
        setCollSub("cult");
        switchView("coll");
        renderColl();
        return;
      }
      setCollFilter({ id, rotulo: v.rotulo, scope: "mine" }, { view: "planilha", sub: "mine" });
      switchView("coll");
      renderColl();
      return;
    }
    const targetSub = v.scope === "ext" ? "ext" : "mine";
    setCollFilter({ id, rotulo: v.rotulo, scope: targetSub }, { view: "planilha", sub: targetSub });
    switchView("coll");
    renderColl();
  });

  window.addEventListener("phd:coll-sub", e => {
    const detail = e?.detail;
    const sub = typeof detail === "string" ? detail : detail?.sub;
    if (sub === "mine" || sub === "cult" || sub === "ext") {
      setCollSub(sub);
    }
    if (detail && typeof detail === "object") {
      if (collSub === "cult" && typeof detail.filter === "string") {
        lsSet(PREF_CULT_FILTER, detail.filter);
      } else if ((collSub === "mine" || collSub === "ext") && detail.filter && typeof detail.filter === "object") {
        setCollFilter(detail.filter, { view: detail.view, sub: collSub });
      }
      if (detail.hemiOnly === true || detail.hemiOnly === false) {
        collSoHemiptera = detail.hemiOnly;
        lsSet(PREF_COLL_HEMI, collSoHemiptera ? "1" : "0");
      }
    }
    markDirty("coll");
    renderColl();
    if (detail && typeof detail === "object") {
      if (collSub === "cult" && typeof detail.filter === "string" && /^[a-z0-9_-]+$/i.test(detail.filter)) {
        const filterBtn = $("#coll-cultures")?.querySelector(`[data-cult-filter="${detail.filter}"]`);
        if (filterBtn && typeof filterBtn.click === "function") filterBtn.click();
      }
      if (collSub === "cult" && (detail.checkId || detail.cultureCheckId)) {
        openCultureCheckModal(detail.checkId || detail.cultureCheckId);
      } else if ((collSub === "mine" || collSub === "ext") && (detail.openId || (detail.kind === "sample" && detail.id))) {
        openRecord(collSub, detail.openId || detail.id);
      }
    }
  });

  window.addEventListener("phd:quick-capture", () => {
    setCollSub("mine");
    switchView("coll");
    renderColl();
    openNewCollectionModal({ forceCampo: true });
  });
}

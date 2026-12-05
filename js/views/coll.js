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
  getStateRevision,
  lsGet,
  lsSet,
  preencherGrupoAprendido,
  save,
  siteById,
  siteByName,
  sitesDaViagem,
  state,
} from "../state.js";
import {
  $,
  capturarGPS,
  closeDrawer,
  closeModal,
  confirmDialog,
  icon,
  isDrawerOpen,
  markDirty,
  openDrawer,
  openModal,
  refreshDynamicIsland,
  registerView,
  renderDirty,
  setUndoHandler,
  switchView,
  toast,
  updateDrawer,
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
let activeSpecimenDrawer = null; // { kind: "mine"|"ext", id: string } quando o painel lateral está aberto
const collSort = { mine: { key: "date", dir: "desc" }, ext: { key: "collection", dir: "asc" } };

const COLLATOR_NAT = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });
const COLLATOR_TXT = new Intl.Collator("pt-BR", { sensitivity: "base" });
const HOST_FLAT_SET = new Set(HOST_FLAT);
const SEARCH_CACHE = new WeakMap(); // rec -> { u, txt }

let listaDups = new Set();
let renderCultCountMap = new Map(); // collId -> count (populado uma vez por renderColl)
let gridRows = [];          // linhas filtradas/ordenadas exibidas na tela
let gridFiltered = [];      // todas as linhas que passam pela busca
const gridSel = new Set();  // ids selecionados
let gridAncora = null;      // índice do último clique, para Shift+clique
const gridNovos = new Set();// criados nesta sessão: continuam visíveis mesmo fora da busca
let gridFoco = null;        // { id, key } para devolver o cursor depois de redesenhar
let gridGrupo = lsGet(PREF_GRID_GRUPO) || "coleta";
let searchDebounceTimer = null;
const SEARCH_DEBOUNCE_MS = 140;

const LARG_1A_COL = 98; // coluna fixa com caixinha, número e ↗
const GRID_ROW_H = 32;
const GRID_OVERSCAN = 2;
const LISTA_VIRT_THRESHOLD = 80;
const LISTA_ROW_H = 56;
const LISTA_OVERSCAN = 6;

/* Celular/tablet: é o aparelho de campo. Lá o formulário mostra o essencial e o GPS
 * já começa a capturar sozinho; o resto se completa depois, no notebook. */
const modoCampo = () => matchMedia("(max-width: 700px)").matches || matchMedia("(pointer: coarse)").matches;

const gridLista = () => (collSub === "ext" ? "samples" : "collections");
const gridRec = id => {
  if (!id) return null;
  if (collSub === "mine") return collectionById(id);
  return state.samples.find(x => x && x.id === id) || null;
};
const gridSelecionados = () => (gridSel.size ? gridFiltered.filter(r => gridSel.has(r.id)) : []);
const countGridSelecionados = () => {
  if (!gridSel.size) return 0;
  let n = 0;
  for (let i = 0; i < gridFiltered.length; i++) {
    if (gridSel.has(gridFiltered[i].id)) n++;
  }
  return n;
};

const YES_SET = new Set(["sim", "s", "yes", "y", "true", "1", "x", "ok", "verdadeiro"]);

function normGridCell(col, valor) {
  if (col.simOnly) {
    const v = String(valor ?? "").trim();
    if (!v) return "";
    return YES_SET.has(normTxt(v)) ? "sim" : "";
  }
  return normCell(col, valor, col.norm === "site" ? state.sites.map(x => x.name) : undefined);
}

let dupCache = { arr: null, len: -1, rev: -1, counts: new Map(), dups: new Set() };

function ensureDupCache() {
  const arr = state.collections || [];
  const rev = getStateRevision();
  if (dupCache.arr === arr && dupCache.len === arr.length && dupCache.rev === rev) {
    return dupCache;
  }
  const counts = new Map();
  const dups = new Set();
  for (let i = 0; i < arr.length; i++) {
    const c = arr[i];
    if (!c) continue;
    const k = normTxt(c.code);
    if (!k) continue;
    const next = (counts.get(k) || 0) + 1;
    counts.set(k, next);
    if (next === 2) dups.add(k);
  }
  dupCache = { arr, len: arr.length, rev, counts, dups };
  return dupCache;
}

function codigosDuplicados() {
  return ensureDupCache().dups;
}

function updateCodeDupCache(oldCode, newCode) {
  const cache = ensureDupCache();
  const oldK = normTxt(oldCode);
  const newK = normTxt(newCode);
  if (oldK === newK) return { oldK, newK };
  if (oldK) {
    const n = (cache.counts.get(oldK) || 0) - 1;
    if (n <= 0) { cache.counts.delete(oldK); cache.dups.delete(oldK); }
    else {
      cache.counts.set(oldK, n);
      if (n < 2) cache.dups.delete(oldK);
    }
  }
  if (newK) {
    const n = (cache.counts.get(newK) || 0) + 1;
    cache.counts.set(newK, n);
    if (n >= 2) cache.dups.add(newK);
  }
  cache.rev = getStateRevision();
  listaDups = cache.dups;
  return { oldK, newK };
}

function syncSiteId(dados) {
  if (!("site" in dados)) return dados;
  const nome = String(dados.site || "").trim();
  if (!nome) {
    dados.siteId = "";
  } else {
    const match = siteByName(nome);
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

function decorateModalButtons(wrap) {
  if (!wrap || typeof wrap.querySelector !== "function") return;
  const defs = [
    ['[data-action="gps"]', "crosshair"],
    ['[data-action="isolate"]', "flask"],
    ['[data-action="drive"]', "search"],
  ];
  for (const [sel, name] of defs) {
    const btn = wrap.querySelector(sel);
    if (btn && !btn.querySelector(".ico")) {
      btn.insertAdjacentHTML("afterbegin", icon(name, { size: 14 }));
    }
  }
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
    { key: "gps", label: campo ? "Recapturar GPS" : "Capturar com o GPS do aparelho", type: "button", status: true },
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
      label: nCult ? `+ Isolar cultura (${nCult} vinculada${nCult > 1 ? "s" : ""})` : "+ Isolar cultura (BOD 25 °C)",
      type: "button",
      status: true,
    }] : []),
    { key: "colltype", label: "Tipo da coleção", type: "select", half: true, options: COLL_TYPES.map(t => [t, t]), more: depois },
    { key: "voucher", label: "Voucher de herbário", half: true, more: depois },
    { key: "barcode", label: "Barcode de herbário", half: true, more: depois },
    { key: "photos", label: "Pasta de fotos (link do Google Drive — opcional)", more: depois },
    { key: "drive", label: "Abrir as fotos desta coleta no Drive", type: "button", more: depois },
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
    { key: "drive", label: "Abrir fotos no Drive", type: "button" },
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

function getSearchText(obj) {
  const u = obj._u || 0;
  const cached = SEARCH_CACHE.get(obj);
  if (cached && cached.u === u) return cached.txt;
  let hay = "";
  for (const k in obj) {
    if (k === "id" || k === "_u" || k === "siteId" || k === "tripId") continue;
    const v = obj[k];
    if (v !== undefined && v !== null && v !== "") hay += v + " ";
  }
  const txt = normBusca(hay);
  SEARCH_CACHE.set(obj, { u, txt });
  return txt;
}

function collMatches(obj, nq) {
  if (!nq) return true;
  return getSearchText(obj).includes(nq);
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
    parts.push(`<a href="${esc(s.photos)}" target="_blank" rel="noopener" title="Abrir fotos no Drive" aria-label="Abrir fotos no Drive" style="display:inline-flex;align-items:center;color:var(--accent);text-decoration:none;">${icon("camera", { size: 15 })}</a>`);
  }
  return parts.length ? `<div class="tag-row">${parts.join("")}</div>` : "—";
}

/* Colunas da tabela: cabeçalho, célula e ordenação definidos num lugar só.
 * type: "nat" = ordem natural (TAJ9 < TAJ30 < TAJ178), "date" = ISO, "txt" = alfabética. */
const COLL_COLS = {
  mine: [
    {
      key: "code", label: "Coleta", type: "nat",
      cell: c => `<span class="code-mono" style="white-space:nowrap;">${esc(c.code || "—")}</span>`
        + (listaDups.has(normTxt(c.code)) ? ` <span class="dup-tag" style="display:inline-flex;align-items:center;gap:3px;" title="Código repetido — renumere um dos registros">${icon("alert", { size: 11 })} repetido</span>` : "")
        + (c.morphStage ? `<div class="coords">${esc(c.morphStage)}</div>` : ""),
    },
    { key: "date", label: "Data", type: "date", cls: "num", cell: c => esc(c.date || "—") },
    { key: "colltype", label: "Tipo", type: "txt", cell: c => esc(c.colltype || "—") },
    { key: "currentId", label: "ID atual", type: "txt", cell: c => (c.currentId ? `<em class="sp-name">${esc(c.currentId)}</em>` : "—") },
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
      sortVal: c => (isCophylogenyReady(c) ? "2" : (renderCultCountMap.get(c.id) || 0) ? "1" : ""),
      cell: c => {
        const nCult = renderCultCountMap.get(c.id) || 0;
        const bits = [];
        if (isCophylogenyReady(c)) {
          bits.push(`<span class="badge b-good cophylo-badge" title="Fungo montado + hospedeiro sequenciado/montado (Obj. 5)"><i></i>Par cofilogenia ✓</span>`);
        }
        if (nCult > 0) {
          bits.push(`<button type="button" class="tag-chip link-chip" data-isolate="${esc(c.id)}" title="${nCult} cultura(s) vinculada(s) — clique para novo isolamento">${icon("flask", { size: 12 })} ${nCult} · + Isolar</button>`);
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
        if (!url || !isSafeHttpUrl(url)) {
          return marcado ? `<span title="Fotografada" style="display:inline-flex;align-items:center;color:var(--ink-2);">${icon("camera", { size: 15 })}</span>` : "—";
        }
        const dica = isSafeHttpUrl(c.photos) ? "Abrir a pasta de fotos no Drive" : `Procurar “${c.code}” no Google Drive`;
        return `<a href="${esc(url)}" target="_blank" rel="noopener" title="${esc(dica)}" aria-label="${esc(dica)}"
          style="display:inline-flex;align-items:center;color:${marcado ? "var(--accent)" : "var(--muted)"};text-decoration:none;">${icon(marcado ? "camera" : "search", { size: 15 })}</a>`;
      },
    },
  ],
  ext: [
    {
      key: "collection", label: "Coleção / Catálogo", type: "nat",
      cell: s => `<span class="code-mono" style="white-space:nowrap;">${esc(s.collection || "—")}</span>`
        + (s.catalogNumber ? `<div class="coords">${esc(s.catalogNumber)}</div>` : "")
        + (s.typeStatus && normTxt(s.typeStatus) !== "material adicional"
          ? `<div style="margin-top:2px;"><span class="badge b-blue"><i></i>${esc(s.typeStatus)}</span></div>` : ""),
    },
    { key: "source", label: "Fonte", type: "txt", cell: s => esc(s.source || "—") },
    { key: "currentId", label: "ID atual", type: "txt", cell: s => (s.currentId ? `<em class="sp-name">${esc(s.currentId)}</em>` : "—") },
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
  if (rows.length <= 1) return rows.slice();
  const col = cols.find(c => c.key === sort.key) || cols[0];
  const fator = sort.dir === "desc" ? -1 : 1;
  const sortFn = col.sortVal;
  const key = col.key;
  const keyed = rows.map(r => ({
    r,
    v: String((sortFn ? sortFn(r) : r[key]) ?? "").trim(),
    tie: String(r.code || r.collection || ""),
  }));
  const isNat = col.type === "nat";
  const isDate = col.type === "date";
  keyed.sort((x, y) => {
    const a = x.v, b = y.v;
    if (!a || !b) return a === b ? 0 : (a ? -1 : 1); // vazios sempre no fim, nos dois sentidos
    let base;
    if (isDate) base = a < b ? -1 : (a > b ? 1 : 0);
    else if (isNat) base = COLLATOR_NAT.compare(a, b);
    else base = COLLATOR_TXT.compare(a, b);
    return base * fator || COLLATOR_NAT.compare(x.tie, y.tie);
  });
  return keyed.map(k => k.r);
}

function collHeader(cols, sort, { todos = false, totalRows = 0, sticky = false } = {}) {
  const st = sticky ? ' style="position:sticky; top:0; z-index:2; background:var(--surface-1);"' : "";
  return `<tr><th class="col-sel"${st} title="Selecionar todas as linhas visíveis (${totalRows})">`
    + `<input type="checkbox" class="lsel-todas" ${todos ? "checked" : ""} aria-label="Selecionar todas as linhas visíveis"></th>`
    + cols.map(c => {
      const atual = c.key === sort.key;
      const seta = atual ? (sort.dir === "asc" ? "▲" : "▼") : "▾";
      return `<th class="sortable ${atual ? "sorted" : ""} ${c.cls === "num" ? "num" : ""}" data-sort="${c.key}"${st}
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
  { id: "datafut", scope: "mine", nivel: "erro", rotulo: "Data no futuro", fn: (c, _d, hoje) => /^\d{4}-\d{2}-\d{2}$/.test(c.date || "") && c.date > (hoje || hojeLocal()) },
  { id: "datainv", scope: "mine", nivel: "erro", rotulo: "Data em formato não reconhecido", fn: c => String(c.date || "").trim() && !/^\d{4}-\d{2}-\d{2}$/.test(c.date) },
  { id: "grupofora", scope: "mine", nivel: "aviso", rotulo: "Grupo do hospedeiro fora da lista (veio de planilha)", fn: c => c.hostGroup && !HOST_FLAT_SET.has(c.hostGroup) },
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

const ERROR_VERIFICACOES = VERIFICACOES.filter(v => v.nivel === "erro" || v.nivelFn);

function filtroQualidade() {
  if (!collFiltro) return null;
  const expectedSub = collFiltro.scope || "mine";
  if (collSub !== expectedSub) return null;
  if (collFiltro.fn) return collFiltro.fn;
  const v = VERIFICACOES.find(x => x.id === collFiltro.id);
  if (!v) return null;
  if (v.filterFn) return v.filterFn();
  const d = codigosDuplicados();
  const hoje = hojeLocal();
  return c => v.fn(c, d, hoje);
}

function levantarProblemas() {
  const d = codigosDuplicados();
  const hoje = hojeLocal();
  return VERIFICACOES.map(v => ({
    ...v,
    nivel: v.nivelFn ? v.nivelFn() : v.nivel,
    n: v.countFn ? v.countFn() : state.collections.filter(c => v.fn(c, d, hoje)).length,
  })).filter(v => v.n);
}

let qualBtnCache = { rev: -1, collsLen: -1, samplesLen: -1, erros: -1 };

function atualizarBotaoQualidade(force = false) {
  const b = $("#btn-qual");
  if (!b) return;
  const rev = getStateRevision();
  const colls = state.collections || [];
  const samples = state.samples || [];
  let erros = qualBtnCache.erros;
  if (force || qualBtnCache.rev !== rev || qualBtnCache.collsLen !== colls.length || qualBtnCache.samplesLen !== samples.length) {
    const d = codigosDuplicados();
    const hoje = hojeLocal();
    erros = 0;
    for (let i = 0; i < ERROR_VERIFICACOES.length; i++) {
      const v = ERROR_VERIFICACOES[i];
      const nivel = v.nivelFn ? v.nivelFn() : v.nivel;
      if (nivel !== "erro") continue;
      if (v.countFn) {
        erros += v.countFn();
      } else {
        for (let j = 0; j < colls.length; j++) {
          if (colls[j] && v.fn(colls[j], d, hoje)) erros++;
        }
      }
    }
    qualBtnCache = { rev, collsLen: colls.length, samplesLen: samples.length, erros };
  }
  b.innerHTML = erros
    ? `<span>Qualidade</span><span class="qual-pill">${erros}</span>`
    : "Qualidade";
  b.title = erros ? `${erros} ${erros === 1 ? "problema provável" : "problemas prováveis"} nos dados` : "Verificar a qualidade dos dados";
}

function abrirQualidade() {
  const p = levantarProblemas();
  $("#qual-corpo").innerHTML = p.length
    ? p.map(v => `<button type="button" class="qual-item" data-qual="${v.id}">
        <span class="qual-nivel ${v.nivel}">${v.nivel === "erro" ? "erro" : "aviso"}</span>
        <span class="qual-rot">${esc(v.rotulo)}</span>
        <span class="qual-n">${v.n} ${v.n === 1 ? "registro" : "registros"} →</span></button>`).join("")
    : `<div class="empty" style="display:flex;align-items:center;justify-content:center;gap:8px;">${icon("check", { size: 15 })}<span>Nenhum problema encontrado nas coletas, culturas e empréstimos.</span></div>`;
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
                <td style="white-space:nowrap;"><code>${esc(p.primers)}</code></td>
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
  deactivateGridEditor({ commit: false });
  const arr = state[op.lista];
  // exclusões guardam os índices em ordem decrescente; ao inverter, reinsere do menor para o maior
  [...op.entries].reverse().forEach(({ id, before, index }) => {
    const i = arr.findIndex(x => x.id === id);
    if (before === null) { if (i >= 0) arr.splice(i, 1); return; }
    const { _u, ...dados } = before;
    if (i >= 0) {
      Object.keys(arr[i]).forEach(k => { if (k !== "id" && k !== "_u") delete arr[i][k]; });
      Object.assign(arr[i], dados);
      SEARCH_CACHE.delete(arr[i]);
    } else {
      arr.splice(Math.min(index ?? arr.length, arr.length), 0, dados);
    }
  });
  save({ dirtyLists: [op.lista], views: ["acervo", "hoje", "campo", "coll", "dash", "mapa", "trip"] });
  markDirty(["acervo", "hoje", "campo", "coll", "dash", "mapa", "trip"]);
  renderDirty();
  refreshDynamicIsland();
  toast(`Desfeito: ${op.label}`);
}

/* ================= filtragem e alvos de exportação ================= */

function collFiltradas({ incluirNovos = false } = {}) {
  if (collSub === "cult") return [];
  const mine = collSub === "mine";
  const base = mine ? state.collections : state.samples;
  const nq = normBusca(collQuery).trim();
  const fq = filtroQualidade();
  const includeNew = incluirNovos && collView === "planilha" && gridNovos.size > 0;
  return base.filter(r => {
    if (includeNew && gridNovos.has(r.id)) return true;
    if (collSoHemiptera && !ehHemiptera(r)) return false;
    if (fq && !fq(r)) return false;
    return collMatches(r, nq);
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
  if (gridSel.size && countGridSelecionados() > 0) return fem ? (pl ? " selecionadas" : " selecionada") : (pl ? " selecionados" : " selecionado");
  if (collQuery.trim() || filtroQualidade() || collSoHemiptera) return fem ? (pl ? " filtradas" : " filtrada") : (pl ? " filtrados" : " filtrado");
  return "";
}

/* ================= datalists sob demanda (evita clonar milhares de <option>) ================= */

const GRID_DATALIST_SOURCES = {
  "dl-grupo": () => HOST_FLAT,
  "dl-tipo": () => COLL_TYPES,
  "dl-simnao": () => ["sim", "nao"],
  "dl-sim": () => ["sim"],
  "dl-sites": () => state.sites.map(x => x.name),
  "dl-survey": () => SURVEY_MODES,
  "dl-morph": () => MORPH_STAGES,
  "dl-cultura": () => LAB_CULTURA,
  "dl-dna": () => LAB_DNA,
  "dl-locus": () => LAB_LOCUS,
  "dl-genoma": () => LAB_GENOMA,
  "dl-host-dna": () => HOST_DNA_STATUS,
  "dl-host-seq": () => HOST_SEQ_STATUS,
  "dl-type-status": () => TYPE_STATUSES,
  "dl-museomics": () => MUSEOMICS_STATUS,
};

let dlSitesRev = -1;

function ensureGridDatalist(listId) {
  if (!listId || typeof document === "undefined") return;
  const getter = GRID_DATALIST_SOURCES[listId];
  if (!getter) return;
  let holder = $("#coll-grid-dls");
  if (!holder) {
    holder = document.createElement("div");
    holder.id = "coll-grid-dls";
    holder.hidden = true;
    ($("#view-acervo") || $("#view-coll") || document.body).appendChild(holder);
  }
  let dl = document.getElementById(listId);
  const needsRefresh = !dl || (listId === "dl-sites" && dlSitesRev !== getStateRevision());
  if (!needsRefresh) return;
  if (!dl) {
    dl = document.createElement("datalist");
    dl.id = listId;
    holder.appendChild(dl);
  }
  dl.innerHTML = getter().map(v => `<option value="${esc(v)}"></option>`).join("");
  if (listId === "dl-sites") dlSitesRev = getStateRevision();
}

/* ================= planilha virtualizada + editor de célula sob demanda ================= */

let gridColsActive = [];
let gridVirtStart = 0;
let gridVirtEnd = 0;
let gridScrollRaf = 0;
let gridDups = new Set();
let gridActiveEditor = null; // { td, input, col, r, c, key, isNew, origVal }
let qualUpdateTimer = null;

let listaColsActive = [];
let listaVirtActive = false;
let listaVirtStart = 0;
let listaVirtEnd = 0;
let listaScrollRaf = 0;
let listaScrollBoundWrap = null;

function clearSearchDebounce() {
  if (searchDebounceTimer !== null) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
}

function teardownGridRuntime() {
  if (gridScrollRaf) { cancelAnimationFrame(gridScrollRaf); gridScrollRaf = 0; }
  gridActiveEditor = null;
  gridVirtStart = 0;
  gridVirtEnd = 0;
}

function teardownListaRuntime() {
  if (listaScrollRaf) { cancelAnimationFrame(listaScrollRaf); listaScrollRaf = 0; }
  listaVirtActive = false;
  listaVirtStart = 0;
  listaVirtEnd = 0;
  const tbl = $("#coll-table");
  if (tbl) tbl.classList.remove("lvirt");
  const wrap = tbl?.closest(".tblwrap");
  if (wrap) {
    wrap.style.maxHeight = "";
    wrap.style.overflowY = "";
  }
}

function gridCellValue(rec, col) {
  if (!rec) return "";
  if (col.key === "site" && !rec.site && rec.siteId) {
    return siteById(rec.siteId)?.name || "";
  }
  return rec[col.key] ?? "";
}

function renderGridCellHtml(rec, c, i, j, novo, dups) {
  if (c.readonly) {
    const html = novo ? "" : (c.key === "_cophylo" ? renderCophyloCell(rec) : "");
    return `<td class="gcell-ro" data-readonly-key="${c.key}">${html}</td>`;
  }
  const dup = !novo && c.key === "code" && dups.has(normTxt(rec.code));
  const val = novo ? "" : gridCellValue(rec, c);
  const ph = novo && j === 0;
  const cls = `gcell${c.stick ? " stick" : ""}${dup ? " dup" : ""}${ph ? " gcell-ph" : ""}`;
  return `<td class="${cls}" tabindex="0" data-r="${i}" data-c="${j}" data-key="${c.key}"${novo ? ' data-new="1"' : ""}`
    + `${c.stick ? ` style="left:${LARG_1A_COL}px"` : ""}`
    + `${dup ? ' title="Código repetido — renumere um dos registros"' : ""}>${ph ? "+ nova linha" : esc(val)}</td>`;
}

function renderGridRowHtml(rec, i, cols, dups) {
  const sel = gridSel.has(rec.id);
  let cells = "";
  for (let j = 0; j < cols.length; j++) {
    cells += renderGridCellHtml(rec, cols[j], i, j, false, dups);
  }
  return `<tr data-id="${rec.id}" data-r="${i}" class="${sel ? "sel" : ""}">`
    + `<td class="rownum stick">`
    + `<input type="checkbox" class="gsel" data-i="${i}" ${sel ? "checked" : ""} aria-label="Selecionar linha ${i + 1}">`
    + `<span>${i + 1}</span>`
    + `<button type="button" class="gabrir" title="Abrir o registro completo (GPS, fotos…)" aria-label="Abrir registro">↗</button>`
    + `</td>${cells}</tr>`;
}

function renderGridNewRowHtml(cols) {
  const rowIdx = gridRows.length;
  let cells = "";
  for (let j = 0; j < cols.length; j++) {
    cells += renderGridCellHtml({}, cols[j], rowIdx, j, true, gridDups);
  }
  return `<tr class="novo" data-id="" data-r="${rowIdx}">`
    + `<td class="rownum stick"><span>+</span></td>`
    + `${cells}</tr>`;
}

function estimatedViewportH(wrap) {
  const ch = wrap ? wrap.clientHeight : 0;
  if (ch > 120) return ch;
  const winH = typeof window !== "undefined" && window.innerHeight ? window.innerHeight : 900;
  return Math.max(480, Math.round(winH * 0.72));
}

function calcGridWindow(wrap, overrideScrollTop = null) {
  const total = gridRows.length;
  if (!total) return [0, 0];
  const scrollTop = overrideScrollTop !== null ? overrideScrollTop : (wrap ? wrap.scrollTop : 0);
  const viewH = estimatedViewportH(wrap);
  const rawStart = Math.max(0, Math.floor(scrollTop / GRID_ROW_H) - GRID_OVERSCAN);
  // Com espaçador superior (1 <tr>), começar num índice ímpar preserva a paridade nth-child(even) sem piscar zebra
  const start = rawStart > 0 ? Math.min(total - 1, rawStart | 1) : 0;
  const visible = Math.ceil(viewH / GRID_ROW_H) + GRID_OVERSCAN * 2 + 1;
  const end = Math.min(total, start + visible);
  return [start, end];
}

function renderGridWindow(force = false, overrideScrollTop = null) {
  const wrap = $("#coll-grid .grid-wrap");
  const tbody = $("#coll-grid tbody");
  if (!wrap || !tbody) return;
  const [start, end] = calcGridWindow(wrap, overrideScrollTop);
  if (!force && start === gridVirtStart && end === gridVirtEnd) return;
  if (gridActiveEditor) deactivateGridEditor({ commit: true });

  gridVirtStart = start;
  gridVirtEnd = end;
  const cols = gridColsActive;
  const colSpan = cols.length + 1;
  const parts = [];
  if (start > 0) {
    parts.push(`<tr class="gvirt-sp" aria-hidden="true"><td colspan="${colSpan}" style="height:${start * GRID_ROW_H}px"></td></tr>`);
  }
  for (let i = start; i < end; i++) {
    parts.push(renderGridRowHtml(gridRows[i], i, cols, gridDups));
  }
  const rem = gridRows.length - end;
  if (rem > 0) {
    parts.push(`<tr class="gvirt-sp" aria-hidden="true"><td colspan="${colSpan}" style="height:${rem * GRID_ROW_H}px"></td></tr>`);
  }
  parts.push(renderGridNewRowHtml(cols));
  tbody.innerHTML = parts.join("");
}

function deactivateGridEditor({ commit = true, revert = false } = {}) {
  const ed = gridActiveEditor;
  if (!ed) return;
  gridActiveEditor = null;
  if (commit && !revert) {
    gridCommit(ed.input);
  }
  if (!ed.td || !ed.td.isConnected) return;

  const rec = ed.isNew ? null : gridRows[ed.r];
  const displayVal = ed.isNew
    ? ""
    : (revert ? ed.origVal : String(gridCellValue(rec, ed.col) ?? ""));
  const adjusted = !revert && ed.input.dataset.adjusted === "1";
  const adjustedTitle = adjusted ? ed.input.title : "";

  delete ed.td.dataset.editing;
  ed.td.tabIndex = 0;

  if (ed.isNew && ed.c === 0) {
    ed.td.textContent = "+ nova linha";
    ed.td.classList.add("gcell-ph");
    ed.td.classList.remove("dup");
    ed.td.title = "";
  } else {
    ed.td.textContent = displayVal;
    ed.td.classList.remove("gcell-ph");
    const dup = !ed.isNew && ed.col.key === "code" && gridDups.has(normTxt(displayVal));
    ed.td.classList.toggle("dup", dup);
    ed.td.title = dup ? "Código repetido — renumere um dos registros" : adjustedTitle;
  }

  if (adjusted) {
    ed.td.style.animation = "none";
    requestAnimationFrame(() => {
      if (ed.td.isConnected) ed.td.style.animation = "ajuste 1.3s ease-out";
    });
  }
}

function activateGridCell(td, { select = false } = {}) {
  if (!td || !td.matches("td.gcell")) return null;
  if (gridActiveEditor && gridActiveEditor.td === td) {
    gridActiveEditor.input.focus({ preventScroll: true });
    if (select) gridActiveEditor.input.select();
    return gridActiveEditor.input;
  }
  if (gridActiveEditor) deactivateGridEditor({ commit: true });
  if (!td.isConnected) return null;

  const r = Number(td.dataset.r);
  const c = Number(td.dataset.c);
  const key = td.dataset.key;
  const isNew = td.dataset.new === "1";
  const col = gridColsActive[c] || gridCols().find(x => x.key === key);
  if (!col || col.readonly) return null;

  const rec = isNew ? null : gridRows[r];
  const rawVal = isNew ? "" : String(gridCellValue(rec, col) ?? "");
  const dup = !isNew && col.key === "code" && gridDups.has(normTxt(rawVal));

  if (col.list) ensureGridDatalist(col.list);

  const input = document.createElement("input");
  input.value = rawVal;
  input.dataset.r = String(r);
  input.dataset.c = String(c);
  input.dataset.key = col.key;
  if (isNew) input.dataset.new = "1";
  if (col.list) input.setAttribute("list", col.list);
  if (isNew && c === 0) input.placeholder = "+ nova linha";
  if (dup) {
    input.className = "dup";
    input.title = "Código repetido — renumere um dos registros";
  }
  input.autocomplete = "off";
  input.spellcheck = false;

  td.dataset.editing = "1";
  td.classList.remove("gcell-ph", "dup");
  td.style.animation = "";
  td.removeAttribute("tabindex");
  td.textContent = "";
  td.appendChild(input);

  gridActiveEditor = { td, input, col, r, c, key: col.key, isNew, origVal: rawVal };
  input.focus({ preventScroll: true });
  if (select) input.select();
  return input;
}

function focusGridCell(targetR, targetC, { select = true, scrollHoriz = false } = {}) {
  const maxR = gridRows.length; // inclui linha em branco tr.novo
  if (targetR < 0 || targetR > maxR) return null;
  if (targetC < 0 || targetC >= gridColsActive.length) return null;

  const wrap = $("#coll-grid .grid-wrap");
  if (wrap) {
    const rowTop = targetR * GRID_ROW_H;
    const rowBot = rowTop + GRID_ROW_H;
    const headerH = 34;
    const viewH = estimatedViewportH(wrap);
    if (rowTop < wrap.scrollTop) {
      wrap.scrollTop = rowTop;
    } else if (rowBot > wrap.scrollTop + viewH - headerH) {
      wrap.scrollTop = Math.max(0, rowBot - viewH + headerH);
    }
    if (targetR < gridRows.length && (targetR < gridVirtStart || targetR >= gridVirtEnd)) {
      renderGridWindow(true);
    }
  }
  const td = $(`#coll-grid tbody td.gcell[data-r="${targetR}"][data-c="${targetC}"]`);
  if (!td) return null;
  if (scrollHoriz && typeof td.scrollIntoView === "function") {
    td.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  return activateGridCell(td, { select });
}

function syncGridUndoBtn() {
  const btn = $('#coll-grid [data-gacao="desfazer"]');
  if (!btn) return;
  const pode = undoStack.length > 0;
  btn.disabled = !pode;
  btn.title = pode ? "Desfazer: " + undoStack[undoStack.length - 1].label : "Nada para desfazer";
}

function syncGridSelectionUI() {
  const grid = $("#coll-grid");
  if (!grid) return;
  const nSel = countGridSelecionados();
  const todos = gridRows.length > 0 && nSel === gridRows.length;

  const rows = grid.querySelectorAll("tbody tr[data-id]");
  for (let i = 0; i < rows.length; i++) {
    const tr = rows[i];
    const id = tr.dataset.id;
    if (!id) continue;
    const sel = gridSel.has(id);
    tr.classList.toggle("sel", sel);
    const cb = tr.querySelector("input.gsel");
    if (cb && cb.checked !== sel) cb.checked = sel;
  }

  const cbTodas = grid.querySelector(".gsel-todas");
  if (cbTodas) {
    cbTodas.checked = todos;
    cbTodas.indeterminate = nSel > 0 && !todos;
  }

  const lbl = grid.querySelector(".gsel-count");
  if (lbl) {
    lbl.innerHTML = nSel
      ? `<b>${nSel}</b> ${nSel === 1 ? "selecionada" : "selecionadas"}`
      : "Nenhuma linha selecionada";
  }
  const btnFill = grid.querySelector('[data-gacao="preencher"]');
  if (btnFill) btnFill.disabled = !nSel;
  const btnDel = grid.querySelector('[data-gacao="excluir"]');
  if (btnDel) btnDel.disabled = !nSel;
  const btnClr = grid.querySelector('[data-gacao="limpar"]');
  if (btnClr) btnClr.hidden = !nSel;
  const btnSug = grid.querySelector('[data-gacao="sugerir"]');
  if (btnSug) {
    btnSug.title = `${nSel ? "Nas linhas selecionadas" : "Em todas as linhas visíveis"} com hospedeiro e sem grupo`;
  }
}

function syncGridDupCells(oldK, newK) {
  const tbody = $("#coll-grid tbody");
  if (!tbody) return;
  const rows = tbody.querySelectorAll("tr[data-id]");
  for (let i = 0; i < rows.length; i++) {
    const tr = rows[i];
    const id = tr.dataset.id;
    if (!id) continue;
    const rec = collectionById(id);
    if (!rec) continue;
    const k = normTxt(rec.code);
    if (k !== oldK && k !== newK) continue;
    const isDup = Boolean(k) && gridDups.has(k);
    const td = tr.querySelector('td[data-key="code"]');
    if (!td) continue;
    if (td.dataset.editing === "1") {
      const inp = td.querySelector("input");
      if (inp) {
        inp.classList.toggle("dup", isDup);
        inp.title = isDup ? "Código repetido — renumere um dos registros" : "";
      }
    } else {
      td.classList.toggle("dup", isDup);
      td.title = isDup ? "Código repetido — renumere um dos registros" : "";
    }
  }
}

function renderGrid(rows, cols, sort) {
  const wrapAntigo = $("#coll-grid .grid-wrap");
  const rolagem = wrapAntigo ? { top: wrapAntigo.scrollTop, left: wrapAntigo.scrollLeft } : null;
  if (!gridFoco && gridActiveEditor && !gridActiveEditor.isNew) {
    const curRec = gridRows[gridActiveEditor.r];
    if (curRec) gridFoco = { id: curRec.id, key: gridActiveEditor.key };
  }
  teardownGridRuntime();

  gridFiltered = rows;
  gridRows = rows;
  gridColsActive = cols;
  if (gridSel.size) {
    const vivos = new Set(state[gridLista()].map(r => r.id));
    gridSel.forEach(id => { if (!vivos.has(id)) gridSel.delete(id); });
  }
  gridDups = collSub === "mine" ? codigosDuplicados() : new Set();
  const nSel = countGridSelecionados();
  const todos = rows.length > 0 && nSel === rows.length;

  let totalW = LARG_1A_COL;
  for (let i = 0; i < cols.length; i++) totalW += cols[i].w;

  const cabecalho = cols.map(c => {
    const atual = c.key === sort.key;
    const seta = atual ? (sort.dir === "asc" ? "▲" : "▼") : "▾";
    const fixo = c.stick
      ? `class="stick ${atual ? "sorted" : ""}" style="width:${c.w}px; left:${LARG_1A_COL}px"`
      : `class="${atual ? "sorted" : ""}" style="width:${c.w}px"`;
    return `<th data-sort="${c.key}" ${fixo} title="Ordenar por ${esc(c.label)}">${esc(c.label)}<span class="arrow">${seta}</span></th>`;
  }).join("");

  const podeDesfazer = undoStack.length > 0;
  $("#coll-grid").innerHTML =
    (collSub === "mine" ? `<div class="grid-bar"><span class="gsel-n">Colunas:</span>
        <div class="seg seg-sm" id="grid-grupos">
          ${[["coleta", "Coleta"], ["lab", "Laboratório"], ["etq", "Etiqueta"], ["todas", "Todas"]].map(([v, r]) =>
            `<button type="button" data-ggrupo="${v}" class="${gridGrupo === v ? "active" : ""}">${r}</button>`).join("")}
        </div></div>` : "")
    + `<div class="grid-bar">
        <span class="gsel-n gsel-count">${nSel ? `<b>${nSel}</b> ${nSel === 1 ? "selecionada" : "selecionadas"}` : "Nenhuma linha selecionada"}</span>
        <button type="button" class="btn ghost sm" data-gacao="preencher" ${nSel ? "" : "disabled"}>Preencher coluna…</button>
        <button type="button" class="btn ghost sm" data-gacao="sugerir"
          title="${nSel ? "Nas linhas selecionadas" : "Em todas as linhas visíveis"} com hospedeiro e sem grupo">Sugerir grupo do hospedeiro</button>
        <button type="button" class="btn danger sm" data-gacao="excluir" ${nSel ? "" : "disabled"}>Excluir</button>
        <button type="button" class="btn ghost sm" data-gacao="limpar" ${nSel ? "" : "hidden"}>Limpar seleção</button>
        <span class="grow"></span>
        <button type="button" class="btn ghost sm" data-gacao="desfazer" ${podeDesfazer ? "" : "disabled"}
          title="${podeDesfazer ? "Desfazer: " + esc(undoStack[undoStack.length - 1].label) : "Nada para desfazer"}">↶ Desfazer</button>
      </div>`
    + `<div class="grid-wrap"><table class="grid" style="width:${totalW}px;"><thead><tr>
        <th class="stick" style="width:${LARG_1A_COL}px; cursor:default">
          <input type="checkbox" class="gsel-todas" ${todos ? "checked" : ""} title="Selecionar todas as linhas visíveis (${rows.length})" aria-label="Selecionar todas">
        </th>${cabecalho}</tr></thead>`
    + `<tbody></tbody></table></div>`
    + `<div class="grid-help">Edite direto nas células — cada alteração salva sozinha.
       <kbd>Enter</kbd>/<kbd>↓</kbd> desce · <kbd>Tab</kbd> avança · <kbd>Ctrl</kbd>+<kbd>D</kbd> repete o valor de cima ·
       <kbd>Ctrl</kbd>+<kbd>Z</kbd> desfaz · <kbd>Shift</kbd>+clique seleciona um intervalo.
       Datas, coordenadas e grupos são corrigidos ao sair da célula (a célula pisca quando isso acontece).</div>`;

  const cbTodas = $("#coll-grid .gsel-todas");
  if (cbTodas) cbTodas.indeterminate = nSel > 0 && !todos;
  const wrap = $("#coll-grid .grid-wrap");
  const targetTop = rolagem ? Math.min(rolagem.top, rows.length * GRID_ROW_H) : 0;
  renderGridWindow(true, targetTop);
  if (wrap) {
    if (rolagem) {
      wrap.scrollTop = targetTop;
      wrap.scrollLeft = rolagem.left;
    }
    wrap.addEventListener("scroll", () => {
      if (gridScrollRaf) return;
      gridScrollRaf = requestAnimationFrame(() => {
        gridScrollRaf = 0;
        renderGridWindow(false);
      });
    }, { passive: true });
  }

  if (gridFoco) {
    const foco = gridFoco;
    gridFoco = null;
    const rIdx = foco.id ? gridRows.findIndex(r => r.id === foco.id) : -1;
    const cIdx = cols.findIndex(c => c.key === foco.key);
    if (rIdx >= 0 && cIdx >= 0) {
      focusGridCell(rIdx, cIdx, { select: false, scrollHoriz: true });
    }
  }
}

/* ================= lista virtualizada (>80 linhas) + seleção in-place ================= */

function renderListaRowHtml(r, i, cols) {
  const sel = gridSel.has(r.id);
  let cells = "";
  for (let j = 0; j < cols.length; j++) {
    const c = cols[j];
    cells += `<td class="${c.cls || ""}">${c.cell(r)}</td>`;
  }
  return `<tr class="rowlink${sel ? " sel" : ""}" data-kind="${collSub}" data-id="${r.id}" data-r="${i}">`
    + `<td class="col-sel"><input type="checkbox" class="lsel" data-i="${i}" ${sel ? "checked" : ""} aria-label="Selecionar ${esc(r.code || r.collection || `linha ${i + 1}`)}"></td>`
    + `${cells}</tr>`;
}

function renderListaWindow(force = false, overrideScrollTop = null) {
  const tbl = $("#coll-table");
  const tbody = tbl?.querySelector("tbody");
  const wrap = tbl?.closest(".tblwrap");
  if (!tbody || !wrap) return;
  const total = gridRows.length;
  const cols = listaColsActive;

  if (!listaVirtActive) {
    if (!force) return;
    let html = "";
    for (let i = 0; i < total; i++) html += renderListaRowHtml(gridRows[i], i, cols);
    tbody.innerHTML = html;
    listaVirtStart = 0;
    listaVirtEnd = total;
    return;
  }

  const scrollTop = overrideScrollTop !== null ? overrideScrollTop : wrap.scrollTop;
  const viewH = estimatedViewportH(wrap);
  const start = Math.max(0, Math.floor(scrollTop / LISTA_ROW_H) - LISTA_OVERSCAN);
  const visible = Math.ceil(viewH / LISTA_ROW_H) + LISTA_OVERSCAN * 2 + 1;
  const end = Math.min(total, start + visible);
  if (!force && start === listaVirtStart && end === listaVirtEnd) return;

  listaVirtStart = start;
  listaVirtEnd = end;
  const colSpan = cols.length + 1;
  const parts = [];
  if (start > 0) {
    parts.push(`<tr class="lvirt-sp" aria-hidden="true"><td colspan="${colSpan}" style="height:${start * LISTA_ROW_H}px"></td></tr>`);
  }
  for (let i = start; i < end; i++) {
    parts.push(renderListaRowHtml(gridRows[i], i, cols));
  }
  const rem = total - end;
  if (rem > 0) {
    parts.push(`<tr class="lvirt-sp" aria-hidden="true"><td colspan="${colSpan}" style="height:${rem * LISTA_ROW_H}px"></td></tr>`);
  }
  tbody.innerHTML = parts.join("");
}

function updateListaSelBar(nSel, nSelTotal) {
  const selBar = $("#coll-selbar");
  if (!selBar) return;
  const mine = collSub === "mine";
  selBar.hidden = !nSelTotal;
  if (!nSelTotal) {
    selBar.innerHTML = "";
    return;
  }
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
}

function syncListaSelectionUI() {
  const t = $("#coll-table");
  if (!t) return;
  const nSel = countGridSelecionados();
  const nSelTotal = gridSel.size;
  const todos = gridRows.length > 0 && nSel === gridRows.length;

  const rows = t.querySelectorAll("tbody tr.rowlink");
  for (let i = 0; i < rows.length; i++) {
    const tr = rows[i];
    const sel = gridSel.has(tr.dataset.id);
    tr.classList.toggle("sel", sel);
    const cb = tr.querySelector("input.lsel");
    if (cb && cb.checked !== sel) cb.checked = sel;
  }
  const cbTodas = t.querySelector(".lsel-todas");
  if (cbTodas) {
    cbTodas.checked = todos;
    cbTodas.indeterminate = nSel > 0 && !todos;
  }
  updateListaSelBar(nSel, nSelTotal);
}

function bindListaScroll(wrap) {
  if (!wrap || listaScrollBoundWrap === wrap) return;
  listaScrollBoundWrap = wrap;
  wrap.addEventListener("scroll", () => {
    if (!listaVirtActive || listaScrollRaf) return;
    listaScrollRaf = requestAnimationFrame(() => {
      listaScrollRaf = 0;
      renderListaWindow(false);
    });
  }, { passive: true });
}

function setCollSegTabLabel(btn, text, active) {
  if (!btn) return;
  btn.classList.toggle("active", active);
  btn.setAttribute("aria-selected", active ? "true" : "false");
  const lbl = btn.querySelector(".exp-tab-label");
  if (lbl) {
    lbl.textContent = text;
    const tip = btn.querySelector(".v-tip");
    if (tip) tip.textContent = text;
  } else {
    btn.textContent = text;
  }
}

function syncOpenSpecimenDrawer() {
  if (!activeSpecimenDrawer || !isDrawerOpen()) return;
  const { kind, id } = activeSpecimenDrawer;
  const exists = kind === "mine"
    ? Boolean(collectionById(id))
    : state.samples.some(x => x && x.id === id);
  if (exists) openSpecimenDrawer(kind, id, { update: true });
  else closeDrawer();
}

export function renderColl() {
  const isCult = collSub === "cult";
  const mine = collSub === "mine";
  if (mine) listaDups = codigosDuplicados();

  const btnMine = $("#coll-seg [data-sub=mine]");
  const btnCult = $("#coll-seg [data-sub=cult]");
  const btnExt = $("#coll-seg [data-sub=ext]");
  setCollSegTabLabel(btnMine, `Coletas (${state.collections.length})`, collSub === "mine");
  setCollSegTabLabel(btnCult, `Culturas BOD (${(state.cultures || []).length})`, collSub === "cult");
  setCollSegTabLabel(btnExt, `Herbários (${state.samples.length})`, collSub === "ext");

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
  setHidden("#coll-tools-menu .menu-sep", isCult);
  setHidden("#coll-tools-menu", false);
  setHidden("#btn-add-cult", !isCult);
  setHidden("#coll-cultures", !isCult);

  const tableCard = $("#coll-table")?.closest(".card");
  if (tableCard) tableCard.hidden = isCult;

  const hintEl = $("#coll-hint");
  if (hintEl) {
    hintEl.textContent = isCult
      ? "Culturas vivas e checagens semanais na BOD 25 °C (protocolo de 12 semanas)."
      : mine
        ? "Clique numa linha para inspecionar no painel lateral ou mude para Planilha."
        : "Espécimes examinados ou emprestados de herbários (FLOR, IAN, K, C, CBS…).";
  }

  const t = $("#coll-table"), gridEl = $("#coll-grid");
  if (isCult) {
    deactivateGridEditor({ commit: true });
    teardownGridRuntime();
    teardownListaRuntime();
    if (t) t.innerHTML = "";
    if (gridEl) gridEl.innerHTML = "";
    setHidden("#coll-filtro", true);
    setHidden("#coll-selbar", true);
    const cultEl = $("#coll-cultures");
    if (cultEl) renderCultures(cultEl);
    syncOpenSpecimenDrawer();
    return;
  }

  const q = collQuery.trim();
  const btnAdd = $("#btn-add-coll");
  if (btnAdd) btnAdd.textContent = mine ? "+ Nova coleta" : "+ Nova amostra";
  const btnHemi = $("#btn-coll-hemi");
  if (btnHemi) btnHemi.setAttribute("aria-pressed", String(collSoHemiptera));
  const empty = $("#coll-empty"), selBar = $("#coll-selbar");
  const cols = COLL_COLS[collSub], sort = collSort[collSub];
  const base = mine ? state.collections : state.samples;
  const colsOrdem = collView === "planilha" ? GRID_COLS[collSub] : cols;

  // Pré-computa contagem de culturas por coleta em O(M) uma única vez por render na Lista
  if (mine && collView !== "planilha") {
    renderCultCountMap = new Map();
    const cults = state.cultures || [];
    for (let i = 0; i < cults.length; i++) {
      const cu = cults[i];
      if (cu && cu.collectionId) {
        renderCultCountMap.set(cu.collectionId, (renderCultCountMap.get(cu.collectionId) || 0) + 1);
      }
    }
  }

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
    teardownListaRuntime();
    if (t) {
      t.innerHTML = "";
      t.closest(".tblwrap").style.display = "none";
    }
    gridEl.style.display = "";
    renderGrid(rows, gridColsVisiveis(), sort); // sempre desenha: a linha em branco serve para cadastrar
    empty.style.display = "none";
    $("#coll-count").textContent = `${rows.length} de ${base.length} ${mine ? "coletas" : "amostras"}`;
    syncOpenSpecimenDrawer();
    return;
  }

  // Modo Lista: limpa o DOM da Planilha para não manter nós ociosos escondidos
  deactivateGridEditor({ commit: true });
  teardownGridRuntime();
  if (gridEl) {
    gridEl.innerHTML = "";
    gridEl.style.display = "none";
  }

  const tblWrap = t.closest(".tblwrap");
  tblWrap.style.display = "";

  gridFiltered = rows;
  gridRows = rows;
  listaColsActive = cols;
  if (gridSel.size) {
    const vivos = new Set(state[gridLista()].map(r => r.id));
    gridSel.forEach(id => { if (!vivos.has(id)) gridSel.delete(id); });
  }
  const nSel = countGridSelecionados();
  const nSelTotal = gridSel.size;
  const todos = rows.length > 0 && nSel === rows.length;

  updateListaSelBar(nSel, nSelTotal);

  const prevListaScrollTop = tblWrap.scrollTop;
  listaVirtActive = rows.length > LISTA_VIRT_THRESHOLD;
  t.classList.toggle("lvirt", listaVirtActive);
  if (listaVirtActive) {
    tblWrap.style.maxHeight = "72vh";
    tblWrap.style.overflowY = "auto";
    bindListaScroll(tblWrap);
  } else {
    tblWrap.style.maxHeight = "";
    tblWrap.style.overflowY = "";
  }

  if (rows.length) {
    t.innerHTML = `<thead>${collHeader(cols, sort, { todos, totalRows: rows.length })}</thead><tbody></tbody>`;
    const cbTodas = t.querySelector(".lsel-todas");
    if (cbTodas) cbTodas.indeterminate = nSel > 0 && !todos;
    const targetTop = listaVirtActive ? Math.min(prevListaScrollTop, rows.length * LISTA_ROW_H) : 0;
    renderListaWindow(true, targetTop);
    if (listaVirtActive && targetTop > 0) tblWrap.scrollTop = targetTop;
  } else {
    t.innerHTML = "";
  }

  empty.style.display = rows.length ? "none" : "";
  const filtrado = !!(q || fq || collSoHemiptera);
  empty.textContent = filtrado
    ? (mine ? "Nenhuma coleta corresponde aos filtros atuais." : "Nenhuma amostra corresponde aos filtros atuais.")
    : (mine ? "Nenhuma coleta registrada ainda — use “+ Nova coleta” no campo." : "Nenhuma amostra de coleção cadastrada ainda.");
  $("#coll-count").textContent = `${rows.length} de ${base.length} ${mine ? "coletas" : "amostras"}`;
  syncOpenSpecimenDrawer();
}

/* ================= edição de célula e ações da planilha ================= */

const gridCols = () => GRID_COLS[collSub] || GRID_COLS.mine;

function scheduleQualityBadgeRefresh() {
  if (qualUpdateTimer !== null) clearTimeout(qualUpdateTimer);
  qualUpdateTimer = setTimeout(() => {
    qualUpdateTimer = null;
    atualizarBotaoQualidade(true);
  }, 150);
}

function gridCommit(input) {
  const col = gridCols().find(c => c.key === input.dataset.key);
  if (!col || col.readonly) return;
  const digitado = input.value.trim();
  const novo = normGridCell(col, input.value);
  const adjusted = Boolean(novo && novo !== digitado);
  const piscar = () => {
    if (!adjusted) return;
    input.title = `Ajustado de “${digitado}”`;
    input.dataset.adjusted = "1";
    input.classList.remove("ajustado");
    requestAnimationFrame(() => {
      if (input.isConnected) input.classList.add("ajustado");
    });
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
    gridActiveEditor = null;
    save({ dirtyLists: [gridLista()], dirtyIds: [rec.id], views: ["acervo", "hoje", "campo", "coll", "dash", "mapa", "trip"] });
    markDirty(["acervo", "hoje", "campo", "coll", "dash", "mapa", "trip"]);
    renderDirty();
    refreshDynamicIsland();
    return;
  }

  const tr = input.closest("tr");
  const rec = gridRec(tr?.dataset.id);
  if (!rec) return;
  if ((rec[col.key] ?? "") === novo) { piscar(); return; } // nada mudou: não sincroniza à toa
  const antes = { ...rec };
  rec[col.key] = novo;
  SEARCH_CACHE.delete(rec);
  if (col.key === "site") syncSiteId(rec);
  let extra = "";
  if (col.key === "host" && preencherGrupoAprendido(rec)) {
    const celGrupo = tr?.querySelector('td[data-key="hostGroup"]');
    if (celGrupo) {
      const inpGrupo = celGrupo.querySelector("input");
      if (inpGrupo) inpGrupo.value = rec.hostGroup;
      else celGrupo.textContent = rec.hostGroup;
    }
    extra = ` (grupo: ${rec.hostGroup})`;
  }
  if (collSub === "mine" && (col.key === "genome" || col.key === "hostSeq" || col.key === "hostDna")) {
    const cophyloTd = tr?.querySelector('td[data-readonly-key="_cophylo"]');
    if (cophyloTd) cophyloTd.innerHTML = renderCophyloCell(rec);
  }
  pushUndo(`${col.label} de ${rec.code || rec.collection || "registro"}${extra}`, gridLista(), [{ id: rec.id, before: antes }]);
  syncGridUndoBtn();
  piscar();
  save({ dirtyLists: [gridLista()], dirtyIds: [rec.id], views: ["hoje", "campo", "dash", "mapa", "trip"], deferPersist: true });
  if (collSub === "mine" && col.key === "code") {
    const { oldK, newK } = updateCodeDupCache(antes.code, novo);
    gridDups = listaDups;
    syncGridDupCells(oldK, newK);
    scheduleQualityBadgeRefresh();
  }
}

function gridExcluir() {
  const alvos = gridSelecionados();
  if (!alvos.length) return;
  deactivateGridEditor({ commit: true });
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
  save({ dirtyLists: [gridLista()], views: ["acervo", "hoje", "campo", "coll", "dash", "mapa", "trip"] });
  markDirty(["acervo", "hoje", "campo", "coll", "dash", "mapa", "trip"]);
  renderDirty();
  refreshDynamicIsland();
  toast(`${entries.length} ${nome}${entries.length > 1 ? "s excluídas" : " excluída"}.`, true);
}

function gridPreencher() {
  const alvos = gridSelecionados();
  if (!alvos.length) return;
  deactivateGridEditor({ commit: true });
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
    saveViews: ["acervo", "hoje", "campo", "coll", "dash", "mapa", "trip"],
    onSave: d => {
      const col = cols.find(c => c.key === d.col);
      const valor = normGridCell(col, d.value);
      const sobrescrever = d.overwrite === "sim";
      const mudar = alvos.filter(r => (sobrescrever || !String(r[col.key] ?? "").trim()) && (r[col.key] ?? "") !== valor);
      if (!mudar.length) { toast("Nada mudou — todas as linhas já tinham valor nessa coluna."); return "noop"; }
      const entries = mudar.map(r => ({ id: r.id, before: { ...r } }));
      mudar.forEach(r => {
        r[col.key] = valor;
        SEARCH_CACHE.delete(r);
        if (col.key === "site") syncSiteId(r);
      });
      pushUndo(`${col.label} em ${mudar.length} ${mudar.length === 1 ? "linha" : "linhas"}`, gridLista(), entries);
      const pulou = alvos.length - mudar.length;
      setTimeout(() => refreshDynamicIsland(), 0);
      toast(`${col.label}: preenchido em ${mudar.length} ${mudar.length === 1 ? "linha" : "linhas"}`
        + (pulou ? (pulou === 1 ? " (1 já tinha valor e ficou como estava)" : ` (${pulou} já tinham valor e ficaram como estavam)`) : "") + ".", true);
    },
  });
}

/* ================= Side-Peek Quick Inspector (Lista -> painel lateral) ================= */

function locusStatusTone(val) {
  const n = normTxt(val || "");
  if (!n) return "";
  if (n === "sequenciado" || n === "genbank") return "b-good";
  if (n === "falhou") return "b-crit";
  return "b-blue";
}

function buildSpecimenDrawerPayload(kind, r) {
  const mine = kind === "mine";
  const resolvedSite = mine ? (r.site || (r.siteId ? (siteById(r.siteId)?.name || "") : "")) : "";
  const linkedTrip = r.tripId ? (state.trips || []).find(t => t && t.id === r.tripId) : null;
  const url = photoUrl(r);
  const safePhoto = url && isSafeHttpUrl(url) ? url : "";
  const hasDirectPhoto = isSafeHttpUrl(r.photos);

  const eyebrow = mine ? "Coleta de campo" : "Amostra em coleção";
  const primaryCode = mine
    ? (r.code || "Sem código")
    : ([r.collection, r.catalogNumber].filter(Boolean).join(" ") || "Sem código");
  const titleHTML = `<span class="code-mono">${esc(primaryCode)}</span>${r.currentId ? ` · <em class="sp-name">${esc(r.currentId)}</em>` : ""}`;
  const subtitle = mine
    ? ([r.locality || resolvedSite, r.date ? fmtDate(r.date) : ""].filter(Boolean).join(" · ") || "Sem localidade/data")
    : ([r.locality, r.collDate].filter(Boolean).join(" · ") || r.source || "Amostra de herbário");

  const hasCoords = numOk(r.lat) && numOk(r.lon);
  const coordBits = [];
  if (r.lat || r.lon) {
    coordBits.push(`<span class="code-mono">${esc([r.lat, r.lon].filter(Boolean).join(", "))}</span>`);
  }
  if (mine && r.gpsAcc) coordBits.push(`<span class="coords">±${esc(r.gpsAcc)} m</span>`);
  if (mine && r.altitude) coordBits.push(`<span class="coords">${esc(r.altitude)} m alt.</span>`);
  const mapsUrl = hasCoords ? `https://www.google.com/maps?q=${encodeURIComponent(`${r.lat},${r.lon}`)}` : "";
  const coordHtml = coordBits.length
    ? `<div style="display:flex; flex-wrap:wrap; align-items:center; gap:5px;">${coordBits.join(" · ")}${mapsUrl ? ` <a href="${esc(mapsUrl)}" target="_blank" rel="noopener" class="css-link" style="font-size:11.5px;" title="Abrir coordenadas no Google Maps">Mapa ${icon("external", { size: 11 })}</a>` : ""}</div>`
    : `<span class="coords">—</span>`;

  const hostHtml = r.host || r.hostGroup
    ? `${esc(r.host || "—")}${r.hostGroup ? `<div class="coords">${esc(r.hostGroup)}</div>` : ""}`
    : `<span class="coords">—</span>`;

  const sections = [];

  // Badges de destaque no topo
  const topBadges = [];
  if (mine) {
    if (isCophylogenyReady(r)) {
      topBadges.push(`<span class="badge b-good cophylo-badge" title="Genomas de fungo e hospedeiro prontos (Obj. 5)"><i></i>Par cofilogenia ✓</span>`);
    }
    if (codigosDuplicados().has(normTxt(r.code))) {
      topBadges.push(`<span class="dup-tag" style="display:inline-flex;align-items:center;gap:3px;">${icon("alert", { size: 11 })} Código repetido</span>`);
    }
    if (r.colltype) topBadges.push(`<span class="tag-chip">${esc(r.colltype)}</span>`);
    if (r.photographed === "sim") {
      topBadges.push(`<span class="tag-chip" style="display:inline-flex;align-items:center;gap:4px;">${icon("camera", { size: 11 })} Fotografada</span>`);
    }
  } else {
    if (r.typeStatus) topBadges.push(`<span class="badge b-blue"><i></i>${esc(r.typeStatus)}</span>`);
    if (r.source) topBadges.push(`<span class="tag-chip">${esc(r.source)}</span>`);
  }
  if (topBadges.length) {
    sections.push(`<div class="tag-row" style="gap:6px;">${topBadges.join("")}</div>`);
  }

  // Grade estruturada de propriedades
  const prop = (label, valHtml) => `
    <div class="drawer-prop">
      <span class="drawer-prop-label">${esc(label)}</span>
      <div class="drawer-prop-val">${valHtml}</div>
    </div>`;

  if (mine) {
    const modeDepth = [
      r.surveyMode ? esc(r.surveyMode) : "",
      r.emergenceDepthCm ? `<span class="code-mono">${esc(r.emergenceDepthCm)} cm</span>` : "",
    ].filter(Boolean).join(" · ") || `<span class="coords">—</span>`;

    const backupHtml = `
      <div class="tag-row" style="gap:5px;">
        <span class="badge ${r.silica === "sim" ? "b-good" : ""}"><i></i>Sílica ${r.silica === "sim" ? "✓" : "—"}</span>
        <span class="badge ${r.ctab === "sim" ? "b-good" : ""}"><i></i>CTAB ${r.ctab === "sim" ? "✓" : "—"}</span>
      </div>`;

    const voucherHtml = [
      r.voucher ? `<span class="code-mono">${esc(r.voucher)}</span>` : "",
      r.barcode ? `<span class="coords">${esc(r.barcode)}</span>` : "",
    ].filter(Boolean).join(" · ") || `<span class="coords">—</span>`;

    const siteTripHtml = [
      resolvedSite ? esc(resolvedSite) : "",
      linkedTrip ? `<span class="coords">${esc(linkedTrip.title || linkedTrip.location || "Expedição")}</span>` : "",
    ].filter(Boolean).join("<br>") || `<span class="coords">—</span>`;

    sections.push(`
      <div class="drawer-props">
        ${prop("Hospedeiro & grupo", hostHtml)}
        ${prop("Busca & profundidade", modeDepth)}
        ${prop("Fase (morfo)", r.morphStage ? esc(r.morphStage) : `<span class="coords">—</span>`)}
        ${prop("Substrato", r.substrate ? esc(r.substrate) : `<span class="coords">—</span>`)}
        ${prop("GPS & altitude", coordHtml)}
        ${prop("Backup molecular", backupHtml)}
        ${prop("Voucher / barcode", voucherHtml)}
        ${prop("Sítio & expedição", siteTripHtml)}
      </div>`);

    // Laboratório 5-loci & Cofilogenia
    const lociHtml = LOCI.map(([k, rot]) => {
      const val = String(r[k] || "").trim();
      const tone = locusStatusTone(val);
      return tone
        ? `<span class="badge ${tone}" title="${esc(rot)}: ${esc(val)}"><i></i>${esc(rot)}: ${esc(val)}</span>`
        : `<span class="tag-chip" style="color:var(--muted);" title="${esc(rot)}: não iniciado">${esc(rot)}: —</span>`;
    }).join("");

    const genomeRows = [
      prop("DNA fungo", r.dna ? esc(r.dna) : `<span class="coords">—</span>`),
      prop("Genoma fungo", r.genome ? `<span class="badge ${locusStatusTone(r.genome) || "b-blue"}"><i></i>${esc(r.genome)}</span>` : `<span class="coords">—</span>`),
      prop("DNA hospedeiro", r.hostDna ? esc(r.hostDna) : `<span class="coords">—</span>`),
      prop("Seq. hospedeiro", r.hostSeq ? `<span class="badge ${locusStatusTone(r.hostSeq) || "b-blue"}"><i></i>${esc(r.hostSeq)}</span>` : `<span class="coords">—</span>`),
    ];
    if (r.genbank) genomeRows.push(prop("GenBank fungo", `<span class="code-mono">${esc(r.genbank)}</span>`));
    if (r.hostGenbank) genomeRows.push(prop("GenBank hospedeiro", `<span class="code-mono">${esc(r.hostGenbank)}</span>`));

    sections.push(`
      <div style="display:flex; flex-direction:column; gap:8px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <span class="drawer-prop-label" style="font-size:11.5px;">Laboratório · 5 loci &amp; genomas</span>
          ${isCophylogenyReady(r) ? `<span class="badge b-good cophylo-badge"><i></i>Par cofilogenia ✓</span>` : ""}
        </div>
        <div class="tag-row" style="gap:5px;">${lociHtml}</div>
        <div class="drawer-props">${genomeRows.join("")}</div>
      </div>`);

    // Culturas vinculadas
    const linkedCults = culturesForCollection(r.id);
    const cultItemsHtml = linkedCults.length
      ? linkedCults.map(cu => `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 11px; border:1px solid var(--border); border-radius:10px; background:var(--surface-2);">
            <div style="min-width:0;">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <span class="code-mono" style="font-weight:600; font-size:12.5px;">${esc(cu.code || "Cultura")}</span>
                ${cu.phase ? `<span class="tag-chip">${esc(cu.phase)}</span>` : ""}
                ${cu.inpaFungosCode ? `<span class="code-mono" style="font-size:11.5px; color:var(--good-text);">${esc(cu.inpaFungosCode)}</span>` : ""}
              </div>
              <div class="coords" style="margin-top:2px;">${[cu.media, cu.startDate ? fmtDate(cu.startDate) : ""].filter(Boolean).map(esc).join(" · ")}</div>
            </div>
            <button type="button" class="btn ghost sm" data-specimen-check-cult="${esc(cu.id)}">${icon("check", { size: 12 })} Checar</button>
          </div>`).join("")
      : (r.culture || r.cultureCode
          ? `<div class="coords" style="white-space:normal;">Status na planilha: <b>${esc(r.culture || "—")}</b>${r.cultureCode ? ` · <span class="code-mono">${esc(r.cultureCode)}</span>` : ""}</div>`
          : `<div class="coords" style="white-space:normal;">Nenhuma cultura viva vinculada ainda.</div>`);

    sections.push(`
      <div style="display:flex; flex-direction:column; gap:8px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
          <span class="drawer-prop-label" style="font-size:11.5px;">Culturas vinculadas (${linkedCults.length})</span>
        </div>
        ${cultItemsHtml}
      </div>`);
  } else {
    const collCat = [
      r.collection ? `<span class="code-mono">${esc(r.collection)}</span>` : "",
      r.catalogNumber ? `<span class="code-mono">${esc(r.catalogNumber)}</span>` : "",
    ].filter(Boolean).join(" · ") || `<span class="coords">—</span>`;

    const loanHtml = r.loanReturnDate
      ? (r.loanReturned === "sim" || r.loanReturned === true
          ? `<span class="badge b-good"><i></i>Devolvido</span>`
          : `Prazo: <b>${esc(fmtDate(r.loanReturnDate))}</b>`)
      : `<span class="coords">—</span>`;

    sections.push(`
      <div class="drawer-props">
        ${prop("Coleção / catálogo", collCat)}
        ${prop("Hospedeiro & grupo", hostHtml)}
        ${prop("Coletor & data", [r.collector, r.collDate].filter(Boolean).map(esc).join(" · ") || `<span class="coords">—</span>`)}
        ${prop("Determinador & data", [r.determiner, r.detDate].filter(Boolean).map(esc).join(" · ") || `<span class="coords">—</span>`)}
        ${prop("Coordenadas GPS", coordHtml)}
        ${prop("Empréstimo", loanHtml)}
        ${prop("Museômica / DNA", r.museomicsStatus ? esc(r.museomicsStatus) : `<span class="coords">—</span>`)}
        ${prop("GenBank", r.genbank ? `<span class="code-mono">${esc(r.genbank)}</span>` : `<span class="coords">—</span>`)}
      </div>`);
    if (linkedTrip) {
      sections.push(`<div class="coords" style="white-space:normal;">Visita vinculada: <b>${esc(linkedTrip.title || linkedTrip.location || "Herbário")}</b></div>`);
    }
  }

  // Fotos no Drive
  if (safePhoto) {
    sections.push(`
      <div style="display:flex; flex-wrap:wrap; gap:8px;">
        <a href="${esc(safePhoto)}" target="_blank" rel="noopener" class="btn ghost sm">
          ${icon(hasDirectPhoto ? "camera" : "search", { size: 14 })}
          <span>${hasDirectPhoto ? "Abrir pasta de fotos no Drive" : `Procurar “${esc(primaryCode)}” no Drive`}</span>
          ${icon("external", { size: 12 })}
        </a>
      </div>`);
  }

  // Notas
  if (r.notes) {
    sections.push(`
      <div style="display:flex; flex-direction:column; gap:6px;">
        <span class="drawer-prop-label" style="font-size:11.5px;">Notas</span>
        <div style="padding:10px 12px; border-radius:10px; border:1px solid var(--border); background:var(--surface-2); font-size:13px; line-height:1.5; color:var(--ink-1); white-space:pre-wrap; overflow-wrap:anywhere;">${esc(r.notes)}</div>
      </div>`);
  }

  const footerHTML = `<div data-specimen-drawer-foot style="display:contents;">`
    + (mine
      ? `<button type="button" class="btn ghost sm" data-specimen-label>${icon("fileText", { size: 14 })} Etiqueta PDF</button>
         <button type="button" class="btn ghost sm" data-specimen-isolate>${icon("flask", { size: 14 })} + Isolar cultura</button>
         <button type="button" class="btn primary sm" data-specimen-edit>Editar completo</button>`
      : `<button type="button" class="btn ghost sm" data-close-drawer>Fechar</button>
         <button type="button" class="btn primary sm" data-specimen-edit>Editar completo</button>`)
    + `</div>`;

  return {
    eyebrow,
    titleHTML,
    subtitle,
    bodyHTML: `<div data-specimen-drawer-body style="display:contents;">${sections.join("")}</div>`,
    footerHTML,
  };
}

export function openSpecimenDrawer(sub, id, { update = false } = {}) {
  const kind = sub === "ext" ? "ext" : "mine";
  const rec = kind === "mine" ? collectionById(id) : state.samples.find(x => x && x.id === id);
  if (!rec) return null;

  activeSpecimenDrawer = { kind, id };
  const payload = buildSpecimenDrawerPayload(kind, rec);
  const opts = {
    ...payload,
    onMount: (bodyEl, footEl) => {
      bodyEl?.querySelector("[data-specimen-drawer-body]")?.addEventListener("click", e => {
        const chkBtn = e.target.closest("[data-specimen-check-cult]");
        if (chkBtn) {
          openCultureCheckModal(chkBtn.dataset.specimenCheckCult);
        }
      });
      footEl?.querySelector("[data-specimen-drawer-foot]")?.addEventListener("click", e => {
        if (e.target.closest("[data-specimen-edit]")) {
          openRecord(kind, id);
          return;
        }
        if (e.target.closest("[data-specimen-isolate]")) {
          openCultureEditor(null, { collectionId: id });
          return;
        }
        if (e.target.closest("[data-specimen-label]")) {
          const cur = collectionById(id);
          if (cur) abrirEtiquetas({ regs: [cur], mine: true });
        }
      });
    },
    onClose: ({ replaced } = {}) => {
      if (!replaced) activeSpecimenDrawer = null;
    },
  };

  if (update && isDrawerOpen()) {
    return updateDrawer(opts);
  }
  return openDrawer(opts);
}

/* ================= criação / edição por modal ================= */

const sampleTemDados = d => !!(
  String(d.collection || "").trim()
  || String(d.catalogNumber || "").trim()
  || String(d.currentId || "").trim()
  || String(d.source || "").trim()
  || String(d.locality || "").trim()
);

function openNewCollectionModal({ forceCampo = false, gps = null } = {}) {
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

  const hasPresetGps = Boolean(
    gps && typeof gps === "object"
    && String(gps.lat ?? "").trim() !== ""
    && String(gps.lon ?? "").trim() !== "",
  );
  if (hasPresetGps) {
    const latNum = Number(gps.lat);
    const lonNum = Number(gps.lon);
    initialValues.lat = Number.isFinite(latNum) ? latNum.toFixed(6) : String(gps.lat).trim();
    initialValues.lon = Number.isFinite(lonNum) ? lonNum.toFixed(6) : String(gps.lon).trim();
    const rawAcc = gps.gpsAcc ?? gps.acc;
    if (rawAcc !== undefined && rawAcc !== null && String(rawAcc).trim() !== "") {
      initialValues.gpsAcc = String(rawAcc).trim();
    }
    const rawAlt = gps.altitude ?? gps.alt;
    if (rawAlt !== undefined && rawAlt !== null && String(rawAlt).trim() !== "") {
      initialValues.altitude = String(rawAlt).trim();
    }
  }

  openModal({
    title: campo ? "Nova coleta · modo campo" : "Nova coleta",
    fields: collFields({ campo }),
    values: initialValues,
    onAction: makeModalAction(null),
    dirtyLists: ["collections"],
    saveViews: ["acervo", "hoje", "campo", "coll", "dash", "mapa", "trip"],
    onOpen: wrap => {
      decorateModalButtons(wrap);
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
      if (hasPresetGps) {
        const st = wrap.querySelector('[data-status="gps"]');
        if (st) {
          const accTxt = initialValues.gpsAcc ? `±${initialValues.gpsAcc} m` : "GPS travado";
          const altTxt = initialValues.altitude ? ` · ${initialValues.altitude} m alt.` : "";
          st.textContent = `${accTxt}${altTxt} ✓ (GPS ao vivo)`;
        }
      } else if (campo) {
        startModalGPS(); // no notebook a posição seria a de casa: não captura sozinho
      }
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
      setTimeout(() => refreshDynamicIsland(), 0);
    },
  });
}

/* Abre a janela completa de um registro. Ao salvar, procura o registro pelo id
 * (a sincronização pode ter trocado o objeto enquanto a janela estava aberta). */
export function openRecord(kind, id) {
  const mine = kind === "mine";
  const lista = mine ? "collections" : "samples";
  const rec = mine ? collectionById(id) : state.samples.find(x => x && x.id === id);
  if (!rec) return;
  const atual = () => (mine ? collectionById(id) : state.samples.find(x => x && x.id === id));
  const initialValues = mine && !rec.site && rec.siteId
    ? { ...rec, site: siteById(rec.siteId)?.name || "" }
    : rec;
  openModal({
    title: mine ? "Editar coleta " + (rec.code || "") : "Editar amostra",
    fields: mine ? collFields({ editId: id }) : sampleFields(),
    values: initialValues,
    onAction: makeModalAction(mine ? id : null),
    dirtyLists: [lista],
    saveViews: ["acervo", "hoje", "campo", "coll", "dash", "mapa", "trip"],
    onOpen: wrap => {
      decorateModalButtons(wrap);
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
      SEARCH_CACHE.delete(alvo);
      pushUndo(mine ? "Edição de " + (alvo.code || "coleta") : "Edição de amostra", lista, [{ id, before: antes }]);
      setTimeout(() => {
        refreshDynamicIsland();
        if (activeSpecimenDrawer && activeSpecimenDrawer.kind === kind && activeSpecimenDrawer.id === id && isDrawerOpen()) {
          openSpecimenDrawer(kind, id, { update: true });
        }
      }, 0);
    },
    onDelete: () => {
      const i = state[lista].findIndex(x => x.id === id);
      if (i < 0) return;
      pushUndo("Exclusão", lista, [{ id, before: { ...state[lista][i] }, index: i }]);
      state[lista].splice(i, 1);
      if (activeSpecimenDrawer && activeSpecimenDrawer.kind === kind && activeSpecimenDrawer.id === id && isDrawerOpen()) {
        closeDrawer();
      }
      setTimeout(() => refreshDynamicIsland(), 0);
    },
  });
}

/* ================= helpers externos (atalho PWA e filtro vindo do mapa/painel) ================= */

export function setCollSub(sub) {
  clearSearchDebounce();
  deactivateGridEditor({ commit: true });
  collSub = (sub === "ext" || sub === "cult") ? sub : "mine";
  gridSel.clear();
  gridAncora = null;
  const toolsMenu = $("#coll-tools-menu");
  if (toolsMenu) toolsMenu.open = false;
}

export function setCollFilter(filtro, { view, sub } = {}) {
  clearSearchDebounce();
  deactivateGridEditor({ commit: true });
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
  markDirty(["acervo", "coll"]);
}

export function clearCollFilter() {
  clearSearchDebounce();
  collFiltro = null;
  renderColl();
}

function onCollHide() {
  clearSearchDebounce();
  deactivateGridEditor({ commit: true });
  if (activeSpecimenDrawer && isDrawerOpen()) {
    closeDrawer();
  }
}

let inited = false;
export function initColl() {
  if (inited) return;
  inited = true;

  registerView("acervo", renderColl, { onHide: onCollHide });
  registerView("coll", renderColl, { onHide: onCollHide });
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
    clearSearchDebounce();
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      renderColl();
    }, SEARCH_DEBOUNCE_MS);
  });

  $("#btn-coll-hemi")?.addEventListener("click", () => {
    clearSearchDebounce();
    collSoHemiptera = !collSoHemiptera;
    lsSet(PREF_COLL_HEMI, collSoHemiptera ? "1" : "0");
    gridAncora = null;
    renderColl();
  });

  $("#coll-view")?.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    clearSearchDebounce();
    deactivateGridEditor({ commit: true });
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
      syncListaSelectionUI();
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
    syncListaSelectionUI();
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
    syncListaSelectionUI();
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
      const wrap = $("#coll-table")?.closest(".tblwrap");
      if (wrap) wrap.scrollTop = 0;
      renderColl();
      return;
    }
    const isoBtn = e.target.closest("[data-isolate]");
    if (isoBtn) {
      openCultureEditor(null, { collectionId: isoBtn.dataset.isolate });
      return;
    }
    if (e.target.closest("a, button")) return; // link de fotos ou botão direto: não abre o inspetor
    const row = e.target.closest("tr.rowlink");
    if (!row) return;
    openSpecimenDrawer(row.dataset.kind, row.dataset.id);
  });

  const gridEl = $("#coll-grid");

  gridEl?.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    const td = e.target.closest("td.gcell");
    if (!td || td.dataset.editing === "1") return;
    e.preventDefault();
    activateGridCell(td, { select: false });
  });

  gridEl?.addEventListener("focusin", e => {
    const td = e.target.closest("td.gcell");
    if (!td || td.dataset.editing === "1") return;
    activateGridCell(td, { select: true });
  });

  gridEl?.addEventListener("focusout", e => {
    if (gridActiveEditor && e.target === gridActiveEditor.input) {
      deactivateGridEditor({ commit: true });
    }
  });

  gridEl?.addEventListener("change", e => {
    if (e.target.matches("input[data-key]")) gridCommit(e.target);
  });

  gridEl?.addEventListener("keydown", e => {
    const el = e.target;
    if (!el.matches("input[data-key]")) return;
    const r = +el.dataset.r, c = +el.dataset.c;
    const ir = dr => {
      const nextR = r + dr;
      if (nextR < 0 || nextR > gridRows.length) return;
      e.preventDefault();
      if (el.dataset.new && el.value.trim()) { gridCommit(el); return; } // a linha nova redesenha a grade
      deactivateGridEditor({ commit: true });
      focusGridCell(nextR, c, { select: true });
    };
    if (e.key === "Enter" || e.key === "ArrowDown") {
      ir(e.shiftKey && e.key === "Enter" ? -1 : 1);
    } else if (e.key === "ArrowUp") {
      ir(-1);
    } else if (e.key === "Tab") {
      e.preventDefault();
      if (el.dataset.new && el.value.trim()) { gridCommit(el); return; }
      const step = e.shiftKey ? -1 : 1;
      let tr = r, tc = c + step;
      const nCols = gridColsActive.length;
      while (tr >= 0 && tr <= gridRows.length) {
        if (tc < 0) { tr--; tc = nCols - 1; continue; }
        if (tc >= nCols) { tr++; tc = 0; continue; }
        if (!gridColsActive[tc]?.readonly) break;
        tc += step;
      }
      deactivateGridEditor({ commit: true });
      if (tr >= 0 && tr <= gridRows.length && tc >= 0 && tc < nCols) {
        focusGridCell(tr, tc, { select: true, scrollHoriz: true });
      }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") { // repete o valor de cima
      if (r > 0 && gridRows[r - 1]) {
        const col = gridColsActive[c] || gridCols().find(x => x.key === el.dataset.key);
        if (col && !col.readonly) {
          e.preventDefault();
          el.value = String(gridCellValue(gridRows[r - 1], col) ?? "");
          gridCommit(el);
        }
      }
    } else if (e.key === "Escape") { // desfaz a digitação da célula
      e.preventDefault();
      deactivateGridEditor({ commit: false, revert: true });
    }
  });

  gridEl?.addEventListener("click", e => {
    const td = e.target.closest("td.gcell");
    if (td && td.dataset.editing !== "1") {
      activateGridCell(td, { select: false });
      return;
    }
    const th = e.target.closest("th[data-sort]");
    if (th) {
      deactivateGridEditor({ commit: true });
      const sort = collSort[collSub], key = th.dataset.sort;
      if (sort.key === key) sort.dir = sort.dir === "asc" ? "desc" : "asc";
      else { sort.key = key; sort.dir = key === "date" ? "desc" : "asc"; }
      renderColl();
      const w = $("#coll-grid .grid-wrap");
      if (w) { w.scrollTop = 0; renderGridWindow(true); }
      return;
    }
    if (e.target.closest(".gabrir")) {
      deactivateGridEditor({ commit: true });
      openRecord(collSub, e.target.closest("tr").dataset.id);
      return;
    }
    if (e.target.matches(".gsel-todas")) {
      if (e.target.checked) gridFiltered.forEach(r => gridSel.add(r.id)); else gridSel.clear();
      gridAncora = null;
      syncGridSelectionUI();
      return;
    }
    if (e.target.matches(".gsel")) {
      const i = +e.target.dataset.i;
      const marcar = e.target.checked;
      if (e.shiftKey && gridAncora !== null) {
        const [a, b] = [Math.min(gridAncora, i), Math.max(gridAncora, i)];
        for (let k = a; k <= b; k++) {
          if (gridRows[k]) marcar ? gridSel.add(gridRows[k].id) : gridSel.delete(gridRows[k].id);
        }
      } else if (gridRows[i]) {
        marcar ? gridSel.add(gridRows[i].id) : gridSel.delete(gridRows[i].id);
      }
      gridAncora = i;
      syncGridSelectionUI();
      return;
    }
    const grupo = e.target.closest("[data-ggrupo]")?.dataset.ggrupo;
    if (grupo) {
      deactivateGridEditor({ commit: true });
      gridGrupo = grupo;
      lsSet(PREF_GRID_GRUPO, grupo);
      renderColl();
      return;
    }
    const acao = e.target.closest("[data-gacao]")?.dataset.gacao;
    if (acao === "desfazer") undo();
    else if (acao === "limpar") { gridSel.clear(); gridAncora = null; syncGridSelectionUI(); }
    else if (acao === "excluir") gridExcluir();
    else if (acao === "preencher") gridPreencher();
    else if (acao === "sugerir") {
      deactivateGridEditor({ commit: true });
      ensureGridDatalist("dl-grupo");
      sugerirGrupos({
        base: gridSel.size ? gridSelecionados() : gridFiltered,
        temSelecao: gridSel.size > 0,
        lista: gridLista(),
      });
    }
  });

  document.addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
    if (!($("#view-acervo")?.classList.contains("active") || $("#view-coll")?.classList.contains("active"))) return;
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
        onOpen: wrap => decorateModalButtons(wrap),
        dirtyLists: ["samples"],
        saveViews: ["acervo", "hoje", "coll", "dash"],
        onSave: d => {
          if (!sampleTemDados(d)) {
            toast("Preencha ao menos a coleção, catálogo, fonte, ID atual ou localidade da amostra.");
            return false;
          }
          const rec = { id: uid(), ...normalizeSampleRecord(d) };
          state.samples.push(rec);
          pushUndo("Nova amostra " + (rec.collection || ""), "samples", [{ id: rec.id, before: null }]);
          setTimeout(() => refreshDynamicIsland(), 0);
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
        switchView("acervo");
        renderColl();
        return;
      }
      setCollFilter({ id, rotulo: v.rotulo, scope: "mine" }, { view: "planilha", sub: "mine" });
      switchView("acervo");
      renderColl();
      return;
    }
    const targetSub = v.scope === "ext" ? "ext" : "mine";
    setCollFilter({ id, rotulo: v.rotulo, scope: targetSub }, { view: "planilha", sub: targetSub });
    switchView("acervo");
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
    markDirty(["acervo", "coll"]);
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

  window.addEventListener("phd:quick-capture", e => {
    const detail = e?.detail && typeof e.detail === "object" ? e.detail : null;
    const rawGps = detail?.gps && typeof detail.gps === "object"
      ? detail.gps
      : (detail && (detail.lat != null || detail.lon != null) ? detail : null);
    const gps = rawGps && rawGps.lat != null && rawGps.lon != null
      ? {
          lat: rawGps.lat,
          lon: rawGps.lon,
          gpsAcc: rawGps.gpsAcc ?? rawGps.acc ?? "",
          altitude: rawGps.altitude ?? rawGps.alt ?? "",
        }
      : null;
    setCollSub("mine");
    switchView("acervo");
    renderColl();
    openNewCollectionModal({ forceCampo: true, gps });
  });
}

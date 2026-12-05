/* ================= estado local, mesclagem e relações =================
 * Cada item de cada lista guarda a hora da última alteração em `_u`, e as
 * exclusões ficam em `_deleted` ({ id: hora }) com atribuição opcional de lista
 * em `_delList` ({ id: listName }) para sincronização particionada por lista. */
import {
  LISTS,
  LS_KEY,
  MESES_SECOS,
  PRE_MERGE_BACKUP_KEY,
  PRE_RESTORE_KEY,
  RESTORE_KEY,
  SITE_RAIO_PADRAO,
  TOMBSTONE_TTL,
  USD_BRL_DEFAULT,
} from "./config.js";
import {
  coordPar,
  cultureIncubationInfo,
  diffDaysISO,
  distKm,
  ehHemiptera,
  hojeLocal,
  isCophylogenyReady,
  isFungusGenomeReady,
  isHostGenomeReady,
  normTxt,
  parseISODateUTC,
  uid,
} from "./norm.js";

const storageErrorListeners = new Set();
const saveListeners = new Set();

export function onStorageError(fn) {
  storageErrorListeners.add(fn);
  return () => storageErrorListeners.delete(fn);
}

export function onSave(fn) {
  saveListeners.add(fn);
  return () => saveListeners.delete(fn);
}

export function lsGet(key, fallback = null) {
  try {
    if (typeof localStorage === "undefined") return fallback;
    const v = localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch {
    return fallback;
  }
}

/* Escrita segura no localStorage: não interrompe o app nem a sincronização se a cota encher. */
export function lsSet(key, val) {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(key, val);
    return true;
  } catch (e) {
    // cota apertada: libera o backup antigo da migração e tenta mais uma vez
    try {
      if (key !== PRE_MERGE_BACKUP_KEY && localStorage.getItem(PRE_MERGE_BACKUP_KEY)) {
        localStorage.removeItem(PRE_MERGE_BACKUP_KEY);
        localStorage.setItem(key, val);
        return true;
      }
      if (key === LS_KEY && localStorage.getItem(PRE_RESTORE_KEY)) {
        localStorage.removeItem(PRE_RESTORE_KEY);
        localStorage.setItem(key, val);
        return true;
      }
    } catch {}
    console.warn("Falha ao gravar no armazenamento local (" + key + "):", e);
    if (key === LS_KEY) {
      storageErrorListeners.forEach(fn => { try { fn(e); } catch {} });
    }
    return false;
  }
}

export function seed() {
  /* O app nasce vazio: os dados ficam no backend (atrás do login)
   * e no localStorage de cada dispositivo — nunca neste arquivo público. */
  const s = { _deleted: {}, _delList: {}, _mergeV: 1 };
  LISTS.forEach(k => { s[k] = []; });
  return s;
}

export function normalizeState(s) {
  s = s && typeof s === "object" ? s : seed();
  LISTS.forEach(k => { if (!Array.isArray(s[k])) s[k] = []; });
  if (!s._deleted || typeof s._deleted !== "object" || Array.isArray(s._deleted)) s._deleted = {};
  if (!s._delList || typeof s._delList !== "object" || Array.isArray(s._delList)) s._delList = {};
  Object.keys(s._delList).forEach(id => {
    if (s._deleted[id] === undefined || !LISTS.includes(s._delList[id])) delete s._delList[id];
  });
  return s;
}

export const semCarimbo = item => {
  const { _u, ...resto } = item;
  return JSON.stringify(resto);
};

let lastSaved = new Map(); // id -> { list, content }

export function snapshotSaved(target = state) {
  lastSaved = new Map();
  LISTS.forEach(k => {
    (target[k] || []).forEach(it => {
      if (it && it.id) lastSaved.set(it.id, { list: k, content: semCarimbo(it) });
    });
  });
}

export function mergeStates(a, b) {
  a = normalizeState(a);
  b = normalizeState(b);
  const del = { ...a._deleted };
  const delList = { ...(a._delList || {}) };
  Object.entries(b._deleted).forEach(([id, t]) => {
    if (!(del[id] >= t)) {
      del[id] = t;
      if (b._delList?.[id]) delList[id] = b._delList[id];
    } else if (!delList[id] && b._delList?.[id]) {
      delList[id] = b._delList[id];
    }
  });
  const agora = Date.now();
  Object.keys(del).forEach(id => {
    if (agora - del[id] > TOMBSTONE_TTL) {
      delete del[id];
      delete delList[id];
    }
  });
  const out = { _deleted: del, _delList: delList };
  LISTS.forEach(k => {
    const porId = new Map();
    const ordem = [];
    [a[k], b[k]].forEach(lista => lista.forEach(it => {
      if (!it || !it.id) return;
      const atual = porId.get(it.id);
      if (!atual) { porId.set(it.id, it); ordem.push(it.id); }
      else if ((it._u || 0) > (atual._u || 0)) porId.set(it.id, it);
    }));
    // excluído em algum aparelho e não editado depois disso -> some (e marca de qual lista saiu)
    out[k] = ordem.map(id => porId.get(id)).filter(it => {
      if (del[it.id] >= (it._u || 0)) {
        delList[it.id] = k;
        return false;
      }
      return true;
    });
  });
  // edição feita depois da exclusão "ressuscita" o item: limpa a marca
  LISTS.forEach(k => out[k].forEach(it => {
    if (del[it.id] !== undefined && del[it.id] < (it._u || 0)) {
      delete del[it.id];
      delete delList[it.id];
    }
  }));
  Object.keys(delList).forEach(id => {
    if (del[id] === undefined) delete delList[id];
  });
  out._updatedAt = Math.max(a._updatedAt || 0, b._updatedAt || 0);
  out._mergeV = 1;
  return out;
}

export function sameList(a, b) {
  const la = a || [], lb = b || [];
  if (la.length !== lb.length) return false;
  for (let i = 0; i < la.length; i++) {
    if (JSON.stringify(la[i]) !== JSON.stringify(lb[i])) return false;
  }
  return true;
}

/* Mesmo conteúdo? Compara lista a lista (a ordem das chaves de topo não importa).
 * Evita gravações desnecessárias e redesenhos que fariam a planilha pular. */
export function sameData(x, y) {
  if (!x || !y) return false;
  for (const k of LISTS) {
    if (!sameList(x[k], y[k])) return false;
  }
  const ord = o => JSON.stringify(Object.keys(o || {}).sort().map(k => [k, o[k]]));
  return ord(x._deleted) === ord(y._deleted);
}

export function deletedForList(st, listName) {
  const out = {};
  const del = st?._deleted || {};
  const delList = st?._delList || {};
  Object.entries(del).forEach(([id, ts]) => {
    const owner = delList[id];
    if (owner === listName || (!owner && listName === "settings")) {
      out[id] = ts;
    }
  });
  return out;
}

export function listSignature(items, deleted) {
  const sortedDel = Object.keys(deleted || {}).sort().map(k => [k, deleted[k]]);
  return JSON.stringify({ items: items || [], deleted: sortedDel });
}

export function loadLocal() {
  try {
    const raw = lsGet(LS_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("Falha ao carregar dados salvos:", e);
  }
  const s = seed();
  lsSet(LS_KEY, JSON.stringify(s));
  return s;
}

export let state = normalizeState(loadLocal());

/* Cópia de segurança automática antes da primeira mesclagem por registro. */
(function backupAntesDaMigracao() {
  try {
    if (!lsGet(PRE_MERGE_BACKUP_KEY) && !state._mergeV) {
      lsSet(PRE_MERGE_BACKUP_KEY, JSON.stringify(state));
    }
  } catch { /* sem espaço: segue sem a cópia */ }
})();

/* Base local ainda no formato antigo (antes da mesclagem por registro)? Na primeira
 * sincronização ela segue a regra antiga — vence a base inteira mais recente — para
 * não ressuscitar itens excluídos em outro aparelho antes desta versão existir. */
let LEGACY_LOCAL = !state._mergeV;
state._mergeV = 1;
snapshotSaved(state);

export function isLegacyLocal() { return LEGACY_LOCAL; }
export function consumeLegacyLocal() {
  const was = LEGACY_LOCAL;
  LEGACY_LOCAL = false;
  return was;
}

export function getState() { return state; }

export function setState(next, { persist = true, snapshot = true } = {}) {
  state = normalizeState(next);
  state._mergeV = 1;
  LEGACY_LOCAL = false;
  if (persist) saveLocal();
  if (snapshot) snapshotSaved(state);
  return state;
}

export function saveLocal() {
  return lsSet(LS_KEY, JSON.stringify(state));
}

export function stampChanges() {
  const agora = Date.now();
  const vistos = new Set();
  const changedLists = new Set();
  LISTS.forEach(k => state[k].forEach(it => {
    if (!it || !it.id) return;
    vistos.add(it.id);
    const c = semCarimbo(it);
    const prev = lastSaved.get(it.id);
    if (!prev || prev.content !== c || prev.list !== k) {
      it._u = agora;
      delete state._deleted[it.id];
      delete state._delList[it.id];
      lastSaved.set(it.id, { list: k, content: c });
      changedLists.add(k);
    }
  }));
  lastSaved.forEach((meta, id) => {
    if (!vistos.has(id)) {
      state._deleted[id] = agora;
      state._delList[id] = meta.list;
      lastSaved.delete(id);
      changedLists.add(meta.list);
    }
  });
  return changedLists;
}

export function save(opts = {}) {
  const changed = stampChanges();
  if (opts && opts.dirtyLists) {
    const extra = Array.isArray(opts.dirtyLists) ? opts.dirtyLists : [opts.dirtyLists];
    extra.forEach(k => { if (LISTS.includes(k)) changed.add(k); });
  }
  state._updatedAt = Date.now();
  saveLocal();
  const dirtyListArr = [...changed];
  saveListeners.forEach(fn => {
    try {
      fn({ dirtyLists: dirtyListArr, views: opts?.views, skipSync: !!opts?.skipSync });
    } catch {}
  });
  return dirtyListArr;
}

/* Restauração pendente: persistida em localStorage para não se perder offline/recarregando
 * antes que a nuvem confirme o recebimento. */
let restauracaoPendente = (() => {
  try {
    const raw = JSON.parse(lsGet(RESTORE_KEY) || "null");
    if (raw && Array.isArray(raw.ids) && typeof raw.em === "number") {
      return { ids: new Set(raw.ids), em: raw.em };
    }
  } catch {}
  return null;
})();

function salvarRestauracaoPendente() {
  if (!restauracaoPendente) {
    try { if (typeof localStorage !== "undefined") localStorage.removeItem(RESTORE_KEY); } catch {}
    return;
  }
  lsSet(RESTORE_KEY, JSON.stringify({ ids: [...restauracaoPendente.ids], em: restauracaoPendente.em }));
}

export function getRestauracaoPendente() { return restauracaoPendente; }
export function isRestorePending() { return !!restauracaoPendente; }

export function limparRestauracaoPendente() {
  if (!restauracaoPendente) return;
  restauracaoPendente = null;
  try { if (typeof localStorage !== "undefined") localStorage.removeItem(RESTORE_KEY); } catch {}
}

/* Substitui o estado inteiro (ex.: restaurar backup) mantendo as marcas coerentes. */
export function replaceState(novo) {
  state = normalizeState(novo);
  state._mergeV = 1;
  LISTS.forEach(k => state[k].forEach(it => {
    if (it && typeof it === "object" && !it.id) it.id = uid();
  }));
  stampChanges(); // o que sumiu em relação ao que havia vira exclusão
  // restaurar backup = o backup vence: todos os itens ganham carimbo de agora
  const agora = Date.now();
  LISTS.forEach(k => state[k].forEach(it => {
    if (it && it.id) {
      it._u = agora;
      delete state._deleted[it.id];
      delete state._delList[it.id];
    }
  }));
  // na próxima sincronização, o que estiver na nuvem e não no backup também sai
  restauracaoPendente = { ids: new Set(LISTS.flatMap(k => state[k].map(it => it.id))), em: agora };
  salvarRestauracaoPendente();
  save({ dirtyLists: [...LISTS] });
}

export function aplicarRestauracao(remote) {
  if (!restauracaoPendente || !remote) return;
  const { ids, em } = restauracaoPendente;
  LISTS.forEach(k => (remote[k] || []).forEach(it => {
    // só remove o que já existia antes da restauração (edições feitas depois continuam valendo)
    if (it && it.id && !ids.has(it.id) && (it._u || 0) <= em) {
      state._deleted[it.id] = em;
      state._delList[it.id] = k;
    }
  }));
  saveLocal();
}

/* ================= configurações sincronizadas (`state.settings`) ================= */

export function getSetting(key, fallback = undefined) {
  const entry = (state.settings || []).find(s => s && s.id === key);
  return entry && entry.value !== undefined ? entry.value : fallback;
}

export function setSetting(key, value, opts = {}) {
  if (!Array.isArray(state.settings)) state.settings = [];
  const entry = state.settings.find(s => s && s.id === key);
  if (entry) entry.value = value;
  else state.settings.push({ id: key, value });
  save({ ...opts, dirtyLists: ["settings"] });
  return value;
}

export function getUsdBrl() {
  const raw = Number(getSetting("usdBrl", USD_BRL_DEFAULT));
  return Number.isFinite(raw) && raw > 0 ? raw : USD_BRL_DEFAULT;
}

/* ================= helpers relacionais compartilhados ================= */

export const mapaAprendido = host => state.hostMap.find(m => m.id === "h:" + normTxt(host))?.group || "";

/* Q14: hospedeiro já aprovado antes preenche o grupo sozinho (se estiver vazio). */
export function preencherGrupoAprendido(rec) {
  if (!rec.host || String(rec.hostGroup ?? "").trim()) return false;
  const g = mapaAprendido(rec.host);
  if (g) { rec.hostGroup = g; return true; }
  return false;
}

export function siteById(id) {
  if (!id) return null;
  return state.sites.find(s => s && s.id === id) || null;
}

export const siteTermos = s => [s.name, ...String(s.aliases || "").split(",")].map(normTxt).filter(t => t.length >= 2);

/* A que localidade esta coleta pertence? Manual (siteId ou nome legado) vence coordenada, que vence texto. */
export function siteDe(c) {
  if (!c) return null;
  if (c.siteId) {
    const s = siteById(c.siteId);
    if (s) return { s, modo: "manual" };
  }
  if (c.site) {
    const s = state.sites.find(x => normTxt(x.name) === normTxt(c.site));
    if (s) return { s, modo: "manual" };
  }
  const pc = coordPar(c.lat, c.lon);
  if (pc) {
    let melhor = null;
    state.sites.forEach(s => {
      const ps = coordPar(s.lat, s.lon);
      if (!ps) return;
      const d = distKm(pc[0], pc[1], ps[0], ps[1]);
      if (d <= (+s.radius || SITE_RAIO_PADRAO) && (!melhor || d < melhor.d)) melhor = { s, d };
    });
    return melhor ? { s: melhor.s, modo: "coordenada" } : null;
  }
  const loc = " " + normTxt(c.locality) + " ";
  if (loc.trim()) {
    for (const s of state.sites) {
      if (siteTermos(s).some(t => loc.includes(" " + t + " "))) return { s, modo: "texto" };
    }
  }
  return null;
}

/* Ponto de cada coleta no mapa: a própria coordenada, ou o centro da localidade. */
export function pontoDaColeta(c) {
  const pc = coordPar(c.lat, c.lon);
  if (pc) return { lat: pc[0], lon: pc[1], proprio: true };
  const v = siteDe(c);
  const ps = v && coordPar(v.s.lat, v.s.lon);
  return ps ? { lat: ps[0], lon: ps[1], proprio: false } : null;
}

export const viagemEncerrada = t => t.status === "cancelada" || t.status === "concluida";

export function sitesDaViagem(t) {
  const validos = id => state.sites.some(s => s.id === id);
  // vínculo definido no formulário vale como está (inclusive vazio = nenhuma localidade)
  if (t.siteIdsManual || (Array.isArray(t.siteIds) && t.siteIds.some(validos))) {
    return { ids: (t.siteIds || []).filter(validos), sugerido: false };
  }
  const txt = " " + normTxt(`${t.location || ""} ${t.title || ""}`) + " ";
  return {
    ids: state.sites.filter(s => siteTermos(s).some(k => txt.includes(" " + k + " "))).map(s => s.id),
    sugerido: true,
  };
}

/* Próxima viagem de campo (não encerrada, sem data ou com data a partir de hoje). */
export function proximaViagem(siteId) {
  const hoje = hojeLocal();
  return state.trips
    .filter(t => t.type === "campo" && !viagemEncerrada(t) && (!t.start || t.start >= hoje) && sitesDaViagem(t).ids.includes(siteId))
    .sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999"))[0] || null;
}

const VALID_SITE_STAGES = new Set(["candidato", "mapeando", "licenca_pedida", "acesso_aberto", "agendada", "amostrada"]);
export const PLANNED_SITE_STAGES = new Set(["licenca_pedida", "acesso_aberto", "agendada"]);

export function sitePlanejado(s) {
  if (!s) return false;
  if (proximaViagem(s.id)) return true;
  if (s.stage && VALID_SITE_STAGES.has(s.stage)) return PLANNED_SITE_STAGES.has(s.stage);
  return s.plan === "planejada";
}

export const siteVisitadoPorViagem = s => state.trips.some(
  t => t.type === "campo" && t.status === "concluida" && sitesDaViagem(t).ids.includes(s.id)
);

export function avisoEstacao(t) {
  if (t.type !== "campo" || !t.start) return "";
  const m1 = +t.start.slice(5, 7), m2 = t.end ? +t.end.slice(5, 7) : m1;
  const meses = [];
  for (let m = m1, i = 0; i < 12; m = m % 12 + 1, i++) { meses.push(m); if (m === m2) break; }
  const secos = meses.filter(m => MESES_SECOS.includes(m)).length;
  if (!secos) return "";
  return secos === meses.length ? "fora da estação chuvosa (nov–jun)" : "parte fora da estação chuvosa (nov–jun)";
}

export function permitsForSite(siteOrId, { includeUmbrella = true } = {}) {
  const site = typeof siteOrId === "string" ? siteById(siteOrId) : siteOrId;
  if (!site) return [];
  const isBrazil = site.jurisdiction !== "exterior";
  return (state.permits || []).filter(p => {
    if (!p) return false;
    if (site.id && Array.isArray(p.siteIds) && p.siteIds.includes(site.id)) return true;
    if (site.templateKey && Array.isArray(p.siteTemplateKeys) && p.siteTemplateKeys.includes(site.templateKey)) return true;
    if (includeUmbrella && isBrazil && p.allBrazil === true) return true;
    return false;
  });
}

export function permitsForTrip(tripOrId, { includeUmbrella = true } = {}) {
  const trip = typeof tripOrId === "string" ? (state.trips || []).find(t => t && t.id === tripOrId) : tripOrId;
  if (!trip) return [];
  const seen = new Set();
  const out = [];
  const add = p => {
    if (p && p.id && !seen.has(p.id)) { seen.add(p.id); out.push(p); }
  };
  (state.permits || []).forEach(p => {
    if (!p) return;
    if (Array.isArray(trip.permitIds) && trip.permitIds.includes(p.id)) add(p);
    else if (Array.isArray(p.tripIds) && p.tripIds.includes(trip.id)) add(p);
  });
  sitesDaViagem(trip).ids.forEach(sid => {
    permitsForSite(sid, { includeUmbrella }).forEach(add);
  });
  return out;
}

export function expensesForTrip(tripOrId) {
  const tripId = typeof tripOrId === "string" ? tripOrId : tripOrId?.id;
  if (!tripId) return [];
  return (state.expenses || []).filter(e => e && e.tripId === tripId);
}

export function expensesForBucket(bucket, { grantId } = {}) {
  if (!bucket) return [];
  return (state.expenses || []).filter(e => e && e.bucket === bucket && (!grantId || e.grantId === grantId));
}

export function effectiveSiteStage(siteOrId, { hemiOnly = false } = {}) {
  const site = typeof siteOrId === "string" ? siteById(siteOrId) : siteOrId;
  if (!site) return "mapeando";
  const hasCollections = (state.collections || []).some(c => (!hemiOnly || ehHemiptera(c)) && siteDe(c)?.s.id === site.id);
  if (hasCollections || siteVisitadoPorViagem(site)) return "amostrada";
  if (proximaViagem(site.id)) return "agendada";

  const siteSpecificPermits = permitsForSite(site, { includeUmbrella: false });
  const today = hojeLocal();
  const hasApprovedPermit = siteSpecificPermits.some(p => {
    if (p.status !== "aprovada") return false;
    if (p.validTo && String(p.validTo).slice(0, 10) < today) return false;
    return true;
  });
  const hasPendingPermit = siteSpecificPermits.some(p => p.status === "solicitada" || p.status === "renovacao");

  if (site.stage && VALID_SITE_STAGES.has(site.stage)) {
    if (site.stage === "mapeando") {
      if (hasApprovedPermit) return "acesso_aberto";
      if (hasPendingPermit) return "licenca_pedida";
    }
    return site.stage;
  }

  if (hasApprovedPermit) return "acesso_aberto";
  if (hasPendingPermit) return "licenca_pedida";
  if (site.plan === "planejada") return "licenca_pedida";
  return "mapeando";
}

/* ================= helpers relacionais de culturas, cofilogenia e empréstimos (Fase 2) ================= */

export function collectionById(collId) {
  if (!collId) return null;
  return (state.collections || []).find(c => c && c.id === collId) || null;
}

export function culturesForCollection(collOrId) {
  const collId = typeof collOrId === "string" ? collOrId : collOrId?.id;
  if (!collId) return [];
  return (state.cultures || []).filter(c => c && c.collectionId === collId);
}

export function cophylogenyStats(onlyHemiptera = true) {
  const C = onlyHemiptera
    ? (state.collections || []).filter(c => c && ehHemiptera(c))
    : (state.collections || []).filter(Boolean);

  const scopedCultures = (state.cultures || []).filter(cu => {
    if (!cu) return false;
    if (!onlyHemiptera) return true;
    if (cu.collectionId) {
      const parent = collectionById(cu.collectionId);
      if (parent) return ehHemiptera(parent);
    }
    if (cu.hostGroup) return ehHemiptera(cu);
    return !cu.collectionId;
  });

  const fungusDna = C.filter(c => c.dna === "extraído").length;
  const fungusGenome = C.filter(isFungusGenomeReady).length;
  const hostDna = C.filter(c => c.hostDna === "extraído").length;
  const hostGenome = C.filter(isHostGenomeReady).length;
  const pairedReady = C.filter(isCophylogenyReady).length;

  const validatedCultures = scopedCultures.filter(
    cu => cu.matchesSource === "confirmado" || cu.validation === "confirmado",
  ).length;

  const inpaCodes = new Set();
  const collWithDepositedCult = new Set();
  let inpaFungos = 0;
  scopedCultures.forEach(cu => {
    const code = String(cu.inpaFungosCode || "").trim();
    if (code || cu.phase === "Depositada") {
      if (code) {
        const norm = normTxt(code);
        if (inpaCodes.has(norm)) return;
        inpaCodes.add(norm);
      }
      inpaFungos++;
      if (cu.collectionId) collWithDepositedCult.add(cu.collectionId);
    }
  });
  C.forEach(c => {
    const code = String(c.cultureCode || "").trim();
    if (!code) return;
    const norm = normTxt(code);
    if (inpaCodes.has(norm)) return;
    if (collWithDepositedCult.has(c.id)) return;
    inpaCodes.add(norm);
    inpaFungos++;
  });

  const publicSeqs = C.filter(
    c => Boolean(String(c.genbank || "").trim())
      || Boolean(String(c.hostGenbank || "").trim())
      || String(c.genome || "").trim() === "GenBank",
  ).length;

  const depositedVouchers = C.filter(c => Boolean(String(c.voucher || "").trim())).length;

  return {
    total: C.length,
    fungusDna,
    fungusGenome,
    hostDna,
    hostGenome,
    pairedReady,
    validatedCultures,
    inpaFungos,
    publicSeqs,
    depositedVouchers,
  };
}

export function dueCultures(todayISO = hojeLocal()) {
  const out = [];
  (state.cultures || []).forEach(c => {
    if (!c) return;
    const info = cultureIncubationInfo(c, todayISO);
    const needsAction = (info.isActive && (info.isDue || info.isOverdue || info.isWeek12Prompt))
      || (info.subcultureDaysLeft !== null && info.subcultureDaysLeft <= 14);
    if (needsAction) {
      out.push({ ...c, info });
    }
  });
  const urgency = item => {
    const i = item.info;
    if (i.isOverdue) return 0;
    if (i.subcultureDaysLeft !== null && i.subcultureDaysLeft < 0) return 1;
    if (i.isWeek12Prompt) return 2;
    if (i.isDue) return 3;
    return 4;
  };
  out.sort((a, b) => {
    const ua = urgency(a);
    const ub = urgency(b);
    if (ua !== ub) return ua - ub;
    if (ua === 1 || ua === 4) {
      return (a.info.subcultureDaysLeft ?? 9999) - (b.info.subcultureDaysLeft ?? 9999);
    }
    return (b.info.daysSinceCheck ?? -1) - (a.info.daysSinceCheck ?? -1);
  });
  return out;
}

export function dueHerbariumLoans(withinDays = 30, todayISO = hojeLocal()) {
  const refISO = parseISODateUTC(todayISO) !== null ? String(todayISO).trim().slice(0, 10) : hojeLocal();
  const limit = Number.isFinite(Number(withinDays)) ? Number(withinDays) : 30;
  const out = [];
  (state.samples || []).forEach(s => {
    if (!s) return;
    if (s.loanReturned === true || s.loanReturned === "sim") return;
    const daysLeft = diffDaysISO(refISO, s.loanReturnDate);
    if (daysLeft === null || daysLeft > limit) return;
    out.push({ ...s, daysLeft, isOverdue: daysLeft < 0 });
  });
  out.sort((a, b) => a.daysLeft - b.daysLeft);
  return out;
}

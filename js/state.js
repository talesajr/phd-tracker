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
import {
  courseCreditStats,
  dueCourseTasks,
  dueMeetingActions,
  mergeAcademicProfile,
} from "../data/academic-helpers.js";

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
  if (!item || typeof item !== "object" || !("_u" in item)) return JSON.stringify(item);
  try {
    const u = item._u;
    item._u = undefined;
    try {
      return JSON.stringify(item);
    } finally {
      item._u = u;
    }
  } catch {
    const { _u, ...resto } = item;
    return JSON.stringify(resto);
  }
};

let lastSavedByList = new Map(); // listName -> Map<id, content>
let stateRevision = 1;

function ensureSavedMap(listName) {
  let m = lastSavedByList.get(listName);
  if (!m) {
    m = new Map();
    lastSavedByList.set(listName, m);
  }
  return m;
}

export function getStateRevision() {
  return stateRevision;
}

export function snapshotSaved(target = state) {
  lastSavedByList = new Map();
  LISTS.forEach(k => {
    const m = new Map();
    (target[k] || []).forEach(it => {
      if (it && it.id) m.set(it.id, semCarimbo(it));
    });
    lastSavedByList.set(k, m);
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

let persistTimer = null;
let persistPending = false;
let lastPersistAt = 0;
const PERSIST_DEBOUNCE_MS = 180;

const hasRealBrowserLifecycle = () =>
  typeof window !== "undefined"
  && typeof window.addEventListener === "function"
  && typeof document !== "undefined"
  && typeof document.visibilityState === "string";

export function flushSaveLocal() {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  persistPending = false;
  lastPersistAt = Date.now();
  return lsSet(LS_KEY, JSON.stringify(state));
}

export function saveLocal() {
  return flushSaveLocal();
}

function scheduleSaveLocal(defer = false) {
  if (!hasRealBrowserLifecycle()) {
    return flushSaveLocal();
  }
  const now = Date.now();
  if (!defer && !persistPending && (now - lastPersistAt) >= PERSIST_DEBOUNCE_MS) {
    return flushSaveLocal();
  }
  persistPending = true;
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    if (persistPending) flushSaveLocal();
  }, PERSIST_DEBOUNCE_MS);
  if (persistTimer && typeof persistTimer.unref === "function") persistTimer.unref();
  return true;
}

if (hasRealBrowserLifecycle()) {
  const flushIfPending = () => { if (persistPending) flushSaveLocal(); };
  window.addEventListener("pagehide", flushIfPending);
  window.addEventListener("beforeunload", flushIfPending);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushIfPending();
  });
}

export function setState(next, { persist = true, snapshot = true } = {}) {
  state = normalizeState(next);
  state._mergeV = 1;
  LEGACY_LOCAL = false;
  stateRevision++;
  if (persist) saveLocal();
  if (snapshot) snapshotSaved(state);
  return state;
}

export function stampChanges(opts) {
  const agora = Date.now();
  const changedLists = new Set();

  let targetLists = LISTS;
  if (opts && opts.lists) {
    const raw = Array.isArray(opts.lists) || opts.lists instanceof Set ? [...opts.lists] : [opts.lists];
    const filtered = [...new Set(raw)].filter(k => LISTS.includes(k));
    if (filtered.length) targetLists = filtered;
  }

  // Caminho rápido O(1) para edição pontual (ex.: uma célula na Planilha)
  if (targetLists.length === 1 && opts && Array.isArray(opts.ids) && opts.ids.length > 0) {
    const k = targetLists[0];
    const listMap = ensureSavedMap(k);
    for (const id of opts.ids) {
      if (!id) continue;
      const it = lookupItemById(k, id);
      if (it) {
        const c = semCarimbo(it);
        if (listMap.get(id) !== c) {
          it._u = agora;
          delete state._deleted[id];
          delete state._delList[id];
          listMap.set(id, c);
          changedLists.add(k);
        }
      } else if (listMap.has(id)) {
        state._deleted[id] = agora;
        state._delList[id] = k;
        listMap.delete(id);
        changedLists.add(k);
      }
    }
    return changedLists;
  }

  const allVistos = targetLists === LISTS ? new Set() : null;
  const listVistos = new Map();

  for (const k of targetLists) {
    const listMap = ensureSavedMap(k);
    const vistos = new Set();
    listVistos.set(k, vistos);
    const arr = state[k] || [];
    for (let i = 0; i < arr.length; i++) {
      const it = arr[i];
      if (!it || !it.id) continue;
      vistos.add(it.id);
      if (allVistos) allVistos.add(it.id);
      const c = semCarimbo(it);
      if (listMap.get(it.id) !== c) {
        it._u = agora;
        delete state._deleted[it.id];
        delete state._delList[it.id];
        listMap.set(it.id, c);
        changedLists.add(k);
      }
    }
  }

  for (const k of targetLists) {
    const listMap = ensureSavedMap(k);
    const vistos = allVistos || listVistos.get(k);
    listMap.forEach((_, id) => {
      if (!vistos.has(id)) {
        state._deleted[id] = agora;
        state._delList[id] = k;
        listMap.delete(id);
        changedLists.add(k);
      } else if (allVistos && !listVistos.get(k).has(id)) {
        // item movido para outra lista: remove da lista antiga sem criar tombstone
        listMap.delete(id);
        changedLists.add(k);
      }
    });
  }

  return changedLists;
}

export function save(opts = {}) {
  const requestedLists = opts && opts.dirtyLists
    ? (Array.isArray(opts.dirtyLists) ? opts.dirtyLists : [opts.dirtyLists]).filter(k => LISTS.includes(k))
    : null;
  const changed = stampChanges(
    requestedLists && requestedLists.length
      ? { lists: requestedLists, ids: opts.dirtyIds }
      : undefined,
  );
  if (requestedLists) {
    requestedLists.forEach(k => changed.add(k));
  }
  state._updatedAt = Date.now();
  stateRevision++;
  scheduleSaveLocal(!!opts?.deferPersist);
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
  stateRevision++;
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
  saveLocal();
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

/* ================= índices O(1) auto-validados e helpers relacionais ================= */

const idIndexCache = new Map(); // listName -> { arr, len, rev, map: Map<id, { item, idx }> }

function rebuildIdIndex(listName, arr) {
  const map = new Map();
  for (let i = 0; i < arr.length; i++) {
    const it = arr[i];
    if (it && it.id && !map.has(it.id)) {
      map.set(it.id, { item: it, idx: i });
    }
  }
  const entry = { arr, len: arr.length, rev: stateRevision, map };
  idIndexCache.set(listName, entry);
  return entry;
}

function lookupItemById(listName, id) {
  if (!id) return null;
  const arr = state[listName];
  if (!Array.isArray(arr) || !arr.length) return null;
  let cache = idIndexCache.get(listName);
  if (!cache || cache.arr !== arr || cache.len !== arr.length) {
    cache = rebuildIdIndex(listName, arr);
  }
  const hit = cache.map.get(id);
  if (hit) {
    if (arr[hit.idx] === hit.item && hit.item.id === id) return hit.item;
    cache = rebuildIdIndex(listName, arr);
    return cache.map.get(id)?.item || null;
  }
  if (cache.rev !== stateRevision) {
    cache = rebuildIdIndex(listName, arr);
    return cache.map.get(id)?.item || null;
  }
  return null;
}

const siteMetaCache = new WeakMap();

function getSiteMeta(s) {
  let m = siteMetaCache.get(s);
  if (
    m
    && m.name === s.name
    && m.aliases === s.aliases
    && m.lat === s.lat
    && m.lon === s.lon
    && m.radius === s.radius
  ) {
    return m;
  }
  const termos = [s.name, ...String(s.aliases || "").split(",")].map(normTxt).filter(t => t.length >= 2);
  m = {
    name: s.name,
    aliases: s.aliases,
    lat: s.lat,
    lon: s.lon,
    radius: s.radius,
    normName: normTxt(s.name),
    coords: coordPar(s.lat, s.lon),
    radKm: +s.radius || SITE_RAIO_PADRAO,
    termos,
    paddedTermos: termos.map(t => " " + t + " "),
  };
  siteMetaCache.set(s, m);
  return m;
}

let siteNameCache = { arr: null, len: -1, rev: -1, map: new Map() };

function rebuildSiteNameIndex(arr) {
  const map = new Map();
  for (let i = 0; i < arr.length; i++) {
    const s = arr[i];
    if (!s) continue;
    const norm = getSiteMeta(s).normName;
    if (norm && !map.has(norm)) map.set(norm, s);
  }
  siteNameCache = { arr, len: arr.length, rev: stateRevision, map };
  return siteNameCache;
}

export function siteByName(name) {
  const norm = normTxt(name);
  if (!norm) return null;
  const arr = state.sites;
  if (!Array.isArray(arr) || !arr.length) return null;
  if (siteNameCache.arr !== arr || siteNameCache.len !== arr.length || siteNameCache.rev !== stateRevision) {
    rebuildSiteNameIndex(arr);
  }
  const hit = siteNameCache.map.get(norm);
  if (hit && getSiteMeta(hit).normName === norm) return hit;
  // fallback caso o nome de um sítio tenha mudado in-place sem bump de stateRevision
  rebuildSiteNameIndex(arr);
  return siteNameCache.map.get(norm) || null;
}

export const mapaAprendido = host => {
  if (!host) return "";
  return lookupItemById("hostMap", "h:" + normTxt(host))?.group || "";
};

/* Q14: hospedeiro já aprovado antes preenche o grupo sozinho (se estiver vazio). */
export function preencherGrupoAprendido(rec) {
  if (!rec.host || String(rec.hostGroup ?? "").trim()) return false;
  const g = mapaAprendido(rec.host);
  if (g) { rec.hostGroup = g; return true; }
  return false;
}

export function siteById(id) {
  return lookupItemById("sites", id);
}

export const siteTermos = s => (s ? getSiteMeta(s).termos : []);

const siteDeCache = new WeakMap();

/* A que localidade esta coleta pertence? Manual (siteId ou nome legado) vence coordenada, que vence texto. */
export function siteDe(c) {
  if (!c) return null;
  const sites = state.sites || [];
  const cached = siteDeCache.get(c);
  if (
    cached
    && cached.sitesArr === sites
    && cached.sitesLen === sites.length
    && cached.rev === stateRevision
    && cached.siteId === c.siteId
    && cached.site === c.site
    && cached.lat === c.lat
    && cached.lon === c.lon
    && cached.locality === c.locality
  ) {
    return cached.res;
  }

  let res = null;
  if (c.siteId) {
    const s = siteById(c.siteId);
    if (s) res = { s, modo: "manual" };
  }
  if (!res && c.site) {
    const s = siteByName(c.site);
    if (s) res = { s, modo: "manual" };
  }
  if (!res) {
    const pc = coordPar(c.lat, c.lon);
    if (pc) {
      let melhor = null;
      for (let i = 0; i < sites.length; i++) {
        const s = sites[i];
        if (!s) continue;
        const meta = getSiteMeta(s);
        const ps = meta.coords;
        if (!ps) continue;
        const d = distKm(pc[0], pc[1], ps[0], ps[1]);
        if (d <= meta.radKm && (!melhor || d < melhor.d)) melhor = { s, d };
      }
      if (melhor) res = { s: melhor.s, modo: "coordenada" };
    } else if (c.locality) {
      const locNorm = normTxt(c.locality);
      if (locNorm) {
        const loc = " " + locNorm + " ";
        outer: for (let i = 0; i < sites.length; i++) {
          const s = sites[i];
          if (!s) continue;
          const pt = getSiteMeta(s).paddedTermos;
          for (let j = 0; j < pt.length; j++) {
            if (loc.includes(pt[j])) {
              res = { s, modo: "texto" };
              break outer;
            }
          }
        }
      }
    }
  }

  siteDeCache.set(c, {
    sitesArr: sites,
    sitesLen: sites.length,
    rev: stateRevision,
    siteId: c.siteId,
    site: c.site,
    lat: c.lat,
    lon: c.lon,
    locality: c.locality,
    res,
  });
  return res;
}

/* Ponto de cada coleta no mapa: a própria coordenada, ou o centro da localidade. */
export function pontoDaColeta(c) {
  const pc = coordPar(c.lat, c.lon);
  if (pc) return { lat: pc[0], lon: pc[1], proprio: true };
  const v = siteDe(c);
  const ps = v && getSiteMeta(v.s).coords;
  return ps ? { lat: ps[0], lon: ps[1], proprio: false } : null;
}

export const viagemEncerrada = t => t.status === "cancelada" || t.status === "concluida";

export function sitesDaViagem(t) {
  const validos = id => Boolean(siteById(id));
  // vínculo definido no formulário vale como está (inclusive vazio = nenhuma localidade)
  if (t.siteIdsManual || (Array.isArray(t.siteIds) && t.siteIds.some(validos))) {
    return { ids: (t.siteIds || []).filter(validos), sugerido: false };
  }
  const txt = " " + normTxt(`${t.location || ""} ${t.title || ""}`) + " ";
  const ids = [];
  const sites = state.sites || [];
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (!s) continue;
    const pt = getSiteMeta(s).paddedTermos;
    for (let j = 0; j < pt.length; j++) {
      if (txt.includes(pt[j])) { ids.push(s.id); break; }
    }
  }
  return { ids, sugerido: true };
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
  const trip = typeof tripOrId === "string" ? lookupItemById("trips", tripOrId) : tripOrId;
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

let sampledSitesCache = { colls: null, collsLen: -1, sites: null, sitesLen: -1, rev: -1, all: new Set(), hemi: new Set() };

function getSampledSiteIds(hemiOnly) {
  const colls = state.collections || [];
  const sites = state.sites || [];
  if (
    sampledSitesCache.colls !== colls
    || sampledSitesCache.collsLen !== colls.length
    || sampledSitesCache.sites !== sites
    || sampledSitesCache.sitesLen !== sites.length
    || sampledSitesCache.rev !== stateRevision
  ) {
    const all = new Set();
    const hemi = new Set();
    for (let i = 0; i < colls.length; i++) {
      const c = colls[i];
      if (!c) continue;
      const v = siteDe(c);
      if (v) {
        all.add(v.s.id);
        if (ehHemiptera(c)) hemi.add(v.s.id);
      }
    }
    sampledSitesCache = { colls, collsLen: colls.length, sites, sitesLen: sites.length, rev: stateRevision, all, hemi };
  }
  return hemiOnly ? sampledSitesCache.hemi : sampledSitesCache.all;
}

export function effectiveSiteStage(siteOrId, { hemiOnly = false } = {}) {
  const site = typeof siteOrId === "string" ? siteById(siteOrId) : siteOrId;
  if (!site) return "mapeando";
  const hasCollections = getSampledSiteIds(hemiOnly).has(site.id);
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
  return lookupItemById("collections", collId);
}

let culturesByCollCache = { arr: null, len: -1, rev: -1, map: new Map() };

function getCulturesByCollMap() {
  const arr = state.cultures || [];
  if (culturesByCollCache.arr !== arr || culturesByCollCache.len !== arr.length || culturesByCollCache.rev !== stateRevision) {
    const map = new Map();
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i];
      if (!c || !c.collectionId) continue;
      let bucket = map.get(c.collectionId);
      if (!bucket) { bucket = []; map.set(c.collectionId, bucket); }
      bucket.push(c);
    }
    culturesByCollCache = { arr, len: arr.length, rev: stateRevision, map };
  }
  return culturesByCollCache.map;
}

export function culturesForCollection(collOrId) {
  const collId = typeof collOrId === "string" ? collOrId : collOrId?.id;
  if (!collId) return [];
  const list = getCulturesByCollMap().get(collId);
  return list ? list.slice() : [];
}

export function cophylogenyStats(onlyHemiptera = true) {
  const allColls = state.collections || [];
  const C = [];
  let fungusDna = 0;
  let fungusGenome = 0;
  let hostDna = 0;
  let hostGenome = 0;
  let pairedReady = 0;
  let publicSeqs = 0;
  let depositedVouchers = 0;

  for (let i = 0; i < allColls.length; i++) {
    const c = allColls[i];
    if (!c) continue;
    if (onlyHemiptera && !ehHemiptera(c)) continue;
    C.push(c);
    if (c.dna === "extraído") fungusDna++;
    if (isFungusGenomeReady(c)) fungusGenome++;
    if (c.hostDna === "extraído") hostDna++;
    if (isHostGenomeReady(c)) hostGenome++;
    if (isCophylogenyReady(c)) pairedReady++;
    if (
      Boolean(String(c.genbank || "").trim())
      || Boolean(String(c.hostGenbank || "").trim())
      || String(c.genome || "").trim() === "GenBank"
    ) {
      publicSeqs++;
    }
    if (Boolean(String(c.voucher || "").trim())) depositedVouchers++;
  }

  let validatedCultures = 0;
  const inpaCodes = new Set();
  const collWithDepositedCult = new Set();
  let inpaFungos = 0;
  const cults = state.cultures || [];
  for (let i = 0; i < cults.length; i++) {
    const cu = cults[i];
    if (!cu) continue;
    if (onlyHemiptera) {
      let inScope = !cu.collectionId;
      if (cu.collectionId) {
        const parent = collectionById(cu.collectionId);
        if (parent) inScope = ehHemiptera(parent);
        else if (cu.hostGroup) inScope = ehHemiptera(cu);
      } else if (cu.hostGroup) {
        inScope = ehHemiptera(cu);
      }
      if (!inScope) continue;
    }
    if (cu.matchesSource === "confirmado" || cu.validation === "confirmado") validatedCultures++;
    const code = String(cu.inpaFungosCode || "").trim();
    if (code || cu.phase === "Depositada") {
      if (code) {
        const norm = normTxt(code);
        if (inpaCodes.has(norm)) continue;
        inpaCodes.add(norm);
      }
      inpaFungos++;
      if (cu.collectionId) collWithDepositedCult.add(cu.collectionId);
    }
  }

  for (let i = 0; i < C.length; i++) {
    const c = C[i];
    const code = String(c.cultureCode || "").trim();
    if (!code) continue;
    const norm = normTxt(code);
    if (inpaCodes.has(norm)) continue;
    if (collWithDepositedCult.has(c.id)) continue;
    inpaCodes.add(norm);
    inpaFungos++;
  }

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

/* ================= helpers acadêmicos: perfil 36 cr., disciplinas e orientação (Approach D) ================= */

export function courseById(courseId) {
  return lookupItemById("courses", courseId);
}

export function meetingById(meetingId) {
  return lookupItemById("meetings", meetingId);
}

export function getAcademicProfile() {
  return mergeAcademicProfile(getSetting("academicProfile", null));
}

export function saveAcademicProfile(profile, opts = {}) {
  const merged = mergeAcademicProfile(profile);
  setSetting("academicProfile", merged, opts);
  return merged;
}

export function academicStats() {
  return courseCreditStats(state.courses || [], getAcademicProfile());
}

export function dueCourseTasksState(withinDays = 14, todayISO = hojeLocal()) {
  return dueCourseTasks(state.courses || [], withinDays, todayISO);
}

export function dueMeetingActionsState(withinDays = 14, todayISO = hojeLocal()) {
  return dueMeetingActions(state.meetings || [], withinDays, todayISO);
}

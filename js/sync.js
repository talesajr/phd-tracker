/* ================= autenticação e sincronização em nuvem =================
 * Firestore particionado por lista em /app_state/{uid}/lists/{listName}:
 * - cada subdocumento guarda { data: stringValue(JSON.stringify({ items, deleted, updatedAt })) }
 * - delta sync: só envia as listas modificadas
 * - migração automática do documento legado /app_state/{uid} quando a subcoleção está vazia
 * - fallback transparente para /app_state/{uid} se as regras antigas retornarem 403 PERMISSION_DENIED
 * Também mantém o caminho legado do Supabase compilando caso configurado. */
import {
  API_ON,
  BACKEND,
  DOC_LIMIT_BYTES,
  FIREBASE,
  LAST_SYNC_KEY,
  LISTS,
  SUPABASE,
  TOKEN_KEY,
} from "./config.js";
import { utf8Bytes } from "./norm.js";
import {
  aplicarRestauracao,
  consumeLegacyLocal,
  deletedForList,
  getState,
  isLegacyLocal,
  isRestorePending,
  limparRestauracaoPendente,
  listSignature,
  lsGet,
  lsSet,
  mergeStates,
  normalizeState,
  onSave,
  onStorageError,
  sameData,
  seed,
  setState,
} from "./state.js";
import {
  $,
  confirmDialog,
  hideNotice,
  renderAll,
  showNotice,
} from "./ui.js";

export const LEGACY_RULES_NOTICE_ID = "firestore-legacy-rules";
export const LEGACY_RULES_MSG = "Regras do Firestore ainda no modo antigo — publique firebase/firestore.rules para ativar sincronização por lista";

export const BACKENDS = {
  supabase: {
    async signIn(email, password) {
      const r = await fetch(`${SUPABASE.url}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE.key },
        body: JSON.stringify({ email, password }),
      });
      if (!r.ok) return { ok: false, status: r.status };
      const j = await r.json();
      return {
        ok: true,
        session: {
          access_token: j.access_token,
          refresh_token: j.refresh_token,
          uid: j.user?.id,
          exp: Date.now() + (+j.expires_in || 3600) * 1000,
        },
      };
    },
    async refresh(s) {
      const r = await fetch(`${SUPABASE.url}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE.key },
        body: JSON.stringify({ refresh_token: s.refresh_token }),
      });
      if (!r.ok) return { ok: false, status: r.status };
      const j = await r.json();
      return {
        ok: true,
        session: {
          access_token: j.access_token,
          refresh_token: j.refresh_token,
          uid: j.user?.id || s.uid,
          exp: Date.now() + (+j.expires_in || 3600) * 1000,
        },
      };
    },
    async load(s) {
      const r = await fetch(`${SUPABASE.url}/rest/v1/app_state?select=data&user_id=eq.${s.uid}`, {
        headers: { apikey: SUPABASE.key, Authorization: "Bearer " + s.access_token },
      });
      if (!r.ok) return { ok: false, status: r.status };
      const rows = await r.json();
      return { ok: true, data: Array.isArray(rows) ? rows[0]?.data ?? null : null };
    },
    async saveState(s, data) {
      const r = await fetch(`${SUPABASE.url}/rest/v1/app_state`, {
        method: "POST",
        headers: {
          apikey: SUPABASE.key,
          Authorization: "Bearer " + s.access_token,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates",
        },
        body: JSON.stringify([{ user_id: s.uid, data, updated_at: new Date().toISOString() }]),
      });
      return { ok: r.ok, status: r.status };
    },
  },

  firebase: {
    doc(uid) {
      return `https://firestore.googleapis.com/v1/projects/${FIREBASE.projectId}`
        + `/databases/(default)/documents/app_state/${uid}`;
    },
    listsUrl(uid, pageToken = "") {
      return `${this.doc(uid)}/lists?pageSize=50` + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
    },
    shardDoc(uid, listName) {
      return `${this.doc(uid)}/lists/${encodeURIComponent(listName)}`;
    },
    async signIn(email, password) {
      const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE.apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      });
      if (!r.ok) return { ok: false, status: r.status };
      const j = await r.json();
      return {
        ok: true,
        session: {
          access_token: j.idToken,
          refresh_token: j.refreshToken,
          uid: j.localId,
          exp: Date.now() + (+j.expiresIn || 3600) * 1000,
        },
      };
    },
    async refresh(s) {
      const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${FIREBASE.apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: s.refresh_token }),
      });
      if (!r.ok) return { ok: false, status: r.status };
      const j = await r.json();
      return {
        ok: true,
        session: {
          access_token: j.id_token,
          refresh_token: j.refresh_token,
          uid: j.user_id || s.uid,
          exp: Date.now() + (+j.expires_in || 3600) * 1000,
        },
      };
    },
    async load(s) {
      const r = await fetch(this.doc(s.uid), { headers: { Authorization: "Bearer " + s.access_token } });
      if (r.status === 404) return { ok: true, data: null, version: null }; // ainda não gravou nada
      if (!r.ok) return { ok: false, status: r.status };
      const j = await r.json();
      const raw = j.fields?.data?.stringValue;
      return { ok: true, data: raw ? JSON.parse(raw) : null, version: j.updateTime || null };
    },
    async saveState(s, data, version) {
      // PATCH com updateMask cria o documento se ele ainda não existir.
      // A pré-condição faz o Firestore recusar a gravação se outro aparelho gravou
      // depois da nossa leitura — aí relemos, mesclamos e tentamos de novo.
      let url = this.doc(s.uid) + "?updateMask.fieldPaths=data&updateMask.fieldPaths=updatedAt";
      if (version !== undefined) {
        url += version ? "&currentDocument.updateTime=" + encodeURIComponent(version) : "&currentDocument.exists=false";
      }
      const r = await fetch(url, {
        method: "PATCH",
        headers: { Authorization: "Bearer " + s.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            data: { stringValue: JSON.stringify(data) },
            updatedAt: { integerValue: String(Date.now()) },
          },
        }),
      });
      // conflito de versão: Firestore responde 400 FAILED_PRECONDITION (ou 409)
      let conflito = r.status === 409;
      if (r.status === 400) {
        try { conflito = (await r.clone().json())?.error?.status === "FAILED_PRECONDITION"; } catch {}
      }
      return { ok: r.ok, status: r.status, conflict: conflito };
    },
    async loadShards(s) {
      const docs = {};
      let pageToken = "";
      for (let page = 0; page < 10; page++) {
        const r = await fetch(this.listsUrl(s.uid, pageToken), {
          headers: { Authorization: "Bearer " + s.access_token },
        });
        if (r.status === 403) return { ok: false, status: 403, permissionDenied: true };
        if (!r.ok) return { ok: false, status: r.status };
        const j = await r.json();
        const arr = Array.isArray(j.documents) ? j.documents : [];
        arr.forEach(doc => {
          const listName = String(doc.name || "").split("/").pop();
          if (!listName) return;
          const raw = doc.fields?.data?.stringValue;
          let parsed = null;
          if (raw) {
            try { parsed = JSON.parse(raw); } catch { parsed = null; }
          }
          docs[listName] = {
            items: Array.isArray(parsed?.items) ? parsed.items : [],
            deleted: parsed?.deleted && typeof parsed.deleted === "object" && !Array.isArray(parsed.deleted) ? parsed.deleted : {},
            updatedAt: Number(parsed?.updatedAt) || Number(doc.fields?.updatedAt?.integerValue) || 0,
            updateTime: doc.updateTime || null,
          };
        });
        if (!j.nextPageToken) break;
        pageToken = j.nextPageToken;
      }
      return { ok: true, docs, count: Object.keys(docs).length };
    },
    async loadShard(s, listName) {
      const r = await fetch(this.shardDoc(s.uid, listName), {
        headers: { Authorization: "Bearer " + s.access_token },
      });
      if (r.status === 404) return { ok: true, data: null, version: null, exists: false };
      if (r.status === 403) return { ok: false, status: 403, permissionDenied: true };
      if (!r.ok) return { ok: false, status: r.status };
      const j = await r.json();
      const raw = j.fields?.data?.stringValue;
      let parsed = null;
      if (raw) {
        try { parsed = JSON.parse(raw); } catch { parsed = null; }
      }
      return {
        ok: true,
        data: {
          items: Array.isArray(parsed?.items) ? parsed.items : [],
          deleted: parsed?.deleted && typeof parsed.deleted === "object" && !Array.isArray(parsed.deleted) ? parsed.deleted : {},
          updatedAt: Number(parsed?.updatedAt) || Number(j.fields?.updatedAt?.integerValue) || 0,
        },
        version: j.updateTime || null,
        exists: true,
      };
    },
    async saveShard(s, listName, payloadObj, version, exists) {
      const payloadStr = JSON.stringify(payloadObj);
      const bytes = utf8Bytes(payloadStr);
      if (bytes >= DOC_LIMIT_BYTES) {
        return { ok: false, status: 413, tooLarge: true, bytes, listName };
      }
      let url = this.shardDoc(s.uid, listName) + "?updateMask.fieldPaths=data&updateMask.fieldPaths=updatedAt";
      if (exists === false) {
        url += "&currentDocument.exists=false";
      } else if (version) {
        url += "&currentDocument.updateTime=" + encodeURIComponent(version);
      }
      const r = await fetch(url, {
        method: "PATCH",
        headers: { Authorization: "Bearer " + s.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            data: { stringValue: payloadStr },
            updatedAt: { integerValue: String(payloadObj.updatedAt || Date.now()) },
          },
        }),
      });
      if (r.status === 403) return { ok: false, status: 403, permissionDenied: true };
      let conflito = r.status === 409;
      if (r.status === 400) {
        try {
          const st = (await r.clone().json())?.error?.status;
          conflito = st === "FAILED_PRECONDITION" || st === "ALREADY_EXISTS";
        } catch {}
      }
      let nextVersion = null;
      if (r.ok) {
        try { nextVersion = (await r.clone().json())?.updateTime || null; } catch {}
      }
      return { ok: r.ok, status: r.status, conflict: conflito, version: nextVersion };
    },
    async markShardedMeta(s) {
      const now = String(Date.now());
      const url = this.doc(s.uid) + "?updateMask.fieldPaths=sharded&updateMask.fieldPaths=shardedAt&updateMask.fieldPaths=updatedAt";
      const r = await fetch(url, {
        method: "PATCH",
        headers: { Authorization: "Bearer " + s.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            sharded: { booleanValue: true },
            shardedAt: { integerValue: now },
            updatedAt: { integerValue: now },
          },
        }),
      });
      return { ok: r.ok, status: r.status };
    },
  },
};

export const api = BACKENDS[BACKEND];

let syncTimer = null;
let syncRetryTimer = null;
let syncRetryCount = 0;
let lastSyncStatus = "";
let lastSyncedAt = (() => { try { return Number(lsGet(LAST_SYNC_KEY)) || 0; } catch { return 0; } })();
const SYNC_BACKOFF_BASE = 5000;
const SYNC_BACKOFF_MAX = 300000;

let syncMode = BACKEND === "firebase" ? "sharded" : "legacy"; // "sharded" | "legacy"
let hasPulled = false;
const dirtyLists = new Set();
const remoteSnapshot = new Map(); // listName -> { sig, updateTime, exists }

let syncBusy = false;
let pushAgain = false;
let pullAgain = false;
let adocaoPendente = false;

let appStartCallback = null;
export function setStartAppCallback(fn) {
  appStartCallback = fn;
}

export function getSyncState() {
  return {
    mode: syncMode,
    hasPulled,
    lastSyncStatus,
    lastSyncedAt,
    dirtyLists: [...dirtyLists],
  };
}

export function resetSyncRuntime() {
  clearTimeout(syncTimer);
  syncTimer = null;
  clearRetry();
  syncMode = BACKEND === "firebase" ? "sharded" : "legacy";
  hasPulled = false;
  dirtyLists.clear();
  remoteSnapshot.clear();
  syncBusy = false;
  pushAgain = false;
  pullAgain = false;
  adocaoPendente = false;
  lastSyncStatus = "";
}

export function markListsDirty(listNames) {
  if (!listNames) return;
  const arr = Array.isArray(listNames) || listNames instanceof Set ? [...listNames] : [listNames];
  arr.forEach(k => { if (LISTS.includes(k)) dirtyLists.add(k); });
}

export function getDirtyLists() {
  return [...dirtyLists];
}

export function clearDirtyLists() {
  dirtyLists.clear();
}

export function clearRetry() {
  clearTimeout(syncRetryTimer);
  syncRetryTimer = null;
  syncRetryCount = 0;
}

export function scheduleRetry() {
  if (!API_ON || !getSession() || syncRetryTimer) return;
  const delay = Math.min(SYNC_BACKOFF_MAX, SYNC_BACKOFF_BASE * (2 ** Math.min(syncRetryCount, 6)));
  syncRetryCount++;
  syncRetryTimer = setTimeout(() => {
    syncRetryTimer = null;
    if ((typeof navigator === "undefined" || navigator.onLine !== false) && getSession()) pushState();
  }, delay);
}

function fmtHoraSync(ts) {
  if (!ts) return "";
  const d = new Date(ts), agora = new Date();
  const hhmm = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const mesmoDia = d.getFullYear() === agora.getFullYear() && d.getMonth() === agora.getMonth() && d.getDate() === agora.getDate();
  return mesmoDia ? hhmm : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " + hhmm;
}

export function getSession() {
  try { return JSON.parse(lsGet(TOKEN_KEY) || "null") || null; } catch { return null; }
}

export function saveSession(sess) {
  lsSet(TOKEN_KEY, JSON.stringify(sess));
}

export function clearSession() {
  try { if (typeof localStorage !== "undefined") localStorage.removeItem(TOKEN_KEY); } catch {}
}

export function setSync(status, texto) {
  lastSyncStatus = status;
  if (status === "ok") {
    lastSyncedAt = Date.now();
    lsSet(LAST_SYNC_KEY, String(lastSyncedAt));
    clearRetry();
  }
  if (typeof document === "undefined") return;
  const b = $("#sync-badge");
  if (!b) return;
  if (!API_ON) { b.style.display = "none"; return; }
  b.style.display = "";
  const logado = !!getSession();
  const ultima = lastSyncedAt ? ` · última: ${fmtHoraSync(lastSyncedAt)}` : "";
  if (!logado) {
    b.className = "sync-badge offline";
    b.textContent = texto || "offline · entrar";
    b.title = "Modo offline (sem conta) — clique para entrar e sincronizar";
    return;
  }
  const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  const stateClass = status === "ok" ? "ok" : status === "err" ? (isOffline ? "offline" : "err") : "pending";
  b.className = "sync-badge " + stateClass;
  b.textContent = texto || (status === "ok" ? "salvo"
    : status === "err" ? (isOffline ? "offline" : "erro de sync") : "salvando…");
  b.title = `Sincronizar agora${ultima}`;
}

export function scheduleSync() {
  clearTimeout(syncTimer);
  clearRetry();
  setSync("pending");
  syncTimer = setTimeout(() => { pushState(); }, 1500);
}

/* Renova o token quando falta menos de 1 min (ou quando a sessão é antiga e não tem validade). */
export async function ensureFresh(s) {
  if (s.exp && s.exp - Date.now() > 60000) return { ok: true, session: s };
  if (!s.refresh_token) return { ok: true, session: s };
  try {
    const res = await api.refresh(s);
    if (res && res.ok && res.session) {
      saveSession(res.session);
      return { ok: true, session: res.session };
    }
    // só limpa a sessão se o token de renovação foi de fato rejeitado (400/401); erros 5xx/rede preservam o login
    if (res && (res.status === 400 || res.status === 401)) {
      clearSession();
      return { ok: false, status: 401 };
    }
    // erro temporário (5xx, 429): se o access_token já expirou, evita chamada condenada ao backend
    if (s.exp && s.exp <= Date.now()) return { ok: false, status: res?.status || 0, transient: true };
    return { ok: true, session: s };
  } catch {
    if (s.exp && s.exp <= Date.now()) return { ok: false, status: 0, transient: true };
    return { ok: true, session: s }; // sem rede mas ainda dentro da janela: tenta com o token atual
  }
}

/* Executa uma chamada garantindo token válido, com uma nova tentativa se ele for recusado. */
export async function callApi(fn) {
  let s = getSession();
  if (!s) return { ok: false, status: 401 };
  const fresh = await ensureFresh(s);
  if (!fresh.ok) return { ok: false, status: fresh.status ?? 0, transient: !!fresh.transient };
  s = fresh.session;
  let res = await fn(s);
  // 403 PERMISSION_DENIED no Firestore (ex.: regras ainda sem /lists) não é expiração de token
  if (res.status === 403 && res.permissionDenied) return res;
  if (res.status === 401 || res.status === 403) {
    if (!s.refresh_token) return res;
    const ref = await api.refresh(s).catch(() => null);
    if (ref && ref.ok && ref.session) {
      saveSession(ref.session);
      res = await fn(ref.session);
    } else if (ref && (ref.status === 400 || ref.status === 401)) {
      clearSession();
      return { ok: false, status: 401 };
    } else {
      // erro temporário (5xx, 429 ou sem rede) ao renovar token: não trata como logout (401)
      return { ok: false, status: ref?.status || 0, transient: true };
    }
  }
  return res;
}

/* Junta a base local com a da nuvem. Na primeira vez após a atualização usa a regra
 * antiga (base inteira mais recente vence); depois, mescla registro a registro. */
export function combine(remote) {
  const local = getState();
  if (!remote) return local;
  if (isLegacyLocal()) {
    consumeLegacyLocal();
    return normalizeState((remote._updatedAt || 0) >= (local._updatedAt || 0) ? remote : local);
  }
  return mergeStates(local, remote);
}

/* Adota a base mesclada. Se você estiver digitando ou com uma janela aberta, adia:
 * a nuvem já recebeu a mescla, e a próxima sincronização traz tudo para a tela. */
const ocupado = () => {
  if (typeof document === "undefined") return false;
  const a = document.activeElement;
  return !!document.querySelector("dialog[open]")
    || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.id !== "coll-search");
};

export function adopt(merged, { force = false } = {}) {
  const cur = getState();
  if (sameData(merged, cur)) return;
  if (!force && ocupado()) { adocaoPendente = true; return; }
  adocaoPendente = false;
  setState(merged, { persist: true, snapshot: true });
  renderAll();
}

function handleAuthFailure() {
  clearSession();
  clearRetry();
  showLogin();
}

/* Monta estado remoto a partir dos subdocumentos de /app_state/{uid}/lists. */
function assembleRemoteFromShards(docs) {
  const remote = seed();
  const meta = {};
  let maxUpdated = 0;

  Object.entries(docs || {}).forEach(([listName, doc]) => {
    if (LISTS.includes(listName)) {
      remote[listName] = Array.isArray(doc.items) ? doc.items : [];
    }
    const del = doc.deleted && typeof doc.deleted === "object" ? doc.deleted : {};
    Object.entries(del).forEach(([id, ts]) => {
      if (!(remote._deleted[id] >= ts)) {
        remote._deleted[id] = ts;
        if (LISTS.includes(listName)) remote._delList[id] = listName;
      }
    });
    if (doc.updatedAt > maxUpdated) maxUpdated = doc.updatedAt;
    if (LISTS.includes(listName)) {
      meta[listName] = {
        updateTime: doc.updateTime || null,
        exists: true,
        sig: listSignature(remote[listName], del),
      };
    }
  });

  LISTS.forEach(k => {
    if (!meta[k]) {
      remote[k] = [];
      meta[k] = { updateTime: null, exists: false, sig: listSignature([], {}) };
    }
  });

  remote._updatedAt = maxUpdated;
  remote._mergeV = 1;
  return { remote, meta };
}

function updateSnapshotFromMeta(meta) {
  LISTS.forEach(k => {
    if (meta[k]) remoteSnapshot.set(k, { ...meta[k] });
  });
}

/* Mescla apenas uma lista (usado na resolução de conflito 409/FAILED_PRECONDITION de um subdoc). */
function mergeSingleShardIntoState(listName, remoteShard, { forceAdopt = false } = {}) {
  const cur = getState();
  const fakeRemote = normalizeState(JSON.parse(JSON.stringify(cur)));
  fakeRemote[listName] = Array.isArray(remoteShard?.items) ? remoteShard.items : [];
  // remove tombstones locais atribuídos apenas a esta lista antes de recolocar os do remoto
  Object.keys(fakeRemote._delList).forEach(id => {
    if (fakeRemote._delList[id] === listName) {
      delete fakeRemote._deleted[id];
      delete fakeRemote._delList[id];
    }
  });
  Object.entries(remoteShard?.deleted || {}).forEach(([id, ts]) => {
    fakeRemote._deleted[id] = ts;
    fakeRemote._delList[id] = listName;
  });
  aplicarRestauracao(fakeRemote);
  const merged = mergeStates(cur, fakeRemote);
  adopt(merged, { force: forceAdopt });
  return merged;
}

/* Grava um único subdocumento /lists/{listName}, resolvendo conflitos pontuais em até 4 tentativas. */
async function pushSingleList(listName, initialState, { forceAdopt = false } = {}) {
  let meta = remoteSnapshot.get(listName) || { updateTime: null, exists: false, sig: null };
  let workingState = initialState || getState();

  for (let tentativa = 0; tentativa < 4; tentativa++) {
    const items = workingState[listName] || [];
    const deleted = deletedForList(workingState, listName);
    const payloadObj = { items, deleted, updatedAt: Date.now() };
    const sig = listSignature(items, deleted);

    const bytes = utf8Bytes(JSON.stringify(payloadObj));
    if (bytes >= DOC_LIMIT_BYTES) {
      console.warn(`Lista "${listName}" com ${bytes} bytes UTF-8 excede o limite de ${DOC_LIMIT_BYTES} para sincronizar.`);
      return { ok: false, status: 413, tooLarge: true, bytes, listName };
    }

    const r = await callApi(s => api.saveShard(s, listName, payloadObj, meta.updateTime, meta.exists));
    if (r.ok) {
      remoteSnapshot.set(listName, { updateTime: r.version || null, exists: true, sig });
      dirtyLists.delete(listName);
      return { ok: true, listName };
    }
    if (r.status === 401) return { ok: false, status: 401, listName };
    if (r.status === 403 || r.permissionDenied) return { ok: false, status: 403, permissionDenied: true, listName };
    if (r.tooLarge) return { ok: false, status: 413, tooLarge: true, bytes: r.bytes, listName };
    if (!r.conflict) return { ok: false, status: r.status || 0, listName };

    // conflito: relê apenas este subdoc, mescla e tenta de novo
    const fresh = await callApi(s => api.loadShard(s, listName));
    if (fresh.status === 401) return { ok: false, status: 401, listName };
    if (fresh.status === 403 || fresh.permissionDenied) return { ok: false, status: 403, permissionDenied: true, listName };
    if (!fresh.ok) return { ok: false, status: fresh.status || 0, listName };
    meta = {
      updateTime: fresh.version || null,
      exists: !!fresh.exists,
      sig: fresh.data ? listSignature(fresh.data.items, fresh.data.deleted) : listSignature([], {}),
    };
    workingState = mergeSingleShardIntoState(listName, fresh.data, { forceAdopt });
  }
  return { ok: false, status: 409, conflict: true, listName };
}

/* Caminho legado de documento único (/app_state/{uid} ou Supabase). */
async function syncLegacy({ forceAdopt = false } = {}) {
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    const lido = await callApi(s => api.load(s));
    if (lido.status === 401) { handleAuthFailure(); return { ok: false, status: 401, mode: "legacy" }; }
    if (!lido.ok) { setSync("err"); scheduleRetry(); return { ok: false, status: lido.status || 0, mode: "legacy" }; }
    const remote = lido.data ? normalizeState(lido.data) : null;
    aplicarRestauracao(remote);
    const merged = combine(remote);
    adopt(merged, { force: forceAdopt });
    hasPulled = true;
    if (remote && sameData(merged, remote)) {
      limparRestauracaoPendente();
      dirtyLists.clear();
      setSync("ok");
      return { ok: true, mode: "legacy", pushed: false };
    }
    const bytes = utf8Bytes(JSON.stringify(merged));
    if (bytes >= DOC_LIMIT_BYTES) {
      clearRetry();
      setSync("err", "base grande demais — use Exportar");
      console.warn(`Estado com ${bytes} bytes UTF-8 excede o limite de ${DOC_LIMIT_BYTES} para sincronizar.`);
      return { ok: false, status: 413, tooLarge: true, mode: "legacy" };
    }
    const r = await callApi(s => api.saveState(s, merged, lido.version));
    if (r.ok) {
      limparRestauracaoPendente();
      dirtyLists.clear();
      setSync("ok");
      return { ok: true, mode: "legacy", pushed: true };
    }
    if (r.status === 401) { handleAuthFailure(); return { ok: false, status: 401, mode: "legacy" }; }
    if (!r.conflict) { setSync("err"); scheduleRetry(); return { ok: false, status: r.status || 0, mode: "legacy" }; }
  }
  setSync("err");
  scheduleRetry();
  return { ok: false, status: 409, conflict: true, mode: "legacy" };
}

/* Pull completo: tenta subcoleção /lists, cai para legado em 403, migra se vazia, ou mescla + envia só deltas. */
async function pullCore({ forceAdopt = false } = {}) {
  if (BACKEND !== "firebase") {
    syncMode = "legacy";
    return syncLegacy({ forceAdopt });
  }

  const sh = await callApi(s => api.loadShards(s));
  if (sh.status === 401) { handleAuthFailure(); return { ok: false, status: 401 }; }

  // 2. Regras antigas do Firestore: 403 PERMISSION_DENIED -> fallback transparente para /app_state/{uid}
  if (sh.status === 403 || sh.permissionDenied) {
    syncMode = "legacy";
    showNotice(LEGACY_RULES_MSG, { id: LEGACY_RULES_NOTICE_ID });
    const legRes = await syncLegacy({ forceAdopt });
    return { ...legRes, fallback: true };
  }

  if (!sh.ok) {
    setSync("err");
    scheduleRetry();
    return { ok: false, status: sh.status || 0, mode: syncMode };
  }

  // Subcoleção liberada!
  syncMode = "sharded";
  hideNotice(LEGACY_RULES_NOTICE_ID);

  // 3. Subcoleção vazia: checa documento legado /app_state/{uid} e migra automaticamente se houver dados
  if (sh.count === 0) {
    const leg = await callApi(s => api.load(s));
    if (leg.status === 401) { handleAuthFailure(); return { ok: false, status: 401 }; }
    if (!leg.ok) { setSync("err"); scheduleRetry(); return { ok: false, status: leg.status || 0, mode: "sharded" }; }

    const legacyRemote = leg.data ? normalizeState(leg.data) : null;
    aplicarRestauracao(legacyRemote);
    const merged = combine(legacyRemote);
    adopt(merged, { force: forceAdopt });

    const emptyMeta = {};
    LISTS.forEach(k => { emptyMeta[k] = { updateTime: null, exists: false, sig: listSignature([], {}) }; });
    updateSnapshotFromMeta(emptyMeta);

    const forceAll = isRestorePending();
    const listsToMigrate = LISTS.filter(k =>
      forceAll
      || (merged[k] && merged[k].length > 0)
      || Object.keys(deletedForList(merged, k)).length > 0
    );

    if (!listsToMigrate.length) {
      hasPulled = true;
      dirtyLists.clear();
      limparRestauracaoPendente();
      setSync("ok");
      return { ok: true, mode: "sharded", migrated: false, pushedLists: [] };
    }

    const pushedLists = [];
    for (const listName of listsToMigrate) {
      const r = await pushSingleList(listName, merged, { forceAdopt });
      if (r.status === 401) { handleAuthFailure(); return { ok: false, status: 401, mode: "sharded" }; }
      if (r.status === 403 || r.permissionDenied) {
        syncMode = "legacy";
        showNotice(LEGACY_RULES_MSG, { id: LEGACY_RULES_NOTICE_ID });
        return { ...(await syncLegacy({ forceAdopt })), fallback: true };
      }
      if (r.tooLarge) {
        clearRetry();
        setSync("err", "lista grande demais — use Exportar");
        return { ok: false, status: 413, tooLarge: true, listName, mode: "sharded" };
      }
      if (!r.ok) {
        markListsDirty(listsToMigrate.filter(k => !pushedLists.includes(k)));
        setSync("err");
        scheduleRetry();
        return { ok: false, status: r.status || 0, mode: "sharded", pushedLists };
      }
      pushedLists.push(listName);
    }

    // Todas as subcoleções gravadas com sucesso: marca metadados no doc pai sem apagar backup legado `data`
    if (legacyRemote !== null) {
      await callApi(s => api.markShardedMeta(s)).catch(() => {});
    }
    hasPulled = true;
    dirtyLists.clear();
    limparRestauracaoPendente();
    setSync("ok");
    return { ok: true, mode: "sharded", migrated: legacyRemote !== null, pushedLists };
  }

  // 4. Subcoleção já populada: monta estado remoto, mescla e envia apenas as listas divergentes
  const { remote, meta } = assembleRemoteFromShards(sh.docs);
  aplicarRestauracao(remote);
  const merged = combine(remote);
  adopt(merged, { force: forceAdopt });
  updateSnapshotFromMeta(meta);
  hasPulled = true;

  const forceAll = isRestorePending();
  const listsToPush = forceAll
    ? [...LISTS]
    : LISTS.filter(k => listSignature(merged[k], deletedForList(merged, k)) !== meta[k].sig);

  if (!listsToPush.length) {
    dirtyLists.clear();
    limparRestauracaoPendente();
    setSync("ok");
    return { ok: true, mode: "sharded", migrated: false, pushedLists: [] };
  }

  const pushedLists = [];
  for (const listName of listsToPush) {
    const r = await pushSingleList(listName, merged, { forceAdopt });
    if (r.status === 401) { handleAuthFailure(); return { ok: false, status: 401, mode: "sharded" }; }
    if (r.status === 403 || r.permissionDenied) {
      syncMode = "legacy";
      showNotice(LEGACY_RULES_MSG, { id: LEGACY_RULES_NOTICE_ID });
      return { ...(await syncLegacy({ forceAdopt })), fallback: true };
    }
    if (r.tooLarge) {
      clearRetry();
      setSync("err", "lista grande demais — use Exportar");
      return { ok: false, status: 413, tooLarge: true, listName, mode: "sharded" };
    }
    if (!r.ok) {
      markListsDirty(listsToPush.filter(k => !pushedLists.includes(k)));
      setSync("err");
      scheduleRetry();
      return { ok: false, status: r.status || 0, mode: "sharded", pushedLists };
    }
    pushedLists.push(listName);
  }

  limparRestauracaoPendente();
  setSync("ok");
  return { ok: true, mode: "sharded", migrated: false, pushedLists };
}

export async function pull({ forceAdopt = false } = {}) {
  if (!getSession()) return { ok: false, status: 401 };
  if (syncBusy) { pullAgain = true; return { ok: true, deferred: true }; }
  syncBusy = true;
  try {
    return await pullCore({ forceAdopt });
  } catch {
    setSync("err");
    scheduleRetry();
    return { ok: false, status: 0 };
  } finally {
    syncBusy = false;
    if (pullAgain) { pullAgain = false; pull(); }
    else if (pushAgain) { pushAgain = false; scheduleSync(); }
  }
}

export async function pushState() {
  if (!getSession()) return { ok: false, status: 401 };
  if (syncBusy) { pushAgain = true; return { ok: true, deferred: true }; }
  syncBusy = true;
  try {
    if (BACKEND !== "firebase" || syncMode === "legacy") {
      return await syncLegacy();
    }
    if (!hasPulled || isRestorePending() || adocaoPendente) {
      return await pullCore();
    }

    const cur = getState();
    const toPush = new Set(dirtyLists);
    LISTS.forEach(k => {
      const snap = remoteSnapshot.get(k);
      const sig = listSignature(cur[k], deletedForList(cur, k));
      if (!snap || snap.sig !== sig) toPush.add(k);
    });

    if (!toPush.size) {
      setSync("ok");
      return { ok: true, mode: "sharded", pushedLists: [] };
    }

    const pushedLists = [];
    for (const listName of toPush) {
      const r = await pushSingleList(listName, cur);
      if (r.status === 401) { handleAuthFailure(); return { ok: false, status: 401, mode: "sharded" }; }
      if (r.status === 403 || r.permissionDenied) {
        syncMode = "legacy";
        showNotice(LEGACY_RULES_MSG, { id: LEGACY_RULES_NOTICE_ID });
        return { ...(await syncLegacy()), fallback: true };
      }
      if (r.tooLarge) {
        clearRetry();
        setSync("err", "lista grande demais — use Exportar");
        return { ok: false, status: 413, tooLarge: true, listName, mode: "sharded" };
      }
      if (!r.ok) {
        setSync("err");
        scheduleRetry();
        return { ok: false, status: r.status || 0, mode: "sharded", pushedLists };
      }
      pushedLists.push(listName);
    }

    setSync("ok");
    return { ok: true, mode: "sharded", pushedLists };
  } catch {
    setSync("err");
    scheduleRetry();
    return { ok: false, status: 0 };
  } finally {
    syncBusy = false;
    if (pullAgain) { pullAgain = false; pull(); }
    else if (pushAgain) { pushAgain = false; scheduleSync(); }
  }
}

/* ================= fluxo de login e inicialização ================= */

export function showLogin() {
  if (typeof document === "undefined") return;
  const screen = $("#login-screen");
  const err = $("#login-error");
  if (screen) screen.style.display = "";
  if (err) err.style.display = "none";
}

export function startApp() {
  if (typeof document !== "undefined") {
    const screen = $("#login-screen");
    if (screen) screen.style.display = "none";
    const logado = API_ON && !!getSession();
    const btnLogout = $("#btn-logout");
    const btnLogin = $("#btn-login");
    if (btnLogout) btnLogout.style.display = logado ? "" : "none";
    if (btnLogin) btnLogin.style.display = API_ON && !logado ? "" : "none";
    if (API_ON && !logado) setSync("err");
  }
  renderAll();
  appStartCallback?.();
}

export async function boot() {
  if (!API_ON) { startApp(); return; }
  if (!getSession()) { showLogin(); return; }
  try {
    const res = await pull({ forceAdopt: true });
    if (res && res.status === 401) return; // showLogin() já foi exibido
  } catch {
    setSync("err");
    scheduleRetry();
  }
  startApp();
}

export async function signIn(email, password) {
  return api.signIn(email, password);
}

export function signOut() {
  if (!confirmDialog("Sair da conta? Os dados deste dispositivo continuam salvos localmente.")) return false;
  clearTimeout(syncTimer);
  clearRetry();
  clearSession();
  resetSyncRuntime();
  hideNotice(LEGACY_RULES_NOTICE_ID);
  showLogin();
  return true;
}

export function enterOfflineMode() {
  setSync("err");
  startApp();
}

export function manualSync() {
  if (!API_ON) return;
  if (!getSession()) { showLogin(); return; }
  clearTimeout(syncTimer);
  clearRetry();
  setSync("pending");
  pull();
}

/* Liga hooks do módulo de estado (save / quota cheia) ao sincronizador. */
onSave(({ dirtyLists: changed, skipSync }) => {
  if (changed && changed.length) markListsDirty(changed);
  if (!skipSync && API_ON && getSession()) scheduleSync();
});

onStorageError(() => {
  setSync("err", "armazenamento local cheio — exporte backup");
});

let syncListenersInited = false;
export function initSyncListeners() {
  if (syncListenersInited || typeof window === "undefined" || typeof document === "undefined") return;
  syncListenersInited = true;

  const retomarAdocao = () => setTimeout(() => {
    if (adocaoPendente && !ocupado()) scheduleSync();
  }, 80);

  document.addEventListener("focusout", retomarAdocao);
  document.querySelectorAll("dialog").forEach(d => d.addEventListener("close", retomarAdocao));
  setInterval(() => {
    if (adocaoPendente && !ocupado()) scheduleSync();
  }, 4000); // reforço: nem todo blur gera focusout

  window.addEventListener("online", () => {
    if (API_ON && getSession()) { clearRetry(); setSync("pending"); pull(); }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !API_ON || !getSession() || syncBusy) return;
    if (lastSyncStatus !== "ok" || !lastSyncedAt || Date.now() - lastSyncedAt > 15000) {
      clearRetry();
      pull();
    }
  });
}

import test, { afterEach, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";

/* Install lightweight browser globals BEFORE importing state.js and sync.js. */
function createMemoryStorage() {
  const store = new Map();
  return {
    get length() { return store.size; },
    key(i) { return [...store.keys()][i] ?? null; },
    getItem(k) { return store.has(String(k)) ? store.get(String(k)) : null; },
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(String(k)); },
    clear() { store.clear(); },
  };
}

function makeStubElement(id = "") {
  return {
    id,
    tagName: "DIV",
    style: {},
    className: "",
    textContent: "",
    innerHTML: "",
    title: "",
    hidden: true,
    onclick: null,
    setAttribute() {},
    prepend() {},
  };
}

const domElements = {
  "#sync-badge": makeStubElement("sync-badge"),
  "#login-screen": makeStubElement("login-screen"),
  "#login-error": makeStubElement("login-error"),
  "#btn-logout": makeStubElement("btn-logout"),
  "#btn-login": makeStubElement("btn-login"),
  "#app-notice": makeStubElement("app-notice"),
  "main": makeStubElement("main"),
};

globalThis.localStorage = createMemoryStorage();
globalThis.document = {
  activeElement: null,
  querySelector(sel) { return domElements[sel] || null; },
  querySelectorAll() { return []; },
  createElement(tag) { return makeStubElement(tag); },
  addEventListener() {},
};
globalThis.window = {
  addEventListener() {},
};

const originalFetch = globalThis.fetch;

const {
  DOC_LIMIT_BYTES,
  LISTS,
  RESTORE_KEY,
  TOKEN_KEY,
  TOMBSTONE_TTL,
  USD_BRL_DEFAULT,
} = await import("../js/config.js");
const { utf8Bytes } = await import("../js/norm.js");
const {
  deletedForList,
  expensesForBucket,
  expensesForTrip,
  getSetting,
  getState,
  getUsdBrl,
  isRestorePending,
  limparRestauracaoPendente,
  mergeStates,
  normalizeState,
  permitsForSite,
  permitsForTrip,
  replaceState,
  save,
  seed,
  setSetting,
  setState,
  siteDe,
} = await import("../js/state.js");
const { hideNotice } = await import("../js/ui.js");
const {
  callApi,
  ensureFresh,
  getSession,
  getSyncState,
  LEGACY_RULES_MSG,
  LEGACY_RULES_NOTICE_ID,
  pull,
  pushState,
  resetSyncRuntime,
  saveSession,
} = await import("../js/sync.js");

function resetDomStubs() {
  Object.values(domElements).forEach(el => {
    el.style = {};
    el.className = "";
    el.textContent = "";
    el.innerHTML = "";
    el.title = "";
    el.hidden = true;
  });
  globalThis.document.activeElement = null;
}

function makeJsonResponse(status, body) {
  const text = JSON.stringify(body ?? {});
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return JSON.parse(text); },
    async text() { return text; },
    clone() { return makeJsonResponse(status, body); },
  };
}

/**
 * In-memory Firestore REST mock supporting:
 * - GET/PATCH /app_state/{uid} (with updateMask preservation + precondition checks)
 * - GET /app_state/{uid}/lists (sharded collection listing)
 * - GET/PATCH /app_state/{uid}/lists/{listName} (single shard + precondition checks)
 * - POST securetoken.googleapis.com/v1/token (refresh endpoint)
 */
function createMockFirestore({
  uid = "uid-test",
  legacyDoc = null,
  shards = {},
  denyShardsRead = false,
  denyShardsWrite = false,
  refreshHandler = null,
} = {}) {
  let versionSeq = 1;
  const nextTime = () => `2026-12-04T12:00:${String(versionSeq++).padStart(2, "0")}.000000Z`;
  const calls = [];

  const state = {
    legacyDoc: legacyDoc
      ? {
          name: `projects/phd-trackertaj/databases/(default)/documents/app_state/${uid}`,
          fields: {
            data: { stringValue: JSON.stringify(legacyDoc) },
            updatedAt: { integerValue: String(legacyDoc._updatedAt || Date.now()) },
          },
          updateTime: nextTime(),
        }
      : null,
    shards: new Map(),
  };

  Object.entries(shards).forEach(([listName, payload]) => {
    state.shards.set(listName, {
      name: `projects/phd-trackertaj/databases/(default)/documents/app_state/${uid}/lists/${listName}`,
      fields: {
        data: { stringValue: JSON.stringify(payload) },
        updatedAt: { integerValue: String(payload.updatedAt || Date.now()) },
      },
      updateTime: nextTime(),
    });
  });

  function readShardData(listName) {
    const doc = state.shards.get(listName);
    if (!doc) return null;
    return JSON.parse(doc.fields.data.stringValue);
  }

  function mutateShardExternally(listName, payload) {
    state.shards.set(listName, {
      name: `projects/phd-trackertaj/databases/(default)/documents/app_state/${uid}/lists/${listName}`,
      fields: {
        data: { stringValue: JSON.stringify(payload) },
        updatedAt: { integerValue: String(payload.updatedAt || Date.now()) },
      },
      updateTime: nextTime(),
    });
  }

  async function mockFetch(urlStr, opts = {}) {
    const method = (opts.method || "GET").toUpperCase();
    const url = new URL(urlStr);
    const body = opts.body ? String(opts.body) : null;
    calls.push({ method, url: urlStr, pathname: url.pathname, search: url.search, body });

    if (url.hostname === "securetoken.googleapis.com") {
      if (refreshHandler) return refreshHandler({ url: urlStr, opts });
      return makeJsonResponse(200, {
        id_token: "fresh-token",
        refresh_token: "fresh-refresh",
        user_id: uid,
        expires_in: "3600",
      });
    }

    const basePrefix = `/v1/projects/phd-trackertaj/databases/(default)/documents/app_state/${uid}`;

    // Collection list: GET .../app_state/{uid}/lists
    if (url.pathname === `${basePrefix}/lists` && method === "GET") {
      if (denyShardsRead) {
        return makeJsonResponse(403, { error: { status: "PERMISSION_DENIED" } });
      }
      const documents = [...state.shards.values()];
      return makeJsonResponse(200, documents.length ? { documents } : {});
    }

    // Single shard: GET/PATCH .../app_state/{uid}/lists/{listName}
    if (url.pathname.startsWith(`${basePrefix}/lists/`)) {
      const listName = decodeURIComponent(url.pathname.slice(`${basePrefix}/lists/`.length));
      if (method === "GET") {
        if (denyShardsRead) return makeJsonResponse(403, { error: { status: "PERMISSION_DENIED" } });
        const doc = state.shards.get(listName);
        if (!doc) return makeJsonResponse(404, { error: { status: "NOT_FOUND" } });
        return makeJsonResponse(200, doc);
      }
      if (method === "PATCH") {
        if (denyShardsWrite) return makeJsonResponse(403, { error: { status: "PERMISSION_DENIED" } });
        const existing = state.shards.get(listName);
        const wantNotExist = url.searchParams.get("currentDocument.exists") === "false";
        const wantUpdateTime = url.searchParams.get("currentDocument.updateTime");
        if (wantNotExist && existing) {
          return makeJsonResponse(400, { error: { status: "ALREADY_EXISTS" } });
        }
        if (wantUpdateTime && (!existing || existing.updateTime !== wantUpdateTime)) {
          return makeJsonResponse(400, { error: { status: "FAILED_PRECONDITION" } });
        }
        const parsed = JSON.parse(body || "{}");
        const updateTime = nextTime();
        const nextDoc = {
          name: `projects/phd-trackertaj/databases/(default)/documents/app_state/${uid}/lists/${listName}`,
          fields: { ...(existing?.fields || {}), ...(parsed.fields || {}) },
          updateTime,
        };
        state.shards.set(listName, nextDoc);
        return makeJsonResponse(200, nextDoc);
      }
    }

    // Legacy parent doc: GET/PATCH .../app_state/{uid}
    if (url.pathname === basePrefix) {
      if (method === "GET") {
        if (!state.legacyDoc) return makeJsonResponse(404, { error: { status: "NOT_FOUND" } });
        return makeJsonResponse(200, state.legacyDoc);
      }
      if (method === "PATCH") {
        const wantNotExist = url.searchParams.get("currentDocument.exists") === "false";
        const wantUpdateTime = url.searchParams.get("currentDocument.updateTime");
        if (wantNotExist && state.legacyDoc) {
          return makeJsonResponse(400, { error: { status: "FAILED_PRECONDITION" } });
        }
        if (wantUpdateTime && (!state.legacyDoc || state.legacyDoc.updateTime !== wantUpdateTime)) {
          return makeJsonResponse(400, { error: { status: "FAILED_PRECONDITION" } });
        }
        const parsed = JSON.parse(body || "{}");
        const masks = url.searchParams.getAll("updateMask.fieldPaths");
        const prevFields = state.legacyDoc ? { ...state.legacyDoc.fields } : {};
        if (masks.length) {
          masks.forEach(k => {
            if (parsed.fields && k in parsed.fields) prevFields[k] = parsed.fields[k];
          });
        } else {
          Object.assign(prevFields, parsed.fields || {});
        }
        state.legacyDoc = {
          name: `projects/phd-trackertaj/databases/(default)/documents/app_state/${uid}`,
          fields: prevFields,
          updateTime: nextTime(),
        };
        return makeJsonResponse(200, state.legacyDoc);
      }
    }

    throw new Error(`Unexpected fetch in mock: ${method} ${urlStr}`);
  }

  return { mockFetch, calls, state, readShardData, mutateShardExternally };
}

function validSession(overrides = {}) {
  return {
    access_token: "tok-valid",
    refresh_token: "ref-valid",
    uid: "uid-test",
    exp: Date.now() + 3600_000,
    ...overrides,
  };
}

beforeEach(() => {
  resetSyncRuntime();
  limparRestauracaoPendente();
  hideNotice(LEGACY_RULES_NOTICE_ID);
  globalThis.localStorage.clear();
  resetDomStubs();
  setState(seed(), { persist: true, snapshot: true });
  globalThis.fetch = originalFetch;
});

afterEach(() => {
  resetSyncRuntime();
  limparRestauracaoPendente();
  hideNotice(LEGACY_RULES_NOTICE_ID);
  globalThis.fetch = originalFetch;
});

/* ================= State, LWW merge, settings & relational helpers ================= */

describe("State normalization, LWW merge & tombstones", () => {
  test("seed initializes all 17 LISTS empty with tombstone maps and _mergeV=1", () => {
    const s = seed();
    assert.equal(LISTS.length, 17);
    assert.ok(LISTS.includes("cultures"));
    assert.ok(LISTS.includes("taxa"));
    assert.ok(LISTS.includes("checklistMeta"));
    assert.ok(LISTS.includes("courses"));
    assert.ok(LISTS.includes("meetings"));
    LISTS.forEach(k => assert.deepEqual(s[k], []));
    assert.deepEqual(s.cultures, []);
    assert.deepEqual(s.taxa, []);
    assert.deepEqual(s.checklistMeta, []);
    assert.deepEqual(s.courses, []);
    assert.deepEqual(s.meetings, []);
    assert.deepEqual(s._deleted, {});
    assert.deepEqual(s._delList, {});
    assert.equal(s._mergeV, 1);
  });

  test("normalizeState repairs missing/invalid lists and strips orphan _delList entries", () => {
    const fromNull = normalizeState(null);
    LISTS.forEach(k => assert.deepEqual(fromNull[k], []));

    const messy = normalizeState({
      collections: [{ id: "c1" }],
      sites: "not-an-array",
      cultures: "bad",
      taxa: null,
      checklistMeta: {},
      courses: "invalid",
      meetings: 123,
      _deleted: { delOk: 1000, delCult: 1001, delTax: 1002, delMeta: 1003, delCrs: 1004, delMtg: 1005 },
      _delList: {
        delOk: "collections",
        delCult: "cultures",
        delTax: "taxa",
        delMeta: "checklistMeta",
        delCrs: "courses",
        delMtg: "meetings",
        orphan: "collections",
        badList: "nonexistent",
      },
    });
    assert.deepEqual(messy.collections, [{ id: "c1" }]);
    assert.deepEqual(messy.sites, []);
    assert.deepEqual(messy.cultures, []);
    assert.deepEqual(messy.taxa, []);
    assert.deepEqual(messy.checklistMeta, []);
    assert.deepEqual(messy.courses, []);
    assert.deepEqual(messy.meetings, []);
    assert.deepEqual(messy._deleted, {
      delOk: 1000,
      delCult: 1001,
      delTax: 1002,
      delMeta: 1003,
      delCrs: 1004,
      delMtg: 1005,
    });
    assert.deepEqual(messy._delList, {
      delOk: "collections",
      delCult: "cultures",
      delTax: "taxa",
      delMeta: "checklistMeta",
      delCrs: "courses",
      delMtg: "meetings",
    });

    const badMaps = normalizeState({ _deleted: [], _delList: [] });
    assert.deepEqual(badMaps._deleted, {});
    assert.deepEqual(badMaps._delList, {});
  });

  test("mergeStates performs per-list LWW merge, enforces tombstones, allows post-delete resurrection, and prunes expired tombstones", () => {
    const now = Date.now();
    const a = normalizeState({
      collections: [
        { id: "c1", code: "TAJ001", notes: "older", _u: now - 5000 },
        { id: "c2", code: "TAJ002", _u: now - 4000 },
        { id: "c3", code: "TAJ003", _u: now - 3000 },
        { id: "c4", code: "TAJ004", _u: now - 1000 }, // edited AFTER deletion on b
      ],
      sites: [{ id: "s1", name: "Ducke", _u: now - 2000 }],
      _deleted: {
        expired: now - TOMBSTONE_TTL - 10_000,
      },
      _delList: {
        expired: "collections",
      },
      _updatedAt: now - 1000,
    });
    const b = normalizeState({
      collections: [
        { id: "c1", code: "TAJ001", notes: "newer", _u: now - 2000 },
        { id: "c5", code: "TAJ005", _u: now - 1500 },
      ],
      permits: [{ id: "p1", title: "SISBIO", _u: now - 1000 }],
      _deleted: {
        c3: now - 2000, // newer than c3._u -> deletes c3
        c4: now - 2000, // older than c4._u -> c4 survives & tombstone cleared
      },
      _delList: {
        c3: "collections",
        c4: "collections",
      },
      _updatedAt: now - 500,
    });

    const m = mergeStates(a, b);
    assert.deepEqual(m.collections.map(x => x.id), ["c1", "c2", "c4", "c5"]);
    assert.equal(m.collections.find(x => x.id === "c1").notes, "newer");
    assert.equal(m.sites.length, 1);
    assert.equal(m.permits.length, 1);

    // c3 deleted and attributed to collections; c4 resurrected; expired tombstone pruned
    assert.equal(m._deleted.c3, now - 2000);
    assert.equal(m._delList.c3, "collections");
    assert.equal(m._deleted.c4, undefined);
    assert.equal(m._delList.c4, undefined);
    assert.equal(m._deleted.expired, undefined);
    assert.equal(m._delList.expired, undefined);
    assert.equal(m._updatedAt, now - 500);

    // Per-list tombstone routing
    assert.deepEqual(deletedForList(m, "collections"), { c3: now - 2000 });
    assert.deepEqual(deletedForList(m, "sites"), {});
    // Unowned legacy tombstone routes to settings
    m._deleted.legacyDel = now - 100;
    assert.deepEqual(deletedForList(m, "settings"), { legacyDel: now - 100 });
  });

  test("cultures, taxa, and checklistMeta participate in mergeStates LWW merge, tombstones, and resurrection", () => {
    const now = Date.now();
    const a = normalizeState({
      cultures: [
        { id: "cu1", code: "TAJ001-C1", phase: "RT diário (estereomicroscópio)", _u: now - 5000 },
        { id: "cu2", code: "TAJ001-C2", phase: "BOD 25 °C escuro (semanal)", _u: now - 4000 },
      ],
      taxa: [
        { id: "tx1", workingName: "O. sp. nov. 1", mycobank: "", _u: now - 5000 },
        { id: "tx2", workingName: "O. sp. nov. 2", _u: now - 1000 }, // resurrected after deletion on b
      ],
      checklistMeta: [
        { id: "o-neonutans", notes: "versão antiga", _u: now - 5000 },
        { id: "o-sobolifera", notes: "local", _u: now - 4000 },
      ],
      _updatedAt: now - 1000,
    });
    const b = normalizeState({
      cultures: [
        { id: "cu1", code: "TAJ001-C1", phase: "Pura / mantida", _u: now - 2000 },
        { id: "cu3", code: "TAJ002-C1", phase: "Depositada", _u: now - 1500 },
      ],
      taxa: [
        { id: "tx1", workingName: "O. sp. nov. 1", mycobank: "MB 851234", _u: now - 2000 },
      ],
      checklistMeta: [
        { id: "o-neonutans", notes: "versão atualizada", hasGenbank: true, _u: now - 1500 },
      ],
      _deleted: {
        cu2: now - 2000,         // newer than cu2._u -> deleted in cultures
        tx2: now - 2500,         // older than tx2._u -> resurrected in taxa
        "o-sobolifera": now - 2000, // newer than o-sobolifera._u -> deleted in checklistMeta
      },
      _delList: {
        cu2: "cultures",
        tx2: "taxa",
        "o-sobolifera": "checklistMeta",
      },
      _updatedAt: now - 500,
    });

    const m = mergeStates(a, b);
    assert.deepEqual(m.cultures.map(x => x.id), ["cu1", "cu3"]);
    assert.equal(m.cultures.find(x => x.id === "cu1").phase, "Pura / mantida");
    assert.deepEqual(m.taxa.map(x => x.id), ["tx1", "tx2"]);
    assert.equal(m.taxa.find(x => x.id === "tx1").mycobank, "MB 851234");
    assert.deepEqual(m.checklistMeta.map(x => x.id), ["o-neonutans"]);
    assert.equal(m.checklistMeta[0].notes, "versão atualizada");

    // Per-list tombstone routing & cleared resurrected tombstone
    assert.deepEqual(deletedForList(m, "cultures"), { cu2: now - 2000 });
    assert.deepEqual(deletedForList(m, "taxa"), {});
    assert.deepEqual(deletedForList(m, "checklistMeta"), { "o-sobolifera": now - 2000 });
    assert.equal(m._deleted.tx2, undefined);
    assert.equal(m._delList.tx2, undefined);
  });
});

describe("Synced settings & relational helpers", () => {
  test("getSetting, setSetting, and getUsdBrl persist in state.settings with safe fallback", () => {
    assert.equal(getSetting("missing", "fallback"), "fallback");
    assert.equal(getUsdBrl(), USD_BRL_DEFAULT);

    setSetting("usdBrl", 5.45, { skipSync: true });
    assert.equal(getSetting("usdBrl"), 5.45);
    assert.equal(getUsdBrl(), 5.45);

    // Updating existing key does not create duplicate entries
    setSetting("usdBrl", 5.8, { skipSync: true });
    assert.equal(getState().settings.filter(s => s.id === "usdBrl").length, 1);
    assert.equal(getUsdBrl(), 5.8);

    // Invalid / non-positive values fall back to USD_BRL_DEFAULT
    setSetting("usdBrl", 0, { skipSync: true });
    assert.equal(getUsdBrl(), USD_BRL_DEFAULT);
    setSetting("usdBrl", "invalido", { skipSync: true });
    assert.equal(getUsdBrl(), USD_BRL_DEFAULT);
  });

  test("siteDe follows strict precedence: siteId > legacy site name > coord radius > locality alias", () => {
    const st = seed();
    st.sites = [
      { id: "s-ducke", name: "Reserva Ducke", aliases: "rfad, km 26", lat: -2.958, lon: -59.932, radius: 6 },
      { id: "s-zf2", name: "EEST ZF-2", aliases: "zf2, cuieiras", lat: -2.589, lon: -60.115, radius: 10 },
      { id: "s-camp", name: "REBIO Campina", aliases: "campinarana inpa", lat: -2.592, lon: -60.031 }, // default 5 km
    ];
    setState(st, { persist: true, snapshot: true });

    // 1. siteId wins over legacy site string and coordinates pointing to another site
    const byId = siteDe({
      siteId: "s-zf2",
      site: "Reserva Ducke",
      lat: -2.958,
      lon: -59.932,
      locality: "RFAD",
    });
    assert.equal(byId.s.id, "s-zf2");
    assert.equal(byId.modo, "manual");

    // 2. Legacy `site` string wins over coordinates when siteId is absent (accent/case insensitive)
    const byLegacyName = siteDe({
      site: "  reserva ducke ",
      lat: -2.589,
      lon: -60.115,
    });
    assert.equal(byLegacyName.s.id, "s-ducke");
    assert.equal(byLegacyName.modo, "manual");

    // 3. Coordinate radius fallback picks closest matching site (handles pt-BR comma coords)
    const byCoord = siteDe({ lat: "-2,960", lon: "-59,935", locality: "ZF2" });
    assert.equal(byCoord.s.id, "s-ducke");
    assert.equal(byCoord.modo, "coordenada");

    // Default radius (5 km) matches Campina at ~1 km away, rejects point 50 km away
    const nearCamp = siteDe({ lat: -2.595, lon: -60.035 });
    assert.equal(nearCamp.s.id, "s-camp");
    assert.equal(nearCamp.modo, "coordenada");

    assert.equal(siteDe({ lat: -4.0, lon: -62.0, locality: "RFAD" }), null);

    // 4. Locality text / alias fallback when no siteId, no site string, and no valid coords
    const byAlias = siteDe({ locality: "Trilha principal na RFAD km 26, Manaus" });
    assert.equal(byAlias.s.id, "s-ducke");
    assert.equal(byAlias.modo, "texto");

    const byAlias2 = siteDe({ locality: "Base LBA Cuieiras" });
    assert.equal(byAlias2.s.id, "s-zf2");
    assert.equal(byAlias2.modo, "texto");

    assert.equal(siteDe({ locality: "Lugar desconhecido" }), null);
    assert.equal(siteDe(null), null);
  });

  test("permitsForSite, permitsForTrip, expensesForTrip, and expensesForBucket resolve relationships cleanly", () => {
    const st = seed();
    st.sites = [
      { id: "s-ducke", templateKey: "ducke", name: "Ducke", jurisdiction: "reserva_inpa" },
      { id: "s-co", templateKey: "araracuara_leticia", name: "Araracuara", jurisdiction: "exterior" },
    ];
    st.permits = [
      { id: "p-sisbio", title: "SISBIO Nacional", allBrazil: true },
      { id: "p-diser", title: "DISER Anual", siteTemplateKeys: ["ducke"] },
      { id: "p-direct-site", title: "Autorização Extra", siteIds: ["s-ducke"] },
      { id: "p-co", title: "ANLA Colômbia", siteIds: ["s-co"] },
      { id: "p-trip-inv", title: "SisGen Remessa", tripIds: ["t-1"] },
      { id: "p-trip-dir", title: "Seguro Especial" },
    ];
    st.trips = [
      {
        id: "t-1",
        title: "Campanha Ducke",
        type: "campo",
        siteIds: ["s-ducke"],
        siteIdsManual: true,
        permitIds: ["p-trip-dir", "p-diser"], // p-diser overlaps with site permit -> must dedupe
      },
    ];
    st.expenses = [
      { id: "e1", tripId: "t-1", bucket: "campo", grantId: "fapeam", amountBrl: 500 },
      { id: "e2", tripId: "t-1", bucket: "campo", grantId: "villum", amountBrl: 800 },
      { id: "e3", tripId: "t-2", bucket: "herbario_int", grantId: "villum", amountBrl: 3000 },
    ];
    setState(st, { persist: true, snapshot: true });

    // permitsForSite: Brazilian site includes siteIds + templateKey + allBrazil umbrella
    assert.deepEqual(
      permitsForSite("s-ducke").map(p => p.id).sort(),
      ["p-direct-site", "p-diser", "p-sisbio"],
    );
    assert.deepEqual(
      permitsForSite("s-ducke", { includeUmbrella: false }).map(p => p.id).sort(),
      ["p-direct-site", "p-diser"],
    );
    // Exterior site NEVER gets allBrazil umbrella
    assert.deepEqual(permitsForSite("s-co").map(p => p.id), ["p-co"]);
    assert.deepEqual(permitsForSite("missing"), []);

    // permitsForTrip: combines trip.permitIds + permit.tripIds + site permits with deduplication
    const tripPerms = permitsForTrip("t-1").map(p => p.id).sort();
    assert.deepEqual(tripPerms, ["p-direct-site", "p-diser", "p-sisbio", "p-trip-dir", "p-trip-inv"]);
    assert.deepEqual(
      permitsForTrip(st.trips[0], { includeUmbrella: false }).map(p => p.id).sort(),
      ["p-direct-site", "p-diser", "p-trip-dir", "p-trip-inv"],
    );
    assert.deepEqual(permitsForTrip("nonexistent"), []);

    // expensesForTrip & expensesForBucket
    assert.deepEqual(expensesForTrip("t-1").map(e => e.id), ["e1", "e2"]);
    assert.deepEqual(expensesForTrip(st.trips[0]).map(e => e.id), ["e1", "e2"]);
    assert.deepEqual(expensesForTrip("t-2").map(e => e.id), ["e3"]);
    assert.deepEqual(expensesForTrip(null), []);

    assert.deepEqual(expensesForBucket("campo").map(e => e.id), ["e1", "e2"]);
    assert.deepEqual(expensesForBucket("campo", { grantId: "fapeam" }).map(e => e.id), ["e1"]);
    assert.deepEqual(expensesForBucket("herbario_int", { grantId: "villum" }).map(e => e.id), ["e3"]);
    assert.deepEqual(expensesForBucket(""), []);
  });
});

/* ================= Sharded Firestore sync ================= */

describe("Sharded Firestore sync", () => {
  test("sharded pull & delta-only push uploads ONLY modified lists (and handles per-list deletion & 409 conflict)", async () => {
    const now = Date.now();
    const mock = createMockFirestore({
      shards: {
        collections: { items: [{ id: "c1", code: "TAJ001", _u: now - 5000 }], deleted: {}, updatedAt: now - 5000 },
        sites: { items: [{ id: "s1", name: "Ducke", _u: now - 5000 }], deleted: {}, updatedAt: now - 5000 },
        settings: { items: [{ id: "usdBrl", value: 5.25, _u: now - 5000 }], deleted: {}, updatedAt: now - 5000 },
      },
    });
    globalThis.fetch = mock.mockFetch;
    saveSession(validSession());

    // 1. Initial pull adopts remote shards without unnecessary writes
    const pullRes = await pull({ forceAdopt: true });
    assert.equal(pullRes.ok, true);
    assert.equal(pullRes.mode, "sharded");
    assert.deepEqual(pullRes.pushedLists, []);
    assert.equal(getSyncState().mode, "sharded");
    assert.equal(getSyncState().hasPulled, true);
    assert.equal(getState().collections.length, 1);
    assert.equal(getState().sites.length, 1);
    assert.equal(getUsdBrl(), 5.25);

    // 2. Modify ONLY `collections` -> pushState uploads ONLY `lists/collections`
    mock.calls.length = 0;
    getState().collections.push({ id: "c2", code: "TAJ002" });
    save({ skipSync: true });

    const pushRes = await pushState();
    assert.equal(pushRes.ok, true);
    assert.equal(pushRes.mode, "sharded");
    assert.deepEqual(pushRes.pushedLists, ["collections"]);

    const patches = mock.calls.filter(c => c.method === "PATCH");
    assert.equal(patches.length, 1);
    assert.match(patches[0].pathname, /\/lists\/collections$/);
    assert.deepEqual(mock.readShardData("collections").items.map(x => x.id), ["c1", "c2"]);

    // 3. Delete item from `collections` -> uploads ONLY `lists/collections` with tombstone
    mock.calls.length = 0;
    getState().collections = getState().collections.filter(c => c.id !== "c1");
    save({ skipSync: true });

    const delPush = await pushState();
    assert.equal(delPush.ok, true);
    assert.deepEqual(delPush.pushedLists, ["collections"]);
    const delPatches = mock.calls.filter(c => c.method === "PATCH");
    assert.equal(delPatches.length, 1);
    assert.match(delPatches[0].pathname, /\/lists\/collections$/);
    const colShard = mock.readShardData("collections");
    assert.deepEqual(colShard.items.map(x => x.id), ["c2"]);
    assert.equal(typeof colShard.deleted.c1, "number");

    // 4. Optimistic concurrency conflict on `collections`: remote changes externally before push
    mock.mutateShardExternally("collections", {
      items: [
        { id: "c2", code: "TAJ002", _u: Date.now() - 1000 },
        { id: "c-remote", code: "TAJ099", _u: Date.now() + 100 },
      ],
      deleted: { c1: colShard.deleted.c1 },
      updatedAt: Date.now() + 100,
    });
    mock.calls.length = 0;
    getState().collections.push({ id: "c-local", code: "TAJ100" });
    save({ skipSync: true });

    const conflictPush = await pushState();
    assert.equal(conflictPush.ok, true);
    assert.deepEqual(conflictPush.pushedLists, ["collections"]);
    // Expect PATCH (400 FAILED_PRECONDITION) -> GET loadShard -> PATCH retry (200)
    assert.equal(mock.calls.filter(c => c.method === "PATCH").length, 2);
    assert.equal(mock.calls.filter(c => c.method === "GET" && c.pathname.endsWith("/lists/collections")).length, 1);
    const mergedIds = mock.readShardData("collections").items.map(x => x.id).sort();
    assert.deepEqual(mergedIds, ["c-local", "c-remote", "c2"]);
  });

  test("legacy /app_state/{uid} automatically migrates to /lists/{listName} while preserving legacy data backup", async () => {
    const now = Date.now();
    const legacyPayload = normalizeState({
      collections: [{ id: "c-leg", code: "TAJ050", _u: now - 3000 }],
      sites: [{ id: "s-leg", name: "ZF-2", _u: now - 3000 }],
      activities: [{ id: "a-leg", title: "Qualificação", _u: now - 3000 }],
      _updatedAt: now - 3000,
      _mergeV: 1,
    });
    const mock = createMockFirestore({ legacyDoc: legacyPayload, shards: {} });
    globalThis.fetch = mock.mockFetch;
    saveSession(validSession());

    const res = await pull({ forceAdopt: true });
    assert.equal(res.ok, true);
    assert.equal(res.mode, "sharded");
    assert.equal(res.migrated, true);
    assert.deepEqual([...res.pushedLists].sort(), ["activities", "collections", "sites"]);

    // Verify subdocuments were created with migrated items
    assert.deepEqual(mock.readShardData("collections").items.map(x => x.id), ["c-leg"]);
    assert.deepEqual(mock.readShardData("sites").items.map(x => x.id), ["s-leg"]);
    assert.deepEqual(mock.readShardData("activities").items.map(x => x.id), ["a-leg"]);

    // Verify parent doc marked `sharded: true` AND legacy `data` backup preserved intact!
    assert.equal(mock.state.legacyDoc.fields.sharded?.booleanValue, true);
    assert.ok(mock.state.legacyDoc.fields.shardedAt?.integerValue);
    const preservedBackup = JSON.parse(mock.state.legacyDoc.fields.data.stringValue);
    assert.deepEqual(preservedBackup.collections.map(x => x.id), ["c-leg"]);
    assert.deepEqual(preservedBackup.sites.map(x => x.id), ["s-leg"]);
  });

  test("403 PERMISSION_DENIED falls back gracefully to legacy single-doc sync and shows non-blocking notice", async () => {
    const now = Date.now();
    const legacyPayload = normalizeState({
      collections: [{ id: "c-legacy-only", code: "TAJ007", _u: now - 2000 }],
      _updatedAt: now - 2000,
      _mergeV: 1,
    });
    const mock = createMockFirestore({
      legacyDoc: legacyPayload,
      denyShardsRead: true,
      denyShardsWrite: true,
    });
    globalThis.fetch = mock.mockFetch;
    saveSession(validSession());

    const res = await pull({ forceAdopt: true });
    assert.equal(res.ok, true);
    assert.equal(res.mode, "legacy");
    assert.equal(res.fallback, true);
    assert.equal(getSyncState().mode, "legacy");
    assert.deepEqual(getState().collections.map(c => c.id), ["c-legacy-only"]);
    assert.equal(domElements["#app-notice"].hidden, false);
    assert.ok(domElements["#app-notice"].innerHTML.includes(LEGACY_RULES_MSG));

    // Subsequent edits push cleanly via legacy single-doc endpoint
    mock.calls.length = 0;
    getState().collections.push({ id: "c-after-fallback", code: "TAJ008" });
    save({ skipSync: true });
    const pushRes = await pushState();
    assert.equal(pushRes.ok, true);
    assert.equal(pushRes.mode, "legacy");
    const savedLegacy = JSON.parse(mock.state.legacyDoc.fields.data.stringValue);
    assert.deepEqual(savedLegacy.collections.map(c => c.id).sort(), ["c-after-fallback", "c-legacy-only"]);
  });

  test("403 PERMISSION_DENIED on shard write (after allowed read) also falls back to legacy sync", async () => {
    const mock = createMockFirestore({
      legacyDoc: null,
      shards: {
        collections: { items: [], deleted: {}, updatedAt: Date.now() - 1000 },
      },
      denyShardsRead: false,
      denyShardsWrite: true,
    });
    globalThis.fetch = mock.mockFetch;
    saveSession(validSession());

    await pull({ forceAdopt: true });
    assert.equal(getSyncState().mode, "sharded");

    getState().collections.push({ id: "c-write-denied", code: "TAJ011" });
    save({ skipSync: true });

    const res = await pushState();
    assert.equal(res.ok, true);
    assert.equal(res.mode, "legacy");
    assert.equal(res.fallback, true);
    assert.equal(getSyncState().mode, "legacy");
  });

  test("multibyte UTF-8 DOC_LIMIT_BYTES guard blocks oversized shard even when UTF-16 .length < DOC_LIMIT_BYTES", async (t) => {
    const warnMock = t.mock.method(console, "warn", () => {});
    const mock = createMockFirestore({
      shards: {
        collections: { items: [], deleted: {}, updatedAt: Date.now() - 1000 },
      },
    });
    globalThis.fetch = mock.mockFetch;
    saveSession(validSession());

    await pull({ forceAdopt: true });
    mock.calls.length = 0;

    // 480,000 'ã' chars -> .length = 480,000 (< 950,000), but UTF-8 size = 960,000 bytes (>= DOC_LIMIT_BYTES)
    const multibytePayload = "ã".repeat(480_000);
    assert.ok(multibytePayload.length < DOC_LIMIT_BYTES);
    assert.ok(utf8Bytes(multibytePayload) >= DOC_LIMIT_BYTES);

    getState().collections.push({ id: "c-huge", code: "TAJ999", notes: multibytePayload });
    save({ skipSync: true });

    const res = await pushState();
    assert.equal(res.ok, false);
    assert.equal(res.status, 413);
    assert.equal(res.tooLarge, true);
    assert.equal(res.listName, "collections");
    assert.equal(mock.calls.filter(c => c.method === "PATCH").length, 0);
    assert.match(domElements["#sync-badge"].textContent, /grande demais/i);
    assert.equal(warnMock.mock.callCount(), 1);
  });

  test("ensureFresh & callApi preserve TOKEN_KEY on transient 503/network failures and clear on genuine 400/401", async () => {
    // 1. Expired access token + transient 503 refresh -> preserves TOKEN_KEY, returns transient=true
    const expiredSess = validSession({ exp: Date.now() - 10_000 });
    saveSession(expiredSess);
    globalThis.fetch = async () => makeJsonResponse(503, { error: { message: "UNAVAILABLE" } });

    const res503 = await ensureFresh(expiredSess);
    assert.equal(res503.ok, false);
    assert.equal(res503.status, 503);
    assert.equal(res503.transient, true);
    assert.ok(globalThis.localStorage.getItem(TOKEN_KEY), "TOKEN_KEY must be preserved on 503");
    assert.equal(getSession().refresh_token, "ref-valid");

    let backendCalled = false;
    const api503 = await callApi(async () => { backendCalled = true; return { ok: true, status: 200 }; });
    assert.equal(backendCalled, false);
    assert.equal(api503.ok, false);
    assert.equal(api503.transient, true);
    assert.ok(getSession(), "TOKEN_KEY still preserved after callApi transient failure");

    // 2. Expired access token + network throw -> preserves TOKEN_KEY, returns transient=true
    globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
    const resNet = await ensureFresh(expiredSess);
    assert.equal(resNet.ok, false);
    assert.equal(resNet.status, 0);
    assert.equal(resNet.transient, true);
    assert.ok(getSession(), "TOKEN_KEY must be preserved on network error");

    // 3. Valid token within <60s proactive refresh window + 503 -> allows proceeding with current token
    const nearExpirySess = validSession({ exp: Date.now() + 30_000 });
    saveSession(nearExpirySess);
    globalThis.fetch = async () => makeJsonResponse(503, {});
    const resNear = await ensureFresh(nearExpirySess);
    assert.equal(resNear.ok, true);
    assert.equal(resNear.session.access_token, "tok-valid");
    assert.ok(getSession());

    // 4. callApi gets 401 from backend, retry refresh hits 503 -> preserves TOKEN_KEY
    const freshSess = validSession({ exp: Date.now() + 3600_000 });
    saveSession(freshSess);
    globalThis.fetch = async () => makeJsonResponse(503, {});
    const retry503 = await callApi(async () => ({ ok: false, status: 401 }));
    assert.equal(retry503.ok, false);
    assert.equal(retry503.transient, true);
    assert.ok(getSession(), "TOKEN_KEY preserved when retry refresh fails with 503");

    // 5. callApi gets 403 permissionDenied from Firestore -> returns immediately without refresh/logout
    let refreshAttempted = false;
    globalThis.fetch = async () => { refreshAttempted = true; return makeJsonResponse(400, {}); };
    const permRes = await callApi(async () => ({ ok: false, status: 403, permissionDenied: true }));
    assert.equal(permRes.status, 403);
    assert.equal(permRes.permissionDenied, true);
    assert.equal(refreshAttempted, false);
    assert.ok(getSession());

    // 6. Genuine 400 (revoked/invalid refresh token) -> clears TOKEN_KEY and returns 401
    saveSession(expiredSess);
    globalThis.fetch = async () => makeJsonResponse(400, { error: { message: "TOKEN_EXPIRED" } });
    const res400 = await ensureFresh(expiredSess);
    assert.equal(res400.ok, false);
    assert.equal(res400.status, 401);
    assert.equal(getSession(), null);
    assert.equal(globalThis.localStorage.getItem(TOKEN_KEY), null);

    // 7. Genuine 401 on refresh inside callApi retry -> clears TOKEN_KEY
    saveSession(freshSess);
    globalThis.fetch = async () => makeJsonResponse(401, { error: { message: "INVALID_REFRESH_TOKEN" } });
    const retry401 = await callApi(async () => ({ ok: false, status: 401 }));
    assert.equal(retry401.ok, false);
    assert.equal(retry401.status, 401);
    assert.equal(getSession(), null);
  });

  test("restauracaoPendente forces full 17-list push, suppresses pre-restore cloud items, preserves newer edits, and clears on ack", async () => {
    const now = Date.now();
    const mock = createMockFirestore({
      shards: {
        collections: {
          items: [
            { id: "c-cloud-old", code: "TAJ001", _u: now - 60_000 },
            { id: "c-cloud-newer", code: "TAJ777", _u: now + 60_000 }, // edited AFTER restore on another device
          ],
          deleted: {},
          updatedAt: now + 60_000,
        },
        trips: {
          items: [{ id: "t-cloud-old", title: "Viagem antiga", _u: now - 60_000 }],
          deleted: {},
          updatedAt: now - 60_000,
        },
        cultures: {
          items: [{ id: "cu-cloud-old", code: "TAJ001-C1", _u: now - 60_000 }],
          deleted: {},
          updatedAt: now - 60_000,
        },
      },
    });
    globalThis.fetch = mock.mockFetch;
    saveSession(validSession());

    // First restore backup locally (creates persistent restauracaoPendente in localStorage)
    const backup = seed();
    backup.collections = [{ id: "c-backup", code: "TAJ010" }];
    backup.sites = [{ id: "s-backup", name: "Ducke" }];
    backup.cultures = [{ id: "cu-backup", code: "TAJ010-C1" }];
    backup.taxa = [{ id: "tx-backup", workingName: "O. sp. nov. 1" }];
    backup.checklistMeta = [{ id: "o-neonutans", hasGenbank: true }];
    backup.courses = [{ id: "crs-backup", code: "BOT-601", name: "Sistemática de Fungos" }];
    backup.meetings = [{ id: "mtg-backup", date: "2026-12-03", title: "Alinhamento MS 1" }];
    replaceState(backup);

    assert.equal(isRestorePending(), true);
    assert.ok(globalThis.localStorage.getItem(RESTORE_KEY));

    // Simulate failed sync first -> restauracaoPendente MUST stay persisted
    globalThis.fetch = async () => makeJsonResponse(503, {});
    const failRes = await pushState();
    assert.equal(failRes.ok, false);
    assert.equal(isRestorePending(), true);
    assert.ok(globalThis.localStorage.getItem(RESTORE_KEY));

    // Now restore connectivity -> pushState routes through pullCore and force-pushes ALL 17 LISTS
    globalThis.fetch = mock.mockFetch;
    mock.calls.length = 0;

    const okRes = await pushState();
    assert.equal(okRes.ok, true);
    assert.equal(okRes.mode, "sharded");
    assert.equal(okRes.pushedLists.length, 17);
    assert.equal(okRes.pushedLists.length, LISTS.length);
    assert.deepEqual([...okRes.pushedLists].sort(), [...LISTS].sort());

    const patchedLists = mock.calls
      .filter(c => c.method === "PATCH" && c.pathname.includes("/lists/"))
      .map(c => c.pathname.split("/").pop())
      .sort();
    assert.deepEqual(patchedLists, [...LISTS].sort());
    assert.ok(patchedLists.includes("cultures"));
    assert.ok(patchedLists.includes("taxa"));
    assert.ok(patchedLists.includes("checklistMeta"));
    assert.ok(patchedLists.includes("courses"));
    assert.ok(patchedLists.includes("meetings"));

    // Pre-restore cloud items suppressed; backup items + post-restore cloud edits preserved
    const finalColIds = getState().collections.map(c => c.id).sort();
    assert.deepEqual(finalColIds, ["c-backup", "c-cloud-newer"]);
    assert.deepEqual(getState().trips, []);
    assert.deepEqual(mock.readShardData("collections").items.map(c => c.id).sort(), ["c-backup", "c-cloud-newer"]);
    assert.deepEqual(mock.readShardData("trips").items, []);
    assert.deepEqual(mock.readShardData("cultures").items.map(c => c.id), ["cu-backup"]);
    assert.deepEqual(mock.readShardData("taxa").items.map(t => t.id), ["tx-backup"]);
    assert.deepEqual(mock.readShardData("checklistMeta").items.map(m => m.id), ["o-neonutans"]);
    assert.deepEqual(mock.readShardData("courses").items.map(c => c.id), ["crs-backup"]);
    assert.deepEqual(mock.readShardData("meetings").items.map(m => m.id), ["mtg-backup"]);
    assert.equal(typeof mock.readShardData("collections").deleted["c-cloud-old"], "number");
    assert.equal(typeof mock.readShardData("trips").deleted["t-cloud-old"], "number");
    assert.equal(typeof mock.readShardData("cultures").deleted["cu-cloud-old"], "number");

    // Cleared only after cloud confirmation
    assert.equal(isRestorePending(), false);
    assert.equal(globalThis.localStorage.getItem(RESTORE_KEY), null);
  });

  test("cultures, taxa, and checklistMeta participate in sharded Firestore pull, delta-only push, and per-shard tombstones", async () => {
    const now = Date.now();
    const mock = createMockFirestore({
      shards: {
        cultures: {
          items: [{ id: "cu1", code: "TAJ001-C1", phase: "RT diário (estereomicroscópio)", _u: now - 5000 }],
          deleted: {},
          updatedAt: now - 5000,
        },
        taxa: {
          items: [{ id: "tx1", workingName: "O. sp. nov. A", _u: now - 5000 }],
          deleted: {},
          updatedAt: now - 5000,
        },
        checklistMeta: {
          items: [{ id: "o-neonutans", hasGenbank: true, notes: "curado", _u: now - 5000 }],
          deleted: {},
          updatedAt: now - 5000,
        },
      },
    });
    globalThis.fetch = mock.mockFetch;
    saveSession(validSession());

    // 1. Sharded pull adopts cultures, taxa, and checklistMeta shards
    const pullRes = await pull({ forceAdopt: true });
    assert.equal(pullRes.ok, true);
    assert.equal(pullRes.mode, "sharded");
    assert.deepEqual(pullRes.pushedLists, []);
    assert.deepEqual(getState().cultures.map(x => x.id), ["cu1"]);
    assert.deepEqual(getState().taxa.map(x => x.id), ["tx1"]);
    assert.deepEqual(getState().checklistMeta.map(x => x.id), ["o-neonutans"]);

    // 2. Edit ONLY cultures -> pushes ONLY /lists/cultures
    mock.calls.length = 0;
    getState().cultures.push({ id: "cu2", code: "TAJ001-C2", phase: "BOD 25 °C escuro (semanal)" });
    save({ skipSync: true });

    const cultPush = await pushState();
    assert.equal(cultPush.ok, true);
    assert.deepEqual(cultPush.pushedLists, ["cultures"]);
    const cultPatches = mock.calls.filter(c => c.method === "PATCH");
    assert.equal(cultPatches.length, 1);
    assert.match(cultPatches[0].pathname, /\/lists\/cultures$/);
    assert.deepEqual(mock.readShardData("cultures").items.map(x => x.id), ["cu1", "cu2"]);

    // 3. Edit taxa + checklistMeta and delete cu1 -> pushes ONLY those 3 shards with proper tombstone routing
    mock.calls.length = 0;
    getState().cultures = getState().cultures.filter(c => c.id !== "cu1");
    getState().taxa.push({ id: "tx2", workingName: "O. sp. nov. B", mycobank: "MB 851999" });
    getState().checklistMeta.push({ id: "o-araracuarensis", typeExamined: true });
    save({ skipSync: true });

    const multiPush = await pushState();
    assert.equal(multiPush.ok, true);
    assert.deepEqual([...multiPush.pushedLists].sort(), ["checklistMeta", "cultures", "taxa"]);
    const patchedNames = mock.calls
      .filter(c => c.method === "PATCH")
      .map(c => c.pathname.split("/").pop())
      .sort();
    assert.deepEqual(patchedNames, ["checklistMeta", "cultures", "taxa"]);

    assert.deepEqual(mock.readShardData("cultures").items.map(x => x.id), ["cu2"]);
    assert.equal(typeof mock.readShardData("cultures").deleted.cu1, "number");
    assert.deepEqual(mock.readShardData("taxa").items.map(x => x.id), ["tx1", "tx2"]);
    assert.deepEqual(mock.readShardData("taxa").deleted, {});
    assert.deepEqual(
      mock.readShardData("checklistMeta").items.map(x => x.id),
      ["o-neonutans", "o-araracuarensis"],
    );
    assert.deepEqual(mock.readShardData("checklistMeta").deleted, {});
  });

  test("courses and meetings participate in sharded Firestore pull, delta-only push, LWW merge, and per-shard tombstones", async () => {
    const now = Date.now();
    const mock = createMockFirestore({
      shards: {
        courses: {
          items: [
            { id: "crs1", code: "BOT-601", name: "Sistemática de Fungos", credits: 4, status: "em_curso", _u: now - 5000 },
          ],
          deleted: {},
          updatedAt: now - 5000,
        },
        meetings: {
          items: [
            { id: "mtg1", date: "2026-12-03", title: "Alinhamento MS 1", topic: "taxonomia", _u: now - 5000 },
          ],
          deleted: {},
          updatedAt: now - 5000,
        },
      },
    });
    globalThis.fetch = mock.mockFetch;
    saveSession(validSession());

    // 1. Sharded pull adopts courses and meetings shards cleanly
    const pullRes = await pull({ forceAdopt: true });
    assert.equal(pullRes.ok, true);
    assert.equal(pullRes.mode, "sharded");
    assert.deepEqual(pullRes.pushedLists, []);
    assert.deepEqual(getState().courses.map(x => x.id), ["crs1"]);
    assert.deepEqual(getState().meetings.map(x => x.id), ["mtg1"]);

    // 2. Modify ONLY courses -> uploads ONLY /lists/courses
    mock.calls.length = 0;
    getState().courses.push({
      id: "crs2",
      code: "BOT-614",
      name: "Filogenética Molecular",
      credits: 4,
      status: "planejada",
    });
    save({ skipSync: true });

    const crsPush = await pushState();
    assert.equal(crsPush.ok, true);
    assert.deepEqual(crsPush.pushedLists, ["courses"]);
    const crsPatches = mock.calls.filter(c => c.method === "PATCH");
    assert.equal(crsPatches.length, 1);
    assert.match(crsPatches[0].pathname, /\/lists\/courses$/);
    assert.deepEqual(mock.readShardData("courses").items.map(x => x.id), ["crs1", "crs2"]);

    // 3. Delete crs1 and add mtg2 -> uploads ONLY courses & meetings with per-shard tombstone routing
    mock.calls.length = 0;
    getState().courses = getState().courses.filter(c => c.id !== "crs1");
    getState().meetings.push({
      id: "mtg2",
      date: "2026-12-05",
      title: "Planejamento Créditos 2027/1",
      topic: "disciplinas",
      actions: [{ id: "a1", text: "Confirmar matrícula", dueDate: "2026-12-10", done: false }],
    });
    save({ skipSync: true });

    const bothPush = await pushState();
    assert.equal(bothPush.ok, true);
    assert.deepEqual([...bothPush.pushedLists].sort(), ["courses", "meetings"]);
    const patchedNames = mock.calls
      .filter(c => c.method === "PATCH")
      .map(c => c.pathname.split("/").pop())
      .sort();
    assert.deepEqual(patchedNames, ["courses", "meetings"]);

    assert.deepEqual(mock.readShardData("courses").items.map(x => x.id), ["crs2"]);
    assert.equal(typeof mock.readShardData("courses").deleted.crs1, "number");
    assert.deepEqual(mock.readShardData("meetings").items.map(x => x.id), ["mtg1", "mtg2"]);
    assert.deepEqual(mock.readShardData("meetings").deleted, {});

    // 4. Verify LWW merge & tombstone routing for courses and meetings directly
    const merged = mergeStates(
      normalizeState({
        courses: [{ id: "crsA", name: "Old", _u: now - 4000 }],
        meetings: [{ id: "mtgA", title: "Old", _u: now - 4000 }],
      }),
      normalizeState({
        courses: [{ id: "crsA", name: "Newer", _u: now - 1000 }],
        meetings: [],
        _deleted: { mtgA: now - 1000 },
        _delList: { mtgA: "meetings" },
      }),
    );
    assert.equal(merged.courses[0].name, "Newer");
    assert.deepEqual(merged.meetings, []);
    assert.deepEqual(deletedForList(merged, "meetings"), { mtgA: now - 1000 });
    assert.deepEqual(deletedForList(merged, "courses"), {});
  });
});

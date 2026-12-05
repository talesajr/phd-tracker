/* ================= interface, modais, avisos, tema, rail e roteamento ================= */
import { LEGACY_VIEW_MAP, PREF_RAIL_COLLAPSED, PREF_THEME, VIEWS } from "./config.js";
import { closeDrawer, isDrawerOpen, openDrawer, updateDrawer } from "./drawer.js";
import { icon, tripTypeIcon } from "./icons.js";
import { esc } from "./norm.js";
import {
  animateNumbers,
  bindHoverExpand,
  morphThemeIconHTML,
  refreshDynamicIsland,
  renderRollingNumber,
  toggleThemeRadial,
} from "./skiper.js";
import { lsGet, lsSet, mapaAprendido, onSave, save } from "./state.js";

export { icon, tripTypeIcon };
export { openDrawer, updateDrawer, closeDrawer, isDrawerOpen };
export { renderRollingNumber, animateNumbers, bindHoverExpand, refreshDynamicIsland };

export const $ = sel => document.querySelector(sel);
export const $$ = sel => document.querySelectorAll(sel);

/* ================= metadados dos 6 pilares & mapas de compatibilidade ================= */

const PILLAR_META = {
  hoje: { title: "Hoje", sub: "Foco PPG-BOT & Campo" },
  academico: { title: "Acadêmico", sub: "Disciplinas 36 cr., Cronograma & Orientação" },
  acervo: { title: "Acervo", sub: "Coletas, Incubadora BOD 25 °C & Herbários" },
  campo: { title: "Campo", sub: "Expedições, Sítios & Licenças, Sazonalidade & Mapa" },
  pesquisa: { title: "Pesquisa", sub: "Manuscritos MS 1–3, Checklist 40 & Táxons" },
  recursos: { title: "Recursos", sub: "Financiamentos, Custos & Prestação de Contas" },
};

const MORE_SHEET_VIEWS = new Set(["academico", "pesquisa", "recursos"]);

const LEGACY_REDIRECT_SUBS = {
  cron: "cron",
  mapa: "mapa",
};

const SUB_EVENT_BY_VIEW = {
  academico: "phd:acad-sub",
  acervo: "phd:coll-sub",
  campo: "phd:trip-sub",
  pesquisa: "phd:manu-sub",
  recursos: "phd:fund-sub",
};

const SUB_ALIAS_MAP = {
  academico: {
    courses: "courses",
    cursos: "courses",
    disciplinas: "courses",
    cron: "cron",
    cronograma: "cron",
    meetings: "meetings",
    orientacao: "meetings",
    reunioes: "meetings",
  },
  acervo: {
    mine: "mine",
    coletas: "mine",
    cult: "cult",
    bod: "cult",
    culturas: "cult",
    ext: "ext",
    herbarios: "ext",
  },
  campo: {
    expedicoes: "expedicoes",
    locais: "locais",
    sitios: "locais",
    licencas: "licencas",
    quando: "quando",
    mapa: "mapa",
  },
  pesquisa: {
    manu: "manu",
    manuscritos: "manu",
    checklist: "checklist",
    taxa: "taxa",
    taxons: "taxa",
  },
  recursos: {
    grants: "grants",
    financiamentos: "grants",
    orcamento: "orcamento",
    expenses: "orcamento",
    prestacao: "orcamento",
  },
};

/* Fallback para views registradas com nomes legados antes da migração completa dos 6 pilares. */
const CANONICAL_FALLBACK_KEYS = {
  hoje: ["dash"],
  academico: ["cron"],
  acervo: ["coll"],
  campo: ["trip", "mapa"],
  pesquisa: ["manu"],
  recursos: ["fund"],
};

function normalizeSubForView(view, sub) {
  if (!sub) return null;
  const key = String(sub).trim().toLowerCase();
  return SUB_ALIAS_MAP[view]?.[key] || key;
}

function resolveViewTarget(rawName, explicitSub = null) {
  const raw = String(rawName || "").trim();
  let view = raw;
  let sub = explicitSub || null;
  if (LEGACY_VIEW_MAP[raw]) {
    view = LEGACY_VIEW_MAP[raw].view;
    if (!sub && LEGACY_REDIRECT_SUBS[raw]) {
      sub = LEGACY_REDIRECT_SUBS[raw];
    }
  }
  if (!VIEWS.has(view)) view = "hoje";
  return { view, sub: normalizeSubForView(view, sub) };
}

/* ================= confirmação e avisos ================= */

export function confirmDialog(message) {
  return typeof confirm === "function" ? confirm(message) : true;
}

let undoHandler = null;
export function setUndoHandler(fn) {
  undoHandler = typeof fn === "function" ? fn : null;
}

/* Avisos rápidos no rodapé, com "Desfazer" quando fizer sentido. */
let toastTimer = null;
export function toast(msg, comDesfazer = false) {
  let el = $("#toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
    el.addEventListener("click", ev => {
      if (ev.target.closest("[data-toast-undo]")) {
        el.hidden = true;
        undoHandler?.();
      }
    });
  }
  el.innerHTML = `<span>${esc(msg)}</span>${comDesfazer ? `<button type="button" data-toast-undo>Desfazer</button>` : ""}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, comDesfazer ? 8000 : 3500);
}

/* Banner não-bloqueante no topo do conteúdo (ex.: aviso de regras antigas do Firestore). */
const activeNotices = new Map();

function renderNotices() {
  if (typeof document === "undefined") return;
  let box = $("#app-notice");
  if (!box) {
    const main = $("main");
    if (!main) return;
    box = document.createElement("div");
    box.id = "app-notice";
    box.className = "app-notice";
    box.setAttribute("role", "status");
    main.prepend(box);
  }
  if (!activeNotices.size) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  const entries = [...activeNotices.entries()];
  const [id, item] = entries[entries.length - 1];
  box.hidden = false;
  box.innerHTML = `<span class="notice-text">${esc(item.msg)}</span>`
    + (item.dismissible ? `<button type="button" class="notice-close" data-dismiss-notice="${esc(id)}" aria-label="Fechar aviso">${icon("x", { size: 13 })}</button>` : "");
  box.onclick = ev => {
    const btn = ev.target.closest("[data-dismiss-notice]");
    if (btn) hideNotice(btn.dataset.dismissNotice);
  };
}

export function showNotice(msg, { id = "default", dismissible = true } = {}) {
  if (!msg) return;
  activeNotices.set(id, { msg: String(msg), dismissible });
  renderNotices();
}

export function hideNotice(id = "default") {
  if (!activeNotices.has(id)) return;
  activeNotices.delete(id);
  renderNotices();
}

/* ================= tema (Paper-Light padrão + Obsidian-Dark radial reveal) ================= */

function resolveActiveTheme() {
  if (typeof document === "undefined") return "light";
  const explicit = document.documentElement?.dataset?.theme;
  if (explicit === "dark" || explicit === "light") return explicit;
  const saved = lsGet(PREF_THEME);
  return saved === "dark" ? "dark" : "light";
}

function syncThemeButton(tema) {
  if (typeof document === "undefined") return;
  const btn = $("#btn-theme");
  const dark = tema === "dark";
  const label = dark ? "Mudar para tema claro" : "Mudar para tema escuro";
  if (btn) {
    btn.innerHTML = morphThemeIconHTML(dark, { size: 16 });
    btn.dataset.themeIcon = dark ? "dark" : "light";
    btn.title = label;
    if (typeof btn.setAttribute === "function") btn.setAttribute("aria-label", label);
  }
  const mobileThemeTile = document.querySelector('#mobile-more-sheet [data-more-action="theme"]');
  if (mobileThemeTile) {
    mobileThemeTile.innerHTML = `${icon(dark ? "sun" : "moon", { size: 18 })}<span>${dark ? "Tema claro" : "Tema escuro"}</span>`;
  }
}

export function aplicarTema(tema) {
  if (typeof document === "undefined") return;
  const normalized = tema === "dark" ? "dark" : "light";
  const root = document.documentElement;
  root.dataset.theme = normalized;
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => {
    m.content = normalized === "dark" ? "#0b0d11" : "#f8f9fb";
  });
  syncThemeButton(normalized);
}

export function toggleTheme(event = null) {
  const next = resolveActiveTheme() === "dark" ? "light" : "dark";
  toggleThemeRadial(event, () => {
    aplicarTema(next);
    lsSet(PREF_THEME, next);
  });
  return next;
}

let themeInited = false;
export function initTheme() {
  if (themeInited || typeof document === "undefined") return;
  themeInited = true;
  const salvo = lsGet(PREF_THEME);
  // Padrão Paper-Light nítido; respeita "dark" somente quando escolhido pelo usuário
  aplicarTema(salvo === "dark" ? "dark" : "light");
  $("#btn-theme")?.addEventListener("click", e => {
    toggleTheme(e);
  });
}

/* ================= sidebar colapsável & mobile dock / "Mais" sheet ================= */

let railInited = false;
let moreSheetOpen = false;

function setRailCollapsed(collapsed, { persist = true } = {}) {
  if (typeof document === "undefined") return;
  const sidebar = $("#sidebar");
  const shell = $("#app-shell");
  const btn = $("#btn-rail-toggle");
  const on = Boolean(collapsed);
  sidebar?.classList.toggle("is-collapsed", on);
  shell?.classList.toggle("rail-collapsed", on);
  if (btn) {
    const label = on ? "Expandir barra lateral" : "Recolher barra lateral";
    btn.setAttribute("aria-expanded", String(!on));
    btn.setAttribute("aria-label", label);
    btn.title = label;
  }
  if (persist) lsSet(PREF_RAIL_COLLAPSED, on ? "1" : "0");
}

function setMobileMoreOpen(open) {
  if (typeof document === "undefined") return;
  const sheet = $("#mobile-more-sheet");
  const backdrop = $("#mobile-more-backdrop");
  const trigger = $("#btn-mobile-more");
  moreSheetOpen = Boolean(open);
  if (!sheet || !backdrop) return;
  if (moreSheetOpen) {
    backdrop.hidden = false;
    sheet.hidden = false;
    backdrop.setAttribute("aria-hidden", "false");
    void sheet.offsetWidth;
    backdrop.classList.add("open");
    sheet.classList.add("open");
  } else {
    backdrop.classList.remove("open");
    sheet.classList.remove("open");
    backdrop.setAttribute("aria-hidden", "true");
    setTimeout(() => {
      if (!moreSheetOpen) {
        backdrop.hidden = true;
        sheet.hidden = true;
      }
    }, 240);
  }
  trigger?.setAttribute("aria-expanded", String(moreSheetOpen));
}

export function initRail() {
  if (railInited || typeof document === "undefined") return;
  railInited = true;

  const savedCollapsed = lsGet(PREF_RAIL_COLLAPSED) === "1";
  setRailCollapsed(savedCollapsed, { persist: false });

  $("#btn-rail-toggle")?.addEventListener("click", () => {
    const isCollapsed = $("#sidebar")?.classList.contains("is-collapsed");
    setRailCollapsed(!isCollapsed, { persist: true });
  });

  $("#mobile-dock")?.addEventListener("click", e => {
    const viewBtn = e.target?.closest?.("[data-dock-view]");
    if (viewBtn) {
      setMobileMoreOpen(false);
      switchView(viewBtn.dataset.dockView);
      return;
    }
    if (e.target?.closest?.("[data-dock-more]")) {
      setMobileMoreOpen(!moreSheetOpen);
    }
  });

  $("#mobile-more-backdrop")?.addEventListener("click", () => setMobileMoreOpen(false));
  $("#btn-mobile-more-close")?.addEventListener("click", () => setMobileMoreOpen(false));

  $("#mobile-more-sheet")?.addEventListener("click", e => {
    const viewBtn = e.target?.closest?.("[data-more-view]");
    if (viewBtn) {
      setMobileMoreOpen(false);
      switchView(viewBtn.dataset.moreView);
      return;
    }
    const actBtn = e.target?.closest?.("[data-more-action]");
    if (!actBtn) return;
    const action = actBtn.dataset.moreAction;
    setMobileMoreOpen(false);
    if (action === "cmdk") {
      $("#btn-cmdk")?.click();
    } else if (action === "backup") {
      $("#btn-export")?.click();
    } else if (action === "theme") {
      toggleTheme(e);
    }
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && moreSheetOpen) {
      e.preventDefault();
      setMobileMoreOpen(false);
    }
  });
}

/* ================= roteamento e renderização sob demanda por aba ================= */

const registeredViews = new Map(); // name -> { render, onShow, onHide }
const dirtyViews = new Set();
let currentView = "hoje";

function getViewEntries(canonicalName) {
  if (registeredViews.has(canonicalName)) {
    return [[canonicalName, registeredViews.get(canonicalName)]];
  }
  const fallbacks = CANONICAL_FALLBACK_KEYS[canonicalName] || [];
  return fallbacks
    .filter(k => registeredViews.has(k))
    .map(k => [k, registeredViews.get(k)]);
}

export function registerView(name, renderFn, { onShow, onHide } = {}) {
  registeredViews.set(name, { render: renderFn, onShow, onHide });
  dirtyViews.add(name);
  const mapped = LEGACY_VIEW_MAP[name]?.view;
  if (mapped) dirtyViews.add(mapped);
}

export function markDirty(views = "all") {
  if (!views || views === "all") {
    VIEWS.forEach(v => dirtyViews.add(v));
    registeredViews.forEach((_, v) => dirtyViews.add(v));
    return;
  }
  const addOne = v => {
    if (!v) return;
    dirtyViews.add(v);
    const mapped = LEGACY_VIEW_MAP[v]?.view;
    if (mapped) dirtyViews.add(mapped);
  };
  if (typeof views === "string") {
    addOne(views);
    return;
  }
  for (const v of views) addOne(v);
}

export function activeView() {
  return currentView;
}

function runViewRender(name) {
  const entries = getViewEntries(name);
  dirtyViews.delete(name);
  for (const [key, entry] of entries) {
    dirtyViews.delete(key);
    if (!entry || typeof entry.render !== "function") continue;
    try {
      const res = entry.render();
      if (res && typeof res.catch === "function") {
        res.catch(err => console.warn(`Erro ao renderizar aba "${key}":`, err));
      }
    } catch (err) {
      console.warn(`Erro ao renderizar aba "${key}":`, err);
    }
  }
}

export function renderDirty() {
  const fallbacks = CANONICAL_FALLBACK_KEYS[currentView] || [];
  const isDirty = dirtyViews.has(currentView) || fallbacks.some(k => dirtyViews.has(k));
  if (isDirty) {
    runViewRender(currentView);
  }
}

export function renderAll() {
  markDirty("all");
  renderDirty();
  try { refreshDynamicIsland(); } catch {}
}

let fabBoundEl = null;

function bindQuickCaptureFab() {
  if (typeof document === "undefined") return;
  const fab = $("#fab-nova-coleta");
  if (!fab || fabBoundEl === fab || typeof fab.addEventListener !== "function") return;
  fabBoundEl = fab;
  fab.addEventListener("click", () => {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("phd:quick-capture", { detail: { fromView: currentView } }));
    }
  });
}

function closePopoverMenus(except = null) {
  if (typeof document === "undefined") return;
  document.querySelectorAll("details.popover-menu[open]").forEach(menu => {
    if (menu !== except) menu.open = false;
  });
}

let menusInited = false;
export function initMenus() {
  if (menusInited || typeof document === "undefined") return;
  menusInited = true;
  document.addEventListener("click", e => {
    const target = e.target;
    if (!target || typeof target.closest !== "function") return;
    const item = target.closest("details.popover-menu .menu-item");
    if (item) {
      const menu = item.closest("details.popover-menu");
      if (menu) menu.open = false;
      return;
    }
    const summary = target.closest("details.popover-menu > summary");
    if (summary) {
      const menu = summary.closest("details.popover-menu");
      closePopoverMenus(menu);
      return;
    }
    if (!target.closest("details.popover-menu")) {
      closePopoverMenus();
    }
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    const openMenus = [...document.querySelectorAll("details.popover-menu[open]")];
    if (!openMenus.length) return;
    const active = document.activeElement;
    openMenus.forEach(menu => {
      const shouldFocus = active && typeof menu.contains === "function" && menu.contains(active);
      menu.open = false;
      if (shouldFocus) menu.querySelector("summary")?.focus?.();
    });
  });
}

function syncNavChrome(view) {
  if (typeof document === "undefined") return;
  document.querySelectorAll("#tabs button[data-view]").forEach(b => {
    const active = b.dataset.view === view;
    b.classList.toggle("active", active);
    if (active) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });

  const isMoreView = MORE_SHEET_VIEWS.has(view);
  document.querySelectorAll("#mobile-dock [data-dock-view]").forEach(b => {
    b.classList.toggle("active", b.dataset.dockView === view);
  });
  const moreBtn = $("#btn-mobile-more");
  if (moreBtn) moreBtn.classList.toggle("active", isMoreView);

  document.querySelectorAll("#mobile-more-sheet [data-more-view]").forEach(b => {
    b.classList.toggle("active", b.dataset.moreView === view);
  });

  document.querySelectorAll("section.view").forEach(v => {
    v.classList.toggle("active", v.id === "view-" + view);
  });

  const meta = PILLAR_META[view] || PILLAR_META.hoje;
  const titleEl = $("#topbar-title");
  const subEl = $("#topbar-sub");
  if (titleEl) titleEl.textContent = meta.title;
  if (subEl) subEl.textContent = meta.sub;
}

export function switchView(rawName, { updateHash = true, sub = null, detail = null } = {}) {
  const { view, sub: targetSub } = resolveViewTarget(rawName, sub);
  const prevView = currentView;
  if (prevView !== view) {
    for (const [, prevEntry] of getViewEntries(prevView)) {
      if (prevEntry && typeof prevEntry.onHide === "function") {
        try { prevEntry.onHide(); } catch {}
      }
    }
  }
  currentView = view;
  if (typeof document !== "undefined") {
    closePopoverMenus();
    if (moreSheetOpen) setMobileMoreOpen(false);
    syncNavChrome(view);
    bindQuickCaptureFab();
    if (prevView !== view && typeof window !== "undefined" && typeof window.scrollTo === "function") {
      try { window.scrollTo(0, 0); } catch {}
    }
  }
  if (updateHash && typeof location !== "undefined" && location.hash !== "#" + view) {
    try { history.pushState(null, "", "#" + view); } catch { location.hash = view; }
  }
  if (targetSub && SUB_EVENT_BY_VIEW[view] && typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
    const payload = detail && typeof detail === "object" ? { ...detail, sub: targetSub } : targetSub;
    window.dispatchEvent(new CustomEvent(SUB_EVENT_BY_VIEW[view], { detail: payload }));
  }

  const fallbacks = CANONICAL_FALLBACK_KEYS[view] || [];
  const needsRender = dirtyViews.has(view) || fallbacks.some(k => dirtyViews.has(k));
  if (needsRender) {
    runViewRender(view);
  } else {
    for (const [, entry] of getViewEntries(view)) {
      if (entry && typeof entry.onShow === "function") {
        try {
          const res = entry.onShow();
          if (res && typeof res.catch === "function") res.catch(() => {});
        } catch {}
      }
    }
  }
  try { refreshDynamicIsland(); } catch {}
}

export const setView = switchView;

let routerInited = false;
export function initRouter() {
  if (routerInited || typeof document === "undefined") return;
  routerInited = true;
  initMenus();
  initRail();
  bindQuickCaptureFab();
  syncNavChrome(currentView);
  $("#tabs")?.addEventListener("click", e => {
    const btn = e.target.closest("button[data-view]");
    if (!btn) return;
    switchView(btn.dataset.view);
  });
  const sincronizarHash = () => {
    const v = location.hash.replace(/^#/, "");
    const target = VIEWS.has(v) || LEGACY_VIEW_MAP[v] ? v : "hoje";
    switchView(target, { updateHash: false });
  };
  window.addEventListener("hashchange", sincronizarHash);
  window.addEventListener("popstate", sincronizarHash);
}

/* Mantém a marcação de abas sujas e a Dynamic Island sincronizadas com save({ views }). */
onSave(({ views }) => {
  if (views) markDirty(views);
  try { refreshDynamicIsland(); } catch {}
});

/* ================= GPS para formulários (coletas e localidades) ================= */
/* Sob o dossel a primeira leitura do GPS é a pior: escuta por até 30 s, fica com a
 * melhor (menor erro) e para sozinho ao chegar em ±10 m. Mantém Wake Lock ativo
 * durante a captura e permite fixar manualmente a leitura atual a qualquer momento. */
let gpsWatch = null;
let gpsTimer = null;
let gpsWakeLock = null;
let gpsStopCleanup = null;
let gpsSessionId = 0;

function releaseWakeLock() {
  const lock = gpsWakeLock;
  gpsWakeLock = null;
  if (lock && typeof lock.release === "function") {
    try { Promise.resolve(lock.release()).catch(() => {}); } catch {}
  }
}

function acquireWakeLock(sessionId) {
  if (typeof navigator === "undefined" || !navigator.wakeLock || typeof navigator.wakeLock.request !== "function") return;
  try {
    Promise.resolve(navigator.wakeLock.request("screen"))
      .then(sentinel => {
        if (sessionId !== gpsSessionId || gpsWatch === null) {
          if (sentinel && typeof sentinel.release === "function") {
            Promise.resolve(sentinel.release()).catch(() => {});
          }
          return;
        }
        gpsWakeLock = sentinel;
      })
      .catch(() => {});
  } catch {}
}

export function pararGPS() {
  if (gpsWatch !== null && typeof navigator !== "undefined" && navigator.geolocation) {
    navigator.geolocation.clearWatch(gpsWatch);
  }
  clearTimeout(gpsTimer);
  gpsWatch = null;
  gpsTimer = null;
  releaseWakeLock();
  const cleanup = gpsStopCleanup;
  gpsStopCleanup = null;
  if (typeof cleanup === "function") {
    try { cleanup(); } catch {}
  }
}

export function capturarGPS(statusEl, onFix, opts = {}) {
  const isLegacyModal = statusEl === undefined && onFix === undefined;
  const targetStatus = isLegacyModal
    ? $('#modal-fields [data-status="gps"]')
    : (typeof statusEl === "string" ? $(statusEl) : statusEl);
  const options = opts && typeof opts === "object" ? opts : {};
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 30000;
  const targetAcc = Number.isFinite(options.targetAcc) && options.targetAcc > 0 ? options.targetAcc : 10;

  const msg = t => { if (targetStatus) targetStatus.textContent = t; };
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    msg("GPS indisponível neste navegador.");
    return { stop: () => {} };
  }

  pararGPS();
  const sessionId = ++gpsSessionId;
  let melhor = Infinity;
  let lastFix = null;

  const fixHandler = typeof onFix === "function"
    ? onFix
    : fix => {
        const f = n => $(`#modal-fields [name=${n}]`);
        if (!f("lat")) return false; // janela fechada
        f("lat").value = fix.lat.toFixed(6);
        f("lon").value = fix.lon.toFixed(6);
        if (f("gpsAcc")) f("gpsAcc").value = String(fix.acc);
        if (fix.alt != null && f("alt")) f("alt").value = String(fix.alt);
        return true;
      };

  const stop = (manual = true) => {
    if (sessionId !== gpsSessionId) return;
    const wasActive = gpsWatch !== null || gpsTimer !== null;
    pararGPS();
    if (manual && wasActive) {
      const altTxt = lastFix && lastFix.alt != null ? ` · ${lastFix.alt} m alt.` : "";
      msg(lastFix ? `±${lastFix.acc} m${altTxt} (fixado)` : "busca de GPS interrompida");
      if (typeof options.onStop === "function") {
        try { options.onStop(lastFix); } catch {}
      }
    }
  };

  // Botão "Parar / usar atual" (externo via opts.stopBtn ou inline ao lado de statusEl)
  const extBtn = options.stopBtn
    ? (typeof options.stopBtn === "string" ? $(options.stopBtn) : options.stopBtn)
    : null;
  if (extBtn && typeof extBtn.addEventListener === "function") {
    const onStopClick = () => stop(true);
    extBtn.hidden = false;
    if ("disabled" in extBtn) extBtn.disabled = false;
    extBtn.addEventListener("click", onStopClick);
    gpsStopCleanup = () => {
      extBtn.removeEventListener("click", onStopClick);
      extBtn.hidden = true;
    };
  } else if (
    options.showStop !== false
    && targetStatus
    && targetStatus.parentNode
    && typeof document !== "undefined"
    && typeof document.createElement === "function"
  ) {
    targetStatus.parentNode.querySelector?.("[data-gps-stop]")?.remove?.();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn ghost sm gps-stop-btn";
    if (btn.dataset) btn.dataset.gpsStop = "1";
    btn.textContent = "Parar / usar atual";
    if (btn.style) btn.style.marginLeft = "6px";
    if (typeof btn.addEventListener === "function") {
      btn.addEventListener("click", () => stop(true));
    }
    if (typeof targetStatus.insertAdjacentElement === "function") {
      targetStatus.insertAdjacentElement("afterend", btn);
    } else if (typeof targetStatus.parentNode.insertBefore === "function") {
      targetStatus.parentNode.insertBefore(btn, targetStatus.nextSibling || null);
    }
    gpsStopCleanup = () => { btn.remove?.(); };
  }

  msg("buscando sinal…");
  gpsWatch = navigator.geolocation.watchPosition(pos => {
    if (sessionId !== gpsSessionId) return;
    const rawAcc = pos.coords.accuracy;
    if (rawAcc >= melhor) return;
    melhor = rawAcc;
    const rawAlt = pos.coords.altitude;
    const fix = {
      lat: Number(pos.coords.latitude.toFixed(6)),
      lon: Number(pos.coords.longitude.toFixed(6)),
      acc: Math.round(rawAcc),
      alt: rawAlt != null && Number.isFinite(rawAlt) ? Math.round(rawAlt) : null,
    };
    lastFix = fix;
    const keepGoing = fixHandler(fix);
    if (keepGoing === false) { pararGPS(); return; }
    const altTxt = fix.alt != null ? ` · ${fix.alt} m alt.` : "";
    msg(rawAcc <= targetAcc ? `±${fix.acc} m${altTxt} ✓` : `±${fix.acc} m${altTxt} — refinando…`);
    if (rawAcc <= targetAcc) pararGPS();
  }, err => {
    if (sessionId !== gpsSessionId) return;
    msg(err.code === 1 ? "permissão de localização negada" : "sem sinal de GPS — tente de novo em área mais aberta");
    pararGPS();
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs });

  acquireWakeLock(sessionId);

  gpsTimer = setTimeout(() => {
    if (sessionId !== gpsSessionId) return;
    pararGPS();
    const secs = Math.round(timeoutMs / 1000);
    const altTxt = lastFix && lastFix.alt != null ? ` · ${lastFix.alt} m alt.` : "";
    msg(lastFix ? `±${lastFix.acc} m${altTxt} (melhor leitura em ${secs} s)` : `sem sinal de GPS em ${secs} s`);
  }, timeoutMs);

  return { stop: () => stop(true) };
}

/* ================= modal genérico ================= */

let modalCtx = null;
let modalInited = false;

export function getModalElement() {
  return $("#modal");
}

export function closeModal() {
  pararGPS();
  const dlg = $("#modal");
  if (dlg && dlg.open) dlg.close();
}

export function initModal() {
  if (modalInited || typeof document === "undefined") return;
  modalInited = true;
  const modal = $("#modal");
  const fieldsEl = $("#modal-fields");
  if (!modal || !fieldsEl) return;

  fieldsEl.addEventListener("click", e => {
    const btn = e.target.closest("[data-action]");
    if (btn) modalCtx?.onAction?.(btn.dataset.action);
  });

  $("#modal-cancel")?.addEventListener("click", () => modal.close());

  fieldsEl.addEventListener("change", e => {
    if (e.target.name !== "host") return;
    const sel = $("#modal-fields [name=hostGroup]");
    if (!sel || sel.value) return;
    const g = mapaAprendido(e.target.value);
    if (!g) return;
    if (![...sel.options].some(o => o.value === g)) sel.add(new Option(g, g));
    sel.value = g;
    sel.classList.remove("ajustado");
    requestAnimationFrame(() => sel.classList.add("ajustado"));
  });

  // coordenada digitada à mão: a precisão do GPS deixa de valer
  fieldsEl.addEventListener("input", e => {
    if (e.isTrusted && (e.target.name === "lat" || e.target.name === "lon")) {
      const acc = $("#modal-fields [name=gpsAcc]");
      if (acc) acc.value = "";
    }
  });

  modal.addEventListener("close", pararGPS);

  $("#modal-delete")?.addEventListener("click", () => {
    if (modalCtx?.onDelete && confirmDialog("Excluir este item?")) {
      const views = modalCtx.saveViews || "all";
      const dirtyLists = modalCtx.dirtyLists;
      modalCtx.onDelete();
      modal.close();
      save({ dirtyLists, views });
      markDirty(views);
      renderDirty();
    }
  });

  $("#modal-form")?.addEventListener("submit", e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = Object.fromEntries(fd.entries());
    // campos de múltipla escolha viram lista (o hidden vazio garante a chave mesmo sem nada marcado)
    new Set([...e.target.querySelectorAll("[data-multi]")].map(i => i.name)).forEach(n => {
      data[n] = fd.getAll(n).filter(Boolean);
    });
    const res = modalCtx?.onSave?.(data);
    if (res === false) return; // validação falhou: mantém janela aberta sem salvar
    const views = modalCtx?.saveViews || "all";
    const dirtyLists = modalCtx?.dirtyLists;
    modal.close();
    if (res !== "noop") {
      save({ dirtyLists, views });
      markDirty(views);
      renderDirty();
    }
  });
}

export function openModal({ title, fields, values = {}, onSave, onDelete, onAction, onOpen, dirtyLists, saveViews }) {
  initModal();
  const modal = $("#modal");
  $("#modal-title").textContent = title;
  const wrap = $("#modal-fields");
  wrap.innerHTML = "";
  const frag = typeof document.createDocumentFragment === "function" ? document.createDocumentFragment() : wrap;
  // campos com `more: true` vão para uma seção recolhível "Mais campos"
  let mais = null;
  let maisBody = null;
  const pend = new Map(); // container -> linha de dois campos esperando o par
  const destino = f => {
    if (!f.more) return frag;
    if (!mais) {
      mais = document.createElement("details");
      mais.className = "mais-campos";
      mais.innerHTML = `<summary>Mais campos</summary><div class="mais-corpo"></div>`;
      maisBody = mais.querySelector(".mais-corpo");
    }
    return maisBody;
  };
  const fechar = c => { if (pend.get(c)) { c.appendChild(pend.get(c)); pend.delete(c); } };
  fields.forEach(f => {
    const alvo = destino(f);
    const div = document.createElement("div");
    div.className = "field";
    const val = values[f.key] ?? f.default ?? "";
    let ctrl;
    if (f.type === "select") {
      const opt = o => `<option value="${esc(o[0])}" ${o[0] === val ? "selected" : ""}>${esc(o[1])}</option>`;
      const conhecidos = f.groups ? Object.values(f.groups).flat() : f.options.map(o => o[0]);
      // valor vindo de planilha que não está na lista: mantém como opção para não se perder
      const extra = val && !conhecidos.includes(val) ? opt([val, val + " (da planilha)"]) : "";
      const inner = f.groups
        ? `<option value="">—</option>` + extra + Object.entries(f.groups).map(([g, list]) => `<optgroup label="${esc(g)}">${list.map(v => opt([v, v])).join("")}</optgroup>`).join("")
        : extra + f.options.map(opt).join("");
      ctrl = `<select name="${f.key}">${inner}</select>`;
    } else if (f.type === "button") {
      fechar(alvo);
      div.innerHTML = `<button type="button" class="btn ghost sm" data-action="${esc(f.key)}">${esc(f.label)}</button>`
        + (f.status ? ` <span class="acao-status" data-status="${esc(f.key)}"></span>` : "");
      alvo.appendChild(div);
      return;
    } else if (f.type === "checks") {
      const marcados = new Set(Array.isArray(val) ? val : []);
      ctrl = f.options.length
        ? `<div class="checks">${f.options.map(([v, r, dica]) => `<label class="checkline"><input type="checkbox" name="${f.key}" value="${esc(v)}" data-multi
            ${marcados.has(v) ? "checked" : ""}> ${esc(r)}${dica ? ` <span class="coords">${esc(dica)}</span>` : ""}</label>`).join("")}</div>`
          + `<input type="hidden" name="${f.key}" value="" data-multi>`
        : `<div class="coords">${esc(f.vazio || "Nada para escolher.")}</div>`;
    } else if (f.type === "textarea") {
      ctrl = `<textarea name="${f.key}" ${f.required ? "required" : ""}>${esc(val)}</textarea>`;
    } else {
      ctrl = `<input name="${f.key}" type="${f.type || "text"}" value="${esc(val)}" ${f.step ? `step="${f.step}"` : ""}
        ${f.inputmode ? `inputmode="${f.inputmode}"` : ""} ${f.required ? "required" : ""}>`;
    }
    div.innerHTML = `<label>${esc(f.label)}</label>${ctrl}`;
    if (f.half) {
      if (pend.get(alvo)) { pend.get(alvo).appendChild(div); alvo.appendChild(pend.get(alvo)); pend.delete(alvo); }
      else { const row = document.createElement("div"); row.className = "row2"; row.appendChild(div); pend.set(alvo, row); }
    } else {
      fechar(alvo);
      alvo.appendChild(div);
    }
  });
  fechar(frag);
  if (mais) { fechar(maisBody); frag.appendChild(mais); }
  if (frag !== wrap) wrap.appendChild(frag);
  $("#modal-delete").style.display = onDelete ? "" : "none";
  modalCtx = { onSave, onDelete, onAction, dirtyLists, saveViews };
  modal.showModal();
  if (onOpen) onOpen(wrap);
}

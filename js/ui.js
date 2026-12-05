/* ================= interface, modais, avisos, tema e roteamento ================= */
import { PREF_THEME, VIEWS } from "./config.js";
import { icon, tripTypeIcon } from "./icons.js";
import { esc } from "./norm.js";
import { lsGet, lsSet, mapaAprendido, onSave, save } from "./state.js";

export { icon, tripTypeIcon };

export const $ = sel => document.querySelector(sel);
export const $$ = sel => document.querySelectorAll(sel);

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

/* ================= tema ================= */

function resolveActiveTheme() {
  if (typeof document === "undefined") return "light";
  const explicit = document.documentElement?.dataset?.theme;
  if (explicit === "dark" || explicit === "light") return explicit;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    try {
      if (window.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
    } catch {}
  }
  try {
    const cs = typeof getComputedStyle === "function" ? getComputedStyle(document.documentElement).colorScheme : "";
    if (cs && cs.includes("dark")) return "dark";
  } catch {}
  return "light";
}

function syncThemeButton(tema) {
  if (typeof document === "undefined") return;
  const btn = $("#btn-theme");
  if (!btn) return;
  const dark = tema === "dark";
  btn.innerHTML = icon(dark ? "sun" : "moon", { size: 15 });
  const label = dark ? "Mudar para tema claro" : "Mudar para tema escuro";
  btn.title = label;
  if (typeof btn.setAttribute === "function") btn.setAttribute("aria-label", label);
}

export function aplicarTema(tema) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (tema === "light" || tema === "dark") {
    root.dataset.theme = tema;
    document.querySelectorAll('meta[name="theme-color"]').forEach(m => {
      m.content = tema === "dark" ? "#101412" : "#fcfbf7";
    });
    syncThemeButton(tema);
  }
}

let themeInited = false;
export function initTheme() {
  if (themeInited || typeof document === "undefined") return;
  themeInited = true;
  const salvo = lsGet(PREF_THEME);
  if (salvo === "light" || salvo === "dark") {
    aplicarTema(salvo);
  } else {
    syncThemeButton(resolveActiveTheme());
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      try {
        const mq = window.matchMedia("(prefers-color-scheme: dark)");
        mq.addEventListener?.("change", () => {
          if (!document.documentElement?.dataset?.theme) {
            syncThemeButton(mq.matches ? "dark" : "light");
          }
        });
      } catch {}
    }
  }
  $("#btn-theme")?.addEventListener("click", () => {
    const next = resolveActiveTheme() === "dark" ? "light" : "dark";
    aplicarTema(next);
    lsSet(PREF_THEME, next);
  });
}

/* ================= roteamento e renderização sob demanda por aba ================= */

const registeredViews = new Map(); // name -> { render, onShow, onHide }
const dirtyViews = new Set();
let currentView = "dash";

export function registerView(name, renderFn, { onShow, onHide } = {}) {
  registeredViews.set(name, { render: renderFn, onShow, onHide });
  dirtyViews.add(name);
}

export function markDirty(views = "all") {
  if (!views || views === "all") {
    VIEWS.forEach(v => dirtyViews.add(v));
    registeredViews.forEach((_, v) => dirtyViews.add(v));
    return;
  }
  if (typeof views === "string") {
    dirtyViews.add(views);
    return;
  }
  for (const v of views) dirtyViews.add(v);
}

export function activeView() {
  return currentView;
}

function runViewRender(name) {
  const entry = registeredViews.get(name);
  if (!entry || typeof entry.render !== "function") return;
  dirtyViews.delete(name);
  try {
    const res = entry.render();
    if (res && typeof res.catch === "function") {
      res.catch(err => console.warn(`Erro ao renderizar aba "${name}":`, err));
    }
  } catch (err) {
    console.warn(`Erro ao renderizar aba "${name}":`, err);
  }
}

export function renderDirty() {
  if (dirtyViews.has(currentView)) {
    runViewRender(currentView);
  }
}

export function renderAll() {
  markDirty("all");
  renderDirty();
}

const FAB_VIEWS = new Set(["dash", "coll", "mapa"]);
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

function syncQuickCaptureFab(view) {
  if (typeof document === "undefined") return;
  const fab = $("#fab-nova-coleta");
  if (!fab) return;
  const show = FAB_VIEWS.has(view);
  fab.hidden = !show;
  if (typeof fab.setAttribute === "function") {
    fab.setAttribute("aria-hidden", show ? "false" : "true");
  }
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

export function switchView(view, { updateHash = true } = {}) {
  if (!VIEWS.has(view)) view = "dash";
  const prevView = currentView;
  if (prevView !== view) {
    const prevEntry = registeredViews.get(prevView);
    if (prevEntry && typeof prevEntry.onHide === "function") {
      try { prevEntry.onHide(); } catch {}
    }
  }
  currentView = view;
  if (typeof document !== "undefined") {
    closePopoverMenus();
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("active", b.dataset.view === view));
    document.querySelectorAll("section.view").forEach(v => v.classList.toggle("active", v.id === "view-" + view));
    bindQuickCaptureFab();
    syncQuickCaptureFab(view);
  }
  if (updateHash && typeof location !== "undefined" && location.hash !== "#" + view) {
    try { history.pushState(null, "", "#" + view); } catch { location.hash = view; }
  }
  if (dirtyViews.has(view)) {
    runViewRender(view);
  } else {
    const entry = registeredViews.get(view);
    if (entry && typeof entry.onShow === "function") {
      try {
        const res = entry.onShow();
        if (res && typeof res.catch === "function") res.catch(() => {});
      } catch {}
    }
  }
}

export const setView = switchView;

let routerInited = false;
export function initRouter() {
  if (routerInited || typeof document === "undefined") return;
  routerInited = true;
  initMenus();
  bindQuickCaptureFab();
  syncQuickCaptureFab(currentView);
  $("#tabs")?.addEventListener("click", e => {
    const btn = e.target.closest("button");
    if (!btn) return;
    switchView(btn.dataset.view);
  });
  const sincronizarHash = () => {
    const v = location.hash.replace(/^#/, "");
    switchView(VIEWS.has(v) ? v : "dash", { updateHash: false });
  };
  window.addEventListener("hashchange", sincronizarHash);
  window.addEventListener("popstate", sincronizarHash);
}

/* Mantém a marcação de abas sujas sincronizada com dicas passadas a save({ views }). */
onSave(({ views }) => {
  if (views) markDirty(views);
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

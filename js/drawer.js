/* ================= Side-Peek Drawer & Mobile Bottom Sheet =================
 * Primitiva reutilizável estilo Notion/Skiper:
 * - Desktop: slide-in lateral direito (460px; 680px expandido via ⤢ ou wide:true)
 * - Mobile (<= 768px): bottom sheet deslizante (90dvh) com alça de arraste
 * DAG estritamente acíclico: importa SOMENTE ./icons.js. */
import { icon } from "./icons.js";

const CLOSE_TRANSITION_MS = 360;

let openState = false;
let wideState = false;
let activeOnClose = null;
let prevFocusEl = null;
let hideTimer = null;
let globalKeyBound = false;

const boundBackdrops = new WeakSet();
const boundDrawers = new WeakSet();

function prefersReducedMotion() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function buildDrawerShellHTML() {
  return `
    <div class="side-peek-handle" data-drawer-handle aria-hidden="true"><span></span></div>
    <header class="side-peek-head" id="side-peek-head">
      <div class="side-peek-titles">
        <div class="side-peek-eyebrow" id="side-peek-eyebrow" hidden></div>
        <h2 class="side-peek-title" id="side-peek-title"></h2>
        <div class="side-peek-subtitle" id="side-peek-subtitle" hidden></div>
      </div>
      <div class="side-peek-actions">
        <button type="button" class="iconbtn side-peek-expand" id="side-peek-expand"
          aria-label="Expandir painel" aria-pressed="false" title="Expandir painel (680px)">
          ${icon("maximize", { size: 15 })}
        </button>
        <button type="button" class="iconbtn side-peek-close" id="side-peek-close"
          aria-label="Fechar painel" title="Fechar (Esc)">
          ${icon("x", { size: 16 })}
        </button>
      </div>
    </header>
    <div class="side-peek-body" id="side-peek-body"></div>
    <footer class="side-peek-foot" id="side-peek-foot" hidden></footer>
  `;
}

function syncExpandButton(drawer) {
  const btn = drawer?.querySelector("#side-peek-expand");
  if (!btn) return;
  btn.innerHTML = icon(wideState ? "minimize" : "maximize", { size: 15 });
  const label = wideState ? "Recolher painel (460px)" : "Expandir painel (680px)";
  btn.title = label;
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-pressed", wideState ? "true" : "false");
}

function bindGlobalEscape() {
  if (globalKeyBound || typeof document === "undefined") return;
  globalKeyBound = true;
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || !openState) return;
    // Nunca fecha o drawer por baixo de um <dialog open> nativo ou da paleta ⌘K aberta
    if (document.querySelector("dialog[open]")) return;
    if (document.querySelector("#cmdk-backdrop.open")) return;
    e.preventDefault();
    closeDrawer();
  });
}

function bindDrawerEvents(backdrop, drawer) {
  bindGlobalEscape();

  if (backdrop && !boundBackdrops.has(backdrop)) {
    boundBackdrops.add(backdrop);
    backdrop.addEventListener("click", () => {
      if (openState) closeDrawer();
    });
  }

  if (drawer && !boundDrawers.has(drawer)) {
    boundDrawers.add(drawer);

    drawer.addEventListener("click", e => {
      const target = e.target;
      if (!target || typeof target.closest !== "function") return;
      if (target.closest("#side-peek-close") || target.closest("[data-close-drawer]")) {
        e.preventDefault();
        closeDrawer();
        return;
      }
      if (target.closest("#side-peek-expand")) {
        e.preventDefault();
        setDrawerWide(!wideState);
      }
    });

    // Arraste para baixo na alça do bottom sheet (mobile <= 768px)
    let touchStartY = null;
    let touchDeltaY = 0;

    drawer.addEventListener("touchstart", e => {
      if (!openState || !e.touches || e.touches.length !== 1) return;
      if (typeof window !== "undefined" && window.innerWidth > 768) return;
      const handle = e.target?.closest?.("[data-drawer-handle], #side-peek-head");
      if (!handle) return;
      touchStartY = e.touches[0].clientY;
      touchDeltaY = 0;
    }, { passive: true });

    drawer.addEventListener("touchmove", e => {
      if (touchStartY === null || !e.touches || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - touchStartY;
      touchDeltaY = dy > 0 ? dy : 0;
      if (touchDeltaY > 0) {
        drawer.style.transition = "none";
        drawer.style.transform = `translateY(${Math.round(touchDeltaY)}px)`;
      }
    }, { passive: true });

    const endTouch = () => {
      if (touchStartY === null) return;
      const shouldClose = touchDeltaY > 88;
      touchStartY = null;
      touchDeltaY = 0;
      drawer.style.transition = "";
      drawer.style.transform = "";
      if (shouldClose) closeDrawer();
    };
    drawer.addEventListener("touchend", endTouch, { passive: true });
    drawer.addEventListener("touchcancel", endTouch, { passive: true });
  }
}

function ensureDrawerDOM() {
  if (typeof document === "undefined" || !document.body) return null;

  let backdrop = document.getElementById("side-peek-backdrop");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "side-peek-backdrop";
    backdrop.className = "side-peek-backdrop";
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.hidden = true;
    document.body.appendChild(backdrop);
  } else {
    backdrop.classList.add("side-peek-backdrop");
  }

  let drawer = document.getElementById("side-peek");
  if (!drawer) {
    drawer = document.createElement("aside");
    drawer.id = "side-peek";
    drawer.className = "side-peek";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-modal", "true");
    drawer.setAttribute("aria-labelledby", "side-peek-title");
    drawer.setAttribute("aria-hidden", "true");
    drawer.tabIndex = -1;
    drawer.hidden = true;
    drawer.innerHTML = buildDrawerShellHTML();
    document.body.appendChild(drawer);
  } else {
    drawer.classList.add("side-peek");
    if (!drawer.getAttribute("role")) drawer.setAttribute("role", "dialog");
    if (!drawer.getAttribute("aria-modal")) drawer.setAttribute("aria-modal", "true");
    if (!drawer.getAttribute("aria-labelledby")) drawer.setAttribute("aria-labelledby", "side-peek-title");
    if (!drawer.querySelector("#side-peek-body") || !drawer.querySelector("#side-peek-foot")) {
      drawer.innerHTML = buildDrawerShellHTML();
    }
  }

  bindDrawerEvents(backdrop, drawer);

  return {
    backdrop,
    drawer,
    eyebrowEl: drawer.querySelector("#side-peek-eyebrow"),
    titleEl: drawer.querySelector("#side-peek-title"),
    subtitleEl: drawer.querySelector("#side-peek-subtitle"),
    bodyEl: drawer.querySelector("#side-peek-body"),
    footEl: drawer.querySelector("#side-peek-foot"),
  };
}

function applyHeaderAndContent(els, opts, { preserveScroll = false } = {}) {
  const { eyebrowEl, titleEl, subtitleEl, bodyEl, footEl } = els;

  if (eyebrowEl && opts.eyebrow !== undefined) {
    const text = String(opts.eyebrow ?? "").trim();
    eyebrowEl.textContent = text;
    eyebrowEl.hidden = !text;
  }

  if (titleEl) {
    if (opts.titleHTML !== undefined && opts.titleHTML !== null) {
      titleEl.innerHTML = String(opts.titleHTML);
    } else if (opts.title !== undefined) {
      titleEl.textContent = String(opts.title ?? "");
    }
  }

  if (subtitleEl) {
    if (opts.subtitleHTML !== undefined && opts.subtitleHTML !== null) {
      const html = String(opts.subtitleHTML).trim();
      subtitleEl.innerHTML = html;
      subtitleEl.hidden = !html;
    } else if (opts.subtitle !== undefined) {
      const text = String(opts.subtitle ?? "").trim();
      subtitleEl.textContent = text;
      subtitleEl.hidden = !text;
    }
  }

  if (bodyEl && opts.bodyHTML !== undefined) {
    const prevScroll = preserveScroll ? bodyEl.scrollTop : 0;
    bodyEl.innerHTML = String(opts.bodyHTML ?? "");
    bodyEl.scrollTop = prevScroll;
  }

  if (footEl && opts.footerHTML !== undefined) {
    const html = String(opts.footerHTML ?? "").trim();
    footEl.innerHTML = html;
    footEl.hidden = !html;
  }
}

function drawerControlApi(els) {
  return {
    close: closeDrawer,
    update: updateDrawer,
    setWide: setDrawerWide,
    getBody: () => els.bodyEl,
    getFooter: () => els.footEl,
  };
}

export function setDrawerWide(wide) {
  const els = ensureDrawerDOM();
  wideState = Boolean(wide);
  if (!els) return wideState;
  els.drawer.classList.toggle("is-wide", wideState);
  els.drawer.dataset.wide = wideState ? "true" : "false";
  syncExpandButton(els.drawer);
  return wideState;
}

export function isDrawerOpen() {
  return openState;
}

export function getDrawerElements() {
  return ensureDrawerDOM();
}

export function openDrawer({
  title = "",
  subtitle = "",
  eyebrow = "",
  titleHTML = null,
  subtitleHTML = null,
  bodyHTML = "",
  footerHTML = "",
  wide = false,
  onMount = null,
  onClose = null,
} = {}) {
  const els = ensureDrawerDOM();
  if (!els) return null;

  if (hideTimer !== null) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }

  const wasOpen = openState;
  if (wasOpen && typeof activeOnClose === "function") {
    const prevClose = activeOnClose;
    activeOnClose = null;
    try { prevClose({ replaced: true }); } catch {}
  }

  if (!wasOpen && typeof document !== "undefined") {
    prevFocusEl = document.activeElement && document.activeElement !== document.body
      ? document.activeElement
      : null;
  }

  activeOnClose = typeof onClose === "function" ? onClose : null;
  openState = true;
  setDrawerWide(Boolean(wide));

  applyHeaderAndContent(
    els,
    { title, subtitle, eyebrow, titleHTML, subtitleHTML, bodyHTML, footerHTML },
    { preserveScroll: false },
  );

  els.backdrop.hidden = false;
  els.drawer.hidden = false;
  els.backdrop.setAttribute("aria-hidden", "false");
  els.drawer.setAttribute("aria-hidden", "false");
  els.drawer.dataset.open = "true";
  document.body.classList.add("side-peek-open");

  if (!wasOpen) {
    // Força layout inicial fora da tela para disparar a transição spring suavemente
    void els.drawer.offsetWidth;
    const activate = () => {
      if (!openState) return;
      els.backdrop.classList.add("open");
      els.drawer.classList.add("open");
    };
    if (prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
      activate();
    } else {
      requestAnimationFrame(activate);
    }
  } else {
    els.backdrop.classList.add("open");
    els.drawer.classList.add("open");
  }

  const api = drawerControlApi(els);
  if (typeof onMount === "function") {
    try {
      onMount(els.bodyEl, els.footEl, api);
    } catch (err) {
      console.warn("Erro em onMount do drawer:", err);
    }
  }

  if (!wasOpen) {
    try {
      const autoTarget = els.drawer.querySelector("[autofocus], [data-drawer-focus]");
      if (autoTarget && typeof autoTarget.focus === "function") {
        autoTarget.focus({ preventScroll: true });
      } else if (typeof els.drawer.focus === "function") {
        els.drawer.focus({ preventScroll: true });
      }
    } catch {}
  }

  return api;
}

export function updateDrawer({
  title,
  subtitle,
  eyebrow,
  titleHTML,
  subtitleHTML,
  bodyHTML,
  footerHTML,
  wide,
  onMount,
  onClose,
} = {}) {
  if (!openState) return false;
  const els = ensureDrawerDOM();
  if (!els) return false;

  if (wide !== undefined) setDrawerWide(Boolean(wide));
  if (onClose !== undefined) {
    activeOnClose = typeof onClose === "function" ? onClose : null;
  }

  applyHeaderAndContent(
    els,
    { title, subtitle, eyebrow, titleHTML, subtitleHTML, bodyHTML, footerHTML },
    { preserveScroll: true },
  );

  if (typeof onMount === "function") {
    try {
      onMount(els.bodyEl, els.footEl, drawerControlApi(els));
    } catch (err) {
      console.warn("Erro em onMount ao atualizar drawer:", err);
    }
  }
  return true;
}

export function closeDrawer() {
  if (!openState) return false;
  openState = false;

  const els = ensureDrawerDOM();
  if (els) {
    els.backdrop.classList.remove("open");
    els.drawer.classList.remove("open");
    els.backdrop.setAttribute("aria-hidden", "true");
    els.drawer.setAttribute("aria-hidden", "true");
    delete els.drawer.dataset.open;
    els.drawer.style.transition = "";
    els.drawer.style.transform = "";
    document.body.classList.remove("side-peek-open");

    if (hideTimer !== null) clearTimeout(hideTimer);
    const finalizeHide = () => {
      hideTimer = null;
      if (openState) return;
      els.backdrop.hidden = true;
      els.drawer.hidden = true;
    };
    if (prefersReducedMotion()) {
      finalizeHide();
    } else {
      hideTimer = setTimeout(finalizeHide, CLOSE_TRANSITION_MS);
    }
  }

  const cb = activeOnClose;
  activeOnClose = null;
  if (typeof cb === "function") {
    try { cb({ replaced: false }); } catch (err) {
      console.warn("Erro em onClose do drawer:", err);
    }
  }

  const restore = prevFocusEl;
  prevFocusEl = null;
  if (restore && restore.isConnected && typeof restore.focus === "function") {
    try { restore.focus({ preventScroll: true }); } catch {}
  }

  return true;
}

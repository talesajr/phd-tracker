/* ================= Skiper UI Free Primitives (Zero-Dep Vanilla ES) =================
 * Componentes tateis de produção para a Abordagem D:
 * - skiper2:  Dynamic Island (#dynamic-island) — Idle | BOD | GPS | Campo
 * - skiper37: Animated Number Flow (odômetro rolante em [data-roll-val])
 * - skiper26 + skiper4: Circular Reveal Theme Toggle (View Transitions API) + ícone morph
 * - skiper35: Hover-Expand Interactive Panels (.hx-deck > .hx-panel)
 * - ⌘K Command Palette (#cmdk-backdrop / #cmdk-dialog) com busca sem acentos
 *
 * DAG estritamente acíclico: importa SOMENTE ./icons.js, ./norm.js, ./state.js e ./config.js.
 * Comunicação com views via callbacks (handlers) ou CustomEvent("phd:nav" / "phd:action"). */
import { API_ON, TOKEN_KEY, TRIP_STATUS } from "./config.js";
import { icon, tripTypeIcon } from "./icons.js";
import { diffDaysISO, esc, fmtDate, hojeLocal, normBusca } from "./norm.js";
import {
  dueCultures,
  lsGet,
  permitsForTrip,
  siteById,
  sitesDaViagem,
  state,
  viagemEncerrada,
} from "./state.js";

const DEFAULT_CHECKLIST_BASE = 20;
const ISLAND_MODES = ["idle", "bod", "gps", "campo"];
const ISLAND_MODE_LABELS = {
  idle: "Idle",
  bod: "BOD",
  gps: "GPS",
  campo: "Campo",
};

function prefersReducedMotion() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function dispatchWindowEvent(name, detail) {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function" || typeof CustomEvent !== "function") {
    return;
  }
  try {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  } catch {}
}

function resolveEl(target) {
  if (!target || typeof document === "undefined") return null;
  if (typeof target === "string") return document.querySelector(target);
  return target;
}

/* ============================================================================
 * 1. SKIPER37 — ANIMATED NUMBER FLOW (ROLLING ODOMETER DIGITS)
 * ============================================================================ */

const lastRollByKey = new Map();
const DIGITS_0_9 = Array.from({ length: 10 }, (_, d) => `<span class="nf-digit">${d}</span>`).join("");

function buildRollingSlotsHTML(str) {
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch >= "0" && ch <= "9") {
      const d = Number(ch);
      out += `<span class="nf-slot" aria-hidden="true"><span class="nf-track" style="transform:translateY(-${d * 10}%)">${DIGITS_0_9}</span></span>`;
    } else {
      out += `<span class="nf-sep" aria-hidden="true">${esc(ch)}</span>`;
    }
  }
  return out;
}

function sameDigitShape(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const da = a[i] >= "0" && a[i] <= "9";
    const db = b[i] >= "0" && b[i] <= "9";
    if (da !== db) return false;
    if (!da && a[i] !== b[i]) return false;
  }
  return true;
}

function setTracksToString(el, str) {
  const tracks = el.querySelectorAll(".nf-track");
  let ti = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch >= "0" && ch <= "9" && tracks[ti]) {
      tracks[ti].style.transform = `translateY(-${Number(ch) * 10}%)`;
      ti++;
    }
  }
}

export function renderRollingNumber(val, { cls = "", key = "" } = {}) {
  const str = String(val ?? "");
  const safeCls = String(cls || "").replace(/[^a-zA-Z0-9_\-\s]/g, "").trim();
  const className = safeCls ? `nf-wrap ${safeCls}` : "nf-wrap";
  const keyAttr = key ? ` data-roll-key="${esc(key)}"` : "";
  if (prefersReducedMotion()) {
    return `<span class="${className}" data-roll-val="${esc(str)}"${keyAttr}>${esc(str)}</span>`;
  }
  return `<span class="${className}" data-roll-val="${esc(str)}"${keyAttr} aria-label="${esc(str)}">${buildRollingSlotsHTML(str)}</span>`;
}

function animateSingleNumber(el, reduced) {
  if (!el || !el.dataset) return;
  const next = String(el.dataset.rollVal ?? el.textContent ?? "");
  const rollKey = el.dataset.rollKey || el.id || "";

  if (reduced) {
    el.textContent = next;
    el.dataset.rollRendered = next;
    el.removeAttribute("aria-label");
    if (rollKey) lastRollByKey.set(rollKey, next);
    return;
  }

  el.classList.add("nf-wrap");
  el.setAttribute("aria-label", next);

  const alreadyRendered = el.dataset.rollRendered;
  const hasTracks = el.querySelector(".nf-track") !== null;
  const prevFromKey = rollKey && lastRollByKey.has(rollKey) ? lastRollByKey.get(rollKey) : null;
  const prevFromAttr = el.dataset.rollFrom;
  const prev = alreadyRendered !== undefined
    ? alreadyRendered
    : (prevFromAttr !== undefined ? String(prevFromAttr) : prevFromKey);

  // Sem mudança de valor: garante estrutura pronta e memoriza valor atual
  if (prev === next || prev === null) {
    if (!hasTracks) {
      el.innerHTML = buildRollingSlotsHTML(next);
    } else if (alreadyRendered === undefined) {
      setTracksToString(el, next);
    }
    el.dataset.rollRendered = next;
    if (rollKey) lastRollByKey.set(rollKey, next);
    return;
  }

  // Valor mudou: anima suavemente de prev -> next
  if (hasTracks && alreadyRendered !== undefined && sameDigitShape(prev, next)) {
    setTracksToString(el, next);
  } else {
    // Recria tambores começando nos dígitos anteriores (ou 0 onde cresceu o nº de dígitos)
    const startDigits = sameDigitShape(prev, next)
      ? prev
      : next.replace(/\d/g, "0");
    el.innerHTML = buildRollingSlotsHTML(startDigits);
    void el.offsetWidth;
    const applyNext = () => {
      if (el.dataset.rollVal === next) setTracksToString(el, next);
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(applyNext);
    } else {
      applyNext();
    }
  }

  el.dataset.rollRendered = next;
  if (prevFromAttr !== undefined) delete el.dataset.rollFrom;
  if (rollKey) lastRollByKey.set(rollKey, next);
}

export function animateNumbers(rootEl) {
  if (typeof document === "undefined") return;
  const root = resolveEl(rootEl) || document;
  const reduced = prefersReducedMotion();
  const targets = [];
  if (root !== document && typeof root.matches === "function" && root.matches("[data-roll-val]")) {
    targets.push(root);
  }
  if (typeof root.querySelectorAll === "function") {
    root.querySelectorAll("[data-roll-val]").forEach(el => targets.push(el));
  }
  for (let i = 0; i < targets.length; i++) {
    animateSingleNumber(targets[i], reduced);
  }
}

export function updateRollingNumber(el, nextVal) {
  const target = resolveEl(el);
  if (!target) return;
  target.dataset.rollVal = String(nextVal ?? "");
  animateSingleNumber(target, prefersReducedMotion());
}

/* ============================================================================
 * 2. SKIPER26 + SKIPER4 — CIRCULAR REVEAL THEME TOGGLE & MORPHING ICON
 * ============================================================================ */

let themeMaskSeq = 0;

export function morphThemeIconHTML(isDark = false, { size = 16 } = {}) {
  const px = Number.isFinite(Number(size)) && Number(size) > 0 ? Number(size) : 16;
  const maskId = `sk-theme-moon-mask-${++themeMaskSeq}`;
  return `<svg viewBox="0 0 24 24" width="${px}" height="${px}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="ico sk-theme-svg" data-theme-icon="${isDark ? "dark" : "light"}">
    <defs>
      <mask id="${maskId}">
        <rect x="0" y="0" width="24" height="24" fill="white" />
        <circle class="moon-cut" cx="17" cy="7" r="6" fill="black" />
      </mask>
    </defs>
    <circle class="sun-core" cx="12" cy="12" r="5" fill="currentColor" stroke="none" mask="url(#${maskId})" />
    <g class="sun-rays">
      <path d="M12 2v2"/><path d="M12 20v2"/>
      <path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/>
      <path d="M2 12h2"/><path d="M20 12h2"/>
      <path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>
    </g>
  </svg>`;
}

function getRevealOrigin(event) {
  if (typeof window === "undefined") return { x: 0, y: 0 };
  if (event && typeof event.clientX === "number" && typeof event.clientY === "number" && (event.clientX > 0 || event.clientY > 0)) {
    return { x: event.clientX, y: event.clientY };
  }
  const el = (event && typeof event.getBoundingClientRect === "function")
    ? event
    : (event?.currentTarget?.getBoundingClientRect ? event.currentTarget
      : event?.target?.closest?.("button, a") || event?.target || (typeof document !== "undefined" ? document.getElementById("btn-theme") : null));
  if (el && typeof el.getBoundingClientRect === "function") {
    const r = el.getBoundingClientRect();
    if (r.width > 0 || r.height > 0) {
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  }
  return { x: Math.max(24, window.innerWidth - 36), y: 28 };
}

export function toggleThemeRadial(event, applyThemeFn) {
  if (typeof applyThemeFn !== "function") return;
  if (typeof document === "undefined" || typeof window === "undefined") {
    applyThemeFn();
    return;
  }

  if (prefersReducedMotion() || typeof document.startViewTransition !== "function") {
    applyThemeFn();
    return;
  }

  const { x, y } = getRevealOrigin(event);
  const endRadius = Math.ceil(Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  ));

  const root = document.documentElement;
  root.style.setProperty("--vt-x", `${Math.round(x)}px`);
  root.style.setProperty("--vt-y", `${Math.round(y)}px`);
  root.style.setProperty("--vt-r", `${endRadius}px`);
  root.classList.add("theme-transitioning");

  try {
    const transition = document.startViewTransition(() => {
      applyThemeFn();
    });
    if (transition && transition.ready && typeof transition.ready.then === "function") {
      transition.ready.then(() => {
        if (typeof root.animate === "function") {
          root.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${endRadius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 480,
              easing: "cubic-bezier(0.32, 0.72, 0, 1)",
              pseudoElement: "::view-transition-new(root)",
            },
          );
        }
      }).catch(() => {});
    }
    if (transition && transition.finished && typeof transition.finished.finally === "function") {
      transition.finished.finally(() => {
        root.classList.remove("theme-transitioning");
      });
    } else {
      setTimeout(() => root.classList.remove("theme-transitioning"), 540);
    }
  } catch {
    root.classList.remove("theme-transitioning");
    applyThemeFn();
  }
}

/* ============================================================================
 * 3. SKIPER35 — HOVER-EXPAND INTERACTIVE PANELS (.hx-deck > .hx-panel)
 * ============================================================================ */

const boundHoverDecks = new WeakMap();

function getDirectHxPanels(deck) {
  if (!deck || !deck.children) return [];
  const out = [];
  for (let i = 0; i < deck.children.length; i++) {
    const child = deck.children[i];
    if (child.classList && child.classList.contains("hx-panel")) out.push(child);
  }
  return out;
}

function canDesktopHoverExpand() {
  if (typeof window === "undefined") return false;
  if (window.innerWidth <= 768) return false;
  if (typeof window.matchMedia !== "function") return true;
  try {
    return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  } catch {
    return true;
  }
}

export function bindHoverExpand(deckEl, { activeIndex = 0, onActivate = null } = {}) {
  const deck = resolveEl(deckEl);
  if (!deck) return null;

  const activatePanel = (panel, { notify = true } = {}) => {
    const panels = getDirectHxPanels(deck);
    const idx = panels.indexOf(panel);
    if (idx < 0) return;
    let changed = false;
    panels.forEach((p, i) => {
      const active = i === idx;
      if (p.classList.contains("is-active") !== active) changed = true;
      p.classList.toggle("is-active", active);
      p.setAttribute("aria-expanded", active ? "true" : "false");
      p.dataset.hxActive = active ? "true" : "false";
    });
    if (changed && notify) {
      const cb = boundHoverDecks.get(deck)?.onActivate;
      if (typeof cb === "function") {
        try { cb(panel, idx); } catch {}
      }
    }
  };

  // Garante tabindex acessível e exatamente 1 painel ativo inicialmente
  const initPanels = getDirectHxPanels(deck);
  initPanels.forEach(p => {
    const tag = String(p.tagName || "").toUpperCase();
    if (tag !== "BUTTON" && tag !== "A" && !p.hasAttribute("tabindex")) {
      p.setAttribute("tabindex", "0");
    }
  });
  const existingActive = initPanels.find(p => p.classList.contains("is-active"));
  const initial = existingActive || initPanels[activeIndex] || initPanels[0];
  if (initial) activatePanel(initial, { notify: false });

  const prevBinding = boundHoverDecks.get(deck);
  if (prevBinding) {
    prevBinding.onActivate = onActivate;
    return prevBinding.api;
  }

  const findOwnedPanel = target => {
    if (!target || typeof target.closest !== "function") return null;
    const panel = target.closest(".hx-panel");
    return panel && panel.parentElement === deck ? panel : null;
  };

  const onPointerOver = e => {
    if (e.pointerType !== "mouse" || !canDesktopHoverExpand()) return;
    const panel = findOwnedPanel(e.target);
    if (panel) activatePanel(panel);
  };

  const onClick = e => {
    const panel = findOwnedPanel(e.target);
    if (panel) activatePanel(panel);
  };

  const onFocusIn = e => {
    const panel = findOwnedPanel(e.target);
    if (panel) activatePanel(panel);
  };

  const onKeyDown = e => {
    const panel = findOwnedPanel(e.target);
    if (!panel || e.target !== panel) return;
    const panels = getDirectHxPanels(deck);
    if (panels.length < 2) return;
    const idx = panels.indexOf(panel);
    let nextIdx = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = (idx + 1) % panels.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = (idx - 1 + panels.length) % panels.length;
    } else if (e.key === "Enter" || e.key === " ") {
      activatePanel(panel);
      return;
    }
    if (nextIdx >= 0) {
      e.preventDefault();
      activatePanel(panels[nextIdx]);
      panels[nextIdx].focus?.();
    }
  };

  deck.addEventListener("pointerover", onPointerOver);
  deck.addEventListener("click", onClick);
  deck.addEventListener("focusin", onFocusIn);
  deck.addEventListener("keydown", onKeyDown);

  const api = {
    activate: indexOrEl => {
      const panels = getDirectHxPanels(deck);
      const p = typeof indexOrEl === "number" ? panels[indexOrEl] : indexOrEl;
      if (p) activatePanel(p);
    },
    destroy: () => {
      deck.removeEventListener("pointerover", onPointerOver);
      deck.removeEventListener("click", onClick);
      deck.removeEventListener("focusin", onFocusIn);
      deck.removeEventListener("keydown", onKeyDown);
      boundHoverDecks.delete(deck);
    },
  };

  boundHoverDecks.set(deck, { onActivate, api });
  return api;
}

/* ============================================================================
 * 4. SKIPER2 — DYNAMIC ISLAND (#dynamic-island: Idle | BOD | GPS | Campo)
 * ============================================================================ */

let islandContainer = null;
let islandHandlers = {};
let islandMode = "idle";
let islandFlash = "";
let islandFlashTimer = null;
let islandSyncOverride = null;
let islandGlobalBound = false;
const boundIslandContainers = new WeakSet();

// Estado real do watchPosition (inicia APENAS ao entrar em "gps", para ao sair!)
const islandGps = {
  watchId: null,
  status: "idle", // "idle" | "searching" | "locked" | "error" | "unsupported"
  fix: null,      // { lat, lon, acc, alt, ts }
  errorMsg: "",
};

function stopIslandGPS() {
  if (islandGps.watchId !== null && typeof navigator !== "undefined" && navigator.geolocation) {
    try { navigator.geolocation.clearWatch(islandGps.watchId); } catch {}
  }
  islandGps.watchId = null;
  if (islandGps.status === "searching") islandGps.status = "idle";
}

function startIslandGPS() {
  stopIslandGPS();
  islandGps.errorMsg = "";
  if (islandGps.fix && Date.now() - islandGps.fix.ts > 120_000) {
    islandGps.fix = null;
  }
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    islandGps.status = "unsupported";
    islandGps.errorMsg = "GPS indisponível neste navegador";
    return;
  }
  islandGps.status = islandGps.fix ? "locked" : "searching";
  try {
    islandGps.watchId = navigator.geolocation.watchPosition(
      pos => {
        if (islandMode !== "gps") {
          stopIslandGPS();
          return;
        }
        const rawAlt = pos.coords.altitude;
        islandGps.fix = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lon: Number(pos.coords.longitude.toFixed(6)),
          acc: Math.round(pos.coords.accuracy),
          alt: rawAlt != null && Number.isFinite(rawAlt) ? Math.round(rawAlt) : null,
          ts: Date.now(),
        };
        islandGps.status = "locked";
        islandGps.errorMsg = "";
        renderDynamicIslandContent();
      },
      err => {
        if (islandMode !== "gps") {
          stopIslandGPS();
          return;
        }
        islandGps.status = "error";
        islandGps.errorMsg = err && err.code === 1
          ? "Permissão de localização negada"
          : "Sem sinal GPS — tente em área mais aberta";
        stopIslandGPS();
        renderDynamicIslandContent();
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 25000 },
    );
  } catch {
    islandGps.status = "error";
    islandGps.errorMsg = "Não foi possível iniciar o GPS";
  }
}

function resolveIslandSync() {
  if (typeof islandHandlers.getSyncStatus === "function") {
    try {
      const res = islandHandlers.getSyncStatus();
      if (typeof res === "string") {
        const map = {
          ok: { tone: "ok", label: "salvo" },
          pending: { tone: "pending", label: "salvando…" },
          err: { tone: "err", label: "erro" },
          offline: { tone: "offline", label: "offline" },
        };
        if (map[res]) return map[res];
      } else if (res && typeof res === "object" && res.tone) {
        return { tone: res.tone, label: res.label || res.tone };
      }
    } catch {}
  }

  if (islandSyncOverride) return islandSyncOverride;

  if (typeof document !== "undefined") {
    const badge = document.getElementById("sync-badge");
    if (badge && badge.style.display !== "none") {
      if (badge.classList.contains("err")) return { tone: "err", label: "erro" };
      if (badge.classList.contains("offline")) return { tone: "offline", label: "offline" };
      if (badge.classList.contains("pending")) return { tone: "pending", label: "salvando…" };
      if (badge.classList.contains("ok")) return { tone: "ok", label: "salvo" };
    }
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { tone: "offline", label: "offline" };
  }
  if (!API_ON || !lsGet(TOKEN_KEY)) {
    return { tone: "offline", label: "offline" };
  }
  return { tone: "ok", label: "salvo" };
}

function getNextUpcomingTrip() {
  const hoje = hojeLocal();
  const trips = (state.trips || []).filter(t => t && !viagemEncerrada(t));
  if (!trips.length) return null;

  const isFutureOrActive = t => {
    if (!t.start) return true;
    const start = String(t.start).slice(0, 10);
    const end = t.end ? String(t.end).slice(0, 10) : start;
    return end >= hoje;
  };

  const candidates = trips.filter(isFutureOrActive);
  if (!candidates.length) return null;

  const rank = t => {
    const isField = t.type === "campo" ? 0 : 1;
    const st = t.status === "confirmada" ? 0 : t.status === "planejada" ? 1 : 2;
    return isField * 10 + st;
  };

  candidates.sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return String(a.start || "9999-99-99").localeCompare(String(b.start || "9999-99-99"));
  });

  return candidates[0];
}

function compactTripName(title) {
  let s = String(title || "Expedição").trim();
  s = s.replace(/^(?:Expedi[cç][aã]o|Sa[ií]da(?:\s+de\s+campo)?|Campo|Visita\s+ao?)\s+/i, "").trim();
  const cut = s.split(/\s+[—–-]\s+/)[0].trim();
  if (cut.length >= 4) s = cut;
  if (s.length > 18) s = s.slice(0, 17).trimEnd() + "…";
  return s || "Expedição";
}

function computeTripPermitBadge(trip) {
  if (!trip) return { tone: "neutral", label: "Sem licença" };
  const linked = permitsForTrip(trip, { includeUmbrella: true });
  const hoje = hojeLocal();
  const refDate = (trip.start && String(trip.start).slice(0, 10)) || hoje;

  const isValid = p => p && p.status === "aprovada" && (!p.validTo || String(p.validTo).slice(0, 10) >= refDate);
  const approved = linked.filter(isValid);
  const expired = linked.filter(p => p && (p.status === "expirada" || (p.status === "aprovada" && p.validTo && String(p.validTo).slice(0, 10) < refDate)));
  const pending = linked.filter(p => p && (p.status === "solicitada" || p.status === "renovacao" || p.status === "em_preparo"));

  if (!linked.length && !(state.permits || []).length) {
    if (trip.sisbio && trip.sisgen) return { tone: "ok", label: "SISBIO + SisGen ✓" };
    if (trip.sisbio) return { tone: "warn", label: "SISBIO ✓ · falta SisGen" };
    if (trip.sisgen) return { tone: "warn", label: "SisGen ✓ · falta SISBIO" };
    return { tone: "warn", label: "Sem licença" };
  }

  if (expired.length) return { tone: "err", label: `Licença vencida (${expired.length})` };
  if (approved.length && !pending.length) {
    const siteIds = sitesDaViagem(trip).ids;
    const sites = siteIds.map(siteById).filter(Boolean);
    const hasUnapprovedSite = sites.some(s => s.stage !== "acesso_aberto" && !approved.some(p => Array.isArray(p.siteIds) && p.siteIds.includes(s.id)));
    if (!hasUnapprovedSite) return { tone: "ok", label: `Licenças ok (${approved.length})` };
    return { tone: "warn", label: `${approved.length} ok · falta local` };
  }
  if (pending.length) return { tone: "info", label: `Licença em curso (${pending.length})` };
  return { tone: "warn", label: "Licenças pendentes" };
}

function computeTripChecklist(trip) {
  if (typeof islandHandlers.getTripChecklistProgress === "function") {
    try {
      const res = islandHandlers.getTripChecklistProgress(trip);
      if (res && Number.isFinite(res.done) && Number.isFinite(res.total)) return res;
    } catch {}
  }
  const extras = Array.isArray(trip?.checklistExtra) ? trip.checklistExtra : [];
  const doneSet = new Set(Array.isArray(trip?.checklistDone) ? trip.checklistDone : []);
  const total = DEFAULT_CHECKLIST_BASE + extras.length;
  return { done: Math.min(doneSet.size, total), total };
}

function getPendingCount() {
  if (typeof islandHandlers.getQueueCount === "function") {
    try {
      const n = Number(islandHandlers.getQueueCount());
      if (Number.isFinite(n) && n >= 0) return n;
    } catch {}
  }
  return dueCultures().length;
}

function buildIslandInnerHTML() {
  const hoje = hojeLocal();
  const nextTrip = getNextUpcomingTrip();

  if (islandMode === "idle") {
    const sync = resolveIslandSync();
    const pending = getPendingCount();
    let tripLabel = "Sem viagens";
    if (nextTrip) {
      const short = compactTripName(nextTrip.title);
      if (nextTrip.start) {
        const days = diffDaysISO(hoje, String(nextTrip.start).slice(0, 10));
        if (days !== null && days <= 0) tripLabel = `${short} hoje`;
        else if (days !== null) tripLabel = `${short} em ${days}d`;
        else tripLabel = short;
      } else {
        tripLabel = short;
      }
    }
    const pendLabel = pending === 1 ? "pendência" : "pendências";
    return `
      <div class="di-row di-idle">
        <span class="di-sync">
          <span class="di-dot is-${esc(sync.tone)}" aria-hidden="true"></span>
          <span class="di-sync-label">${esc(sync.label)}</span>
        </span>
        <span class="di-sep" aria-hidden="true">·</span>
        <span class="di-meta">${renderRollingNumber(pending, { key: "di-pending" })} ${pendLabel}</span>
        <span class="di-sep di-hide-xs" aria-hidden="true">·</span>
        <span class="di-trip-pill di-hide-xs">${esc(tripLabel)}</span>
        <span class="di-caret" aria-hidden="true">${icon("chevronDown", { size: 13 })}</span>
      </div>
    `;
  }

  if (islandMode === "bod") {
    const due = dueCultures(hoje);
    const activeTotal = (state.cultures || []).filter(c => c && !String(c.phase || "").startsWith("Encerrada")).length;
    if (!due.length) {
      const subText = islandFlash
        ? islandFlash
        : (activeTotal > 0 ? `${activeTotal} cultura(s) monitorada(s) · sem placas vencidas` : "Nenhuma placa pendente hoje");
      return `
        <div class="di-row di-expanded">
          <div class="di-lead">
            <span class="di-badge-ico is-ok">${icon("checkCircle", { size: 16 })}</span>
            <div class="di-copy">
              <div class="di-title">Incubadora 25 °C em dia ✓</div>
              <div class="di-sub">${esc(subText)}</div>
            </div>
          </div>
          <div class="di-actions">
            <button type="button" class="di-btn is-ghost" data-di-action="open-bod">Abrir BOD</button>
          </div>
        </div>
      `;
    }

    const top = due[0];
    const info = top.info || {};
    const toneCls = info.isOverdue ? "is-err" : "is-warn";
    const statusTxt = info.isOverdue
      ? `atrasada ${info.daysSinceCheck ?? 0}d`
      : info.subcultureDue
        ? "repique próximo"
        : info.isWeek12Prompt
          ? "decisão Sem 12"
          : "checar hoje";
    const extraTxt = due.length > 1 ? ` · +${due.length - 1} na fila` : "";
    const subLine = islandFlash
      ? `${islandFlash} · Próx.: ${top.media || "Meio padrão"}`
      : `${top.media || "Meio padrão"} · ${statusTxt}${extraTxt}`;

    return `
      <div class="di-row di-expanded">
        <div class="di-lead">
          <span class="di-badge-ico ${toneCls}">${icon("flask", { size: 16 })}</span>
          <div class="di-copy">
            <div class="di-title">${esc(top.code || "Cultura")} · Sem ${info.week || 1}/12</div>
            <div class="di-sub">${esc(subLine)}</div>
          </div>
        </div>
        <div class="di-actions">
          <button type="button" class="di-btn is-accent" data-di-action="bod-check" data-cult-id="${esc(top.id)}">✓ Checar</button>
          <button type="button" class="di-btn is-ghost" data-di-action="open-bod" data-cult-id="${esc(top.id)}">Abrir BOD</button>
        </div>
      </div>
    `;
  }

  if (islandMode === "gps") {
    const fix = islandGps.fix;
    let title = "Buscando sinal GPS…";
    let sub = "Aguardando fix sob dossel (alta precisão)";
    let badgeTone = "is-info";

    if (islandGps.status === "locked" && fix) {
      title = `${fix.lat.toFixed(5)}, ${fix.lon.toFixed(5)} · ±${fix.acc}m`;
      const altTxt = fix.alt != null ? ` · ${fix.alt} m alt.` : "";
      sub = (fix.acc <= 10 ? "Sinal preciso travado" : "Refinando precisão ao vivo") + altTxt;
      badgeTone = fix.acc <= 15 ? "is-ok" : "is-warn";
    } else if (islandGps.status === "error" || islandGps.status === "unsupported") {
      title = islandGps.errorMsg || "GPS indisponível";
      sub = "Você ainda pode registrar a coleta manualmente";
      badgeTone = "is-err";
    }

    return `
      <div class="di-row di-expanded">
        <div class="di-lead">
          <span class="di-badge-ico ${badgeTone} ${islandGps.status === "searching" ? "is-pulsing" : ""}">${icon("crosshair", { size: 16 })}</span>
          <div class="di-copy">
            <div class="di-title di-mono">${esc(title)}</div>
            <div class="di-sub">${esc(sub)}</div>
          </div>
        </div>
        <div class="di-actions">
          <button type="button" class="di-btn is-light" data-di-action="gps-save">+ Salvar coleta</button>
        </div>
      </div>
    `;
  }

  // islandMode === "campo"
  if (!nextTrip) {
    return `
      <div class="di-row di-expanded">
        <div class="di-lead">
          <span class="di-badge-ico is-info">${icon("compass", { size: 16 })}</span>
          <div class="di-copy">
            <div class="di-title">Nenhuma expedição planejada</div>
            <div class="di-sub">Planeje uma saída de campo ou visita a herbário</div>
          </div>
        </div>
        <div class="di-actions">
          <button type="button" class="di-btn is-info" data-di-action="open-campo">Abrir Campo</button>
        </div>
      </div>
    `;
  }

  const permit = computeTripPermitBadge(nextTrip);
  const chk = computeTripChecklist(nextTrip);
  const dateTxt = nextTrip.start ? fmtDate(nextTrip.start) : "Data a definir";
  const statusLabel = TRIP_STATUS[nextTrip.status]?.[1] || nextTrip.status || "";

  return `
    <div class="di-row di-expanded">
      <div class="di-lead">
        <span class="di-badge-ico is-info">${tripTypeIcon(nextTrip.type, { size: 16 })}</span>
        <div class="di-copy">
          <div class="di-title">${esc(nextTrip.title || "Expedição")} · ${esc(dateTxt)}</div>
          <div class="di-sub">
            <span class="di-pill is-${esc(permit.tone)}">${esc(permit.label)}</span>
            <span>· Checklist ${renderRollingNumber(chk.done, { key: "di-trip-chk" })}/${chk.total}${statusLabel ? ` · ${esc(statusLabel)}` : ""}</span>
          </div>
        </div>
      </div>
      <div class="di-actions">
        <button type="button" class="di-btn is-info" data-di-action="open-trip" data-trip-id="${esc(nextTrip.id)}">Abrir Dossiê</button>
      </div>
    </div>
  `;
}

function renderDynamicIslandContent() {
  if (!islandContainer) return;
  const island = islandContainer.querySelector("#dynamic-island");
  if (!island) return;

  island.dataset.state = islandMode;
  island.classList.toggle("is-expanded", islandMode !== "idle");
  island.setAttribute("aria-expanded", islandMode !== "idle" ? "true" : "false");

  const contentEl = island.querySelector(".di-content");
  if (contentEl) {
    contentEl.innerHTML = buildIslandInnerHTML();
    animateNumbers(contentEl);
  }

  islandContainer.querySelectorAll("[data-di-mode]").forEach(btn => {
    const active = btn.dataset.diMode === islandMode;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function ensureIslandShell() {
  if (!islandContainer) return;
  let island = islandContainer.querySelector("#dynamic-island");
  if (!island) {
    const switcherBtns = ISLAND_MODES.map(m => (
      `<button type="button" class="di-mode-btn${m === islandMode ? " is-active" : ""}" data-di-mode="${m}" aria-pressed="${m === islandMode ? "true" : "false"}">${ISLAND_MODE_LABELS[m]}</button>`
    )).join("");
    islandContainer.innerHTML = `
      <div class="di-wrap" id="dynamic-island-wrap">
        <div id="dynamic-island" class="dynamic-island" data-state="${islandMode}" role="region" aria-label="Central rápida Dynamic Island" aria-expanded="false">
          <div class="di-content"></div>
        </div>
        <div class="di-switcher" role="group" aria-label="Modos do Dynamic Island">
          ${switcherBtns}
        </div>
      </div>
    `;
  } else if (!island.querySelector(".di-content")) {
    const div = document.createElement("div");
    div.className = "di-content";
    island.appendChild(div);
  }
}

export function getDynamicIslandState() {
  return islandMode;
}

export function setDynamicIslandState(nextMode, { flash = "" } = {}) {
  const normalized = ISLAND_MODES.includes(nextMode) ? nextMode : "idle";
  const prev = islandMode;
  if (prev === "gps" && normalized !== "gps") {
    stopIslandGPS();
  }
  islandMode = normalized;
  if (flash) {
    islandFlash = String(flash);
    if (islandFlashTimer !== null) clearTimeout(islandFlashTimer);
    islandFlashTimer = setTimeout(() => {
      islandFlash = "";
      islandFlashTimer = null;
      renderDynamicIslandContent();
    }, 2400);
  } else if (prev !== normalized) {
    islandFlash = "";
  }
  if (normalized === "gps" && prev !== "gps") {
    startIslandGPS();
  }
  renderDynamicIslandContent();
  return islandMode;
}

function smartExpandIsland() {
  if (dueCultures().length > 0) {
    setDynamicIslandState("bod");
  } else if (getNextUpcomingTrip()) {
    setDynamicIslandState("campo");
  } else {
    setDynamicIslandState("gps");
  }
}

function handleIslandAction(actionBtn) {
  const action = actionBtn.dataset.diAction;
  if (action === "bod-check") {
    const cultId = actionBtn.dataset.cultId || "";
    if (!cultId) return;
    if (typeof islandHandlers.onQuickCheckBOD === "function") {
      islandHandlers.onQuickCheckBOD(cultId);
    } else {
      dispatchWindowEvent("phd:action", { action: "quick-check-bod", id: cultId, source: "island" });
    }
    const cult = (state.cultures || []).find(c => c && c.id === cultId);
    setDynamicIslandState("bod", { flash: `✓ ${cult?.code || "Placa"} checada hoje!` });
    return;
  }

  if (action === "open-bod") {
    const cultId = actionBtn.dataset.cultId || "";
    setDynamicIslandState("idle");
    if (typeof islandHandlers.onOpenBOD === "function") {
      islandHandlers.onOpenBOD(cultId);
    } else if (typeof islandHandlers.onNavigate === "function") {
      islandHandlers.onNavigate("acervo", "cult", { focusId: cultId });
    } else {
      dispatchWindowEvent("phd:nav", { view: "acervo", sub: "cult", focusId: cultId, source: "island" });
    }
    return;
  }

  if (action === "gps-save") {
    const payload = islandGps.fix
      ? { lat: islandGps.fix.lat, lon: islandGps.fix.lon, acc: islandGps.fix.acc, alt: islandGps.fix.alt }
      : { lat: null, lon: null, acc: null, alt: null };
    setDynamicIslandState("idle");
    if (typeof islandHandlers.onQuickCaptureGPS === "function") {
      islandHandlers.onQuickCaptureGPS(payload);
    } else {
      dispatchWindowEvent("phd:action", { action: "quick-capture-gps", ...payload, source: "island" });
    }
    return;
  }

  if (action === "open-trip") {
    const tripId = actionBtn.dataset.tripId || "";
    setDynamicIslandState("idle");
    if (typeof islandHandlers.onOpenTrip === "function") {
      islandHandlers.onOpenTrip(tripId);
    } else {
      dispatchWindowEvent("phd:action", { action: "open-trip", id: tripId, view: "campo", sub: "expedicoes", source: "island" });
    }
    return;
  }

  if (action === "open-campo") {
    setDynamicIslandState("idle");
    if (typeof islandHandlers.onNavigate === "function") {
      islandHandlers.onNavigate("campo", "expedicoes");
    } else {
      dispatchWindowEvent("phd:nav", { view: "campo", sub: "expedicoes", source: "island" });
    }
  }
}

function bindIslandGlobalListeners() {
  if (islandGlobalBound || typeof document === "undefined") return;
  islandGlobalBound = true;

  document.addEventListener("click", e => {
    if (islandMode === "idle" || !islandContainer) return;
    if (!islandContainer.contains(e.target)) {
      setDynamicIslandState("idle");
    }
  });

  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || islandMode === "idle") return;
    if (document.querySelector("dialog[open]")) return;
    if (document.querySelector("#cmdk-backdrop.open")) return;
    if (document.querySelector("#side-peek.open")) return;
    setDynamicIslandState("idle");
  });

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", stopIslandGPS);
    window.addEventListener("online", () => { if (islandMode === "idle") renderDynamicIslandContent(); });
    window.addEventListener("offline", () => { if (islandMode === "idle") renderDynamicIslandContent(); });
    window.addEventListener("phd:sync-status", e => {
      const detail = e?.detail;
      if (detail && detail.tone) {
        islandSyncOverride = { tone: detail.tone, label: detail.label || detail.tone };
        if (islandMode === "idle") renderDynamicIslandContent();
      }
    });
  }
}

export function initDynamicIsland(containerEl, handlers = {}) {
  const target = resolveEl(containerEl)
    || (typeof document !== "undefined" ? (document.getElementById("dynamic-island-slot") || document.getElementById("dynamic-island-wrap")) : null);
  islandHandlers = handlers && typeof handlers === "object" ? handlers : {};
  if (!target) return null;

  islandContainer = target;
  ensureIslandShell();
  bindIslandGlobalListeners();

  if (!boundIslandContainers.has(target)) {
    boundIslandContainers.add(target);
    target.addEventListener("click", e => {
      const el = e.target;
      if (!el || typeof el.closest !== "function") return;

      const actionBtn = el.closest("[data-di-action]");
      if (actionBtn) {
        e.stopPropagation();
        handleIslandAction(actionBtn);
        return;
      }

      const modeBtn = el.closest("[data-di-mode]");
      if (modeBtn) {
        e.stopPropagation();
        setDynamicIslandState(modeBtn.dataset.diMode);
        return;
      }

      if (el.closest("[data-di-collapse]")) {
        e.stopPropagation();
        setDynamicIslandState("idle");
        return;
      }

      if (el.closest("#dynamic-island")) {
        if (islandMode === "idle") {
          smartExpandIsland();
        } else {
          setDynamicIslandState("idle");
        }
      }
    });
  }

  renderDynamicIslandContent();
  return {
    refresh: refreshDynamicIsland,
    setState: setDynamicIslandState,
    getState: getDynamicIslandState,
    stopGPS: stopIslandGPS,
  };
}

export function refreshDynamicIsland(opts) {
  if (opts && typeof opts === "object") {
    if (opts.syncStatus) islandSyncOverride = opts.syncStatus;
    if (opts.mode) {
      setDynamicIslandState(opts.mode, { flash: opts.flash || "" });
      return;
    }
  }
  renderDynamicIslandContent();
}

/* ============================================================================
 * 5. COMMAND PALETTE (⌘K / Ctrl+K) — #cmdk-backdrop / #cmdk-dialog
 * ============================================================================ */

const CMDK_QUICK_ACTIONS = [
  { id: "act-new-coll", label: "+ Nova coleta", action: "new-collection", icon: "plus", hint: "Acervo", keywords: "nova coleta especime campo gps taj" },
  { id: "act-new-course", label: "+ Nova disciplina", action: "new-course", icon: "graduationCap", hint: "Acadêmico", keywords: "nova disciplina curso creditos ppg materia" },
  { id: "act-new-trip", label: "+ Nova expedição", action: "new-trip", icon: "compass", hint: "Campo", keywords: "nova expedicao viagem campo herbario" },
  { id: "act-new-exp", label: "+ Novo gasto real", action: "new-expense", icon: "wallet", hint: "Recursos", keywords: "novo gasto real despesa prestacao contas nf reembolso" },
  { id: "act-labels", label: "Etiquetas PDF", action: "labels-pdf", icon: "fileText", hint: "12×7 cm", keywords: "etiquetas pdf imprimir herbario a4" },
  { id: "act-theme", label: "Alternar tema", action: "toggle-theme", icon: "moon", hint: "Claro / Escuro", keywords: "alternar tema claro escuro dark light aparencia" },
  { id: "act-export", label: "Exportar backup JSON", action: "export-backup", icon: "download", hint: "Backup", keywords: "exportar backup json baixar salvar copia" },
];

const CMDK_NAV_ITEMS = [
  { id: "nav-hoje", label: "Hoje", view: "hoje", sub: "", icon: "home", hint: "Painel", keywords: "hoje painel inicio dashboard fila semana" },
  { id: "nav-cursos", label: "Disciplinas & Créditos", view: "academico", sub: "cursos", icon: "graduationCap", hint: "Acadêmico", keywords: "disciplinas creditos ppg botanica ira qualificacao cursos" },
  { id: "nav-cron", label: "Cronograma", view: "academico", sub: "cron", icon: "calendar", hint: "Acadêmico", keywords: "cronograma gantt trimestres atividades" },
  { id: "nav-orient", label: "Orientação", view: "academico", sub: "orientacao", icon: "users", hint: "Acadêmico", keywords: "orientacao reunioes atas orientadores jpma cez" },
  { id: "nav-coll", label: "Coletas", view: "acervo", sub: "mine", icon: "layers", hint: "Acervo", keywords: "coletas banco especimes taj planilha lista" },
  { id: "nav-bod", label: "Culturas BOD", view: "acervo", sub: "cult", icon: "flask", hint: "Acervo", keywords: "culturas bod 25 incubadora isolamento placas" },
  { id: "nav-herb", label: "Herbários", view: "acervo", sub: "ext", icon: "archive", hint: "Acervo", keywords: "herbarios amostras colecoes emprestimos inpa kew" },
  { id: "nav-exp", label: "Expedições", view: "campo", sub: "expedicoes", icon: "compass", hint: "Campo", keywords: "expedicoes viagens campo dossie checklist" },
  { id: "nav-sites", label: "Sítios & Licenças", view: "campo", sub: "locais", icon: "mapPin", hint: "Campo", keywords: "sitios localidades licencas sisbio diser sisgen permissoes" },
  { id: "nav-quando", label: "Quando ir?", view: "campo", sub: "quando", icon: "clock", hint: "Campo", keywords: "quando ir sazonalidade chuvosa janela meses matriz" },
  { id: "nav-mapa", label: "Mapa", view: "campo", sub: "mapa", icon: "globe", hint: "Campo", keywords: "mapa amazonia lacunas coordenadas leaflet" },
  { id: "nav-manu", label: "Manuscritos", view: "pesquisa", sub: "manu", icon: "bookOpen", hint: "Pesquisa", keywords: "manuscritos artigos ms1 ms2 ms3 publicacoes fosseis" },
  { id: "nav-cl40", label: "Checklist 40", view: "pesquisa", sub: "checklist", icon: "list", hint: "Pesquisa", keywords: "checklist 40 global especies hemiptera biogeobears" },
  { id: "nav-taxa", label: "Táxons", view: "pesquisa", sub: "taxa", icon: "sparkles", hint: "Pesquisa", keywords: "taxons delimitacao sp nov imagej2 morfometria icn" },
  { id: "nav-grants", label: "Financiamentos", view: "recursos", sub: "grants", icon: "wallet", hint: "Recursos", keywords: "financiamentos grants bolsas capes fapeam cnpq custos" },
  { id: "nav-exp-acc", label: "Prestação de Contas", view: "recursos", sub: "expenses", icon: "fileText", hint: "Recursos", keywords: "prestacao contas gastos reais despesas reembolso csv" },
];

let cmdkHandlers = {};
let cmdkOpen = false;
let cmdkItems = [];
let cmdkActiveIdx = 0;
let cmdkPrevFocus = null;
let cmdkHideTimer = null;
let cmdkGlobalBound = false;
const boundCmdkBackdrops = new WeakSet();

function isEditableElement(el) {
  if (!el || typeof el.closest !== "function") return false;
  if (el.isContentEditable) return true;
  return Boolean(el.closest('input, textarea, select, [contenteditable="true"]'));
}

function buildCmdkShellHTML() {
  return `
    <div id="cmdk-dialog" class="cmdk-dialog" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
      <div class="cmdk-head">
        <span class="cmdk-search-ico" aria-hidden="true">${icon("search", { size: 16 })}</span>
        <input id="cmdk-input" class="cmdk-input" type="search" autocomplete="off" spellcheck="false"
          placeholder="Buscar ação, página, TAJ, disciplina, sítio, licença…"
          role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="cmdk-results">
        <button type="button" class="iconbtn cmdk-close" id="cmdk-close" aria-label="Fechar busca" title="Fechar (Esc)">${icon("x", { size: 15 })}</button>
      </div>
      <div id="cmdk-results" class="cmdk-results" role="listbox"></div>
      <footer class="cmdk-foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> navegar</span>
        <span><kbd>Enter</kbd> abrir</span>
        <span><kbd>Esc</kbd> fechar</span>
      </footer>
    </div>
  `;
}

function ensureCmdkDOM() {
  if (typeof document === "undefined" || !document.body) return null;

  let backdrop = document.getElementById("cmdk-backdrop");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "cmdk-backdrop";
    backdrop.className = "cmdk-backdrop";
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.hidden = true;
    backdrop.innerHTML = buildCmdkShellHTML();
    document.body.appendChild(backdrop);
  } else {
    backdrop.classList.add("cmdk-backdrop");
    if (!backdrop.querySelector("#cmdk-input") || !backdrop.querySelector("#cmdk-results")) {
      backdrop.innerHTML = buildCmdkShellHTML();
    }
  }

  const dialog = backdrop.querySelector("#cmdk-dialog");
  const input = backdrop.querySelector("#cmdk-input");
  const results = backdrop.querySelector("#cmdk-results");

  if (!boundCmdkBackdrops.has(backdrop)) {
    boundCmdkBackdrops.add(backdrop);

    backdrop.addEventListener("click", e => {
      if (e.target === backdrop || e.target?.closest?.("#cmdk-close")) {
        closeCommandPalette();
        return;
      }
      const btn = e.target?.closest?.("[data-cmdk-idx]");
      if (btn) {
        const idx = Number(btn.dataset.cmdkIdx);
        executeCmdkItem(cmdkItems[idx]);
      }
    });

    results?.addEventListener("pointermove", e => {
      const btn = e.target?.closest?.("[data-cmdk-idx]");
      if (!btn) return;
      const idx = Number(btn.dataset.cmdkIdx);
      if (Number.isFinite(idx) && idx !== cmdkActiveIdx) {
        cmdkActiveIdx = idx;
        syncCmdkSelection(results, input, { scroll: false });
      }
    });

    input?.addEventListener("input", e => {
      cmdkActiveIdx = 0;
      renderCmdkResults(e.target.value);
    });
  }

  return { backdrop, dialog, input, results };
}

function matchQueryScore(qTokens, primaryText, secondaryText = "") {
  const p = normBusca(primaryText);
  const full = `${p} ${normBusca(secondaryText)}`;
  for (let i = 0; i < qTokens.length; i++) {
    if (!full.includes(qTokens[i])) return 0;
  }
  const first = qTokens[0];
  if (p === first) return 100;
  if (p.startsWith(first)) return 80;
  if (p.includes(first)) return 55;
  return 30;
}

function collectLiveRecordItems(qTokens) {
  if (!qTokens.length) return [];
  const hits = [];

  const pushMatches = (list, group, iconName, mapper, maxPerGroup = 5) => {
    if (!Array.isArray(list) || !list.length) return;
    const scored = [];
    for (let i = 0; i < list.length; i++) {
      const rec = list[i];
      if (!rec) continue;
      const m = mapper(rec);
      if (!m) continue;
      const score = matchQueryScore(qTokens, m.primary, m.secondary);
      if (score > 0) scored.push({ score, item: { ...m.item, group, icon: iconName } });
    }
    scored.sort((a, b) => b.score - a.score);
    for (let i = 0; i < Math.min(maxPerGroup, scored.length); i++) {
      hits.push(scored[i].item);
    }
  };

  // 1. state.collections (code / currentId / host / locality)
  pushMatches(state.collections, "Coletas", "layers", c => {
    const label = [c.code, c.currentId].filter(Boolean).join(" · ") || "Coleta sem código";
    const hint = [c.locality || c.site, c.host].filter(Boolean).join(" · ");
    return {
      primary: `${c.code || ""} ${c.currentId || ""}`,
      secondary: `${c.host || ""} ${c.hostGroup || ""} ${c.locality || ""} ${c.site || ""} ${c.voucher || ""}`,
      item: {
        kind: "record",
        recordType: "collection",
        recordId: c.id,
        view: "acervo",
        sub: "mine",
        label,
        hint,
        record: c,
      },
    };
  }, 6);

  // 2. state.courses (code / name)
  pushMatches(state.courses, "Disciplinas", "graduationCap", c => {
    const label = [c.code, c.name].filter(Boolean).join(" · ") || "Disciplina";
    const hint = [c.semester, c.credits ? `${c.credits} cr.` : ""].filter(Boolean).join(" · ");
    return {
      primary: `${c.code || ""} ${c.name || ""}`,
      secondary: `${c.semester || ""} ${c.professor || ""} ${c.institution || ""}`,
      item: {
        kind: "record",
        recordType: "course",
        recordId: c.id,
        view: "academico",
        sub: "cursos",
        label,
        hint,
        record: c,
      },
    };
  }, 5);

  // 3. state.sites (name)
  pushMatches(state.sites, "Sítios", "mapPin", s => ({
    primary: s.name || "",
    secondary: `${s.aliases || ""} ${s.stateCountry || ""} ${s.biogeog || ""}`,
    item: {
      kind: "record",
      recordType: "site",
      recordId: s.id,
      view: "campo",
      sub: "locais",
      label: s.name || "Sítio",
      hint: s.stateCountry || s.stage || "",
      record: s,
    },
  }), 5);

  // 4. state.trips (title)
  pushMatches(state.trips, "Expedições", "compass", t => ({
    primary: t.title || "",
    secondary: `${t.location || ""} ${t.start || ""} ${t.type || ""}`,
    item: {
      kind: "record",
      recordType: "trip",
      recordId: t.id,
      view: "campo",
      sub: "expedicoes",
      label: t.title || "Expedição",
      hint: [t.start ? fmtDate(t.start) : "", TRIP_STATUS[t.status]?.[1] || ""].filter(Boolean).join(" · "),
      record: t,
    },
  }), 5);

  // 5. state.cultures (code)
  pushMatches(state.cultures, "Culturas BOD", "flask", c => ({
    primary: c.code || "",
    secondary: `${c.media || ""} ${c.phase || ""} ${c.inpaFungosCode || ""}`,
    item: {
      kind: "record",
      recordType: "culture",
      recordId: c.id,
      view: "acervo",
      sub: "cult",
      label: c.code || "Cultura",
      hint: [c.media, c.phase].filter(Boolean).join(" · "),
      record: c,
    },
  }), 5);

  // 6. state.manuscripts (title)
  pushMatches(state.manuscripts, "Manuscritos", "bookOpen", m => ({
    primary: m.title || "",
    secondary: `${m.journals || ""} ${m.stage || ""}`,
    item: {
      kind: "record",
      recordType: "manuscript",
      recordId: m.id,
      view: "pesquisa",
      sub: "manu",
      label: m.title || "Manuscrito",
      hint: [m.stage, m.progress != null ? `${m.progress}%` : ""].filter(Boolean).join(" · "),
      record: m,
    },
  }), 4);

  // 7. state.taxa (name)
  pushMatches(state.taxa, "Táxons", "sparkles", t => ({
    primary: t.name || "",
    secondary: `${t.hostSummary || ""} ${t.holotypeCode || ""} ${t.status || ""}`,
    item: {
      kind: "record",
      recordType: "taxon",
      recordId: t.id,
      view: "pesquisa",
      sub: "taxa",
      label: t.name || "Táxon",
      hint: t.status || "",
      record: t,
    },
  }), 4);

  // 8. state.permits (title / protocolNo)
  pushMatches(state.permits, "Licenças", "fileText", p => ({
    primary: `${p.title || ""} ${p.protocolNo || ""}`,
    secondary: `${p.agency || ""} ${p.status || ""}`,
    item: {
      kind: "record",
      recordType: "permit",
      recordId: p.id,
      view: "campo",
      sub: "locais",
      label: p.title || p.protocolNo || "Licença",
      hint: [p.protocolNo, p.status].filter(Boolean).join(" · "),
      record: p,
    },
  }), 4);

  return hits;
}

function queryCmdkItems(rawQuery) {
  const qNorm = normBusca(rawQuery).trim();
  const tokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];

  if (!tokens.length) {
    return [
      ...CMDK_QUICK_ACTIONS.map(a => ({ ...a, kind: "action", group: "Ações rápidas" })),
      ...CMDK_NAV_ITEMS.map(n => ({ ...n, kind: "nav", group: "Navegação" })),
    ];
  }

  const actions = CMDK_QUICK_ACTIONS
    .map(a => ({ score: matchQueryScore(tokens, a.label, `${a.hint} ${a.keywords}`), item: { ...a, kind: "action", group: "Ações rápidas" } }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(x => x.item);

  const navs = CMDK_NAV_ITEMS
    .map(n => ({ score: matchQueryScore(tokens, n.label, `${n.hint} ${n.keywords}`), item: { ...n, kind: "nav", group: "Navegação" } }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(x => x.item);

  const records = collectLiveRecordItems(tokens);
  return [...actions, ...navs, ...records];
}

function syncCmdkSelection(resultsEl, inputEl, { scroll = true } = {}) {
  if (!resultsEl) return;
  const buttons = resultsEl.querySelectorAll("[data-cmdk-idx]");
  buttons.forEach(btn => {
    const active = Number(btn.dataset.cmdkIdx) === cmdkActiveIdx;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
    if (active) {
      if (inputEl && btn.id) inputEl.setAttribute("aria-activedescendant", btn.id);
      if (scroll && typeof btn.scrollIntoView === "function") {
        btn.scrollIntoView({ block: "nearest" });
      }
    }
  });
}

function renderCmdkResults(query) {
  const els = ensureCmdkDOM();
  if (!els || !els.results) return;

  cmdkItems = queryCmdkItems(query);
  if (cmdkActiveIdx >= cmdkItems.length) cmdkActiveIdx = 0;

  if (!cmdkItems.length) {
    els.results.innerHTML = `<div class="cmdk-empty">Nenhum comando, página ou registro encontrado para “${esc(String(query || "").trim())}”.</div>`;
    els.input?.removeAttribute("aria-activedescendant");
    return;
  }

  let html = "";
  let lastGroup = "";
  for (let i = 0; i < cmdkItems.length; i++) {
    const it = cmdkItems[i];
    if (it.group !== lastGroup) {
      lastGroup = it.group;
      html += `<div class="cmdk-group" role="presentation">${esc(lastGroup)}</div>`;
    }
    const active = i === cmdkActiveIdx;
    html += `
      <button type="button" id="cmdk-opt-${i}" class="cmdk-item${active ? " is-active" : ""}"
        role="option" aria-selected="${active ? "true" : "false"}" data-cmdk-idx="${i}">
        <span class="cmdk-item-ico" aria-hidden="true">${icon(it.icon || "arrowUpRight", { size: 15 })}</span>
        <span class="cmdk-item-label">${esc(it.label)}</span>
        ${it.hint ? `<span class="cmdk-item-hint">${esc(it.hint)}</span>` : ""}
      </button>
    `;
  }

  els.results.innerHTML = html;
  syncCmdkSelection(els.results, els.input, { scroll: false });
}

function executeCmdkItem(item) {
  if (!item) return;
  closeCommandPalette({ restoreFocus: false });

  if (item.kind === "nav") {
    if (typeof cmdkHandlers.onNavigate === "function") {
      cmdkHandlers.onNavigate(item.view, item.sub, item);
    } else {
      dispatchWindowEvent("phd:nav", { view: item.view, sub: item.sub, source: "cmdk" });
    }
    return;
  }

  if (item.kind === "action") {
    if (typeof cmdkHandlers.onAction === "function") {
      cmdkHandlers.onAction(item.action, item);
    } else {
      dispatchWindowEvent("phd:action", { action: item.action, source: "cmdk" });
    }
    return;
  }

  if (item.kind === "record") {
    const detail = {
      type: item.recordType,
      id: item.recordId,
      view: item.view,
      sub: item.sub,
      record: item.record,
      source: "cmdk",
    };
    if (typeof cmdkHandlers.onOpenRecord === "function") {
      cmdkHandlers.onOpenRecord(detail);
    } else if (typeof cmdkHandlers.onAction === "function") {
      cmdkHandlers.onAction("open-record", detail);
    } else {
      dispatchWindowEvent("phd:action", { action: "open-record", ...detail });
    }
  }
}

export function isCommandPaletteOpen() {
  return cmdkOpen;
}

export function openCommandPalette(initialQuery = "") {
  const els = ensureCmdkDOM();
  if (!els) return false;

  if (cmdkHideTimer !== null) {
    clearTimeout(cmdkHideTimer);
    cmdkHideTimer = null;
  }

  if (!cmdkOpen && typeof document !== "undefined") {
    cmdkPrevFocus = document.activeElement && document.activeElement !== document.body
      ? document.activeElement
      : null;
  }

  cmdkOpen = true;
  cmdkActiveIdx = 0;

  els.backdrop.hidden = false;
  els.backdrop.setAttribute("aria-hidden", "false");
  void els.backdrop.offsetWidth;
  els.backdrop.classList.add("open");

  if (els.input) {
    els.input.value = typeof initialQuery === "string" ? initialQuery : "";
  }
  renderCmdkResults(els.input ? els.input.value : "");

  setTimeout(() => {
    if (cmdkOpen) els.input?.focus?.();
  }, 16);
  return true;
}

export function closeCommandPalette({ restoreFocus = true } = {}) {
  if (!cmdkOpen) return false;
  cmdkOpen = false;

  const els = ensureCmdkDOM();
  if (els) {
    els.backdrop.classList.remove("open");
    els.backdrop.setAttribute("aria-hidden", "true");
    if (cmdkHideTimer !== null) clearTimeout(cmdkHideTimer);
    const finalize = () => {
      cmdkHideTimer = null;
      if (!cmdkOpen) els.backdrop.hidden = true;
    };
    if (prefersReducedMotion()) {
      finalize();
    } else {
      cmdkHideTimer = setTimeout(finalize, 180);
    }
  }

  const prev = cmdkPrevFocus;
  cmdkPrevFocus = null;
  if (restoreFocus && prev && prev.isConnected && typeof prev.focus === "function") {
    try { prev.focus({ preventScroll: true }); } catch {}
  }
  return true;
}

export function initCommandPalette(handlers = {}) {
  cmdkHandlers = handlers && typeof handlers === "object" ? handlers : {};
  if (typeof document === "undefined") return null;

  ensureCmdkDOM();

  if (!cmdkGlobalBound) {
    cmdkGlobalBound = true;

    document.addEventListener("click", e => {
      const trigger = e.target?.closest?.("#btn-cmdk, [data-open-cmdk]");
      if (trigger) {
        e.preventDefault();
        openCommandPalette();
      }
    });

    document.addEventListener("keydown", e => {
      const key = String(e.key || "");

      // ⌘K / Ctrl+K abre fora de inputs (ou fecha se já estiver aberta)
      if ((e.metaKey || e.ctrlKey) && !e.altKey && key.toLowerCase() === "k") {
        if (cmdkOpen) {
          e.preventDefault();
          closeCommandPalette();
          return;
        }
        if (isEditableElement(e.target)) return;
        if (document.querySelector("dialog[open]")) return;
        e.preventDefault();
        openCommandPalette();
        return;
      }

      if (!cmdkOpen) return;

      if (key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeCommandPalette();
        return;
      }

      if (key === "ArrowDown") {
        e.preventDefault();
        if (!cmdkItems.length) return;
        cmdkActiveIdx = (cmdkActiveIdx + 1) % cmdkItems.length;
        const els = ensureCmdkDOM();
        syncCmdkSelection(els?.results, els?.input, { scroll: true });
        return;
      }

      if (key === "ArrowUp") {
        e.preventDefault();
        if (!cmdkItems.length) return;
        cmdkActiveIdx = (cmdkActiveIdx - 1 + cmdkItems.length) % cmdkItems.length;
        const els = ensureCmdkDOM();
        syncCmdkSelection(els?.results, els?.input, { scroll: true });
        return;
      }

      if (key === "Enter") {
        if (!cmdkItems.length) return;
        e.preventDefault();
        executeCmdkItem(cmdkItems[cmdkActiveIdx]);
      }
    });
  }

  return {
    open: openCommandPalette,
    close: closeCommandPalette,
    isOpen: isCommandPaletteOpen,
  };
}

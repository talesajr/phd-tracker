/* ================= ponto de entrada do PhD Tracker =================
 * Inicializa tema, roteador 6-pilares, rail/dock, Dynamic Island, paleta ⌘K,
 * modais, views, controles de autenticação, backup/restauração JSON,
 * atalhos PWA e Service Worker. */
import { LEGACY_VIEW_MAP, PRE_RESTORE_KEY, VIEWS } from "./config.js";
import { cultureIncubationInfo, hojeLocal, validarBackup } from "./norm.js";
import { initCommandPalette, initDynamicIsland, refreshDynamicIsland } from "./skiper.js";
import { getState, lsSet, replaceState, save, state } from "./state.js";
import {
  boot,
  enterOfflineMode,
  initSyncListeners,
  manualSync,
  saveSession,
  setStartAppCallback,
  showLogin,
  signIn,
  signOut,
} from "./sync.js";
import {
  $,
  confirmDialog,
  initModal,
  initRail,
  initRouter,
  initTheme,
  markDirty,
  pararGPS,
  renderAll,
  renderDirty,
  showNotice,
  switchView,
  toast,
  toggleTheme,
} from "./ui.js";
import { initColl, openRecord, setCollSub } from "./views/coll.js";
import {
  initCourses,
  openCourseDrawer,
  openCourseEditor,
  openMeetingDrawer,
} from "./views/courses.js";
import { initCron } from "./views/cron.js";
import { openCultureCheckModal } from "./views/cultures.js";
import { initDash } from "./views/dash.js";
import {
  getActionQueue,
  openExpenseEditor,
  openPermitEditor,
  openSiteDossier,
  openTripEditor,
  openTripPlanner,
  tripChecklistProgress,
} from "./views/dossier.js";
import { initFund } from "./views/fund.js";
import { initManu } from "./views/manu.js";
import { initMapa } from "./views/mapa.js";
import { openTaxonEditor } from "./views/taxonomy.js";
import { initTrip } from "./views/trip.js";

/* ================= despachantes globais: Dynamic Island, ⌘K e eventos phd:* ================= */

function quickCheckBOD(cultId) {
  const cult = (state.cultures || []).find(c => c && c.id === cultId);
  if (!cult) return;
  const today = hojeLocal();
  const info = cultureIncubationInfo(cult, today);
  if (!Array.isArray(cult.checks)) cult.checks = [];
  cult.checks.push({
    d: today,
    wk: info.week || 1,
    s: "crescimento lento",
    n: "Checagem rápida (Dynamic Island)",
  });
  save({ dirtyLists: ["cultures"], views: ["acervo", "hoje"] });
  markDirty(["acervo", "hoje"]);
  renderDirty();
  refreshDynamicIsland();
  toast(`Placa ${cult.code || "BOD"} marcada como checada hoje.`);
}

function quickCaptureWithGPS(payload = null) {
  window.dispatchEvent(new CustomEvent("phd:quick-capture", {
    detail: { fromView: "island", ...(payload && typeof payload === "object" ? payload : {}) },
  }));
  if (payload && payload.lat != null && payload.lon != null) {
    setTimeout(() => {
      const latEl = $("#modal-fields [name=lat]");
      const lonEl = $("#modal-fields [name=lon]");
      if (!latEl || !lonEl) return;
      latEl.value = Number(payload.lat).toFixed(6);
      lonEl.value = Number(payload.lon).toFixed(6);
      const accEl = $("#modal-fields [name=gpsAcc]");
      if (accEl && payload.acc != null) accEl.value = String(payload.acc);
      const altEl = $("#modal-fields [name=alt]");
      if (altEl && payload.alt != null) altEl.value = String(payload.alt);
      if (payload.acc != null && Number(payload.acc) <= 15) {
        pararGPS();
        const st = $('#modal-fields [data-status="gps"]');
        if (st) {
          const altTxt = payload.alt != null ? ` · ${payload.alt} m alt.` : "";
          st.textContent = `±${payload.acc} m${altTxt} ✓ (GPS ao vivo)`;
        }
      }
    }, 0);
  }
}

function handleNavigate(detail = {}) {
  const view = detail?.view || "hoje";
  const sub = detail?.sub || null;
  const extra = {};
  if (detail?.focusId) extra.focusId = detail.focusId;
  if (detail?.courseId) extra.courseId = detail.courseId;
  if (detail?.meetingId) extra.meetingId = detail.meetingId;
  switchView(view, {
    sub,
    detail: Object.keys(extra).length ? extra : null,
  });
}

function handleOpenRecord(detail = {}) {
  const { type, id } = detail || {};
  if (!type || !id) return;

  if (type === "collection") {
    switchView("acervo", { sub: "mine" });
    openRecord("mine", id);
    return;
  }
  if (type === "course") {
    switchView("academico", { sub: "courses" });
    openCourseDrawer(id);
    return;
  }
  if (type === "meeting") {
    switchView("academico", { sub: "meetings" });
    openMeetingDrawer(id);
    return;
  }
  if (type === "site") {
    switchView("campo", { sub: "locais" });
    openSiteDossier(id);
    return;
  }
  if (type === "trip") {
    switchView("campo", { sub: "expedicoes" });
    openTripPlanner(id);
    return;
  }
  if (type === "culture") {
    switchView("acervo", { sub: "cult" });
    openCultureCheckModal(id);
    return;
  }
  if (type === "manuscript") {
    switchView("pesquisa", { sub: "manu" });
    const editBtn = document.querySelector(`#manu-cards [data-edit-manu="${CSS.escape ? CSS.escape(id) : id}"]`);
    if (editBtn && typeof editBtn.click === "function") editBtn.click();
    return;
  }
  if (type === "taxon") {
    switchView("pesquisa", { sub: "taxa" });
    const taxon = (state.taxa || []).find(t => t && t.id === id);
    if (taxon) openTaxonEditor(taxon);
    return;
  }
  if (type === "permit") {
    switchView("campo", { sub: "locais" });
    const permit = (state.permits || []).find(p => p && p.id === id);
    if (permit) openPermitEditor(permit);
  }
}

function handleAction(detail = {}) {
  const action = typeof detail === "string" ? detail : detail?.action;
  if (!action) return;

  if (action === "new-collection") {
    quickCaptureWithGPS();
    return;
  }
  if (action === "new-course") {
    switchView("academico", { sub: "courses" });
    openCourseEditor(null);
    return;
  }
  if (action === "new-trip") {
    switchView("campo", { sub: "expedicoes" });
    openTripEditor(null);
    return;
  }
  if (action === "new-expense") {
    switchView("recursos", { sub: "orcamento" });
    openExpenseEditor(null);
    return;
  }
  if (action === "labels-pdf") {
    switchView("acervo", { sub: "mine" });
    $("#btn-etq")?.click();
    return;
  }
  if (action === "toggle-theme") {
    toggleTheme();
    return;
  }
  if (action === "export-backup") {
    $("#btn-export")?.click();
    return;
  }
  if (action === "quick-check-bod" && detail.id) {
    quickCheckBOD(detail.id);
    return;
  }
  if (action === "quick-capture-gps") {
    quickCaptureWithGPS(detail);
    return;
  }
  if (action === "open-trip") {
    switchView("campo", { sub: "expedicoes" });
    if (detail.id) openTripPlanner(detail.id);
    return;
  }
  if (action === "open-record") {
    handleOpenRecord(detail);
  }
}

function initSkiperShell() {
  initDynamicIsland($("#dynamic-island-slot"), {
    getQueueCount: () => getActionQueue().length,
    getTripChecklistProgress: trip => tripChecklistProgress(trip),
    onQuickCheckBOD: cultId => quickCheckBOD(cultId),
    onOpenBOD: cultId => {
      switchView("acervo", { sub: "cult" });
      if (cultId) openCultureCheckModal(cultId);
    },
    onQuickCaptureGPS: payload => quickCaptureWithGPS(payload),
    onOpenTrip: tripId => {
      switchView("campo", { sub: "expedicoes" });
      if (tripId) openTripPlanner(tripId);
    },
    onNavigate: (view, sub, extra) => handleNavigate({ view, sub, ...extra }),
  });

  initCommandPalette({
    onNavigate: (view, sub, item) => handleNavigate({ view, sub, ...item }),
    onAction: (action, item) => handleAction({ ...(item && typeof item === "object" ? item : {}), action }),
    onOpenRecord: detail => handleOpenRecord(detail),
  });

  window.addEventListener("phd:nav", e => handleNavigate(e?.detail || {}));
  window.addEventListener("phd:action", e => handleAction(e?.detail || {}));

  $("#btn-hoje-capture")?.addEventListener("click", () => quickCaptureWithGPS());

  // Espelha atualizações do #sync-badge (gerido por js/sync.js) no ponto de status da Dynamic Island
  const syncBadge = $("#sync-badge");
  if (syncBadge && typeof MutationObserver === "function") {
    const syncObs = new MutationObserver(() => refreshDynamicIsland());
    syncObs.observe(syncBadge, { attributes: true, attributeFilter: ["class", "style"] });
  }
}

/* ================= controles globais: autenticação ================= */

function initAuthControls() {
  $("#sync-badge")?.addEventListener("click", () => manualSync());
  $("#btn-login")?.addEventListener("click", () => showLogin());
  $("#login-offline")?.addEventListener("click", () => enterOfflineMode());
  $("#btn-logout")?.addEventListener("click", () => signOut());

  $("#login-form")?.addEventListener("submit", async e => {
    e.preventDefault();
    const btn = $("#login-submit"), err = $("#login-error");
    const fd = new FormData(e.target);
    btn.disabled = true;
    btn.textContent = "Entrando…";
    err.style.display = "none";
    try {
      const r = await signIn(String(fd.get("email")).trim(), fd.get("password"));
      if (!r.ok) {
        err.textContent = (r.status === 400 || r.status === 401)
          ? "E-mail ou senha incorretos."
          : "Erro no servidor (" + r.status + "). Tente novamente.";
        err.style.display = "";
      } else {
        saveSession(r.session);
        e.target.reset();
        await boot();
      }
    } catch {
      err.textContent = "Sem conexão com o servidor. Verifique a internet ou continue offline.";
      err.style.display = "";
    }
    btn.disabled = false;
    btn.textContent = "Entrar";
  });
}

/* ================= backup / restauração JSON ================= */

function initBackupControls() {
  $("#btn-export")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(getState(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `doutorado-backup-${hojeLocal()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $("#btn-import")?.addEventListener("click", () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json";
    input.onchange = () => {
      const f = input.files[0];
      if (!f) return;
      f.text().then(txt => {
        try {
          const data = JSON.parse(txt);
          validarBackup(data);
          const resumo = [
            `${(data.collections || []).length} coletas`,
            `${(data.samples || []).length} amostras`,
            `${(data.trips || []).length} viagens`,
            `${(data.sites || []).length} localidades`,
            `${(data.courses || []).length} disciplinas`,
            `${data.activities.length} atividades`,
          ].join(", ");
          if (!confirmDialog(`Restaurar este backup (${resumo})?\n\nEle substitui os dados atuais em todos os aparelhos. Uma cópia de segurança do estado atual será guardada localmente.`)) return;
          // guarda snapshot rolante do estado atual antes de sobrescrever
          lsSet(PRE_RESTORE_KEY, JSON.stringify({ savedAt: Date.now(), state: getState() }));
          replaceState(data);
          renderAll();
          refreshDynamicIsland();
          toast("Backup restaurado com sucesso.");
        } catch (err) {
          alert("Arquivo inválido: " + err.message);
        }
      });
    };
    input.click();
  });
}

/* ================= rota inicial e atalhos PWA ================= */

let rotaInicialAplicada = false;
function aplicarRotaInicial() {
  if (rotaInicialAplicada) return;
  rotaInicialAplicada = true;
  const h = location.hash.replace(/^#/, "");
  if (VIEWS.has(h) || LEGACY_VIEW_MAP[h]) {
    switchView(h, { updateHash: false });
  } else {
    switchView("hoje", { updateHash: false });
  }
  const acao = new URLSearchParams(location.search).get("acao");
  if (acao === "nova-coleta") {
    setCollSub("mine");
    switchView("acervo", { updateHash: false });
    try { history.replaceState(null, "", location.pathname + "#acervo"); } catch {}
    setTimeout(() => $("#btn-add-coll")?.click(), 0);
  }
  refreshDynamicIsland();
}

/* ================= bootstrap ================= */

initTheme();
initRouter();
initRail();
initModal();
initDash();
initCron();
initCourses();
initColl();
initFund();
initManu();
initTrip();
initMapa();
initSkiperShell();
initAuthControls();
initBackupControls();
initSyncListeners();
setStartAppCallback(aplicarRotaInicial);

boot();

/* PWA: instalável e abre offline. Não roda em file:// (exige https ou localhost). */
function initServiceWorker() {
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  let updateNotified = false;
  let waitingWorker = null;
  let knownController = navigator.serviceWorker.controller;

  const attachReloadButton = () => {
    const box = $("#app-notice");
    if (!box || box.hidden) return;
    if (!box.querySelector('[data-dismiss-notice="sw-update"]')) return;
    if (box.querySelector("#btn-sw-reload")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btn-sw-reload";
    btn.className = "btn primary sm notice-action";
    btn.textContent = "Atualizar agora";
    btn.addEventListener("click", () => {
      if (waitingWorker) {
        try { waitingWorker.postMessage({ type: "SKIP_WAITING" }); } catch {}
      }
      location.reload();
    });
    const closeBtn = box.querySelector(".notice-close");
    if (closeBtn) box.insertBefore(btn, closeBtn);
    else box.appendChild(btn);
  };

  const notifySwUpdate = (worker = null) => {
    if (worker) waitingWorker = worker;
    if (updateNotified) {
      attachReloadButton();
      return;
    }
    updateNotified = true;
    showNotice("Nova versão do PhD Tracker pronta — recarregue para aplicar.", {
      id: "sw-update",
      dismissible: true,
    });
    attachReloadButton();
    const box = $("#app-notice");
    if (box && typeof MutationObserver === "function") {
      const obs = new MutationObserver(() => attachReloadButton());
      obs.observe(box, { childList: true });
    }
  };

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (knownController) {
      notifySwUpdate();
    } else {
      knownController = navigator.serviceWorker.controller;
    }
  });

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").then(reg => {
      if (reg.waiting && knownController) {
        notifySwUpdate(reg.waiting);
      }
      reg.addEventListener("updatefound", () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener("statechange", () => {
          if (nw.state === "installed" && knownController) {
            notifySwUpdate(nw);
          }
        });
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") reg.update().catch(() => {});
      });
    }).catch(() => {});
  });
}

initServiceWorker();

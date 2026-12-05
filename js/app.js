/* ================= ponto de entrada do PhD Tracker =================
 * Inicializa tema, roteador, modais, views, controles de autenticação,
 * backup/restauração JSON, atalhos PWA e Service Worker. */
import { PRE_RESTORE_KEY, VIEWS } from "./config.js";
import { hojeLocal, validarBackup } from "./norm.js";
import { getState, lsSet, replaceState } from "./state.js";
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
  initRouter,
  initTheme,
  renderAll,
  showNotice,
  switchView,
  toast,
} from "./ui.js";
import { initColl, setCollSub } from "./views/coll.js";
import { initCron } from "./views/cron.js";
import { initDash } from "./views/dash.js";
import { initFund } from "./views/fund.js";
import { initManu } from "./views/manu.js";
import { initMapa } from "./views/mapa.js";
import { initTrip } from "./views/trip.js";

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
            `${data.activities.length} atividades`,
          ].join(", ");
          if (!confirmDialog(`Restaurar este backup (${resumo})?\n\nEle substitui os dados atuais em todos os aparelhos. Uma cópia de segurança do estado atual será guardada localmente.`)) return;
          // guarda snapshot rolante do estado atual antes de sobrescrever
          lsSet(PRE_RESTORE_KEY, JSON.stringify({ savedAt: Date.now(), state: getState() }));
          replaceState(data);
          renderAll();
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
  if (VIEWS.has(h)) switchView(h, { updateHash: false });
  const acao = new URLSearchParams(location.search).get("acao");
  if (acao === "nova-coleta") {
    setCollSub("mine");
    switchView("coll", { updateHash: false });
    try { history.replaceState(null, "", location.pathname + "#coll"); } catch {}
    setTimeout(() => $("#btn-add-coll")?.click(), 0);
  }
}

/* ================= bootstrap ================= */

initTheme();
initRouter();
initModal();
initDash();
initCron();
initColl();
initFund();
initManu();
initTrip();
initMapa();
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

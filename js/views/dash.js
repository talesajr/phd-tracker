/* ================= pilar: Hoje (dashboard de foco PPG-BOT & Campo — Approach D) ================= */
import {
  CULTURE_PHASES,
  LOCI,
  PREF_DASH_LAB_HEMI,
  TRIP_STATUS,
} from "../config.js";
import {
  cultureIncubationInfo,
  diffDaysISO,
  ehHemiptera,
  esc,
  fmtDate,
  hojeLocal,
} from "../norm.js";
import {
  academicStats,
  cophylogenyStats,
  courseById,
  dueCultures,
  getAcademicProfile,
  getUsdBrl,
  lsGet,
  lsSet,
  meetingById,
  save,
  state,
  viagemEncerrada,
} from "../state.js";
import {
  $,
  animateNumbers,
  icon,
  markDirty,
  refreshDynamicIsland,
  registerView,
  renderRollingNumber,
  switchView,
  toast,
  tripTypeIcon,
} from "../ui.js";
import {
  openCourseDrawer,
  openCourseEditor,
  openMeetingDrawer,
  openMeetingEditor,
} from "./courses.js";
import { openCultureCheckModal } from "./cultures.js";
import {
  fmtBrl,
  getActionQueue,
  openPermitEditor,
  openSiteDossier,
  openTripPlanner,
  tripChecklistProgress,
  tripPermitSummary,
  tripPlannedBrl,
} from "./dossier.js";

/* ================= estado local do módulo ================= */

let dashLabSoHemiptera = lsGet(PREF_DASH_LAB_HEMI) !== "todos";
let filaAtual = [];
let inited = false;
const completingKeys = new Set();

const PHASE_ENCERRADA = CULTURE_PHASES[4] || "Encerrada / descartada";
const CHECK_SVG = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4 6.5 11.7 12.8 4.8"/></svg>`;

const MILESTONE_META = {
  planejada: { label: "Planejada", tone: "" },
  em_curso: { label: "Em curso", tone: "b-blue" },
  aprovada: { label: "Aprovada", tone: "b-good" },
  dispensada: { label: "Dispensada", tone: "b-good" },
};

/* ================= helpers puros de formatação e telemetria ================= */

function fmtNum(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "0";
  return Number.isInteger(v)
    ? String(v)
    : v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

function fmtIra(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "—";
  return Number(n).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function prefersReducedMotion() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function bodDailyStats(todayISO = hojeLocal()) {
  const list = state.cultures || [];
  let activeTotal = 0;
  let dueActive = 0;
  let overdueActive = 0;
  let totalOpen = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (!c) continue;
    const info = cultureIncubationInfo(c, todayISO);
    if (String(c.phase || "").trim() !== PHASE_ENCERRADA) totalOpen++;
    if (info.isActive) {
      activeTotal++;
      if (info.isDue || info.isOverdue) {
        dueActive++;
        if (info.isOverdue) overdueActive++;
      }
    }
  }
  const checked = Math.max(0, activeTotal - dueActive);
  const dueAll = dueCultures(todayISO).length;
  return {
    checked,
    total: activeTotal,
    dueActive,
    overdueActive,
    dueAll,
    totalOpen,
  };
}

function suborderBreakdown() {
  const hemi = (state.collections || []).filter(ehHemiptera);
  let aucheno = 0;
  let hetero = 0;
  let sterno = 0;
  let other = 0;

  for (let i = 0; i < hemi.length; i++) {
    const g = String(hemi[i]?.hostGroup || "");
    if (/auchenorrhyncha/i.test(g)) aucheno++;
    else if (/heteroptera/i.test(g)) hetero++;
    else if (/sternorrhyncha/i.test(g)) sterno++;
    else other++;
  }

  const total = hemi.length;
  const pct = n => (total > 0 ? Math.round((100 * n) / total) : 0);
  const exactPct = n => (total > 0 ? ((100 * n) / total).toFixed(2) : "0");

  return {
    total,
    segments: [
      { id: "aucheno", label: "Auchenorrhyncha", count: aucheno, pct: pct(aucheno), width: exactPct(aucheno), color: "var(--accent)" },
      { id: "hetero", label: "Heteroptera", count: hetero, pct: pct(hetero), width: exactPct(hetero), color: "var(--sky)" },
      { id: "sterno", label: "Sternorrhyncha", count: sterno, pct: pct(sterno), width: exactPct(sterno), color: "var(--ochre)" },
    ],
    other: { id: "other", label: "Indet./Outro", count: other, pct: pct(other), width: exactPct(other), color: "var(--muted)" },
  };
}

function getNextPlannedTrip(todayISO = hojeLocal()) {
  const candidates = (state.trips || []).filter(t => {
    if (!t || viagemEncerrada(t)) return false;
    if (t.status !== "planejada" && t.status !== "confirmada") return false;
    if (!t.start) return true;
    const start = String(t.start).slice(0, 10);
    const end = t.end ? String(t.end).slice(0, 10) : start;
    return end >= todayISO;
  });

  candidates.sort((a, b) => {
    const sa = a.start ? String(a.start).slice(0, 10) : "9999-99-99";
    const sb = b.start ? String(b.start).slice(0, 10) : "9999-99-99";
    if (sa !== sb) return sa.localeCompare(sb);
    const ra = a.status === "confirmada" ? 0 : 1;
    const rb = b.status === "confirmada" ? 0 : 1;
    if (ra !== rb) return ra - rb;
    return (a.type === "campo" ? 0 : 1) - (b.type === "campo" ? 0 : 1);
  });

  return candidates[0] || null;
}

function getLatestMeeting() {
  const list = (state.meetings || []).filter(m => m && typeof m === "object");
  if (!list.length) return null;
  return [...list].sort((a, b) => {
    const da = String(a.date || "");
    const db = String(b.date || "");
    if (da !== db) return db.localeCompare(da);
    return (Number(b._u) || 0) - (Number(a._u) || 0);
  })[0];
}

function shortAdvisorLabel(participants) {
  const raw = String(participants || "").trim();
  if (!raw) return "JPMA/CEZ";
  const hasJpma = /\bjpma\b|ara[uú]jo/i.test(raw);
  const hasCez = /\bcez\b|zartman/i.test(raw);
  if (hasJpma && hasCez) return "JPMA/CEZ";
  if (hasJpma) return "JPMA";
  if (hasCez) return "CEZ";
  return raw.length > 22 ? raw.slice(0, 21).trimEnd() + "…" : raw;
}

function truncateText(text, maxLen = 112) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  return s.length > maxLen ? s.slice(0, maxLen - 1).trimEnd() + "…" : s;
}

function isCompletableQueueItem(item) {
  const kind = item?.action?.kind;
  if (kind === "course-task") return Boolean(item.action.id && item.action.taskId);
  if (kind === "meeting-action") return Boolean(item.action.id && item.action.actionId);
  if (kind === "culture-check") return Boolean(item.action.id);
  return false;
}

/* ================= estilos escopados de apoio (.hoje-*) ================= */

function ensureHojeStyles() {
  if (typeof document === "undefined" || !document.head) return;
  if (document.getElementById("hoje-view-styles")) return;
  const style = document.createElement("style");
  style.id = "hoje-view-styles";
  style.textContent = `
:where(.hoje-stat) {
  appearance: none;
  border: 0;
  background: transparent;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 10px;
  margin: -3px 0;
  border-radius: 999px;
  color: var(--ink-2);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 150ms ease, color 150ms ease;
}
:where(.hoje-stat:hover) {
  background: var(--surface-2);
  color: var(--ink-1);
}
:where(.hoje-stat:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
:where(.hoje-stat-dot) {
  width: 7px;
  height: 7px;
  border-radius: 99px;
  background: var(--accent);
  flex: 0 0 auto;
}
:where(.hoje-stat.is-sky .hoje-stat-dot) { background: var(--sky); }
:where(.hoje-stat.is-warn .hoje-stat-dot) { background: var(--ochre); }
:where(.hoje-stat.is-crit .hoje-stat-dot) { background: var(--critical); }
:where(.hoje-stat.is-muted .hoje-stat-dot) { background: var(--muted); }
:where(.hoje-stat-num) {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-weight: 650;
  color: var(--ink-1);
  display: inline-flex;
  align-items: baseline;
}
:where(.hoje-stat-den) {
  color: var(--muted);
  font-weight: 500;
}
:where(.hoje-stat-sep) {
  width: 1px;
  height: 15px;
  background: var(--border);
  flex: 0 0 auto;
}

/* Créditos PPG-Botânica card */
:where(.hoje-cred-wrap) {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
:where(.hoje-cred-hero) {
  display: flex;
  align-items: center;
  gap: 18px;
  min-width: 0;
}
:where(.hoje-ring-wrap) {
  position: relative;
  width: 108px;
  height: 108px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
}
:where(.hoje-ring-svg) {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}
:where(.hoje-ring-center) {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  text-align: center;
}
:where(.hoje-ring-val) {
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.1;
  color: var(--ink-1);
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: baseline;
}
:where(.hoje-ring-den) {
  font-size: 12px;
  font-weight: 500;
  color: var(--muted);
  margin-left: 1px;
}
:where(.hoje-ring-cap) {
  font-size: 10.5px;
  color: var(--muted);
  font-weight: 550;
  margin-top: 2px;
}
:where(.hoje-cred-meta) {
  flex: 1 1 0;
  min-width: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 14px;
}
:where(.hoje-cred-kv) {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
:where(.hoje-cred-k) {
  font-size: 11px;
  color: var(--muted);
  font-weight: 550;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
:where(.hoje-cred-v) {
  font-size: 14px;
  font-weight: 650;
  color: var(--ink-1);
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}
:where(.hoje-cred-dot) {
  width: 6px;
  height: 6px;
  border-radius: 99px;
  display: inline-block;
  flex: 0 0 auto;
}
:where(.hoje-course-list) {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--grid);
  padding-top: 8px;
}
:where(.hoje-course-row) {
  appearance: none;
  border: 0;
  background: transparent;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 6px;
  margin: 0 -6px;
  width: calc(100% + 12px);
  border-radius: 8px;
  text-align: left;
  font-family: inherit;
  font-size: 13px;
  color: var(--ink-1);
  cursor: pointer;
  min-width: 0;
  transition: background-color 140ms ease;
}
:where(.hoje-course-row:hover) {
  background: var(--surface-2);
}
:where(.hoje-course-row:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: -1px;
}
:where(.hoje-course-code) {
  font-size: 11.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  color: var(--ink-1);
  flex: 0 0 auto;
}
:where(.hoje-course-name) {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 520;
}
:where(.hoje-course-cr) {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--muted);
  white-space: nowrap;
  flex: 0 0 auto;
}
:where(.hoje-course-arrow) {
  color: var(--muted);
  flex: 0 0 auto;
  transition: transform 180ms var(--ease-spring), color 140ms ease;
}
:where(.hoje-course-row:hover .hoje-course-arrow) {
  color: var(--ink-1);
  transform: translate(1.5px, -1.5px);
}
:where(.hoje-cred-empty) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-2);
  border: 1px dashed var(--border-strong);
  font-size: 12.5px;
  color: var(--ink-2);
}
:where(.hoje-card-foot) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  flex-wrap: wrap;
  padding-top: 10px;
  border-top: 1px solid var(--grid);
}
:where(.hoje-milestones-inline) {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
:where(.hoje-ms-pill) {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--ink-2);
}

/* Fila da semana with spring .sk-check */
:where(.hoje-fila-wrap) {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  border-top: 1px solid var(--grid);
  padding: 8px 4px;
  min-width: 0;
  border-radius: 7px;
  transition: background-color 140ms ease, opacity 220ms ease;
}
:where(.hoje-fila-wrap:first-child) {
  border-top: 0;
  padding-top: 4px;
}
:where(.hoje-fila-wrap:hover) {
  background: color-mix(in srgb, var(--surface-2) 60%, transparent);
}
:where(.hoje-fila-wrap.is-checked) {
  opacity: 0.68;
}
:where(.hoje-fila-check) {
  padding: 2px 0 0;
  flex: 0 0 auto;
}
:where(.hoje-fila-nav) {
  appearance: none;
  border: 0;
  background: transparent;
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px 10px;
  text-align: left;
  font: inherit;
  font-size: 13px;
  color: var(--ink-1);
  cursor: pointer;
  padding: 0;
}
:where(.hoje-fila-nav:focus-visible),
:where(.hoje-fila-check:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: 5px;
}
:where(.hoje-fila-nav .fila-body) {
  flex: 1 1 0;
  min-width: 0;
}
:where(.hoje-fila-nav .fila-title) {
  font-weight: 600;
  display: block;
  overflow-wrap: anywhere;
  line-height: 1.35;
}
:where(.hoje-fila-nav .fila-detail) {
  font-size: 12px;
  color: var(--ink-2);
  display: block;
  overflow-wrap: anywhere;
}
:where(.hoje-fila-nav .when) {
  color: var(--muted);
  font-size: 11.5px;
  white-space: nowrap;
  flex: 0 0 auto;
}
:where(.hoje-sev-dot) {
  width: 7px;
  height: 7px;
  border-radius: 99px;
  flex: 0 0 auto;
  background: var(--sky);
}
:where(.hoje-sev-dot.is-err) { background: var(--critical); }
:where(.hoje-sev-dot.is-warn) { background: var(--ochre); }
:where(.hoje-sev-dot.is-info) { background: var(--sky); }

/* Advisor note footer */
:where(.hoje-advisor-row) {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}
:where(.hoje-advisor-copy) {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
:where(.hoje-advisor-meta) {
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0.02em;
  color: var(--ink-1);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
:where(.hoje-advisor-meta .ico) { color: var(--muted); }
:where(.hoje-advisor-text) {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.45;
  overflow-wrap: anywhere;
}

/* Acervo Hemiptera card */
:where(.hoje-acervo-wrap) {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
:where(.hoje-sub-bar) {
  display: flex;
  height: 9px;
  width: 100%;
  border-radius: 99px;
  overflow: hidden;
  background: var(--ring-track);
  gap: 2px;
}
:where(.hoje-sub-seg) {
  display: block;
  height: 100%;
  min-width: 3px;
  transition: width 360ms var(--ease-out);
}
:where(.hoje-sub-legend) {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--ink-2);
}
:where(.hoje-sub-item) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
:where(.hoje-sub-item strong) {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 650;
  color: var(--ink-1);
}
:where(.hoje-sub-item small) {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--muted);
}
:where(.hoje-mini-grid) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
:where(.hoje-mini-box) {
  appearance: none;
  text-align: left;
  font-family: inherit;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 11px 13px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  cursor: pointer;
  transition: border-color 150ms ease, background-color 150ms ease;
}
:where(.hoje-mini-box:hover) {
  border-color: var(--border-strong);
  background: var(--surface-hover);
}
:where(.hoje-mini-box:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
:where(.hoje-mini-k) {
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
:where(.hoje-mini-v) {
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.2;
  color: var(--ink-1);
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: baseline;
}
:where(.hoje-mini-v .den) {
  font-size: 13px;
  font-weight: 500;
  color: var(--muted);
}
:where(.hoje-mini-sub) {
  font-size: 11.5px;
  color: var(--ink-2);
  overflow-wrap: anywhere;
}
:where(.hoje-mini-sub.is-warn) { color: var(--ochre); font-weight: 550; }
:where(.hoje-mini-sub.is-crit) { color: var(--critical); font-weight: 600; }
:where(.hoje-mini-sub.is-ok) { color: var(--good-text); font-weight: 550; }

#hoje-acervo-card > .card-sub:has(> details.hoje-lab-disclosure) {
  margin-top: 2px;
  padding-top: 0;
  border-top: 0;
}
:where(.hoje-lab-body) {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 6px;
}
:where(.hoje-lab-body .blk-head) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
:where(.hoje-lab-body .blk-head h3.blk) {
  margin: 0;
}

/* Próxima expedição banner + Manuscritos */
:where(.hoje-trip-banner) {
  background: color-mix(in srgb, var(--accent-soft) 72%, var(--surface-1));
  border: 1px solid var(--accent-border);
  border-radius: 13px;
  padding: 14px 15px;
  display: flex;
  flex-direction: column;
  gap: 9px;
  min-width: 0;
}
:where(.hoje-trip-banner.is-empty) {
  background: var(--surface-2);
  border-color: var(--border);
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}
:where(.hoje-trip-top) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
:where(.hoje-trip-eyebrow) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--accent-deep);
}
:where(.hoje-trip-countdown) {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-2);
  text-transform: none;
  letter-spacing: 0;
}
:where(.hoje-trip-title) {
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -0.015em;
  color: var(--ink-1);
  line-height: 1.3;
  margin: 0;
  overflow-wrap: anywhere;
}
:where(.hoje-trip-meta) {
  font-size: 12.5px;
  color: var(--ink-2);
  display: flex;
  align-items: center;
  gap: 6px 10px;
  flex-wrap: wrap;
}
:where(.hoje-trip-foot) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid color-mix(in srgb, var(--accent-border) 65%, transparent);
}
:where(.hoje-trip-chips) {
  display: flex;
  align-items: center;
  gap: 8px 12px;
  flex-wrap: wrap;
  font-size: 12px;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--ink-2);
}
:where(.hoje-manu-row) {
  appearance: none;
  border: 0;
  background: transparent;
  width: calc(100% + 12px);
  text-align: left;
  font: inherit;
  color: var(--ink-1);
}
:where(.hoje-manu-row:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: -1px;
}

@media (max-width: 600px) {
  :where(.hoje-stat-sep) { display: none; }
  :where(.hoje-cred-hero) { flex-direction: column; align-items: stretch; gap: 12px; }
  :where(.hoje-ring-wrap) { align-self: center; }
  :where(.hoje-mini-grid) { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  :where(.hoje-sub-seg),
  :where(.hoje-course-arrow),
  :where(.hoje-fila-wrap) { transition: none !important; }
}
`;
  document.head.appendChild(style);
}

/* ================= wrapper colapsável do pipeline de laboratório ================= */

function ensureLabDisclosure() {
  if (typeof document === "undefined") return;
  const card = $("#hoje-acervo-card");
  if (!card) return;
  const sub = card.querySelector(":scope > .card-sub");
  if (!sub || sub.querySelector("details.hoje-lab-disclosure")) return;

  const details = document.createElement("details");
  details.className = "inline-disclosure hoje-lab-disclosure";

  const summary = document.createElement("summary");
  summary.textContent = "Detalhes do pipeline de laboratório";

  const body = document.createElement("div");
  body.className = "disclosure-stack hoje-lab-body";

  while (sub.firstChild) {
    body.appendChild(sub.firstChild);
  }

  details.appendChild(summary);
  details.appendChild(body);
  sub.appendChild(details);
}

/* ================= 1. Ribbon superior (#hoje-ribbon) ================= */

export function renderHojeRibbon() {
  const ribbon = $("#hoje-ribbon");
  if (!ribbon) return;

  const acad = academicStats();
  const hemi = cophylogenyStats(true);
  const bod = bodDailyStats();

  const bodTone = bod.total === 0
    ? "is-muted"
    : bod.overdueActive > 0
      ? "is-crit"
      : bod.dueActive > 0
        ? "is-warn"
        : "";
  const credTone = acad.earned >= acad.goalTotal ? "" : "is-sky";

  ribbon.innerHTML = `
    <button type="button" class="hoje-stat ${credTone}" data-dash-nav="academico" title="Abrir Acadêmico — Disciplinas & Créditos">
      <span class="hoje-stat-dot" aria-hidden="true"></span>
      <span class="hoje-stat-num">${renderRollingNumber(fmtNum(acad.earned), { key: "hoje-rib-earned" })}<span class="hoje-stat-den">/${fmtNum(acad.goalTotal)}</span></span>
      <span>cr. PPG-BOT</span>
    </button>
    <span class="hoje-stat-sep" aria-hidden="true"></span>
    <button type="button" class="hoje-stat" data-dash-coll-sub="mine" title="Abrir Acervo — Coletas Hemiptera">
      <span class="hoje-stat-num">${renderRollingNumber(hemi.total, { key: "hoje-rib-hemi" })}</span>
      <span>Hemiptera</span>
    </button>
    <span class="hoje-stat-sep" aria-hidden="true"></span>
    <button type="button" class="hoje-stat" data-dash-coll-sub="mine" title="Abrir Acervo — Pares fungo + hospedeiro (Obj. 5)">
      <span class="hoje-stat-num">${renderRollingNumber(hemi.pairedReady, { key: "hoje-rib-paired" })}</span>
      <span>${hemi.pairedReady === 1 ? "par cofilogenia" : "pares cofilogenia"}</span>
    </button>
    <span class="hoje-stat-sep" aria-hidden="true"></span>
    <button type="button" class="hoje-stat ${bodTone}" data-dash-coll-sub="cult" title="Abrir Incubadora BOD 25 °C">
      <span class="hoje-stat-dot" aria-hidden="true"></span>
      <span class="hoje-stat-num">${renderRollingNumber(bod.checked, { key: "hoje-rib-bod-ok" })}<span class="hoje-stat-den">/${bod.total}</span></span>
      <span>BOD 25 °C hoje</span>
    </button>
  `;
}

/* ================= 2. Créditos PPG-Botânica (#hoje-credits) ================= */

export function renderHojeCredits() {
  const box = $("#hoje-credits");
  if (!box) return;

  const profile = getAcademicProfile();
  const stats = academicStats();
  const courses = Array.isArray(state.courses) ? state.courses : [];

  const r = 44;
  const circ = 2 * Math.PI * r;
  const earnedFrac = stats.goalTotal > 0 ? Math.min(1, Math.max(0, stats.earned / stats.goalTotal)) : 0;
  const activeFrac = stats.goalTotal > 0
    ? Math.min(1, Math.max(0, (stats.earned + stats.inProgress) / stats.goalTotal))
    : 0;
  const earnedOffset = (circ * (1 - earnedFrac)).toFixed(2);
  const activeOffset = (circ * (1 - activeFrac)).toFixed(2);

  const iraStr = fmtIra(stats.ira);
  const iraLabel = stats.ira !== null
    ? (stats.iraIsEstimated ? `${iraStr} est.` : iraStr)
    : "—";

  const activeCourses = courses
    .filter(c => c && c.status === "em_curso")
    .sort((a, b) => String(a.code || a.name || "").localeCompare(String(b.code || b.name || "")));

  let coursesHtml = "";
  if (!courses.length) {
    coursesHtml = `
      <div class="hoje-cred-empty">
        <span>Nenhuma disciplina cadastrada ainda (${fmtNum(stats.goalTotal)} cr. PPG-BOT).</span>
        <button type="button" class="btn ghost sm" data-hoje-add-course>Adicionar disciplinas</button>
      </div>
    `;
  } else if (activeCourses.length) {
    const shown = activeCourses.slice(0, 3);
    const extra = activeCourses.length - shown.length;
    coursesHtml = `
      <div class="hoje-course-list">
        ${shown.map(c => {
          const pend = Array.isArray(c.tasks)
            ? c.tasks.filter(t => t && t.done !== true && t.done !== "sim").length
            : 0;
          return `
            <button type="button" class="hoje-course-row" data-hoje-course="${esc(c.id)}" title="Abrir detalhes em Side Peek">
              ${c.code ? `<span class="code-mono hoje-course-code">${esc(c.code)}</span>` : ""}
              <span class="hoje-course-name">${esc(c.name || "Disciplina")}</span>
              ${pend > 0 ? `<span class="badge b-blue"><i></i>${pend}</span>` : ""}
              <span class="hoje-course-cr">${fmtNum(c.credits || 0)} cr.</span>
              <span class="hoje-course-arrow" aria-hidden="true">${icon("arrowUpRight", { size: 13 })}</span>
            </button>
          `;
        }).join("")}
        ${extra > 0 ? `<div class="fila-empty" style="padding:4px 0 0;font-size:12px;">+${extra} ${extra === 1 ? "disciplina em curso" : "disciplinas em curso"}</div>` : ""}
      </div>
    `;
  } else {
    coursesHtml = `
      <div class="fila-empty" style="border-top:1px solid var(--grid);padding-top:10px;">
        ${stats.completedCount} ${stats.completedCount === 1 ? "concluída" : "concluídas"} · nenhuma disciplina em curso neste semestre.
      </div>
    `;
  }

  const profM = profile.milestones?.proficiencia || { status: "planejada" };
  const qualM = profile.milestones?.qualificacao || { status: "planejada" };
  const profSt = MILESTONE_META[profM.status] || MILESTONE_META.planejada;
  const qualSt = MILESTONE_META[qualM.status] || MILESTONE_META.planejada;

  box.innerHTML = `
    <div class="hoje-cred-wrap">
      <div class="card-head" style="margin-bottom:0;">
        <h3>Créditos PPG-Botânica</h3>
        <span class="hint">IRA <strong class="code-mono" style="color:var(--ink-1);">${esc(iraLabel)}</strong></span>
      </div>

      <div class="hoje-cred-hero">
        <div class="hoje-ring-wrap">
          <svg viewBox="0 0 108 108" class="hoje-ring-svg" aria-hidden="true">
            <circle cx="54" cy="54" r="${r}" fill="none" stroke="var(--ring-track)" stroke-width="8.5" />
            <circle class="ring-progress" cx="54" cy="54" r="${r}" fill="none"
              stroke="color-mix(in srgb, var(--accent) 34%, var(--ring-track))" stroke-width="8.5"
              stroke-linecap="round" stroke-dasharray="${circ.toFixed(2)}"
              stroke-dashoffset="${activeOffset}"
              opacity="${activeFrac > earnedFrac ? "1" : "0"}" />
            <circle class="ring-progress" cx="54" cy="54" r="${r}" fill="none"
              stroke="var(--accent)" stroke-width="8.5"
              stroke-linecap="round" stroke-dasharray="${circ.toFixed(2)}"
              stroke-dashoffset="${earnedOffset}"
              opacity="${earnedFrac > 0 ? "1" : "0"}" />
          </svg>
          <div class="hoje-ring-center">
            <div class="hoje-ring-val">
              ${renderRollingNumber(fmtNum(stats.earned), { key: "hoje-ring-earned" })}<span class="hoje-ring-den">/${fmtNum(stats.goalTotal)}</span>
            </div>
            <div class="hoje-ring-cap">${stats.pctEarned}%</div>
          </div>
        </div>

        <div class="hoje-cred-meta">
          <div class="hoje-cred-kv">
            <span class="hoje-cred-k"><i class="hoje-cred-dot" style="background:var(--accent)"></i>Concluídos</span>
            <span class="hoje-cred-v">${fmtNum(stats.earned)} cr.</span>
          </div>
          <div class="hoje-cred-kv">
            <span class="hoje-cred-k"><i class="hoje-cred-dot" style="background:color-mix(in srgb, var(--accent) 44%, var(--ring-track))"></i>Em curso</span>
            <span class="hoje-cred-v">+${fmtNum(stats.inProgress)} cr.</span>
          </div>
          <div class="hoje-cred-kv">
            <span class="hoje-cred-k">Faltam</span>
            <span class="hoje-cred-v">${fmtNum(stats.remaining)} cr.</span>
          </div>
          <div class="hoje-cred-kv">
            <span class="hoje-cred-k">Carga horária</span>
            <span class="hoje-cred-v">${fmtNum(stats.totalHours)} h</span>
          </div>
        </div>
      </div>

      ${coursesHtml}

      <div class="hoje-card-foot">
        <div class="hoje-milestones-inline">
          <span class="badge ${esc(profSt.tone)}" title="Proficiência em Inglês: ${esc(profSt.label)}"><i></i>Proficiência</span>
          <span class="badge ${esc(qualSt.tone)}" title="Exame de Qualificação: ${esc(qualSt.label)}"><i></i>Qualificação</span>
        </div>
        <button type="button" class="css-link" data-dash-nav="academico">
          Ver disciplinas <span class="link-arrow link-arrow-e" aria-hidden="true">→</span>
        </button>
      </div>
    </div>
  `;
}

/* ================= 3. Fila da semana & Nota de orientação (#hoje-fila-card) ================= */

function runQueueAction(act) {
  if (!act || typeof act !== "object") return;
  const { view, subview, id, kind } = act;

  if (kind === "course-task" || kind === "course") {
    switchView("academico", { sub: "courses" });
    if (id) openCourseDrawer(id);
    return;
  }

  if (kind === "meeting-action" || kind === "meeting") {
    switchView("academico", { sub: "meetings" });
    if (id) openMeetingDrawer(id);
    return;
  }

  if (view === "coll" || view === "acervo") {
    const extra = {};
    if (id) extra.id = id;
    if (kind) extra.kind = kind;
    if (kind === "culture" || kind === "culture-check") extra.filter = "todas";
    switchView("acervo", { sub: subview || "mine", detail: extra });
    if (kind === "culture-check" && id) {
      openCultureCheckModal(id);
    }
    return;
  }

  if (kind === "permit" || (!kind && (view === "trip" || view === "campo") && subview === "licencas" && id)) {
    switchView("campo", { sub: "licencas" });
    if (id) {
      const permit = (state.permits || []).find(p => p && p.id === id);
      if (permit) openPermitEditor(permit);
    }
    return;
  }

  if (kind === "site" || (!kind && (((view === "trip" || view === "campo") && subview === "locais" && id) || (view === "mapa" && id)))) {
    if (view === "mapa") switchView("campo", { sub: "mapa" });
    else switchView("campo", { sub: subview || "locais" });
    if (id) openSiteDossier(id);
    return;
  }

  if (
    kind === "trip"
    || kind === "trip-planner"
    || kind === "checklist"
    || kind === "budget"
    || (!kind && (view === "trip" || view === "campo") && (!subview || subview === "expedicoes") && id)
  ) {
    const targetSub = subview || "expedicoes";
    switchView("campo", { sub: targetSub });
    if (id && targetSub !== "licencas") {
      const tab = kind === "checklist" ? "checklist" : kind === "budget" ? "orcamento" : undefined;
      openTripPlanner(id, tab);
    }
    return;
  }

  if (view === "trip" || view === "campo") {
    switchView("campo", { sub: subview || "expedicoes" });
    return;
  }

  if (kind === "grant" || view === "fund" || view === "recursos") {
    switchView("recursos", { sub: subview || "grants" });
    return;
  }

  if (view) switchView(view, { sub: subview || null });
}

function handleQueueQuickComplete(idx, triggerBtn) {
  const item = filaAtual[idx];
  const act = item?.action;
  if (!act) return;

  if (act.kind === "culture-check" && act.id) {
    openCultureCheckModal(act.id);
    return;
  }

  const key = `${act.kind}:${act.id}:${act.taskId || act.actionId || ""}`;
  if (completingKeys.has(key)) return;

  let saved = false;
  let msg = "";

  if (act.kind === "course-task" && act.id && act.taskId) {
    const course = courseById(act.id);
    const task = Array.isArray(course?.tasks) ? course.tasks.find(t => t && t.id === act.taskId) : null;
    if (!course || !task) return;
    task.done = !(task.done === true || task.done === "sim");
    save({ dirtyLists: ["courses"], dirtyIds: [course.id], views: ["hoje", "academico"] });
    markDirty(["hoje", "academico"]);
    saved = true;
    msg = task.done ? "Tarefa marcada como concluída ✓" : "Tarefa reaberta.";
  } else if (act.kind === "meeting-action" && act.id && act.actionId) {
    const meeting = meetingById(act.id);
    const mAct = Array.isArray(meeting?.actions) ? meeting.actions.find(a => a && a.id === act.actionId) : null;
    if (!meeting || !mAct) return;
    mAct.done = !(mAct.done === true || mAct.done === "sim");
    save({ dirtyLists: ["meetings"], dirtyIds: [meeting.id], views: ["hoje", "academico"] });
    markDirty(["hoje", "academico"]);
    saved = true;
    msg = mAct.done ? "Encaminhamento concluído ✓" : "Encaminhamento reaberto.";
  }

  if (!saved) return;

  refreshDynamicIsland();
  toast(msg);

  const rowWrap = triggerBtn?.closest?.(".hoje-fila-wrap");
  if (triggerBtn) triggerBtn.classList.add("is-checked");
  if (rowWrap) rowWrap.classList.add("is-checked");

  const finishRefresh = () => {
    completingKeys.delete(key);
    renderHojeRibbon();
    renderHojeCredits();
    renderDashFila();
    animateNumbers($("#view-hoje"));
    refreshDynamicIsland();
  };

  if (prefersReducedMotion() || typeof setTimeout !== "function") {
    finishRefresh();
  } else {
    completingKeys.add(key);
    setTimeout(finishRefresh, 260);
  }
}

export function renderHojeAdvisorNote() {
  const noteEl = $("#hoje-advisor-note");
  if (!noteEl) return;

  const latest = getLatestMeeting();
  noteEl.hidden = false;

  if (!latest) {
    noteEl.innerHTML = `
      <button type="button" class="css-link" data-hoje-add-meeting>
        + Registrar ata de orientação
      </button>
    `;
    return;
  }

  const who = shortAdvisorLabel(latest.participants);
  const dateTxt = latest.date ? fmtDate(latest.date) : "";
  const snippet = truncateText(latest.notes || latest.title || "Sem resumo registrado.", 116);

  noteEl.innerHTML = `
    <div class="hoje-advisor-row">
      <div class="hoje-advisor-copy">
        <span class="hoje-advisor-meta">
          ${icon("users", { size: 12 })}
          <span>Nota ${esc(who)}${dateTxt ? ` · ${esc(dateTxt)}` : ""}</span>
        </span>
        <span class="hoje-advisor-text">${esc(snippet)}</span>
      </div>
      <button type="button" class="css-link" data-hoje-meeting="${esc(latest.id)}">
        Ata <span class="link-arrow link-arrow-e" aria-hidden="true">→</span>
      </button>
    </div>
  `;
}

export function renderDashFila() {
  const listEl = $("#dash-fila");
  const subEl = $("#dash-fila-sub");
  if (!listEl) return;

  const raw = getActionQueue();
  filaAtual = Array.isArray(raw) ? raw : [];
  const nErr = filaAtual.filter(x => x && x.severity === "err").length;

  if (subEl) {
    if (!filaAtual.length) {
      subEl.textContent = "Em dia";
    } else {
      const base = `${filaAtual.length} ${filaAtual.length === 1 ? "pendência" : "pendências"}`;
      subEl.textContent = nErr ? `${base} · ${nErr} ${nErr === 1 ? "urgente" : "urgentes"}` : base;
    }
  }

  if (!filaAtual.length) {
    listEl.innerHTML = `<div class="fila-empty">Tudo em dia nesta semana · sem pendências imediatas.</div>`;
    renderHojeAdvisorNote();
    return;
  }

  const sevDotCls = sev => (sev === "err" ? "is-err" : sev === "warn" ? "is-warn" : "is-info");
  const sevMeta = {
    err: ["b-crit", "Urgente"],
    warn: ["b-warn", "Atenção"],
    info: ["b-blue", "Aviso"],
  };

  const renderRow = (it, i) => {
    const completable = isCompletableQueueItem(it);
    const kind = it?.action?.kind || "";
    const dueHtml = it?.dueISO ? `<span class="when">${fmtDate(it.dueISO)}</span>` : "";

    if (completable) {
      const checkTitle = kind === "culture-check"
        ? "Registrar checagem BOD 25 °C"
        : "Marcar como concluído";
      return `
        <div class="hoje-fila-wrap sk-check-row" data-fila-row="${i}">
          <button type="button" class="sk-check hoje-fila-check" data-fila-complete="${i}"
            aria-label="${esc(checkTitle)}: ${esc(it?.title || "")}" title="${esc(checkTitle)}">
            <span class="sk-check-box" aria-hidden="true">${CHECK_SVG}</span>
          </button>
          <button type="button" class="hoje-fila-nav" data-fila-idx="${i}">
            <span class="fila-body">
              <span class="fila-title"><span class="sk-strike">${esc(it?.title || "")}</span></span>
              ${it?.detail ? `<span class="fila-detail">${esc(it.detail)}</span>` : ""}
            </span>
            <span class="hoje-sev-dot ${sevDotCls(it?.severity)}" aria-hidden="true"></span>
            ${dueHtml}
          </button>
        </div>
      `;
    }

    const [cls, lbl] = sevMeta[it?.severity] || sevMeta.info;
    return `
      <button type="button" class="fila-row" data-fila-idx="${i}">
        <span class="badge ${cls}"><i></i>${lbl}</span>
        <span class="fila-body">
          <span class="fila-title">${esc(it?.title || "")}</span>
          ${it?.detail ? `<span class="fila-detail">${esc(it.detail)}</span>` : ""}
        </span>
        ${dueHtml}
      </button>
    `;
  };

  const visible = filaAtual.slice(0, 4);
  const overflow = filaAtual.slice(4);
  const moreHtml = overflow.length
    ? `<details class="inline-disclosure" style="margin-top:6px;">
        <summary>Ver mais ${overflow.length} ${overflow.length === 1 ? "pendência" : "pendências"}</summary>
        <div class="fila-list">${overflow.map((it, idx) => renderRow(it, idx + 4)).join("")}</div>
      </details>`
    : "";

  listEl.innerHTML = `<div class="fila-list">${visible.map((it, i) => renderRow(it, i)).join("")}</div>${moreHtml}`;
  renderHojeAdvisorNote();
}

/* ================= 4. Acervo Hemiptera & Laboratório (#hoje-acervo-card) ================= */

export function renderHojeAcervo() {
  const box = $("#hoje-acervo");
  if (!box) return;

  const hemi = cophylogenyStats(true);
  const bod = bodDailyStats();
  const sub = suborderBreakdown();

  const barParts = [
    ...sub.segments.filter(s => s.count > 0),
    ...(sub.other.count > 0 ? [sub.other] : []),
  ];

  const barHtml = barParts.length
    ? `<div class="hoje-sub-bar" role="img" aria-label="Distribuição por subordem de Hemiptera: ${esc(barParts.map(s => `${s.label} ${s.count} (${s.pct}%)`).join(", "))}">
        ${barParts.map(s => `<i class="hoje-sub-seg" style="width:${s.width}%;background:${s.color}" title="${esc(`${s.label}: ${s.count} (${s.pct}%)`)}"></i>`).join("")}
      </div>`
    : `<div class="hoje-sub-bar" aria-hidden="true"></div>`;

  const legendItems = [
    ...sub.segments,
    ...(sub.other.count > 0 ? [sub.other] : []),
  ];

  const legendHtml = `
    <div class="hoje-sub-legend">
      ${legendItems.map(s => `
        <span class="hoje-sub-item">
          <i class="hoje-cred-dot" style="background:${s.color}"></i>
          <span>${esc(s.label)}</span>
          <strong>${s.count}</strong>
          <small>${s.pct}%</small>
        </span>
      `).join("")}
    </div>
  `;

  const bodSubCls = bod.overdueActive > 0
    ? "is-crit"
    : bod.dueActive > 0
      ? "is-warn"
      : bod.total > 0
        ? "is-ok"
        : "";
  const bodSubTxt = bod.total === 0
    ? (hemi.inpaFungos > 0 ? `${hemi.inpaFungos} em INPA-Fungos` : "Nenhuma placa em incubação")
    : bod.dueActive === 0
      ? "Todas em dia hoje ✓"
      : `${bod.dueActive} ${bod.dueActive === 1 ? "placa pendente" : "placas pendentes"}`;

  box.innerHTML = `
    <div class="hoje-acervo-wrap">
      <div class="card-head" style="margin-bottom:0;">
        <h3>Acervo Hemiptera</h3>
        <button type="button" class="css-link" data-dash-coll-sub="mine">
          Ver acervo <span class="link-arrow link-arrow-e" aria-hidden="true">→</span>
        </button>
      </div>

      <div>
        ${barHtml}
        ${sub.total > 0 ? legendHtml : `<div class="fila-empty" style="margin-top:6px;">Nenhuma coleta em Hemiptera registrada ainda.</div>`}
      </div>

      <div class="hoje-mini-grid">
        <button type="button" class="hoje-mini-box" data-dash-coll-sub="mine" title="Abrir coletas com genoma de fungo + hospedeiro">
          <span class="hoje-mini-k">${icon("layers", { size: 12 })}Pares Cofilogenia</span>
          <span class="hoje-mini-v">
            ${renderRollingNumber(hemi.pairedReady, { key: "hoje-mini-paired" })}<span class="den">/${hemi.total}</span>
          </span>
          <span class="hoje-mini-sub">${hemi.fungusGenome} gen. fungo · ${hemi.hostGenome} hosp.</span>
        </button>

        <button type="button" class="hoje-mini-box" data-dash-coll-sub="cult" title="Abrir Incubadora BOD 25 °C">
          <span class="hoje-mini-k">${icon("flask", { size: 12 })}Incubadora BOD 25 °C</span>
          <span class="hoje-mini-v">
            ${renderRollingNumber(bod.checked, { key: "hoje-mini-bod-ok" })}<span class="den">/${bod.total}</span>
          </span>
          <span class="hoje-mini-sub ${bodSubCls}">${esc(bodSubTxt)}</span>
        </button>
      </div>
    </div>
  `;
}

/* Progresso detalhado do laboratório dentro do <details class="inline-disclosure">. */
export function renderDashLab() {
  const labEl = $("#dash-lab");
  if (!labEl) return;
  const cb = $("#dash-lab-hemi");
  if (cb) cb.checked = dashLabSoHemiptera;

  const C = dashLabSoHemiptera ? (state.collections || []).filter(ehHemiptera) : (state.collections || []);
  const total = C.length;
  const stats = cophylogenyStats(dashLabSoHemiptera);
  const comDNA = stats.fungusDna;
  const conta = (k, v) => C.filter(c => c[k] === v).length;
  const linha = (rotulo, base, ok, meio, falha, legenda, extraCls = "") => {
    const pct = n => (base ? (100 * n / base).toFixed(1) : 0);
    return `<div class="lab-linha${extraCls ? " " + extraCls : ""}" title="${esc(legenda)}">
      <span class="lab-rot">${esc(rotulo)}</span>
      <span class="lab-barra" role="img" aria-label="${esc(legenda)}">
        ${ok ? `<i class="ok" style="width:${pct(ok)}%"></i>` : ""}${meio ? `<i class="meio" style="width:${pct(meio)}%"></i>` : ""}${falha ? `<i class="falha" style="width:${pct(falha)}%"></i>` : ""}
      </span>
      <span class="lab-num">${ok}<small>/${base}</small></span></div>`;
  };
  const baseLoci = comDNA || total;
  const htmlLoci = LOCI.map(([k, rot]) => {
    const seq = conta(k, "sequenciado"), pcr = conta(k, "PCR ok"), f = conta(k, "falhou");
    return linha(rot, baseLoci, seq, pcr, f, `${rot}: ${seq} sequenciados, ${pcr} com PCR ok, ${f} falharam, de ${baseLoci}`);
  }).join("");
  const cult = conta("culture", "isolada"), cultAnd = conta("culture", "em andamento"), cultF = conta("culture", "falhou");
  const gen = stats.fungusGenome;
  const genEnv = conta("genome", "enviado");
  const hostDnaOk = stats.hostDna;
  const hostDnaFail = conta("hostDna", "falhou");
  const hostSeqOk = stats.hostGenome;
  const hostSeqMid = conta("hostSeq", "Illumina enviado") + conta("hostSeq", "Sanger/COI");
  const hostSeqFail = conta("hostSeq", "falhou");
  const paired = stats.pairedReady;
  const comAcesso = stats.publicSeqs;
  const pctPaired = total ? (100 * paired / total).toFixed(1) : 0;
  const pairedTip = `Pares Cofilogenia (Obj. 5): ${paired} de ${total} coletas com genoma do fungo montado e hospedeiro sequenciado/montado`;

  labEl.innerHTML = total ? `
    ${linha("Cultura", total, cult, cultAnd, cultF, `Culturas: ${cult} isoladas, ${cultAnd} em andamento, ${cultF} falharam, de ${total} coletas`)}
    ${linha("DNA Fungo", total, comDNA, 0, conta("dna", "falhou"), `DNA fúngico: ${comDNA} extraídos de ${total} coletas`)}
    ${htmlLoci}
    ${linha("Genoma Fungo", baseLoci, gen, genEnv, 0, `Genoma fúngico: ${gen} sequenciados/montados/BUSCO/GenBank, ${genEnv} enviados`)}
    <div class="lab-sep" aria-hidden="true"></div>
    ${linha("DNA Hospedeiro", total, hostDnaOk, 0, hostDnaFail, `DNA do hospedeiro: ${hostDnaOk} extraídos, ${hostDnaFail} falharam, de ${total} coletas`)}
    ${linha("Genoma Hospedeiro", total, hostSeqOk, hostSeqMid, hostSeqFail, `Genoma do hospedeiro: ${hostSeqOk} montados/sequenciados, ${hostSeqMid} enviados/COI, ${hostSeqFail} falharam, de ${total} coletas`)}
    <div class="lab-linha lab-cophylo" title="${esc(pairedTip)}">
      <span class="lab-rot">Pares Cofilogenia${paired > 0 ? ` <span class="cophylo-badge">Obj. 5</span>` : ""}</span>
      <span class="lab-barra" role="img" aria-label="${esc(pairedTip)}">
        ${paired ? `<i class="ok" style="width:${pctPaired}%"></i>` : ""}
      </span>
      <span class="lab-num"><b>${paired}</b><small>/${total}</small></span>
    </div>
    <div class="lab-legenda"><span><i class="ok"></i>concluído</span><span><i class="meio"></i>em andamento / PCR ok</span><span><i class="falha"></i>falhou</span>
      <span class="lab-gb">GenBank: <b>${comAcesso}</b> ${comAcesso === 1 ? "coleta" : "coletas"} com acesso</span></div>`
    : `<div class="fila-empty">${dashLabSoHemiptera && (state.collections || []).length ? "Nenhuma coleta em Hemiptera ainda — desmarque “Só Hemiptera” para ver todas." : "Nenhuma coleta registrada ainda."}</div>`;
}

/* ================= 5. Próxima expedição & Manuscritos (#hoje-campo-manu-card) ================= */

export function renderHojeNextTrip() {
  const box = $("#hoje-next-trip");
  if (!box) return;

  const today = hojeLocal();
  const nextTrip = getNextPlannedTrip(today);

  if (!nextTrip) {
    box.innerHTML = `
      <div class="hoje-trip-banner is-empty">
        <span style="display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--ink-2);">
          ${icon("compass", { size: 15 })}
          <span>Nenhuma expedição planejada ou confirmada</span>
        </span>
        <button type="button" class="css-link" data-dash-nav="campo">
          Planejar próxima expedição <span class="link-arrow link-arrow-e" aria-hidden="true">→</span>
        </button>
      </div>
    `;
    return;
  }

  const permit = tripPermitSummary(nextTrip);
  const chk = tripChecklistProgress(nextTrip);
  const plannedBrl = tripPlannedBrl(nextTrip, getUsdBrl());

  let countdown = "";
  if (nextTrip.start) {
    const days = diffDaysISO(today, String(nextTrip.start).slice(0, 10));
    if (days !== null) {
      if (days < 0) countdown = "· em curso";
      else if (days === 0) countdown = "· hoje";
      else countdown = `· em ${days}d`;
    }
  }

  const dateRange = nextTrip.start
    ? (nextTrip.end && nextTrip.end !== nextTrip.start
      ? `${fmtDate(nextTrip.start)} – ${fmtDate(nextTrip.end)}`
      : fmtDate(nextTrip.start))
    : "Data a definir";
  const statusLbl = TRIP_STATUS[nextTrip.status]?.[1] || nextTrip.status || "";

  box.innerHTML = `
    <div class="hoje-trip-banner">
      <div class="hoje-trip-top">
        <span class="hoje-trip-eyebrow">
          ${tripTypeIcon(nextTrip.type, { size: 13 })}
          <span>Próxima expedição</span>
          ${countdown ? `<span class="hoje-trip-countdown">${esc(countdown)}</span>` : ""}
        </span>
        <span class="badge ${esc(permit.tone || "")}" title="${esc(permit.detail || "")}"><i></i>${esc(permit.label)}</span>
      </div>

      <h4 class="hoje-trip-title">${esc(nextTrip.title || "Expedição")}</h4>

      <div class="hoje-trip-meta">
        <span>${esc(dateRange)}</span>
        ${nextTrip.location ? `<span>· ${esc(nextTrip.location)}</span>` : ""}
        ${statusLbl ? `<span>· ${esc(statusLbl)}</span>` : ""}
      </div>

      <div class="hoje-trip-foot">
        <div class="hoje-trip-chips">
          <span>Checklist ${chk.done}/${chk.total}</span>
          <span>·</span>
          <span>${plannedBrl > 0 ? esc(fmtBrl(plannedBrl)) : "Sem orçamento"}</span>
        </div>
        <button type="button" class="css-link" data-hoje-trip-dossier="${esc(nextTrip.id)}">
          Abrir dossiê <span class="link-arrow link-arrow-ne" aria-hidden="true">↗</span>
        </button>
      </div>
    </div>
  `;
}

function renderHojeManuscripts() {
  const box = $("#dash-manu");
  if (!box) return;
  const list = state.manuscripts || [];
  if (!list.length) {
    box.innerHTML = `<div class="fila-empty">Nenhum manuscrito cadastrado ainda.</div>`;
    return;
  }
  box.innerHTML = list.map(m => {
    const pct = Math.max(0, Math.min(100, Math.round(Number(m.progress) || 0)));
    return `
      <button type="button" class="mini-pbar dash-link hoje-manu-row" data-dash-nav="pesquisa" title="${esc(m.title || "")}">
        <span class="t">${esc(m.title || "Manuscrito")}</span>
        <span class="pbar"><i style="width:${pct}%"></i></span>
        <span class="pct">${pct}%</span>
      </button>
    `;
  }).join("");
}

/* Mantida exportada para compatibilidade com chamadas legadas. */
export function renderDashDeliverables() {
  const box = $("#dash-deliverables");
  if (!box) return;
  const st = cophylogenyStats(true);
  box.innerHTML = `
    <button type="button" class="metric-cell clickable" data-dash-coll-sub="cult">
      <span class="label">Culturas INPA-Fungos</span>
      <span class="value">${st.inpaFungos}</span>
    </button>
    <button type="button" class="metric-cell clickable" data-dash-coll-sub="mine">
      <span class="label">Pares Cofilogenia</span>
      <span class="value">${st.pairedReady}</span>
    </button>
  `;
}

/* ================= render principal ================= */

export function renderDash() {
  if (typeof document === "undefined") return;
  ensureHojeStyles();
  ensureLabDisclosure();

  renderHojeRibbon();
  renderHojeCredits();
  renderDashFila();
  renderHojeAcervo();
  renderDashLab();
  renderHojeNextTrip();
  renderHojeManuscripts();

  const view = $("#view-hoje") || $("#view-dash");
  if (view) animateNumbers(view);
  try { refreshDynamicIsland(); } catch {}
}

/* ================= delegação de eventos & inicialização ================= */

function handleDashActivate(target) {
  if (!target || typeof target.closest !== "function") return;

  const completeBtn = target.closest("[data-fila-complete]");
  if (completeBtn) {
    handleQueueQuickComplete(Number(completeBtn.dataset.filaComplete), completeBtn);
    return;
  }

  const filaBtn = target.closest("[data-fila-idx]");
  if (filaBtn) {
    const item = filaAtual[Number(filaBtn.dataset.filaIdx)];
    if (item?.action) runQueueAction(item.action);
    return;
  }

  const courseBtn = target.closest("[data-hoje-course]");
  if (courseBtn) {
    const id = courseBtn.dataset.hojeCourse;
    if (id) openCourseDrawer(id);
    return;
  }

  if (target.closest("[data-hoje-add-course]")) {
    openCourseEditor(null);
    return;
  }

  const meetingBtn = target.closest("[data-hoje-meeting]");
  if (meetingBtn) {
    const id = meetingBtn.dataset.hojeMeeting;
    if (id) openMeetingDrawer(id);
    return;
  }

  if (target.closest("[data-hoje-add-meeting]")) {
    openMeetingEditor(null);
    return;
  }

  const tripDossierBtn = target.closest("[data-hoje-trip-dossier]");
  if (tripDossierBtn) {
    const id = tripDossierBtn.dataset.hojeTripDossier;
    if (id) openTripPlanner(id);
    return;
  }

  const collSubBtn = target.closest("[data-dash-coll-sub]");
  if (collSubBtn) {
    switchView("acervo", { sub: collSubBtn.dataset.dashCollSub || "mine" });
    return;
  }

  const tripRow = target.closest("[data-dash-trip]");
  if (tripRow) {
    const id = tripRow.dataset.dashTrip;
    if (id) openTripPlanner(id);
    else switchView("campo", { sub: "expedicoes" });
    return;
  }

  const nav = target.closest("[data-dash-nav]");
  if (nav) {
    switchView(nav.dataset.dashNav, { sub: nav.dataset.dashSub || null });
  }
}

export function initDash() {
  if (inited) return;
  inited = true;

  registerView("hoje", renderDash);
  registerView("dash", renderDash);

  if (typeof document === "undefined") return;

  ensureHojeStyles();
  ensureLabDisclosure();

  $("#dash-lab-hemi")?.addEventListener("change", e => {
    dashLabSoHemiptera = e.target.checked;
    lsSet(PREF_DASH_LAB_HEMI, dashLabSoHemiptera ? "hemi" : "todos");
    renderDashLab();
  });

  const view = $("#view-hoje") || $("#view-dash");
  view?.addEventListener("click", e => handleDashActivate(e.target));
  view?.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (e.target.tagName === "BUTTON" || e.target.tagName === "INPUT" || e.target.tagName === "SUMMARY") return;
    if (!e.target.closest("[data-dash-nav], [data-dash-trip], [data-fila-idx], [data-dash-coll-sub], [data-hoje-course], [data-hoje-meeting], [data-hoje-trip-dossier]")) return;
    e.preventDefault();
    handleDashActivate(e.target);
  });
}

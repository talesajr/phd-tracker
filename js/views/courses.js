/* ================= pilar: Acadêmico (Disciplinas 36 cr., Cronograma e Orientação) =================
 * Abordagem D — Split estilo Athenify/Skiper (anel SVG de 36 créditos + marcos PPG-Botânica à esquerda,
 * fluxo limpo de disciplinas por status/semestre à direita), delegação direta ao Cronograma (Gantt) e
 * atas de Orientação (JPMA & CEZ) com encaminhamentos interativos em Side-Peek Drawer.
 *
 * DAG estritamente acíclico: importa ./cron.js (cron.js NÃO importa courses.js). */
import {
  CONCEPT_NUMERIC_MAP,
  COURSE_CATEGORIES,
  COURSE_STATUSES,
  COURSE_TASK_TYPES,
  DEFAULT_ACADEMIC_PROFILE,
  GRADE_CONCEPTS,
  MEETING_TOPICS,
  MILESTONE_STATUSES,
  SEMESTERS_LIST,
  STARTER_COURSES,
} from "../../data/academic-helpers.js";
import { PREF_ACAD_SUB } from "../config.js";
import { closeDrawer, isDrawerOpen, openDrawer, updateDrawer } from "../drawer.js";
import { diffDaysISO, esc, fmtDate, hojeLocal, isSafeHttpUrl, normTxt, uid } from "../norm.js";
import { animateNumbers, refreshDynamicIsland, renderRollingNumber } from "../skiper.js";
import {
  academicStats,
  courseById,
  getAcademicProfile,
  lsGet,
  lsSet,
  meetingById,
  onSave,
  save,
  saveAcademicProfile,
  state,
} from "../state.js";
import {
  $,
  $$,
  icon,
  markDirty,
  openModal,
  registerView,
  renderDirty,
  toast,
} from "../ui.js";
import { renderCron } from "./cron.js";

/* ================= constantes de domínio & mapas de lookup ================= */

const SUB_ALIASES = {
  courses: "courses",
  cursos: "courses",
  disciplinas: "courses",
  cron: "cron",
  cronograma: "cron",
  gantt: "cron",
  meetings: "meetings",
  orientacao: "meetings",
  "orientação": "meetings",
  reunioes: "meetings",
  "reuniões": "meetings",
};

const CAT_BY_ID = Object.fromEntries(COURSE_CATEGORIES.map(c => [c.id, c]));
const STATUS_BY_ID = Object.fromEntries(COURSE_STATUSES.map(s => [s.id, s]));
const TASK_TYPE_BY_ID = Object.fromEntries(COURSE_TASK_TYPES.map(t => [t.id, t]));
const MILESTONE_STATUS_BY_ID = Object.fromEntries(MILESTONE_STATUSES.map(s => [s.id, s]));
const TOPIC_BY_ID = Object.fromEntries(MEETING_TOPICS.map(t => [t.id, t]));

const COURSE_FILTERS = [
  { id: "all", label: "Todas" },
  { id: "em_curso", label: "Em curso" },
  { id: "concluidas", label: "Concluídas" },
  { id: "planejadas", label: "Planejadas" },
];

const CHECK_SVG = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4 6.5 11.7 12.8 4.8"/></svg>`;

/* ================= estado de UI do pilar ================= */

function normalizeAcadSub(raw) {
  const key = String(raw || "").trim().toLowerCase();
  return SUB_ALIASES[key] || "";
}

let acadSub = (() => {
  const saved = normalizeAcadSub(lsGet(PREF_ACAD_SUB));
  return saved || "courses";
})();

let courseFilter = "all";
let meetingTopicFilter = "all";
let activeDrawer = null; // { type: "course" | "meeting", id: string } | null
let inited = false;

const boundCoursesPanes = new WeakSet();
const boundMeetingsPanes = new WeakSet();

/* ================= estilos escopados de apoio (.acad-*) ================= */

function ensureAcadStyles() {
  if (typeof document === "undefined" || !document.head) return;
  if (document.getElementById("acad-view-styles")) return;
  const style = document.createElement("style");
  style.id = "acad-view-styles";
  style.textContent = `
:where(.acad-split) {
  display: grid;
  grid-template-columns: minmax(292px, 344px) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
  min-width: 0;
}
:where(.acad-summary) {
  position: sticky;
  top: 74px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
:where(.acad-summary-head) {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
:where(.acad-program) {
  font-size: 14px;
  font-weight: 650;
  color: var(--ink-1);
  letter-spacing: -0.01em;
}
:where(.acad-program-meta) {
  font-size: 12px;
  color: var(--muted);
}
:where(.acad-ring-block) {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 6px 0 2px;
}
:where(.acad-ring-wrap) {
  position: relative;
  width: 136px;
  height: 136px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
}
:where(.acad-ring-svg) {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}
:where(.acad-ring-arc) {
  transition: stroke-dashoffset 480ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms ease;
}
:where(.acad-ring-center) {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  pointer-events: none;
}
:where(.acad-ring-val) {
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.1;
  color: var(--ink-1);
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: baseline;
}
:where(.acad-ring-den) {
  font-size: 13px;
  font-weight: 500;
  color: var(--muted);
  margin-left: 1px;
}
:where(.acad-ring-cap) {
  font-size: 11px;
  color: var(--muted);
  margin-top: 3px;
  font-weight: 500;
}
:where(.acad-ring-legend) {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px 12px;
  font-size: 11.5px;
  color: var(--ink-2);
}
:where(.acad-ring-legend span) {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
:where(.acad-dot) {
  width: 7px;
  height: 7px;
  border-radius: 99px;
  display: inline-block;
  flex: 0 0 auto;
}
:where(.acad-bars) {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--grid);
}
:where(.acad-bar-item) {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
:where(.acad-bar-top) {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--ink-2);
}
:where(.acad-bar-top strong) {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-1);
}
:where(.acad-bar-note) {
  font-size: 11.5px;
  color: var(--muted);
}
:where(.acad-kpis) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
:where(.acad-kpi) {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 9px 11px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
:where(.acad-kpi-label) {
  font-size: 10.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
}
:where(.acad-kpi-val) {
  font-size: 16px;
  font-weight: 650;
  letter-spacing: -0.02em;
  color: var(--ink-1);
  font-variant-numeric: tabular-nums;
  line-height: 1.25;
}
:where(.acad-kpi-sub) {
  font-size: 11px;
  color: var(--muted);
  overflow-wrap: anywhere;
}
:where(.acad-milestones) {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 12px;
  border-top: 1px solid var(--grid);
}
:where(.acad-sec-head) {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 2px;
}
:where(.acad-sec-title) {
  font-size: 11px;
  font-weight: 650;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--muted);
}
:where(.acad-sec-hint) {
  font-size: 11px;
  color: var(--muted);
}
:where(.acad-milestone-btn) {
  appearance: none;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--surface-1);
  color: var(--ink-1);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease, transform 140ms ease;
}
:where(.acad-milestone-btn:hover) {
  background: var(--surface-2);
  border-color: var(--border-strong);
}
:where(.acad-milestone-btn:active) {
  transform: scale(0.99);
}
:where(.acad-milestone-btn:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
:where(.acad-milestone-main) {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
:where(.acad-milestone-name) {
  font-size: 12.5px;
  font-weight: 550;
  color: var(--ink-1);
  line-height: 1.3;
}
:where(.acad-milestone-meta) {
  font-size: 11px;
  color: var(--muted);
}
:where(.acad-summary-foot) {
  padding-top: 10px;
  border-top: 1px solid var(--grid);
}
:where(.acad-summary-foot .btn) {
  width: 100%;
}

/* Right Course Stream */
:where(.acad-stream) {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
:where(.acad-filter-bar) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  flex-wrap: wrap;
}
:where(.acad-chips) {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
:where(.acad-chip) {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface-1);
  color: var(--ink-2);
  font-family: inherit;
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
  white-space: nowrap;
  transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
}
:where(.acad-chip:hover) {
  background: var(--surface-2);
  color: var(--ink-1);
}
:where(.acad-chip.active) {
  background: var(--ink-1);
  color: var(--surface-1);
  border-color: var(--ink-1);
}
:where(.acad-chip-count) {
  font-family: var(--font-mono);
  font-size: 11px;
  opacity: 0.72;
}
:where(.acad-stream-summary) {
  font-size: 12px;
  color: var(--muted);
}
:where(.acad-group) {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
:where(.acad-group-head) {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}
:where(.acad-group-head h3) {
  font-size: 11.5px;
  font-weight: 650;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--muted);
  margin: 0;
}
:where(.acad-group-sub) {
  font-size: 11.5px;
  color: var(--muted);
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}
:where(.acad-course-list) {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
:where(.acad-course-card),
:where(.acad-meeting-card) {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 15px 17px;
  cursor: pointer;
  transition: border-color 160ms ease, transform 180ms cubic-bezier(0.32, 0.72, 0, 1), box-shadow 180ms ease;
}
:where(.acad-course-card:hover),
:where(.acad-meeting-card:hover) {
  border-color: var(--border-strong);
  transform: translateY(-1px);
}
:where(.acad-course-card:focus-visible),
:where(.acad-meeting-card:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
:where(.acad-card-top) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
:where(.acad-card-badges) {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}
:where(.acad-code-pill) {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-1);
}
:where(.acad-cr-pill) {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-deep);
  font-size: 11px;
  font-weight: 650;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}
:where(.acad-sem-pill) {
  font-size: 11.5px;
  color: var(--muted);
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}
:where(.acad-course-title),
:where(.acad-meeting-title) {
  font-size: 14.5px;
  font-weight: 620;
  line-height: 1.35;
  color: var(--ink-1);
  overflow-wrap: anywhere;
  margin: 0;
}
:where(.acad-card-meta) {
  display: flex;
  align-items: center;
  gap: 6px 12px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: var(--ink-2);
}
:where(.acad-card-meta-item) {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
:where(.acad-card-meta-item .ico) {
  color: var(--muted);
}
:where(.acad-card-foot) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid var(--grid);
}
:where(.acad-card-tags) {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
:where(.acad-link) {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-2);
  text-decoration: none;
  margin-left: auto;
  transition: color 140ms ease;
}
:where(.acad-course-card:hover .acad-link),
:where(.acad-meeting-card:hover .acad-link),
:where(.acad-link:hover) {
  color: var(--ink-1);
}
:where(.acad-meeting-preview) {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.48;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}
:where(.acad-meetings-wrap) {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
:where(.acad-meeting-list) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  min-width: 0;
}

/* Empty State */
:where(.acad-empty) {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
  padding: 36px 22px;
}
:where(.acad-empty-ico) {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: var(--accent-soft);
  color: var(--accent);
  display: grid;
  place-items: center;
}
:where(.acad-empty h3) {
  font-size: 16px;
  font-weight: 620;
  color: var(--ink-1);
  margin: 0;
}
:where(.acad-empty p) {
  font-size: 13px;
  color: var(--muted);
  max-width: 460px;
  line-height: 1.5;
  margin: 0;
}
:where(.acad-empty-actions) {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 6px;
}

/* Side-Peek Drawer Content */
:where(.acad-drawer-sec) {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 20px;
}
:where(.acad-drawer-sec:last-child) {
  margin-bottom: 0;
}
:where(.acad-prop-grid) {
  display: grid;
  grid-template-columns: minmax(112px, 134px) minmax(0, 1fr);
  gap: 1px;
  background: var(--grid);
  border: 1px solid var(--border);
  border-radius: 11px;
  overflow: hidden;
  font-size: 12.5px;
}
:where(.acad-prop-k),
:where(.acad-prop-v) {
  background: var(--surface-1);
  padding: 8px 11px;
  min-width: 0;
  overflow-wrap: anywhere;
}
:where(.acad-prop-k) {
  color: var(--muted);
  font-weight: 550;
  font-size: 11.5px;
  display: flex;
  align-items: center;
}
:where(.acad-prop-v) {
  color: var(--ink-1);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
:where(.acad-toggle-btn) {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 0;
  background: transparent;
  color: var(--ink-1);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 550;
  cursor: pointer;
  padding: 0;
}
:where(.acad-switch) {
  width: 34px;
  height: 19px;
  border-radius: 99px;
  background: var(--grid);
  border: 1px solid var(--border-strong);
  position: relative;
  transition: background 180ms ease, border-color 180ms ease;
  flex: 0 0 auto;
}
:where(.acad-switch::after) {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 13px;
  height: 13px;
  border-radius: 99px;
  background: var(--surface-1);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
  transition: transform 200ms cubic-bezier(0.32, 0.72, 0, 1);
}
:where(.acad-toggle-btn.is-on .acad-switch) {
  background: var(--warning);
  border-color: var(--warning);
}
:where(.acad-toggle-btn.is-on .acad-switch::after) {
  transform: translateX(15px);
}
:where(.acad-notes-box) {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 11px 13px;
  font-size: 13px;
  color: var(--ink-2);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.55;
}
:where(.acad-checklist) {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
:where(.acad-task-item) {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-1);
  transition: border-color 150ms ease, background 150ms ease;
}
:where(.acad-task-item.is-done) {
  background: var(--surface-2);
}
:where(.acad-check-btn) {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  margin: 0;
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: flex-start;
  gap: 9px;
  text-align: left;
  font-family: inherit;
  color: var(--ink-1);
  cursor: pointer;
}
.acad-task-item .acad-check-box {
  width: 18px;
  height: 18px;
  flex: 0 0 18px;
  padding: 0;
  margin-top: 1px;
  border-radius: 5px;
  border: 1.5px solid var(--border-strong);
  background: var(--surface-1);
  color: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 180ms ease, border-color 180ms ease, transform 220ms cubic-bezier(0.32, 0.72, 0, 1);
}
:where(.acad-check-box svg path) {
  stroke-dasharray: 22;
  stroke-dashoffset: 22;
  transition: stroke-dashoffset 240ms cubic-bezier(0.22, 1, 0.36, 1) 40ms;
}
.acad-check-btn.is-checked .acad-check-box {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--on-accent);
  animation: acadCheckPop 260ms cubic-bezier(0.32, 0.72, 0, 1);
}
:where(.acad-check-btn.is-checked .acad-check-box svg path) {
  stroke-dashoffset: 0;
}
@keyframes acadCheckPop {
  0% { transform: scale(1); }
  40% { transform: scale(0.84); }
  75% { transform: scale(1.08); }
  100% { transform: scale(1); }
}
:where(.acad-task-copy) {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1 1 auto;
}
:where(.acad-strike) {
  font-size: 13px;
  line-height: 1.4;
  color: var(--ink-1);
  overflow-wrap: anywhere;
  transition: color 180ms ease;
}
:where(.acad-check-btn.is-checked .acad-strike) {
  text-decoration: line-through;
  color: var(--muted);
}
:where(.acad-task-meta) {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
:where(.acad-del-btn) {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--muted);
  width: 26px;
  height: 26px;
  border-radius: 6px;
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  flex: 0 0 auto;
  transition: background 120ms ease, color 120ms ease;
}
:where(.acad-del-btn:hover) {
  background: var(--surface-2);
  color: var(--critical);
}
:where(.acad-quick-form) {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 12px;
  border-radius: 10px;
  border: 1px dashed var(--border-strong);
  background: var(--surface-2);
  margin-top: 6px;
}
:where(.acad-quick-row) {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
:where(.acad-quick-form input),
:where(.acad-quick-form select) {
  font-family: inherit;
  font-size: 12.5px;
  padding: 6px 9px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--surface-1);
  color: var(--ink-1);
  min-width: 0;
}
:where(.acad-quick-form input[type="text"]) {
  width: 100%;
}
:where(.acad-quick-row select),
:where(.acad-quick-row input[type="date"]) {
  flex: 1 1 116px;
}
:where(.acad-drawer-foot) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
}

@media (max-width: 900px) {
  :where(.acad-split) {
    grid-template-columns: minmax(0, 1fr);
  }
  :where(.acad-summary) {
    position: static;
  }
  :where(.acad-meeting-list) {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 520px) {
  :where(.acad-prop-grid) {
    grid-template-columns: minmax(0, 1fr);
  }
  :where(.acad-prop-k) {
    padding-bottom: 2px;
  }
  :where(.acad-prop-v) {
    padding-top: 2px;
  }
}
`;
  document.head.appendChild(style);
}

/* ================= helpers puros de formatação ================= */

function round2(n) {
  return Math.round(n * 100) / 100;
}

function fmtNum(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return "0";
  if (Math.abs(num - Math.round(num)) < 1e-6) return String(Math.round(num));
  return String(round2(num)).replace(".", ",");
}

function fmtIra(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return "—";
  return num.toFixed(2).replace(".", ",");
}

function catInfo(id) {
  return CAT_BY_ID[id] || { id: id || "eletiva", label: id || "Eletiva", shortLabel: id || "Eletiva", tone: "" };
}

function statusInfo(id) {
  return STATUS_BY_ID[id] || { id: id || "planejada", label: id || "Planejada", tone: "" };
}

function taskTypeInfo(id) {
  return TASK_TYPE_BY_ID[id] || { id: id || "leitura", label: "Leitura", shortLabel: "Leitura" };
}

function milestoneStatusInfo(id) {
  return MILESTONE_STATUS_BY_ID[id] || { id: "planejada", label: "Planejada", tone: "" };
}

function topicInfo(id) {
  return TOPIC_BY_ID[id] || { id: "geral", label: "Orientação Geral", tone: "" };
}

function isDoneFlag(val) {
  return val === true || val === "sim";
}

function resolvedCourseHours(course, hoursPerCredit) {
  const rawH = course?.hours !== "" && course?.hours !== null && course?.hours !== undefined
    ? Number(course.hours)
    : NaN;
  if (Number.isFinite(rawH) && rawH > 0) return round2(rawH);
  const cr = Number(course?.credits);
  return Number.isFinite(cr) && cr > 0 ? round2(cr * (hoursPerCredit || 15)) : 0;
}

function formatCourseGrade(course) {
  const concept = String(course?.gradeConcept || "").trim();
  const rawNum = course?.gradeNumeric;
  const hasNum = rawNum !== "" && rawNum !== null && rawNum !== undefined && Number.isFinite(Number(String(rawNum).replace(",", ".")));
  const numTxt = hasNum ? Number(String(rawNum).replace(",", ".")).toFixed(1).replace(".", ",") : "";
  if (concept && numTxt) return `${concept} (${numTxt})`;
  if (numTxt) return `Nota ${numTxt}`;
  if (concept) return concept === "Aprovado" ? "Aprovado" : `Conceito ${concept}`;
  return "";
}

function semesterSortKey(sem) {
  const s = String(sem || "").trim();
  if (!s) return 99999;
  if (s.toLowerCase() === "aproveitamento") return 0;
  const m = s.match(/^(\d{4})\/([12])$/);
  if (m) return Number(m[1]) * 10 + Number(m[2]);
  return 99990;
}

function sortCourses(list, { newestFirst = false } = {}) {
  return [...list].sort((a, b) => {
    const sa = semesterSortKey(a?.semester);
    const sb = semesterSortKey(b?.semester);
    if (sa !== sb) return newestFirst ? sb - sa : sa - sb;
    const ca = String(a?.code || a?.name || "");
    const cb = String(b?.code || b?.name || "");
    return ca.localeCompare(cb, "pt-BR");
  });
}

function formatDueBadge(dueISO, todayISO) {
  if (!dueISO) return "";
  const days = diffDaysISO(todayISO, dueISO);
  if (days === null) return `<span class="badge"><i></i>${esc(fmtDate(dueISO))}</span>`;
  if (days < 0) {
    const atraso = Math.abs(days);
    return `<span class="badge b-crit" title="${esc(fmtDate(dueISO))}"><i></i>Atrasada ${atraso}d</span>`;
  }
  if (days === 0) return `<span class="badge b-crit" title="${esc(fmtDate(dueISO))}"><i></i>Hoje</span>`;
  if (days <= 2) return `<span class="badge b-crit" title="${esc(fmtDate(dueISO))}"><i></i>Em ${days}d</span>`;
  if (days <= 7) return `<span class="badge b-warn" title="${esc(fmtDate(dueISO))}"><i></i>${esc(fmtDate(dueISO))}</span>`;
  return `<span class="badge"><i></i>${esc(fmtDate(dueISO))}</span>`;
}

function pendingTasksSummary(course) {
  const tasks = Array.isArray(course?.tasks) ? course.tasks.filter(t => t && typeof t === "object") : [];
  if (!tasks.length) return null;
  const pending = tasks.filter(t => !isDoneFlag(t.done));
  if (!pending.length) {
    return { count: 0, label: `${tasks.length}/${tasks.length} concluídas`, tone: "b-good" };
  }
  const readingCount = pending.filter(t => (t.type || "leitura") === "leitura").length;
  const onlyReadings = readingCount === pending.length;
  const label = onlyReadings
    ? `${pending.length} ${pending.length === 1 ? "leitura" : "leituras"}`
    : `${pending.length} ${pending.length === 1 ? "tarefa" : "tarefas"}`;
  const today = hojeLocal();
  const hasUrgent = pending.some(t => {
    const d = diffDaysISO(today, t.dueDate);
    return d !== null && d <= 2;
  });
  return { count: pending.length, label, tone: hasUrgent ? "b-crit" : "b-blue" };
}

function nextMilestoneStatus(cur) {
  if (cur === "planejada") return "em_curso";
  if (cur === "em_curso") return "aprovada";
  return "planejada";
}

function updateProfileButtonLabel(goalTotal) {
  const btn = $("#btn-acad-profile");
  if (!btn) return;
  const label = `Meta ${fmtNum(goalTotal)} cr.`;
  const span = btn.querySelector("span");
  if (span) span.textContent = label;
  else btn.textContent = label;
}

/* ================= ações de estado compartilhadas ================= */

function commitCoursesChange(courseId = null, views = ["academico", "hoje"]) {
  save({
    dirtyLists: ["courses"],
    dirtyIds: courseId ? [courseId] : undefined,
    views,
  });
  markDirty(views);
  renderDirty();
  refreshDynamicIsland();
}

function commitMeetingsChange(meetingId = null, views = ["academico", "hoje"]) {
  save({
    dirtyLists: ["meetings"],
    dirtyIds: meetingId ? [meetingId] : undefined,
    views,
  });
  markDirty(views);
  renderDirty();
  refreshDynamicIsland();
}

function loadStarterCourses() {
  if (!Array.isArray(state.courses)) state.courses = [];
  const existingKeys = new Set(state.courses.map(c => c?.templateKey).filter(Boolean));
  const existingSigs = new Set(
    state.courses.map(c => `${normTxt(c?.code || "")}|${normTxt(c?.name || "")}`).filter(s => s !== "|"),
  );

  let added = 0;
  let addedCredits = 0;
  for (const tpl of STARTER_COURSES) {
    const sig = `${normTxt(tpl.code || "")}|${normTxt(tpl.name || "")}`;
    if (tpl.templateKey && existingKeys.has(tpl.templateKey)) continue;
    if (existingSigs.has(sig)) continue;
    state.courses.push({
      ...tpl,
      id: uid(),
      tasks: Array.isArray(tpl.tasks)
        ? tpl.tasks.map(t => ({ ...t, id: t.id || uid() }))
        : [],
    });
    if (tpl.templateKey) existingKeys.add(tpl.templateKey);
    existingSigs.add(sig);
    added++;
    addedCredits += Number(tpl.credits) || 0;
  }

  if (!added) {
    toast("As disciplinas exemplo do PPG-Botânica já estão cadastradas.");
    return 0;
  }

  commitCoursesChange(null, ["academico", "hoje", "campo"]);
  toast(`${added} ${added === 1 ? "disciplina carregada" : "disciplinas carregadas"} (${fmtNum(addedCredits)} cr.).`);
  return added;
}

function cycleMilestone(milestoneKey) {
  const profile = getAcademicProfile();
  const entry = profile.milestones?.[milestoneKey];
  if (!entry) return;
  const next = nextMilestoneStatus(entry.status);
  entry.status = next;
  saveAcademicProfile(profile, { views: ["academico", "hoje"] });
  markDirty(["academico", "hoje"]);
  renderDirty();
  refreshDynamicIsland();
  toast(`${entry.label}: ${milestoneStatusInfo(next).label}`);
}

/* ================= renderização: Disciplinas & Créditos (36 cr.) ================= */

function buildCreditSummaryHTML(profile, stats) {
  const r = 54;
  const circ = 2 * Math.PI * r;
  const earnedFrac = stats.goalTotal > 0 ? Math.min(1, Math.max(0, stats.earned / stats.goalTotal)) : 0;
  const activeFrac = stats.goalTotal > 0
    ? Math.min(1, Math.max(0, (stats.earned + stats.inProgress) / stats.goalTotal))
    : 0;
  const earnedOffset = (circ * (1 - earnedFrac)).toFixed(2);
  const activeOffset = (circ * (1 - activeFrac)).toFixed(2);

  const mandPct = stats.goalMandatory > 0
    ? Math.min(100, Math.round((stats.mandatoryEarned / stats.goalMandatory) * 100))
    : 0;
  const elecPct = stats.goalElective > 0
    ? Math.min(100, Math.round((stats.electiveEarned / stats.goalElective) * 100))
    : 0;

  const iraDisplay = stats.ira !== null ? fmtIra(stats.ira) : "—";
  const iraSub = stats.ira === null
    ? "sem notas fechadas"
    : stats.iraIsEstimated
      ? "estimado por conceito"
      : "ponderado por créditos";

  const remSub = stats.inProgress > 0
    ? `${fmtNum(stats.remainingAfterActive)} cr. após ativas`
    : (stats.remaining === 0 ? "meta integralizada ✓" : "para integralizar");

  const metaParts = [
    profile.entrySemester ? `Ingresso ${profile.entrySemester}` : "",
    profile.defenseTarget ? `Defesa ${fmtDate(profile.defenseTarget)}` : "",
  ].filter(Boolean).join(" · ");

  const milestoneRows = Object.entries(profile.milestones || {}).map(([key, m]) => {
    const st = milestoneStatusInfo(m.status);
    const subParts = [m.date ? fmtDate(m.date) : "", m.notes || ""].filter(Boolean).join(" · ");
    return `
      <button type="button" class="acad-milestone-btn" data-cycle-milestone="${esc(key)}"
        title="Clique para alternar: Planejada → Em curso → Aprovada">
        <span class="acad-milestone-main">
          <span class="acad-milestone-name">${esc(m.label)}</span>
          ${subParts ? `<span class="acad-milestone-meta">${esc(subParts)}</span>` : ""}
        </span>
        <span class="badge ${esc(st.tone)}"><i></i>${esc(st.label)}</span>
      </button>
    `;
  }).join("");

  return `
    <aside class="card acad-summary" aria-label="Resumo de créditos e marcos PPG">
      <div class="acad-summary-head">
        <div class="acad-program">${esc(profile.program)}</div>
        ${metaParts ? `<div class="acad-program-meta">${esc(metaParts)}</div>` : ""}
      </div>

      <div class="acad-ring-block">
        <div class="acad-ring-wrap">
          <svg viewBox="0 0 132 132" class="acad-ring-svg" aria-hidden="true">
            <circle cx="66" cy="66" r="${r}" fill="none" stroke="var(--grid)" stroke-width="9" />
            <circle class="acad-ring-arc" cx="66" cy="66" r="${r}" fill="none"
              stroke="color-mix(in srgb, var(--accent) 34%, var(--surface-2))" stroke-width="9"
              stroke-linecap="round" stroke-dasharray="${circ.toFixed(2)}"
              stroke-dashoffset="${activeOffset}"
              opacity="${activeFrac > earnedFrac ? "1" : "0"}" />
            <circle class="acad-ring-arc" cx="66" cy="66" r="${r}" fill="none"
              stroke="var(--accent)" stroke-width="9"
              stroke-linecap="round" stroke-dasharray="${circ.toFixed(2)}"
              stroke-dashoffset="${earnedOffset}"
              opacity="${earnedFrac > 0 ? "1" : "0"}" />
          </svg>
          <div class="acad-ring-center">
            <div class="acad-ring-val">
              ${renderRollingNumber(fmtNum(stats.earned), { key: "acad-earned" })}<span class="acad-ring-den">/${fmtNum(stats.goalTotal)}</span>
            </div>
            <div class="acad-ring-cap">créditos · ${stats.pctEarned}%</div>
          </div>
        </div>
        <div class="acad-ring-legend">
          <span><i class="acad-dot" style="background:var(--accent)"></i>Concluídos (${fmtNum(stats.earned)})</span>
          <span><i class="acad-dot" style="background:color-mix(in srgb, var(--accent) 42%, var(--surface-2))"></i>Em curso (+${fmtNum(stats.inProgress)})</span>
        </div>
      </div>

      <div class="acad-bars">
        <div class="acad-bar-item">
          <div class="acad-bar-top">
            <span>Obrigatórias</span>
            <strong>${fmtNum(stats.mandatoryEarned)}/${fmtNum(stats.goalMandatory)} cr.</strong>
          </div>
          <div class="pbar"><i style="width:${mandPct}%"></i></div>
        </div>
        <div class="acad-bar-item">
          <div class="acad-bar-top">
            <span>Eletivas</span>
            <strong>${fmtNum(stats.electiveEarned)}/${fmtNum(stats.goalElective)} cr.</strong>
          </div>
          <div class="pbar"><i style="width:${elecPct}%"></i></div>
        </div>
        ${stats.otherEarned > 0 ? `<div class="acad-bar-note">+ ${fmtNum(stats.otherEarned)} cr. em aproveitamento / docência / complementares</div>` : ""}
      </div>

      <div class="acad-kpis">
        <div class="acad-kpi">
          <span class="acad-kpi-label">Em curso</span>
          <span class="acad-kpi-val">+${renderRollingNumber(fmtNum(stats.inProgress), { key: "acad-inprog" })} cr.</span>
          <span class="acad-kpi-sub">${stats.activeCount} ${stats.activeCount === 1 ? "disciplina" : "disciplinas"}</span>
        </div>
        <div class="acad-kpi">
          <span class="acad-kpi-label">Faltam</span>
          <span class="acad-kpi-val">${renderRollingNumber(fmtNum(stats.remaining), { key: "acad-rem" })} cr.</span>
          <span class="acad-kpi-sub">${esc(remSub)}</span>
        </div>
        <div class="acad-kpi">
          <span class="acad-kpi-label">Carga horária</span>
          <span class="acad-kpi-val">${renderRollingNumber(fmtNum(stats.totalHours), { key: "acad-hours" })} h</span>
          <span class="acad-kpi-sub">${stats.completedCount} ${stats.completedCount === 1 ? "concluída" : "concluídas"}</span>
        </div>
        <div class="acad-kpi">
          <span class="acad-kpi-label">IRA ponderado</span>
          <span class="acad-kpi-val">${esc(iraDisplay)}</span>
          <span class="acad-kpi-sub">${esc(iraSub)}</span>
        </div>
      </div>

      <div class="acad-milestones">
        <div class="acad-sec-head">
          <span class="acad-sec-title">Marcos PPG-Botânica</span>
          <span class="acad-sec-hint">clique para avançar</span>
        </div>
        ${milestoneRows}
      </div>

      <div class="acad-summary-foot">
        <button type="button" class="btn ghost sm" data-acad-action="open-profile">
          Configurar meta (${fmtNum(stats.goalTotal)} cr.)
        </button>
      </div>
    </aside>
  `;
}

function buildCourseCardHTML(course) {
  const st = statusInfo(course.status);
  const gradeTxt = formatCourseGrade(course);
  const tasksPill = pendingTasksSummary(course);
  const creditsNum = Number(course.credits);
  const creditsTxt = Number.isFinite(creditsNum) && creditsNum > 0 ? `${fmtNum(creditsNum)} cr.` : "";

  return `
    <article class="card acad-course-card" role="button" tabindex="0" data-open-course="${esc(course.id)}">
      <div class="acad-card-top">
        <div class="acad-card-badges">
          ${course.code ? `<span class="code-mono acad-code-pill">${esc(course.code)}</span>` : ""}
          ${creditsTxt ? `<span class="acad-cr-pill">${esc(creditsTxt)}</span>` : ""}
          ${course.semester ? `<span class="acad-sem-pill">${esc(course.semester)}</span>` : ""}
        </div>
        <span class="badge ${esc(st.tone)}"><i></i>${esc(st.label)}</span>
      </div>

      <h4 class="acad-course-title">${esc(course.name || "Disciplina sem nome")}</h4>

      ${(course.professor || gradeTxt) ? `
        <div class="acad-card-meta">
          ${course.professor ? `<span class="acad-card-meta-item">${icon("graduationCap", { size: 13 })}<span>${esc(course.professor)}</span></span>` : ""}
          ${gradeTxt ? `<span class="acad-card-meta-item"><strong>${esc(gradeTxt)}</strong></span>` : ""}
        </div>
      ` : ""}

      <div class="acad-card-foot">
        <div class="acad-card-tags">
          ${tasksPill ? `<span class="badge ${esc(tasksPill.tone)}"><i></i>${esc(tasksPill.label)}</span>` : ""}
          ${course.blocksField === true ? `<span class="badge b-warn" title="Sinalizada como bloqueio de janela de campo em Quando ir?"><i></i>Bloqueia campo</span>` : ""}
        </div>
        <span class="css-link acad-link">Detalhes ${icon("arrowUpRight", { size: 12 })}</span>
      </div>
    </article>
  `;
}

function buildCourseStreamHTML(courses, profile, stats) {
  if (!courses.length) {
    return `
      <div class="acad-stream">
        <div class="card acad-empty">
          <div class="acad-empty-ico">${icon("graduationCap", { size: 22 })}</div>
          <h3>Nenhuma disciplina cadastrada ainda</h3>
          <p>Acompanhe seus ${fmtNum(stats.goalTotal)} créditos do ${esc(profile.program)}, leituras semanais, IRA ponderado e bloqueios de janela de campo.</p>
          <div class="acad-empty-actions">
            <button type="button" class="btn primary" data-acad-action="add-course">+ Nova disciplina</button>
            <button type="button" class="btn ghost" data-acad-action="load-starters">Carregar exemplo (4 disciplinas PPG-Botânica)</button>
          </div>
        </div>
      </div>
    `;
  }

  const activeList = sortCourses(courses.filter(c => c.status === "em_curso"), { newestFirst: false });
  const doneList = sortCourses(courses.filter(c => c.status === "concluida" || c.status === "dispensada"), { newestFirst: true });
  const plannedList = sortCourses(courses.filter(c => c.status === "planejada"), { newestFirst: false });
  const droppedList = sortCourses(courses.filter(c => c.status === "trancada"), { newestFirst: true });

  const counts = {
    all: courses.length,
    em_curso: activeList.length,
    concluidas: doneList.length,
    planejadas: plannedList.length,
  };

  const groups = [];
  if (courseFilter === "all" || courseFilter === "em_curso") {
    if (activeList.length) groups.push({ title: "Em curso", items: activeList });
  }
  if (courseFilter === "all" || courseFilter === "concluidas") {
    if (doneList.length) groups.push({ title: "Concluídas & Aproveitadas", items: doneList });
  }
  if (courseFilter === "all" || courseFilter === "planejadas") {
    if (plannedList.length) groups.push({ title: "Planejadas", items: plannedList });
  }
  if (courseFilter === "all" && droppedList.length) {
    groups.push({ title: "Trancadas", items: droppedList });
  }

  const chipsHTML = COURSE_FILTERS.map(f => `
    <button type="button" class="acad-chip${courseFilter === f.id ? " active" : ""}"
      data-course-filter="${esc(f.id)}" aria-pressed="${courseFilter === f.id ? "true" : "false"}">
      <span>${esc(f.label)}</span>
      <span class="acad-chip-count">${counts[f.id]}</span>
    </button>
  `).join("");

  const groupsHTML = groups.length
    ? groups.map(g => {
      const subCr = round2(g.items.reduce((acc, c) => acc + (Number(c.credits) > 0 ? Number(c.credits) : 0), 0));
      return `
        <section class="acad-group">
          <div class="acad-group-head">
            <h3>${esc(g.title)}</h3>
            <span class="acad-group-sub">${g.items.length} ${g.items.length === 1 ? "disc." : "discs."} · ${fmtNum(subCr)} cr.</span>
          </div>
          <div class="acad-course-list">
            ${g.items.map(buildCourseCardHTML).join("")}
          </div>
        </section>
      `;
    }).join("")
    : `
      <div class="card acad-empty">
        <h3>Nenhuma disciplina neste filtro</h3>
        <p>Cadastre uma nova disciplina ou volte para visualizar todas as ${courses.length} cadastradas.</p>
        <div class="acad-empty-actions">
          <button type="button" class="btn ghost sm" data-course-filter="all">Ver todas</button>
          <button type="button" class="btn primary sm" data-acad-action="add-course">+ Nova disciplina</button>
        </div>
      </div>
    `;

  const pendingNote = stats.pendingTasks > 0
    ? `${stats.pendingTasks} ${stats.pendingTasks === 1 ? "tarefa pendente" : "tarefas pendentes"}`
    : "Sem tarefas pendentes";

  return `
    <div class="acad-stream">
      <div class="acad-filter-bar">
        <div class="acad-chips" role="group" aria-label="Filtrar disciplinas por status">${chipsHTML}</div>
        <span class="acad-stream-summary">${esc(pendingNote)}</span>
      </div>
      ${groupsHTML}
    </div>
  `;
}

function bindCoursesPaneEvents(container) {
  if (!container || boundCoursesPanes.has(container)) return;
  boundCoursesPanes.add(container);

  const handleTrigger = target => {
    if (!target || typeof target.closest !== "function") return;

    const filterBtn = target.closest("[data-course-filter]");
    if (filterBtn) {
      courseFilter = filterBtn.dataset.courseFilter || "all";
      renderCoursesPane();
      return;
    }

    const milestoneBtn = target.closest("[data-cycle-milestone]");
    if (milestoneBtn) {
      cycleMilestone(milestoneBtn.dataset.cycleMilestone);
      return;
    }

    const actionBtn = target.closest("[data-acad-action]");
    if (actionBtn) {
      const act = actionBtn.dataset.acadAction;
      if (act === "add-course") {
        const defStatus = courseFilter === "planejadas"
          ? "planejada"
          : courseFilter === "concluidas"
            ? "concluida"
            : "em_curso";
        openCourseEditor(null, { status: defStatus });
      } else if (act === "load-starters") {
        loadStarterCourses();
      } else if (act === "open-profile") {
        openAcademicProfileModal();
      }
      return;
    }

    const card = target.closest("[data-open-course]");
    if (card) {
      openCourseDrawer(card.dataset.openCourse);
    }
  };

  container.addEventListener("click", e => handleTrigger(e.target));
  container.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const card = e.target?.closest?.("[data-open-course]");
    if (card && e.target === card) {
      e.preventDefault();
      openCourseDrawer(card.dataset.openCourse);
    }
  });
}

function renderCoursesPane() {
  const container = $("#acad-courses");
  if (!container) return;
  bindCoursesPaneEvents(container);

  const profile = getAcademicProfile();
  const stats = academicStats();
  const courses = (state.courses || []).filter(c => c && typeof c === "object");

  updateProfileButtonLabel(stats.goalTotal);

  container.innerHTML = `
    <div class="acad-split">
      ${buildCreditSummaryHTML(profile, stats)}
      ${buildCourseStreamHTML(courses, profile, stats)}
    </div>
  `;
  animateNumbers(container);
}

/* ================= renderização: Orientação (Reuniões JPMA & CEZ) ================= */

function buildMeetingCardHTML(meeting, todayISO) {
  const topic = topicInfo(meeting.topic);
  const actions = Array.isArray(meeting.actions) ? meeting.actions.filter(a => a && typeof a === "object") : [];
  const openActions = actions.filter(a => !isDoneFlag(a.done));
  const hasOverdue = openActions.some(a => {
    const d = diffDaysISO(todayISO, a.dueDate);
    return d !== null && d < 0;
  });

  let actionBadge = "";
  if (openActions.length > 0) {
    actionBadge = `<span class="badge ${hasOverdue ? "b-crit" : "b-warn"}"><i></i>${openActions.length} ${openActions.length === 1 ? "ação pendente" : "ações pendentes"}</span>`;
  } else if (actions.length > 0) {
    actionBadge = `<span class="badge b-good"><i></i>${actions.length}/${actions.length} concluídas</span>`;
  }

  return `
    <article class="card acad-meeting-card" role="button" tabindex="0" data-open-meeting="${esc(meeting.id)}">
      <div class="acad-card-top">
        <div class="acad-card-badges">
          <span class="code-mono acad-code-pill">${esc(meeting.date ? fmtDate(meeting.date) : "Sem data")}</span>
          <span class="badge ${esc(topic.tone)}"><i></i>${esc(topic.label)}</span>
        </div>
        ${actionBadge}
      </div>

      <h4 class="acad-meeting-title">${esc(meeting.title || "Reunião de orientação")}</h4>

      ${meeting.participants ? `
        <div class="acad-card-meta">
          <span class="acad-card-meta-item">${icon("users", { size: 13 })}<span>${esc(meeting.participants)}</span></span>
        </div>
      ` : ""}

      ${meeting.notes ? `<p class="acad-meeting-preview">${esc(meeting.notes)}</p>` : ""}

      <div class="acad-card-foot">
        <div class="acad-card-tags">
          ${meeting.docUrl && isSafeHttpUrl(meeting.docUrl) ? `<span class="badge"><i></i>Ata vinculada</span>` : ""}
        </div>
        <span class="css-link acad-link">Abrir ata &amp; ações ${icon("arrowUpRight", { size: 12 })}</span>
      </div>
    </article>
  `;
}

function bindMeetingsPaneEvents(container) {
  if (!container || boundMeetingsPanes.has(container)) return;
  boundMeetingsPanes.add(container);

  container.addEventListener("click", e => {
    const target = e.target;
    if (!target || typeof target.closest !== "function") return;

    const topicBtn = target.closest("[data-meeting-topic]");
    if (topicBtn) {
      meetingTopicFilter = topicBtn.dataset.meetingTopic || "all";
      renderMeetingsPane();
      return;
    }

    const actionBtn = target.closest("[data-acad-action]");
    if (actionBtn && actionBtn.dataset.acadAction === "add-meeting") {
      openMeetingEditor(null, meetingTopicFilter !== "all" ? { topic: meetingTopicFilter } : {});
      return;
    }

    const card = target.closest("[data-open-meeting]");
    if (card) {
      openMeetingDrawer(card.dataset.openMeeting);
    }
  });

  container.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const card = e.target?.closest?.("[data-open-meeting]");
    if (card && e.target === card) {
      e.preventDefault();
      openMeetingDrawer(card.dataset.openMeeting);
    }
  });
}

function renderMeetingsPane() {
  const container = $("#acad-meetings");
  if (!container) return;
  bindMeetingsPaneEvents(container);

  const meetings = (state.meetings || [])
    .filter(m => m && typeof m === "object")
    .sort((a, b) => {
      const da = String(a.date || "");
      const db = String(b.date || "");
      if (da !== db) return db.localeCompare(da);
      return String(a.title || "").localeCompare(String(b.title || ""), "pt-BR");
    });

  if (!meetings.length) {
    container.innerHTML = `
      <div class="card acad-empty">
        <div class="acad-empty-ico">${icon("users", { size: 22 })}</div>
        <h3>Nenhuma reunião de orientação registrada</h3>
        <p>Centralize atas com JPMA (UCPH), CEZ (INPA) e colaboradores, e acompanhe encaminhamentos com prazo direto na Fila da Semana.</p>
        <div class="acad-empty-actions">
          <button type="button" class="btn primary" data-acad-action="add-meeting">+ Registrar primeira reunião</button>
        </div>
      </div>
    `;
    return;
  }

  const presentTopics = new Set(meetings.map(m => m.topic || "geral"));
  if (meetingTopicFilter !== "all" && !presentTopics.has(meetingTopicFilter)) {
    meetingTopicFilter = "all";
  }

  const filtered = meetingTopicFilter === "all"
    ? meetings
    : meetings.filter(m => (m.topic || "geral") === meetingTopicFilter);

  const totalOpenActions = meetings.reduce((acc, m) => {
    const acts = Array.isArray(m.actions) ? m.actions : [];
    return acc + acts.filter(a => a && !isDoneFlag(a.done)).length;
  }, 0);

  const showTopicChips = presentTopics.size >= 2;
  const topicChipsHTML = showTopicChips
    ? `
      <div class="acad-chips" role="group" aria-label="Filtrar reuniões por tema">
        <button type="button" class="acad-chip${meetingTopicFilter === "all" ? " active" : ""}"
          data-meeting-topic="all" aria-pressed="${meetingTopicFilter === "all" ? "true" : "false"}">
          <span>Todas</span><span class="acad-chip-count">${meetings.length}</span>
        </button>
        ${MEETING_TOPICS.filter(t => presentTopics.has(t.id)).map(t => {
          const n = meetings.filter(m => (m.topic || "geral") === t.id).length;
          return `
            <button type="button" class="acad-chip${meetingTopicFilter === t.id ? " active" : ""}"
              data-meeting-topic="${esc(t.id)}" aria-pressed="${meetingTopicFilter === t.id ? "true" : "false"}">
              <span>${esc(t.label)}</span><span class="acad-chip-count">${n}</span>
            </button>
          `;
        }).join("")}
      </div>
    `
    : `<span class="acad-stream-summary">Orientação · JPMA &amp; CEZ</span>`;

  const todayISO = hojeLocal();
  container.innerHTML = `
    <div class="acad-meetings-wrap">
      <div class="acad-filter-bar">
        ${topicChipsHTML}
        <span class="acad-stream-summary">
          ${meetings.length} ${meetings.length === 1 ? "reunião" : "reuniões"} ·
          ${totalOpenActions} ${totalOpenActions === 1 ? "ação pendente" : "ações pendentes"}
        </span>
      </div>
      <div class="acad-meeting-list">
        ${filtered.map(m => buildMeetingCardHTML(m, todayISO)).join("")}
      </div>
    </div>
  `;
}

/* ================= Side-Peek Drawer: Disciplina ================= */

function buildCourseDrawerPayload(course) {
  const profile = getAcademicProfile();
  const cat = catInfo(course.category);
  const st = statusInfo(course.status);
  const hours = resolvedCourseHours(course, profile.hoursPerCredit);
  const gradeTxt = formatCourseGrade(course);
  const todayISO = hojeLocal();

  const dateRange = [
    course.startDate ? fmtDate(course.startDate) : "",
    course.endDate ? fmtDate(course.endDate) : "",
  ].filter(Boolean).join(" → ");

  const rawUrl = String(course.syllabusUrl || "").trim();
  const urlRow = rawUrl
    ? (isSafeHttpUrl(rawUrl)
      ? `<a class="css-link acad-link" style="margin-left:0;" href="${esc(rawUrl)}" target="_blank" rel="noopener noreferrer">Abrir ementa ${icon("external", { size: 12 })}</a>`
      : `<span class="hint">URL inválida (use http:// ou https://)</span>`)
    : `<span class="hint">—</span>`;

  const tasks = Array.isArray(course.tasks) ? course.tasks.filter(t => t && typeof t === "object") : [];
  const doneCount = tasks.filter(t => isDoneFlag(t.done)).length;
  const taskPct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;

  const sortedTasks = [...tasks].sort((a, b) => {
    const da = isDoneFlag(a.done) ? 1 : 0;
    const db = isDoneFlag(b.done) ? 1 : 0;
    if (da !== db) return da - db;
    const dueA = String(a.dueDate || "9999-99-99");
    const dueB = String(b.dueDate || "9999-99-99");
    if (dueA !== dueB) return dueA.localeCompare(dueB);
    return (Number(a.week) || 999) - (Number(b.week) || 999);
  });

  const tasksListHTML = sortedTasks.length
    ? sortedTasks.map(t => {
      const done = isDoneFlag(t.done);
      const tType = taskTypeInfo(t.type);
      const safeLink = t.link && isSafeHttpUrl(t.link)
        ? `<a class="css-link acad-link" style="margin-left:0;" href="${esc(t.link)}" target="_blank" rel="noopener noreferrer">Link ${icon("external", { size: 11 })}</a>`
        : "";
      return `
        <div class="acad-task-item${done ? " is-done" : ""}">
          <button type="button" role="checkbox" aria-checked="${done ? "true" : "false"}"
            class="sk-check-row acad-check-btn${done ? " is-checked" : ""}"
            data-toggle-course-task="${esc(t.id)}">
            <span class="sk-check sk-check-box acad-check-box${done ? " is-checked" : ""}">${CHECK_SVG}</span>
            <span class="acad-task-copy">
              <span class="sk-strike acad-strike">${esc(t.title || "Tarefa sem título")}</span>
              <span class="acad-task-meta">
                <span class="badge"><i></i>${esc(tType.shortLabel)}</span>
                ${t.week ? `<span class="badge"><i></i>Sem. ${esc(t.week)}</span>` : ""}
                ${t.dueDate ? formatDueBadge(t.dueDate, todayISO) : ""}
                ${safeLink}
              </span>
            </span>
          </button>
          <button type="button" class="acad-del-btn" data-del-course-task="${esc(t.id)}"
            aria-label="Remover tarefa" title="Remover tarefa">
            ${icon("x", { size: 14 })}
          </button>
        </div>
      `;
    }).join("")
    : `<div class="hint" style="padding:4px 2px;">Nenhuma leitura ou entrega cadastrada ainda. Adicione abaixo para acompanhar na Fila da Semana.</div>`;

  const bodyHTML = `
    <section class="acad-drawer-sec">
      <div class="acad-prop-grid">
        <div class="acad-prop-k">Semestre</div>
        <div class="acad-prop-v"><span class="code-mono">${esc(course.semester || "—")}</span></div>

        <div class="acad-prop-k">Categoria</div>
        <div class="acad-prop-v"><span class="badge ${esc(cat.tone)}"><i></i>${esc(cat.label)}</span></div>

        <div class="acad-prop-k">Créditos / Horas</div>
        <div class="acad-prop-v"><span class="code-mono">${fmtNum(course.credits || 0)} cr. · ${fmtNum(hours)} h</span></div>

        <div class="acad-prop-k">Status</div>
        <div class="acad-prop-v"><span class="badge ${esc(st.tone)}"><i></i>${esc(st.label)}</span></div>

        <div class="acad-prop-k">Professor(a)</div>
        <div class="acad-prop-v">${esc(course.professor || "—")}</div>

        <div class="acad-prop-k">Instituição</div>
        <div class="acad-prop-v">${esc(course.institution || "—")}</div>

        <div class="acad-prop-k">Horário / Local</div>
        <div class="acad-prop-v">${esc(course.schedule || "—")}</div>

        <div class="acad-prop-k">Datas</div>
        <div class="acad-prop-v">${esc(dateRange || "—")}</div>

        <div class="acad-prop-k">Conceito / Nota</div>
        <div class="acad-prop-v">${esc(gradeTxt || "—")}</div>

        <div class="acad-prop-k">Bloqueia campo</div>
        <div class="acad-prop-v">
          <button type="button" role="switch" aria-checked="${course.blocksField === true ? "true" : "false"}"
            class="acad-toggle-btn${course.blocksField === true ? " is-on" : ""}"
            data-toggle-blocks-field="${esc(course.id)}">
            <span class="acad-switch" aria-hidden="true"></span>
            <span>${course.blocksField === true ? "Sim (bloqueia “Quando ir?”)" : "Não bloqueia saídas"}</span>
          </button>
        </div>

        <div class="acad-prop-k">Ementa</div>
        <div class="acad-prop-v">${urlRow}</div>
      </div>
    </section>

    ${course.notes ? `
      <section class="acad-drawer-sec">
        <div class="acad-sec-head">
          <span class="acad-sec-title">Notas &amp; Avaliação</span>
        </div>
        <div class="acad-notes-box">${esc(course.notes)}</div>
      </section>
    ` : ""}

    <section class="acad-drawer-sec">
      <div class="acad-sec-head">
        <span class="acad-sec-title">Leituras &amp; Entregáveis</span>
        <span class="badge ${tasks.length && doneCount === tasks.length ? "b-good" : ""}"><i></i>${doneCount}/${tasks.length}</span>
      </div>
      ${tasks.length ? `<div class="pbar"><i style="width:${taskPct}%"></i></div>` : ""}
      <div class="acad-checklist">
        ${tasksListHTML}
      </div>
      <form class="acad-quick-form" data-add-course-task="${esc(course.id)}">
        <input type="text" name="title" placeholder="Nova leitura, seminário, entrega ou prova…" autocomplete="off" required>
        <div class="acad-quick-row">
          <select name="type" aria-label="Tipo da tarefa">
            ${COURSE_TASK_TYPES.map(t => `<option value="${esc(t.id)}">${esc(t.shortLabel)}</option>`).join("")}
          </select>
          <input type="date" name="dueDate" aria-label="Prazo da tarefa">
          <button type="submit" class="btn primary sm">+ Adicionar</button>
        </div>
      </form>
    </section>
  `;

  const footerHTML = `
    <div class="acad-drawer-foot">
      <button type="button" class="btn ghost sm" data-drawer-edit-course="${esc(course.id)}">Editar disciplina</button>
      <button type="button" class="btn primary sm" data-close-drawer>Fechar</button>
    </div>
  `;

  return {
    eyebrow: [course.code, cat.shortLabel].filter(Boolean).join(" · ") || "Disciplina",
    title: course.name || "Disciplina",
    subtitle: `${course.semester || "Sem semestre"} · ${fmtNum(course.credits || 0)} cr. (${fmtNum(hours)} h)`,
    bodyHTML,
    footerHTML,
  };
}

function mountCourseDrawerHandlers(courseId, bodyEl, footEl) {
  bodyEl?.querySelector("[data-toggle-blocks-field]")?.addEventListener("click", () => {
    const c = courseById(courseId);
    if (!c) return;
    c.blocksField = !c.blocksField;
    commitCoursesChange(c.id, ["academico", "hoje", "campo"]);
    renderCourseDrawer(c.id, { update: true });
    toast(c.blocksField ? "Bloqueio de campo ativado para esta disciplina." : "Bloqueio de campo removido.");
  });

  bodyEl?.querySelectorAll("[data-toggle-course-task]").forEach(btn => {
    btn.addEventListener("click", e => {
      if (e.target?.closest?.("a")) return;
      const c = courseById(courseId);
      if (!c || !Array.isArray(c.tasks)) return;
      const taskId = btn.dataset.toggleCourseTask;
      const task = c.tasks.find(t => t && t.id === taskId);
      if (!task) return;
      task.done = !isDoneFlag(task.done);
      commitCoursesChange(c.id, ["academico", "hoje"]);
      renderCourseDrawer(c.id, { update: true });
    });
  });

  bodyEl?.querySelectorAll("[data-del-course-task]").forEach(btn => {
    btn.addEventListener("click", () => {
      const c = courseById(courseId);
      if (!c || !Array.isArray(c.tasks)) return;
      const taskId = btn.dataset.delCourseTask;
      c.tasks = c.tasks.filter(t => t && t.id !== taskId);
      commitCoursesChange(c.id, ["academico", "hoje"]);
      renderCourseDrawer(c.id, { update: true });
      toast("Tarefa removida.");
    });
  });

  const form = bodyEl?.querySelector("[data-add-course-task]");
  form?.addEventListener("submit", e => {
    e.preventDefault();
    const c = courseById(courseId);
    if (!c) return;
    const fd = new FormData(form);
    const title = String(fd.get("title") || "").trim();
    if (!title) {
      toast("Informe o título da leitura ou entrega.");
      return;
    }
    const type = String(fd.get("type") || "leitura").trim() || "leitura";
    const dueDate = String(fd.get("dueDate") || "").trim();
    if (!Array.isArray(c.tasks)) c.tasks = [];
    c.tasks.push({
      id: uid(),
      title,
      type,
      week: "",
      dueDate,
      done: false,
      link: "",
      notes: "",
    });
    commitCoursesChange(c.id, ["academico", "hoje"]);
    renderCourseDrawer(c.id, { update: true, focusInput: true });
    toast("Tarefa adicionada.");
  });

  footEl?.querySelector("[data-drawer-edit-course]")?.addEventListener("click", () => {
    const c = courseById(courseId);
    if (c) openCourseEditor(c);
  });
}

function renderCourseDrawer(courseId, { update = false, focusInput = false } = {}) {
  const course = courseById(courseId);
  if (!course) {
    if (update) closeDrawer();
    else toast("Disciplina não encontrada.");
    return false;
  }
  ensureAcadStyles();
  activeDrawer = { type: "course", id: course.id };
  const payload = buildCourseDrawerPayload(course);
  const opts = {
    ...payload,
    onMount: (bodyEl, footEl) => {
      mountCourseDrawerHandlers(course.id, bodyEl, footEl);
      if (focusInput) {
        bodyEl?.querySelector('[data-add-course-task] input[name="title"]')?.focus?.();
      }
    },
    onClose: ({ replaced } = {}) => {
      if (!replaced) activeDrawer = null;
    },
  };
  if (update && isDrawerOpen()) {
    return updateDrawer(opts);
  }
  return openDrawer(opts);
}

export function openCourseDrawer(courseId) {
  return renderCourseDrawer(courseId, { update: false });
}

/* ================= Modal: Criar / Editar Disciplina ================= */

export function openCourseEditor(courseOrId = null, defaults = {}) {
  const course = typeof courseOrId === "string" ? courseById(courseOrId) : courseOrId;
  const isEdit = Boolean(course && course.id);
  const profile = getAcademicProfile();
  const hoursPerCredit = profile.hoursPerCredit || DEFAULT_ACADEMIC_PROFILE.hoursPerCredit;

  const initCredits = isEdit
    ? (course.credits ?? "")
    : (defaults.credits ?? 4);
  const initHours = isEdit
    ? (course.hours !== "" && course.hours !== undefined && course.hours !== null
      ? course.hours
      : (Number(initCredits) > 0 ? round2(Number(initCredits) * hoursPerCredit) : ""))
    : (defaults.hours ?? (Number(initCredits) > 0 ? round2(Number(initCredits) * hoursPerCredit) : ""));

  const initStatus = isEdit ? (course.status || "em_curso") : (defaults.status || "em_curso");
  const initBlocksField = isEdit
    ? (course.blocksField === true ? "sim" : "nao")
    : (defaults.blocksField !== undefined
      ? (defaults.blocksField ? "sim" : "nao")
      : (initStatus === "em_curso" || initStatus === "planejada" ? "sim" : "nao"));
  const initSemester = isEdit
    ? String(course.semester || "")
    : String(defaults.semester || profile.entrySemester || "2026/2");
  const semesterOptions = [["", "—"], ...SEMESTERS_LIST.map(s => [s, s])];
  if (initSemester && !SEMESTERS_LIST.includes(initSemester)) {
    semesterOptions.splice(1, 0, [initSemester, initSemester]);
  }

  const gradeOptions = GRADE_CONCEPTS.map(g => {
    if (g === "") return ["", "— (sem conceito)"];
    if (g === "Aprovado") return ["Aprovado", "Aprovado (sem nota)"];
    const approx = CONCEPT_NUMERIC_MAP[g];
    return [g, approx ? `${g} (≈ ${approx.toFixed(1).replace(".", ",")})` : g];
  });

  const fields = [
    { key: "code", label: "Código (ex.: BOT-601)", half: true },
    {
      key: "semester",
      label: "Semestre",
      type: "select",
      half: true,
      options: semesterOptions,
    },
    { key: "name", label: "Nome da disciplina", required: true },
    {
      key: "category",
      label: "Categoria",
      type: "select",
      half: true,
      options: COURSE_CATEGORIES.map(c => [c.id, c.label]),
    },
    {
      key: "status",
      label: "Status",
      type: "select",
      half: true,
      options: COURSE_STATUSES.map(s => [s.id, s.label]),
    },
    { key: "credits", label: "Créditos", type: "number", step: "0.5", inputmode: "decimal", half: true },
    { key: "hours", label: "Carga horária (h)", type: "number", step: "1", inputmode: "decimal", half: true },
    { key: "professor", label: "Professor(a)", half: true },
    { key: "institution", label: "Instituição", half: true },
    { key: "schedule", label: "Horário / local" },
    {
      key: "blocksField",
      label: "Bloqueia campo (“Quando ir?”)",
      type: "select",
      options: [
        ["sim", "Sim — bloqueia janelas de saída de campo"],
        ["nao", "Não — livre para campo"],
      ],
    },
    { key: "startDate", label: "Início das aulas", type: "date", half: true },
    { key: "endDate", label: "Término das aulas", type: "date", half: true },
    { key: "gradeConcept", label: "Conceito", type: "select", half: true, options: gradeOptions },
    { key: "gradeNumeric", label: "Nota numérica (0–10)", type: "number", step: "0.1", inputmode: "decimal", half: true },
    { key: "syllabusUrl", label: "Link da ementa / Drive (URL)", type: "url" },
    { key: "notes", label: "Observações / critérios de avaliação", type: "textarea" },
  ];

  const values = isEdit
    ? {
      code: course.code || "",
      semester: course.semester || "",
      name: course.name || "",
      category: course.category || "obrigatoria",
      status: initStatus,
      credits: initCredits,
      hours: initHours,
      professor: course.professor || "",
      institution: course.institution || "",
      schedule: course.schedule || "",
      blocksField: initBlocksField,
      startDate: course.startDate || "",
      endDate: course.endDate || "",
      gradeConcept: course.gradeConcept || "",
      gradeNumeric: course.gradeNumeric ?? "",
      syllabusUrl: course.syllabusUrl || "",
      notes: course.notes || "",
    }
    : {
      code: defaults.code || "",
      semester: defaults.semester || profile.entrySemester || "2026/2",
      name: defaults.name || "",
      category: defaults.category || "obrigatoria",
      status: initStatus,
      credits: initCredits,
      hours: initHours,
      professor: defaults.professor || "",
      institution: defaults.institution || "INPA · PPG-Botânica",
      schedule: defaults.schedule || "",
      blocksField: initBlocksField,
      startDate: defaults.startDate || "",
      endDate: defaults.endDate || "",
      gradeConcept: defaults.gradeConcept || "",
      gradeNumeric: defaults.gradeNumeric ?? "",
      syllabusUrl: defaults.syllabusUrl || "",
      notes: defaults.notes || "",
    };

  openModal({
    title: isEdit ? "Editar disciplina" : "Nova disciplina",
    fields,
    values,
    dirtyLists: ["courses"],
    saveViews: ["academico", "hoje", "campo"],
    onOpen: wrap => {
      const crInput = wrap.querySelector('[name="credits"]');
      const hrInput = wrap.querySelector('[name="hours"]');
      if (!crInput || !hrInput) return;

      let hoursTouched = isEdit
        && course.hours !== ""
        && course.hours !== null
        && course.hours !== undefined
        && Math.abs(Number(course.hours) - Number(course.credits) * hoursPerCredit) > 0.01;

      hrInput.addEventListener("input", e => {
        if (!e.isTrusted) return;
        hoursTouched = String(hrInput.value || "").trim() !== "";
      });

      crInput.addEventListener("input", () => {
        if (hoursTouched) return;
        const cr = Number(String(crInput.value || "").replace(",", "."));
        if (Number.isFinite(cr) && cr >= 0) {
          hrInput.value = cr === 0 ? "" : String(round2(cr * hoursPerCredit));
        }
      });
    },
    onSave: d => {
      const name = String(d.name || "").trim();
      if (!name) {
        toast("Preencha o nome da disciplina.");
        return false;
      }

      const rawCr = String(d.credits ?? "").trim().replace(",", ".");
      const credits = rawCr === "" ? 0 : Number(rawCr);
      if (!Number.isFinite(credits) || credits < 0) {
        toast("Informe um número válido de créditos.");
        return false;
      }

      const rawHr = String(d.hours ?? "").trim().replace(",", ".");
      let hours = "";
      if (rawHr !== "") {
        const parsedHr = Number(rawHr);
        if (!Number.isFinite(parsedHr) || parsedHr < 0) {
          toast("Informe uma carga horária válida.");
          return false;
        }
        hours = round2(parsedHr);
      } else if (credits > 0) {
        hours = round2(credits * hoursPerCredit);
      }

      const rawGrade = String(d.gradeNumeric ?? "").trim().replace(",", ".");
      let gradeNumeric = "";
      if (rawGrade !== "") {
        const gNum = Number(rawGrade);
        if (!Number.isFinite(gNum) || gNum < 0 || gNum > 10) {
          toast("A nota numérica deve ficar entre 0 e 10.");
          return false;
        }
        gradeNumeric = round2(gNum);
      }

      const syllabusUrl = String(d.syllabusUrl || "").trim();
      if (syllabusUrl && !isSafeHttpUrl(syllabusUrl)) {
        toast("O link da ementa deve começar com http:// ou https://.");
        return false;
      }

      const record = {
        code: String(d.code || "").trim(),
        name,
        semester: String(d.semester || "").trim(),
        category: String(d.category || "obrigatoria").trim(),
        credits: round2(credits),
        hours,
        status: String(d.status || "em_curso").trim(),
        professor: String(d.professor || "").trim(),
        institution: String(d.institution || "").trim(),
        schedule: String(d.schedule || "").trim(),
        startDate: String(d.startDate || "").trim(),
        endDate: String(d.endDate || "").trim(),
        blocksField: d.blocksField === "sim",
        gradeConcept: String(d.gradeConcept || "").trim(),
        gradeNumeric,
        syllabusUrl,
        notes: String(d.notes || "").trim(),
      };

      let targetId = course?.id || "";
      if (isEdit) {
        Object.assign(course, record);
      } else {
        targetId = uid();
        if (!Array.isArray(state.courses)) state.courses = [];
        state.courses.push({
          id: targetId,
          ...record,
          tasks: Array.isArray(defaults.tasks) ? defaults.tasks.map(t => ({ ...t, id: t.id || uid() })) : [],
        });
      }

      setTimeout(() => {
        refreshDynamicIsland();
        if (isEdit && isDrawerOpen() && activeDrawer?.type === "course" && activeDrawer.id === targetId) {
          renderCourseDrawer(targetId, { update: true });
        }
      }, 0);
      toast(isEdit ? "Disciplina atualizada." : "Disciplina adicionada.");
    },
    onDelete: isEdit
      ? () => {
        const removedId = course.id;
        state.courses = (state.courses || []).filter(c => c && c.id !== removedId);
        if (isDrawerOpen() && activeDrawer?.type === "course" && activeDrawer.id === removedId) {
          closeDrawer();
        }
        setTimeout(() => refreshDynamicIsland(), 0);
        toast("Disciplina excluída.");
      }
      : undefined,
  });
}

/* ================= Side-Peek Drawer: Reunião de Orientação ================= */

function buildMeetingDrawerPayload(meeting) {
  const topic = topicInfo(meeting.topic);
  const todayISO = hojeLocal();
  const actions = Array.isArray(meeting.actions) ? meeting.actions.filter(a => a && typeof a === "object") : [];
  const doneCount = actions.filter(a => isDoneFlag(a.done)).length;
  const actPct = actions.length ? Math.round((doneCount / actions.length) * 100) : 0;

  const sortedActions = [...actions].sort((a, b) => {
    const da = isDoneFlag(a.done) ? 1 : 0;
    const db = isDoneFlag(b.done) ? 1 : 0;
    if (da !== db) return da - db;
    return String(a.dueDate || "9999-99-99").localeCompare(String(b.dueDate || "9999-99-99"));
  });

  const rawDoc = String(meeting.docUrl || "").trim();
  const docRow = rawDoc
    ? (isSafeHttpUrl(rawDoc)
      ? `<a class="css-link acad-link" style="margin-left:0;" href="${esc(rawDoc)}" target="_blank" rel="noopener noreferrer">Abrir documento ${icon("external", { size: 12 })}</a>`
      : `<span class="hint">URL inválida (use http:// ou https://)</span>`)
    : `<span class="hint">—</span>`;

  const actionsHTML = sortedActions.length
    ? sortedActions.map(a => {
      const done = isDoneFlag(a.done);
      return `
        <div class="acad-task-item${done ? " is-done" : ""}">
          <button type="button" role="checkbox" aria-checked="${done ? "true" : "false"}"
            class="sk-check-row acad-check-btn${done ? " is-checked" : ""}"
            data-toggle-meeting-action="${esc(a.id)}">
            <span class="sk-check sk-check-box acad-check-box${done ? " is-checked" : ""}">${CHECK_SVG}</span>
            <span class="acad-task-copy">
              <span class="sk-strike acad-strike">${esc(a.text || "Ação sem descrição")}</span>
              ${a.dueDate ? `<span class="acad-task-meta">${formatDueBadge(a.dueDate, todayISO)}</span>` : ""}
            </span>
          </button>
          <button type="button" class="acad-del-btn" data-del-meeting-action="${esc(a.id)}"
            aria-label="Remover ação" title="Remover ação">
            ${icon("x", { size: 14 })}
          </button>
        </div>
      `;
    }).join("")
    : `<div class="hint" style="padding:4px 2px;">Nenhum encaminhamento registrado ainda. Ações com prazo aparecem automaticamente na Fila da Semana.</div>`;

  const bodyHTML = `
    <section class="acad-drawer-sec">
      <div class="acad-prop-grid">
        <div class="acad-prop-k">Data</div>
        <div class="acad-prop-v"><span class="code-mono">${esc(meeting.date ? fmtDate(meeting.date) : "—")}</span></div>

        <div class="acad-prop-k">Participantes</div>
        <div class="acad-prop-v">${esc(meeting.participants || "—")}</div>

        <div class="acad-prop-k">Tema</div>
        <div class="acad-prop-v"><span class="badge ${esc(topic.tone)}"><i></i>${esc(topic.label)}</span></div>

        <div class="acad-prop-k">Ata / Drive</div>
        <div class="acad-prop-v">${docRow}</div>
      </div>
    </section>

    <section class="acad-drawer-sec">
      <div class="acad-sec-head">
        <span class="acad-sec-title">Resumo &amp; Decisões</span>
      </div>
      <div class="acad-notes-box">${meeting.notes ? esc(meeting.notes) : `<span class="hint">Sem resumo registrado — use “Editar reunião” para adicionar a ata.</span>`}</div>
    </section>

    <section class="acad-drawer-sec">
      <div class="acad-sec-head">
        <span class="acad-sec-title">Encaminhamentos (Action Items)</span>
        <span class="badge ${actions.length && doneCount === actions.length ? "b-good" : ""}"><i></i>${doneCount}/${actions.length}</span>
      </div>
      ${actions.length ? `<div class="pbar"><i style="width:${actPct}%"></i></div>` : ""}
      <div class="acad-checklist">
        ${actionsHTML}
      </div>
      <form class="acad-quick-form" data-add-meeting-action="${esc(meeting.id)}">
        <input type="text" name="text" placeholder="Ex.: Enviar matriz TEF1-α revisada para JPMA…" autocomplete="off" required>
        <div class="acad-quick-row">
          <input type="date" name="dueDate" aria-label="Prazo da ação (opcional)">
          <button type="submit" class="btn primary sm">+ Nova ação</button>
        </div>
      </form>
    </section>
  `;

  const footerHTML = `
    <div class="acad-drawer-foot">
      <button type="button" class="btn ghost sm" data-drawer-edit-meeting="${esc(meeting.id)}">Editar reunião</button>
      <button type="button" class="btn primary sm" data-close-drawer>Fechar</button>
    </div>
  `;

  return {
    eyebrow: `Orientação · ${topic.label}`,
    title: meeting.title || "Reunião de orientação",
    subtitle: [meeting.date ? fmtDate(meeting.date) : "", meeting.participants || ""].filter(Boolean).join(" · "),
    bodyHTML,
    footerHTML,
  };
}

function mountMeetingDrawerHandlers(meetingId, bodyEl, footEl) {
  bodyEl?.querySelectorAll("[data-toggle-meeting-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const m = meetingById(meetingId);
      if (!m || !Array.isArray(m.actions)) return;
      const actId = btn.dataset.toggleMeetingAction;
      const item = m.actions.find(a => a && a.id === actId);
      if (!item) return;
      item.done = !isDoneFlag(item.done);
      commitMeetingsChange(m.id, ["academico", "hoje"]);
      renderMeetingDrawer(m.id, { update: true });
    });
  });

  bodyEl?.querySelectorAll("[data-del-meeting-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const m = meetingById(meetingId);
      if (!m || !Array.isArray(m.actions)) return;
      const actId = btn.dataset.delMeetingAction;
      m.actions = m.actions.filter(a => a && a.id !== actId);
      commitMeetingsChange(m.id, ["academico", "hoje"]);
      renderMeetingDrawer(m.id, { update: true });
      toast("Encaminhamento removido.");
    });
  });

  const form = bodyEl?.querySelector("[data-add-meeting-action]");
  form?.addEventListener("submit", e => {
    e.preventDefault();
    const m = meetingById(meetingId);
    if (!m) return;
    const fd = new FormData(form);
    const text = String(fd.get("text") || "").trim();
    if (!text) {
      toast("Descreva o encaminhamento antes de adicionar.");
      return;
    }
    const dueDate = String(fd.get("dueDate") || "").trim();
    if (!Array.isArray(m.actions)) m.actions = [];
    m.actions.push({
      id: uid(),
      text,
      dueDate,
      done: false,
    });
    commitMeetingsChange(m.id, ["academico", "hoje"]);
    renderMeetingDrawer(m.id, { update: true, focusInput: true });
    toast(dueDate ? "Ação adicionada (visível na Fila da Semana)." : "Ação adicionada.");
  });

  footEl?.querySelector("[data-drawer-edit-meeting]")?.addEventListener("click", () => {
    const m = meetingById(meetingId);
    if (m) openMeetingEditor(m);
  });
}

function renderMeetingDrawer(meetingId, { update = false, focusInput = false } = {}) {
  const meeting = meetingById(meetingId);
  if (!meeting) {
    if (update) closeDrawer();
    else toast("Reunião não encontrada.");
    return false;
  }
  ensureAcadStyles();
  activeDrawer = { type: "meeting", id: meeting.id };
  const payload = buildMeetingDrawerPayload(meeting);
  const opts = {
    ...payload,
    onMount: (bodyEl, footEl) => {
      mountMeetingDrawerHandlers(meeting.id, bodyEl, footEl);
      if (focusInput) {
        bodyEl?.querySelector('[data-add-meeting-action] input[name="text"]')?.focus?.();
      }
    },
    onClose: ({ replaced } = {}) => {
      if (!replaced) activeDrawer = null;
    },
  };
  if (update && isDrawerOpen()) {
    return updateDrawer(opts);
  }
  return openDrawer(opts);
}

export function openMeetingDrawer(meetingId) {
  return renderMeetingDrawer(meetingId, { update: false });
}

/* ================= Modal: Criar / Editar Reunião de Orientação ================= */

export function openMeetingEditor(meetingOrId = null, defaults = {}) {
  const meeting = typeof meetingOrId === "string" ? meetingById(meetingOrId) : meetingOrId;
  const isEdit = Boolean(meeting && meeting.id);

  const fields = [
    { key: "title", label: "Título da reunião", required: true },
    { key: "date", label: "Data", type: "date", half: true },
    {
      key: "topic",
      label: "Tema",
      type: "select",
      half: true,
      options: MEETING_TOPICS.map(t => [t.id, t.label]),
    },
    { key: "participants", label: "Participantes (orientadores / colaboradores)" },
    { key: "docUrl", label: "Link da ata / Drive / Docs (URL)", type: "url" },
    { key: "notes", label: "Resumo e decisões da reunião", type: "textarea" },
  ];

  const values = isEdit
    ? {
      title: meeting.title || "",
      date: meeting.date || "",
      topic: meeting.topic || "geral",
      participants: meeting.participants || "",
      docUrl: meeting.docUrl || "",
      notes: meeting.notes || "",
    }
    : {
      title: defaults.title || "",
      date: defaults.date || hojeLocal(),
      topic: defaults.topic || "geral",
      participants: defaults.participants || "JPMA (UCPH), CEZ (INPA)",
      docUrl: defaults.docUrl || "",
      notes: defaults.notes || "",
    };

  openModal({
    title: isEdit ? "Editar reunião de orientação" : "Nova reunião de orientação",
    fields,
    values,
    dirtyLists: ["meetings"],
    saveViews: ["academico", "hoje"],
    onSave: d => {
      const title = String(d.title || "").trim();
      if (!title) {
        toast("Preencha o título da reunião.");
        return false;
      }
      const docUrl = String(d.docUrl || "").trim();
      if (docUrl && !isSafeHttpUrl(docUrl)) {
        toast("O link do documento deve começar com http:// ou https://.");
        return false;
      }

      const record = {
        title,
        date: String(d.date || "").trim() || hojeLocal(),
        topic: String(d.topic || "geral").trim() || "geral",
        participants: String(d.participants || "").trim(),
        docUrl,
        notes: String(d.notes || "").trim(),
      };

      let targetId = meeting?.id || "";
      if (isEdit) {
        Object.assign(meeting, record);
      } else {
        targetId = uid();
        if (!Array.isArray(state.meetings)) state.meetings = [];
        state.meetings.push({
          id: targetId,
          ...record,
          actions: Array.isArray(defaults.actions)
            ? defaults.actions.map(a => ({ ...a, id: a.id || uid() }))
            : [],
        });
      }

      setTimeout(() => {
        refreshDynamicIsland();
        if (isEdit && isDrawerOpen() && activeDrawer?.type === "meeting" && activeDrawer.id === targetId) {
          renderMeetingDrawer(targetId, { update: true });
        }
      }, 0);
      toast(isEdit ? "Reunião atualizada." : "Reunião registrada.");
    },
    onDelete: isEdit
      ? () => {
        const removedId = meeting.id;
        state.meetings = (state.meetings || []).filter(m => m && m.id !== removedId);
        if (isDrawerOpen() && activeDrawer?.type === "meeting" && activeDrawer.id === removedId) {
          closeDrawer();
        }
        setTimeout(() => refreshDynamicIsland(), 0);
        toast("Reunião excluída.");
      }
      : undefined,
  });
}

/* ================= Modal: Configurar Meta Acadêmica (36 cr.) ================= */

export function openAcademicProfileModal() {
  const current = getAcademicProfile();

  openModal({
    title: "Meta acadêmica do doutorado",
    fields: [
      { key: "program", label: "Programa / Instituição", required: true },
      { key: "entrySemester", label: "Semestre de ingresso", half: true },
      { key: "defenseTarget", label: "Meta de defesa", type: "date", half: true },
      { key: "creditGoalTotal", label: "Meta total de créditos", type: "number", step: "1", inputmode: "numeric", half: true, required: true },
      { key: "hoursPerCredit", label: "Horas por crédito", type: "number", step: "1", inputmode: "numeric", half: true, required: true },
      { key: "creditGoalMandatory", label: "Créditos obrigatórios", type: "number", step: "1", inputmode: "numeric", half: true },
      { key: "creditGoalElective", label: "Créditos eletivos", type: "number", step: "1", inputmode: "numeric", half: true },
    ],
    values: {
      program: current.program,
      entrySemester: current.entrySemester,
      defenseTarget: current.defenseTarget,
      creditGoalTotal: current.creditGoalTotal,
      hoursPerCredit: current.hoursPerCredit,
      creditGoalMandatory: current.creditGoalMandatory,
      creditGoalElective: current.creditGoalElective,
    },
    dirtyLists: ["settings"],
    saveViews: ["academico", "hoje"],
    onSave: d => {
      const program = String(d.program || "").trim() || DEFAULT_ACADEMIC_PROFILE.program;
      const goalTotal = Number(String(d.creditGoalTotal ?? "").replace(",", "."));
      const hoursPerCredit = Number(String(d.hoursPerCredit ?? "").replace(",", "."));
      const goalMandatory = Number(String(d.creditGoalMandatory ?? "0").replace(",", "."));
      const goalElective = Number(String(d.creditGoalElective ?? "0").replace(",", "."));

      if (!Number.isFinite(goalTotal) || goalTotal <= 0) {
        toast("Informe uma meta total de créditos maior que zero.");
        return false;
      }
      if (!Number.isFinite(hoursPerCredit) || hoursPerCredit <= 0) {
        toast("Informe horas por crédito maior que zero.");
        return false;
      }
      if (!Number.isFinite(goalMandatory) || goalMandatory < 0 || !Number.isFinite(goalElective) || goalElective < 0) {
        toast("Créditos obrigatórios e eletivos não podem ser negativos.");
        return false;
      }

      saveAcademicProfile(
        {
          ...current,
          program,
          entrySemester: String(d.entrySemester || "").trim() || current.entrySemester,
          defenseTarget: String(d.defenseTarget || "").trim(),
          creditGoalTotal: round2(goalTotal),
          creditGoalMandatory: round2(goalMandatory),
          creditGoalElective: round2(goalElective),
          hoursPerCredit: round2(hoursPerCredit),
        },
        { views: ["academico", "hoje"] },
      );

      markDirty(["academico", "hoje"]);
      renderDirty();
      refreshDynamicIsland();
      toast(`Meta acadêmica salva (${fmtNum(goalTotal)} cr.).`);
      return "noop";
    },
  });
}

/* ================= sub-aba, render principal & inicialização ================= */

export function getAcadSub() {
  return acadSub;
}

export function setAcadSub(sub, { persist = true, render = true } = {}) {
  const normalized = normalizeAcadSub(sub);
  if (!normalized) return acadSub;
  acadSub = normalized;
  if (persist) lsSet(PREF_ACAD_SUB, acadSub);
  if (render) renderAcademico();
  return acadSub;
}

export function renderAcademico() {
  if (typeof document === "undefined") return;
  ensureAcadStyles();

  $$("#acad-seg button[data-sub]").forEach(btn => {
    const isAct = normalizeAcadSub(btn.dataset.sub) === acadSub;
    btn.classList.toggle("active", isAct);
    btn.setAttribute("aria-selected", isAct ? "true" : "false");
  });

  const btnProfile = $("#btn-acad-profile");
  const btnCourse = $("#btn-add-course");
  const btnAct = $("#btn-add-activity");
  const btnMeeting = $("#btn-add-meeting");

  if (btnProfile) {
    btnProfile.hidden = acadSub !== "courses";
    updateProfileButtonLabel(getAcademicProfile().creditGoalTotal);
  }
  if (btnCourse) btnCourse.hidden = acadSub !== "courses";
  if (btnAct) btnAct.hidden = acadSub !== "cron";
  if (btnMeeting) btnMeeting.hidden = acadSub !== "meetings";

  const paneCourses = $("#acad-courses");
  const paneCron = $("#acad-cron");
  const paneMeetings = $("#acad-meetings");

  if (paneCourses) paneCourses.hidden = acadSub !== "courses";
  if (paneCron) paneCron.hidden = acadSub !== "cron";
  if (paneMeetings) paneMeetings.hidden = acadSub !== "meetings";

  if (acadSub === "courses") {
    renderCoursesPane();
  } else if (acadSub === "cron") {
    if ($("#gantt")) renderCron();
  } else if (acadSub === "meetings") {
    renderMeetingsPane();
  }
}

export function initCourses() {
  if (inited) return;
  inited = true;

  registerView("academico", renderAcademico);
  // Mantém compatibilidade com rotas/chamadas legadas de "cron"
  registerView("cron", () => {
    setAcadSub("cron", { persist: false, render: false });
    renderAcademico();
  });

  // Garante que alterações feitas no Cronograma (cron.js) marquem "academico" e "hoje" como sujas
  onSave(({ dirtyLists, views }) => {
    const lists = Array.isArray(dirtyLists) ? dirtyLists : [];
    const vs = Array.isArray(views) ? views : (typeof views === "string" ? [views] : []);
    if (lists.includes("activities") || vs.includes("cron")) {
      markDirty(["academico", "hoje"]);
    }
  });

  if (typeof document !== "undefined") {
    $("#acad-seg")?.addEventListener("click", e => {
      const btn = e.target?.closest?.("button[data-sub]");
      if (!btn) return;
      setAcadSub(btn.dataset.sub);
    });

    $("#btn-acad-profile")?.addEventListener("click", () => openAcademicProfileModal());
    $("#btn-add-course")?.addEventListener("click", () => openCourseEditor(null));
    $("#btn-add-meeting")?.addEventListener("click", () => openMeetingEditor(null));
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("phd:acad-sub", e => {
      const detail = e?.detail;
      let targetSub = "";
      let courseId = "";
      let meetingId = "";

      if (typeof detail === "string") {
        targetSub = normalizeAcadSub(detail);
      } else if (detail && typeof detail === "object") {
        targetSub = normalizeAcadSub(detail.sub);
        courseId = detail.courseId ? String(detail.courseId) : "";
        meetingId = detail.meetingId ? String(detail.meetingId) : "";
        if (!targetSub) {
          if (courseId) targetSub = "courses";
          else if (meetingId) targetSub = "meetings";
        }
      }

      if (targetSub) {
        setAcadSub(targetSub);
      }
      if (courseId) {
        openCourseDrawer(courseId);
      } else if (meetingId) {
        openMeetingDrawer(meetingId);
      }
    });
  }
}

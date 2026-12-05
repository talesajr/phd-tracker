/**
 * Domínio estático e funções puras do módulo Acadêmico (Disciplinas, Créditos PPG-Botânica/INPA,
 * Marcos Obrigatórios e Orientação/Reuniões — Approach D).
 *
 * Módulo ES 100% puro com ZERO dependências externas ou de DOM — importável
 * diretamente no navegador e em testes Node (`node --test`).
 */

/* ================= 1. Vocabulários & Perfil Acadêmico Padrão ================= */

export const DEFAULT_ACADEMIC_PROFILE = {
  program: "PPG-Botânica · INPA",
  entrySemester: "2026/2",
  defenseTarget: "2030-06-30",
  creditGoalTotal: 36,
  creditGoalMandatory: 12,
  creditGoalElective: 24,
  hoursPerCredit: 15,
  milestones: {
    proficiencia: {
      label: "Proficiência em Inglês",
      status: "planejada",
      date: "",
      notes: "",
    },
    estagio_docencia: {
      label: "Estágio Docência (CAPES)",
      status: "planejada",
      date: "",
      notes: "Obrigatório bolsista",
    },
    qualificacao: {
      label: "Exame de Qualificação",
      status: "planejada",
      date: "2028-06-30",
      notes: "Prazo 24 meses",
    },
    seminarios: {
      label: "Seminários / Defesas PPG",
      status: "em_curso",
      date: "",
      notes: "Participação contínua",
    },
    defesa: {
      label: "Defesa de Tese",
      status: "planejada",
      date: "2030-06-30",
      notes: "Banca final",
    },
  },
};

export const COURSE_CATEGORIES = [
  { id: "obrigatoria", label: "Obrigatória", shortLabel: "Obrigatória", tone: "b-blue" },
  { id: "eletiva", label: "Eletiva", shortLabel: "Eletiva", tone: "b-good" },
  { id: "estagio_docencia", label: "Estágio Docência", shortLabel: "Docência", tone: "b-warn" },
  { id: "atividade_complementar", label: "Atividade Complementar", shortLabel: "Complementar", tone: "" },
  { id: "aproveitamento", label: "Aproveitamento de Créditos", shortLabel: "Aproveitamento", tone: "b-good" },
];

export const COURSE_STATUSES = [
  { id: "em_curso", label: "Em curso", tone: "b-blue" },
  { id: "concluida", label: "Concluída", tone: "b-good" },
  { id: "planejada", label: "Planejada", tone: "" },
  { id: "dispensada", label: "Dispensada", tone: "b-good" },
  { id: "trancada", label: "Trancada", tone: "b-crit" },
];

export const COURSE_TASK_TYPES = [
  { id: "leitura", label: "Leitura", shortLabel: "Leitura" },
  { id: "entrega", label: "Entrega / Trabalho", shortLabel: "Entrega" },
  { id: "seminario", label: "Seminário", shortLabel: "Seminário" },
  { id: "prova", label: "Prova / Avaliação", shortLabel: "Prova" },
  { id: "pratica", label: "Prática / Lab", shortLabel: "Prática" },
];

export const GRADE_CONCEPTS = ["A", "B", "C", "D", "Aprovado", ""];

export const CONCEPT_NUMERIC_MAP = {
  A: 9.5,
  B: 8.5,
  C: 7.5,
  D: 5.5,
};

export const MILESTONE_STATUSES = [
  { id: "planejada", label: "Planejada", tone: "" },
  { id: "em_curso", label: "Em curso", tone: "b-blue" },
  { id: "aprovada", label: "Aprovada", tone: "b-good" },
  { id: "dispensada", label: "Dispensada", tone: "b-good" },
];

export const MEETING_TOPICS = [
  { id: "taxonomia", label: "Taxonomia", tone: "b-good" },
  { id: "campo", label: "Campo & Expedições", tone: "b-warn" },
  { id: "genomica", label: "Genômica & Filogenia", tone: "b-blue" },
  { id: "disciplinas", label: "Disciplinas & Créditos", tone: "b-blue" },
  { id: "manuscritos", label: "Manuscritos & Escrita", tone: "b-good" },
  { id: "geral", label: "Orientação Geral", tone: "" },
];

export const SEMESTERS_LIST = [
  "Aproveitamento",
  "2026/2",
  "2027/1",
  "2027/2",
  "2028/1",
  "2028/2",
  "2029/1",
  "2029/2",
  "2030/1",
];

/* ================= 2. Modelos Opt-In de Disciplinas PPG-Botânica / INPA ================= */

export const STARTER_COURSES = [
  {
    templateKey: "ppg_sistematica_fungos",
    code: "BOT-601",
    name: "Sistemática e Evolução de Fungos Neotropicais",
    semester: "2026/2",
    category: "obrigatoria",
    credits: 4,
    hours: 60,
    status: "em_curso",
    professor: "Dr. Charles E. Zartman",
    institution: "INPA · PPG-Botânica",
    schedule: "Ter/Qui 14h–17h · Bloco Botânica",
    startDate: "2026-08-10",
    endDate: "2026-11-27",
    blocksField: true,
    gradeConcept: "",
    gradeNumeric: "",
    syllabusUrl: "",
    notes: "Avaliação: 40% seminário + 60% artigo crítico de revisão taxonômica.",
    tasks: [
      {
        id: "t_bot601_1",
        title: "Ler Sung et al. (2007) — filogenia multi-locus de Ophiocordycipitaceae",
        type: "leitura",
        week: 4,
        dueDate: "2026-09-10",
        done: false,
        link: "",
        notes: "",
      },
      {
        id: "t_bot601_2",
        title: "Seminário: critérios integrativos (ICN, MycoBank e morfometria)",
        type: "seminario",
        week: 10,
        dueDate: "2026-10-22",
        done: false,
        link: "",
        notes: "",
      },
    ],
  },
  {
    templateKey: "ppg_filogenetica_biogeo",
    code: "BOT-614",
    name: "Filogenética Molecular e Biogeografia Histórica",
    semester: "2026/2",
    category: "obrigatoria",
    credits: 4,
    hours: 60,
    status: "em_curso",
    professor: "Corpo Docente PPG-Botânica",
    institution: "INPA · PPG-Botânica",
    schedule: "Seg/Qua 09h–12h · Auditório Botânica",
    startDate: "2026-08-17",
    endDate: "2026-12-04",
    blocksField: true,
    gradeConcept: "",
    gradeNumeric: "",
    syllabusUrl: "",
    notes: "Ênfase em inferência bayesiana (MrBayes/BEAST2), calibração fóssil e BioGeoBEARS.",
    tasks: [
      {
        id: "t_bot614_1",
        title: "Prática: alinhamento multi-locus e seleção de partições no IQ-TREE",
        type: "pratica",
        week: 6,
        dueDate: "2026-09-23",
        done: false,
        link: "",
        notes: "",
      },
      {
        id: "t_bot614_2",
        title: "Entrega: matriz de áreas BioGeoBEARS para linhagens neotropicais",
        type: "entrega",
        week: 12,
        dueDate: "2026-11-11",
        done: false,
        link: "",
        notes: "",
      },
    ],
  },
  {
    templateKey: "ppg_aproveitamento_msc",
    code: "BOT-590",
    name: "Aproveitamento de Créditos — Micologia & Ecologia (Mestrado)",
    semester: "Aproveitamento",
    category: "aproveitamento",
    credits: 4,
    hours: 60,
    status: "concluida",
    professor: "Comissão PPG-Botânica",
    institution: "INPA · PPG-Botânica",
    schedule: "",
    startDate: "",
    endDate: "",
    blocksField: false,
    gradeConcept: "A",
    gradeNumeric: 9.5,
    syllabusUrl: "",
    notes: "Créditos homologados na entrada do doutorado (ajustar créditos conforme ata do PPG).",
    tasks: [],
  },
  {
    templateKey: "ppg_genomica_fungos",
    code: "BOT-715",
    name: "Bioinformática, Genômica Comparativa e Anotação Fúngica",
    semester: "2027/1",
    category: "eletiva",
    credits: 4,
    hours: 60,
    status: "planejada",
    professor: "Docente convidado · PPG-Botânica / GCBC",
    institution: "INPA · PPG-Botânica",
    schedule: "Seg–Sex (intensivo) · Laboratório de Informática",
    startDate: "2027-03-08",
    endDate: "2027-06-25",
    blocksField: true,
    gradeConcept: "",
    gradeNumeric: "",
    syllabusUrl: "",
    notes: "Montagem de genomas de fungos e hospedeiros, BUSCO e Funannotate.",
    tasks: [
      {
        id: "t_bot715_1",
        title: "Preparar ambiente Conda/Linux com BUSCO e Funannotate",
        type: "pratica",
        week: 1,
        dueDate: "2027-03-12",
        done: false,
        link: "",
        notes: "",
      },
    ],
  },
];

/* ================= 3. Helpers Puros Internos (UTC-safe) ================= */

const DAY_MS = 86400000;
const VALID_MILESTONE_STATUSES = new Set(MILESTONE_STATUSES.map(s => s.id));
const EARNED_STATUSES = new Set(["concluida", "dispensada"]);
const BUSY_STATUSES = new Set(["em_curso", "planejada"]);

function pad2(n) {
  return String(n).padStart(2, "0");
}

function localTodayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function parseISODateUTC(iso) {
  if (!iso || typeof iso !== "string") return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
  const ms = Date.UTC(y, mo - 1, da);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== da) {
    return null;
  }
  return ms;
}

function diffDaysUTC(fromISO, toISO) {
  const a = parseISODateUTC(fromISO);
  const b = parseISODateUTC(toISO);
  if (a === null || b === null) return null;
  return Math.round((b - a) / DAY_MS);
}

function toPositiveNum(val, fallback) {
  if (val === "" || val === null || val === undefined || typeof val === "boolean") return fallback;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function toNonNegNum(val, fallback) {
  if (val === "" || val === null || val === undefined || typeof val === "boolean") return fallback;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function parseNumericGrade(val) {
  if (val === "" || val === null || val === undefined || typeof val === "boolean") return null;
  const s = String(val).trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 10 ? n : null;
}

function severityFromDays(daysLeft) {
  if (daysLeft <= 2) return "err";
  if (daysLeft <= 7) return "warn";
  return "info";
}

/* ================= 4. Funções Puras Exportadas ================= */

/**
 * Mescla profundamente um perfil acadêmico salvo com `DEFAULT_ACADEMIC_PROFILE`,
 * garantindo que campos ou marcos ausentes recebam valores padrão limpos
 * (incluindo `creditGoalTotal: 36`) sem mutar `DEFAULT_ACADEMIC_PROFILE` nem `saved`.
 */
export function mergeAcademicProfile(saved) {
  const src = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  const savedMilestones = src.milestones && typeof src.milestones === "object" && !Array.isArray(src.milestones)
    ? src.milestones
    : {};

  const milestones = {};
  for (const [key, defM] of Object.entries(DEFAULT_ACADEMIC_PROFILE.milestones)) {
    const raw = savedMilestones[key] && typeof savedMilestones[key] === "object" && !Array.isArray(savedMilestones[key])
      ? savedMilestones[key]
      : {};
    const status = VALID_MILESTONE_STATUSES.has(raw.status) ? raw.status : defM.status;
    milestones[key] = {
      label: typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : defM.label,
      status,
      date: typeof raw.date === "string" ? raw.date.trim() : defM.date,
      notes: typeof raw.notes === "string" ? raw.notes : defM.notes,
    };
  }

  // Preserva eventuais marcos customizados adicionados pelo usuário
  for (const [key, raw] of Object.entries(savedMilestones)) {
    if (Object.prototype.hasOwnProperty.call(milestones, key)) continue;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    milestones[key] = {
      label: typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : key,
      status: VALID_MILESTONE_STATUSES.has(raw.status) ? raw.status : "planejada",
      date: typeof raw.date === "string" ? raw.date.trim() : "",
      notes: typeof raw.notes === "string" ? raw.notes : "",
    };
  }

  return {
    program: typeof src.program === "string" && src.program.trim()
      ? src.program.trim()
      : DEFAULT_ACADEMIC_PROFILE.program,
    entrySemester: typeof src.entrySemester === "string" && src.entrySemester.trim()
      ? src.entrySemester.trim()
      : DEFAULT_ACADEMIC_PROFILE.entrySemester,
    defenseTarget: typeof src.defenseTarget === "string"
      ? src.defenseTarget.trim()
      : DEFAULT_ACADEMIC_PROFILE.defenseTarget,
    creditGoalTotal: toPositiveNum(src.creditGoalTotal, DEFAULT_ACADEMIC_PROFILE.creditGoalTotal),
    creditGoalMandatory: toNonNegNum(src.creditGoalMandatory, DEFAULT_ACADEMIC_PROFILE.creditGoalMandatory),
    creditGoalElective: toNonNegNum(src.creditGoalElective, DEFAULT_ACADEMIC_PROFILE.creditGoalElective),
    hoursPerCredit: toPositiveNum(src.hoursPerCredit, DEFAULT_ACADEMIC_PROFILE.hoursPerCredit),
    milestones,
  };
}

/**
 * Calcula telemetria consolidada de créditos, carga horária, IRA/CR ponderado
 * e tarefas das disciplinas de doutorado em relação ao perfil do programa.
 */
export function courseCreditStats(courses, profile) {
  const prof = mergeAcademicProfile(profile);
  const goalTotal = prof.creditGoalTotal;
  const goalMandatory = prof.creditGoalMandatory;
  const goalElective = prof.creditGoalElective;
  const hoursPerCredit = prof.hoursPerCredit;

  const list = Array.isArray(courses) ? courses : [];

  let earned = 0;
  let inProgress = 0;
  let planned = 0;
  let mandatoryEarned = 0;
  let electiveEarned = 0;
  let otherEarned = 0;
  let totalHours = 0;
  let activeCount = 0;
  let completedCount = 0;
  let totalTasks = 0;
  let pendingTasks = 0;

  let iraWeightedSum = 0;
  let iraCreditWeight = 0;
  let iraIsEstimated = false;

  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (!c || typeof c !== "object") continue;

    const status = String(c.status || "").trim();
    const rawCr = Number(c.credits);
    const cr = Number.isFinite(rawCr) && rawCr > 0 ? rawCr : 0;

    if (EARNED_STATUSES.has(status)) {
      earned += cr;
      completedCount++;

      const rawHours = c.hours !== "" && c.hours !== null && c.hours !== undefined ? Number(c.hours) : NaN;
      const hrs = Number.isFinite(rawHours) && rawHours > 0 ? rawHours : cr * hoursPerCredit;
      totalHours += hrs;

      if (c.category === "obrigatoria") mandatoryEarned += cr;
      else if (c.category === "eletiva") electiveEarned += cr;
      else otherEarned += cr;

      if (cr > 0) {
        const numGrade = parseNumericGrade(c.gradeNumeric);
        if (numGrade !== null) {
          iraWeightedSum += numGrade * cr;
          iraCreditWeight += cr;
        } else {
          const conceptKey = String(c.gradeConcept || "").trim().toUpperCase();
          if (Object.prototype.hasOwnProperty.call(CONCEPT_NUMERIC_MAP, conceptKey)) {
            iraWeightedSum += CONCEPT_NUMERIC_MAP[conceptKey] * cr;
            iraCreditWeight += cr;
            iraIsEstimated = true;
          }
        }
      }
    } else if (status === "em_curso") {
      inProgress += cr;
      activeCount++;
    } else if (status === "planejada") {
      planned += cr;
    }

    if (status !== "trancada" && Array.isArray(c.tasks)) {
      for (let j = 0; j < c.tasks.length; j++) {
        const t = c.tasks[j];
        if (!t || typeof t !== "object") continue;
        totalTasks++;
        if (t.done !== true && t.done !== "sim") pendingTasks++;
      }
    }
  }

  earned = round2(earned);
  inProgress = round2(inProgress);
  planned = round2(planned);
  mandatoryEarned = round2(mandatoryEarned);
  electiveEarned = round2(electiveEarned);
  otherEarned = round2(otherEarned);
  totalHours = round2(totalHours);

  const remaining = round2(Math.max(0, goalTotal - earned));
  const remainingAfterActive = round2(Math.max(0, goalTotal - earned - inProgress));
  const pctEarned = goalTotal > 0 ? Math.min(100, Math.round((earned / goalTotal) * 100)) : 0;
  const pctWithActive = goalTotal > 0 ? Math.min(100, Math.round(((earned + inProgress) / goalTotal) * 100)) : 0;
  const ira = iraCreditWeight > 0 ? round2(iraWeightedSum / iraCreditWeight) : null;
  if (ira === null) iraIsEstimated = false;

  return {
    goalTotal,
    goalMandatory,
    goalElective,
    earned,
    inProgress,
    planned,
    remaining,
    remainingAfterActive,
    pctEarned,
    pctWithActive,
    mandatoryEarned,
    electiveEarned,
    otherEarned,
    totalHours,
    ira,
    iraIsEstimated,
    activeCount,
    completedCount,
    totalTasks,
    pendingTasks,
  };
}

/**
 * Retorna tarefas pendentes (`!done`) das disciplinas com `dueDate <= today + withinDays`
 * (incluindo atrasadas), ordenadas por urgência (`daysLeft` crescente).
 */
export function dueCourseTasks(courses, withinDays = 14, todayISO = localTodayISO()) {
  const refISO = parseISODateUTC(todayISO) !== null ? String(todayISO).trim().slice(0, 10) : localTodayISO();
  const limit = Number.isFinite(Number(withinDays)) ? Number(withinDays) : 14;
  const list = Array.isArray(courses) ? courses : [];
  const out = [];

  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (!c || typeof c !== "object") continue;
    if (String(c.status || "").trim() === "trancada") continue;
    if (!Array.isArray(c.tasks)) continue;

    const courseId = c.id || "";
    const courseName = String(c.name || "").trim();
    const courseCode = String(c.code || "").trim();

    for (let j = 0; j < c.tasks.length; j++) {
      const task = c.tasks[j];
      if (!task || typeof task !== "object") continue;
      if (task.done === true || task.done === "sim") continue;
      const daysLeft = diffDaysUTC(refISO, task.dueDate);
      if (daysLeft === null || daysLeft > limit) continue;

      out.push({
        daysLeft,
        overdue: daysLeft < 0,
        dueISO: String(task.dueDate).trim().slice(0, 10),
        severity: severityFromDays(daysLeft),
        courseId,
        courseName,
        courseCode,
        task,
      });
    }
  }

  out.sort((a, b) => {
    if (a.daysLeft !== b.daysLeft) return a.daysLeft - b.daysLeft;
    const ca = a.courseCode || a.courseName;
    const cb = b.courseCode || b.courseName;
    if (ca !== cb) return ca.localeCompare(cb);
    return String(a.task?.title || "").localeCompare(String(b.task?.title || ""));
  });

  return out;
}

/**
 * Mapeia os meses (1..12) de um determinado `year` bloqueados para saídas de campo
 * por disciplinas com `blocksField === true` e `status` em `["em_curso", "planejada"]`.
 * Usa `startDate..endDate` quando definido, ou fallback de semestre (`YYYY/1 -> [3,4,5,6]`,
 * `YYYY/2 -> [8,9,10,11]`).
 *
 * @returns {Map<number, string[]>} Mapa ordenado mês (1..12) -> rótulos das disciplinas bloqueadoras.
 */
export function courseBusyMonths(courses, year) {
  const targetYear = Number(year);
  if (!Number.isInteger(targetYear)) return new Map();

  const buckets = new Map();
  const addMonth = (m, label) => {
    if (m < 1 || m > 12) return;
    let arr = buckets.get(m);
    if (!arr) {
      arr = [];
      buckets.set(m, arr);
    }
    if (!arr.includes(label)) arr.push(label);
  };

  const list = Array.isArray(courses) ? courses : [];
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (!c || typeof c !== "object") continue;
    if (c.blocksField !== true) continue;
    if (!BUSY_STATUSES.has(String(c.status || "").trim())) continue;

    const code = String(c.code || "").trim();
    const name = String(c.name || "").trim();
    const label = code && name ? `${code} · ${name}` : (name || code || "Disciplina");

    const startMs = parseISODateUTC(c.startDate);
    const endMs = parseISODateUTC(c.endDate);

    if (startMs !== null) {
      const sDate = new Date(startMs);
      const eDate = new Date(endMs !== null ? endMs : startMs);
      let startYM = sDate.getUTCFullYear() * 12 + (sDate.getUTCMonth() + 1);
      let endYM = eDate.getUTCFullYear() * 12 + (eDate.getUTCMonth() + 1);
      if (endYM < startYM) {
        const tmp = startYM;
        startYM = endYM;
        endYM = tmp;
      }
      for (let m = 1; m <= 12; m++) {
        const ym = targetYear * 12 + m;
        if (ym >= startYM && ym <= endYM) addMonth(m, label);
      }
      continue;
    }

    const semMatch = String(c.semester || "").trim().match(/^(\d{4})\/([12])$/);
    if (semMatch) {
      const semYear = Number(semMatch[1]);
      const term = Number(semMatch[2]);
      if (semYear === targetYear) {
        const months = term === 1 ? [3, 4, 5, 6] : [8, 9, 10, 11];
        for (let k = 0; k < months.length; k++) addMonth(months[k], label);
      }
      continue;
    }

    if (endMs !== null) {
      const eDate = new Date(endMs);
      if (eDate.getUTCFullYear() === targetYear) {
        addMonth(eDate.getUTCMonth() + 1, label);
      }
    }
  }

  // Retorna Map com chaves ordenadas cronologicamente (1..12)
  const ordered = new Map();
  for (let m = 1; m <= 12; m++) {
    if (buckets.has(m)) ordered.set(m, buckets.get(m));
  }
  return ordered;
}

/**
 * Retorna ações pendentes (`!done`) de reuniões de orientação (`state.meetings`)
 * com `dueDate <= today + withinDays` (incluindo atrasadas), ordenadas por urgência.
 */
export function dueMeetingActions(meetings, withinDays = 14, todayISO = localTodayISO()) {
  const refISO = parseISODateUTC(todayISO) !== null ? String(todayISO).trim().slice(0, 10) : localTodayISO();
  const limit = Number.isFinite(Number(withinDays)) ? Number(withinDays) : 14;
  const list = Array.isArray(meetings) ? meetings : [];
  const out = [];

  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (!m || typeof m !== "object") continue;
    if (!Array.isArray(m.actions)) continue;

    const meetingId = m.id || "";
    const meetingTitle = String(m.title || "").trim();
    const meetingDate = String(m.date || "").trim();
    const participants = String(m.participants || "").trim();
    const topic = String(m.topic || "geral").trim() || "geral";

    for (let j = 0; j < m.actions.length; j++) {
      const action = m.actions[j];
      if (!action || typeof action !== "object") continue;
      if (action.done === true || action.done === "sim") continue;
      const daysLeft = diffDaysUTC(refISO, action.dueDate);
      if (daysLeft === null || daysLeft > limit) continue;

      out.push({
        daysLeft,
        overdue: daysLeft < 0,
        dueISO: String(action.dueDate).trim().slice(0, 10),
        severity: severityFromDays(daysLeft),
        meetingId,
        meetingTitle,
        meetingDate,
        participants,
        topic,
        action,
      });
    }
  }

  out.sort((a, b) => {
    if (a.daysLeft !== b.daysLeft) return a.daysLeft - b.daysLeft;
    if (a.meetingTitle !== b.meetingTitle) return a.meetingTitle.localeCompare(b.meetingTitle);
    return String(a.action?.text || "").localeCompare(String(b.action?.text || ""));
  });

  return out;
}

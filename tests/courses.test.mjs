import test, { beforeEach, describe } from "node:test";
import assert from "node:assert/strict";

/* Install lightweight localStorage stub BEFORE importing js/state.js. */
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

globalThis.localStorage = createMemoryStorage();

const {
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
  courseBusyMonths,
  courseCreditStats,
  dueCourseTasks,
  dueMeetingActions,
  mergeAcademicProfile,
} = await import("../data/academic-helpers.js");

const {
  LEGACY_VIEW_MAP,
  LISTS,
  PREF_ACAD_SUB,
  PREF_FUND_SUB,
  PREF_ISLAND_MODE,
  PREF_RAIL_COLLAPSED,
  VIEWS,
} = await import("../js/config.js");

const { validarBackup } = await import("../js/norm.js");

const {
  academicStats,
  courseById,
  dueCourseTasksState,
  dueMeetingActionsState,
  getAcademicProfile,
  getState,
  meetingById,
  normalizeState,
  saveAcademicProfile,
  seed,
  setState,
} = await import("../js/state.js");

beforeEach(() => {
  globalThis.localStorage.clear();
  setState(seed(), { persist: true, snapshot: true });
});

/* ================= 1. Constants, Vocabularies & Approach D Config ================= */

describe("Academic constants, 36-credit defaults & Approach D config", () => {
  test("DEFAULT_ACADEMIC_PROFILE uses PPG-Botânica / INPA 36-credit target and all 5 milestones", () => {
    assert.equal(DEFAULT_ACADEMIC_PROFILE.program, "PPG-Botânica · INPA");
    assert.equal(DEFAULT_ACADEMIC_PROFILE.entrySemester, "2026/2");
    assert.equal(DEFAULT_ACADEMIC_PROFILE.defenseTarget, "2030-06-30");
    assert.equal(DEFAULT_ACADEMIC_PROFILE.creditGoalTotal, 36);
    assert.equal(DEFAULT_ACADEMIC_PROFILE.creditGoalMandatory, 12);
    assert.equal(DEFAULT_ACADEMIC_PROFILE.creditGoalElective, 24);
    assert.equal(DEFAULT_ACADEMIC_PROFILE.hoursPerCredit, 15);

    const m = DEFAULT_ACADEMIC_PROFILE.milestones;
    assert.deepEqual(
      Object.keys(m),
      ["proficiencia", "estagio_docencia", "qualificacao", "seminarios", "defesa"],
    );
    assert.equal(m.proficiencia.status, "planejada");
    assert.equal(m.estagio_docencia.notes, "Obrigatório bolsista");
    assert.equal(m.qualificacao.date, "2028-06-30");
    assert.equal(m.seminarios.status, "em_curso");
    assert.equal(m.defesa.date, "2030-06-30");
  });

  test("vocabularies, grade concepts, semesters list, and starter courses are complete and valid", () => {
    assert.deepEqual(
      COURSE_CATEGORIES.map(c => c.id),
      ["obrigatoria", "eletiva", "estagio_docencia", "atividade_complementar", "aproveitamento"],
    );
    assert.deepEqual(
      COURSE_STATUSES.map(s => s.id),
      ["em_curso", "concluida", "planejada", "dispensada", "trancada"],
    );
    assert.deepEqual(
      COURSE_TASK_TYPES.map(t => t.id),
      ["leitura", "entrega", "seminario", "prova", "pratica"],
    );
    assert.deepEqual(GRADE_CONCEPTS, ["A", "B", "C", "D", "Aprovado", ""]);
    assert.deepEqual(CONCEPT_NUMERIC_MAP, { A: 9.5, B: 8.5, C: 7.5, D: 5.5 });
    assert.deepEqual(
      MILESTONE_STATUSES.map(s => s.id),
      ["planejada", "em_curso", "aprovada", "dispensada"],
    );
    assert.deepEqual(
      MEETING_TOPICS.map(t => t.id),
      ["taxonomia", "campo", "genomica", "disciplinas", "manuscritos", "geral"],
    );
    assert.deepEqual(SEMESTERS_LIST, [
      "Aproveitamento",
      "2026/2",
      "2027/1",
      "2027/2",
      "2028/1",
      "2028/2",
      "2029/1",
      "2029/2",
      "2030/1",
    ]);

    assert.equal(STARTER_COURSES.length, 4);
    const totalStarterCredits = STARTER_COURSES.reduce((sum, c) => sum + c.credits, 0);
    assert.ok(totalStarterCredits >= 12 && totalStarterCredits <= 16);

    const validCats = new Set(COURSE_CATEGORIES.map(c => c.id));
    const validStats = new Set(COURSE_STATUSES.map(s => s.id));
    const validTaskTypes = new Set(COURSE_TASK_TYPES.map(t => t.id));
    const validSems = new Set(SEMESTERS_LIST);

    STARTER_COURSES.forEach(c => {
      assert.ok(c.templateKey && c.name && c.code);
      assert.ok(validCats.has(c.category));
      assert.ok(validStats.has(c.status));
      assert.ok(validSems.has(c.semester));
      assert.ok(Array.isArray(c.tasks));
      c.tasks.forEach(t => {
        assert.ok(t.id && t.title);
        assert.ok(validTaskTypes.has(t.type));
      });
    });
  });

  test("js/config.js exposes 17 LISTS, 6 Approach D VIEWS, LEGACY_VIEW_MAP, and Approach D PREF keys", () => {
    assert.equal(LISTS.length, 17);
    assert.ok(LISTS.includes("courses"));
    assert.ok(LISTS.includes("meetings"));

    assert.deepEqual(
      [...VIEWS],
      ["hoje", "academico", "acervo", "campo", "pesquisa", "recursos"],
    );
    assert.deepEqual(LEGACY_VIEW_MAP, {
      dash: { view: "hoje" },
      cron: { view: "academico", sub: "cron" },
      coll: { view: "acervo", sub: "mine" },
      trip: { view: "campo", sub: "expedicoes" },
      mapa: { view: "campo", sub: "mapa" },
      manu: { view: "pesquisa", sub: "manu" },
      fund: { view: "recursos", sub: "grants" },
    });
    assert.equal(PREF_RAIL_COLLAPSED, "phd-rail-collapsed");
    assert.equal(PREF_ACAD_SUB, "phd-acad-sub");
    assert.equal(PREF_FUND_SUB, "phd-fund-sub");
    assert.equal(PREF_ISLAND_MODE, "phd-island-mode");
  });
});

/* ================= 2. mergeAcademicProfile ================= */

describe("mergeAcademicProfile", () => {
  test("returns deep copy of DEFAULT_ACADEMIC_PROFILE when input is null/empty without mutating defaults", () => {
    const p1 = mergeAcademicProfile(null);
    const p2 = mergeAcademicProfile(undefined);
    const p3 = mergeAcademicProfile("invalid");

    assert.deepEqual(p1, DEFAULT_ACADEMIC_PROFILE);
    assert.deepEqual(p2, DEFAULT_ACADEMIC_PROFILE);
    assert.deepEqual(p3, DEFAULT_ACADEMIC_PROFILE);
    assert.equal(p1.creditGoalTotal, 36);

    // Mutating returned clone must NOT touch DEFAULT_ACADEMIC_PROFILE
    p1.creditGoalTotal = 99;
    p1.milestones.proficiencia.status = "aprovada";
    assert.equal(DEFAULT_ACADEMIC_PROFILE.creditGoalTotal, 36);
    assert.equal(DEFAULT_ACADEMIC_PROFILE.milestones.proficiencia.status, "planejada");
  });

  test("deeply merges partial saved profile, preserves custom milestones, and rejects invalid numbers/statuses", () => {
    const saved = {
      program: "PPG-Botânica · INPA (Turma 2026)",
      creditGoalTotal: "30",
      creditGoalMandatory: 0,
      creditGoalElective: -10, // invalid -> falls back to 24
      hoursPerCredit: 0,       // invalid -> falls back to 15
      milestones: {
        proficiencia: { status: "aprovada", date: "2026-09-15", notes: "TOEFL iBT 104" },
        qualificacao: { status: "invalido", date: "2028-05-01" }, // invalid status -> keeps default "planejada"
        artigo_extra: { label: "Submissão MS 1", status: "em_curso", date: "2028-09-01", notes: "Requisito extra" },
      },
    };

    const merged = mergeAcademicProfile(saved);
    assert.equal(merged.program, "PPG-Botânica · INPA (Turma 2026)");
    assert.equal(merged.entrySemester, "2026/2");
    assert.equal(merged.defenseTarget, "2030-06-30");
    assert.equal(merged.creditGoalTotal, 30);
    assert.equal(merged.creditGoalMandatory, 0);
    assert.equal(merged.creditGoalElective, 24);
    assert.equal(merged.hoursPerCredit, 15);

    assert.deepEqual(merged.milestones.proficiencia, {
      label: "Proficiência em Inglês",
      status: "aprovada",
      date: "2026-09-15",
      notes: "TOEFL iBT 104",
    });
    assert.equal(merged.milestones.qualificacao.status, "planejada");
    assert.equal(merged.milestones.qualificacao.date, "2028-05-01");
    assert.equal(merged.milestones.defesa.date, "2030-06-30");
    assert.equal(merged.milestones.seminarios.status, "em_curso");
    assert.deepEqual(merged.milestones.artigo_extra, {
      label: "Submissão MS 1",
      status: "em_curso",
      date: "2028-09-01",
      notes: "Requisito extra",
    });
  });
});

/* ================= 3. courseCreditStats ================= */

describe("courseCreditStats", () => {
  test("computes empty baseline against default 36-credit profile", () => {
    const stats = courseCreditStats([], null);
    assert.deepEqual(stats, {
      goalTotal: 36,
      goalMandatory: 12,
      goalElective: 24,
      earned: 0,
      inProgress: 0,
      planned: 0,
      remaining: 36,
      remainingAfterActive: 36,
      pctEarned: 0,
      pctWithActive: 0,
      mandatoryEarned: 0,
      electiveEarned: 0,
      otherEarned: 0,
      totalHours: 0,
      ira: null,
      iraIsEstimated: false,
      activeCount: 0,
      completedCount: 0,
      totalTasks: 0,
      pendingTasks: 0,
    });
  });

  test("aggregates earned, inProgress, planned, category splits, custom hours, tasks, and numeric IRA", () => {
    const courses = [
      {
        id: "c1",
        code: "BOT-601",
        category: "obrigatoria",
        credits: 4,
        hours: 60,
        status: "concluida",
        gradeConcept: "A",
        gradeNumeric: 9.0,
        tasks: [{ id: "t1", title: "Artigo", done: true }],
      },
      {
        id: "c2",
        code: "BOT-602",
        category: "eletiva",
        credits: 6,
        hours: "", // falls back to 6 * 15 = 90h
        status: "concluida",
        gradeConcept: "A",
        gradeNumeric: "10,0", // pt-BR decimal comma
        tasks: [],
      },
      {
        id: "c3",
        code: "BOT-590",
        category: "aproveitamento",
        credits: 8,
        hours: 120,
        status: "dispensada",
        gradeConcept: "Aprovado", // excluded from IRA denominator
        gradeNumeric: "",
        tasks: [],
      },
      {
        id: "c4",
        code: "BOT-614",
        category: "obrigatoria",
        credits: 4.5,
        hours: 67.5,
        status: "em_curso",
        gradeNumeric: 8.0, // ignored for IRA while still em_curso
        tasks: [
          { id: "t2", title: "Leitura 1", done: false },
          { id: "t3", title: "Seminário", done: true },
          { id: "t4", title: "Prática", done: false },
        ],
      },
      {
        id: "c5",
        code: "BOT-715",
        category: "eletiva",
        credits: 4,
        status: "planejada",
        tasks: [{ id: "t5", title: "Setup", done: false }],
      },
      {
        id: "c6",
        code: "BOT-799",
        category: "eletiva",
        credits: 4,
        status: "trancada", // excluded from credits, hours, IRA, and tasks
        gradeNumeric: 4.0,
        tasks: [{ id: "t6", title: "Ignored", done: false }],
      },
    ];

    const stats = courseCreditStats(courses);
    assert.equal(stats.goalTotal, 36);
    assert.equal(stats.goalMandatory, 12);
    assert.equal(stats.goalElective, 24);
    assert.equal(stats.earned, 18); // 4 + 6 + 8
    assert.equal(stats.mandatoryEarned, 4);
    assert.equal(stats.electiveEarned, 6);
    assert.equal(stats.otherEarned, 8);
    assert.equal(stats.inProgress, 4.5);
    assert.equal(stats.planned, 4);
    assert.equal(stats.remaining, 18); // 36 - 18
    assert.equal(stats.remainingAfterActive, 13.5); // 36 - 18 - 4.5
    assert.equal(stats.pctEarned, 50); // 18/36
    assert.equal(stats.pctWithActive, 63); // Math.round(22.5/36 * 100) = 63
    assert.equal(stats.totalHours, 270); // 60 + 90 + 120
    assert.equal(stats.ira, 9.6); // (9.0*4 + 10.0*6) / 10 = 9.6
    assert.equal(stats.iraIsEstimated, false);
    assert.equal(stats.activeCount, 1);
    assert.equal(stats.completedCount, 3);
    assert.equal(stats.totalTasks, 5); // c1(1) + c4(3) + c5(1); c6 trancada ignored
    assert.equal(stats.pendingTasks, 3); // t2, t4, t5
  });

  test("falls back to CONCEPT_NUMERIC_MAP for IRA when gradeNumeric is blank and flags iraIsEstimated", () => {
    const conceptOnly = [
      { id: "c1", credits: 4, status: "concluida", gradeConcept: "A", gradeNumeric: "" }, // 9.5 * 4 = 38
      { id: "c2", credits: 2, status: "concluida", gradeConcept: "B", gradeNumeric: "" }, // 8.5 * 2 = 17
      { id: "c3", credits: 2, status: "concluida", gradeConcept: "C", gradeNumeric: "" }, // 7.5 * 2 = 15
      { id: "c4", credits: 2, status: "concluida", gradeConcept: "D", gradeNumeric: "" }, // 5.5 * 2 = 11
    ];
    const s1 = courseCreditStats(conceptOnly);
    assert.equal(s1.ira, 8.1); // (38 + 17 + 15 + 11) / 10 = 8.1
    assert.equal(s1.iraIsEstimated, true);

    // Mixed: numeric on one course + concept fallback on another
    const mixed = [
      { id: "c1", credits: 4, status: "concluida", gradeConcept: "A", gradeNumeric: 9.0 },
      { id: "c2", credits: 4, status: "concluida", gradeConcept: "B", gradeNumeric: "" }, // 8.5
    ];
    const s2 = courseCreditStats(mixed);
    assert.equal(s2.ira, 8.75); // (36 + 34) / 8 = 8.75
    assert.equal(s2.iraIsEstimated, true);

    // Custom credit goal + over-completion caps pct at 100 and remaining at 0
    const s3 = courseCreditStats(
      [{ id: "c1", credits: 30, status: "concluida", category: "obrigatoria" }],
      { creditGoalTotal: 24, hoursPerCredit: 15 },
    );
    assert.equal(s3.goalTotal, 24);
    assert.equal(s3.remaining, 0);
    assert.equal(s3.remainingAfterActive, 0);
    assert.equal(s3.pctEarned, 100);
    assert.equal(s3.pctWithActive, 100);
    assert.equal(s3.totalHours, 450);
  });
});

/* ================= 4. dueCourseTasks ================= */

describe("dueCourseTasks", () => {
  test("returns overdue and upcoming undone tasks within window sorted by urgency, excluding done and trancada", () => {
    const courses = [
      {
        id: "crs1",
        code: "BOT-601",
        name: "Sistemática de Fungos",
        status: "em_curso",
        tasks: [
          { id: "t-late", title: "Resenha atrasada", dueDate: "2026-12-01", done: false },
          { id: "t-today", title: "Seminário hoje", dueDate: "2026-12-05", done: false },
          { id: "t-soon", title: "Leitura Sung 2007", dueDate: "2026-12-10", done: false },
          { id: "t-edge", title: "Entrega dia 14", dueDate: "2026-12-19", done: false },
          { id: "t-far", title: "Prova longe", dueDate: "2026-12-20", done: false },
          { id: "t-done", title: "Concluída", dueDate: "2026-12-02", done: true },
          { id: "t-nodate", title: "Sem prazo", dueDate: "", done: false },
          { id: "t-bad", title: "Data inválida", dueDate: "2026-02-31", done: false },
        ],
      },
      {
        id: "crs2",
        code: "BOT-614",
        name: "Filogenética Molecular",
        status: "em_curso",
        tasks: [
          { id: "t-2d", title: "Prática IQ-TREE", dueDate: "2026-12-07", done: false },
        ],
      },
      {
        id: "crs3",
        code: "BOT-799",
        name: "Disciplina Trancada",
        status: "trancada",
        tasks: [
          { id: "t-dropped", title: "Não deve aparecer", dueDate: "2026-12-04", done: false },
        ],
      },
    ];

    const due = dueCourseTasks(courses, 14, "2026-12-05");
    assert.deepEqual(
      due.map(x => x.task.id),
      ["t-late", "t-today", "t-2d", "t-soon", "t-edge"],
    );

    assert.equal(due[0].daysLeft, -4);
    assert.equal(due[0].overdue, true);
    assert.equal(due[0].severity, "err");
    assert.equal(due[0].courseId, "crs1");
    assert.equal(due[0].courseName, "Sistemática de Fungos");
    assert.equal(due[0].courseCode, "BOT-601");

    assert.equal(due[1].daysLeft, 0);
    assert.equal(due[1].overdue, false);
    assert.equal(due[1].severity, "err");

    assert.equal(due[2].daysLeft, 2);
    assert.equal(due[2].severity, "err");
    assert.equal(due[2].courseCode, "BOT-614");

    assert.equal(due[3].daysLeft, 5);
    assert.equal(due[3].severity, "warn");

    assert.equal(due[4].daysLeft, 14);
    assert.equal(due[4].severity, "info");
  });
});

/* ================= 5. courseBusyMonths ================= */

describe("courseBusyMonths", () => {
  test("maps explicit date spans (including cross-year) and semester fallbacks while filtering status & blocksField", () => {
    const courses = [
      // Explicit dates within 2026
      {
        id: "c1",
        code: "BOT-601",
        name: "Sistemática de Fungos",
        semester: "2026/2",
        status: "em_curso",
        blocksField: true,
        startDate: "2026-08-10",
        endDate: "2026-11-27",
      },
      // Cross-year explicit dates: Nov 2026 .. Feb 2027
      {
        id: "c2",
        code: "BOT-650",
        name: "Módulo Intensivo Verão",
        semester: "2026/2",
        status: "planejada",
        blocksField: true,
        startDate: "2026-11-15",
        endDate: "2027-02-10",
      },
      // Semester fallback YYYY/1 -> [3,4,5,6]
      {
        id: "c3",
        code: "BOT-715",
        name: "Genômica Comparativa",
        semester: "2027/1",
        status: "planejada",
        blocksField: true,
        startDate: "",
        endDate: "",
      },
      // Semester fallback YYYY/2 -> [8,9,10,11]
      {
        id: "c4",
        code: "BOT-720",
        name: "Biogeografia Amazônica",
        semester: "2027/2",
        status: "em_curso",
        blocksField: true,
      },
      // blocksField: false -> MUST be ignored
      {
        id: "c5",
        code: "BOT-730",
        name: "Seminário Online",
        semester: "2026/2",
        status: "em_curso",
        blocksField: false,
        startDate: "2026-09-01",
        endDate: "2026-10-30",
      },
      // Completed / dispensed / withdrawn -> MUST be ignored even if blocksField === true
      {
        id: "c6",
        code: "BOT-501",
        name: "Concluída",
        semester: "2026/2",
        status: "concluida",
        blocksField: true,
        startDate: "2026-01-01",
        endDate: "2026-06-30",
      },
      {
        id: "c7",
        code: "BOT-502",
        name: "Trancada",
        semester: "2027/1",
        status: "trancada",
        blocksField: true,
      },
      // Aproveitamento without dates -> ignored
      {
        id: "c8",
        code: "BOT-590",
        name: "Aproveitamento",
        semester: "Aproveitamento",
        status: "planejada",
        blocksField: true,
      },
    ];

    const m2026 = courseBusyMonths(courses, 2026);
    assert.ok(m2026 instanceof Map);
    assert.deepEqual([...m2026.keys()], [8, 9, 10, 11, 12]);
    assert.deepEqual(m2026.get(8), ["BOT-601 · Sistemática de Fungos"]);
    assert.deepEqual(m2026.get(11), [
      "BOT-601 · Sistemática de Fungos",
      "BOT-650 · Módulo Intensivo Verão",
    ]);
    assert.deepEqual(m2026.get(12), ["BOT-650 · Módulo Intensivo Verão"]);
    assert.equal(m2026.has(7), false);

    const m2027 = courseBusyMonths(courses, 2027);
    assert.deepEqual([...m2027.keys()], [1, 2, 3, 4, 5, 6, 8, 9, 10, 11]);
    assert.deepEqual(m2027.get(1), ["BOT-650 · Módulo Intensivo Verão"]);
    assert.deepEqual(m2027.get(3), ["BOT-715 · Genômica Comparativa"]);
    assert.deepEqual(m2027.get(9), ["BOT-720 · Biogeografia Amazônica"]);
    assert.equal(m2027.has(7), false);
    assert.equal(m2027.has(12), false);

    // Invalid year returns empty Map
    assert.equal(courseBusyMonths(courses, NaN).size, 0);
  });
});

/* ================= 6. dueMeetingActions ================= */

describe("dueMeetingActions", () => {
  test("returns overdue and upcoming undone meeting actions sorted by urgency", () => {
    const meetings = [
      {
        id: "mtg1",
        date: "2026-12-03",
        title: "Alinhamento MS 1 & Ducke",
        participants: "JPMA (UCPH), CEZ (INPA)",
        topic: "taxonomia",
        actions: [
          { id: "a1", text: "Enviar alinhamento TEF1-α", dueDate: "2026-12-10", done: false },
          { id: "a2", text: "Revisar protocolo SISBIO", dueDate: "2026-12-02", done: false },
          { id: "a3", text: "Já feito", dueDate: "2026-12-04", done: true },
          { id: "a4", text: "Prazo distante", dueDate: "2026-12-30", done: false },
          { id: "a5", text: "Sem data", dueDate: "", done: false },
        ],
      },
      {
        id: "mtg2",
        date: "2026-12-04",
        title: "Planejamento Créditos 2027/1",
        participants: "CEZ (INPA)",
        topic: "disciplinas",
        actions: [
          { id: "a6", text: "Confirmar matrícula BOT-715", dueDate: "2026-12-06", done: false },
        ],
      },
    ];

    const due = dueMeetingActions(meetings, 14, "2026-12-05");
    assert.deepEqual(due.map(x => x.action.id), ["a2", "a6", "a1"]);

    assert.equal(due[0].daysLeft, -3);
    assert.equal(due[0].overdue, true);
    assert.equal(due[0].severity, "err");
    assert.equal(due[0].meetingId, "mtg1");
    assert.equal(due[0].meetingTitle, "Alinhamento MS 1 & Ducke");
    assert.equal(due[0].participants, "JPMA (UCPH), CEZ (INPA)");
    assert.equal(due[0].topic, "taxonomia");

    assert.equal(due[1].daysLeft, 1);
    assert.equal(due[1].overdue, false);
    assert.equal(due[1].severity, "err");
    assert.equal(due[1].meetingId, "mtg2");

    assert.equal(due[2].daysLeft, 5);
    assert.equal(due[2].severity, "warn");
  });
});

/* ================= 7. js/state.js Wrappers & Legacy Backup Compatibility ================= */

describe("state.js academic wrappers & legacy backup compatibility", () => {
  test("getAcademicProfile, saveAcademicProfile, and academicStats persist in state.settings and react to state.courses", () => {
    // Default 36-credit profile before anything is saved
    const defProf = getAcademicProfile();
    assert.equal(defProf.creditGoalTotal, 36);
    assert.equal(defProf.creditGoalMandatory, 12);
    assert.equal(defProf.creditGoalElective, 24);
    assert.equal(academicStats().goalTotal, 36);
    assert.equal(academicStats().remaining, 36);

    // Persist customized profile into state.settings["academicProfile"]
    const saved = saveAcademicProfile(
      {
        creditGoalTotal: 30,
        creditGoalMandatory: 12,
        creditGoalElective: 18,
        milestones: {
          proficiencia: { status: "aprovada", date: "2026-09-15", notes: "TOEFL" },
        },
      },
      { skipSync: true },
    );
    assert.equal(saved.creditGoalTotal, 30);
    assert.equal(getAcademicProfile().creditGoalTotal, 30);
    assert.equal(getAcademicProfile().milestones.proficiencia.status, "aprovada");
    assert.equal(getAcademicProfile().milestones.defesa.date, "2030-06-30");
    assert.equal(
      getState().settings.filter(s => s.id === "academicProfile").length,
      1,
    );

    // Populate courses & meetings and exercise state wrappers
    const st = getState();
    st.courses = [
      {
        id: "crs-1",
        code: "BOT-601",
        name: "Sistemática de Fungos",
        category: "obrigatoria",
        credits: 4,
        status: "concluida",
        gradeNumeric: 9.5,
        tasks: [],
      },
      {
        id: "crs-2",
        code: "BOT-614",
        name: "Filogenética Molecular",
        category: "eletiva",
        credits: 4,
        status: "em_curso",
        tasks: [
          { id: "t-1", title: "Entrega IQ-TREE", dueDate: "2026-12-08", done: false },
        ],
      },
    ];
    st.meetings = [
      {
        id: "mtg-1",
        date: "2026-12-03",
        title: "Reunião com orientadores",
        participants: "JPMA, CEZ",
        topic: "manuscritos",
        actions: [
          { id: "act-1", text: "Revisar tabela MS 1", dueDate: "2026-12-07", done: false },
        ],
      },
    ];

    assert.equal(courseById("crs-1")?.code, "BOT-601");
    assert.equal(meetingById("mtg-1")?.title, "Reunião com orientadores");

    const stats = academicStats();
    assert.equal(stats.goalTotal, 30);
    assert.equal(stats.earned, 4);
    assert.equal(stats.inProgress, 4);
    assert.equal(stats.remaining, 26);
    assert.equal(stats.remainingAfterActive, 22);
    assert.equal(stats.ira, 9.5);
    assert.equal(stats.iraIsEstimated, false);

    const tasksDue = dueCourseTasksState(14, "2026-12-05");
    assert.equal(tasksDue.length, 1);
    assert.equal(tasksDue[0].task.id, "t-1");
    assert.equal(tasksDue[0].daysLeft, 3);

    const actionsDue = dueMeetingActionsState(14, "2026-12-05");
    assert.equal(actionsDue.length, 1);
    assert.equal(actionsDue[0].action.id, "act-1");
    assert.equal(actionsDue[0].daysLeft, 2);
  });

  test("legacy 15-list JSON backups without courses/meetings validate and normalize with zero breaking changes", () => {
    const legacyBackup = {
      activities: [{ id: "a1", name: "Qualificação" }],
      grants: [],
      costs: [],
      manuscripts: [{ id: "m1", title: "MS 1" }],
      trips: [],
      collections: [{ id: "c1", code: "TAJ001" }],
      samples: [],
      hostMap: [],
      sites: [],
      permits: [],
      expenses: [],
      cultures: [],
      taxa: [],
      checklistMeta: [],
      settings: [{ id: "usdBrl", value: 5.2 }],
      _deleted: {},
    };

    assert.doesNotThrow(() => validarBackup(legacyBackup));
    const normalized = normalizeState(legacyBackup);
    assert.deepEqual(normalized.courses, []);
    assert.deepEqual(normalized.meetings, []);
    assert.deepEqual(normalized.collections, [{ id: "c1", code: "TAJ001" }]);
  });
});

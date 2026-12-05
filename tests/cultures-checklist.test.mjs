import test, { beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/* Install lightweight in-memory localStorage BEFORE importing state.js. */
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

if (typeof globalThis.localStorage === "undefined") {
  globalThis.localStorage = createMemoryStorage();
}

const { CULTURE_PHASES } = await import("../js/config.js");
const {
  cultureIncubationInfo,
  diffDaysISO,
  isCophylogenyReady,
  isFungusGenomeAssembled,
  isFungusGenomeReady,
  isHostGenomeReady,
  italico,
  nextCultureCode,
  parseISODateUTC,
  segItalico,
} = await import("../js/norm.js");
const {
  collectionById,
  cophylogenyStats,
  culturesForCollection,
  dueCultures,
  dueHerbariumLoans,
  seed,
  setState,
} = await import("../js/state.js");
const {
  BIOGEOBEARS_REALMS,
  DELIMITATION_METHODS,
  FOSSIL_CALIBRATIONS,
  LIFESTYLES,
  MANUSCRIPT_TEMPLATES,
  OA_STRATEGIES,
  SUBORDERS,
  evaluateTaxonReadiness,
  formatMycoRange,
  matchSpeciesToRecords,
  parseImageJCSV,
  summarizeChecklist,
} = await import("../data/checklist-helpers.js");

const checklistData = JSON.parse(
  readFileSync(new URL("../data/hemiptera_ophiocordyceps.json", import.meta.url), "utf8"),
);

const [PHASE_RT, PHASE_BOD, PHASE_PURE, PHASE_DEPOSITED, PHASE_CLOSED] = CULTURE_PHASES;

/* ================= Phase 2 pure helpers (js/norm.js) ================= */

describe("Phase 2 pure helpers (js/norm.js)", () => {
  test("segItalico & italico keep Hemiptera and Diptera non-italicized", () => {
    assert.deepEqual(segItalico("Hemiptera"), [{ ital: false, txt: "Hemiptera" }]);
    assert.deepEqual(segItalico("Diptera"), [{ ital: false, txt: "Diptera" }]);
    assert.equal(italico("Hemiptera"), "Hemiptera");
    assert.equal(italico("Diptera"), "Diptera");
    assert.deepEqual(segItalico("Hemiptera Pentatomidae"), [
      { ital: false, txt: "Hemiptera Pentatomidae" },
    ]);
    assert.deepEqual(segItalico("Ophiocordyceps nutans em Hemiptera"), [
      { ital: true, txt: "Ophiocordyceps nutans" },
      { ital: false, txt: "em Hemiptera" },
    ]);
    assert.deepEqual(segItalico("Ophiocordyceps dipterigena em Diptera"), [
      { ital: true, txt: "Ophiocordyceps dipterigena" },
      { ital: false, txt: "em Diptera" },
    ]);
  });

  test("parseISODateUTC & diffDaysISO compute timezone-independent calendar day differences", () => {
    assert.equal(parseISODateUTC("2026-03-15"), Date.UTC(2026, 2, 15));
    assert.equal(parseISODateUTC("2028-02-29"), Date.UTC(2028, 1, 29)); // leap year
    assert.equal(parseISODateUTC("2026-02-29"), null); // non-leap year
    assert.equal(parseISODateUTC("2026-02-30"), null);
    assert.equal(parseISODateUTC("2026-13-01"), null);
    assert.equal(parseISODateUTC("2026-03"), null);
    assert.equal(parseISODateUTC(""), null);
    assert.equal(parseISODateUTC(null), null);

    assert.equal(diffDaysISO("2026-03-01", "2026-03-01"), 0);
    assert.equal(diffDaysISO("2026-03-01", "2026-03-15"), 14);
    assert.equal(diffDaysISO("2026-03-15", "2026-03-01"), -14);
    assert.equal(diffDaysISO("2026-03-01", "invalid"), null);
  });

  test("genome & cophylogeny predicates enforce assembled fungus + ready host requirements", () => {
    // Fungus genome assembled (strict subset: montado, BUSCO ok, Funannotate, GenBank)
    for (const status of ["montado", "BUSCO ok", "Funannotate", "GenBank", "  BUSCO ok  "]) {
      assert.equal(isFungusGenomeAssembled({ genome: status }), true, `assembled: ${status}`);
      assert.equal(isFungusGenomeReady({ genome: status }), true, `ready: ${status}`);
    }
    assert.equal(isFungusGenomeAssembled({ genome: "sequenciado" }), false);
    assert.equal(isFungusGenomeReady({ genome: "sequenciado" }), true);

    for (const status of ["enviado", "planejado", "", null, undefined]) {
      assert.equal(isFungusGenomeAssembled({ genome: status }), false, `not assembled: ${status}`);
      assert.equal(isFungusGenomeReady({ genome: status }), false, `not ready: ${status}`);
    }
    assert.equal(isFungusGenomeAssembled(null), false);
    assert.equal(isFungusGenomeReady(null), false);

    // Host genome ready (montado, sequenciado)
    assert.equal(isHostGenomeReady({ hostSeq: "montado" }), true);
    assert.equal(isHostGenomeReady({ hostSeq: "sequenciado" }), true);
    assert.equal(isHostGenomeReady({ hostSeq: " montado " }), true);
    for (const status of ["Illumina enviado", "Sanger/COI", "falhou", "", null, undefined]) {
      assert.equal(isHostGenomeReady({ hostSeq: status }), false, `host not ready: ${status}`);
    }
    assert.equal(isHostGenomeReady(null), false);

    // Paired cophylogeny ready requires ASSEMBLED fungus genome + READY host genome
    assert.equal(isCophylogenyReady({ genome: "montado", hostSeq: "montado" }), true);
    assert.equal(isCophylogenyReady({ genome: "BUSCO ok", hostSeq: "sequenciado" }), true);
    assert.equal(isCophylogenyReady({ genome: "Funannotate", hostSeq: "montado" }), true);
    assert.equal(isCophylogenyReady({ genome: "GenBank", hostSeq: "sequenciado" }), true);

    assert.equal(isCophylogenyReady({ genome: "sequenciado", hostSeq: "montado" }), false);
    assert.equal(isCophylogenyReady({ genome: "montado", hostSeq: "Sanger/COI" }), false);
    assert.equal(isCophylogenyReady({ genome: "montado", hostSeq: "Illumina enviado" }), false);
    assert.equal(isCophylogenyReady({ genome: "enviado", hostSeq: "montado" }), false);
    assert.equal(isCophylogenyReady(null), false);
  });

  test("cultureIncubationInfo handles RT daily, BOD weekly, Week 12 prompt, closed phase, and maintenance subculture window", () => {
    const today = "2026-06-15";

    // 1. RT daily: same day -> ok; 1d -> due; >=2d -> overdue (also verifies unsorted checks)
    const rtOk = cultureIncubationInfo({
      phase: PHASE_RT,
      startDate: "2026-06-10",
      checks: [{ d: "2026-06-15", s: "sem crescimento" }, { d: "2026-06-12", s: "sem crescimento" }],
    }, today);
    assert.equal(rtOk.isActive, true);
    assert.equal(rtOk.week, 1);
    assert.equal(rtOk.daysSinceStart, 5);
    assert.equal(rtOk.lastCheckISO, "2026-06-15");
    assert.equal(rtOk.daysSinceCheck, 0);
    assert.equal(rtOk.isDue, false);
    assert.equal(rtOk.isOverdue, false);
    assert.equal(rtOk.isWeek12Prompt, false);

    const rtDue = cultureIncubationInfo({
      phase: PHASE_RT,
      startDate: "2026-06-10",
      checks: ["2026-06-14"],
    }, today);
    assert.equal(rtDue.daysSinceCheck, 1);
    assert.equal(rtDue.isDue, true);
    assert.equal(rtDue.isOverdue, false);

    const rtOverdue = cultureIncubationInfo({
      phase: PHASE_RT,
      startDate: "2026-06-13", // no checks -> anchored to startDate (2d ago)
    }, today);
    assert.equal(rtOverdue.lastCheckISO, null);
    assert.equal(rtOverdue.daysSinceCheck, 2);
    assert.equal(rtOverdue.isDue, true);
    assert.equal(rtOverdue.isOverdue, true);

    // 2. BOD weekly: 6d -> ok; 7-9d -> due; >=10d -> overdue
    const bodOk = cultureIncubationInfo({
      phase: PHASE_BOD,
      startDate: "2026-05-01",
      checks: [{ d: "2026-06-09", s: "crescimento lento" }],
    }, today);
    assert.equal(bodOk.isActive, true);
    assert.equal(bodOk.daysSinceCheck, 6);
    assert.equal(bodOk.isDue, false);
    assert.equal(bodOk.isOverdue, false);

    const bodDue = cultureIncubationInfo({
      phase: PHASE_BOD,
      startDate: "2026-05-01",
      checks: [{ d: "2026-06-08", s: "crescimento lento" }],
    }, today);
    assert.equal(bodDue.daysSinceCheck, 7);
    assert.equal(bodDue.isDue, true);
    assert.equal(bodDue.isOverdue, false);

    const bodDue9 = cultureIncubationInfo({
      phase: PHASE_BOD,
      startDate: "2026-05-01",
      checks: [{ d: "2026-06-06", s: "crescimento lento" }],
    }, today);
    assert.equal(bodDue9.daysSinceCheck, 9);
    assert.equal(bodDue9.isDue, true);
    assert.equal(bodDue9.isOverdue, false);

    const bodOverdue = cultureIncubationInfo({
      phase: PHASE_BOD,
      startDate: "2026-05-01",
      checks: [{ d: "2026-06-05", s: "sem crescimento" }],
    }, today);
    assert.equal(bodOverdue.daysSinceCheck, 10);
    assert.equal(bodOverdue.isDue, true);
    assert.equal(bodOverdue.isOverdue, true);

    // 3. Week 12 prompt boundary: day 76 = week 11 (false); day 77 = week 12 (true)
    const wk11 = cultureIncubationInfo({
      phase: PHASE_BOD,
      startDate: "2026-03-31", // 76 days before 2026-06-15
      checks: [{ d: "2026-06-14" }],
    }, today);
    assert.equal(wk11.daysSinceStart, 76);
    assert.equal(wk11.week, 11);
    assert.equal(wk11.isWeek12Prompt, false);

    const wk12 = cultureIncubationInfo({
      phase: PHASE_BOD,
      startDate: "2026-03-30", // 77 days before 2026-06-15
      checks: [{ d: "2026-06-14" }],
    }, today);
    assert.equal(wk12.daysSinceStart, 77);
    assert.equal(wk12.week, 12);
    assert.equal(wk12.isWeek12Prompt, true);
    assert.equal(wk12.isDue, false);

    // 4. Closed phase: never active, due, overdue, Week 12, or subculture-due
    const closed = cultureIncubationInfo({
      phase: PHASE_CLOSED,
      startDate: "2026-01-01",
      nextSubcultureDue: "2026-06-01",
    }, today);
    assert.equal(closed.isActive, false);
    assert.equal(closed.isDue, false);
    assert.equal(closed.isOverdue, false);
    assert.equal(closed.isWeek12Prompt, false);
    assert.equal(closed.subcultureDaysLeft, null);
    assert.equal(closed.subcultureDue, false);

    // 5. Maintenance phases (Pura / mantida & Depositada): 14-day subculture window
    const pureNotDue = cultureIncubationInfo({
      phase: PHASE_PURE,
      startDate: "2026-01-01",
      nextSubcultureDue: "2026-06-30", // +15d
    }, today);
    assert.equal(pureNotDue.isActive, false);
    assert.equal(pureNotDue.isWeek12Prompt, false);
    assert.equal(pureNotDue.subcultureDaysLeft, 15);
    assert.equal(pureNotDue.subcultureDue, false);

    const pureDue14 = cultureIncubationInfo({
      phase: PHASE_PURE,
      startDate: "2026-01-01",
      nextSubcultureDue: "2026-06-29", // +14d boundary
    }, today);
    assert.equal(pureDue14.subcultureDaysLeft, 14);
    assert.equal(pureDue14.subcultureDue, true);

    const depositedOverdue = cultureIncubationInfo({
      phase: PHASE_DEPOSITED,
      startDate: "2026-01-01",
      nextSubcultureDue: "2026-06-10", // -5d
    }, today);
    assert.equal(depositedOverdue.subcultureDaysLeft, -5);
    assert.equal(depositedOverdue.subcultureDue, true);

    // Missing startDate & no checks does not crash or report due
    const empty = cultureIncubationInfo({ phase: PHASE_RT }, today);
    assert.equal(empty.daysSinceStart, 0);
    assert.equal(empty.week, 1);
    assert.equal(empty.daysSinceCheck, null);
    assert.equal(empty.isDue, false);
  });

  test("nextCultureCode generates sequential per-parent and standalone culture codes", () => {
    assert.equal(nextCultureCode([], "TAJ105"), "TAJ105-C1");
    assert.equal(
      nextCultureCode(
        [{ code: "TAJ105-C1" }, { code: "TAJ105-C3" }, { code: "TAJ106-C9" }],
        "TAJ105",
      ),
      "TAJ105-C4",
    );
    // Case-insensitive and tolerant of spaces around hyphen
    assert.equal(nextCultureCode([{ code: "taj105 - c2" }], "TAJ105"), "TAJ105-C3");
    // Escapes regex metacharacters in parentCode
    assert.equal(nextCultureCode([{ code: "TAJ (105).A-C1" }], "TAJ (105).A"), "TAJ (105).A-C2");
    // Standalone fallback when parentCode is blank
    assert.equal(nextCultureCode([], ""), "CULT-1");
    assert.equal(nextCultureCode([{ code: "CULT-2" }, { code: "cult-5" }]), "CULT-6");
    // Non-array safety
    assert.equal(nextCultureCode(null, "TAJ001"), "TAJ001-C1");
  });
});

/* ================= Phase 2 relational helpers (js/state.js) ================= */

describe("Phase 2 relational helpers (js/state.js)", () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
    setState(seed(), { persist: true, snapshot: true });
  });

  test("collectionById & culturesForCollection resolve linked cultures by ID or object", () => {
    const st = seed();
    st.collections = [
      { id: "col-1", code: "TAJ101" },
      { id: "col-2", code: "TAJ102" },
    ];
    st.cultures = [
      { id: "cu-1", collectionId: "col-1", code: "TAJ101-C1" },
      { id: "cu-2", collectionId: "col-1", code: "TAJ101-C2" },
      { id: "cu-3", collectionId: "col-2", code: "TAJ102-C1" },
      { id: "cu-orphan", code: "CULT-1" },
    ];
    setState(st, { persist: true, snapshot: true });

    assert.equal(collectionById("col-1")?.code, "TAJ101");
    assert.equal(collectionById("missing"), null);
    assert.equal(collectionById(""), null);

    assert.deepEqual(culturesForCollection("col-1").map(c => c.id), ["cu-1", "cu-2"]);
    assert.deepEqual(culturesForCollection(st.collections[1]).map(c => c.id), ["cu-3"]);
    assert.deepEqual(culturesForCollection("col-none"), []);
    assert.deepEqual(culturesForCollection(null), []);
  });

  test("cophylogenyStats computes Hemiptera-only vs all counts, inpaFungos dedup, pairedReady, and depositedVouchers", () => {
    const st = seed();
    st.collections = [
      {
        id: "h1",
        code: "TAJ001",
        hostGroup: "Hemiptera — Auchenorrhyncha",
        dna: "extraído",
        genome: "BUSCO ok",
        hostDna: "extraído",
        hostSeq: "montado",
        genbank: "PP123456",
        voucher: "INPA 290001",
        cultureCode: "INPA-Fungos 101", // matches deposited culture below -> must NOT double-count
      },
      {
        id: "h2",
        code: "TAJ002",
        hostGroup: "Hemiptera — Heteroptera",
        dna: "extraído",
        genome: "sequenciado", // fungusGenome=true, NOT assembled -> pairedReady=false
        hostDna: "extraído",
        hostSeq: "sequenciado",
        hostGenbank: "PP654321",
        voucher: "INPA 290002",
        cultureCode: "INPA-Fungos 102", // standalone legacy code on collection -> counts once
      },
      {
        id: "h3",
        code: "TAJ003",
        hostGroup: "Hemiptera — Sternorrhyncha",
        dna: "falhou",
        genome: "GenBank", // counts in fungusGenome, pairedReady (with hostSeq), and publicSeqs
        hostDna: "extraído",
        hostSeq: "montado",
        voucher: "",
      },
      {
        id: "non1",
        code: "TAJ004",
        hostGroup: "Hymenoptera — Formicidae",
        dna: "extraído",
        genome: "Funannotate",
        hostDna: "extraído",
        hostSeq: "montado",
        genbank: "PP999999",
        voucher: "INPA 290099",
      },
    ];
    st.cultures = [
      {
        id: "cu-h1",
        collectionId: "h1",
        phase: PHASE_DEPOSITED,
        matchesSource: "confirmado",
        inpaFungosCode: "INPA-Fungos 101",
      },
      {
        id: "cu-h1-dup",
        collectionId: "h1",
        phase: PHASE_DEPOSITED,
        validation: "pendente",
        inpaFungosCode: "inpa fungos 101", // duplicate normalized code -> must dedupe
      },
      {
        id: "cu-h3-nodup",
        collectionId: "h3",
        phase: PHASE_DEPOSITED, // deposited without code -> still increments inpaFungos
        validation: "confirmado",
      },
      {
        id: "cu-non1",
        collectionId: "non1",
        phase: PHASE_DEPOSITED,
        validation: "confirmado",
        inpaFungosCode: "INPA-Fungos 999",
      },
    ];
    setState(st, { persist: true, snapshot: true });

    // Default: Hemiptera-only (h1, h2, h3)
    const hemi = cophylogenyStats();
    assert.deepEqual(hemi, {
      total: 3,
      fungusDna: 2,          // h1, h2
      fungusGenome: 3,       // h1 (BUSCO ok), h2 (sequenciado), h3 (GenBank)
      hostDna: 3,            // h1, h2, h3
      hostGenome: 3,         // h1, h2, h3
      pairedReady: 2,        // h1, h3 (h2 excluded because fungus genome only "sequenciado")
      validatedCultures: 2,  // cu-h1 (matchesSource), cu-h3-nodup (validation)
      inpaFungos: 3,         // INPA-Fungos 101 (deduped), cu-h3-nodup (Depositada), h2 legacy INPA-Fungos 102
      publicSeqs: 3,         // h1 (genbank), h2 (hostGenbank), h3 (genome === "GenBank")
      depositedVouchers: 2,  // h1, h2
    });

    // All collections & cultures (includes non1 + cu-non1)
    const all = cophylogenyStats(false);
    assert.deepEqual(all, {
      total: 4,
      fungusDna: 3,
      fungusGenome: 4,
      hostDna: 4,
      hostGenome: 4,
      pairedReady: 3,
      validatedCultures: 3,
      inpaFungos: 4,
      publicSeqs: 4,
      depositedVouchers: 3,
    });
  });

  test("dueCultures filters actionable cultures and sorts by urgency (overdue > subculture overdue > Week 12 > due > subculture soon)", () => {
    const today = "2026-06-15";
    const st = seed();
    st.cultures = [
      // Not due: active BOD checked 2d ago, week 2
      { id: "ok-bod", phase: PHASE_BOD, startDate: "2026-06-05", checks: [{ d: "2026-06-13" }] },
      // Not due: closed phase even with old dates
      { id: "closed", phase: PHASE_CLOSED, startDate: "2026-01-01", nextSubcultureDue: "2026-06-01" },
      // Not due: maintenance > 14d away
      { id: "sub-far", phase: PHASE_PURE, startDate: "2026-01-01", nextSubcultureDue: "2026-07-10" },
      // Urgency 4: maintenance subculture due within 14d (10d left)
      { id: "sub-soon", phase: PHASE_PURE, startDate: "2026-01-01", nextSubcultureDue: "2026-06-25" },
      // Urgency 3: RT due today (1d)
      { id: "rt-due", phase: PHASE_RT, startDate: "2026-06-14" },
      // Urgency 2: BOD Week 12+ prompt (checked yesterday -> not due/overdue, but week >= 12)
      { id: "bod-wk12", phase: PHASE_BOD, startDate: "2026-03-20", checks: [{ d: "2026-06-14" }] },
      // Urgency 1: maintenance subculture overdue (-4d)
      { id: "sub-late", phase: PHASE_DEPOSITED, startDate: "2026-01-01", nextSubcultureDue: "2026-06-11" },
      // Urgency 0: RT overdue (3d)
      { id: "rt-late-3d", phase: PHASE_RT, startDate: "2026-06-10", checks: [{ d: "2026-06-12" }] },
      // Urgency 0: BOD overdue (12d -> higher daysSinceCheck than rt-late-3d, so sorts first)
      { id: "bod-late-12d", phase: PHASE_BOD, startDate: "2026-05-01", checks: [{ d: "2026-06-03" }] },
    ];
    setState(st, { persist: true, snapshot: true });

    const due = dueCultures(today);
    assert.deepEqual(
      due.map(c => c.id),
      ["bod-late-12d", "rt-late-3d", "sub-late", "bod-wk12", "rt-due", "sub-soon"],
    );
    assert.equal(due[0].info.isOverdue, true);
    assert.equal(due[2].info.subcultureDaysLeft, -4);
    assert.equal(due[3].info.isWeek12Prompt, true);
    assert.equal(due[4].info.isDue, true);
    assert.equal(due[5].info.subcultureDaysLeft, 10);
  });

  test("dueHerbariumLoans returns overdue & within-30d loans sorted by deadline and excludes returned loans", () => {
    const today = "2026-06-15";
    const st = seed();
    st.samples = [
      { id: "l-overdue-10", herbarium: "K", loanReturnDate: "2026-06-05", loanReturned: false },
      { id: "l-overdue-2", herbarium: "C", loanReturnDate: "2026-06-13" },
      { id: "l-today", herbarium: "CBS", loanReturnDate: "2026-06-15" },
      { id: "l-in-15d", herbarium: "FLOR", loanReturnDate: "2026-06-30" },
      { id: "l-in-30d", herbarium: "INPA", loanReturnDate: "2026-07-15" },
      { id: "l-in-31d", herbarium: "IAN", loanReturnDate: "2026-07-16" }, // outside 30d window
      { id: "l-ret-bool", herbarium: "K", loanReturnDate: "2026-06-01", loanReturned: true },
      { id: "l-ret-sim", herbarium: "C", loanReturnDate: "2026-06-10", loanReturned: "sim" },
      { id: "l-no-date", herbarium: "INPA" },
    ];
    setState(st, { persist: true, snapshot: true });

    const due30 = dueHerbariumLoans(30, today);
    assert.deepEqual(
      due30.map(s => [s.id, s.daysLeft, s.isOverdue]),
      [
        ["l-overdue-10", -10, true],
        ["l-overdue-2", -2, true],
        ["l-today", 0, false],
        ["l-in-15d", 15, false],
        ["l-in-30d", 30, false],
      ],
    );

    // Narrower custom window (7 days) excludes 15d & 30d loans
    const due7 = dueHerbariumLoans(7, today);
    assert.deepEqual(
      due7.map(s => s.id),
      ["l-overdue-10", "l-overdue-2", "l-today"],
    );
  });
});

/* ================= Phase 3 static checklist & helpers ================= */

describe("Phase 3 static checklist dataset (data/hemiptera_ophiocordyceps.json)", () => {
  test("contains exactly 40 species with unique IDs, unique binomials, and valid schema fields", () => {
    assert.ok(Array.isArray(checklistData));
    assert.equal(checklistData.length, 40);

    const ids = new Set(checklistData.map(s => s.id));
    const names = new Set(checklistData.map(s => s.species));
    assert.equal(ids.size, 40);
    assert.equal(names.size, 40);

    const validSuborders = new Set(SUBORDERS);
    const validRealms = new Set(BIOGEOBEARS_REALMS.map(r => r.code));
    const validLifestyles = new Set(LIFESTYLES.map(l => l.id));

    for (const sp of checklistData) {
      assert.ok(typeof sp.id === "string" && sp.id.length > 2, `id valid: ${sp.id}`);
      assert.match(sp.species, /^Ophiocordyceps\s+[a-z-]+$/, `species format: ${sp.species}`);
      assert.ok(validSuborders.has(sp.suborder), `valid suborder for ${sp.id}: ${sp.suborder}`);
      assert.ok(typeof sp.host === "string" && sp.host.trim().length > 0, `host present: ${sp.id}`);
      assert.ok(typeof sp.locality === "string" && sp.locality.trim().length > 0, `locality present: ${sp.id}`);
      assert.ok(Array.isArray(sp.realms) && sp.realms.length > 0, `realms non-empty: ${sp.id}`);
      assert.equal(new Set(sp.realms).size, sp.realms.length, `no duplicate realms: ${sp.id}`);
      for (const r of sp.realms) {
        assert.ok(validRealms.has(r), `valid BioGeoBEARS realm ${r} on ${sp.id}`);
      }
      assert.equal(typeof sp.neotropical, "boolean", `neotropical boolean: ${sp.id}`);
      assert.equal(sp.neotropical, sp.realms.includes("NEO"), `neotropical agrees with NEO realm: ${sp.id}`);
      assert.ok(validLifestyles.has(sp.lifestyle), `valid lifestyle for ${sp.id}: ${sp.lifestyle}`);
      assert.ok(typeof sp.reference === "string" && sp.reference.trim().length > 0, `reference present: ${sp.id}`);
    }
  });

  test("has exact corrected suborder counts (22 + 10 + 6 + 2 = 40), 6 Neotropical records, and valid BioGeoBEARS realms", () => {
    const summary = summarizeChecklist(checklistData);

    assert.equal(summary.total, 40);
    assert.deepEqual(summary.bySuborder, {
      Auchenorrhyncha: 22,
      Heteroptera: 10,
      Sternorrhyncha: 6,
      "Hemiptera (indet.)": 2,
    });
    const subSum = Object.values(summary.bySuborder).reduce((a, b) => a + b, 0);
    assert.equal(subSum, 40);

    assert.equal(summary.neotropicalCount, 6);
    assert.deepEqual([...summary.neotropicalIds].sort(), [
      "o-aphidis",
      "o-araracuarensis",
      "o-fulgoromorphila",
      "o-myrmicarum",
      "o-neonutans",
      "o-sobolifera",
    ]);

    assert.equal(BIOGEOBEARS_REALMS.length, 6);
    assert.deepEqual(
      BIOGEOBEARS_REALMS.map(r => r.code),
      ["NEO", "NEA", "PAL", "AFR", "ORI", "AUS"],
    );
    assert.deepEqual(summary.byRealm, {
      NEO: 6,
      NEA: 4,
      PAL: 15,
      AFR: 3,
      ORI: 20,
      AUS: 3,
    });

    assert.deepEqual(summary.byLifestyle, {
      superficie: 26,
      subterraneo: 11,
      yls_simbionte: 1,
      indet: 2,
    });

    // Proposal domain constants sanity
    assert.equal(FOSSIL_CALIBRATIONS.length, 2);
    assert.equal(FOSSIL_CALIBRATIONS[0].ageMa, 98.79);
    assert.equal(FOSSIL_CALIBRATIONS[1].ageMa, 47);
    assert.equal(MANUSCRIPT_TEMPLATES.length, 3);
    assert.equal(OA_STRATEGIES.length, 5);
    assert.equal(DELIMITATION_METHODS.length, 5);
  });
});

describe("Phase 3 pure helpers (data/checklist-helpers.js)", () => {
  test("summarizeChecklist & matchSpeciesToRecords prevent false matches (neonutans vs nutans, pseudolongissima vs longissima, sp. nov.)", () => {
    const collections = [
      {
        id: "c-neo",
        currentId: "Ophiocordyceps neonutans",
        ssu: "sequenciado",
        lsu: "sequenciado",
        tef1: "sequenciado",
        rpb1: "sequenciado",
        rpb2: "sequenciado",
        genbank: "PP100001",
        genome: "montado",
      },
      {
        id: "c-pseudo-nutans",
        currentId: "Ophiocordyceps pseudonutans",
      },
      {
        id: "c-pseudo-long",
        currentId: "Ophiocordyceps pseudolongissima",
      },
      {
        id: "c-spnov",
        currentId: "Ophiocordyceps nutans sp. nov.", // provisional new species -> must NOT match O. nutans
      },
      {
        id: "c-cf-arara",
        currentId: "Ophiocordyceps cf. araracuarensis",
        tef1: "sequenciado",
      },
      {
        id: "c-abbrev",
        currentId: "O. sobolifera",
      },
    ];
    const samples = [
      {
        id: "s-holo",
        currentId: "Ophiocordyceps araracuarensis",
        typeStatus: "Holótipo",
        genbank: "KJ123456",
      },
      {
        id: "s-explicit",
        checklistId: "o-myrmicarum",
        currentId: "Cordyceps sp.",
      },
    ];

    const nutans = checklistData.find(s => s.id === "o-nutans");
    const neonutans = checklistData.find(s => s.id === "o-neonutans");
    const longissima = checklistData.find(s => s.id === "o-longissima");
    const pseudolongissima = checklistData.find(s => s.id === "o-pseudolongissima");

    assert.equal(matchSpeciesToRecords(nutans, collections, samples).total, 0);
    assert.deepEqual(
      matchSpeciesToRecords(neonutans, collections, samples).collections.map(c => c.id),
      ["c-neo"],
    );
    assert.equal(matchSpeciesToRecords(longissima, collections, samples).total, 0);
    assert.deepEqual(
      matchSpeciesToRecords(pseudolongissima, collections, samples).collections.map(c => c.id),
      ["c-pseudo-long"],
    );

    // Works identically whether metaMap is Array, Map, or plain object
    const metaArray = [
      {
        speciesId: "o-nutans",
        hasGenbank: true,
        loci: ["ssu", "lsu", "tef1", "rpb1", "rpb2"],
        genome: "GCA_001234567.1",
        typeExamined: true,
      },
      {
        id: "o-myrmicarum",
        tef1: "MK123456",
        notes: "Tipo em MS",
      },
    ];
    const metaMap = new Map(metaArray.map(m => [m.speciesId || m.id, m]));
    const metaObj = Object.fromEntries(metaMap.entries());

    const sumArr = summarizeChecklist(checklistData, metaArray, collections, samples);
    const sumMap = summarizeChecklist(checklistData, metaMap, collections, samples);
    const sumObj = summarizeChecklist(checklistData, metaObj, collections, samples);

    assert.deepEqual(sumArr, sumMap);
    assert.deepEqual(sumArr, sumObj);

    assert.equal(sumArr.annotatedCount, 2);
    assert.equal(sumArr.matchedLocal.bySpecies["o-nutans"].total, 0);
    assert.equal(sumArr.matchedLocal.bySpecies["o-neonutans"].collections.length, 1);
    assert.equal(sumArr.matchedLocal.bySpecies["o-araracuarensis"].collections.length, 1);
    assert.equal(sumArr.matchedLocal.bySpecies["o-araracuarensis"].samples.length, 1);
    assert.equal(sumArr.matchedLocal.bySpecies["o-myrmicarum"].samples.length, 1);
    assert.equal(sumArr.matchedLocal.speciesCount, 6); // neonutans, pseudonutans, pseudolongissima, araracuarensis, sobolifera, myrmicarum
    assert.equal(sumArr.matchedLocal.collectionsCount, 5); // c-spnov excluded
    assert.equal(sumArr.matchedLocal.samplesCount, 2);
    assert.equal(sumArr.matchedLocal.totalVouchers, 7);

    // Coverage aggregation (meta + local vouchers)
    assert.equal(sumArr.genbankCoverage.withGenbank, 4); // o-nutans (meta), o-neonutans (coll), o-araracuarensis (coll+sample), o-myrmicarum (meta tef1)
    assert.equal(sumArr.genbankCoverage.withFullFiveLoci, 2); // o-nutans (meta), o-neonutans (coll 5 loci)
    assert.equal(sumArr.genbankCoverage.withGenome, 2); // o-nutans (GCA_), o-neonutans (montado)
    assert.equal(sumArr.genbankCoverage.withTypeExamined, 2); // o-nutans (meta), o-araracuarensis (Holótipo sample)
    assert.equal(sumArr.genbankCoverage.loci.tef1, 4); // o-nutans, o-neonutans, o-araracuarensis, o-myrmicarum
    assert.equal(sumArr.genbankCoverage.pctGenbank, 10); // 4/40 = 10%
    assert.equal(sumArr.genbankCoverage.pctGenome, 5); // 2/40 = 5%
  });

  test("parseImageJCSV parses comma CSV, pt-BR semicolon/comma-decimal, Major/Minor fallback, and publication-ready formatting", () => {
    // 1. Standard ImageJ2 comma CSV with leading index column & n = 25 (adequateN = true)
    const pairs25 = [];
    const block = [
      [7.0, 2.4],
      [8.0, 2.6],
      [8.5, 2.8],
      [9.0, 3.0],
      [10.0, 3.2],
    ];
    for (let rep = 0; rep < 5; rep++) {
      for (const [l, w] of block) pairs25.push([l, w]);
    }
    const commaCSV = [
      " ,Area,Length,Width",
      ...pairs25.map(([l, w], i) => `${i + 1},${(l * w).toFixed(2)},${l.toFixed(1)},${w.toFixed(1)}`),
    ].join("\n");

    const resComma = parseImageJCSV(commaCSV);
    assert.equal(resComma.ok, true);
    assert.equal(resComma.delim, ",");
    assert.equal(resComma.n, 25);
    assert.equal(resComma.adequateN, true);
    assert.deepEqual(resComma.warnings, []);
    assert.equal(resComma.length.column, "Length");
    assert.equal(resComma.width.column, "Width");
    assert.equal(resComma.area.column, "Area");
    assert.equal(resComma.min, 7);
    assert.equal(resComma.max, 10);
    assert.equal(resComma.mean, 8.5);
    assert.equal(resComma.median, 8.5);
    assert.equal(resComma.width.mean, 2.8);
    assert.equal(resComma.qRatio.n, 25);
    assert.equal(
      resComma.formatted,
      "(7.0–)7.5–9.5(–10.0) × (2.4–)2.5–3.1(–3.2) µm (n = 25; Q = 2.92–3.13, Qav = 3.03)",
    );

    // 2. pt-BR semicolon CSV with comma decimals and n < 20 warning
    const ptBrCSV = [
      "Nº;Comprimento;Largura",
      "1;6,0;2,0",
      "2;8,0;2,5",
      "3;10,0;3,0",
      "4;8,0;2,5",
    ].join("\r\n");

    const resPtBr = parseImageJCSV(ptBrCSV);
    assert.equal(resPtBr.ok, true);
    assert.equal(resPtBr.delim, ";");
    assert.equal(resPtBr.n, 4);
    assert.equal(resPtBr.adequateN, false);
    assert.equal(resPtBr.warnings.length, 1);
    assert.match(resPtBr.warnings[0], /n = 4 < 20/);
    assert.equal(resPtBr.length.column, "Comprimento");
    assert.equal(resPtBr.width.column, "Largura");
    assert.equal(resPtBr.length.mean, 8);
    assert.equal(resPtBr.width.mean, 2.5);
    assert.equal(resPtBr.qRatio.min, 3);
    assert.equal(resPtBr.qRatio.max, 3.3333);
    assert.equal(
      resPtBr.formatted,
      "(6.0–)6.4–9.6(–10.0) × (2.0–)2.1–2.9(–3.0) µm (n = 4; Q = 3.00–3.33, Qav = 3.18)",
    );

    // 3. Major / Minor ellipse fallback (no Length/Width headers)
    const majorMinorCSV = [
      " ,Area,Major,Minor",
      "1,18.0,9.0,3.0",
      "2,21.0,10.0,3.5",
      "3,24.0,11.0,4.0",
    ].join("\n");

    const resFallback = parseImageJCSV(majorMinorCSV);
    assert.equal(resFallback.ok, true);
    assert.equal(resFallback.length.column, "Major");
    assert.equal(resFallback.width.column, "Minor");
    assert.equal(resFallback.length.mean, 10);
    assert.equal(resFallback.width.mean, 3.5);
    assert.match(resFallback.formatted, /^9\.0–11\.0 × 3\.0–4\.0 µm \(n = 3; Q = 2\.75–3\.00, Qav = 2\.87\)$/);

    // 4. Single-dimension CSV & formatMycoRange edge cases
    const singleColCSV = "Length\n5.0\n5.0\n5.0\n";
    const resSingle = parseImageJCSV(singleColCSV);
    assert.equal(resSingle.ok, true);
    assert.equal(resSingle.width, null);
    assert.equal(resSingle.qRatio, null);
    assert.equal(resSingle.formatted, "5.0 µm (n = 3)");
    assert.equal(formatMycoRange({ min: 5, max: 5, mean: 5, sd: 0 }, 1), "5.0");

    // 5. Empty & non-numeric CSV
    const resEmpty = parseImageJCSV("   ");
    assert.equal(resEmpty.ok, false);
    assert.equal(resEmpty.n, 0);
    assert.equal(resEmpty.formatted, "");
    assert.ok(resEmpty.error);

    const resNoNums = parseImageJCSV("Label,Notes\nA,foo\nB,bar");
    assert.equal(resNoNums.ok, false);
    assert.equal(resNoNums.n, 0);
  });

  test("evaluateTaxonReadiness scores 0%, partial, ICN-gated 90%, and 100% ready taxa accurately", () => {
    // 1. 0% (empty / null)
    const empty = evaluateTaxonReadiness({}, [], []);
    assert.equal(empty.score, 0);
    assert.equal(empty.stage, "inicial");
    assert.equal(empty.readyForPublication, false);
    assert.equal(empty.concordanceCount, 0);
    assert.equal(empty.molecularCount, 0);
    assert.deepEqual(empty.checks, {
      hasHolotype: false,
      hasExType: false,
      hasGenbank: false,
      hasMycobank: false,
    });
    assert.equal(empty.missing.length, 6);
    assert.equal(evaluateTaxonReadiness(null).score, 0);

    // 2. Partial (51%: 2 molecular=18 + partial morph=10 + voucher candidate=8 + pending culture=7 + unpublished seqs=8 + no MB=0)
    const partial = evaluateTaxonReadiness(
      {
        delimitation: { asap: true, mptp: true, morfologia: true },
        morphMeasurements: [{ structure: "Ascósporos", n: 12, formatted: "8.0 × 2.5 µm (n = 12)" }],
      },
      [
        {
          id: "c1",
          code: "TAJ201",
          voucher: "INPA 290201",
          tef1: "sequenciado",
          ssu: "sequenciado",
          culture: "isolada",
        },
      ],
      [{ id: "cu1", phase: PHASE_BOD, validation: "pendente" }],
    );
    assert.equal(partial.score, 51);
    assert.equal(partial.stage, "em_progresso");
    assert.equal(partial.readyForPublication, false);
    assert.equal(partial.molecularCount, 2);
    assert.equal(partial.concordanceCount, 3);
    assert.equal(partial.morphology.partial, true);
    assert.equal(partial.morphology.complete, false);
    assert.equal(partial.checklist.find(i => i.id === "delimitation").status, "done");
    assert.equal(partial.checklist.find(i => i.id === "morphology").status, "partial");
    assert.equal(partial.checklist.find(i => i.id === "holotype").status, "partial");
    assert.equal(partial.checklist.find(i => i.id === "extype").status, "partial");
    assert.equal(partial.checklist.find(i => i.id === "genbank").status, "partial");
    assert.equal(partial.checklist.find(i => i.id === "mycobank").status, "missing");
    assert.equal(partial.missing.length, 5);

    // 3. 90% without MycoBank -> high score ("avancado") but NOT readyForPublication (ICN requires MB#)
    const noMb = evaluateTaxonReadiness(
      {
        delimitation: { asap: true, mptp: true, bgmyc: true, morfologia: true, ecologia: true },
        morphMeasurements: [
          { structure: "Ascos", n: 30 },
          { structure: "Ascósporos", n: 50 },
        ],
        holotype: "INPA 290300",
        genbank: "PP200001–PP200005",
      },
      [],
      [{ id: "cu-ok", validation: "confirmado", inpaCode: "INPA-Fungos 410" }],
    );
    assert.equal(noMb.score, 90);
    assert.equal(noMb.stage, "avancado");
    assert.equal(noMb.readyForPublication, false);
    assert.equal(noMb.missing.length, 1);
    assert.match(noMb.missing[0], /MycoBank/);

    // 4. 100% ready (also verifies numeric bgmycPP > 0.5 & linked holotype/GenBank/culture inference)
    const full = evaluateTaxonReadiness(
      {
        delimitation: { asap: true, mptp: true, morfologia: true, ecologia: true },
        bgmycPP: 0.96,
        morphMeasurements: [
          { structure: "Peritécios", n: 25 },
          { structure: "Ascósporos", n: 50 },
        ],
        mycobank: "MB 851234",
      },
      [
        {
          id: "c-holo",
          code: "TAJ300",
          voucher: "INPA 290300",
          typeStatus: "Holótipo",
          genbank: "PP300001",
        },
      ],
      [
        {
          id: "cu-ex",
          phase: PHASE_DEPOSITED,
          validation: "confirmado",
          inpaCode: "INPA-Fungos 412",
        },
      ],
    );
    assert.equal(full.score, 100);
    assert.equal(full.stage, "pronto");
    assert.equal(full.readyForPublication, true);
    assert.equal(full.molecularCount, 3);
    assert.equal(full.concordanceCount, 5);
    assert.equal(full.morphology.complete, true);
    assert.deepEqual(full.checks, {
      hasHolotype: true,
      hasExType: true,
      hasGenbank: true,
      hasMycobank: true,
    });
    assert.deepEqual(full.missing, []);
    assert.ok(full.checklist.every(item => item.status === "done" && item.points === item.maxPoints));
  });
});

import test, { beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* Install lightweight in-memory localStorage BEFORE importing state.js / field-pdf.js. */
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

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const { seed, setState } = await import("../js/state.js");
const { buildFieldDossierData, sanitizeDossierFilename } = await import("../js/field-pdf.js");
const { FIELD_CHECKLIST_TEMPLATE } = await import("../data/expedition-playbooks.js");
const {
  DELIMITATION_METHODS,
  FOSSIL_CALIBRATIONS,
  MANUSCRIPT_TEMPLATES,
  OA_STRATEGIES,
} = await import("../data/checklist-helpers.js");

const checklistData = JSON.parse(
  readFileSync(path.join(ROOT_DIR, "data/hemiptera_ophiocordyceps.json"), "utf8"),
);

/* ================= FS & Static Module Helpers ================= */

function walkFiles(dir, predicate) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, predicate));
    } else if (!predicate || predicate(full)) {
      out.push(full);
    }
  }
  return out.sort();
}

function toPosixRel(absPath) {
  return "./" + path.relative(ROOT_DIR, absPath).split(path.sep).join("/");
}

function parseSwPrecache(swSource) {
  const cacheMatch = swSource.match(/const\s+CACHE\s*=\s*["']([^"']+)["']/);
  const shellMatch = swSource.match(/const\s+SHELL\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(cacheMatch, "sw.js must declare const CACHE = \"...\"");
  assert.ok(shellMatch, "sw.js must declare const SHELL = [...]");
  const entries = [...shellMatch[1].matchAll(/["']([^"']+)["']/g)].map(m => m[1]);
  return { cache: cacheMatch[1], shell: entries };
}

function stripJsComments(source) {
  // Remove block & line comments without stripping quoted URLs like "https://..."
  return source.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, quoted) => (quoted ? quoted : ""),
  );
}

function extractRelativeImports(source) {
  const clean = stripJsComments(source);
  const specs = new Set();
  const patterns = [
    /\b(?:import|export)\s+(?:[^"'`]*?\s+from\s+)?["'](\.[^"']+)["']/g,
    /\bimport\s*\(\s*["'](\.[^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) {
    for (const m of clean.matchAll(re)) {
      specs.add(m[1]);
    }
  }
  return [...specs];
}

/* ================= 1. SW Precache & Shell Markup Contracts ================= */

describe("Phase 3 & Approach D offline SW precache & shell contracts", () => {
  test("sw.js declares phd-tracker-v14 CACHE with 42+ SHELL entries, every SHELL entry exists on disk, and all js/, data/, styles.css & checklist JSON are precached", () => {
    const swSource = readFileSync(path.join(ROOT_DIR, "sw.js"), "utf8");
    const { cache, shell } = parseSwPrecache(swSource);

    assert.match(cache, /^phd-tracker-v\d+$/);
    assert.equal(cache, "phd-tracker-v14", `expected CACHE to be phd-tracker-v14, got ${cache}`);
    assert.ok(shell.length >= 42, `expected at least 42 SHELL entries, got ${shell.length}`);
    assert.equal(new Set(shell).size, shell.length, "SHELL must not contain duplicate entries");

    // 1. Every entry listed in SHELL must exist on disk
    const missingOnDisk = [];
    for (const entry of shell) {
      if (entry === "./") {
        assert.ok(existsSync(path.join(ROOT_DIR, "index.html")), "./ root must have index.html");
        continue;
      }
      assert.ok(entry.startsWith("./"), `SHELL entry must be relative ./ path: ${entry}`);
      const target = path.join(ROOT_DIR, entry.slice(2));
      if (!existsSync(target) || !statSync(target).isFile()) {
        missingOnDisk.push(entry);
      }
    }
    assert.deepEqual(missingOnDisk, [], `SHELL references missing file(s): ${missingOnDisk.join(", ")}`);

    // 2. Every .js file in js/ & data/, plus styles.css and data/hemiptera_ophiocordyceps.json, MUST be in SHELL
    const shellSet = new Set(shell);
    const requiredAssets = [
      "./index.html",
      "./styles.css",
      "./data/hemiptera_ophiocordyceps.json",
      "./data/academic-helpers.js",
      "./js/drawer.js",
      "./js/skiper.js",
      "./js/field-pdf.js",
      "./js/views/courses.js",
      "./js/views/taxonomy.js",
      ...walkFiles(path.join(ROOT_DIR, "js"), f => f.endsWith(".js")).map(toPosixRel),
      ...walkFiles(path.join(ROOT_DIR, "data"), f => f.endsWith(".js")).map(toPosixRel),
    ];

    const uncached = [...new Set(requiredAssets)].filter(asset => !shellSet.has(asset));
    assert.deepEqual(
      uncached,
      [],
      `Local runtime asset(s) missing from sw.js SHELL (breaks offline deploy): ${uncached.join(", ")}`,
    );
  });

  test("index.html declares the 6 Approach D rail pillars, all pillar views (#view-pesquisa preserving all 11 #manu-* IDs), and Skiper shell landmarks", () => {
    const html = readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");

    const navMatch = html.match(/<nav\s+class="rail-nav"\s+id="tabs"[^>]*>([\s\S]*?)<\/nav>/);
    assert.ok(navMatch, "index.html must contain <nav class=\"rail-nav\" id=\"tabs\">");
    const pillars = ["hoje", "academico", "acervo", "campo", "pesquisa", "recursos"];
    const navViews = [...navMatch[1].matchAll(/data-view="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(navViews, pillars);
    assert.equal(navViews.length, 6);

    for (const pillar of pillars) {
      const viewRe = new RegExp(`<section\\s+class="view(?:\\s+active)?"\\s+id="view-${pillar}">`);
      assert.ok(viewRe.test(html), `index.html must contain #view-${pillar} section`);
    }

    for (const id of [
      "dynamic-island-slot",
      "mobile-dock",
      "side-peek",
      "btn-cmdk",
    ]) {
      assert.ok(html.includes(`id="${id}"`), `index.html must contain Approach D shell landmark id="${id}"`);
    }

    const pesquisaMatch = html.match(/<section\s+class="view(?:\s+active)?"\s+id="view-pesquisa">([\s\S]*?)<\/section>/);
    assert.ok(pesquisaMatch, "index.html must contain #view-pesquisa section");
    const pesquisaHtml = pesquisaMatch[1];

    for (const id of [
      "manu-hint",
      "btn-imagej",
      "btn-load-ms",
      "btn-add-taxon",
      "btn-add-manu",
      "manu-seg",
      "manu-pane",
      "manu-fossils",
      "manu-cards",
      "manu-checklist",
      "manu-taxa",
    ]) {
      assert.ok(pesquisaHtml.includes(`id="${id}"`), `#view-pesquisa must contain id="${id}"`);
    }

    const subButtons = [...pesquisaHtml.matchAll(/data-sub="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(subButtons, ["manu", "checklist", "taxa"]);
  });
});

/* ================= 2. Static Import DAG Cycle Guard ================= */

describe("Static module import DAG across js/ and data/", () => {
  test("has 0 missing local import targets, 0 circular imports, and enforces Phase 3 + Approach D architectural boundaries", () => {
    const modules = [
      ...walkFiles(path.join(ROOT_DIR, "js"), f => f.endsWith(".js")),
      ...walkFiles(path.join(ROOT_DIR, "data"), f => f.endsWith(".js")),
    ];
    assert.ok(modules.length >= 28, `expected at least 28 js/+data/ modules, found ${modules.length}`);

    const graph = new Map();
    const missingTargets = [];

    for (const modPath of modules) {
      const source = readFileSync(modPath, "utf8");
      const relImports = extractRelativeImports(source);
      const deps = [];
      for (const spec of relImports) {
        const resolved = path.resolve(path.dirname(modPath), spec);
        if (!existsSync(resolved)) {
          missingTargets.push(`${toPosixRel(modPath)} -> ${spec}`);
        } else if (resolved.endsWith(".js")) {
          deps.push(resolved);
        }
      }
      graph.set(modPath, deps);
    }

    assert.deepEqual(
      missingTargets,
      [],
      `Broken relative import target(s): ${missingTargets.join("; ")}`,
    );

    // 3-color DFS cycle detection
    const stateMap = new Map(); // 0=unvisited, 1=visiting, 2=done
    const stack = [];
    const cycles = [];

    function dfs(node) {
      stateMap.set(node, 1);
      stack.push(node);
      for (const dep of graph.get(node) || []) {
        const st = stateMap.get(dep) || 0;
        if (st === 1) {
          const startIdx = stack.indexOf(dep);
          cycles.push([...stack.slice(startIdx), dep].map(toPosixRel).join(" -> "));
        } else if (st === 0) {
          dfs(dep);
        }
      }
      stack.pop();
      stateMap.set(node, 2);
    }

    for (const modPath of modules) {
      if ((stateMap.get(modPath) || 0) === 0) dfs(modPath);
    }

    assert.deepEqual(cycles, [], `Circular module import(s) detected: ${cycles.join(" | ")}`);

    // Architectural boundary checks: Phase 3 & Approach D primitive modules must remain strictly acyclic leaves
    const fieldPdfPath = path.join(ROOT_DIR, "js/field-pdf.js");
    assert.ok(graph.has(fieldPdfPath), "js/field-pdf.js must exist in module graph");
    const fieldPdfDeps = (graph.get(fieldPdfPath) || []).map(toPosixRel).sort();
    assert.deepEqual(fieldPdfDeps, [
      "./data/expedition-playbooks.js",
      "./js/geo.js",
      "./js/norm.js",
      "./js/state.js",
    ]);

    const taxonomyPath = path.join(ROOT_DIR, "js/views/taxonomy.js");
    assert.ok(graph.has(taxonomyPath), "js/views/taxonomy.js must exist in module graph");
    const taxonomyDeps = (graph.get(taxonomyPath) || []).map(toPosixRel).sort();
    const allowedTaxonomyDeps = new Set([
      "./data/checklist-helpers.js",
      "./js/config.js",
      "./js/export.js",
      "./js/norm.js",
      "./js/state.js",
      "./js/ui.js",
    ]);
    assert.deepEqual(
      taxonomyDeps.filter(d => !allowedTaxonomyDeps.has(d)),
      [],
      `js/views/taxonomy.js imported disallowed dependency: ${taxonomyDeps.join(", ")}`,
    );

    const iconsPath = path.join(ROOT_DIR, "js/icons.js");
    assert.ok(graph.has(iconsPath), "js/icons.js must exist in module graph");
    const iconsDeps = (graph.get(iconsPath) || []).map(toPosixRel).sort();
    assert.deepEqual(
      iconsDeps,
      [],
      `js/icons.js must have 0 imports, found: ${iconsDeps.join(", ")}`,
    );

    const drawerPath = path.join(ROOT_DIR, "js/drawer.js");
    assert.ok(graph.has(drawerPath), "js/drawer.js must exist in module graph");
    const drawerDeps = (graph.get(drawerPath) || []).map(toPosixRel).sort();
    assert.deepEqual(
      drawerDeps,
      ["./js/icons.js"],
      `js/drawer.js must import ONLY ./js/icons.js, found: ${drawerDeps.join(", ")}`,
    );

    const skiperPath = path.join(ROOT_DIR, "js/skiper.js");
    assert.ok(graph.has(skiperPath), "js/skiper.js must exist in module graph");
    const skiperDeps = (graph.get(skiperPath) || []).map(toPosixRel).sort();
    assert.deepEqual(
      skiperDeps.filter(d => d.startsWith("./js/views/")),
      [],
      `js/skiper.js must have zero views/* imports, found: ${skiperDeps.join(", ")}`,
    );
  });
});

/* ================= 3. buildFieldDossierData (js/field-pdf.js) ================= */

describe("Phase 3B Field Dossier data builder (js/field-pdf.js)", () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
    setState(seed(), { persist: true, snapshot: true });
  });

  test("builds complete structured dossier in 'trip' mode (header, DMS sites, linked + allBrazil permits, budget, actuals, 3-phase checklist)", () => {
    const st = seed();
    st.grants = [
      { id: "gr-villum", name: "Villum Fonden", agency: "Villum" },
    ];
    st.sites = [
      {
        id: "site-ducke",
        name: "Reserva Florestal Adolpho Ducke",
        stateCountry: "AM, Brasil",
        stage: "acesso_aberto",
        jurisdiction: "reserva_inpa",
        lat: -2.9288,
        lon: -59.9744,
        radius: 6,
        biogeog: "guiana_negro_trombetas",
        habitats: ["terra_firme", "baixio"],
        accessModes: ["carro"],
        travelTime: "45 min de Manaus",
        contacts: [{ name: "DISER INPA", role: "Curadoria", info: "diser@inpa.gov.br" }],
        wetMonths: [11, 12, 1, 2, 3, 4, 5, 6],
        blockedMonths: [9],
        accessNotes: "Trilhas da grade PPBio.",
        highValueNote: "Alta densidade de Auchenorrhyncha em baixios.",
      },
      {
        id: "site-jau",
        name: "Parque Nacional do Jaú",
        stateCountry: "AM, Brasil",
        stage: "licenca_pedida",
        jurisdiction: "uc_federal",
        lat: -1.9012,
        lon: -61.6054,
        radius: 15,
        biogeog: "negro_solimoes",
        habitats: ["terra_firme", "igapo"],
        accessModes: ["barco", "voadeira"],
        travelTime: "8 h de barco via Novo Airão",
      },
      {
        id: "site-other",
        name: "Sítio Não Vinculado",
        stateCountry: "PA, Brasil",
        jurisdiction: "uc_federal",
        lat: -1.73,
        lon: -51.45,
      },
    ];
    st.permits = [
      {
        id: "perm-ducke",
        title: "Autorização DISER Reserva Ducke",
        type: "inpa_diser",
        agency: "INPA / DISER",
        protocolNo: "DISER-2026/042",
        status: "aprovada",
        validFrom: "2026-01-01",
        validTo: "2026-12-31",
        reportDue: "2027-01-31",
        siteIds: ["site-ducke"],
      },
      {
        id: "perm-trip-direct",
        title: "Autorização de Embarcação Jaú",
        type: "sisbio",
        agency: "ICMBio",
        protocolNo: "ICMBIO-991",
        status: "solicitada",
        validFrom: "2026-07-01",
        validTo: "2026-08-31",
        tripIds: ["trip-am-1"],
      },
      {
        id: "perm-sisbio-br",
        title: "SISBIO Coleta e Transporte Nacional",
        type: "sisbio",
        agency: "ICMBio / SISBIO",
        protocolNo: "SISBIO-88123-4",
        status: "aprovada",
        validFrom: "2025-05-01",
        validTo: "2029-05-01",
        reportDue: "2027-05-01",
        allBrazil: true,
      },
      {
        id: "perm-other-site",
        title: "Licença Caxiuanã (não vinculada)",
        type: "sisbio",
        agency: "ICMBio",
        protocolNo: "CX-001",
        status: "aprovada",
        siteIds: ["site-other"],
      },
    ];

    const firstPreId = FIELD_CHECKLIST_TEMPLATE.find(i => i.phase === "pre").id;
    const firstCampoId = FIELD_CHECKLIST_TEMPLATE.find(i => i.phase === "campo").id;
    const firstPosId = FIELD_CHECKLIST_TEMPLATE.find(i => i.phase === "pos").id;

    st.trips = [
      {
        id: "trip-am-1",
        title: "Expedição Ducke + Jaú (Julho 2026)",
        type: "campo",
        status: "confirmada",
        start: "2026-07-10",
        end: "2026-07-17",
        teamSize: 3,
        grantId: "gr-villum",
        siteIds: ["site-ducke", "site-jau"],
        siteIdsManual: true,
        budgetItems: [
          {
            category: "barco_combustivel",
            item: "Voadeira + gasolina Novo Airão ↔ Jaú",
            qty: 2,
            unit: "diária",
            unitCost: 650,
            currency: "BRL",
            fundingSource: "gr-villum",
          },
          {
            category: "consumiveis",
            item: "Tubos CTAB + sílica gel",
            qty: 1,
            unit: "lote",
            unitCost: 100,
            currency: "USD",
            fundingSource: "gr-villum",
          },
        ],
        checklistDone: [firstPreId, firstCampoId, firstPosId, "ex-pre-1"],
        checklistExtra: [
          { id: "ex-pre-1", phase: "pre", text: "Testar bateria extra do GPS Garmin" },
          { id: "ex-campo-1", phase: "campo", text: "Cavucar solo 5–20 cm em busca de ninfas de Cicadidae" },
        ],
        notes: "Priorizar baixios e ninfas subterrâneas.",
      },
    ];
    st.expenses = [
      { id: "exp-1", tripId: "trip-am-1", amount: 500, currency: "BRL" },
      { id: "exp-2", tripId: "trip-am-1", amount: 50, currency: "USD" }, // 50 * 5.5 = 275 BRL
      { id: "exp-other", tripId: "other-trip", amount: 999, currency: "BRL" },
    ];
    setState(st, { persist: true, snapshot: true });

    const byId = buildFieldDossierData("trip-am-1", "trip", { todayISO: "2026-06-15", usdBrl: 5.5 });
    const byObj = buildFieldDossierData(st.trips[0], "trip", { todayISO: "2026-06-15", usdBrl: 5.5 });
    assert.deepEqual(byId, byObj);

    // Header
    assert.equal(byId.header.mode, "trip");
    assert.equal(byId.header.title, "Expedição Ducke + Jaú (Julho 2026)");
    assert.equal(byId.header.subtitle, "Dossiê de Campo — Ophiocordyceps em Hemiptera (INPA)");
    assert.equal(byId.header.generatedAt, "2026-06-15");
    assert.equal(byId.header.days, 8);
    assert.equal(byId.header.teamSize, 3);
    assert.equal(byId.header.status, "Confirmada");
    assert.match(byId.header.fundingSource, /Villum Fonden/);
    assert.ok(byId.header.seasonWarning.length > 0, "July field trip must trigger dry-season warning");
    assert.equal(byId.header.plannedTotalBRL, 1850); // 1300 BRL + 100*5.5 BRL
    assert.equal(byId.header.plannedTotalUSD, 336.36);
    assert.equal(byId.header.actualCount, 2);
    assert.equal(byId.header.actualTotalBRL, 775); // 500 + 50*5.5

    // Sites + DMS coordinates + playbooks
    assert.equal(byId.sites.length, 2);
    const ducke = byId.sites[0];
    assert.equal(ducke.name, "Reserva Florestal Adolpho Ducke");
    assert.equal(ducke.coordinates.hasCoords, true);
    assert.equal(ducke.coordinates.decimal, "-2.92880, -59.97440");
    assert.match(ducke.coordinates.dms, /2°55'.*S\s+59°58'.*W/);
    assert.equal(ducke.contacts.length, 1);
    assert.ok(ducke.playbook && ducke.playbook.id === "reserva_inpa");
    assert.ok(ducke.playbook.who && ducke.playbook.leadDays > 0 && ducke.playbook.nuances && ducke.playbook.postTripDuty);

    // Permits: linked site + linked trip + umbrella allBrazil, excluding unrelated site permit
    const permitIds = byId.permits.map(p => p.id);
    assert.ok(permitIds.includes("perm-ducke"), "must include site-linked permit");
    assert.ok(permitIds.includes("perm-trip-direct"), "must include trip-linked permit");
    assert.ok(permitIds.includes("perm-sisbio-br"), "must include umbrella allBrazil permit");
    assert.ok(!permitIds.includes("perm-other-site"), "must exclude permit from unlinked site");
    const sisbio = byId.permits.find(p => p.id === "perm-sisbio-br");
    assert.equal(sisbio.protocolNo, "SISBIO-88123-4");
    assert.equal(sisbio.allBrazil, true);
    assert.equal(sisbio.reportDue, "2027-05-01");
    assert.match(sisbio.validityWindow, /→/);

    // Budget rows & summary
    assert.equal(byId.budget.length, 2);
    assert.equal(byId.budget[0].totalBRL, 1300);
    assert.equal(byId.budget[1].currency, "USD");
    assert.equal(byId.budget[1].totalBRL, 550);
    assert.equal(byId.budgetSummary.totalBRL, 1850);
    assert.equal(byId.budgetSummary.perPersonDayBRL, 77.08); // 1850 / (8 * 3)
    assert.equal(byId.budgetSummary.diffBRL, 1075); // 1850 - 775

    // 3-phase checklist completion including custom checklistExtra items
    assert.deepEqual(Object.keys(byId.checklist), ["Pré-Campo", "Em Campo", "Pós-Campo"]);
    assert.equal(byId.checklistSummary.total, FIELD_CHECKLIST_TEMPLATE.length + 2);
    assert.equal(byId.checklistSummary.done, 4);
    const extraPre = byId.checklist["Pré-Campo"].find(i => i.id === "ex-pre-1");
    const extraCampo = byId.checklist["Em Campo"].find(i => i.id === "ex-campo-1");
    assert.equal(extraPre?.done, true);
    assert.equal(extraPre?.extra, true);
    assert.equal(extraCampo?.done, false);
    assert.equal(extraCampo?.extra, true);
  });

  test("builds 'site' mode dossier with rate-card estimate, DMS coords, and respects Brazil vs exterior umbrella permits", () => {
    const st = seed();
    st.sites = [
      {
        id: "site-zf2",
        name: "Estação Experimental de Silvicultura Tropical (ZF-2)",
        stateCountry: "AM, Brasil",
        jurisdiction: "reserva_inpa",
        lat: -2.5892,
        lon: -60.1153,
        rateCard: {
          defaultDays: 5,
          defaultTeam: 2,
          groundPerTrip: 400,
          foodPerPersonDay: 80,
          lodgingPerPersonDay: 60,
          consumablesPerTrip: 250,
        },
      },
      {
        id: "site-leticia",
        name: "Estação Biológica Leticia",
        stateCountry: "Amazonas, Colômbia",
        jurisdiction: "exterior",
        lat: -4.2153,
        lon: -69.9406,
      },
    ];
    st.permits = [
      {
        id: "perm-br-umbrella",
        title: "SisGen Acesso Nacional",
        agency: "CGEN / MMA",
        protocolNo: "A12BC34",
        status: "aprovada",
        allBrazil: true,
      },
      {
        id: "perm-colombia",
        title: "Permiso ANLA Colômbia",
        agency: "ANLA",
        protocolNo: "ANLA-2026-77",
        status: "em_preparo",
        siteIds: ["site-leticia"],
      },
    ];
    setState(st, { persist: true, snapshot: true });

    // Brazilian site with rateCard -> estimate budget + allBrazil permit included
    const zf2 = buildFieldDossierData("site-zf2", "site", { todayISO: "2026-06-15", usdBrl: 5.0 });
    assert.equal(zf2.header.mode, "site");
    assert.equal(zf2.header.title, "Estação Experimental de Silvicultura Tropical (ZF-2)");
    assert.equal(zf2.header.days, 5);
    assert.equal(zf2.header.teamSize, 2);
    assert.equal(zf2.header.plannedIsEstimate, true);
    assert.equal(zf2.sites.length, 1);
    assert.match(zf2.sites[0].coordinates.dms, /2°35'.*S\s+60°06'.*W/);
    assert.equal(zf2.budget.length, 5);
    assert.equal(zf2.header.plannedTotalBRL, 2123); // 400 + (80*2*5=800) + (60*2*4 nights=480) + 250 + 10% contingency (193)
    assert.equal(zf2.header.plannedTotalUSD, 424.6);
    assert.deepEqual(zf2.permits.map(p => p.id), ["perm-br-umbrella"]);
    assert.equal(zf2.checklistSummary.done, 0);
    assert.equal(zf2.checklistSummary.total, FIELD_CHECKLIST_TEMPLATE.length);

    // Exterior site -> excludes allBrazil umbrella permit, includes site-linked permit
    const leticia = buildFieldDossierData("site-leticia", "site", { todayISO: "2026-06-15", usdBrl: 5.0 });
    assert.deepEqual(leticia.permits.map(p => p.id), ["perm-colombia"]);
    assert.equal(leticia.header.plannedTotalBRL, 0);
  });

  test("sanitizeDossierFilename and missing-entity error handling work cleanly", () => {
    assert.equal(
      sanitizeDossierFilename("Expedição Reserva Ducke & Jaú — 2026!", "2026-06-15"),
      "dossie-campo-expedicao-reserva-ducke-jau-2026-2026-06-15.pdf",
    );
    assert.equal(
      sanitizeDossierFilename("   ", "2026-06-15"),
      "dossie-campo-expedicao-2026-06-15.pdf",
    );
    assert.throws(() => buildFieldDossierData("missing-trip", "trip"), /Expedição não encontrada/);
    assert.throws(() => buildFieldDossierData("missing-site", "site"), /Sítio não encontrado/);
    assert.throws(() => buildFieldDossierData(null, "trip"), /Expedição não encontrada/);
  });
});

/* ================= 4. Taxonomy, OA, Manuscript & Fossil Constants ================= */

describe("Phase 3 taxonomy, manuscript, OA & fossil domain constants consistency", () => {
  test("OA_STRATEGIES defines all 5 proposal open-access strategies with valid tone badges", () => {
    assert.equal(OA_STRATEGIES.length, 5);
    assert.deepEqual(
      OA_STRATEGIES.map(o => o.id),
      ["capes_padict", "lmic_waiver", "diamond_oa", "apc_grant", "hybrid"],
    );
    const validTones = new Set(["b-good", "b-blue", "b-warn", "b-ser", "b-crit"]);
    for (const oa of OA_STRATEGIES) {
      assert.ok(oa.label && oa.shortLabel && oa.costNote && oa.desc, `complete fields on ${oa.id}`);
      assert.ok(validTones.has(oa.tone), `valid badge tone on ${oa.id}: ${oa.tone}`);
    }
  });

  test("MANUSCRIPT_TEMPLATES defines MS 1–3 with cross-referenced OA strategies and unique readiness criteria", () => {
    const validOaIds = new Set(OA_STRATEGIES.map(o => o.id));
    assert.equal(MANUSCRIPT_TEMPLATES.length, 3);
    assert.deepEqual(MANUSCRIPT_TEMPLATES.map(m => m.id), ["ms1", "ms2", "ms3"]);
    assert.deepEqual(MANUSCRIPT_TEMPLATES.map(m => m.number), [1, 2, 3]);

    const seenCriteria = new Set();
    for (const ms of MANUSCRIPT_TEMPLATES) {
      assert.ok(ms.title && ms.shortTitle && ms.period && ms.journals && ms.scope);
      assert.ok(Array.isArray(ms.quarters) && ms.quarters.length >= 4);
      assert.ok(Array.isArray(ms.objectives) && ms.objectives.length >= 1);
      assert.ok(Array.isArray(ms.hypotheses) && ms.hypotheses.length >= 1);
      assert.ok(validOaIds.has(ms.defaultOaStrategy), `valid defaultOaStrategy on ${ms.id}`);

      assert.ok(Array.isArray(ms.targetJournals) && ms.targetJournals.length >= 3);
      for (const j of ms.targetJournals) {
        assert.ok(j.name && j.oaNote, `journal metadata on ${ms.id}`);
        assert.ok(validOaIds.has(j.oaStrategy), `valid journal oaStrategy ${j.oaStrategy} on ${ms.id}/${j.name}`);
      }

      assert.ok(Array.isArray(ms.readinessCriteria) && ms.readinessCriteria.length >= 4);
      for (const rc of ms.readinessCriteria) {
        assert.ok(rc.id && rc.label);
        assert.ok(!seenCriteria.has(rc.id), `unique criterion id across MS 1-3: ${rc.id}`);
        seenCriteria.add(rc.id);
      }
    }
  });

  test("FOSSIL_CALIBRATIONS defines the 2 mandatory in-group calibrations and valid checklist references", () => {
    const checklistIds = new Set(checklistData.map(s => s.id));
    assert.equal(FOSSIL_CALIBRATIONS.length, 2);
    assert.deepEqual(
      FOSSIL_CALIBRATIONS.map(f => f.id),
      ["paleoophiocordyceps_ironomyiae", "eocene_ant_death_grip"],
    );
    assert.equal(FOSSIL_CALIBRATIONS[0].ageMa, 98.79);
    assert.equal(FOSSIL_CALIBRATIONS[1].ageMa, 47);

    for (const fc of FOSSIL_CALIBRATIONS) {
      assert.ok(fc.fossil && fc.label && fc.ageText && fc.clade && fc.placement && fc.reference && fc.notes);
      assert.ok(Array.isArray(fc.targetTaxa) && fc.targetTaxa.length >= 2);
      assert.ok(Array.isArray(fc.requiredChecklistIds));
      for (const cid of fc.requiredChecklistIds) {
        assert.ok(checklistIds.has(cid), `fossil calibration ${fc.id} references valid checklist species: ${cid}`);
      }
    }
    assert.ok(FOSSIL_CALIBRATIONS[0].requiredChecklistIds.includes("o-sobolifera"));
  });

  test("DELIMITATION_METHODS defines all 5 integrative delimitation lines (3 molecular + 1 fenotipica + 1 ecologica)", () => {
    assert.equal(DELIMITATION_METHODS.length, 5);
    assert.deepEqual(
      DELIMITATION_METHODS.map(m => m.id),
      ["asap", "mptp", "bgmyc", "morfologia", "ecologia"],
    );
    const byCat = { molecular: 0, fenotipica: 0, ecologica: 0 };
    for (const m of DELIMITATION_METHODS) {
      assert.ok(m.label && m.shortLabel && m.desc, `complete fields on ${m.id}`);
      assert.ok(m.category in byCat, `valid category on ${m.id}: ${m.category}`);
      byCat[m.category]++;
    }
    assert.deepEqual(byCat, { molecular: 3, fenotipica: 1, ecologica: 1 });
  });
});

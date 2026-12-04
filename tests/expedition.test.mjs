import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ACCESS_MODES,
  BIOGEOG_INTERFLUVES,
  BUDGET_CATEGORIES,
  buildBudgetFromRateCard,
  calcLeadDeadline,
  CHECKLIST_PHASES,
  evaluateSiteMonth,
  FIELD_CHECKLIST_TEMPLATE,
  HABITATS,
  JURISDICTIONS,
  PERMIT_PLAYBOOKS,
  PROPOSAL_BUCKETS,
  scoreCandidateSite,
  SITE_STAGES,
  STARTER_HERBARIA,
  STARTER_PERMITS,
  STARTER_SITES,
  USD_BRL_DEFAULT,
} from "../data/expedition-playbooks.js";

const amazoniaGeo = JSON.parse(
  readFileSync(new URL("../mapa/amazonia.json", import.meta.url), "utf8"),
);

/* Ray-casting point-in-polygon matching js/geo.js against mapa/amazonia.json limite features. */
function pointInAmazonia(lon, lat, geo = amazoniaGeo) {
  let inside = false;
  for (const feat of geo.limite.features) {
    const polys = feat.geometry.type === "Polygon"
      ? [feat.geometry.coordinates]
      : feat.geometry.coordinates;
    for (const poly of polys) {
      for (const ring of poly) {
        if (ring.length < 3) continue;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const xi = ring[i][0], yi = ring[i][1];
          const xj = ring[j][0], yj = ring[j][1];
          if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
            inside = !inside;
          }
        }
      }
    }
  }
  return inside;
}

describe("Static domain data integrity", () => {
  test("SITE_STAGES defines all 6 lifecycle stages with candidato.countsAsPlanned === false", () => {
    const ids = SITE_STAGES.map(s => s.id);
    assert.deepEqual(ids, [
      "candidato",
      "mapeando",
      "licenca_pedida",
      "acesso_aberto",
      "agendada",
      "amostrada",
    ]);
    const byId = Object.fromEntries(SITE_STAGES.map(s => [s.id, s]));
    assert.equal(byId.candidato.countsAsPlanned, false);
    assert.equal(byId.mapeando.countsAsPlanned, false);
    assert.equal(byId.amostrada.countsAsPlanned, false);
    assert.equal(byId.licenca_pedida.countsAsPlanned, true);
    assert.equal(byId.acesso_aberto.countsAsPlanned, true);
    assert.equal(byId.agendada.countsAsPlanned, true);
    SITE_STAGES.forEach(s => {
      assert.match(s.color, /^#[0-9a-f]{6}$/i);
      assert.ok(s.label && s.desc);
    });
  });

  test("PROPOSAL_BUCKETS sums to exactly US$ 41,000 with consistent BRL references", () => {
    const totalUsd = PROPOSAL_BUCKETS.reduce((sum, b) => sum + b.usd, 0);
    assert.equal(totalUsd, 41000);
    PROPOSAL_BUCKETS.forEach(b => {
      assert.ok(b.id && b.label && b.desc);
      assert.equal(b.brlRef, Math.round(b.usd * USD_BRL_DEFAULT));
    });
  });

  test("all 8 PERMIT_PLAYBOOKS exist and expose required fields and valid URLs", () => {
    const expectedKeys = [
      "reserva_inpa",
      "pdbff",
      "uc_estadual_am",
      "uc_federal",
      "terra_indigena",
      "exterior",
      "remessa_exterior",
      "herbario",
    ];
    assert.deepEqual(Object.keys(PERMIT_PLAYBOOKS), expectedKeys);
    assert.equal(JURISDICTIONS.length, 8);

    for (const key of expectedKeys) {
      const p = PERMIT_PLAYBOOKS[key];
      assert.equal(p.id, key);
      assert.equal(typeof p.label, "string");
      assert.ok(p.label.length > 0);
      assert.equal(typeof p.summary, "string");
      assert.ok(p.summary.length > 20);
      assert.ok(Number.isInteger(p.leadDays) && p.leadDays > 0, `${key}.leadDays must be > 0`);
      assert.equal(typeof p.who, "string");
      assert.ok(p.who.length > 0);
      assert.ok(Array.isArray(p.portals) && p.portals.length >= 1, `${key}.portals required`);
      p.portals.forEach(pt => {
        assert.ok(pt.name);
        assert.match(pt.url, /^https:\/\//);
      });
      assert.ok(Array.isArray(p.requiredDocs) && p.requiredDocs.length >= 3, `${key}.requiredDocs required`);
      assert.ok(Array.isArray(p.steps) && p.steps.length >= 4, `${key}.steps required`);
      assert.equal(typeof p.nuances, "string");
      assert.ok(p.nuances.length > 20);
      assert.equal(typeof p.postTripDuty, "string");
      assert.ok(p.postTripDuty.length > 20);
    }
  });

  test("FIELD_CHECKLIST_TEMPLATE covers all 3 phases (pre, campo, pos) with unique IDs", () => {
    assert.deepEqual(CHECKLIST_PHASES.map(p => p.id), ["pre", "campo", "pos"]);
    const byPhase = { pre: 0, campo: 0, pos: 0 };
    const seenIds = new Set();
    for (const item of FIELD_CHECKLIST_TEMPLATE) {
      assert.ok(item.id && !seenIds.has(item.id), `duplicate checklist id: ${item.id}`);
      seenIds.add(item.id);
      assert.ok(item.phase in byPhase, `unknown phase: ${item.phase}`);
      byPhase[item.phase]++;
      assert.ok(item.tag && item.text);
    }
    assert.ok(byPhase.pre >= 5, "pre phase must have items");
    assert.ok(byPhase.campo >= 5, "campo phase must have items");
    assert.ok(byPhase.pos >= 5, "pos phase must have items");
  });

  test("all 16 STARTER_SITES fall inside mapa/amazonia.json biome polygon and reference valid enums", () => {
    // Sanity-check polygon helper rejects points clearly outside the Amazon biome
    assert.equal(pointInAmazonia(12.5766, 55.6872), false, "Copenhagen must be outside Amazonia");
    assert.equal(pointInAmazonia(-48.5194, -27.6009), false, "Florianópolis must be outside Amazonia");

    assert.equal(STARTER_SITES.length, 16);
    const validStages = new Set(SITE_STAGES.map(s => s.id));
    const validJuris = new Set(Object.keys(PERMIT_PLAYBOOKS));
    const validBiogeog = new Set(BIOGEOG_INTERFLUVES.map(b => b.id));
    const validHabitats = new Set(HABITATS.map(h => h.id));
    const validModes = new Set(ACCESS_MODES.map(m => m.id));
    const seenKeys = new Set();

    for (const site of STARTER_SITES) {
      assert.ok(site.templateKey && !seenKeys.has(site.templateKey));
      seenKeys.add(site.templateKey);
      assert.ok(
        pointInAmazonia(site.lon, site.lat),
        `Starter site "${site.name}" (${site.lat}, ${site.lon}) must lie inside mapa/amazonia.json`,
      );
      assert.ok(validStages.has(site.stage), `invalid stage on ${site.templateKey}`);
      assert.ok(validJuris.has(site.jurisdiction), `invalid jurisdiction on ${site.templateKey}`);
      assert.ok(validBiogeog.has(site.biogeog), `invalid biogeog on ${site.templateKey}`);
      assert.ok(Array.isArray(site.habitats) && site.habitats.length > 0);
      site.habitats.forEach(h => assert.ok(validHabitats.has(h), `invalid habitat ${h} on ${site.templateKey}`));
      site.accessModes.forEach(m => assert.ok(validModes.has(m), `invalid accessMode ${m} on ${site.templateKey}`));
      assert.ok(site.rateCard && typeof site.rateCard === "object");
    }
  });

  test("STARTER_HERBARIA includes FLOR, IAN, K, C, CBS with valid buckets and cost sums", () => {
    assert.deepEqual(STARTER_HERBARIA.map(h => h.code), ["FLOR", "IAN", "K", "C", "CBS"]);
    const nacUsd = STARTER_HERBARIA.filter(h => h.bucket === "herbario_nac").reduce((s, h) => s + h.estCostUsd, 0);
    const intUsd = STARTER_HERBARIA.filter(h => h.bucket === "herbario_int").reduce((s, h) => s + h.estCostUsd, 0);
    assert.equal(nacUsd, 2000);
    assert.equal(intUsd, 5000);
    STARTER_HERBARIA.forEach(h => {
      assert.equal(h.jurisdiction, "herbario");
      assert.match(h.portalUrl, /^https:\/\//);
      assert.ok(Number.isFinite(h.lat) && Number.isFinite(h.lon));
    });
  });

  test("STARTER_PERMITS has valid templates, jurisdictions, and siteTemplateKeys references", () => {
    assert.equal(STARTER_PERMITS.length, 5);
    const siteKeys = new Set(STARTER_SITES.map(s => s.templateKey));
    const jurisKeys = new Set(Object.keys(PERMIT_PLAYBOOKS));
    const seenKeys = new Set();

    for (const p of STARTER_PERMITS) {
      assert.ok(p.templateKey && !seenKeys.has(p.templateKey));
      seenKeys.add(p.templateKey);
      assert.ok(jurisKeys.has(p.jurisdiction));
      assert.ok(Number.isInteger(p.leadDays) && p.leadDays > 0);
      assert.ok(Array.isArray(p.steps) && p.steps.length >= 4);
      p.siteTemplateKeys.forEach(k => assert.ok(siteKeys.has(k), `unknown siteTemplateKey ${k}`));
    }
    assert.ok(STARTER_PERMITS.some(p => p.type === "sisbio" && p.allBrazil === true));
    assert.ok(STARTER_PERMITS.some(p => p.type === "sisgen_remessa"));
    assert.ok(STARTER_PERMITS.some(p => p.siteTemplateKeys.includes("alto_rio_negro")));
  });
});

describe("Pure expedition calculation helpers", () => {
  test("calcLeadDeadline computes UTC-safe deadlines and normal/urgent/overdue/invalid flags", () => {
    // Normal (> 14 days remaining)
    const normal = calcLeadDeadline("2026-06-01", 65, "2026-02-01");
    assert.equal(normal.deadlineISO, "2026-03-28");
    assert.equal(normal.daysRemaining, 55);
    assert.equal(normal.urgent, false);
    assert.equal(normal.overdue, false);

    // Urgent (0..14 days remaining, inclusive boundaries)
    const urgent14 = calcLeadDeadline("2026-04-30", 30, "2026-03-17");
    assert.equal(urgent14.deadlineISO, "2026-03-31");
    assert.equal(urgent14.daysRemaining, 14);
    assert.equal(urgent14.urgent, true);
    assert.equal(urgent14.overdue, false);

    const urgent0 = calcLeadDeadline("2026-04-30", 30, "2026-03-31");
    assert.equal(urgent0.daysRemaining, 0);
    assert.equal(urgent0.urgent, true);
    assert.equal(urgent0.overdue, false);

    // Overdue (< 0 days remaining)
    const overdue = calcLeadDeadline("2026-04-30", 30, "2026-04-05");
    assert.equal(overdue.deadlineISO, "2026-03-31");
    assert.equal(overdue.daysRemaining, -5);
    assert.equal(overdue.urgent, false);
    assert.equal(overdue.overdue, true);

    // YYYY-MM defaults to day 01 cleanly
    const ym = calcLeadDeadline("2026-05", 30, "2026-03-01");
    assert.equal(ym.deadlineISO, "2026-04-01");
    assert.equal(ym.daysRemaining, 31);

    // Invalid inputs
    for (const bad of ["", null, undefined, "not-a-date", "2026-02-30", "2026-13-01"]) {
      assert.deepEqual(calcLeadDeadline(bad, 30, "2026-03-01"), {
        deadlineISO: "",
        daysRemaining: null,
        urgent: false,
        overdue: false,
      });
    }
  });

  test("buildBudgetFromRateCard itemizes costs, nights vs all-days lodging, and contingency accurately", () => {
    assert.deepEqual(buildBudgetFromRateCard(null, 3, 2), []);

    const validCategories = new Set(BUDGET_CATEGORIES.map(c => c.id));

    // Ducke 4 days, 2 people (nights = 3):
    // groundPerTrip: 70
    // guide: 4 * 200 = 800
    // food: 4 * 2 * 60 = 480
    // lodging: 3 * 2 * 30 = 180
    // consumables: 4 * 40 = 160
    // subtotal = 1690, contingency 10% = 169 -> total = 1859
    const ducke = STARTER_SITES.find(s => s.templateKey === "ducke");
    const duckeItems = buildBudgetFromRateCard(ducke.rateCard, 4, 2, "fapeam");
    const duckeTotal = duckeItems.reduce((s, it) => s + it.plannedBrl, 0);
    assert.equal(duckeTotal, 1859);
    assert.ok(duckeItems.every(it => validCategories.has(it.category)));
    assert.ok(duckeItems.every(it => it.grantId === "fapeam" && it.bucket === "campo"));

    // Day trip (1 day -> 0 nights -> no lodging line emitted)
    const dayTrip = buildBudgetFromRateCard(ducke.rateCard, 1, 2, "bolso_proprio");
    assert.equal(dayTrip.some(it => it.unit === "pessoa·noite"), false);

    // PDBFF has lodgingPerDayAllDays: true -> 4 days * 2 people = 8 units (not 3 * 2 = 6)
    const pdbff = STARTER_SITES.find(s => s.templateKey === "pdbff");
    const pdbffItems = buildBudgetFromRateCard(pdbff.rateCard, 4, 2, "fapeam");
    const pdbffLodge = pdbffItems.find(it => it.unit === "pessoa·noite");
    assert.equal(pdbffLodge.qty, 8);
    assert.equal(pdbffLodge.plannedBrl, 8 * 140);

    // Alto Rio Negro 10 days, 2 people:
    // air: 2*2200=4400, boat: 10*550=5500, guide: 10*220=2200,
    // food: 10*2*90=1800, lodging: 9*2*80=1440, consTrip: 250, consDay: 10*55=550
    // subtotal = 16140, contingency 15% = 2421 -> total = 18561
    const arn = STARTER_SITES.find(s => s.templateKey === "alto_rio_negro");
    const arnItems = buildBudgetFromRateCard(arn.rateCard, 10, 2, "tsiino_hiwiida");
    assert.equal(arnItems.reduce((s, it) => s + it.plannedBrl, 0), 18561);
  });

  test("scoreCandidateSite stays within 0–100 bounds and ranks high-gap targets above already-sampled core sites", () => {
    const ducke = STARTER_SITES.find(s => s.templateKey === "ducke");
    const araracuara = STARTER_SITES.find(s => s.templateKey === "araracuara_leticia");
    const ctx = {
      sampledPoints: [[ducke.lat, ducke.lon]],
      sampledInterfluves: ["guiana"],
      sampledHabitats: ["terra_firme", "baixio_igarape", "borda_fragmento"],
      activeGrantIds: ["villum", "tsiino_hiwiida"],
    };

    for (const site of STARTER_SITES) {
      const res = scoreCandidateSite(site, ctx);
      assert.ok(res.total >= 0 && res.total <= 100, `${site.templateKey} score out of bounds: ${res.total}`);
      const axisSum = Object.values(res.breakdown).reduce((sum, ax) => {
        assert.ok(ax.score >= 0 && ax.score <= ax.max, `axis score out of bounds on ${site.templateKey}`);
        assert.ok(typeof ax.reason === "string" && ax.reason.length > 0);
        return sum + ax.score;
      }, 0);
      assert.equal(res.total, axisSum);
    }

    const scoreDucke = scoreCandidateSite(ducke, ctx);
    const scoreArara = scoreCandidateSite(araracuara, ctx);
    assert.ok(
      scoreArara.total > scoreDucke.total + 40,
      `Expected Araracuara (${scoreArara.total}) to rank far above sampled Ducke (${scoreDucke.total})`,
    );
    assert.equal(scoreDucke.breakdown.spatial.score, 0);
    assert.equal(scoreDucke.breakdown.interfluve.score, 0);
    assert.equal(scoreArara.breakdown.spatial.score, 30);
    assert.equal(scoreArara.breakdown.interfluve.score, 20);
    assert.equal(scoreArara.breakdown.scientific.score, 15);

    // Extreme minimal and maximal synthetic sites stay strictly within [0, 100]
    const minScore = scoreCandidateSite(
      { lat: -2.958, lon: -59.932, biogeog: "fora_amazonia", habitats: [], jurisdiction: "exterior" },
      { dGapKm: 0, activeGrantIds: [], estCostBrl: 50000 },
    );
    assert.ok(minScore.total >= 0 && minScore.total <= 100);

    const maxScore = scoreCandidateSite(
      {
        biogeog: "napo",
        habitats: ["campinarana", "varzea"],
        scientificTarget: true,
        funded: true,
        stage: "acesso_aberto",
      },
      { dGapKm: 900, sampledInterfluves: [], sampledHabitats: [] },
    );
    assert.equal(maxScore.total, 100);
  });

  test("evaluateSiteMonth covers go, pedir, parcial, and bloqueado across busy, blocked, seasonality, and permit rules", () => {
    const ducke = STARTER_SITES.find(s => s.templateKey === "ducke");
    const br319 = STARTER_SITES.find(s => s.templateKey === "pes_matupiri_br319");
    const araracuara = STARTER_SITES.find(s => s.templateKey === "araracuara_leticia");

    const approvedDiser = {
      id: "p-diser",
      type: "inpa_diser",
      status: "aprovada",
      siteTemplateKeys: ["ducke"],
      validFrom: "2026-01-01",
      validTo: "2026-12-31",
      leadDays: 30,
    };
    const approvedSisbio = {
      id: "p-sisbio",
      type: "sisbio",
      status: "aprovada",
      allBrazil: true,
      validFrom: "2026-01-01",
      validTo: "2026-12-31",
      leadDays: 65,
    };
    const unstartedSisbio = {
      ...approvedSisbio,
      status: "nao_iniciada",
      validFrom: "",
      validTo: "",
    };
    const requestedDiser = {
      ...approvedDiser,
      status: "solicitada",
      validFrom: "",
      validTo: "",
    };

    // 1. "go": wet month + local & umbrella permits valid + not busy
    const goRes = evaluateSiteMonth(ducke, 2026, 3, [approvedDiser, approvedSisbio], null, "2026-01-10");
    assert.equal(goRes.code, "go");

    // 2. "parcial" (dry season): valid permits, outside wetMonths (Aug)
    const dryRes = evaluateSiteMonth(ducke, 2026, 8, [approvedDiser, approvedSisbio], null, "2026-01-10");
    assert.equal(dryRes.code, "parcial");
    assert.match(dryRes.label, /seca/i);

    // 3. "pedir": wet month, permit not yet approved, still within lead window
    const pedirRes = evaluateSiteMonth(ducke, 2026, 5, [unstartedSisbio], null, "2026-01-10");
    assert.equal(pedirRes.code, "pedir");
    assert.equal(pedirRes.deadlineISO, "2026-02-25"); // 2026-05-01 - 65d (SISBIO governs over 30d DISER)

    // 4. Umbrella SISBIO gating even when local DISER is approved
    const umbrellaGate = evaluateSiteMonth(ducke, 2026, 5, [approvedDiser, unstartedSisbio], null, "2026-01-10");
    assert.equal(umbrellaGate.code, "pedir");
    assert.match(umbrellaGate.detail, /SISBIO/);

    // 5. "bloqueado" — busy academic month takes top precedence (even with approved permits)
    const busyRes = evaluateSiteMonth(
      ducke,
      2026,
      3,
      [approvedDiser, approvedSisbio],
      { "2026-03": "Qualificação" },
      "2026-01-10",
    );
    assert.equal(busyRes.code, "bloqueado");
    assert.match(busyRes.detail, /Qualificação/);

    // 6. "bloqueado" — hydrological/mud blocked month (BR-319 blocked in Feb-Apr)
    const mudRes = evaluateSiteMonth(br319, 2026, 3, [approvedSisbio], null, "2026-01-01");
    assert.equal(mudRes.code, "bloqueado");

    // 7. "bloqueado" — lead deadline already overdue and permit not requested
    const overdueRes = evaluateSiteMonth(ducke, 2026, 3, [], null, "2026-02-15");
    assert.equal(overdueRes.code, "bloqueado");
    assert.equal(overdueRes.deadlineISO, "2026-01-30");

    // 8. "parcial" — deadline passed, BUT permit is already requested (awaiting approval)
    const awaitingRes = evaluateSiteMonth(ducke, 2026, 3, [requestedDiser, approvedSisbio], null, "2026-02-15");
    assert.equal(awaitingRes.code, "parcial");
    assert.match(awaitingRes.label, /Aguardando/i);

    // 9. Exterior site ignores Brazilian umbrella SISBIO and uses 120-day exterior lead time
    const extRes = evaluateSiteMonth(araracuara, 2026, 6, [unstartedSisbio], null, "2026-01-10");
    assert.equal(extRes.code, "pedir");
    assert.equal(extRes.deadlineISO, "2026-02-01"); // 2026-06-01 - 120d
    assert.doesNotMatch(extRes.detail, /SISBIO/);

    // 10. Invalid month/year returns bloqueado
    assert.equal(evaluateSiteMonth(ducke, 2026, 13, [], null, "2026-01-01").code, "bloqueado");
  });
});

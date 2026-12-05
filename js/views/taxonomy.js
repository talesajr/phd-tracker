/* ================= aba manuscritos -> sub-abas: Checklist Global (40 spp.), Táxons & Delimitação e ImageJ2 ================= */
import {
  BIOGEOBEARS_REALMS,
  DELIMITATION_METHODS,
  LIFESTYLES,
  evaluateTaxonReadiness,
  parseImageJCSV,
  summarizeChecklist,
} from "../../data/checklist-helpers.js";
import { LOCI } from "../config.js";
import { abrirMaterial } from "../export.js";
import {
  ehHemiptera,
  esc,
  grupoCurto,
  italico,
  normBusca,
  normTxt,
  uid,
} from "../norm.js";
import {
  collectionById,
  culturesForCollection,
  save,
  state,
} from "../state.js";
import {
  $,
  closeDrawer,
  icon,
  markDirty,
  openDrawer,
  openModal,
  renderDirty,
  toast,
  updateDrawer,
} from "../ui.js";

const CHECKLIST_URL = "./data/hemiptera_ophiocordyceps.json";
const FOCAL_HERBARIA = ["K", "C", "CBS", "FLOR", "IAN"];
const LOCUS_KEYS = LOCI.map(([k]) => k);

export const TAXON_STATUSES = [
  "sp. nov. candidata",
  "em descrição",
  "espécie conhecida",
  "complexo",
];

export const MORPH_STRUCTURES = [
  { key: "perithecia", label: "Peritécios", en: "Perithecia" },
  { key: "asci", label: "Ascos", en: "Asci" },
  { key: "ascospores", label: "Ascósporos", en: "Ascospores" },
  { key: "phialides", label: "Fiálides", en: "Phialides" },
  { key: "conidia", label: "Conídios", en: "Conidia" },
];

const CHECKLIST_FILTER_DEFS = [
  ["todas", "Todas"],
  ["neotropico", "Neotrópico"],
  ["subterraneo", "Subterrâneas"],
  ["superficie", "Superfície"],
  ["yls_simbionte", "YLS/Simbionte"],
  ["com_coleta", "Com coleta minha"],
  ["sem_genbank", "Sem GenBank"],
  ["tipo_examinado", "Tipo examinado"],
];

const LIFESTYLE_BY_ID = Object.fromEntries(LIFESTYLES.map(l => [l.id, l]));
const REALM_BY_CODE = Object.fromEntries(BIOGEOBEARS_REALMS.map(r => [r.code, r]));
const ANY_TYPE_RE = /(hol[oó]tip|is[oó]tip|par[aá]tip|ep[ií]tip|lect[oó]tip|ne[oó]tip|s[ií]ntip|type)/i;

let checklistCache = null;
let checklistLoadPromise = null;
let checklistLoadError = null;

let ckFilter = "todas";
let ckRealm = null; // null | "NEO" | "NEA" | "PAL" | "AFR" | "ORI" | "AUS"
let ckQuery = "";
let ckRenderToken = 0;

const boundChecklistContainers = new WeakSet();
const boundTaxaContainers = new WeakSet();

/* ================= carregamento preguiçoso do Checklist Global ================= */

export async function loadChecklistData(forceRetry = false) {
  if (checklistCache && !forceRetry) return checklistCache;
  if (checklistLoadPromise && !forceRetry) return checklistLoadPromise;
  if (typeof fetch !== "function") {
    checklistLoadError = new Error("Fetch indisponível neste ambiente.");
    return null;
  }
  checklistLoadError = null;
  checklistLoadPromise = fetch(CHECKLIST_URL)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(data => {
      if (!Array.isArray(data)) throw new Error("Formato inválido do checklist JSON.");
      checklistCache = data;
      checklistLoadError = null;
      return checklistCache;
    })
    .catch(err => {
      checklistLoadError = err;
      checklistLoadPromise = null;
      return null;
    });
  return checklistLoadPromise;
}

/* ================= adaptadores puros (checklistMeta & taxa) ================= */

function checklistMetaForSpecies(spId) {
  return (state.checklistMeta || []).find(
    m => m && (m.id === spId || m.speciesId === spId || m.checklistId === spId),
  ) || null;
}

function adaptChecklistMetaEntry(meta) {
  if (!meta || typeof meta !== "object") return null;
  const out = { ...meta };
  const gb5 = meta.genbank5Loci;
  if (gb5 === true || gb5 === "sim" || gb5 === "completo") {
    out.hasGenbank = true;
    if (!out.loci) out.loci = [...LOCUS_KEYS];
  } else if (gb5 === "parcial" || (typeof gb5 === "string" && gb5.trim() && gb5 !== "nao" && gb5 !== "não")) {
    out.hasGenbank = true;
  }
  if (meta.publicGenome === true || meta.publicGenome === "sim") {
    out.hasGenome = true;
  } else if (typeof meta.publicGenome === "string" && meta.publicGenome.trim() && meta.publicGenome !== "nao" && meta.publicGenome !== "não") {
    out.hasGenome = true;
    if (!out.genomeAccession) out.genomeAccession = meta.publicGenome.trim();
  }
  return out;
}

function adaptChecklistMetaList(metaList = state.checklistMeta) {
  return (Array.isArray(metaList) ? metaList : [])
    .map(adaptChecklistMetaEntry)
    .filter(Boolean);
}

function hasFullFiveLociForSpecies(meta, match) {
  const adapted = adaptChecklistMetaEntry(meta);
  const metaLociArr = Array.isArray(adapted?.loci) ? adapted.loci.map(x => normTxt(x)) : [];
  let covered = 0;
  for (const k of LOCUS_KEYS) {
    const inMeta = Boolean(adapted?.[k] || adapted?.loci?.[k] || metaLociArr.includes(k));
    const inLocal = Boolean(match?.collections?.some(c => normTxt(c?.[k]) === "sequenciado"));
    if (inMeta || inLocal) covered += 1;
  }
  return covered === LOCUS_KEYS.length;
}

function hasGenbankForSpecies(meta, match) {
  const adapted = adaptChecklistMetaEntry(meta);
  if (adapted?.hasGenbank === true) return true;
  if (adapted?.genbank && String(adapted.genbank).trim()) return true;
  if (Array.isArray(adapted?.loci) && adapted.loci.length > 0) return true;
  if (LOCUS_KEYS.some(k => Boolean(adapted?.[k]))) return true;
  if (match?.collections?.some(c =>
    String(c?.genbank || "").trim() || LOCUS_KEYS.some(k => normTxt(c?.[k]) === "sequenciado"),
  )) return true;
  if (match?.samples?.some(s => String(s?.genbank || "").trim())) return true;
  return false;
}

function hasGenomeForSpecies(meta, match) {
  const adapted = adaptChecklistMetaEntry(meta);
  if (adapted?.hasGenome === true) return true;
  if (adapted?.genomeAccession && String(adapted.genomeAccession).trim()) return true;
  if (adapted?.genome && String(adapted.genome).trim()) return true;
  const ready = new Set(["sequenciado", "montado", "busco ok", "funannotate", "genbank"]);
  return Boolean(match?.collections?.some(c => ready.has(normTxt(c?.genome))));
}

function hasTypeExaminedForSpecies(meta, match) {
  if (meta?.typeExamined === true || meta?.typeExamined === "sim") return true;
  return Boolean(match?.samples?.some(s => ANY_TYPE_RE.test(String(s?.typeStatus || ""))));
}

function parseNFromFormatted(text) {
  const m = String(text || "").match(/\bn\s*=\s*(\d+)/i);
  return m ? Number(m[1]) : 0;
}

export function normalizeMorphSummary(taxon) {
  const out = {};
  const raw = taxon?.morphSummary;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const st of MORPH_STRUCTURES) {
      const v = raw[st.key];
      if (!v) continue;
      if (typeof v === "string") {
        const formatted = v.trim();
        if (formatted) out[st.key] = { formatted, n: parseNFromFormatted(formatted) };
      } else if (typeof v === "object") {
        const formatted = String(v.formatted || v.text || v.summary || "").trim();
        const n = Number(v.n) || parseNFromFormatted(formatted);
        if (formatted || n > 0) out[st.key] = { formatted, n };
      }
    }
  }
  if (!Object.keys(out).length && Array.isArray(taxon?.morphMeasurements)) {
    for (const entry of taxon.morphMeasurements) {
      if (!entry || typeof entry !== "object") continue;
      const key = entry.structure || entry.key;
      if (!key) continue;
      const formatted = String(entry.formatted || "").trim();
      const n = Number(entry.n) || parseNFromFormatted(formatted);
      if (formatted || n > 0) out[key] = { formatted, n };
    }
  }
  return out;
}

export function normalizeTaxonForReadiness(taxon) {
  const t = taxon && typeof taxon === "object" ? taxon : {};
  const dObj = t.delimitation && typeof t.delimitation === "object" && !Array.isArray(t.delimitation)
    ? t.delimitation
    : {};
  const dArr = Array.isArray(t.delimitation) ? new Set(t.delimitation.map(normTxt)) : null;

  const flag = (primaryKey, altKeys = []) => {
    if (dArr) {
      return dArr.has(normTxt(primaryKey)) || altKeys.some(k => dArr.has(normTxt(k)));
    }
    if (dObj[primaryKey] !== undefined) return Boolean(dObj[primaryKey]);
    for (const k of altKeys) {
      if (dObj[k] !== undefined) return Boolean(dObj[k]);
    }
    if (t[primaryKey] !== undefined && typeof t[primaryKey] !== "object") return Boolean(t[primaryKey]);
    for (const k of altKeys) {
      if (t[k] !== undefined && typeof t[k] !== "object") return Boolean(t[k]);
    }
    return false;
  };

  const morphMap = normalizeMorphSummary(t);
  const morphMeasurements = Object.entries(morphMap).map(([structure, v]) => ({
    structure,
    formatted: v.formatted,
    n: v.n,
  }));

  return {
    ...t,
    delimitation: {
      asap: flag("asap"),
      mptp: flag("mptp"),
      bgmyc: flag("bgmyc"),
      morfologia: flag("morfologia", ["morphology"]),
      ecologia: flag("ecologia", ["ecology"]),
    },
    holotypeCode: t.holotypeCode || t.holotype || t.holotypeVoucher || "",
    exTypeCode: t.exTypeCode || t.exType || t.exTypeCulture || t.inpaFungos || "",
    genbank: t.holotypeGenbank || t.genbank || "",
    mycobank: t.mycobankId || t.mycobank || t.mbNumber || t.mycobankNumber || "",
    morphMeasurements,
  };
}

export function normalizeCulturesForReadiness(cultures = []) {
  return (Array.isArray(cultures) ? cultures : []).filter(Boolean).map(cu => ({
    ...cu,
    validation: cu.validation || cu.validationStatus || cu.matchesSource || "",
    inpaCode: cu.inpaCode || cu.inpaFungosCode || "",
  }));
}

export function getTaxonLinkedData(taxon) {
  const ids = Array.isArray(taxon?.collectionIds) ? taxon.collectionIds : [];
  const linkedColls = ids.map(collectionById).filter(Boolean);
  const seenCults = new Set();
  const linkedCults = [];
  linkedColls.forEach(c => {
    culturesForCollection(c.id).forEach(cu => {
      if (cu && cu.id && !seenCults.has(cu.id)) {
        seenCults.add(cu.id);
        linkedCults.push(cu);
      }
    });
  });
  const validatedCultures = linkedCults.filter(
    cu => cu.validationStatus === "confirmado" || cu.matchesSource === "confirmado" || cu.validation === "confirmado",
  ).length;
  const readiness = evaluateTaxonReadiness(
    normalizeTaxonForReadiness(taxon),
    linkedColls,
    normalizeCulturesForReadiness(linkedCults),
  );
  return { linkedColls, linkedCults, validatedCultures, readiness };
}

/**
 * Helper leve para `manu.js` (chips de prontidão dos manuscritos).
 * Retorna contagens imediatas de `state.checklistMeta` mesmo antes do JSON
 * estático ser carregado, e o resumo completo assim que estiver em cache.
 */
export function getChecklistStats() {
  const metaList = Array.isArray(state.checklistMeta) ? state.checklistMeta.filter(Boolean) : [];
  const dataset1Count = metaList.filter(m => m.inDataset1 === true || m.inDataset1 === "sim").length;
  const dataset2Count = metaList.filter(m => m.inDataset2 === true || m.inDataset2 === "sim").length;
  const summary = checklistCache
    ? summarizeChecklist(checklistCache, adaptChecklistMetaList(metaList), state.collections, state.samples)
    : null;
  return {
    loaded: Boolean(checklistCache),
    total: summary ? summary.total : 40,
    annotatedCount: summary ? summary.annotatedCount : metaList.length,
    dataset1Count,
    dataset2Count,
    summary,
  };
}

/* ================= utilitário seguro de área de transferência ================= */

async function copyTextSafe(text, okMsg, fallbackEl = null) {
  const str = String(text || "");
  if (!str) return;
  try {
    await navigator.clipboard.writeText(str);
    toast(okMsg);
  } catch {
    if (fallbackEl && typeof document !== "undefined" && typeof getSelection === "function") {
      try {
        const sel = getSelection();
        const rng = document.createRange();
        rng.selectNodeContents(fallbackEl);
        sel.removeAllRanges();
        sel.addRange(rng);
        toast("Texto selecionado — pressione Ctrl+C para copiar.");
        return;
      } catch {}
    }
    toast("Não foi possível copiar automaticamente — selecione o texto e use Ctrl+C.");
  }
}

/* ================= 1. Checklist Global (40 espécies — Apêndice 1) ================= */

function focalHerbariumTally(speciesList, matchesBySpecies) {
  const counts = Object.fromEntries(FOCAL_HERBARIA.map(h => [h, 0]));
  for (const sp of speciesList) {
    const meta = checklistMetaForSpecies(sp.id);
    const match = matchesBySpecies[sp.id];
    if (!hasTypeExaminedForSpecies(meta, match)) continue;
    const sources = [
      String(meta?.typeHerbarium || ""),
      ...(match?.samples || [])
        .filter(s => ANY_TYPE_RE.test(String(s?.typeStatus || "")))
        .map(s => String(s?.collection || "")),
    ].join(" ");
    for (const h of FOCAL_HERBARIA) {
      const re = new RegExp(`(^|[^A-Za-z])${h}([^A-Za-z]|$)`, "i");
      if (re.test(sources)) counts[h] += 1;
    }
  }
  const active = FOCAL_HERBARIA.filter(h => counts[h] > 0).map(h => `${h}: ${counts[h]}`);
  return active.length ? active.join(" · ") : `Alvos: ${FOCAL_HERBARIA.join(", ")}`;
}

function renderChecklistKpis(el, speciesList, summary) {
  if (!el) return;
  const sub = summary.bySuborder;
  const neoPct = summary.total ? Math.round((summary.neotropicalCount / summary.total) * 100) : 0;
  const gb = summary.genbankCoverage;
  const ml = summary.matchedLocal;
  const herbNote = focalHerbariumTally(speciesList, ml.bySpecies || {});

  el.innerHTML = `
    <div class="metric-cell">
      <div class="label">Espécies descritas (Apêndice 1)</div>
      <div class="value">${summary.total}</div>
      <div class="note">Auchen. ${sub["Auchenorrhyncha"] || 0} · Heter. ${sub["Heteroptera"] || 0} · Stern. ${sub["Sternorrhyncha"] || 0} · Indet. ${sub["Hemiptera (indet.)"] || 0}</div>
    </div>
    <div class="metric-cell">
      <div class="label">Neotrópico vs. Mundo</div>
      <div class="value">${summary.neotropicalCount} / ${summary.total} <span style="font-size:15px; font-weight:500; color:var(--muted);">(${neoPct}%)</span></div>
      <div class="note">${ml.totalVouchers} ${ml.totalVouchers === 1 ? "voucher local" : "vouchers locais"} em ${ml.speciesCount} ${ml.speciesCount === 1 ? "espécie" : "espécies"}</div>
    </div>
    <div class="metric-cell">
      <div class="label">Cobertura molecular (pública)</div>
      <div class="value">${gb.withFullFiveLoci} <span style="font-size:14px; font-weight:500; color:var(--muted);">5-loci</span></div>
      <div class="note">GenBank: ${gb.withGenbank}/${summary.total} · Genomas: ${gb.withGenome}</div>
    </div>
    <div class="metric-cell">
      <div class="label">Tipos examinados</div>
      <div class="value">${gb.withTypeExamined}</div>
      <div class="note">${esc(herbNote)}</div>
    </div>`;
}

function renderChecklistRealms(el, summary) {
  if (!el) return;
  el.innerHTML = `
    <span class="coords" style="margin-right:2px;">BioGeoBEARS:</span>
    ${BIOGEOBEARS_REALMS.map(r => {
      const active = ckRealm === r.code;
      const n = summary.byRealm[r.code] || 0;
      return `<button type="button" class="realm-chip${active ? " active" : ""}" data-ck-realm="${esc(r.code)}"
        aria-pressed="${active ? "true" : "false"}" title="${esc(`${r.label} (${r.enLabel}) — ${r.desc}`)}">
        <i style="background:${r.color};"></i><b>${esc(r.code)}</b> <span class="realm-n">${n}</span>
      </button>`;
    }).join("")}
    ${ckRealm ? `<button type="button" class="link-btn" data-ck-clear-realm style="font-size:12px;">Limpar reino</button>` : ""}`;
}

function renderChecklistFilterButtons(el) {
  if (!el) return;
  const sel = el.querySelector("[data-ck-filter-select]");
  if (sel && sel.value !== ckFilter) sel.value = ckFilter;
  el.querySelectorAll("[data-ck-filter]").forEach(btn => {
    const active = btn.dataset.ckFilter === ckFilter;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
  const resetBtn = el.querySelector("[data-ck-reset]");
  if (resetBtn) resetBtn.hidden = ckFilter === "todas" && !ckQuery.trim() && !ckRealm;
}

function lifestyleBadgeHtml(sp) {
  const ls = LIFESTYLE_BY_ID[sp.lifestyle] || LIFESTYLE_BY_ID.indet;
  const cls = sp.lifestyle === "subterraneo"
    ? "b-warn"
    : sp.lifestyle === "yls_simbionte"
      ? "b-blue"
      : sp.lifestyle === "superficie"
        ? "b-good"
        : "";
  const tip = sp.symbiontNote ? `${ls.desc} — ${sp.symbiontNote}` : ls.desc;
  return `<span class="badge ${cls}" title="${esc(tip)}"><i></i>${esc(ls.shortLabel)}</span>`;
}

function filterChecklistSpecies(speciesList, summary) {
  const q = normBusca(ckQuery).trim();
  const matchesBySpecies = summary.matchedLocal.bySpecies || {};

  return speciesList.filter(sp => {
    const meta = checklistMetaForSpecies(sp.id);
    const match = matchesBySpecies[sp.id] || { collections: [], samples: [], total: 0 };

    if (ckRealm && !(Array.isArray(sp.realms) && sp.realms.includes(ckRealm))) return false;

    if (ckFilter === "neotropico" && !(sp.neotropical === true || (sp.realms || []).includes("NEO"))) return false;
    if (ckFilter === "subterraneo" && sp.lifestyle !== "subterraneo") return false;
    if (ckFilter === "superficie" && sp.lifestyle !== "superficie") return false;
    if (ckFilter === "yls_simbionte" && sp.lifestyle !== "yls_simbionte") return false;
    if (ckFilter === "com_coleta" && !(match.total > 0)) return false;
    if (ckFilter === "sem_genbank" && hasGenbankForSpecies(meta, match)) return false;
    if (ckFilter === "tipo_examinado" && !hasTypeExaminedForSpecies(meta, match)) return false;

    if (q) {
      const hay = normBusca([
        sp.species,
        sp.suborder,
        sp.host,
        sp.locality,
        sp.reference,
        (sp.realms || []).join(" "),
        sp.symbiontNote,
        meta?.typeHerbarium,
        meta?.notes,
      ].filter(Boolean).join(" "));
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderChecklistTable(bodyEl, speciesList, summary) {
  if (!bodyEl) return;
  const rows = filterChecklistSpecies(speciesList, summary);
  const matchesBySpecies = summary.matchedLocal.bySpecies || {};

  if (!rows.length) {
    bodyEl.innerHTML = `<div class="empty">Nenhuma espécie do checklist corresponde aos filtros atuais.</div>
      <div class="count-note">0 de ${speciesList.length} espécies exibidas · ${summary.annotatedCount} anotada(s) localmente</div>`;
    return;
  }

  const trs = rows.map(sp => {
    const meta = checklistMetaForSpecies(sp.id);
    const match = matchesBySpecies[sp.id] || { collections: [], samples: [], total: 0 };
    const realmsHtml = (sp.realms || []).map(code => {
      const r = REALM_BY_CODE[code];
      return `<span class="tag-chip" style="${r ? `border-color:${r.color}55;` : ""}" title="${esc(r?.label || code)}">${esc(code)}</span>`;
    }).join(" ");

    const localHtml = match.total > 0
      ? `<span class="badge b-good" title="${match.collections.length} coleta(s) e ${match.samples.length} amostra(s) de herbário"><i></i>${match.total}</span>`
      : `<span class="coords">—</span>`;

    const typeExam = hasTypeExaminedForSpecies(meta, match);
    const typeHerb = String(meta?.typeHerbarium || "").trim();
    const typeParts = [];
    if (typeHerb) typeParts.push(`<span class="tag-chip">${esc(typeHerb)}</span>`);
    if (typeExam) typeParts.push(`<span class="badge b-good"><i></i>Examinado</span>`);
    const typeHtml = typeParts.length ? `<div class="tag-row">${typeParts.join("")}</div>` : `<span class="coords">—</span>`;

    const molParts = [];
    const full5 = hasFullFiveLociForSpecies(meta, match);
    const anyGb = hasGenbankForSpecies(meta, match);
    if (full5) molParts.push(`<span class="badge b-good"><i></i>5 loci</span>`);
    else if (anyGb) molParts.push(`<span class="badge b-blue"><i></i>GenBank</span>`);
    if (hasGenomeForSpecies(meta, match)) molParts.push(`<span class="badge b-good"><i></i>Genoma</span>`);
    if (meta?.inDataset1 === true || meta?.inDataset1 === "sim") molParts.push(`<span class="tag-chip">DS1</span>`);
    if (meta?.inDataset2 === true || meta?.inDataset2 === "sim") molParts.push(`<span class="tag-chip">DS2</span>`);
    const molHtml = molParts.length ? `<div class="tag-row">${molParts.join("")}</div>` : `<span class="coords">—</span>`;

    const subShort = sp.suborder === "Hemiptera (indet.)" ? "Indet." : sp.suborder;
    const notesDot = meta?.notes
      ? ` <span class="coords" title="${esc(meta.notes)}" aria-label="Com notas">${icon("note", { size: 13 })}</span>`
      : "";
    const symbDot = sp.symbiontNote
      ? ` <span class="coords" style="color:var(--ochre);" title="${esc(sp.symbiontNote)}" aria-label="Simbionte">${icon("spark", { size: 12 })}</span>`
      : "";

    return `<tr class="rowlink" data-ck-open="${esc(sp.id)}" tabindex="0" title="Clique para anotar tipo, GenBank, genoma e inclusão nos datasets">
      <td><span class="sp-name">${esc(sp.species)}</span>${symbDot}${notesDot}</td>
      <td>${esc(subShort)}</td>
      <td>${italico(sp.host)}</td>
      <td>${lifestyleBadgeHtml(sp)}</td>
      <td><div class="tag-row">${realmsHtml}</div></td>
      <td>${esc(sp.locality)}</td>
      <td class="num">${localHtml}</td>
      <td>${typeHtml}</td>
      <td>${molHtml}</td>
      <td style="font-size:12px; color:var(--ink-2);">${esc(sp.reference)}</td>
    </tr>`;
  }).join("");

  bodyEl.innerHTML = `
    <div class="tblwrap">
      <table class="tbl checklist-table">
        <thead>
          <tr>
            <th>Espécie</th>
            <th>Subordem</th>
            <th>Hospedeiro</th>
            <th>Estratégia</th>
            <th>Reinos</th>
            <th>Localidade</th>
            <th class="num">Local</th>
            <th>Tipo / Herbário</th>
            <th>Molecular / Datasets</th>
            <th>Referência</th>
          </tr>
        </thead>
        <tbody>${trs}</tbody>
      </table>
    </div>
    <div class="count-note">
      Mostrando ${rows.length} de ${speciesList.length} espécies · ${summary.annotatedCount} anotada(s) em <code>checklistMeta</code> (0 bytes para não anotadas). Clique numa linha para editar.
    </div>`;
}

function buildChecklistDrawerOpts(speciesObj) {
  const existing = checklistMetaForSpecies(speciesObj.id);
  const gbInit = existing?.genbank5Loci === true || existing?.genbank5Loci === "sim" || existing?.genbank5Loci === "completo"
    ? "sim"
    : existing?.genbank5Loci === "parcial" || (existing?.hasGenbank && !existing?.genbank5Loci)
      ? "parcial"
      : "nao";
  const genomeInit = existing?.publicGenome === true || existing?.publicGenome === "sim" || existing?.hasGenome === true
    ? "sim"
    : "nao";
  const typeExamInit = existing?.typeExamined === true || existing?.typeExamined === "sim" ? "sim" : "nao";
  const ds1Init = existing?.inDataset1 === true || existing?.inDataset1 === "sim" ? "sim" : "nao";
  const ds2Init = existing?.inDataset2 === true || existing?.inDataset2 === "sim" ? "sim" : "nao";

  const summary = checklistCache
    ? summarizeChecklist(checklistCache, adaptChecklistMetaList(state.checklistMeta), state.collections, state.samples)
    : null;
  const match = summary?.matchedLocal?.bySpecies?.[speciesObj.id] || { collections: [], samples: [], total: 0 };
  const localCodes = [
    ...match.collections.map(c => c.code || c.voucher || c.id),
    ...match.samples.map(s => [s.collection, s.catalogNumber].filter(Boolean).join(" ") || s.id),
  ].filter(Boolean);

  const visibleRows = checklistCache && summary ? filterChecklistSpecies(checklistCache, summary) : [];
  const curIdx = visibleRows.findIndex(x => x && x.id === speciesObj.id);
  const prevSp = curIdx > 0 ? visibleRows[curIdx - 1] : null;
  const nextSp = curIdx >= 0 && curIdx < visibleRows.length - 1 ? visibleRows[curIdx + 1] : null;

  const realmsHtml = (speciesObj.realms || []).map(code => {
    const r = REALM_BY_CODE[code];
    return `<span class="tag-chip" style="${r ? `border-color:${r.color}55;` : ""}" title="${esc(r?.label || code)}">${esc(code)}</span>`;
  }).join(" ") || `<span class="coords">—</span>`;

  const navStripHtml = visibleRows.length > 1 && curIdx >= 0
    ? `<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px; border:1px solid var(--border); border-radius:10px; background:var(--surface-2);">
         <button type="button" class="btn ghost sm" data-ck-step="prev" ${prevSp ? "" : "disabled"}>‹ Anterior</button>
         <span class="coords" style="font-family:var(--font-mono); font-variant-numeric:tabular-nums;">${curIdx + 1} / ${visibleRows.length}</span>
         <button type="button" class="btn ghost sm" data-ck-step="next" ${nextSp ? "" : "disabled"}>Próxima ›</button>
       </div>`
    : "";

  const removeMeta = () => {
    state.checklistMeta = (state.checklistMeta || []).filter(
      m => m && m.id !== speciesObj.id && m.speciesId !== speciesObj.id && m.checklistId !== speciesObj.id,
    );
  };

  const commitForm = form => {
    if (!form) return "noop";
    const fd = new FormData(form);
    const typeHerbarium = String(fd.get("typeHerbarium") || "").trim();
    const typeExamined = fd.get("typeExamined") === "sim";
    const gbVal = String(fd.get("genbank5Loci") || "nao");
    const genbank5Loci = gbVal === "sim" ? true : (gbVal === "parcial" ? "parcial" : false);
    const publicGenome = fd.get("publicGenome") === "sim";
    const inDataset1 = fd.get("inDataset1") === "sim";
    const inDataset2 = fd.get("inDataset2") === "sim";
    const notes = String(fd.get("notes") || "").trim();

    const hasAny = Boolean(
      typeHerbarium || typeExamined || genbank5Loci || publicGenome || inDataset1 || inDataset2 || notes,
    );

    if (!Array.isArray(state.checklistMeta)) state.checklistMeta = [];
    if (!hasAny) {
      if (existing) {
        removeMeta();
        save({ dirtyLists: ["checklistMeta"], views: ["pesquisa", "manu"] });
        markDirty(["pesquisa", "manu"]);
        renderDirty();
        toast("Anotação removida (0 bytes no Firestore).");
        return "removed";
      }
      return "noop";
    }

    const entry = {
      id: speciesObj.id,
      ...(typeHerbarium ? { typeHerbarium } : {}),
      ...(typeExamined ? { typeExamined: true } : {}),
      ...(genbank5Loci === true
        ? { genbank5Loci: true, hasGenbank: true, loci: [...LOCUS_KEYS] }
        : genbank5Loci === "parcial"
          ? { genbank5Loci: "parcial", hasGenbank: true }
          : {}),
      ...(publicGenome ? { publicGenome: true, hasGenome: true } : {}),
      ...(inDataset1 ? { inDataset1: true } : {}),
      ...(inDataset2 ? { inDataset2: true } : {}),
      ...(notes ? { notes } : {}),
    };

    const idx = state.checklistMeta.findIndex(
      m => m && (m.id === speciesObj.id || m.speciesId === speciesObj.id || m.checklistId === speciesObj.id),
    );
    if (idx >= 0) state.checklistMeta[idx] = entry;
    else state.checklistMeta.push(entry);

    save({ dirtyLists: ["checklistMeta"], views: ["pesquisa", "manu"] });
    markDirty(["pesquisa", "manu"]);
    renderDirty();
    toast(`Anotação salva para ${speciesObj.species}.`);
    return "saved";
  };

  const bodyHTML = `
    <div data-ck-drawer-body style="display:contents;">
      ${navStripHtml}
      <div class="drawer-props">
        <div class="drawer-prop">
          <span class="drawer-prop-label">Hospedeiro</span>
          <div class="drawer-prop-val">${italico(speciesObj.host || "—")}</div>
        </div>
        <div class="drawer-prop">
          <span class="drawer-prop-label">Estratégia</span>
          <div class="drawer-prop-val">${lifestyleBadgeHtml(speciesObj)}</div>
        </div>
        <div class="drawer-prop">
          <span class="drawer-prop-label">Reinos (BioGeoBEARS)</span>
          <div class="drawer-prop-val"><div class="tag-row">${realmsHtml}</div></div>
        </div>
        <div class="drawer-prop">
          <span class="drawer-prop-label">Referência</span>
          <div class="drawer-prop-val" style="font-size:12px;">${esc(speciesObj.reference || "—")}</div>
        </div>
      </div>
      ${speciesObj.symbiontNote ? `<div class="imp-note" style="margin:0;"><b>Nota YLS/simbionte:</b> ${esc(speciesObj.symbiontNote)}</div>` : ""}
      ${localCodes.length ? `<div class="imp-note" style="margin:0;"><b>Vouchers locais (${localCodes.length}):</b> <span class="code-mono">${esc(localCodes.slice(0, 8).join(", "))}${localCodes.length > 8 ? "…" : ""}</span></div>` : ""}

      <form id="ck-drawer-form" style="display:flex; flex-direction:column; gap:12px; min-width:0;">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(165px, 1fr)); gap:12px; min-width:0;">
          <div class="field">
            <label for="ck-f-herb">Herbário(s) do tipo</label>
            <input id="ck-f-herb" name="typeHerbarium" type="text" value="${esc(existing?.typeHerbarium || "")}" placeholder="Ex.: K, C, CBS, FLOR, IAN">
          </div>
          <div class="field">
            <label for="ck-f-exam">Tipo examinado?</label>
            <select id="ck-f-exam" name="typeExamined">
              <option value="nao"${typeExamInit === "nao" ? " selected" : ""}>Não</option>
              <option value="sim"${typeExamInit === "sim" ? " selected" : ""}>Sim — tipo examinado ✓</option>
            </select>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(165px, 1fr)); gap:12px; min-width:0;">
          <div class="field">
            <label for="ck-f-gb">Cobertura GenBank (pública)</label>
            <select id="ck-f-gb" name="genbank5Loci">
              <option value="nao"${gbInit === "nao" ? " selected" : ""}>Não / desconhecido</option>
              <option value="parcial"${gbInit === "parcial" ? " selected" : ""}>Parcial (&lt; 5 loci)</option>
              <option value="sim"${gbInit === "sim" ? " selected" : ""}>Sim — 5 loci completos</option>
            </select>
          </div>
          <div class="field">
            <label for="ck-f-gen">Genoma público (NCBI)?</label>
            <select id="ck-f-gen" name="publicGenome">
              <option value="nao"${genomeInit === "nao" ? " selected" : ""}>Não / desconhecido</option>
              <option value="sim"${genomeInit === "sim" ? " selected" : ""}>Sim — genoma disponível</option>
            </select>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(165px, 1fr)); gap:12px; min-width:0;">
          <div class="field">
            <label for="ck-f-ds1">Dataset 1 (multi-locus gênero)</label>
            <select id="ck-f-ds1" name="inDataset1">
              <option value="nao"${ds1Init === "nao" ? " selected" : ""}>Não</option>
              <option value="sim"${ds1Init === "sim" ? " selected" : ""}>Incluída no Dataset 1</option>
            </select>
          </div>
          <div class="field">
            <label for="ck-f-ds2">Dataset 2 (filogenômico)</label>
            <select id="ck-f-ds2" name="inDataset2">
              <option value="nao"${ds2Init === "nao" ? " selected" : ""}>Não</option>
              <option value="sim"${ds2Init === "sim" ? " selected" : ""}>Incluída no Dataset 2</option>
            </select>
          </div>
        </div>

        <div class="field">
          <label for="ck-f-notes">Notas (acessos GenBank/GCA, empréstimo, sinonímias)</label>
          <textarea id="ck-f-notes" name="notes" rows="3">${esc(existing?.notes || "")}</textarea>
        </div>

        <div class="coords" style="white-space:normal;">Overlay esparso: deixe tudo em branco/Não para armazenar 0 bytes no Firestore.</div>
      </form>
    </div>`;

  const footerHTML = `
    <div data-ck-drawer-foot style="display:contents;">
      ${existing ? `<button type="button" class="btn danger sm" data-ck-drawer-delete style="margin-right:auto;">Remover</button>` : ""}
      <button type="button" class="btn ghost sm" data-close-drawer>Fechar</button>
      ${nextSp ? `<button type="button" class="btn ghost sm" data-ck-save-next>Salvar &amp; próxima ›</button>` : ""}
      <button type="submit" form="ck-drawer-form" class="btn primary sm" data-ck-drawer-save>Salvar</button>
    </div>`;

  return {
    eyebrow: "Checklist Global · Apêndice 1",
    titleHTML: `<em class="sp-name">${esc(speciesObj.species)}</em>`,
    subtitle: [speciesObj.suborder, speciesObj.locality].filter(Boolean).join(" · "),
    bodyHTML,
    footerHTML,
    onMount: (bodyEl, footEl) => {
      const bodyWrap = bodyEl?.querySelector("[data-ck-drawer-body]");
      const footWrap = footEl?.querySelector("[data-ck-drawer-foot]");
      const form = bodyEl?.querySelector("#ck-drawer-form");

      form?.addEventListener("submit", e => {
        e.preventDefault();
        commitForm(form);
        closeDrawer();
      });

      bodyWrap?.addEventListener("click", e => {
        const stepBtn = e.target.closest("[data-ck-step]");
        if (!stepBtn) return;
        const target = stepBtn.dataset.ckStep === "prev" ? prevSp : nextSp;
        if (target) {
          if (bodyEl) bodyEl.scrollTop = 0;
          updateDrawer(buildChecklistDrawerOpts(target));
        }
      });

      footWrap?.addEventListener("click", e => {
        if (e.target.closest("[data-ck-drawer-delete]")) {
          removeMeta();
          save({ dirtyLists: ["checklistMeta"], views: ["pesquisa", "manu"] });
          markDirty(["pesquisa", "manu"]);
          renderDirty();
          toast("Anotação removida.");
          closeDrawer();
          return;
        }
        if (e.target.closest("[data-ck-save-next]")) {
          commitForm(form);
          if (nextSp) {
            if (bodyEl) bodyEl.scrollTop = 0;
            updateDrawer(buildChecklistDrawerOpts(nextSp));
          } else {
            closeDrawer();
          }
        }
      });
    },
  };
}

export function openChecklistAnnotation(speciesObj) {
  if (!speciesObj || !speciesObj.id) return null;
  return openDrawer(buildChecklistDrawerOpts(speciesObj));
}

function bindChecklistEvents(containerEl) {
  if (boundChecklistContainers.has(containerEl)) return;
  boundChecklistContainers.add(containerEl);

  const refreshChecklist = () => {
    if (!checklistCache) return;
    const summary = summarizeChecklist(
      checklistCache,
      adaptChecklistMetaList(state.checklistMeta),
      state.collections,
      state.samples,
    );
    renderChecklistFilterButtons(containerEl.querySelector("[data-ck-controls]"));
    renderChecklistRealms(containerEl.querySelector("[data-ck-realms]"), summary);
    renderChecklistTable(containerEl.querySelector("[data-ck-body]"), checklistCache, summary);
  };

  containerEl.addEventListener("input", e => {
    if (e.target.matches("[data-ck-search]")) {
      ckQuery = e.target.value;
      refreshChecklist();
    }
  });

  containerEl.addEventListener("change", e => {
    if (e.target.matches("[data-ck-filter-select]")) {
      ckFilter = e.target.value || "todas";
      refreshChecklist();
    }
  });

  containerEl.addEventListener("click", e => {
    if (e.target.closest("[data-ck-retry]")) {
      renderChecklist(containerEl, { forceRetry: true });
      return;
    }
    if (e.target.closest("[data-ck-reset]")) {
      ckFilter = "todas";
      ckRealm = null;
      ckQuery = "";
      const searchEl = containerEl.querySelector("[data-ck-search]");
      if (searchEl) searchEl.value = "";
      refreshChecklist();
      return;
    }
    const realmBtn = e.target.closest("[data-ck-realm]");
    if (realmBtn) {
      const code = realmBtn.dataset.ckRealm;
      ckRealm = ckRealm === code ? null : code;
      refreshChecklist();
      return;
    }
    if (e.target.closest("[data-ck-clear-realm]")) {
      ckRealm = null;
      refreshChecklist();
      return;
    }
    const filterBtn = e.target.closest("[data-ck-filter]");
    if (filterBtn) {
      ckFilter = filterBtn.dataset.ckFilter;
      refreshChecklist();
      return;
    }
    const row = e.target.closest("[data-ck-open]");
    if (row && checklistCache) {
      const sp = checklistCache.find(x => x.id === row.dataset.ckOpen);
      if (sp) openChecklistAnnotation(sp);
    }
  });

  containerEl.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const row = e.target.closest("tr[data-ck-open]");
    if (!row || !checklistCache) return;
    e.preventDefault();
    const sp = checklistCache.find(x => x.id === row.dataset.ckOpen);
    if (sp) openChecklistAnnotation(sp);
  });
}

function paintChecklist(containerEl, speciesList) {
  const summary = summarizeChecklist(
    speciesList,
    adaptChecklistMetaList(state.checklistMeta),
    state.collections,
    state.samples,
  );

  // Mantém a caixa de busca intacta em re-renders para não perder foco durante a digitação
  if (!containerEl.querySelector("[data-ck-shell]")) {
    const noActiveFilter = ckFilter === "todas" && !ckQuery.trim() && !ckRealm;
    containerEl.innerHTML = `
      <div data-ck-shell style="display:flex; flex-direction:column; gap:14px; min-width:0;">
        <div class="metric-strip checklist-kpis" data-ck-kpis></div>
        <div class="checklist-filters" data-ck-controls>
          <input type="search" data-ck-search value="${esc(ckQuery)}" placeholder="Buscar espécie, hospedeiro, localidade, herbário…" aria-label="Buscar no checklist global">
          <select class="stage-select" data-ck-filter-select aria-label="Filtrar espécies do checklist">
            ${CHECKLIST_FILTER_DEFS.map(([k, lbl]) =>
              `<option value="${k}" ${ckFilter === k ? "selected" : ""}>${esc(lbl)}</option>`,
            ).join("")}
          </select>
          <button type="button" class="link-btn" data-ck-reset style="font-size:12px;" ${noActiveFilter ? "hidden" : ""}>Limpar filtros</button>
        </div>
        <div class="realm-bar" data-ck-realms></div>
        <div class="card" data-ck-body></div>
      </div>`;
  } else {
    const searchEl = containerEl.querySelector("[data-ck-search]");
    if (searchEl && searchEl.value !== ckQuery) searchEl.value = ckQuery;
    renderChecklistFilterButtons(containerEl.querySelector("[data-ck-controls]"));
  }

  renderChecklistKpis(containerEl.querySelector("[data-ck-kpis]"), speciesList, summary);
  renderChecklistRealms(containerEl.querySelector("[data-ck-realms]"), summary);
  renderChecklistTable(containerEl.querySelector("[data-ck-body]"), speciesList, summary);
}

export async function renderChecklist(containerEl, opts = {}) {
  if (!containerEl) return;
  bindChecklistEvents(containerEl);

  if (checklistCache && !opts.forceRetry) {
    paintChecklist(containerEl, checklistCache);
    return;
  }

  const token = ++ckRenderToken;
  if (!containerEl.querySelector("[data-ck-shell]")) {
    containerEl.innerHTML = `<div class="card empty">Carregando Checklist Global (40 espécies do Apêndice 1)…</div>`;
  }

  const data = await loadChecklistData(Boolean(opts.forceRetry));
  if (token !== ckRenderToken || !containerEl.isConnected) return;

  if (!data) {
    const msg = checklistLoadError?.message ? ` (${checklistLoadError.message})` : "";
    containerEl.innerHTML = `
      <div class="card">
        <div class="imp-note imp-warn">
          <b>Checklist Global indisponível offline sem cache${esc(msg)}.</b><br>
          Conecte-se uma vez à internet para armazenar <code>data/hemiptera_ophiocordyceps.json</code> no cache local (PWA) e tente novamente.
        </div>
        <div style="margin-top:10px;">
          <button type="button" class="btn ghost sm" data-ck-retry>Tentar novamente</button>
        </div>
      </div>`;
    return;
  }

  paintChecklist(containerEl, data);
}

/* ================= 2. Táxons & Delimitação Integrativa (Obj. 1) ================= */

function statusBadgeHtml(status) {
  const s = String(status || "sp. nov. candidata").trim();
  const cls = s === "espécie conhecida"
    ? "b-good"
    : s === "em descrição"
      ? "b-warn"
      : s === "complexo"
        ? "b-ser"
        : "b-blue";
  return `<span class="badge ${cls}"><i></i>${esc(s)}</span>`;
}

function buildTaxonMaterialRegs(taxon, linkedColls) {
  const holoNorm = normTxt(taxon?.holotypeCode || "");
  return linkedColls.map(c => {
    const copy = { ...c };
    if (!String(copy.currentId || "").trim() && taxon?.name) {
      copy.currentId = taxon.name;
    }
    if (!String(copy.typeStatus || "").trim() && holoNorm) {
      const vNorm = normTxt(copy.voucher || "");
      const cNorm = normTxt(copy.code || "");
      if ((vNorm && (vNorm === holoNorm || holoNorm.includes(vNorm))) || (cNorm && holoNorm.includes(cNorm))) {
        copy.typeStatus = "Holótipo";
      }
    }
    return copy;
  });
}

function bindTaxaEvents(containerEl) {
  if (boundTaxaContainers.has(containerEl)) return;
  boundTaxaContainers.add(containerEl);

  containerEl.addEventListener("click", e => {
    if (e.target.closest("[data-taxon-new]")) {
      openTaxonEditor(null);
      return;
    }
    const editId = e.target.closest("[data-taxon-edit]")?.dataset.taxonEdit;
    if (editId) {
      const t = (state.taxa || []).find(x => x && x.id === editId);
      if (t) openTaxonEditor(t);
      return;
    }
    const ijId = e.target.closest("[data-taxon-imagej]")?.dataset.taxonImagej;
    if (ijId) {
      openImageJModal(ijId);
      return;
    }
    const matId = e.target.closest("[data-taxon-mat]")?.dataset.taxonMat;
    if (matId) {
      const t = (state.taxa || []).find(x => x && x.id === matId);
      if (!t) return;
      const { linkedColls } = getTaxonLinkedData(t);
      if (!linkedColls.length) {
        toast("Vincule ao menos uma coleta a este táxon (em Editar) para gerar o Material examinado.");
        return;
      }
      const regs = buildTaxonMaterialRegs(t, linkedColls);
      abrirMaterial({ regs, mine: true, rotulo: ` — ${t.name || "táxon"}` });
    }
  });
}

export function renderTaxa(containerEl) {
  if (!containerEl) return;
  bindTaxaEvents(containerEl);

  const taxa = (state.taxa || []).filter(Boolean);
  if (!taxa.length) {
    containerEl.innerHTML = `
      <div class="card empty" style="display:flex; flex-direction:column; align-items:center; gap:10px; padding:26px 18px;">
        <div><b>Nenhuma espécie candidata cadastrada ainda.</b></div>
        <div style="max-width:520px; color:var(--ink-2); font-size:13px;">
          Agrupe coletas <code>TAJ</code> em espécies candidatas (<i>sp. nov.</i>) ou complexos para acompanhar concordância integrativa (ASAP, mPTP, bGMYC, Morfologia, Hospedeiro), prontidão ICN/MycoBank e morfometria ImageJ2.
        </div>
        <button type="button" class="btn primary sm" data-taxon-new>+ Nova espécie candidata</button>
      </div>`;
    return;
  }

  const cardsHtml = taxa.map(t => {
    const { linkedColls, linkedCults, validatedCultures, readiness } = getTaxonLinkedData(t);
    const ms = t.manuscriptId ? (state.manuscripts || []).find(m => m && m.id === t.manuscriptId) : null;
    const morphMap = normalizeMorphSummary(t);

    const concordItems = [
      { key: "asap", label: "ASAP", ok: readiness.methods.asap },
      { key: "mptp", label: "mPTP", ok: readiness.methods.mptp },
      { key: "bgmyc", label: "bGMYC", ok: readiness.methods.bgmyc },
      { key: "morfologia", label: "Morfologia", ok: readiness.methods.morfologia },
      { key: "ecologia", label: "Hospedeiro", ok: readiness.methods.ecologia },
    ];

    const hasParatypes = Boolean(String(t.paratypes || "").trim());
    const plateReady = t.plateReady === true || t.plateReady === "sim";
    const diagnosisReady = t.diagnosisReady === true || t.diagnosisReady === "sim";

    const icnItems = [
      { label: "Holótipo (INPA)", ok: readiness.checks.hasHolotype, detail: t.holotypeCode || "" },
      { label: "Ex-type (INPA-Fungos)", ok: readiness.checks.hasExType, detail: t.exTypeCode || "" },
      { label: "Parátipos", ok: hasParatypes, detail: t.paratypes || "" },
      { label: "Prancha Macro+DIC", ok: plateReady, detail: "" },
      { label: "Diagnose/Etimologia", ok: diagnosisReady, detail: "" },
      { label: "MycoBank MB#", ok: readiness.checks.hasMycobank, detail: t.mycobankId || t.mycobank || "" },
      { label: "GenBank/Genoma Holótipo", ok: readiness.checks.hasGenbank, detail: t.holotypeGenbank || t.genbank || "" },
    ];
    const icnDoneCount = icnItems.filter(it => it.ok).length;

    const missingHints = [...readiness.missing];
    if (!hasParatypes) missingHints.push("Indicar parátipos");
    if (!plateReady) missingHints.push("Finalizar prancha Macro + DIC");
    if (!diagnosisReady) missingHints.push("Redigir diagnose e etimologia");

    const pbarCls = readiness.readyForPublication
      ? "good"
      : readiness.score >= 60
        ? ""
        : "warn";

    const collCodesPreview = linkedColls.map(c => c.code || c.voucher || c.id).filter(Boolean);
    const morphEntries = MORPH_STRUCTURES
      .map(st => ({ st, entry: morphMap[st.key] }))
      .filter(({ entry }) => entry && entry.formatted);

    return `<div class="card ecard taxon-card${readiness.readyForPublication ? " ready" : ""}" data-taxon-id="${esc(t.id)}">
      <div class="top">
        <h4>${italico(t.name || "(sem nome)")}</h4>
        ${statusBadgeHtml(t.status)}
        ${readiness.readyForPublication ? `<span class="badge b-good" title="Todos os critérios críticos de publicação ICN/MycoBank atendidos"><i></i>Pronto ICN</span>` : ""}
      </div>

      <div class="meta">
        ${t.hostSummary ? `<b>${esc(t.hostSummary)}</b> · ` : ""}<b>${linkedColls.length}</b> ${linkedColls.length === 1 ? "coleta" : "coletas"}${collCodesPreview.length ? ` (<span class="code-mono">${esc(collCodesPreview.slice(0, 4).join(", "))}${collCodesPreview.length > 4 ? "…" : ""}</span>)` : ""} · <b>${validatedCultures}</b> ${validatedCultures === 1 ? "cultura validada" : "culturas validadas"}${linkedCults.length ? ` (${linkedCults.length} isol.)` : ""}${ms ? `<br><span style="font-size:12px; color:var(--muted); overflow-wrap:anywhere;">${esc(ms.title)}</span>` : ""}
      </div>

      <div class="concord-row">
        <span class="coords" style="margin-right:2px;">Delimitação ${readiness.concordanceCount}/5</span>
        ${concordItems.map(ci =>
          `<span class="concord-chip${ci.ok ? " ok done" : ""}" title="${esc(ci.label)}: ${ci.ok ? "confirmado" : "pendente"}">${ci.ok ? icon("check", { size: 11 }) + " " : ""}${esc(ci.label)}</span>`,
        ).join("")}
      </div>

      <div class="icn-bar${readiness.readyForPublication ? " ready" : ""}" title="${esc(missingHints.length ? "Pendências: " + missingHints.join(" · ") : "Prontidão ICN & MycoBank completa")}">
        <div class="icn-head">
          <span style="font-weight:600; color:var(--ink-2);">Prontidão ICN &amp; MycoBank</span>
          <span class="code-mono" style="font-weight:600;">${readiness.score}%</span>
        </div>
        <div class="pbar"><i class="${pbarCls}" style="width:${readiness.score}%;"></i></div>
        ${missingHints.length
          ? `<div class="icn-missing">${readiness.score}% · Falta: ${esc(missingHints.slice(0, 3).join(" · "))}${missingHints.length > 3 ? ` (+${missingHints.length - 3})` : ""}</div>`
          : `<div class="icn-missing" style="color:var(--good-text);">100% · Critérios ICN/MycoBank completos</div>`}
        <details class="inline-disclosure" style="border-top:0; padding-top:4px;">
          <summary>Checklist ICN (${icnDoneCount}/${icnItems.length})</summary>
          <div class="disclosure-stack" style="display:flex; flex-direction:column; gap:4px; font-size:12px;">
            ${icnItems.map(it =>
              `<div style="display:flex; align-items:baseline; gap:6px; color:${it.ok ? "var(--ink-1)" : "var(--muted)"};">
                <span style="color:${it.ok ? "var(--good-text)" : "var(--muted)"}; flex:0 0 auto;">${it.ok ? icon("check", { size: 12 }) : "○"}</span>
                <span><b>${esc(it.label)}</b>${it.detail ? `: <span class="code-mono" style="font-size:11.5px;">${esc(it.detail)}</span>` : ""}</span>
              </div>`,
            ).join("")}
          </div>
        </details>
      </div>

      ${morphEntries.length ? `
        <div class="morph-list">
          ${morphEntries.map(({ st, entry }) => {
            const nOk = entry.n >= 20;
            const nTag = entry.n > 0
              ? ` <span class="coords" style="margin-left:4px; color:${nOk ? "var(--good-text)" : "var(--ochre)"};">n=${entry.n}</span>`
              : "";
            return `<div><b>${esc(st.label)}:</b> ${esc(entry.formatted)}${nTag}</div>`;
          }).join("")}
        </div>` : ""}

      ${t.notes ? `<details class="inline-disclosure"><summary>Notas</summary><div class="inline-disclosure-body">${esc(t.notes)}</div></details>` : ""}

      <div class="foot">
        <button type="button" class="btn ghost sm" data-taxon-edit="${esc(t.id)}">Editar</button>
        <button type="button" class="btn ghost sm" data-taxon-imagej="${esc(t.id)}">${icon("ruler", { size: 13 })} ImageJ2</button>
        <button type="button" class="btn ghost sm" data-taxon-mat="${esc(t.id)}" title="Gerar Material examinado das coletas vinculadas">Material examinado</button>
      </div>
    </div>`;
  }).join("");

  containerEl.innerHTML = `<div class="grid cols-2">${cardsHtml}</div>`;
}

export function openTaxonEditor(taxon = null) {
  const isEdit = Boolean(taxon && taxon.id);
  const norm = taxon ? normalizeTaxonForReadiness(taxon) : null;
  const morphMap = taxon ? normalizeMorphSummary(taxon) : {};

  // Ordena coletas de Hemiptera primeiro, mantendo todas disponíveis
  const allColls = [...(state.collections || [])].filter(Boolean).sort((a, b) => {
    const ha = ehHemiptera(a) ? 0 : 1;
    const hb = ehHemiptera(b) ? 0 : 1;
    if (ha !== hb) return ha - hb;
    return String(a.code || "").localeCompare(String(b.code || ""), "pt-BR", { numeric: true });
  });

  const collOptions = allColls.map(c => {
    const label = `${c.code || "(sem código)"} — ${c.currentId || "sem ID"}`;
    const dica = [c.host || grupoCurto(c.hostGroup), c.voucher].filter(Boolean).join(" · ");
    return [c.id, label, dica];
  });

  const delimInit = [];
  if (norm?.delimitation?.asap) delimInit.push("asap");
  if (norm?.delimitation?.mptp) delimInit.push("mptp");
  if (norm?.delimitation?.bgmyc) delimInit.push("bgmyc");
  if (norm?.delimitation?.morfologia) delimInit.push("morphology");
  if (norm?.delimitation?.ecologia) delimInit.push("ecology");

  const icnInit = [];
  if (taxon?.plateReady === true || taxon?.plateReady === "sim") icnInit.push("plateReady");
  if (taxon?.diagnosisReady === true || taxon?.diagnosisReady === "sim") icnInit.push("diagnosisReady");

  const hasSavedMorph = Object.keys(morphMap).length > 0;

  const fields = [
    { key: "name", label: "Nome de trabalho (ex.: Ophiocordyceps sp. nov. 1)", required: true },
    {
      key: "status",
      label: "Status taxonômico",
      type: "select",
      half: true,
      options: TAXON_STATUSES.map(s => [s, s]),
    },
    {
      key: "manuscriptId",
      label: "Manuscrito vinculado",
      type: "select",
      half: true,
      options: [["", "— (nenhum)"], ...(state.manuscripts || []).map(m => [m.id, m.title])],
    },
    { key: "hostSummary", label: "Hospedeiro / ecologia (ex.: Cicadidae — ninfa subterrânea)" },
    {
      key: "collectionIds",
      label: "Coletas vinculadas (Hemiptera listadas primeiro)",
      type: "checks",
      options: collOptions,
      vazio: "Nenhuma coleta cadastrada ainda na aba Coletas.",
    },
    {
      key: "delimitationChecks",
      label: "Concordância de delimitação integrativa",
      type: "checks",
      options: [
        ["asap", "ASAP (TEF1-α)", DELIMITATION_METHODS[0].desc],
        ["mptp", "mPTP (ML)", DELIMITATION_METHODS[1].desc],
        ["bgmyc", "bGMYC (PP > 0.5 / 0.9)", DELIMITATION_METHODS[2].desc],
        ["morphology", "Morfologia (n ≥ 20–50)", DELIMITATION_METHODS[3].desc],
        ["ecology", "Hospedeiro / Ecologia", DELIMITATION_METHODS[4].desc],
      ],
    },
    { key: "holotypeCode", label: "Holótipo (ex.: INPA 290123)", half: true },
    { key: "exTypeCode", label: "Cultura ex-type (ex.: INPA-Fungos 0042)", half: true },
    { key: "paratypes", label: "Parátipos (códigos / vouchers)", half: true },
    { key: "mycobankId", label: "MycoBank MB# (ex.: MB854321)", half: true },
    { key: "holotypeGenbank", label: "GenBank / Genoma do holótipo (acessos)" },
    {
      key: "icnChecks",
      label: "Checklist ICN adicional",
      type: "checks",
      options: [
        ["plateReady", "Prancha Macro + DIC pronta"],
        ["diagnosisReady", "Diagnose e etimologia redigidas"],
      ],
    },
    ...MORPH_STRUCTURES.map(st => ({
      key: `morph_${st.key}`,
      label: `${st.label} (${st.en}) — resumo compacto`,
      more: true,
    })),
    { key: "notes", label: "Notas taxonômicas / diagnose breve", type: "textarea" },
  ];

  const values = {
    name: taxon?.name || "",
    status: taxon?.status || "sp. nov. candidata",
    manuscriptId: taxon?.manuscriptId || "",
    hostSummary: taxon?.hostSummary || "",
    collectionIds: Array.isArray(taxon?.collectionIds) ? taxon.collectionIds : [],
    delimitationChecks: delimInit,
    holotypeCode: taxon?.holotypeCode || taxon?.holotype || "",
    exTypeCode: taxon?.exTypeCode || taxon?.exType || "",
    paratypes: taxon?.paratypes || "",
    mycobankId: taxon?.mycobankId || taxon?.mycobank || "",
    holotypeGenbank: taxon?.holotypeGenbank || taxon?.genbank || "",
    icnChecks: icnInit,
    notes: taxon?.notes || "",
    ...Object.fromEntries(MORPH_STRUCTURES.map(st => [`morph_${st.key}`, morphMap[st.key]?.formatted || ""])),
  };

  openModal({
    title: isEdit ? `Editar táxon — ${taxon.name}` : "Nova espécie candidata",
    fields,
    values,
    dirtyLists: ["taxa"],
    saveViews: ["pesquisa", "hoje", "manu", "dash"],
    onOpen: wrap => {
      const det = wrap.querySelector("details.mais-campos");
      if (det) {
        const sum = det.querySelector("summary");
        if (sum) sum.textContent = "Morfometria salva (resumos compactos ImageJ2)";
        if (hasSavedMorph) det.open = true;
      }
    },
    onSave: d => {
      const name = String(d.name || "").trim();
      if (!name) {
        toast("Preencha o nome de trabalho da espécie/táxon.");
        return false;
      }
      const delimSet = new Set(Array.isArray(d.delimitationChecks) ? d.delimitationChecks : []);
      const icnSet = new Set(Array.isArray(d.icnChecks) ? d.icnChecks : []);

      const asap = delimSet.has("asap");
      const mptp = delimSet.has("mptp");
      const bgmyc = delimSet.has("bgmyc");
      const morphology = delimSet.has("morphology");
      const ecology = delimSet.has("ecology");

      const nextMorphSummary = {};
      for (const st of MORPH_STRUCTURES) {
        const txt = String(d[`morph_${st.key}`] || "").trim();
        if (!txt) continue;
        const prev = morphMap[st.key];
        const parsedN = parseNFromFormatted(txt);
        const n = parsedN || (prev && prev.formatted === txt ? prev.n : 0);
        nextMorphSummary[st.key] = { formatted: txt, n };
      }

      const morphMeasurements = Object.entries(nextMorphSummary).map(([structure, v]) => ({
        structure,
        formatted: v.formatted,
        n: v.n,
      }));

      const mycobankId = String(d.mycobankId || "").trim();
      const holotypeGenbank = String(d.holotypeGenbank || "").trim();

      const payload = {
        name,
        status: d.status || "sp. nov. candidata",
        manuscriptId: String(d.manuscriptId || "").trim(),
        hostSummary: String(d.hostSummary || "").trim(),
        collectionIds: Array.isArray(d.collectionIds) ? [...new Set(d.collectionIds.filter(Boolean))] : [],
        asap,
        mptp,
        bgmyc,
        morphology,
        ecology,
        delimitation: { asap, mptp, bgmyc, morfologia: morphology, ecologia: ecology },
        holotypeCode: String(d.holotypeCode || "").trim(),
        exTypeCode: String(d.exTypeCode || "").trim(),
        paratypes: String(d.paratypes || "").trim(),
        plateReady: icnSet.has("plateReady"),
        diagnosisReady: icnSet.has("diagnosisReady"),
        mycobankId,
        mycobank: mycobankId,
        holotypeGenbank,
        genbank: holotypeGenbank,
        morphSummary: nextMorphSummary,
        morphMeasurements,
        notes: String(d.notes || "").trim(),
      };

      if (!Array.isArray(state.taxa)) state.taxa = [];
      if (isEdit) {
        Object.assign(taxon, payload);
        toast(`Táxon atualizado: ${name}.`);
      } else {
        state.taxa.push({ id: uid(), ...payload });
        toast(`Espécie candidata adicionada: ${name}.`);
      }
    },
    onDelete: isEdit ? () => {
      state.taxa = (state.taxa || []).filter(x => x && x.id !== taxon.id);
      toast("Táxon excluído.");
    } : undefined,
  });
}

/* ================= 3. Modal Formatador ImageJ2 (Results.csv / .tsv) ================= */

export function openImageJModal(taxonId = null) {
  const modal = $("#modal");
  const saveBtn = $("#modal-save");
  const cancelBtn = $("#modal-cancel");

  const restore = () => {
    if (saveBtn) saveBtn.style.display = "";
    if (cancelBtn) cancelBtn.textContent = "Cancelar";
    modal?.classList.remove("wide");
  };

  let lastResult = null;

  openModal({
    title: "Formatador Morfométrico ImageJ2",
    fields: [],
    onSave: () => "noop",
    onOpen: wrap => {
      if (saveBtn) saveBtn.style.display = "none";
      if (cancelBtn) cancelBtn.textContent = "Fechar";
      modal?.classList.add("wide");
      modal?.addEventListener("close", restore, { once: true });

      const taxaList = (state.taxa || []).filter(Boolean);
      const preTaxon = taxonId && taxaList.some(t => t.id === taxonId) ? taxonId : "";

      const box = document.createElement("div");
      box.style.display = "grid";
      box.style.gridTemplateColumns = "minmax(0, 1fr)";
      box.style.gap = "12px";
      box.style.minWidth = "0";
      box.innerHTML = `
        <div class="hint" style="font-size:12.5px; color:var(--muted);">
          Carregue ou cole um <b>Results.csv / .tsv</b> do <b>ImageJ2</b> (<code>Length</code>/<code>Width</code> ou <code>Major</code>/<code>Minor</code>). Apenas a string compacta + <code>n</code> é salva no táxon.
        </div>

        <div class="row2">
          <div class="field">
            <label for="ij-structure">Estrutura medida</label>
            <select id="ij-structure">
              ${MORPH_STRUCTURES.map(s => `<option value="${s.key}">${esc(s.label)} (${esc(s.en)})</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="ij-taxon">Salvar no táxon (opcional)</label>
            <select id="ij-taxon">
              <option value="">— apenas calcular / copiar —</option>
              ${taxaList.map(t => `<option value="${esc(t.id)}" ${t.id === preTaxon ? "selected" : ""}>${esc(t.name)}</option>`).join("")}
            </select>
          </div>
        </div>

        <div class="row2">
          <div class="field">
            <label for="ij-unit">Unidade</label>
            <select id="ij-unit">
              <option value="µm" selected>µm (micrômetros)</option>
              <option value="mm">mm (milímetros)</option>
            </select>
          </div>
          <div class="field">
            <label for="ij-decimals">Casas decimais</label>
            <select id="ij-decimals">
              <option value="0">0 (ex.: peritécios)</option>
              <option value="1" selected>1 (padrão Persoonia)</option>
              <option value="2">2 (estruturas finas)</option>
            </select>
          </div>
        </div>

        <label class="imagej-drop" data-ij-drop>
          <span><b>Arraste Results.csv / .tsv aqui</b> ou clique para escolher o arquivo</span>
          <input type="file" accept=".csv,.tsv,.txt" data-ij-file style="margin-top:6px;">
        </label>

        <div class="field">
          <label for="ij-csv">Ou cole o CSV / TSV do ImageJ2 diretamente</label>
          <textarea id="ij-csv" rows="5" placeholder=" ,Length,Width&#10;1,8.2,2.7&#10;2,8.5,2.8&#10;..."></textarea>
        </div>

        <div class="imagej-out" data-ij-out>
          <div class="coords" style="white-space:normal;">Aguardando dados CSV/TSV do ImageJ2…</div>
        </div>

        <div style="display:flex; flex-wrap:wrap; gap:8px; justify-content:flex-end; align-items:center;">
          <span class="coords" data-ij-saved style="margin-right:auto; white-space:normal;"></span>
          <button type="button" class="btn ghost sm" data-ij-copy disabled>Copiar resultado</button>
          <button type="button" class="btn primary sm" data-ij-save disabled>Salvar no táxon</button>
        </div>`;

      wrap.appendChild(box);

      const structEl = box.querySelector("#ij-structure");
      const taxonEl = box.querySelector("#ij-taxon");
      const unitEl = box.querySelector("#ij-unit");
      const decEl = box.querySelector("#ij-decimals");
      const dropEl = box.querySelector("[data-ij-drop]");
      const fileEl = box.querySelector("[data-ij-file]");
      const csvEl = box.querySelector("#ij-csv");
      const outEl = box.querySelector("[data-ij-out]");
      const savedEl = box.querySelector("[data-ij-saved]");
      const copyBtn = box.querySelector("[data-ij-copy]");
      const saveTaxonBtn = box.querySelector("[data-ij-save]");

      const fmtStatLine = (label, st, unit, dec) =>
        `<div><b>${esc(label)}:</b> min ${st.min.toFixed(dec)} · média ${st.mean.toFixed(dec)} ± ${st.sd.toFixed(dec)} · max ${st.max.toFixed(dec)} ${esc(unit)} (n = ${st.n})</div>`;

      const updateButtons = () => {
        const ok = Boolean(lastResult && lastResult.ok);
        copyBtn.disabled = !ok;
        saveTaxonBtn.disabled = !(ok && Boolean(taxonEl.value));
      };

      const recompute = () => {
        savedEl.textContent = "";
        const raw = csvEl.value;
        if (!raw.trim()) {
          lastResult = null;
          outEl.innerHTML = `<div class="coords" style="white-space:normal;">Aguardando dados CSV/TSV do ImageJ2…</div>`;
          updateButtons();
          return;
        }
        const unit = unitEl.value || "µm";
        const decimals = Number(decEl.value ?? 1);
        const res = parseImageJCSV(raw, { unit, decimals });
        lastResult = res;

        if (!res.ok) {
          outEl.innerHTML = `<div class="imp-note imp-warn">${esc(res.error || "Não foi possível ler as medidas.")}</div>`;
          updateButtons();
          return;
        }

        const nBadge = res.adequateN
          ? `<span class="badge b-good"><i></i>n = ${res.n} ≥ 20 ✓</span>`
          : `<span class="badge b-warn" style="white-space:normal;"><i></i>n = ${res.n} &lt; 20 (recomendado 20–50)</span>`;

        const statsLines = [];
        if (res.length && res.width) {
          statsLines.push(fmtStatLine(`Comprimento (${res.length.column})`, res.length, unit, decimals));
          statsLines.push(fmtStatLine(`Largura (${res.width.column})`, res.width, unit, decimals));
          if (res.qRatio) {
            statsLines.push(`<div><b>Razão Q (L/W):</b> ${esc(res.qRatio.formatted)} (SD = ${res.qRatio.sd.toFixed(2)})</div>`);
          }
        } else {
          statsLines.push(fmtStatLine(`Medida (${res.primaryColumn})`, res, unit, decimals));
        }

        const stMeta = MORPH_STRUCTURES.find(s => s.key === structEl.value);
        outEl.innerHTML = `
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-bottom:8px; min-width:0;">
            ${nBadge}
            <span class="coords" style="white-space:normal; overflow-wrap:anywhere;">${esc(stMeta?.label || structEl.value)} · pronto para Persoonia / Studies in Mycology</span>
          </div>
          <div style="font-size:12.5px; color:var(--ink-2); display:grid; gap:3px; margin-bottom:8px; min-width:0; overflow-wrap:anywhere;">
            ${statsLines.join("")}
          </div>
          <div class="imagej-code" data-ij-code>${esc(res.formatted)}</div>
          ${res.warnings?.length ? `<div class="coords" style="margin-top:6px; white-space:normal; overflow-wrap:anywhere; color:var(--serious); display:flex; align-items:flex-start; gap:5px;">${icon("alert", { size: 13 })}<span>${esc(res.warnings.join(" "))}</span></div>` : ""}`;

        updateButtons();
      };

      const readFile = file => {
        if (!file) return;
        file.text().then(txt => {
          csvEl.value = txt;
          recompute();
        }).catch(() => toast("Não foi possível ler o arquivo selecionado."));
      };

      fileEl.addEventListener("change", () => readFile(fileEl.files?.[0]));
      dropEl.addEventListener("dragover", ev => {
        ev.preventDefault();
        dropEl.classList.add("dragover");
      });
      dropEl.addEventListener("dragleave", () => dropEl.classList.remove("dragover"));
      dropEl.addEventListener("drop", ev => {
        ev.preventDefault();
        dropEl.classList.remove("dragover");
        const f = ev.dataTransfer?.files?.[0];
        if (f) readFile(f);
      });

      csvEl.addEventListener("input", recompute);
      structEl.addEventListener("change", recompute);
      unitEl.addEventListener("change", recompute);
      decEl.addEventListener("change", recompute);
      taxonEl.addEventListener("change", updateButtons);

      copyBtn.addEventListener("click", () => {
        if (!lastResult?.ok) return;
        copyTextSafe(
          lastResult.formatted,
          "Medidas formatadas copiadas (Persoonia / Studies in Mycology).",
          outEl.querySelector("[data-ij-code]"),
        );
      });

      saveTaxonBtn.addEventListener("click", () => {
        if (!lastResult?.ok) return;
        const targetId = taxonEl.value;
        const t = (state.taxa || []).find(x => x && x.id === targetId);
        if (!t) {
          toast("Selecione um táxon válido para salvar.");
          return;
        }
        const stKey = structEl.value;
        const stMeta = MORPH_STRUCTURES.find(s => s.key === stKey);
        const currentMorph = normalizeMorphSummary(t);
        currentMorph[stKey] = { formatted: lastResult.formatted, n: lastResult.n };
        t.morphSummary = currentMorph;
        t.morphMeasurements = Object.entries(currentMorph).map(([structure, v]) => ({
          structure,
          formatted: v.formatted,
          n: v.n,
        }));
        save({ dirtyLists: ["taxa"], views: ["pesquisa", "hoje", "manu", "dash"] });
        markDirty(["pesquisa", "hoje", "manu", "dash"]);
        renderDirty();
        savedEl.textContent = `✓ Salvo em ${t.name} (${stMeta?.label || stKey}, n = ${lastResult.n})`;
        toast(`Medidas de ${stMeta?.label || stKey} salvas em ${t.name}.`);
      });
    },
  });
}

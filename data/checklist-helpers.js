/**
 * Domínio estático e funções puras do Checklist Global (Tabela 1 do Apêndice),
 * delimitação integrativa de táxons, calibrações fósseis, BioGeoBEARS,
 * estratégias de Acesso Aberto (Manuscritos 1–3) e morfometria ImageJ2 (Fase 3).
 *
 * Módulo ES puro com ZERO dependências externas ou de DOM — importável
 * diretamente no navegador e em testes Node (`node --test`).
 */

/* ================= 1. Reinos Biogeográficos (BioGeoBEARS) ================= */

export const BIOGEOBEARS_REALMS = [
  {
    id: "NEO",
    code: "NEO",
    label: "Neotropical",
    shortLabel: "NEO",
    enLabel: "Neotropics",
    color: "#15803d",
    desc: "América do Sul, América Central, Caribe e sul do México — região focal do doutorado (Amazônia).",
  },
  {
    id: "NEA",
    code: "NEA",
    label: "Neártica",
    shortLabel: "NEA",
    enLabel: "Nearctic",
    color: "#2563eb",
    desc: "América do Norte temperada e boreal (Canadá e Estados Unidos).",
  },
  {
    id: "PAL",
    code: "PAL",
    label: "Paleártica",
    shortLabel: "PAL",
    enLabel: "Palearctic",
    color: "#7c3aed",
    desc: "Europa, Rússia, norte da Ásia e Leste Asiático temperado (Japão, Coreia e centro-norte da China).",
  },
  {
    id: "AFR",
    code: "AFR",
    label: "Afrotropical",
    shortLabel: "AFR",
    enLabel: "Afrotropics",
    color: "#d97706",
    desc: "África subsaariana (ex.: Gana, República Democrática do Congo) e Madagascar.",
  },
  {
    id: "ORI",
    code: "ORI",
    label: "Oriental / Indomalaia",
    shortLabel: "ORI",
    enLabel: "Oriental / Indomalaya",
    color: "#dc2626",
    desc: "Sul e Sudeste Asiático (Tailândia, sul/sudoeste subtropical da China, Índia e arquipélago malaio).",
  },
  {
    id: "AUS",
    code: "AUS",
    label: "Australásia",
    shortLabel: "AUS",
    enLabel: "Australasia",
    color: "#0891b2",
    desc: "Austrália, Nova Zelândia, Nova Guiné e ilhas adjacentes do Pacífico sudoeste.",
  },
];

/* ================= 2. Estratégias Ecológicas / Lifestyles ================= */

export const LIFESTYLES = [
  {
    id: "superficie",
    label: "Superfície (epígeo)",
    shortLabel: "Superfície",
    color: "#0d9488",
    desc: "Parasitismo acima do solo (0–2 m no sub-bosque ou dossel) em hospedeiros epígeos de Auchenorrhyncha, Heteroptera e Sternorrhyncha.",
  },
  {
    id: "subterraneo",
    label: "Subterrâneo (solo / ninfa)",
    shortLabel: "Subterrâneo",
    color: "#b45309",
    desc: "Endoparasitismo de hospedeiros subterrâneos no solo (principalmente ninfas de Cicadidae ou percevejos escavadores como Scaptocoris).",
  },
  {
    id: "yls_simbionte",
    label: "Simbionte / YLS",
    shortLabel: "YLS / Simbionte",
    color: "#7c3aed",
    desc: "Linhagens associadas a cochonilhas (Coccoidea) e cigarrinhas interpretadas como simbiontes leveduriformes (YLS) ou mutualistas nutricionais facultativos (Nikoh & Fukatsu 2000; Matsuura et al. 2018).",
  },
  {
    id: "indet",
    label: "Indeterminado",
    shortLabel: "Indet.",
    color: "#64748b",
    desc: "Microhabitat ou estratégia ecológica não especificada nos registros originais.",
  },
];

export const SUBORDERS = [
  "Auchenorrhyncha",
  "Heteroptera",
  "Sternorrhyncha",
  "Hemiptera (indet.)",
];

/* ================= 3. Calibrações Fósseis Obrigatórias (Obj. 3) ================= */

export const FOSSIL_CALIBRATIONS = [
  {
    id: "paleoophiocordyceps_ironomyiae",
    fossil: "Paleoophiocordyceps ironomyiae",
    label: "Paleoophiocordyceps ironomyiae (98,79 Ma)",
    ageMa: 98.79,
    ageText: "98,79 Ma (Cretáceo Médio / Cenomaniano — âmbar de Kachin, Myanmar)",
    clade: "Clado Ophiocordyceps sphecocephala + O. sobolifera",
    placement: "Stem / coroa do clado O. sphecocephala + O. sobolifera (Dataset 1 — MrBayes v3.2.7 IGR + birth-death)",
    targetTaxa: ["Ophiocordyceps sphecocephala", "Ophiocordyceps sobolifera"],
    requiredChecklistIds: ["o-sobolifera"],
    reference: "Zhuang, Araújo, Haelewaters, Luo & Tang 2025 (Proc. R. Soc. B 292: 20250407)",
    notes: "Calibração interna obrigatória para datação bayesiana de divergência (MrBayes v3.2.7, relógio relaxado IGR, rjMCMC, ESS > 200 no Tracer v1.7).",
  },
  {
    id: "eocene_ant_death_grip",
    fossil: "Folha do Eoceno com cicatriz de mordida mortal (Messel Pit)",
    label: "Folha do Eoceno — death-grip scar (~47 Ma)",
    ageMa: 47,
    ageText: "~47 Ma (Eoceno Médio — Messel, Alemanha)",
    clade: "Stem das linhagens hirsuteloides mirmecófilas",
    placement: "Stem das linhagens hirsuteloides associadas a formigas (clado O. unilateralis s.l.)",
    targetTaxa: ["Ophiocordyceps unilateralis s.l.", "Ophiocordyceps camponoti-rufipedis"],
    requiredChecklistIds: [],
    reference: "Hughes et al. 2011; Araújo & Hughes 2019",
    notes: "Segunda calibração interna obrigatória no Dataset 1 multi-locus; exige inclusão de representantes mirmecófilos hirsuteloides no alinhamento de gênero.",
  },
];

/* ================= 4. Estratégias de Acesso Aberto (OA) ================= */

export const OA_STRATEGIES = [
  {
    id: "capes_padict",
    label: "CAPES/PADICT (Portaria 120/2024)",
    shortLabel: "CAPES/PADICT",
    tone: "b-good",
    costNote: "APC coberta por acordo transformativo CAPES/PADICT (Portaria CAPES nº 120/2024).",
    desc: "Prioritária para periódicos de editoras participantes dos acordos transformativos do Portal de Periódicos CAPES.",
  },
  {
    id: "lmic_waiver",
    label: "Isenção/desconto LMIC",
    shortLabel: "Waiver LMIC",
    tone: "b-good",
    costNote: "Isenção total ou desconto institucional de APC para autores do Brasil/LMIC.",
    desc: "Solicitação de waiver/desconto junto ao corpo editorial ou sociedade científica.",
  },
  {
    id: "diamond_oa",
    label: "Acesso Aberto sem APC (Diamond/Sociedade)",
    shortLabel: "Diamond OA",
    tone: "b-good",
    costNote: "US$ 0 — Acesso Aberto sem cobrança de APC para autores.",
    desc: "Periódicos Diamond OA mantidos por institutos ou sociedades micológicas (ex.: Persoonia, Westerdijk Institute).",
  },
  {
    id: "apc_grant",
    label: "APC via grant",
    shortLabel: "APC via grant",
    tone: "b-blue",
    costNote: "APC custeada via projeto de fomento (Villum Fonden / FAPEAM / CNPq).",
    desc: "Pagamento de taxa de publicação previsto em rubrica de fomento ativo.",
  },
  {
    id: "hybrid",
    label: "Híbrido / assinatura",
    shortLabel: "Híbrido",
    tone: "b-warn",
    costNote: "US$ 0 — publicação por assinatura + autoarquivamento (Green OA).",
    desc: "Via tradicional sem APC, com depósito de versão aceita (preprint/postprint) em repositório institucional.",
  },
];

/* ================= 5. Templates dos Manuscritos 1–3 (Proposta) ================= */

export const MANUSCRIPT_TEMPLATES = [
  {
    id: "ms1",
    number: 1,
    title: "Hemiptera-associated Ophiocordyceps of Amazonia: new species and an integrative taxonomic treatment",
    shortTitle: "MS 1 · Taxonomia Integrativa (Amazônia)",
    period: "Ano 2–3 (2027–2029)",
    quarters: ["2027Q3", "2027Q4", "2028Q1", "2028Q2", "2028Q3", "2028Q4", "2029Q1"],
    objectives: ["Objetivo 1 (Taxonomia integrativa)", "Objetivo 2 (Coleção de culturas vivas)"],
    hypotheses: ["H1 (subamostragem vs. raridade real na Amazônia)"],
    journals: "Studies in Mycology; Persoonia; IMA Fungus; Fungal Diversity; MycoKeys",
    defaultOaStrategy: "diamond_oa",
    targetJournals: [
      {
        name: "Studies in Mycology",
        oaStrategy: "diamond_oa",
        oaNote: "Westerdijk Fungal Biodiversity Institute — referência para tratamentos monográficos; confirmar política Diamond OA / isenção.",
      },
      {
        name: "Persoonia",
        oaStrategy: "diamond_oa",
        oaNote: "Diamond OA (Westerdijk Institute & Naturalis) — sem cobrança de APC.",
      },
      {
        name: "IMA Fungus",
        oaStrategy: "capes_padict",
        oaNote: "BMC / Springer Nature — verificar elegibilidade CAPES/PADICT (Portaria 120/2024) ou waiver LMIC.",
      },
      {
        name: "Fungal Diversity",
        oaStrategy: "capes_padict",
        oaNote: "Springer Nature — elegível a acordo CAPES/PADICT ou via híbrida sem APC.",
      },
      {
        name: "MycoKeys",
        oaStrategy: "lmic_waiver",
        oaNote: "Pensoft — acesso aberto; solicitar desconto/waiver institucional ou custeio via grant.",
      },
    ],
    readinessCriteria: [
      { id: "spp_nov_delimited", label: "Espécies candidatas delimitadas por ≥2 métodos (ASAP/mPTP/bGMYC) + morfologia (n ≥ 20–50)" },
      { id: "holotypes_mycobank", label: "Holótipos designados (INPA), descrições ICN e números MycoBank (MB#) registrados" },
      { id: "extype_cultures", label: "Culturas ex-type validadas por sequência e depositadas na coleção INPA-Fungos" },
      { id: "five_locus_genbank", label: "Acessos GenBank depositados para os 5 loci (SSU, LSU, TEF1-α, RPB1, RPB2)" },
    ],
    scope: "Primeiro tratamento taxonômico integrativo de Ophiocordyceps associados a Hemiptera na Amazônia, integrando morfometria ImageJ2 (20–50 medidas), delimitação ASAP/mPTP/bGMYC, material de herbário (INPA, FLOR, IAN, K, C, CBS) e culturas vivas validadas.",
  },
  {
    id: "ms2",
    number: 2,
    title: "Origin, diversification, and dispersal of Hemiptera-associated Ophiocordyceps",
    shortTitle: "MS 2 · Filogenômica, Datação & Biogeografia",
    period: "Ano 3–4 (2028–2030)",
    quarters: ["2028Q3", "2028Q4", "2029Q1", "2029Q2", "2029Q3", "2029Q4", "2030Q1"],
    objectives: ["Objetivo 3 (Filogenia genômica datada)", "Objetivo 4 (Estados ancestrais, BioGeoBEARS & difusão)"],
    hypotheses: ["H2 (múltiplas origens independentes do parasitismo em Hemiptera)"],
    journals: "Molecular Phylogenetics and Evolution; Systematic Biology; Journal of Biogeography; Persoonia",
    defaultOaStrategy: "capes_padict",
    targetJournals: [
      {
        name: "Molecular Phylogenetics and Evolution",
        oaStrategy: "capes_padict",
        oaNote: "Elsevier — verificar cota CAPES/PADICT (Portaria 120/2024) ou via híbrida sem APC.",
      },
      {
        name: "Systematic Biology",
        oaStrategy: "capes_padict",
        oaNote: "Oxford University Press / SSB — acordo CAPES/PADICT, waiver ou híbrido.",
      },
      {
        name: "Journal of Biogeography",
        oaStrategy: "capes_padict",
        oaNote: "Wiley — elegível a acordo transformativo CAPES/PADICT (Portaria 120/2024).",
      },
      {
        name: "Persoonia",
        oaStrategy: "diamond_oa",
        oaNote: "Diamond OA (Westerdijk Institute & Naturalis) — sem cobrança de APC.",
      },
    ],
    readinessCriteria: [
      { id: "dataset1_checklist", label: "Dataset 1 multi-locus cobrindo o checklist global (40 espécies) + grupos externos de Ophiocordycipitaceae" },
      { id: "fossil_calibrations", label: "Clados das 2 calibrações fósseis incluídos (P. ironomyiae 98,79 Ma e folha Eoceno ~47 Ma; MrBayes ESS > 200)" },
      { id: "dataset2_genomes", label: "Dataset 2 genômico (ortólogos single-copy OrthoFinder, IQ-TREE2 + ASTRAL-III + gCF)" },
      { id: "biogeobears_rrw", label: "Reconstrução ancestral (phytools), BioGeoBEARS (DEC/DIVALIKE/BAYAREALIKE em 6 reinos) e difusão contínua BEAST2 RRW" },
    ],
    scope: "Reconstrução temporal e filogenômica de Ophiocordyceps associados a Hemiptera, testando múltiplas origens independentes de uso de hospedeiros (phytools), história biogeográfica global em 6 reinos (BioGeoBEARS) e dispersão neotropical contínua (BEAST2 RRW / seraphim).",
  },
  {
    id: "ms3",
    number: 3,
    title: "Cospeciation or host switching? Investigating cophylogenetic signals between Hemiptera-associated Ophiocordyceps and their hosts",
    shortTitle: "MS 3 · Cofilogenia & Troca de Hospedeiro",
    period: "Ano 4 (2029–2030)",
    quarters: ["2029Q2", "2029Q3", "2029Q4", "2030Q1", "2030Q2"],
    objectives: ["Objetivo 3 (Genomas pareados)", "Objetivo 5 (Congruência filogenética e coevolução)"],
    hypotheses: ["H3 (diversificação moldada mais por host switching do que por cospeciação estrita)"],
    journals: "Evolution; Systematic Biology; Journal of Evolutionary Biology; Molecular Ecology",
    defaultOaStrategy: "capes_padict",
    targetJournals: [
      {
        name: "Evolution",
        oaStrategy: "capes_padict",
        oaNote: "Oxford University Press / SSE — verificar acordo CAPES/PADICT (Portaria 120/2024) ou via híbrida.",
      },
      {
        name: "Systematic Biology",
        oaStrategy: "capes_padict",
        oaNote: "Oxford University Press / SSB — acordo CAPES/PADICT, waiver ou híbrido.",
      },
      {
        name: "Journal of Evolutionary Biology",
        oaStrategy: "capes_padict",
        oaNote: "Oxford University Press / ESEB — acordo CAPES/PADICT ou híbrido.",
      },
      {
        name: "Molecular Ecology",
        oaStrategy: "capes_padict",
        oaNote: "Wiley — elegível a acordo transformativo CAPES/PADICT (Portaria 120/2024).",
      },
    ],
    readinessCriteria: [
      { id: "paired_genomes", label: "Pares genômicos fungo (hypocreales_odb12.2) + hospedeiro (hemiptera_odb12.2) em nível de cadáver individual" },
      { id: "paco_global", label: "Teste global simétrico PACo (R² = 1 − m²; limiar 0,25) sobre distribuições posteriores" },
      { id: "empress_dtl", label: "Reconciliação baseada em eventos eMPRess (DTL) + análise de sensibilidade em 10 regimes de custo" },
      { id: "random_tapas", label: "Controle de múltiplos indivíduos por hospedeiro via Random TaPas (Rtapas)" },
    ],
    scope: "Avaliação da congruência filogenética entre Ophiocordyceps e seus hospedeiros Hemiptera pareados no nível do indivíduo (genomas ~25× via BUSCO/IQ-TREE2), combinando PACo, eMPRess (10 regimes de custo) e Random TaPas.",
  },
];

/* ================= 6. Métodos de Delimitação Integrativa ================= */

export const DELIMITATION_METHODS = [
  {
    id: "asap",
    label: "ASAP (TEF1-α)",
    shortLabel: "ASAP",
    category: "molecular",
    desc: "Particionamento por distância genética em TEF1-α (Assemble Species by Automatic Partitioning).",
  },
  {
    id: "mptp",
    label: "mPTP (ML)",
    shortLabel: "mPTP",
    category: "molecular",
    desc: "Delimitação coalescente baseada em topologia de Máxima Verossimilhança (IQ-TREE2).",
  },
  {
    id: "bgmyc",
    label: "bGMYC (PP > 0.5 / 0.9)",
    shortLabel: "bGMYC",
    category: "molecular",
    desc: "Delimitação bayesiana GMYC sobre árvores ultramétricas posteriores (limiares PP > 0,5 e PP > 0,9).",
  },
  {
    id: "morfologia",
    label: "Morfologia (n ≥ 20–50)",
    shortLabel: "Morfologia",
    category: "fenotipica",
    desc: "Corroboração macro e micromorfológica em ImageJ2 (20–50 medições por estrutura em ácido lático / DIC).",
  },
  {
    id: "ecologia",
    label: "Hospedeiro / Ecologia",
    shortLabel: "Hospedeiro",
    category: "ecologica",
    desc: "Especificidade de hospedeiro (subordem/família de Hemiptera), postura de fixação e microhabitat.",
  },
];

/* ================= Helpers internos puros ================= */

const LOCUS_KEYS = ["ssu", "lsu", "tef1", "rpb1", "rpb2"];
const GENOME_READY_VALUES = new Set(["montado", "sequenciado", "busco ok", "funannotate", "genbank", "sim", "yes", "ok", "disponivel", "disponível", "publicado"]);
const NEGATIVE_VALUES = new Set(["", "nao", "não", "no", "none", "n/a", "na", "nd", "false", "0", "-", "--", "ausente", "pendente", "nao tentado", "não tentado", "falhou", "inconclusivo", "refutado"]);
const HOLOTYPE_RE = /hol[oó]tip/i;
const ANY_TYPE_RE = /(hol[oó]tip|is[oó]tip|par[aá]tip|ep[ií]tip|lect[oó]tip|ne[oó]tip|s[ií]ntip|type)/i;

function stripAccents(s) {
  return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function normLow(s) {
  return stripAccents(s).toLowerCase().trim();
}

function cleanStr(v) {
  const s = String(v ?? "").trim();
  return NEGATIVE_VALUES.has(normLow(s)) ? "" : s;
}

function isTruthyEvidence(v) {
  if (v === true) return true;
  if (v === false || v == null) return false;
  if (typeof v === "number") return Number.isFinite(v) && v > 0;
  if (typeof v === "string") return !NEGATIVE_VALUES.has(normLow(v));
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.values(v).some(isTruthyEvidence);
  return false;
}

function isGenomeAvailable(v) {
  if (v === true) return true;
  if (v === false || v == null) return false;
  const s = normLow(v);
  if (!s || NEGATIVE_VALUES.has(s) || s === "enviado" || s === "planejado") return false;
  if (GENOME_READY_VALUES.has(s)) return true;
  // Acessos NCBI/BioProject/Assembly (GCA_, GCF_, PRJNA, JAA..., etc.) ou texto informativo
  return /^(gca_|gcf_|prjna|samn|j[a-z]{2,5}\d)/i.test(s) || s.length >= 3;
}

function normalizeMetaLookup(metaMap) {
  const out = new Map();
  if (!metaMap) return out;
  if (metaMap instanceof Map) {
    metaMap.forEach((v, k) => { if (k && v && typeof v === "object") out.set(String(k), v); });
    return out;
  }
  if (Array.isArray(metaMap)) {
    metaMap.forEach(item => {
      if (!item || typeof item !== "object") return;
      const key = item.speciesId || item.checklistId || item.id;
      if (key) out.set(String(key), item);
    });
    return out;
  }
  if (typeof metaMap === "object") {
    Object.entries(metaMap).forEach(([k, v]) => {
      if (k && v && typeof v === "object") out.set(String(k), v);
    });
  }
  return out;
}

function extractEpithet(speciesName) {
  const parts = normLow(speciesName).replace(/^o\.\s*/, "ophiocordyceps ").split(/\s+/).filter(Boolean);
  if (parts.length < 2) return "";
  return parts[1].replace(/[^a-z-]/g, "");
}

function matchesSpeciesRecord(sp, epithet, rec) {
  if (!rec || typeof rec !== "object") return false;
  if (rec.checklistId && rec.checklistId === sp.id) return true;
  if (rec.speciesId && rec.speciesId === sp.id) return true;
  const rawId = String(rec.currentId || rec.species || rec.taxon || "").trim();
  if (!rawId || !epithet) return false;
  // Não confundir espécies novas provisórias ("sp. nov.") com espécies descritas existentes
  if (/\bsp\.?\s*nov\.?\b/i.test(rawId)) return false;
  const normId = normLow(rawId).replace(/[().,;:/]+/g, " ").replace(/\s+/g, " ").trim();
  // Aceita "ophiocordyceps [cf/aff/nr] <epíteto>" ou "o [cf/aff/nr] <epíteto>"
  const epPattern = epithet.replace(/-/g, "[\\s-]+");
  const re = new RegExp(`^(?:ophiocordyceps|o)\\s+(?:(?:cf|aff|nr)\\s+)?${epPattern}(?:\\s|$)`, "i");
  return re.test(normId);
}

/* ================= 7. Pure Helper: matchSpeciesToRecords ================= */

/**
 * Cruza uma espécie do checklist global com coleções de campo (`collections`)
 * e amostras de herbário (`samples`) pelo ID explícito ou pelo binômio em `currentId`.
 */
export function matchSpeciesToRecords(speciesItem, collections = [], samples = []) {
  const colls = Array.isArray(collections) ? collections : [];
  const samps = Array.isArray(samples) ? samples : [];
  if (!speciesItem || typeof speciesItem !== "object") {
    return { collections: [], samples: [], total: 0 };
  }
  const epithet = extractEpithet(speciesItem.species || "");
  const matchedColls = colls.filter(c => matchesSpeciesRecord(speciesItem, epithet, c));
  const matchedSamps = samps.filter(s => matchesSpeciesRecord(speciesItem, epithet, s));
  return {
    collections: matchedColls,
    samples: matchedSamps,
    total: matchedColls.length + matchedSamps.length,
  };
}

/* ================= 8. Pure Helper: summarizeChecklist ================= */

/**
 * Resume estatísticas globais e locais do checklist de 40 espécies:
 * contagens por subordem, reino BioGeoBEARS, registros neotropicais,
 * estilo de vida, cobertura GenBank / 5 loci / genoma, exames de tipos
 * e cruzamento com vouchers locais (`collections` + `samples`).
 */
export function summarizeChecklist(speciesList = [], metaMap = {}, collections = [], samples = []) {
  const list = Array.isArray(speciesList)
    ? speciesList
    : (Array.isArray(speciesList?.species) ? speciesList.species : []);
  const metaLookup = normalizeMetaLookup(metaMap);
  const colls = Array.isArray(collections) ? collections : [];
  const samps = Array.isArray(samples) ? samples : [];

  const bySuborder = Object.fromEntries(SUBORDERS.map(s => [s, 0]));
  const byRealm = Object.fromEntries(BIOGEOBEARS_REALMS.map(r => [r.code, 0]));
  const byLifestyle = Object.fromEntries(LIFESTYLES.map(l => [l.id, 0]));
  const lociCoverage = Object.fromEntries(LOCUS_KEYS.map(k => [k, 0]));

  let neotropicalCount = 0;
  const neotropicalIds = [];
  let annotatedCount = 0;
  let withGenbank = 0;
  let withFullFiveLoci = 0;
  let withGenome = 0;
  let withTypeExamined = 0;
  let matchedSpeciesCount = 0;
  let matchedCollectionsCount = 0;
  let matchedSamplesCount = 0;
  const matchesBySpecies = {};

  for (const sp of list) {
    if (!sp || typeof sp !== "object") continue;

    // Subordem
    const sub = sp.suborder || "Hemiptera (indet.)";
    bySuborder[sub] = (bySuborder[sub] || 0) + 1;

    // Reinos BioGeoBEARS
    const realms = Array.isArray(sp.realms) ? [...new Set(sp.realms)] : [];
    for (const code of realms) {
      if (code in byRealm) byRealm[code] += 1;
      else if (code) byRealm[code] = (byRealm[code] || 0) + 1;
    }

    // Neotropical
    if (sp.neotropical === true || realms.includes("NEO")) {
      neotropicalCount += 1;
      if (sp.id) neotropicalIds.push(sp.id);
    }

    // Estilo de vida
    const life = sp.lifestyle && sp.lifestyle in byLifestyle ? sp.lifestyle : "indet";
    byLifestyle[life] = (byLifestyle[life] || 0) + 1;

    // Anotações do usuário (`checklistMeta`) + cruzamento local
    const meta = sp.id ? metaLookup.get(sp.id) : null;
    const match = matchSpeciesToRecords(sp, colls, samps);
    if (sp.id) matchesBySpecies[sp.id] = match;

    if (match.total > 0) {
      matchedSpeciesCount += 1;
      matchedCollectionsCount += match.collections.length;
      matchedSamplesCount += match.samples.length;
    }

    // Verifica se há alguma anotação relevante neste táxon
    const hasMetaAnnotation = Boolean(
      meta && (
        isTruthyEvidence(meta.genbank) ||
        meta.hasGenbank === true ||
        isGenomeAvailable(meta.genome) ||
        isGenomeAvailable(meta.genomeStatus) ||
        isTruthyEvidence(meta.genomeAccession) ||
        meta.hasGenome === true ||
        isTruthyEvidence(meta.typeExamined) ||
        isTruthyEvidence(meta.typeHerbarium) ||
        isTruthyEvidence(meta.notes) ||
        isTruthyEvidence(meta.loci) ||
        LOCUS_KEYS.some(k => isTruthyEvidence(meta[k]))
      )
    );
    if (hasMetaAnnotation) annotatedCount += 1;

    // Cobertura por locus (5 loci)
    const metaLociArr = Array.isArray(meta?.loci) ? meta.loci.map(normLow) : [];
    let coveredLociForSp = 0;
    for (const k of LOCUS_KEYS) {
      const hasInMeta = Boolean(
        isTruthyEvidence(meta?.[k]) ||
        isTruthyEvidence(meta?.loci?.[k]) ||
        metaLociArr.includes(k)
      );
      const hasInLocal = match.collections.some(c => normLow(c?.[k]) === "sequenciado");
      if (hasInMeta || hasInLocal) {
        lociCoverage[k] += 1;
        coveredLociForSp += 1;
      }
    }
    if (coveredLociForSp === LOCUS_KEYS.length) withFullFiveLoci += 1;

    // Cobertura GenBank (anotação global OU voucher local com acesso/sequência)
    const hasGenbank = Boolean(
      meta?.hasGenbank === true ||
      isTruthyEvidence(meta?.genbank) ||
      coveredLociForSp > 0 ||
      match.collections.some(c => cleanStr(c?.genbank)) ||
      match.samples.some(s => cleanStr(s?.genbank))
    );
    if (hasGenbank) withGenbank += 1;

    // Cobertura genômica
    const hasGenome = Boolean(
      meta?.hasGenome === true ||
      isGenomeAvailable(meta?.genome) ||
      isGenomeAvailable(meta?.genomeStatus) ||
      isTruthyEvidence(meta?.genomeAccession) ||
      match.collections.some(c => isGenomeAvailable(c?.genome))
    );
    if (hasGenome) withGenome += 1;

    // Tipo examinado
    const hasTypeExam = Boolean(
      meta?.typeExamined === true ||
      isTruthyEvidence(meta?.typeExamined) ||
      match.samples.some(s => ANY_TYPE_RE.test(String(s?.typeStatus || "")))
    );
    if (hasTypeExam) withTypeExamined += 1;
  }

  return {
    total: list.length,
    bySuborder,
    byRealm,
    neotropicalCount,
    neotropicalIds,
    byLifestyle,
    annotatedCount,
    genbankCoverage: {
      withGenbank,
      withFullFiveLoci,
      withGenome,
      withTypeExamined,
      loci: lociCoverage,
      pctGenbank: list.length ? Math.round((withGenbank / list.length) * 100) : 0,
      pctGenome: list.length ? Math.round((withGenome / list.length) * 100) : 0,
    },
    matchedLocal: {
      speciesCount: matchedSpeciesCount,
      collectionsCount: matchedCollectionsCount,
      samplesCount: matchedSamplesCount,
      totalVouchers: matchedCollectionsCount + matchedSamplesCount,
      bySpecies: matchesBySpecies,
    },
  };
}

/* ================= 9. Pure Helper: parseImageJCSV ================= */

function detectTableDelim(headerLine) {
  const candidates = ["\t", ";", ","];
  let best = ",";
  let bestCount = 0;
  for (const d of candidates) {
    const count = headerLine.split(d).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = d;
    }
  }
  return best;
}

function parseDelimitedRows(text, delim) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows.filter(r => r.some(cell => cell !== ""));
}

function parseNumCell(raw, allowCommaDecimal) {
  if (raw == null) return NaN;
  let s = String(raw).trim();
  if (!s) return NaN;
  if (allowCommaDecimal) s = s.replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function computeNumericStats(values) {
  const nums = values.filter(v => Number.isFinite(v));
  const n = nums.length;
  if (!n) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[n - 1];
  const sum = nums.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;
  const variance = n > 1
    ? nums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1)
    : 0;
  const sd = Math.sqrt(variance);
  const mid = Math.floor(n / 2);
  const median = n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return {
    n,
    min: +min.toFixed(4),
    max: +max.toFixed(4),
    mean: +mean.toFixed(4),
    sd: +sd.toFixed(4),
    median: +median.toFixed(4),
    meanMinusSd: +(mean - sd).toFixed(4),
    meanPlusSd: +(mean + sd).toFixed(4),
  };
}

/**
 * Formata uma estatística numérica no padrão micológico de *Persoonia* /
 * *Studies in Mycology*: `(min–)mean−SD–mean+SD(–max)`.
 */
export function formatMycoRange(stats, decimals = 1) {
  if (!stats || !Number.isFinite(stats.mean)) return "";
  const d = Number.isInteger(decimals) && decimals >= 0 ? decimals : 1;
  const min = stats.min;
  const max = stats.max;
  const lo = Math.max(min, stats.mean - (stats.sd || 0));
  const hi = Math.min(max, stats.mean + (stats.sd || 0));
  const fMin = min.toFixed(d);
  const fLo = lo.toFixed(d);
  const fHi = hi.toFixed(d);
  const fMax = max.toFixed(d);
  const core = fLo === fHi ? fLo : `${fLo}–${fHi}`;
  const left = fMin !== fLo ? `(${fMin}–)` : "";
  const right = fMax !== fHi ? `(–${fMax})` : "";
  return `${left}${core}${right}`;
}

const INDEX_HEADER_RE = /^(?:|#|row|index|idx|n|no\.?|id|slice|frame|label|name|filename|arquivo)$/i;

function pickPreferredColumn(colMap, patterns) {
  const entries = Object.entries(colMap);
  for (const re of patterns) {
    const found = entries.find(([name]) => re.test(normLow(name)));
    if (found) return found[0];
  }
  return null;
}

/**
 * Faz parsing de um `Results.csv` exportado pelo ImageJ2 (ou tabela TSV /
 * ponto-e-vírgula do Excel pt-BR com `Length`, `Width`, `Major`, `Minor`,
 * `Area` ou colunas numéricas), calcula `n`, `min`, `max`, `mean`, `sd`,
 * `qRatio` (razão L/W pareada por linha) e gera a string pronta para
 * publicação em *Persoonia* / *Studies in Mycology*:
 * `(min–)mean−SD–mean+SD(–max) µm (n = X)`.
 */
export function parseImageJCSV(csvText, opts = {}) {
  const unit = opts.unit ?? "µm";
  const decimals = opts.decimals ?? 1;
  const qDecimals = opts.qDecimals ?? 2;
  const cleaned = String(csvText ?? "").replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    return {
      ok: false,
      error: "Conteúdo CSV vazio.",
      n: 0,
      min: null,
      max: null,
      mean: null,
      sd: null,
      length: null,
      width: null,
      area: null,
      qRatio: null,
      columns: {},
      unit,
      adequateN: false,
      formatted: "",
      warnings: [],
    };
  }

  const firstLine = cleaned.split(/\r?\n/)[0] || "";
  const delim = opts.delim || detectTableDelim(firstLine);
  const allowCommaDecimal = delim !== ",";
  const rows = parseDelimitedRows(cleaned, delim);
  if (!rows.length) {
    return {
      ok: false,
      error: "Nenhuma linha válida encontrada no CSV.",
      n: 0,
      min: null,
      max: null,
      mean: null,
      sd: null,
      length: null,
      width: null,
      area: null,
      qRatio: null,
      columns: {},
      unit,
      adequateN: false,
      formatted: "",
      warnings: [],
    };
  }

  // Detecta se a primeira linha é cabeçalho (contém ao menos uma célula não-numérica não-vazia)
  const firstRowHasHeader = rows[0].some(cell => cell !== "" && !Number.isFinite(parseNumCell(cell, allowCommaDecimal)));
  const maxCols = Math.max(...rows.map(r => r.length));
  const headers = firstRowHasHeader
    ? Array.from({ length: maxCols }, (_, i) => (rows[0][i] ?? "").trim())
    : Array.from({ length: maxCols }, (_, i) => (maxCols === 2 ? (i === 0 ? "Length" : "Width") : `Col${i + 1}`));
  const dataRows = firstRowHasHeader ? rows.slice(1) : rows;

  // Extrai valores numéricos preservando o índice da linha (para parear L/W no cálculo de Q)
  const rawByCol = {};
  const columns = {};
  for (let colIdx = 0; colIdx < headers.length; colIdx++) {
    const rawHeader = headers[colIdx];
    const colName = rawHeader || (colIdx === 0 ? "" : `Col${colIdx + 1}`);
    // Ignora coluna de índice vazia do ImageJ2 (ex.: " ,Area,Mean,Length")
    if (INDEX_HEADER_RE.test(normLow(colName))) continue;

    const perRow = dataRows.map(r => parseNumCell(r[colIdx], allowCommaDecimal));
    const valid = perRow.filter(Number.isFinite);
    if (!valid.length) continue;

    const stats = computeNumericStats(valid);
    const range = formatMycoRange(stats, decimals);
    columns[colName] = {
      ...stats,
      range,
      formatted: `${range} ${unit} (n = ${stats.n})`,
    };
    rawByCol[colName] = perRow;
  }

  const colNames = Object.keys(columns);
  if (!colNames.length) {
    return {
      ok: false,
      error: "Nenhuma coluna numérica de medição encontrada.",
      n: 0,
      min: null,
      max: null,
      mean: null,
      sd: null,
      length: null,
      width: null,
      area: null,
      qRatio: null,
      columns: {},
      unit,
      adequateN: false,
      formatted: "",
      warnings: [],
    };
  }

  const lengthKey = pickPreferredColumn(columns, [
    /^length$/, /^comprimento$/, /^len$/, /^comp$/, /^l$/,
    /length|comprimento/, /^major$/, /^feret$/,
  ]);
  const widthKey = pickPreferredColumn(columns, [
    /^width$/, /^largura$/, /^wid$/, /^larg$/, /^w$/,
    /width|largura/, /^minor$/, /^minferet$/,
  ]);
  const areaKey = pickPreferredColumn(columns, [/^area$/, /^área$/, /area/]);

  const lengthStats = lengthKey ? { column: lengthKey, ...columns[lengthKey] } : null;
  const widthStats = widthKey && widthKey !== lengthKey ? { column: widthKey, ...columns[widthKey] } : null;
  const areaStats = areaKey ? { column: areaKey, ...columns[areaKey] } : null;

  // Razão Q = Comprimento / Largura pareada linha a linha
  let qRatio = null;
  if (lengthKey && widthKey && lengthKey !== widthKey) {
    const lVals = rawByCol[lengthKey] || [];
    const wVals = rawByCol[widthKey] || [];
    const qs = [];
    for (let i = 0; i < Math.min(lVals.length, wVals.length); i++) {
      if (Number.isFinite(lVals[i]) && Number.isFinite(wVals[i]) && lVals[i] > 0 && wVals[i] > 0) {
        qs.push(lVals[i] / wVals[i]);
      }
    }
    const qStats = computeNumericStats(qs);
    if (qStats) {
      qRatio = {
        ...qStats,
        range: `${qStats.min.toFixed(qDecimals)}–${qStats.max.toFixed(qDecimals)}`,
        formatted: `Q = ${qStats.min.toFixed(qDecimals)}–${qStats.max.toFixed(qDecimals)}, Qav = ${qStats.mean.toFixed(qDecimals)}`,
      };
    }
  }

  const primaryKey = lengthKey || colNames[0];
  const primary = columns[primaryKey];

  let formatted = "";
  if (lengthStats && widthStats) {
    const nPair = qRatio ? qRatio.n : Math.min(lengthStats.n, widthStats.n);
    const qPart = qRatio ? `; ${qRatio.formatted}` : "";
    formatted = `${lengthStats.range} × ${widthStats.range} ${unit} (n = ${nPair}${qPart})`;
  } else {
    formatted = `${primary.range} ${unit} (n = ${primary.n})`;
  }

  const effectiveN = (lengthStats && widthStats && qRatio) ? qRatio.n : primary.n;
  const warnings = [];
  if (effectiveN < 20) {
    warnings.push(`Amostra abaixo do mínimo da proposta (n = ${effectiveN} < 20; recomendado 20–50 medições por estrutura).`);
  }

  return {
    ok: true,
    error: null,
    delim,
    primaryColumn: primaryKey,
    n: effectiveN,
    min: primary.min,
    max: primary.max,
    mean: primary.mean,
    sd: primary.sd,
    median: primary.median,
    length: lengthStats,
    width: widthStats,
    area: areaStats,
    qRatio,
    columns,
    unit,
    adequateN: effectiveN >= 20,
    formatted,
    warnings,
  };
}

/* ================= 10. Pure Helper: evaluateTaxonReadiness ================= */

function resolveDelimitationFlags(taxon) {
  const src = taxon?.delimitation;
  const out = {};
  if (Array.isArray(src)) {
    const set = new Set(src.map(normLow));
    for (const m of DELIMITATION_METHODS) {
      out[m.id] = set.has(m.id) || set.has(normLow(m.label)) || set.has(normLow(m.shortLabel));
    }
    return out;
  }
  const obj = src && typeof src === "object" ? src : {};
  for (const m of DELIMITATION_METHODS) {
    const raw = obj[m.id] !== undefined ? obj[m.id] : taxon?.[m.id];
    out[m.id] = isTruthyEvidence(raw);
  }
  // Suporta bGMYC numérico via `bgmycPP` (PP > 0.5 já dá suporte na proposta)
  if (!out.bgmyc && typeof taxon?.bgmycPP === "number" && taxon.bgmycPP > 0.5) {
    out.bgmyc = true;
  }
  return out;
}

function evaluateMorphology(taxon, morphFlag) {
  let structuresCount = 0;
  let adequateCount = 0;

  if (Array.isArray(taxon?.morphMeasurements)) {
    for (const entry of taxon.morphMeasurements) {
      if (!entry || typeof entry !== "object") continue;
      const n = Number(entry.n || 0);
      if (n > 0 || cleanStr(entry.formatted)) {
        structuresCount += 1;
        if (n >= 20) adequateCount += 1;
      }
    }
  } else if (taxon?.morphology && typeof taxon.morphology === "object") {
    for (const val of Object.values(taxon.morphology)) {
      if (val && typeof val === "object") {
        const n = Number(val.n || 0);
        if (n > 0 || cleanStr(val.formatted)) {
          structuresCount += 1;
          if (n >= 20) adequateCount += 1;
        }
      } else if (isTruthyEvidence(val)) {
        structuresCount += 1;
      }
    }
  }

  const directN = Number(taxon?.morphN || taxon?.morphCount || 0);
  if (structuresCount === 0 && directN > 0) {
    structuresCount = 1;
    if (directN >= 20) adequateCount = 1;
  }

  const complete = Boolean(
    taxon?.morphComplete === true ||
    adequateCount >= 2 ||
    (adequateCount >= 1 && morphFlag)
  );
  const partial = !complete && Boolean(structuresCount >= 1 || morphFlag);
  const percent = complete ? 100 : (partial ? 50 : 0);

  return {
    complete,
    partial,
    percent,
    structuresCount,
    adequateCount,
    minRecommended: 20,
  };
}

/**
 * Avalia a prontidão de um táxon candidato (`sp. nov.` ou linhagem em estudo)
 * para publicação taxonômica (ICN / MycoBank / Manuscrito 1), computando:
 * - concordância de delimitação (0–5 métodos totais; 0–3 moleculares),
 * - completude morfológica (estruturas medidas com n ≥ 20–50),
 * - checklist ponderado de 0–100% (delimitação 25 + morfologia 20 + holótipo 15
 *   + cultura ex-type 15 + GenBank 15 + MycoBank 10).
 */
export function evaluateTaxonReadiness(taxon, linkedCollections = [], linkedCultures = []) {
  const t = taxon && typeof taxon === "object" ? taxon : {};
  const colls = Array.isArray(linkedCollections) ? linkedCollections : [];
  const cults = Array.isArray(linkedCultures) ? linkedCultures : [];

  // 1. Delimitação (25 pts)
  const methods = resolveDelimitationFlags(t);
  const molecularIds = ["asap", "mptp", "bgmyc"];
  const molecularCount = molecularIds.filter(id => methods[id]).length;
  const concordanceCount = DELIMITATION_METHODS.filter(m => methods[m.id]).length;
  const delimPoints = molecularCount >= 3 ? 25 : (molecularCount === 2 ? 18 : (molecularCount === 1 ? 10 : 0));
  const delimStatus = molecularCount >= 2 ? "done" : (molecularCount === 1 ? "partial" : "missing");

  // 2. Morfologia (20 pts)
  const morphology = evaluateMorphology(t, methods.morfologia);
  const morphPoints = morphology.complete ? 20 : (morphology.partial ? 10 : 0);
  const morphStatus = morphology.complete ? "done" : (morphology.partial ? "partial" : "missing");

  // 3. Holótipo designado (15 pts)
  const explicitHolotype = cleanStr(t.holotype || t.holotypeCode || t.holotypeVoucher);
  const collHolotype = colls.find(c => c?.isHolotype === true || HOLOTYPE_RE.test(String(c?.typeStatus || "")));
  const collWithVoucher = colls.find(c => cleanStr(c?.voucher));
  const hasHolotype = Boolean(explicitHolotype || collHolotype);
  const hasVoucherCandidate = !hasHolotype && Boolean(collWithVoucher);
  const holotypePoints = hasHolotype ? 15 : (hasVoucherCandidate ? 8 : 0);
  const holotypeStatus = hasHolotype ? "done" : (hasVoucherCandidate ? "partial" : "missing");

  // 4. Cultura ex-type validada / INPA-Fungos (15 pts)
  const explicitExType = cleanStr(t.exType || t.exTypeCode || t.exTypeCulture || t.inpaFungos);
  const validatedCulture = cults.find(c =>
    normLow(c?.validation) === "confirmado" ||
    normLow(c?.phase) === "depositada" ||
    cleanStr(c?.inpaCode || c?.accession)
  );
  const pendingCulture = !validatedCulture && (
    cults.some(c => normLow(c?.phase) !== "encerrada / descartada" && normLow(c?.validation) !== "contaminante") ||
    colls.some(c => normLow(c?.culture) === "isolada")
  );
  const hasExType = Boolean(explicitExType || validatedCulture);
  const exTypePoints = hasExType ? 15 : (pendingCulture ? 7 : 0);
  const exTypeStatus = hasExType ? "done" : (pendingCulture ? "partial" : "missing");

  // 5. GenBank / sequências multi-locus (15 pts)
  const explicitGenbank = cleanStr(t.genbank);
  const collWithGenbank = colls.find(c => cleanStr(c?.genbank));
  const sequencedLociCount = LOCUS_KEYS.filter(k =>
    colls.some(c => normLow(c?.[k]) === "sequenciado")
  ).length;
  const hasGenbank = Boolean(explicitGenbank || collWithGenbank);
  const hasUnpublishedSeqs = !hasGenbank && (sequencedLociCount > 0 || colls.some(c => isGenomeAvailable(c?.genome)));
  const genbankPoints = hasGenbank ? 15 : (hasUnpublishedSeqs ? 8 : 0);
  const genbankStatus = hasGenbank ? "done" : (hasUnpublishedSeqs ? "partial" : "missing");

  // 6. MycoBank MB# (10 pts)
  const mycobank = cleanStr(t.mycobank || t.mbNumber || t.mycobankNumber);
  const hasMycobank = Boolean(mycobank);
  const mycobankPoints = hasMycobank ? 10 : 0;
  const mycobankStatus = hasMycobank ? "done" : "missing";

  const score = delimPoints + morphPoints + holotypePoints + exTypePoints + genbankPoints + mycobankPoints;

  const checklist = [
    {
      id: "delimitation",
      label: "Delimitação molecular (ASAP / mPTP / bGMYC)",
      status: delimStatus,
      points: delimPoints,
      maxPoints: 25,
      detail: `${molecularCount}/3 moleculares · ${concordanceCount}/5 concordância total`,
    },
    {
      id: "morphology",
      label: "Morfologia completa (ImageJ2, n ≥ 20–50)",
      status: morphStatus,
      points: morphPoints,
      maxPoints: 20,
      detail: morphology.complete
        ? `Completa (${morphology.adequateCount || morphology.structuresCount || 1} estrutura(s) com n ≥ 20)`
        : morphology.partial
          ? `Parcial (${morphology.structuresCount} estrutura(s) registrada(s); atingir n ≥ 20)`
          : "Sem medições morfológicas registradas",
    },
    {
      id: "holotype",
      label: "Holótipo designado (voucher + herbário)",
      status: holotypeStatus,
      points: holotypePoints,
      maxPoints: 15,
      detail: hasHolotype
        ? (explicitHolotype || collHolotype?.voucher || collHolotype?.code || "Holótipo designado")
        : hasVoucherCandidate
          ? `Voucher ${collWithVoucher.voucher} disponível — designar holótipo`
          : "Nenhum holótipo designado",
    },
    {
      id: "extype",
      label: "Cultura ex-type validada (INPA-Fungos)",
      status: exTypeStatus,
      points: exTypePoints,
      maxPoints: 15,
      detail: hasExType
        ? (explicitExType || validatedCulture?.inpaCode || validatedCulture?.code || "Cultura validada")
        : pendingCulture
          ? "Cultura isolada — pendente de validação por sequência / depósito INPA-Fungos"
          : "Sem cultura ex-type isolada",
    },
    {
      id: "genbank",
      label: "Sequências depositadas no GenBank",
      status: genbankStatus,
      points: genbankPoints,
      maxPoints: 15,
      detail: hasGenbank
        ? (explicitGenbank || collWithGenbank?.genbank || "Acessos GenBank registrados")
        : hasUnpublishedSeqs
          ? `${sequencedLociCount}/5 loci sequenciados — pendente de depósito no GenBank`
          : "Sem acessos GenBank ou loci sequenciados",
    },
    {
      id: "mycobank",
      label: "Registro MycoBank (MB#)",
      status: mycobankStatus,
      points: mycobankPoints,
      maxPoints: 10,
      detail: hasMycobank ? mycobank : "Número MB# ainda não registrado",
    },
  ];

  const missing = [];
  if (molecularCount < 2) missing.push("Atingir concordância em ≥2 métodos moleculares (ASAP, mPTP, bGMYC)");
  if (!morphology.complete) missing.push("Concluir morfometria ImageJ2 (n ≥ 20–50 por estrutura)");
  if (!hasHolotype) missing.push("Designar holótipo com voucher de herbário");
  if (!hasExType) missing.push("Validar e depositar cultura ex-type na coleção INPA-Fungos");
  if (!hasGenbank) missing.push("Depositar sequências dos 5 loci no NCBI/GenBank");
  if (!hasMycobank) missing.push("Registrar número MycoBank (MB#) para publicação válida (ICN)");

  const readyForPublication = Boolean(
    score >= 85 &&
    molecularCount >= 2 &&
    morphology.complete &&
    hasHolotype &&
    hasGenbank &&
    hasMycobank
  );

  const stage = readyForPublication
    ? "pronto"
    : score >= 60
      ? "avancado"
      : score >= 30
        ? "em_progresso"
        : "inicial";

  return {
    score,
    stage,
    readyForPublication,
    concordanceCount,
    concordanceTotal: DELIMITATION_METHODS.length,
    molecularCount,
    molecularTotal: molecularIds.length,
    methods,
    morphology,
    checks: {
      hasHolotype,
      hasExType,
      hasGenbank,
      hasMycobank,
    },
    checklist,
    missing,
  };
}

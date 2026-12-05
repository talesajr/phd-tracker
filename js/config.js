/* ================= configuração e constantes de domínio ================= */

/* Backend — preencha UM dos dois blocos (o Firebase tem prioridade).
 * Firebase (Google Cloud): console.firebase.google.com → Configurações do projeto
 *   → Seus apps → apiKey e projectId. Regras de segurança em firebase/firestore.rules.
 * Supabase: Project URL + chave publishable (Settings → API Keys).
 * Com os dois vazios o app funciona 100% local, sem login. */
export const FIREBASE = {
  apiKey: "AIzaSyC81RSbpU8LLD0VlwUwPPAJS4hmDimYgls",
  projectId: "phd-trackertaj",
};

export const SUPABASE = {
  url: "https://vrrcvuzdajoefcfhogqo.supabase.co",
  key: "sb_publishable_nYHy8JJLVi3nC3HLbQnKdw_KAYFDPxL",
};

export const BACKEND = FIREBASE.apiKey && FIREBASE.projectId ? "firebase"
  : SUPABASE.url && SUPABASE.key ? "supabase" : null;
export const API_ON = BACKEND !== null;

/* Chaves de armazenamento local (estado, sessão e preferências do aparelho). */
export const LS_KEY = "phd-tracker-v1";
export const TOKEN_KEY = "phd-tracker-session";
export const RESTORE_KEY = "phd-tracker-restore-pending";
export const PRE_RESTORE_KEY = "phd-tracker-backup-pre-restore";
export const LAST_SYNC_KEY = "phd-last-sync";
export const PRE_MERGE_BACKUP_KEY = "phd-tracker-backup-pre-mescla";

export const PREF_THEME = "phd-theme";
export const PREF_COLL_VIEW = "phd-coll-view";
export const PREF_COLL_HEMI = "phd-coll-hemi";
export const PREF_GRID_GRUPO = "phd-grid-grupo";
export const PREF_DASH_LAB_HEMI = "phd-dash-lab-hemi";
export const PREF_MAPA_HEMI = "phd-mapa-hemi";
export const PREF_MAPA_CELULA = "phd-mapa-celula";
export const PREF_MAPA_FUNDO = "phd-mapa-fundo";
export const PREF_MAT_CONFIG = "phd-mat-config";
export const PREF_ETQ_CONFIG = "phd-etq-config";
export const PREF_LAST_FIELD = "phd-last-field";
export const PREF_CULT_FILTER = "phd-cult-filter";
export const PREF_RAIL_COLLAPSED = "phd-rail-collapsed";
export const PREF_ACAD_SUB = "phd-acad-sub";
export const PREF_FUND_SUB = "phd-fund-sub";
export const PREF_ISLAND_MODE = "phd-island-mode";

export const USD_BRL_DEFAULT = 5.17;

/* Listas sincronizadas (cada uma vira um documento próprio em /app_state/{uid}/lists/{listName}). */
export const LISTS = [
  "activities",
  "grants",
  "costs",
  "manuscripts",
  "trips",
  "collections",
  "samples",
  "hostMap",
  "sites",
  "permits",
  "expenses",
  "cultures",
  "taxa",
  "checklistMeta",
  "courses",
  "meetings",
  "settings",
];

export const TOMBSTONE_TTL = 365 * 86400000; // marcas de exclusão com mais de 1 ano são descartadas
export const DOC_LIMIT_BYTES = 950_000;      // Firestore aceita 1 MiB (1.048.576 B) por documento
export const SITE_RAIO_PADRAO = 5;           // km

export const QUARTERS = [];
for (let y = 2026; y <= 2030; y++) {
  for (let q = 1; q <= 4; q++) {
    if (y === 2026 && q < 3) continue;
    if (y === 2030 && q > 2) continue;
    QUARTERS.push(`${y}Q${q}`);
  }
}

export const qLabel = k => k.replace("Q", " · Q").replace(/^(\d{4})/, "$1").split(" · ").reverse().join(" ");

export function currentQuarter() {
  const now = new Date();
  return `${now.getFullYear()}Q${Math.floor(now.getMonth() / 3) + 1}`;
}
export const CURQ = currentQuarter();

export const VIEWS = new Set(["hoje", "academico", "acervo", "campo", "pesquisa", "recursos"]);

export const LEGACY_VIEW_MAP = {
  dash: { view: "hoje" },
  cron: { view: "academico", sub: "cron" },
  coll: { view: "acervo", sub: "mine" },
  trip: { view: "campo", sub: "expedicoes" },
  mapa: { view: "campo", sub: "mapa" },
  manu: { view: "pesquisa", sub: "manu" },
  fund: { view: "recursos", sub: "grants" },
};

export const TRIP_STATUS = {
  ideia: ["b-warn", "Ideia"],
  planejada: ["b-blue", "Planejada"],
  confirmada: ["b-good", "Confirmada"],
  concluida: ["b-good", "Concluída"],
  cancelada: ["b-crit", "Cancelada"],
};

export const GRANT_STATUS = {
  ativo: ["b-good", "Ativo"],
  planejado: ["b-blue", "Planejado"],
  pendente: ["b-warn", "Pendente"],
  submetido: ["b-blue", "Submetido"],
  negado: ["b-crit", "Negado"],
  encerrado: ["", "Encerrado"],
};

export const STAGES = [
  "planejamento",
  "coleta de dados",
  "análise",
  "redação",
  "submetido",
  "em revisão",
  "aceito",
  "publicado",
];

export const TRIP_TYPES = {
  campo: "Campo",
  "herbário": "Herbário",
  congresso: "Congresso",
  "estágio": "Estágio",
  outra: "Outra",
};

/* Classes e ordens de Arthropoda (optgroups do dropdown "Grupo do hospedeiro"). */
export const HOST_GROUPS = {
  "Insecta — Hemiptera": [
    "Hemiptera (indet.)",
    "Hemiptera — Auchenorrhyncha",
    "Hemiptera — Sternorrhyncha",
    "Hemiptera — Heteroptera",
    "Hemiptera — Coleorrhyncha",
  ],
  "Insecta — outras ordens": [
    "Coleoptera", "Hymenoptera", "Hymenoptera — Formicidae", "Lepidoptera", "Diptera",
    "Orthoptera", "Blattodea", "Blattodea — Isoptera", "Mantodea", "Phasmatodea",
    "Odonata", "Neuroptera", "Megaloptera", "Raphidioptera", "Trichoptera",
    "Dermaptera", "Psocodea", "Thysanoptera", "Ephemeroptera", "Plecoptera",
    "Mecoptera", "Siphonaptera", "Strepsiptera", "Embioptera", "Zoraptera",
    "Zygentoma", "Archaeognatha",
  ],
  "Arachnida": ["Araneae", "Opiliones", "Scorpiones", "Pseudoscorpiones", "Amblypygi", "Thelyphonida", "Solifugae", "Acari"],
  "Myriapoda": ["Chilopoda", "Diplopoda", "Symphyla", "Pauropoda"],
  "Crustacea": ["Isopoda", "Decapoda", "Amphipoda"],
  "Entognatha": ["Collembola", "Diplura", "Protura"],
  "Outro": ["Arthropoda (indet.)", "Outro"],
};

export const HOST_FLAT = Object.values(HOST_GROUPS).flat();

/* Pipeline de laboratório por espécime (Objetivos 2 e 3 do projeto). */
export const LAB_CULTURA = ["isolada", "em andamento", "falhou", "não tentada"];
export const LAB_DNA = ["extraído", "falhou"];
export const LAB_LOCUS = ["sequenciado", "PCR ok", "falhou"];
export const LAB_GENOMA = [
  "GenBank",
  "Funannotate",
  "BUSCO ok",
  "montado",
  "sequenciado",
  "enviado",
  "planejado",
];
export const LOCI = [["ssu", "SSU"], ["lsu", "LSU"], ["tef1", "TEF1-α"], ["rpb1", "RPB1"], ["rpb2", "RPB2"]];
export const COLL_TYPES = [
  "Fungo + hospedeiro + substrato",
  "Fungo + hospedeiro",
  "Apenas fungo",
  "Cultura viva",
  "Amostra de DNA/sílica",
  "Outra",
];

/* Protocolo de campo, tríade, hospedeiro, herbários e culturas (Objetivos 1, 2, 3 e 5). */
export const SURVEY_MODES = [
  "Superfície (0–2 m)",
  "Solo/subterrâneo (ninfa)",
  "Emergente/teneral",
];

export const MORPH_STAGES = [
  "teleomorfo",
  "anamorfo",
  "ambos",
  "estéril",
];

export const HOST_DNA_STATUS = [
  "extraído",
  "falhou",
  "não tentado",
];

export const HOST_SEQ_STATUS = [
  "montado",
  "sequenciado",
  "Illumina enviado",
  "Sanger/COI",
  "falhou",
];

export const TYPE_STATUSES = [
  "Holótipo",
  "Isótipo",
  "Parátipo",
  "Epítipo",
  "Lectótipo",
  "Neótipo",
  "Material adicional",
];

export const MUSEOMICS_STATUS = [
  "não tentado",
  "solicitado",
  "DNA ok",
  "sequenciado",
  "falhou",
];

export const CULTURE_METHODS = [
  "Ascósporos (Luangsa-ard 2018)",
  "Conídios / corpos hifais (Hywel-Jones 1995)",
  "Tecido de estroma",
  "Outro",
];

export const CULTURE_MEDIA = [
  "PDA",
  "PSA",
  "SDEYA",
  "TrePY",
  "Grace's + FBS",
  "Outro",
];

export const CULTURE_PHASES = [
  "RT diário (estereomicroscópio)",
  "BOD 25 °C escuro (semanal)",
  "Pura / mantida",
  "Depositada",
  "Encerrada / descartada",
];

export const CULTURE_CHECK_STATUS = [
  "sem crescimento",
  "germinação",
  "crescimento lento",
  "contaminada",
  "repique realizado",
  "pura",
];

export const CULTURE_VALIDATION = [
  "pendente",
  "confirmado",
  "contaminante",
];

export const PRIMERS_OPHIO = [
  {
    locus: "SSU (18S)",
    primers: "NS1 / NS4",
    ref: "White et al. 1990",
    notes: "rDNA nuclear pequeno (~1,1 kb); espinha dorsal de grandes clados em Ophiocordycipitaceae.",
  },
  {
    locus: "LSU (28S)",
    primers: "LR0R / LR5",
    ref: "Vilgalys & Hester 1990; Rehner & Samuels 1994",
    notes: "Domínios D1–D2 (~900 bp); posicionamento supraespecífico em Ophiocordyceps.",
  },
  {
    locus: "TEF1-α",
    primers: "983F / 2218R",
    ref: "Rehner & Buckley 2005",
    notes: "Fator de elongação (~950 bp); locus principal para delimitação de espécies (ASAP) e BEAST2 RRW.",
  },
  {
    locus: "RPB1",
    primers: "cRPB1 / RPB1Cr",
    ref: "Castlebury et al. 2004; Sung et al. 2007",
    notes: "Subunidade maior da RNA polimerase II (~700 bp); forte resolução em Hypocreales.",
  },
  {
    locus: "RPB2",
    primers: "fRPB2-5F / fRPB2-7cR",
    ref: "Liu et al. 1999",
    notes: "Segunda maior subunidade da RNA polimerase II (~1,0 kb); complementar ao RPB1 e TEF1-α.",
  },
];

export const MESES_SECOS = [7, 8, 9, 10]; // fora da estação chuvosa (nov–jun) do projeto
export const MESES_EN = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "Jun.", "Jul.", "Aug.", "Sep.", "Oct.", "Nov.", "Dec."];
export const MESES_PT = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export const PAIS_ISO = {
  brazil: "BR", brasil: "BR", colombia: "CO", ecuador: "EC", equador: "EC",
  peru: "PE", bolivia: "BO", venezuela: "VE", guyana: "GY", guiana: "GY",
  suriname: "SR", "french guiana": "GF", "guiana francesa": "GF",
  denmark: "DK", dinamarca: "DK", "united kingdom": "GB", "reino unido": "GB",
  netherlands: "NL", holanda: "NL", "paises baixos": "NL",
};

export const PAIS_EN = {
  BR: "BRAZIL", CO: "COLOMBIA", EC: "ECUADOR", PE: "PERU", BO: "BOLIVIA",
  VE: "VENEZUELA", GY: "GUYANA", SR: "SURINAME", GF: "FRENCH GUIANA",
  DK: "DENMARK", GB: "UNITED KINGDOM", NL: "NETHERLANDS",
};

/* Fotos no Google Drive: busca por código quando não houver link salvo. */
export const DRIVE_SEARCH = "https://drive.google.com/drive/search?q=";

/* ================= funções puras e normalização =================
 * ZERO dependências de DOM ou window — importável tanto no navegador quanto no Node. */
import {
  COLL_TYPES,
  CULTURE_PHASES,
  DRIVE_SEARCH,
  HOST_FLAT,
  LISTS,
  MESES_EN,
  MESES_PT,
  PAIS_ISO,
} from "./config.js";

export const uid = () => Math.random().toString(36).slice(2, 9);

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

/* Data de hoje no fuso do aparelho (toISOString usa UTC: em Manaus, depois das 20h já seria amanhã). */
export const hojeLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const fmtDate = iso => {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d || 1).toLocaleDateString("pt-BR", {
    day: d ? "2-digit" : undefined,
    month: "short",
    year: "numeric",
  });
};

export const stripAccents = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export const normTxt = s => stripAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const normBusca = s => stripAccents(s).toLowerCase();

const BLANKS = new Set(["", "na", "n a", "nd", "n d", "null", "none", "sem dados", "-", "--", "?"]);
export const isBlank = v => BLANKS.has(normTxt(v));
export const clean = v => (isBlank(v) ? "" : String(v).trim());
export const pad2 = n => String(n).padStart(2, "0");

export function toISODate(v) {
  const s = clean(v);
  if (!s) return "";
  if (/^\d{5}(\.\d+)?$/.test(s)) { // número de série do Excel (base 1899-12-30)
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(parseFloat(s)) * 86400000);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
  // ano-mês (2026-03) ou ano isolado (2026): preserva sem deslocamento de fuso UTC-4
  m = s.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return `${m[1]}-${pad2(m[2])}`;
  if (/^\d{4}$/.test(s)) return s;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    let [, a, b, y] = m;
    if (+y < 100) y = String(+y + (+y > 50 ? 1900 : 2000));
    if (+b > 12 && +a <= 12) [a, b] = [b, a]; // arquivo em mm/dd
    return `${y}-${pad2(b)}-${pad2(a)}`;       // padrão brasileiro dd/mm
  }
  const t = Date.parse(s);
  if (!isNaN(t)) {
    const d = new Date(t);
    const utc = /^\d{4}-/.test(s) || /(?:Z|[+-]\d{2}:?\d{2})$/i.test(s);
    const y = utc ? d.getUTCFullYear() : d.getFullYear();
    const mo = utc ? d.getUTCMonth() + 1 : d.getMonth() + 1;
    const da = utc ? d.getUTCDate() : d.getDate();
    return `${y}-${pad2(mo)}-${pad2(da)}`;
  }
  return s; // não reconhecida: preserva o texto original
}

export function numOk(v) {
  if (v === "" || v == null || typeof v === "boolean") return false;
  const s = String(v).trim();
  return /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s) && Number.isFinite(Number(s));
}

export function toCoord(v, hemi) {
  let s = clean(v);
  if (!s) return "";
  const h = (clean(hemi) || (s.match(/[NSEWLO]\s*$/i) || [""])[0]).toUpperCase().trim();
  const hSign = (h === "S" || h === "W" || h === "O") ? -1 : (h === "N" || h === "E" || h === "L") ? 1 : 0;
  s = s.replace(/[NSEWLO]\s*$/i, "").trim();
  const dms = s.match(/^([+-]?\d+(?:[.,]\d+)?)\s*[°º:\s]\s*(\d+(?:[.,]\d+)?)?\s*['′:\s]?\s*(\d+(?:[.,]\d+)?)?\s*["″]?$/);
  if (dms) {
    const [, dd, mm, ss] = dms;
    const dNum = parseFloat(dd.replace(",", "."));
    const val = Math.abs(dNum) + (parseFloat((mm || "0").replace(",", ".")) / 60) + (parseFloat((ss || "0").replace(",", ".")) / 3600);
    const sign = hSign || (/^\s*-/.test(dd) ? -1 : 1);
    return Number.isFinite(val) ? (val === 0 ? "0" : String(+(sign * val).toFixed(6))) : "";
  }
  const sNorm = s.replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(sNorm)) return "";
  const num = Number(sNorm);
  if (!Number.isFinite(num)) return "";
  const sign = hSign || (num < 0 ? -1 : 1);
  return String(+(sign * Math.abs(num)).toFixed(6));
}

export function coordNum(v) {
  if (numOk(v)) return Number(v);
  const norm = toCoord(v);
  return numOk(norm) ? Number(norm) : NaN;
}

export function coordPar(lat, lon) {
  const a = coordNum(lat), o = coordNum(lon);
  if (!Number.isFinite(a) || !Number.isFinite(o) || Math.abs(a) > 90 || Math.abs(o) > 180) return null;
  return [a, o];
}

const YES = new Set(["sim", "s", "yes", "y", "true", "1", "x", "ok", "verdadeiro"]);
export const toYesNo = v => (YES.has(normTxt(v)) ? "sim" : "nao");

export function matchHostGroup(v) {
  const s = clean(v);
  if (!s) return "";
  const n = normTxt(s);
  return HOST_FLAT.find(g => normTxt(g) === n)
    || HOST_FLAT.find(g => normTxt(g).split(" ").includes(n))
    || HOST_FLAT.find(g => normTxt(g).includes(n))
    || s; // desconhecido: mantém o texto da planilha
}

export function matchFromList(v, list) {
  const s = clean(v);
  if (!s) return "";
  const n = normTxt(s);
  return list.find(o => normTxt(o) === n) || list.find(o => normTxt(o).includes(n)) || s;
}

/* Ao sair da célula o valor é normalizado do mesmo jeito que numa importação. */
export function normCell(col, valor, siteNames = []) {
  const v = String(valor ?? "").trim();
  if (!v) return "";
  switch (col.norm) {
    case "date": return toISODate(v);
    case "coord": return toCoord(v);
    case "hostgroup": return matchHostGroup(v);
    case "colltype": return matchFromList(v, COLL_TYPES);
    case "bool": return toYesNo(v);
    case "lista": return matchFromList(v, col.opcoes || []);
    case "site": return matchFromList(v, siteNames);
    case "num": {
      const n = parseFloat(v.replace(",", ".").replace(/[^\d.\-]/g, ""));
      return isNaN(n) ? v : String(Math.round(n * 10) / 10);
    }
    default: return v;
  }
}

/* Normaliza coordenadas (vírgula brasileira, DMS, espaços) e precisão GPS ao salvar pelo modal. */
export function normRecordCoords(d, mine) {
  const out = { ...d };
  if ("lat" in out) out.lat = normCell({ norm: "coord" }, out.lat);
  if ("lon" in out) out.lon = normCell({ norm: "coord" }, out.lon);
  if (mine && "gpsAcc" in out) out.gpsAcc = normCell({ norm: "num" }, out.gpsAcc);
  return out;
}

export const isSafeHttpUrl = u => /^https?:\/\//i.test(String(u || "").trim());

export const photoUrl = c => {
  const link = String(c.photos || "").trim().split(/\s+·\s+/)[0];
  if (link && isSafeHttpUrl(link)) return link;
  return c.code ? DRIVE_SEARCH + encodeURIComponent(String(c.code).trim()) : "";
};

export function validarBackup(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("estrutura inválida (esperado objeto JSON)");
  }
  if (!Array.isArray(data.activities) || !Array.isArray(data.manuscripts)) {
    throw new Error("estrutura inválida (faltam listas principais)");
  }
  for (const k of LISTS) {
    if (data[k] === undefined) continue;
    if (!Array.isArray(data[k])) throw new Error(`lista “${k}” inválida`);
    if (!data[k].every(it => it && typeof it === "object" && !Array.isArray(it))) {
      throw new Error(`registro inválido em “${k}”`);
    }
  }
  if (data._deleted !== undefined && (!data._deleted || typeof data._deleted !== "object" || Array.isArray(data._deleted))) {
    throw new Error("mapa de exclusões inválido");
  }
}

export function nextCollCode(collections = []) {
  const codes = collections.map(c => String(c.code || "").trim()).filter(Boolean);
  if (!codes.length) return "TAJ001";
  const parsed = codes.map(c => {
    const m = c.match(/^(.*?)(\d+)(?:[A-Za-z]{1,2})?\s*$/);
    if (!m) return null;
    return { prefix: m[1], key: m[1].trim().toUpperCase(), num: Number(m[2]), width: m[2].length };
  }).filter(Boolean);
  if (!parsed.length) return "";
  // respeita o prefixo de coletor dominante (ex.: "TAJ"), evitando sequestro por códigos avulsos
  const freq = new Map();
  parsed.forEach(p => freq.set(p.key, (freq.get(p.key) || 0) + 1));
  const domKey = [...freq.entries()].sort((a, b) =>
    b[1] - a[1] || (b[0] === "TAJ" ? 1 : 0) - (a[0] === "TAJ" ? 1 : 0)
  )[0][0];
  const doPrefixo = parsed.filter(p => p.key === domKey);
  const last = doPrefixo.sort((a, b) => a.num - b.num).pop();
  return last.prefix + String(last.num + 1).padStart(last.width, "0");
}

/* Itálico só nos nomes latinos: sp., cf., aff., nov. e afins ficam em redondo. */
export const ROMANO = /^(\(.*|.*\)|sp\.?|spp\.?|cf\.?|aff\.?|nr\.?|nov\.?|s\.l\.?|s\.str\.?|sensu|lato|stricto|var\.?|subsp\.?|f\.|complex|group|gr\.?|grupo|larva|ninfa|adult|nymph|indet\.?|\?)[,;]?$/i;

/* Nome sem autor aplicável: indeterminado, comparado/afim, sensu lato ou espécie nova. */
export const NOME_SEM_AUTOR = /\b(sp|spp|cf|aff|nov|s\.\s?l|sensu)\b\.?/i;

export const PALAVRAS_COMUNS = new Set([
  "com", "sem", "sob", "sobre", "entre", "para", "pelo", "pela", "dos", "das", "nos", "nas", "uma", "uns",
  "umas", "que", "the", "and", "with", "from", "under", "near", "leaf", "leaves", "moss", "bark", "soil", "folha", "folhas", "tronco",
  "galho", "musgo", "solo", "casca", "raiz", "caule", "ramo", "cipó",
]);

/* Segmentos de um nome científico: só gênero e espécie em itálico (sp., cf., famílias… em redondo). */
export function segItalico(nome) {
  // itálico só em gênero (maiúscula inicial) e no epíteto logo depois dele (cf./aff./sp. no meio
  // continuam em redondo); palavras soltas em minúscula ("folha de") ficam em redondo
  let generoAberto = false;
  return String(nome).split(/\s+/).filter(Boolean).reduce((acc, tok) => {
    const limpo = tok.replace(/[,;]$/, "");
    const acimaDeGenero = /(aceae|idae|inae|ini|ales|ineae|oidea|phyta|opsida|mycetes|mycota|optera|iptera|morpha)$/i.test(limpo);
    const latino = !ROMANO.test(tok) && !acimaDeGenero && /^[A-Za-z][a-z\-]*[a-z]$/.test(limpo) && !/[—:]/.test(tok);
    let ital = false;
    if (latino && /^[A-Z]/.test(limpo)) { ital = true; generoAberto = true; }
    else if (latino && generoAberto && limpo.length >= 3 && !PALAVRAS_COMUNS.has(limpo.toLowerCase())) { ital = true; generoAberto = false; }
    else if (!/^(cf|aff|nr)\.?$/i.test(limpo)) generoAberto = false;
    const ult = acc[acc.length - 1];
    if (ult && ult.ital === ital) ult.txt += " " + tok; else acc.push({ ital, txt: tok });
    return acc;
  }, []);
}

export function italico(nome) {
  return segItalico(nome).map(p => (p.ital ? `<i>${esc(p.txt)}</i>` : esc(p.txt))).join(" ");
}

/* "Ophiocordyceps kniphofioides s.l. sp. nov." -> "Ophiocordyceps kniphofioides"; "Akanthomyces sp. Nov." -> "Akanthomyces" */
export function limparNomeFungo(s) {
  const pal = String(s).replace(/\(.*?\)/g, " ").trim().split(/\s+/);
  const out = [];
  for (const p of pal) {
    if (ROMANO.test(p) || !/^[A-Za-z][a-z\-]*$/.test(p)) break;
    out.push(p);
    if (out.length === 2) break;
  }
  return out.join(" ");
}

export const grupoCurto = g => String(g || "").replace(/\s+—\s+/, ": ").replace(/\s*\(indet\.\)/, "");

export const codPaisDe = nome => PAIS_ISO[normTxt(nome)] || "";

export function dataPeriodico(v) {
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${+m[3]} ${MESES_EN[+m[2] - 1]} ${m[1]}` : String(v || "").trim();
}

export function grauMinSeg(dec, eixo) {
  const n = coordNum(dec);
  const lim = eixo === "lat" ? 90 : 180;
  if (!Number.isFinite(n) || Math.abs(n) > lim) return "";
  let total = Math.round(Math.abs(n) * 3600);
  const g = Math.floor(total / 3600); total -= g * 3600;
  const m = Math.floor(total / 60), s = total - m * 60;
  const hemi = eixo === "lat" ? (n < 0 ? "S" : "N") : (n < 0 ? "W" : "E");
  return `${g}°${String(m).padStart(2, "0")}'${String(s).padStart(2, "0")}"${hemi}`;
}

export const numeroColeta = c => (String(c.code || "").match(/(\d+[A-Za-z]?)\s*$/) || [, String(c.code || "").trim()])[1];

export function codigoEtiqueta(c) {
  const raw = String(c.code || "").trim();
  if (!raw) return "";
  const m = raw.match(/^([A-Za-z]+)\s*-?\s*(\d+[A-Za-z]?)$/);
  return m ? `${m[1].toUpperCase()} ${m[2]}` : raw;
}

export function dataEtiqueta(v) {
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${+m[3]} ${MESES_PT[+m[2] - 1]} ${m[1]}` : String(v || "").trim();
}

export function coordEtiqueta(dec, eixo) {
  const n = coordNum(dec);
  const lim = eixo === "lat" ? 90 : 180;
  if (!Number.isFinite(n) || Math.abs(n) > lim) return "";
  let t = Math.round(Math.abs(n) * 3600);
  const g = Math.floor(t / 3600); t -= g * 3600;
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${g}°${String(m).padStart(2, "0")}'${String(s).padStart(2, "0")}" ${eixo === "lat" ? (n < 0 ? "S" : "N") : (n < 0 ? "W" : "E")}`;
}

/* Notas sem as linhas de metadados que a importação de planilhas acrescenta
 * ("AA: 2023 · MM: 2 · Collection: MASTERS · kingdom: Fungi…"). */
export function notasDaEtiqueta(notas) {
  return String(notas || "").split(/\n+/).map(l => l.trim()).filter(l => {
    if (!l) return false;
    const partes = l.split(/\s+·\s+/);
    return !(partes.length >= 2 && partes.every(p => /^[^:]{1,30}:\s/.test(p)));
  }).join("; ");
}

export function detectDelim(line) {
  const counts = [";", ",", "\t", "|"].map(d => [d, (line.match(new RegExp("\\" + d, "g")) || []).length]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] ? counts[0][0] : ",";
}

export function parseCSV(text, delim) {
  const rows = []; let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true; // aspas só delimitam no início do campo:
    else if (ch === delim) { row.push(field); field = ""; } // assim 2°55'47.2" continua sendo texto
    else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (ch !== "\r") field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ""));
}

export const ehHemiptera = c => String(c?.hostGroup || "").startsWith("Hemiptera");

export function distKm(a1, o1, a2, o2) {
  const r = Math.PI / 180, dA = (a2 - a1) * r, dO = (o2 - o1) * r;
  const h = Math.sin(dA / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const _utf8Encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
export function utf8Bytes(str) {
  const s = String(str ?? "");
  if (_utf8Encoder) return _utf8Encoder.encode(s).length;
  return unescape(encodeURIComponent(s)).length;
}

/* ================= helpers puros de data UTC, genomas e culturas (Fase 2) ================= */

const DAY_MS = 86400000;

export function parseISODateUTC(iso) {
  if (!iso || typeof iso !== "string") return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
  const ms = Date.UTC(y, mo - 1, da);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== da) return null;
  return ms;
}

export function diffDaysISO(fromISO, toISO) {
  const a = parseISODateUTC(fromISO);
  const b = parseISODateUTC(toISO);
  if (a === null || b === null) return null;
  return Math.round((b - a) / DAY_MS);
}

const FUNGUS_GENOME_ASSEMBLED = new Set(["montado", "BUSCO ok", "Funannotate", "GenBank"]);
const FUNGUS_GENOME_READY = new Set(["sequenciado", "montado", "BUSCO ok", "Funannotate", "GenBank"]);
const HOST_GENOME_READY = new Set(["montado", "sequenciado"]);

export function isFungusGenomeAssembled(c) {
  return FUNGUS_GENOME_ASSEMBLED.has(String(c?.genome || "").trim());
}

export function isFungusGenomeReady(c) {
  return FUNGUS_GENOME_READY.has(String(c?.genome || "").trim());
}

export function isHostGenomeReady(c) {
  return HOST_GENOME_READY.has(String(c?.hostSeq || "").trim());
}

export function isCophylogenyReady(c) {
  return isFungusGenomeAssembled(c) && isHostGenomeReady(c);
}

const PHASE_RT = CULTURE_PHASES[0];
const PHASE_BOD = CULTURE_PHASES[1];
const MAINTENANCE_PHASES = new Set([CULTURE_PHASES[2], CULTURE_PHASES[3]]);

export function cultureIncubationInfo(cult, todayISO = hojeLocal()) {
  const refISO = parseISODateUTC(todayISO) !== null ? String(todayISO).trim().slice(0, 10) : hojeLocal();
  const phase = String(cult?.phase || "").trim();
  const startISO = parseISODateUTC(cult?.startDate) !== null ? String(cult.startDate).trim().slice(0, 10) : "";

  const rawDaysStart = startISO ? diffDaysISO(startISO, refISO) : null;
  const daysSinceStart = rawDaysStart !== null ? Math.max(0, rawDaysStart) : 0;
  const week = Math.max(1, Math.floor(daysSinceStart / 7) + 1);

  const checkDates = (Array.isArray(cult?.checks) ? cult.checks : [])
    .map(ch => {
      const raw = typeof ch === "string" ? ch : ch?.d;
      const ms = parseISODateUTC(raw);
      return ms !== null ? { iso: String(raw).trim().slice(0, 10), ms } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.ms - b.ms);
  const lastCheckISO = checkDates.length ? checkDates[checkDates.length - 1].iso : null;

  const anchorISO = lastCheckISO || startISO;
  const rawDaysCheck = anchorISO ? diffDaysISO(anchorISO, refISO) : null;
  const daysSinceCheck = rawDaysCheck !== null ? Math.max(0, rawDaysCheck) : null;

  const isRT = phase === PHASE_RT;
  const isBOD = phase === PHASE_BOD;
  const isActive = isRT || isBOD;

  let isDue = false;
  let isOverdue = false;
  if (isRT && daysSinceCheck !== null) {
    isDue = daysSinceCheck >= 1;
    isOverdue = daysSinceCheck >= 2;
  } else if (isBOD && daysSinceCheck !== null) {
    isDue = daysSinceCheck >= 7;
    isOverdue = daysSinceCheck >= 10;
  }

  const isWeek12Prompt = isActive && week >= 12;

  const subcultureDaysLeft = MAINTENANCE_PHASES.has(phase)
    ? diffDaysISO(refISO, cult?.nextSubcultureDue)
    : null;
  const subcultureDue = subcultureDaysLeft !== null && subcultureDaysLeft <= 14;

  return {
    phase,
    week,
    daysSinceStart,
    lastCheckISO,
    daysSinceCheck,
    isActive,
    isDue,
    isOverdue,
    isWeek12Prompt,
    subcultureDaysLeft,
    subcultureDue,
  };
}

export function nextCultureCode(cultures = [], parentCode = "") {
  const list = Array.isArray(cultures) ? cultures : [];
  const base = String(parentCode || "").trim();
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = base ? new RegExp(`^${escaped}\\s*-\\s*C(\\d+)$`, "i") : /^CULT-(\d+)$/i;
  let maxN = 0;
  for (const c of list) {
    const code = String(c?.code || "").trim();
    const m = code.match(re);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxN) maxN = n;
    }
  }
  return base ? `${base}-C${maxN + 1}` : `CULT-${maxN + 1}`;
}

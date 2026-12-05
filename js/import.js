/* ================= importação de planilhas (CSV / TSV / XLSX) =================
 * Lê o arquivo no próprio dispositivo, adivinha o mapeamento das colunas,
 * deixa ajustar à mão e mostra uma prévia antes de gravar. */
import {
  COLL_TYPES,
  HOST_DNA_STATUS,
  HOST_SEQ_STATUS,
  LAB_CULTURA,
  LAB_DNA,
  LAB_GENOMA,
  LAB_LOCUS,
  MORPH_STAGES,
  MUSEOMICS_STATUS,
  SURVEY_MODES,
  TYPE_STATUSES,
} from "./config.js";
import {
  clean,
  detectDelim,
  esc,
  isBlank,
  matchFromList,
  matchHostGroup,
  normTxt,
  parseCSV,
  toCoord,
  toISODate,
  toYesNo,
  uid,
} from "./norm.js";
import { save, state } from "./state.js";
import { $, markDirty, renderDirty } from "./ui.js";

/* --- leitura de arquivos --- */
export function decodeText(buf) {
  let txt = new TextDecoder("utf-8").decode(buf);
  if (txt.includes("\uFFFD")) txt = new TextDecoder("windows-1252").decode(buf); // Excel/Windows
  return txt.replace(/^\uFEFF/, "");
}

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= 0 && i > u8.length - 22 - 65536; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("arquivo .xlsx inválido");
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const method = dv.getUint16(off + 10, true);
    const csize = dv.getUint32(off + 20, true);
    const nameLen = dv.getUint16(off + 28, true);
    const extraLen = dv.getUint16(off + 30, true);
    const commLen = dv.getUint16(off + 32, true);
    const lho = dv.getUint32(off + 42, true);
    const name = new TextDecoder().decode(u8.subarray(off + 46, off + 46 + nameLen));
    const dataAt = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const raw = u8.subarray(dataAt, dataAt + csize);
    files.set(name, method === 0 ? raw : await inflateRaw(raw));
    off += 46 + nameLen + extraLen + commLen;
  }
  return files;
}

const colIndex = ref => [...ref].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;

export async function readXLSX(buf) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("Este navegador não abre .xlsx — exporte a planilha como CSV.");
  }
  const files = await unzip(buf);
  const dec = new TextDecoder(), dp = new DOMParser();
  const xml = path => dp.parseFromString(dec.decode(files.get(path)), "application/xml");
  const shared = [];
  if (files.has("xl/sharedStrings.xml")) {
    xml("xl/sharedStrings.xml").querySelectorAll("si").forEach(si => {
      shared.push([...si.querySelectorAll("t")].map(t => t.textContent).join(""));
    });
  }
  const rels = {};
  if (files.has("xl/_rels/workbook.xml.rels")) {
    xml("xl/_rels/workbook.xml.rels").querySelectorAll("Relationship").forEach(r => {
      rels[r.getAttribute("Id")] = r.getAttribute("Target");
    });
  }
  const sheets = [];
  xml("xl/workbook.xml").querySelectorAll("sheets > sheet").forEach((s, i) => {
    const rid = s.getAttribute("r:id");
    let target = rels[rid] || `worksheets/sheet${i + 1}.xml`;
    target = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.?\//, "");
    if (!files.has(target)) target = `xl/worksheets/sheet${i + 1}.xml`;
    if (!files.has(target)) return;
    const doc = xml(target), rows = [];
    doc.querySelectorAll("sheetData > row").forEach(r => {
      const arr = [];
      r.querySelectorAll("c").forEach(c => {
        const idx = colIndex((c.getAttribute("r") || "A").replace(/[0-9]/g, ""));
        const t = c.getAttribute("t");
        let v = "";
        if (t === "inlineStr") v = [...c.querySelectorAll("t")].map(x => x.textContent).join("");
        else {
          const el = c.querySelector("v");
          v = el ? el.textContent : "";
          if (t === "s") v = shared[+v] ?? "";
        }
        arr[idx] = v;
      });
      rows.push(arr);
    });
    const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
    sheets.push({
      name: s.getAttribute("name") || `Planilha ${i + 1}`,
      rows: rows.map(r => Array.from({ length: width }, (_, k) => r[k] ?? "")),
    });
  });
  return sheets;
}

/* --- campos e apelidos de cabeçalho --- */
export const IMPORT_FIELDS = {
  mine: [
    { key: "date", label: "Data", kind: "date", aliases: ["data", "date", "data de coleta", "coll date", "collection date", "eventdate"] },
    { key: "code", label: "Coleta (código)", kind: "code", aliases: ["coleta", "codigo", "code", "taj", "coll id", "collection number", "numero", "n coleta", "collector number", "recordnumber", "cod"] },
    { key: "colltype", label: "Tipo da coleção", kind: "list", list: COLL_TYPES, aliases: ["tipo da colecao", "tipo", "type", "collection type", "collection"] },
    { key: "voucher", label: "Voucher de herbário", aliases: ["voucher", "voucher de herbario", "herbarium voucher", "exsicata", "catalognumber"] },
    { key: "barcode", label: "Barcode de herbário", aliases: ["barcode", "barcode de herbario", "herbarium barcode", "codigo de barras"] },
    { key: "photographed", label: "Fotografado", kind: "bool", aliases: ["fotografado", "foto", "photo", "photographed", "imagem", "image"] },
    { key: "currentId", label: "ID atual", aliases: ["id atual", "id", "identificacao", "determination", "species", "especie", "scientific name", "nome cientifico", "taxon", "fungi", "fungus"] },
    { key: "host", label: "Hospedeiro", aliases: ["hospedeiro", "host", "insect", "subunit insect", "inseto"] },
    { key: "hostGroup", label: "Grupo do hospedeiro", kind: "hostgroup", aliases: ["grupo do hospedeiro", "grupo", "host group", "hosttaxgroup", "host tax group", "ordem", "order", "classe", "class", "host order", "hosttype"] },
    { key: "locality", label: "Localidade", aliases: ["localidade", "local", "locality", "location", "site", "municipio", "county", "countymunicip", "place"] },
    { key: "lat", label: "Latitude", kind: "coord", hemiAliases: ["ns", "hemisferio", "hemisphere"], aliases: ["decimallatitude", "ddlat", "latitude", "lat", "dmslat", "y"] },
    { key: "lon", label: "Longitude", kind: "coord", hemiAliases: ["ew", "we"], aliases: ["decimallongitude", "ddlong", "longitude", "lon", "long", "lng", "dmslong", "x"] },
    { key: "altitude", label: "Altitude (m)", kind: "num", aliases: ["altitude", "altitude m", "alt", "elevacao", "elevation", "minimumelevationinmeters", "elev", "cota"] },
    { key: "substrate", label: "Substrato", aliases: ["substrato", "substrate", "plant", "planta", "subunit int bryo", "subunit ext bryo", "bryo"] },
    { key: "surveyMode", label: "Modo de busca", kind: "list", list: SURVEY_MODES, aliases: ["modo de busca", "modo de coleta", "survey mode", "surveymode", "protocolo de busca", "estrato", "microhabitat"] },
    { key: "emergenceDepthCm", label: "Profundidade solo (cm)", kind: "num", aliases: ["profundidade", "profundidade cm", "profundidade solo", "profundidade solo cm", "profund cm", "depth", "depth cm", "emergence depth", "emergencedepthcm"] },
    { key: "morphStage", label: "Fase (morfo)", kind: "list", list: MORPH_STAGES, aliases: ["fase morfo", "fase", "morph stage", "morphstage", "estagio morfologico", "estagio", "morfo", "teleomorfo anamorfo", "lifestage"] },
    { key: "silica", label: "Sílica-gel (backup)", kind: "simopt", aliases: ["silica", "silica gel", "backup silica", "dna silica"] },
    { key: "ctab", label: "CTAB (backup úmido)", kind: "simopt", aliases: ["ctab", "backup ctab", "backup umido", "dna ctab"] },
    { key: "photos", label: "Pasta de fotos", aliases: ["pasta de fotos", "fotos", "photos", "link", "url", "drive", "pasta", "folder"] },
    { key: "culture", label: "Cultura", kind: "list", list: LAB_CULTURA, aliases: ["cultura", "culture", "isolado", "isolate", "isolamento"] },
    { key: "cultureCode", label: "Código da cultura", aliases: ["codigo da cultura", "cod cultura", "culture code", "culturecode", "inpa fungos", "codigo inpa fungos", "isolate code", "strain"] },
    { key: "dna", label: "DNA", kind: "list", list: LAB_DNA, aliases: ["dna", "extracao", "extracao de dna", "dna extraction"] },
    { key: "ssu", label: "SSU", kind: "list", list: LAB_LOCUS, aliases: ["ssu", "pcr ssu", "18s", "nssu"] },
    { key: "lsu", label: "LSU", kind: "list", list: LAB_LOCUS, aliases: ["lsu", "pcr lsu", "28s", "nlsu"] },
    { key: "tef1", label: "TEF1-α", kind: "list", list: LAB_LOCUS, aliases: ["tef1", "pcr tef1", "tef", "tef1a", "tef 1", "ef1a"] },
    { key: "rpb1", label: "RPB1", kind: "list", list: LAB_LOCUS, aliases: ["rpb1", "pcr rpb1"] },
    { key: "rpb2", label: "RPB2", kind: "list", list: LAB_LOCUS, aliases: ["rpb2", "pcr rpb2"] },
    { key: "genome", label: "Genoma", kind: "list", list: LAB_GENOMA, aliases: ["genoma", "genome", "illumina", "wgs"] },
    { key: "hostDna", label: "DNA do hospedeiro", kind: "list", list: HOST_DNA_STATUS, aliases: ["dna hospedeiro", "dna do hospedeiro", "host dna", "hostdna", "extracao hospedeiro", "host dna extraction"] },
    { key: "hostSeq", label: "Seq. do hospedeiro", kind: "list", list: HOST_SEQ_STATUS, aliases: ["seq hospedeiro", "seq do hospedeiro", "sequenciamento hospedeiro", "sequenciamento do hospedeiro", "host seq", "hostseq", "genoma hospedeiro", "host genome", "host sequencing"] },
    { key: "hostGenbank", label: "GenBank do hospedeiro", aliases: ["genbank hospedeiro", "genbank do hospedeiro", "host genbank", "hostgenbank", "host accession", "acesso hospedeiro", "coi genbank"] },
    { key: "family", label: "Família", aliases: ["familia", "family"] },
    { key: "author", label: "Autor do nome", aliases: ["autor", "author", "authorship", "scientificnameauthorship", "autoria"] },
    { key: "determiner", label: "Determinador", aliases: ["determinador", "determiner", "identifiedby", "det", "detby"] },
    { key: "detDate", label: "Data de determinação", kind: "date", aliases: ["data de determinacao", "det date", "dateidentified", "data det"] },
    { key: "country", label: "País", aliases: ["pais", "country"] },
    { key: "stateProv", label: "Estado", aliases: ["estado", "state", "stateprovince", "uf", "province"] },
    { key: "municipality", label: "Município", aliases: ["municipio", "county", "countymunicip", "municipality", "cidade"] },
    { key: "addColl", label: "Coletores adicionais", aliases: ["coletores adicionais", "addcoll", "add coll", "additional collectors", "outros coletores"] },
    { key: "genbank", label: "GenBank", aliases: ["genbank", "acessos", "accession", "accessions", "associatedsequences", "genbank accession"] },
    { key: "site", label: "Localidade de campo", aliases: ["localidade de campo", "sitio", "site", "area de coleta", "ponto de coleta"] },
    { key: "gpsAcc", label: "Precisão GPS (m)", kind: "num", aliases: ["precisao gps m", "precisao gps", "precisao", "coordinateuncertaintyinmeters", "accuracy", "gps accuracy", "erro gps"] },
    { key: "tripId", label: "Expedição (ID)", aliases: ["expedicao id", "trip id", "tripid", "viagem id"] },
    { key: "notes", label: "Notas", aliases: ["notas", "nota", "notes", "obs", "observacoes", "remarks", "comentarios", "occurrenceremarks"] },
  ],
  ext: [
    { key: "source", label: "Fonte", aliases: ["fonte", "source", "origem", "basisofrecord"] },
    { key: "collection", label: "Coleção", aliases: ["colecao", "collection", "herbario", "herbarium", "institutioncode", "collectioncode", "acronimo"] },
    { key: "catalogNumber", label: "Número de catálogo / voucher", aliases: ["numero de catalogo", "n catalogo", "catalogo", "catalog number", "catalognumber", "voucher", "barcode", "accession number", "herbarium number", "exsicata"] },
    { key: "typeStatus", label: "Status de tipo", kind: "list", list: TYPE_STATUSES, aliases: ["status de tipo", "tipo nomenclatural", "type status", "typestatus", "tipo", "holotipo", "paratipo"] },
    { key: "currentId", label: "ID atual", aliases: ["id atual", "id", "identificacao", "determination", "species", "especie", "scientific name", "nome cientifico", "taxon", "fungi"] },
    { key: "host", label: "Hospedeiro", aliases: ["hospedeiro", "host", "insect", "inseto"] },
    { key: "hostGroup", label: "Grupo do hospedeiro", kind: "hostgroup", aliases: ["grupo do hospedeiro", "grupo", "host group", "hosttaxgroup", "ordem", "order", "classe", "class", "hosttype"] },
    { key: "locality", label: "Localidade", aliases: ["localidade", "local", "locality", "location", "site", "municipio", "county", "place"] },
    { key: "lat", label: "Latitude", kind: "coord", hemiAliases: ["ns", "hemisferio"], aliases: ["decimallatitude", "ddlat", "latitude", "lat", "dmslat"] },
    { key: "lon", label: "Longitude", kind: "coord", hemiAliases: ["ew", "we"], aliases: ["decimallongitude", "ddlong", "longitude", "lon", "long", "lng", "dmslong"] },
    { key: "collector", label: "Coletor", aliases: ["coletor", "collector", "recordedby", "leg", "legit", "addcoll"] },
    { key: "collDate", label: "Data de coleta", kind: "datefree", aliases: ["data de coleta", "data", "date", "collection date", "eventdate"] },
    { key: "determiner", label: "Determinador", aliases: ["determinador", "determiner", "identifiedby", "det", "detby"] },
    { key: "detDate", label: "Data de determinação", kind: "datefree", aliases: ["data de determinacao", "det date", "dateidentified", "data det"] },
    { key: "loanReturnDate", label: "Devolução do empréstimo", kind: "date", aliases: ["devolucao emprestimo", "devolucao do emprestimo", "prazo devolucao", "loan return date", "loanreturndate", "return date", "data devolucao", "vencimento emprestimo"] },
    { key: "loanReturned", label: "Empréstimo devolvido", kind: "simopt", aliases: ["devolvido", "emprestimo devolvido", "loan returned", "loanreturned", "returned"] },
    { key: "museomicsStatus", label: "Museômica", kind: "list", list: MUSEOMICS_STATUS, aliases: ["museomica", "museomics", "museomics status", "museomicsstatus", "dna historico", "adna", "dna herbario"] },
    { key: "genbank", label: "GenBank", aliases: ["genbank", "acessos", "accession", "accessions", "associatedsequences", "genbank accession"] },
    { key: "photos", label: "Fotos (link Drive)", aliases: ["fotos", "pasta de fotos", "photos", "link", "url", "drive", "associatedmedia"] },
    { key: "tripId", label: "Expedição (ID)", aliases: ["expedicao id", "trip id", "tripid", "viagem id"] },
    { key: "notes", label: "Notas", aliases: ["notas", "nota", "notes", "obs", "observacoes", "remarks"] },
  ],
};

export function autoMap(headers, fields, rows = []) {
  const norm = headers.map(normTxt);
  const sample = rows.slice(0, 300);
  const hasData = i => i >= 0 && sample.some(r => !isBlank(r[i]));
  const map = {}, used = new Set();
  const pools = fields.map(f => [f.key, f.label, ...(f.aliases || [])].map(normTxt));
  // 1ª passagem: correspondências exatas primeiro (evita que "host"/"culture"/"genbank"
  // capturem colunas exatas como "hostDna", "cultureCode" ou "hostGenbank").
  fields.forEach((f, fi) => {
    const pool = pools[fi];
    const exatos = [];
    pool.forEach(alias => {
      const i = norm.findIndex((h, k) => !used.has(k) && h === alias);
      if (i >= 0 && !exatos.includes(i)) exatos.push(i);
    });
    if (!exatos.length) return;
    const idx = exatos.find(hasData) ?? exatos[0];
    if (idx !== undefined) { map[f.key] = idx; used.add(idx); }
  });
  // 2ª passagem: correspondências aproximadas (prefixo) apenas para campos ainda livres.
  fields.forEach((f, fi) => {
    if (map[f.key] !== undefined) return;
    const pool = pools[fi];
    const aprox = norm.reduce((acc, h, i) => {
      if (!used.has(i) && h && pool.some(a => a.length > 3 && (h.startsWith(a) || a.startsWith(h)))) acc.push(i);
      return acc;
    }, []);
    if (!aprox.length) return;
    const idx = aprox.find(hasData) ?? aprox[0];
    if (idx !== undefined) { map[f.key] = idx; used.add(idx); }
  });
  return map;
}

export function autoHemi(headers, fields, rows = [], map = {}) {
  const norm = headers.map(normTxt);
  const sample = rows.slice(0, 300);
  // coluna de hemisfério: só letras N/S/E/W/L/O (às vezes vem sem cabeçalho, ao lado da coordenada)
  const pareceHemi = i => {
    if (i < 0 || i >= headers.length) return false;
    const vals = sample.map(r => r[i]).filter(v => !isBlank(v));
    return vals.length > 0 && vals.every(v => /^[nsewlo]$/.test(normTxt(v)));
  };
  const hemi = {};
  fields.forEach(f => {
    if (!f.hemiAliases) return;
    let i = norm.findIndex(h => f.hemiAliases.includes(h));
    if (i < 0 && map[f.key] !== undefined && pareceHemi(map[f.key] + 1)) i = map[f.key] + 1;
    if (i >= 0) hemi[f.key] = i;
  });
  return hemi;
}

/* --- estado e interface da importação --- */
let impSub = "mine";
let impRows = null;
let impHeaders = [];
let impSheets = null;
let impMap = {};
let impHemi = {};
let impMode = "add"; // "add" cria registros novos; "update" completa os que já existem
let impInited = false;

function impValue(field, row) {
  const idx = impMap[field.key];
  if (idx === undefined || idx < 0) return "";
  const raw = row[idx];
  switch (field.kind) {
    case "date": return toISODate(raw);
    case "datefree": { const s = clean(raw); return /^\d{5}(\.\d+)?$/.test(s) ? toISODate(s) : s; }
    case "coord": return toCoord(raw, impHemi[field.key] !== undefined ? row[impHemi[field.key]] : "");
    case "bool": return toYesNo(raw);
    case "simopt": {
      const s = clean(raw);
      return s && toYesNo(s) === "sim" ? "sim" : "";
    }
    case "num": {
      const s = clean(raw);
      if (!s) return "";
      const n = parseFloat(s.replace(",", ".").replace(/[^\d.\-]/g, ""));
      return isNaN(n) ? s : String(Math.round(n * 10) / 10);
    }
    case "hostgroup": return matchHostGroup(raw);
    case "list": return matchFromList(raw, field.list);
    case "code": {
      const s = clean(raw);
      const prefix = ($("#imp-prefix")?.value || "").trim();
      return s && prefix && /^\d+$/.test(s) ? prefix + s : s;
    }
    default: return clean(raw);
  }
}

function impReset(sub) {
  impSub = sub === "ext" ? "ext" : "mine";
  impRows = null;
  impSheets = null;
  impHeaders = [];
  impMap = {};
  impHemi = {};
  impMode = "add";
  $("#imp-step1").style.display = "";
  $("#imp-step2").style.display = "none";
  $("#imp-sheet-wrap").style.display = "none";
  $("#imp-error").style.display = "none";
  $("#imp-file").value = "";
  $("#imp-run").disabled = true;
  $("#imp-title").textContent = impSub === "mine" ? "Importar planilha de coletas" : "Importar planilha de amostras";
}

function impError(msg) {
  const el = $("#imp-error");
  el.textContent = msg;
  el.style.display = "";
  $("#imp-step2").style.display = "none";
  $("#imp-run").disabled = true;
}

function impBuildRow(row) {
  const fields = IMPORT_FIELDS[impSub];
  const obj = {};
  fields.forEach(f => { obj[f.key] = impValue(f, row); });
  if ($("#imp-extras")?.checked) {
    const usados = new Set([...Object.values(impMap), ...Object.values(impHemi)]);
    const extras = impHeaders.map((h, i) => (!usados.has(i) && !isBlank(row[i]) ? `${h || "col" + (i + 1)}: ${String(row[i]).trim()}` : null))
      .filter(Boolean).join(" · ");
    if (extras) obj.notes = obj.notes ? obj.notes + "\n" + extras : extras;
  }
  return obj;
}

function impRenderPreview() {
  const fields = IMPORT_FIELDS[impSub].filter(f => impMap[f.key] !== undefined);
  const show = fields.length ? fields : IMPORT_FIELDS[impSub].slice(0, 5);
  const rows = impRows.slice(0, 3).map(impBuildRow);
  $("#imp-preview").innerHTML =
    `<tr>${show.map(f => `<th>${esc(f.label)}</th>`).join("")}</tr>` +
    rows.map(o => `<tr>${show.map(f => {
      const v = o[f.key];
      return `<td class="${v ? "" : "blank"}" title="${esc(v)}">${v ? esc(v) : "—"}</td>`;
    }).join("")}</tr>`).join("");
  $("#imp-run").textContent = (impSub === "mine" && impMode === "update" ? "Atualizar com " : "Importar ")
    + `${impRows.length} ${impRows.length === 1 ? "linha" : "linhas"}`;
}

function impRenderMapping() {
  const fields = IMPORT_FIELDS[impSub];
  const nMapped = Object.keys(impMap).length;
  $("#imp-summary").innerHTML = `<b>${impRows.length}</b> linhas encontradas · <b>${impHeaders.length}</b> colunas · `
    + `<b>${nMapped}</b> ${nMapped === 1 ? "campo reconhecido" : "campos reconhecidos"} automaticamente. Confira e ajuste abaixo.`;

  const opts = i => impHeaders.map((h, k) => `<option value="${k}" ${k === i ? "selected" : ""}>${esc(h || "coluna " + (k + 1))}</option>`).join("");
  $("#imp-map").innerHTML = fields.map(f => {
    const i = impMap[f.key] ?? -1;
    return `<div class="map-row">
      <label>${esc(f.label)}</label>
      <select data-field="${f.key}" class="${i < 0 ? "unset" : ""}">
        <option value="-1" ${i < 0 ? "selected" : ""}>— ignorar —</option>${opts(i)}
      </select>
    </div>`;
  }).join("");

  const codeMapped = impMap.code !== undefined;
  const numericCodes = codeMapped && impRows.slice(0, 20).some(r => /^\d+$/.test(clean(r[impMap.code])));
  const guess = codeMapped ? (impHeaders[impMap.code] || "").trim().toUpperCase().replace(/[^A-Z]/g, "") : "";
  const atualizando = impSub === "mine" && impMode === "update";
  $("#imp-options").innerHTML = `
    ${impSub === "mine" ? `<label>Modo:
      <select id="imp-mode">
        <option value="add" ${impMode === "add" ? "selected" : ""}>Adicionar registros novos</option>
        <option value="update" ${atualizando ? "selected" : ""}>Completar registros existentes (casar pelo código)</option>
      </select></label>` : ""}
    ${atualizando ? `<label style="color:var(--muted)">Só preenche campos vindos preenchidos na planilha — nada é apagado.</label>` : ""}
    ${impSub === "mine" && !atualizando ? `<label><input type="checkbox" id="imp-skipdup" checked> Ignorar códigos repetidos (já existentes no app ou duplicados dentro do arquivo)</label>` : ""}
    ${impSub === "mine" && numericCodes ? `<label>Prefixo para códigos numéricos:
      <input type="text" id="imp-prefix" value="${esc(guess.length <= 5 ? guess : "")}" placeholder="ex: TAJ"> <span style="color:var(--muted)">(vira ${esc(guess || "TAJ")}30)</span></label>` : ""}
    ${atualizando ? "" : `<label><input type="checkbox" id="imp-extras" checked> Guardar colunas não mapeadas nas Notas (não perde informação)</label>`}`;
  const selMode = document.getElementById("imp-mode");
  if (selMode) selMode.addEventListener("change", ev => { impMode = ev.target.value; impRenderMapping(); });
  $("#imp-map").querySelectorAll("select").forEach(s => s.addEventListener("change", ev => {
    const v = +ev.target.value;
    if (v < 0) delete impMap[ev.target.dataset.field]; else impMap[ev.target.dataset.field] = v;
    ev.target.classList.toggle("unset", v < 0);
    impRenderPreview();
  }));
  ["imp-prefix", "imp-extras", "imp-skipdup"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("input", impRenderPreview);
  });
  $("#imp-step1").style.display = "none";
  $("#imp-step2").style.display = "";
  $("#imp-run").disabled = false;
  impRenderPreview();
}

function impUseRows(rows) {
  if (!rows || rows.length < 2) {
    return impError("A planilha precisa de uma linha de cabeçalho e ao menos uma linha de dados.");
  }
  impHeaders = rows[0].map(h => String(h ?? "").trim());
  impRows = rows.slice(1).filter(r => r.some(c => String(c ?? "").trim() !== ""));
  const fields = IMPORT_FIELDS[impSub];
  impMap = autoMap(impHeaders, fields, impRows);
  impHemi = autoHemi(impHeaders, fields, impRows, impMap);
  impRenderMapping();
}

export function openImportModal(collSub) {
  initImportModal();
  impReset(collSub);
  $("#import-modal").showModal();
}

export function initImportModal() {
  if (impInited || typeof document === "undefined") return;
  impInited = true;

  const impModal = $("#import-modal");
  $("#imp-cancel")?.addEventListener("click", () => impModal.close());

  $("#imp-file")?.addEventListener("change", async e => {
    const file = e.target.files[0];
    if (!file) return;
    $("#imp-error").style.display = "none";
    try {
      const buf = await file.arrayBuffer();
      if (/\.xlsx$/i.test(file.name)) {
        impSheets = await readXLSX(buf);
        if (!impSheets.length) return impError("Nenhuma planilha encontrada no arquivo.");
        const sel = $("#imp-sheet");
        sel.innerHTML = impSheets.map((s, i) => `<option value="${i}">${esc(s.name)} — ${Math.max(0, s.rows.length - 1)} linhas</option>`).join("");
        $("#imp-sheet-wrap").style.display = "";
        const biggest = impSheets.reduce((best, s, i) => (s.rows.length > impSheets[best].rows.length ? i : best), 0);
        sel.value = String(biggest);
        impUseRows(impSheets[biggest].rows);
      } else {
        const text = decodeText(buf);
        const firstLine = text.split("\n")[0] || "";
        impUseRows(parseCSV(text, /\.tsv$/i.test(file.name) ? "\t" : detectDelim(firstLine)));
      }
    } catch (err) {
      impError("Não foi possível ler o arquivo: " + err.message);
    }
  });

  $("#imp-sheet")?.addEventListener("change", e => impUseRows(impSheets[+e.target.value].rows));

  $("#imp-run")?.addEventListener("click", () => {
    if (!impRows?.length) return;

    if (impSub === "mine" && impMode === "update") { // completa registros que já existem
      const porCodigo = new Map(state.collections.map(c => [normTxt(c.code), c]));
      let atualizados = 0, semCodigo = 0, naoAchados = 0, campos = 0;
      impRows.forEach(row => {
        const obj = impBuildRow(row);
        if (!obj.code) { semCodigo++; return; }
        const alvo = porCodigo.get(normTxt(obj.code));
        if (!alvo) { naoAchados++; return; }
        let mudou = false;
        Object.entries(obj).forEach(([k, v]) => {
          if (k === "code" || !v) return; // nunca sobrescreve com vazio
          if (k === "notes" && alvo.notes && alvo.notes !== v) {
            if (!alvo.notes.includes(v)) { alvo.notes += "\n" + v; mudou = true; campos++; }
            return;
          }
          if (alvo[k] !== v) { alvo[k] = v; mudou = true; campos++; }
        });
        if (mudou) atualizados++;
      });
      save({ dirtyLists: ["collections"], views: ["coll", "dash", "mapa", "trip"] });
      markDirty(["coll", "dash", "mapa", "trip"]);
      renderDirty();
      impModal.close();
      alert(`✅ ${atualizados} ${atualizados === 1 ? "coleta atualizada" : "coletas atualizadas"} (${campos} ${campos === 1 ? "campo preenchido" : "campos preenchidos"}).`
        + (naoAchados ? `\n${naoAchados} código(s) da planilha não existem no app.` : "")
        + (semCodigo ? `\n${semCodigo} linha(s) sem código foram ignoradas.` : ""));
      return;
    }

    const skipDup = $("#imp-skipdup")?.checked;
    const existing = new Set(state.collections.map(c => normTxt(c.code)).filter(Boolean));
    let added = 0, skipped = 0, noDate = 0;
    impRows.forEach(row => {
      const obj = impBuildRow(row);
      if (impSub === "mine") {
        if (skipDup && obj.code && existing.has(normTxt(obj.code))) { skipped++; return; }
        if (obj.code) existing.add(normTxt(obj.code));
        // só conta como problema se havia data escrita mas não foi reconhecida (célula vazia não é erro)
        if (impMap.date !== undefined && !isBlank(row[impMap.date]) && !/^\d{4}-\d{2}-\d{2}$/.test(obj.date)) noDate++;
        state.collections.push({ id: uid(), ...obj });
      } else {
        state.samples.push({ id: uid(), ...obj });
      }
      added++;
    });
    const listName = impSub === "mine" ? "collections" : "samples";
    save({ dirtyLists: [listName], views: ["coll", "dash", "mapa", "trip"] });
    markDirty(["coll", "dash", "mapa", "trip"]);
    renderDirty();
    impModal.close();
    alert(`✅ ${added} ${added === 1 ? "registro importado" : "registros importados"}.`
      + (skipped ? `\n${skipped} ignorado(s) por código repetido.` : "")
      + (noDate ? `\n${noDate} com data em formato não reconhecido (texto preservado).` : ""));
  });
}

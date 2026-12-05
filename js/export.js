/* ================= exportações: CSV, Darwin Core, Material examinado e Etiquetas PDF ================= */
import { PAIS_EN, PREF_ETQ_CONFIG, PREF_MAT_CONFIG } from "./config.js";
import { cancelarConsultaFungoGBIF, completarFungoPeloGBIF } from "./gbif.js";
import {
  codigoEtiqueta,
  codPaisDe,
  coordEtiqueta,
  coordPar,
  dataEtiqueta,
  dataPeriodico,
  ehHemiptera,
  esc,
  grauMinSeg,
  grupoCurto,
  hojeLocal,
  italico,
  NOME_SEM_AUTOR,
  normBusca,
  normTxt,
  notasDaEtiqueta,
  numeroColeta,
  segItalico,
} from "./norm.js";
import { culturesForCollection, lsGet, lsSet } from "./state.js";
import { $, toast } from "./ui.js";

function resolvedCultureCode(r) {
  const direct = String(r?.cultureCode || "").trim();
  const linked = r?.id ? culturesForCollection(r.id) : [];
  const isValidated = cu =>
    cu.validationStatus === "confirmado"
    || cu.matchesSource === "confirmado"
    || cu.validation === "confirmado";
  const valWithInpa = linked.find(cu => isValidated(cu) && String(cu.inpaFungosCode || "").trim());
  if (valWithInpa) return String(valWithInpa.inpaFungosCode).trim();
  if (direct) return direct;
  const anyInpa = linked.find(cu => String(cu.inpaFungosCode || "").trim());
  if (anyInpa) return String(anyInpa.inpaFungosCode).trim();
  const valWithCode = linked.find(cu => isValidated(cu) && String(cu.code || "").trim());
  return valWithCode ? String(valWithCode.code).trim() : "";
}

/* ================= CSV ================= */

export function csvDownload(filename, header, rows) {
  const quote = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const txt = "\uFEFF" + [header, ...rows].map(r => r.map(quote).join(";")).join("\r\n");
  const blob = new Blob([txt], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function exportarCSV({ regs, mine }) {
  if (!regs.length) { toast("Nenhum registro visível — ajuste a busca, os filtros ou a seleção."); return; }
  const today = hojeLocal();
  if (mine) {
    csvDownload(
      `coletas-${today}.csv`,
      [
        "Data", "Coleta", "Tipo da coleção", "Voucher de herbário", "Barcode de herbário", "Fotografado",
        "ID atual", "Hospedeiro", "Grupo do hospedeiro", "Localidade", "Localidade de campo",
        "Latitude", "Longitude", "Precisão GPS (m)", "Altitude (m)", "Substrato",
        "Modo de busca", "Profundidade solo (cm)", "Fase (morfo)", "Sílica", "CTAB",
        "Pasta de fotos", "Notas", "Cultura", "Código da cultura", "DNA",
        "SSU", "LSU", "TEF1", "RPB1", "RPB2", "Genoma", "GenBank",
        "DNA hospedeiro", "Seq. hospedeiro", "GenBank hospedeiro",
        "Família", "Autor do nome", "Determinador", "Data de determinação",
        "País", "Estado", "Município", "Coletores adicionais", "Expedição (ID)",
      ],
      regs.map(c => [
        c.date, c.code, c.colltype, c.voucher, c.barcode, c.photographed === "sim" ? "sim" : "não",
        c.currentId, c.host, c.hostGroup, c.locality, c.site,
        c.lat, c.lon, c.gpsAcc, c.altitude, c.substrate,
        c.surveyMode, c.emergenceDepthCm, c.morphStage, c.silica === "sim" ? "sim" : "", c.ctab === "sim" ? "sim" : "",
        c.photos, c.notes, c.culture, c.cultureCode || resolvedCultureCode(c), c.dna,
        c.ssu, c.lsu, c.tef1, c.rpb1, c.rpb2, c.genome, c.genbank,
        c.hostDna, c.hostSeq, c.hostGenbank,
        c.family, c.author, c.determiner, c.detDate,
        c.country, c.stateProv, c.municipality, c.addColl, c.tripId,
      ])
    );
  } else {
    csvDownload(
      `amostras-colecoes-${today}.csv`,
      [
        "Fonte", "Coleção", "Número de catálogo", "Status de tipo",
        "ID atual", "Hospedeiro", "Grupo do hospedeiro", "Localidade", "Latitude", "Longitude",
        "Coletor", "Data de coleta", "Determinador", "Data de determinação",
        "Devolução empréstimo", "Devolvido", "Museômica", "GenBank", "Fotos", "Expedição (ID)", "Notas",
      ],
      regs.map(s => [
        s.source, s.collection, s.catalogNumber, s.typeStatus,
        s.currentId, s.host, s.hostGroup, s.locality, s.lat, s.lon,
        s.collector, s.collDate, s.determiner, s.detDate,
        s.loanReturnDate, (s.loanReturned === "sim" || s.loanReturned === true) ? "sim" : "",
        s.museomicsStatus, s.genbank, s.photos, s.tripId, s.notes,
      ])
    );
  }
  toast(`CSV: ${regs.length} ${regs.length === 1 ? "registro exportado" : "registros exportados"}.`);
}

/* ================= material examinado ================= */

export const MAT_PADRAO = {
  prefixo: "BRAZIL, Amazonas",
  coletor: "T. Alves Júnior",
  herbario: "INPA",
  hospedeiro: "sim",
  substrato: "sim",
  coords: "sim",
  tipo: "nao",
  cultura: "nao",
  genbank: "nao",
};

const TYPE_EN = {
  holotipo: "HOLOTYPE",
  isotipo: "ISOTYPE",
  paratipo: "PARATYPE",
  epitipo: "EPITYPE",
  lectotipo: "LECTOTYPE",
  neotipo: "NEOTYPE",
};

function formatTypeTag(typeStatus) {
  const raw = String(typeStatus || "").trim();
  if (!raw) return "";
  const norm = normTxt(raw);
  if (norm === "material adicional") return "";
  return TYPE_EN[norm] || raw.toUpperCase();
}

export const matConfig = () => {
  try { return { ...MAT_PADRAO, ...JSON.parse(lsGet(PREF_MAT_CONFIG) || "{}") }; }
  catch { return { ...MAT_PADRAO }; }
};

export function matRegistro(r, cfg, mine) {
  const partes = [], html = [];
  const add = (t, h) => { if (t) { partes.push(t); html.push(h ?? esc(t)); } };
  const pref = cfg.prefixo.trim();
  const paisRec = mine ? String(r.country || "").trim() : "";
  const estRec = mine ? String(r.stateProv || "").trim() : "";
  const munRec = mine ? String(r.municipality || "").trim() : "";
  let inicio = pref;
  if (pref && mine && (paisRec || estRec)) {
    const [prefPais = "", prefEstado = ""] = pref.split(",").map(t => t.trim());
    const codRec = codPaisDe(paisRec), codPref = codPaisDe(prefPais);
    const mesmoPais = !paisRec || (codRec && codRec === codPref) || normTxt(paisRec) === normTxt(prefPais);
    const mesmoEstado = !estRec || normTxt(estRec) === normTxt(prefEstado);
    if (!mesmoPais || !mesmoEstado) {
      const prefEmIngles = prefPais && prefPais === prefPais.toUpperCase() && (normTxt(prefPais) === "brazil" || !!PAIS_EN[codPref]);
      const pTxt = paisRec
        ? (mesmoPais && prefPais ? prefPais : (prefEmIngles && PAIS_EN[codRec] ? PAIS_EN[codRec] : paisRec.toUpperCase()))
        : (mesmoPais ? prefPais : "");
      const eTxt = estRec || (mesmoPais ? prefEstado : "");
      inicio = [pTxt, eTxt].filter(Boolean).join(", ");
    }
  }
  add(inicio);
  if (mine && munRec && !normTxt(r.locality).includes(normTxt(munRec))) add(munRec);
  add(String(r.locality || "").trim());
  if (cfg.coords === "sim" && r.lat && r.lon) {
    const la = grauMinSeg(r.lat, "lat"), lo = grauMinSeg(r.lon, "lon");
    if (la && lo) add(`${la} ${lo}`);
  }
  if (cfg.hospedeiro === "sim" && r.host) {
    const g = grupoCurto(r.hostGroup);
    add(`on ${r.host}${g ? ` (${g})` : ""}`, `on ${italico(r.host)}${g ? ` (${esc(g)})` : ""}`);
  }
  if (mine && cfg.substrato === "sim" && r.substrate) {
    add(`attached to ${r.substrate}`, `attached to ${italico(r.substrate)}`);
  }
  const typeTag = cfg.tipo === "sim" ? formatTypeTag(r.typeStatus) : "";
  if (mine) {
    add(dataPeriodico(r.date));
    const num = [cfg.coletor.trim(), r.code].filter(Boolean).join(" ");
    const voucher = String(r.voucher || "").trim();
    const herb = voucher
      ? (/^[A-Z]{2,}/.test(voucher) ? voucher : `${cfg.herbario.trim()} ${voucher}`.trim())
      : "";
    const paren = [herb, typeTag].filter(Boolean).join(", ");
    add(num + (paren ? ` (${paren})` : ""));
    if (cfg.cultura === "sim") {
      const cult = resolvedCultureCode(r);
      if (cult) add(`${typeTag === "HOLOTYPE" ? "ex-type culture" : "culture"} ${cult}`);
    }
  } else {
    add(dataPeriodico(r.collDate));
    add(r.collector ? `leg. ${r.collector}` : "");
    const col = String(r.collection || "").trim();
    const cat = String(r.catalogNumber || "").trim();
    const herb = cat
      ? (/^[A-Z]{2,}/.test(cat) || (col && normTxt(cat).startsWith(normTxt(col))) ? cat : [col, cat].filter(Boolean).join(" "))
      : col;
    const paren = [herb, typeTag].filter(Boolean).join(", ");
    add(paren ? `(${paren})` : "");
  }
  if (cfg.genbank === "sim") {
    const gb = String(r.genbank || "").trim();
    const hgb = mine ? String(r.hostGenbank || "").trim() : "";
    const gbStr = [gb, hgb ? `host: ${hgb}` : ""].filter(Boolean).join("; ");
    if (gbStr) add(`GenBank: ${gbStr}`);
  }
  // "(INPA 123)" e "(IAN)" colam na parte anterior, sem vírgula
  const juntar = arr => arr.reduce((s, p) => (s ? (p.startsWith("(") ? s + " " + p : s + ", " + p) : p), "");
  return { texto: juntar(partes) + ".", html: juntar(html) + "." };
}

export function matGerar(regs, cfg, mine) {
  const porEspecie = new Map();
  regs.forEach(r => {
    const k = String(r.currentId || "").trim() || "(sem identificação)";
    if (!porEspecie.has(k)) porEspecie.set(k, []);
    porEspecie.get(k).push(r);
  });
  const especies = [...porEspecie.keys()].sort((a, b) => (a.startsWith("(") ? 1 : b.startsWith("(") ? -1 : a.localeCompare(b)));
  const texto = [], html = [];
  especies.forEach(esp => {
    const lista = porEspecie.get(esp).sort((a, b) =>
      String(a.date || a.collDate || "").localeCompare(String(b.date || b.collDate || ""))
      || String(a.code || "").localeCompare(String(b.code || ""), "pt-BR", { numeric: true }));
    const itens = lista.map(r => matRegistro(r, cfg, mine));
    const rotulo = esp.startsWith("(") ? esc(esp) : `<b>${italico(esp)}</b>`;
    texto.push(`${esp}\nMaterial examined: ${itens.map(i => i.texto.replace(/\.$/, "")).join("; ")}.`);
    html.push(`<p>${rotulo}<br><b>Material examined</b>: ${itens.map(i => i.html.replace(/\.$/, "")).join("; ")}.</p>`);
  });
  return { texto: texto.join("\n\n"), html: html.join("\n"), especies: especies.length };
}

function ensureMatExtraControls(form) {
  if (!form || typeof document === "undefined") return;
  const extras = [
    { name: "tipo", label: "Status de tipo (Holótipo/Parátipo)", onlyMine: false },
    { name: "cultura", label: "Cultura (ex-type / INPA-Fungos)", onlyMine: true },
    { name: "genbank", label: "GenBank (acessos)", onlyMine: false },
  ];
  extras.forEach(({ name, label, onlyMine }) => {
    if (form.elements[name]) return;
    const div = document.createElement("div");
    div.className = onlyMine ? "field so-coletas" : "field";
    div.innerHTML = `<label>${esc(label)}</label><select name="${name}"><option value="nao">Omitir</option><option value="sim">Incluir</option></select>`;
    form.appendChild(div);
  });
}

export function abrirMaterial({ regs, mine, rotulo = "" }) {
  if (!regs.length) { toast("Nenhum registro visível — ajuste a busca, os filtros ou a seleção."); return; }
  const cfg = matConfig();
  const dlg = $("#mat-modal");
  $("#mat-titulo").textContent = `Material examinado — ${regs.length} ${regs.length === 1 ? "registro" : "registros"}${rotulo}`;
  const f = $("#mat-form");
  ensureMatExtraControls(f);
  const keys = Object.keys(MAT_PADRAO);
  keys.forEach(k => { if (f.elements[k]) f.elements[k].value = cfg[k]; });
  f.querySelectorAll(".so-coletas").forEach(el => { el.hidden = !mine; });
  const atualizar = () => {
    const c = { ...cfg };
    keys.forEach(k => { if (f.elements[k]) c[k] = f.elements[k].value; });
    lsSet(PREF_MAT_CONFIG, JSON.stringify(c));
    const out = matGerar(regs, c, mine);
    $("#mat-saida").innerHTML = out.html;
    dlg._saida = out;
    $("#mat-resumo").textContent = `${out.especies} ${out.especies === 1 ? "espécie" : "espécies"} · ${regs.length} ${regs.length === 1 ? "registro" : "registros"}`;
  };
  f.oninput = atualizar;
  atualizar();
  dlg.showModal();
}

export async function copiarMaterial(comItalico) {
  const out = $("#mat-modal")._saida;
  if (!out) return;
  try {
    if (comItalico && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({
        "text/html": new Blob([out.html], { type: "text/html" }),
        "text/plain": new Blob([out.texto], { type: "text/plain" }),
      })]);
    } else await navigator.clipboard.writeText(out.texto);
    toast(comItalico ? "Copiado com itálico — cole no Word ou no Google Docs." : "Copiado como texto simples.");
  } catch {
    // sem permissão de área de transferência: seleciona o texto para copiar à mão
    const sel = getSelection(), rng = document.createRange();
    rng.selectNodeContents($("#mat-saida"));
    sel.removeAllRanges();
    sel.addRange(rng);
    toast("Não consegui copiar sozinho — o texto está selecionado: use Ctrl+C.");
  }
}

/* ================= etiquetas de herbário (12 × 7 cm em PDF A4) ================= */

export const ETQ_W = 120;
export const ETQ_H = 70;
export const ETQ_PADRAO = {
  titulo: "TAJ Collection",
  subtitulo: "Manaus-Amazonas-Brasil",
  coletor: "Alves Júnior, T.",
  pais: "Brasil",
  estado: "Amazonas",
  ecologia: "sim",
  notas: "sim",
  folha: "6",
};

export const etqConfig = () => {
  try { return { ...ETQ_PADRAO, ...JSON.parse(lsGet(PREF_ETQ_CONFIG) || "{}") }; }
  catch { return { ...ETQ_PADRAO }; }
};

/* Conteúdo de uma etiqueta em linhas de segmentos { t, b (negrito), i (itálico) }.
 * Devolve também os avisos do que está faltando. */
export function montarEtiqueta(c, cfg) {
  const avisos = [];
  const seg = (t, o = {}) => ({ t: String(t), b: !!o.b, i: !!o.i });
  const nome = txt => segItalico(txt).map((p, k) => ({ t: (k ? " " : "") + p.txt, i: p.ital, b: false }));
  const num = numeroColeta(c);
  if (!c.code) avisos.push("sem código de coleta");
  const fam = String(c.family || "").trim();
  if (!fam) avisos.push("sem família");
  const taxon = String(c.currentId || "").trim();
  if (!taxon) avisos.push("sem identificação");
  else if (!String(c.author || "").trim() && !NOME_SEM_AUTOR.test(taxon)) avisos.push("sem autor do nome");
  const det = [String(c.determiner || "").trim(), String(c.detDate || "").trim() ? dataEtiqueta(c.detDate) : ""].filter(Boolean);
  if (!c.determiner) avisos.push("sem determinador");
  const lugar = [c.country || cfg.pais, c.stateProv || cfg.estado, c.municipality].map(x => String(x || "").trim()).filter(Boolean);
  if (!String(c.municipality || "").trim()) avisos.push("sem município");
  if (!String(c.locality || "").trim()) avisos.push("sem localidade");
  const laEtq = coordEtiqueta(c.lat, "lat"), loEtq = coordEtiqueta(c.lon, "lon");
  const coords = laEtq && loEtq ? `${laEtq}, ${loEtq}` : "";
  if (!coords) avisos.push("sem coordenadas");
  if (!/^\d{4}-\d{2}-\d{2}/.test(c.date || "")) avisos.push("sem data de coleta");

  const corpo = [];
  if (taxon) corpo.push([...nome(taxon), ...(c.author ? [seg(" " + String(c.author).trim())] : [])]);
  if (det.length) corpo.push([seg("Det.: " + det.join(" - "))]);
  if (lugar.length) corpo.push([seg(lugar.join(", "), { b: true })]);
  if (c.locality) corpo.push([seg(String(c.locality).trim())]);
  if (coords) corpo.push([seg(coords + (c.gpsAcc ? `  (±${c.gpsAcc} m)` : ""))]);
  if (cfg.ecologia === "sim") {
    const eco = [];
    if (c.host) {
      eco.push(seg("Sobre "), ...nome(String(c.host).trim()));
      const g = grupoCurto(c.hostGroup);
      if (g) eco.push(seg(` (${g})`));
    }
    if (c.substrate) {
      if (eco.length) eco.push(seg("; "));
      eco.push(seg(c.host ? "em " : "Em "), ...nome(String(c.substrate).trim()));
    }
    if (eco.length) {
      if (!/\.\s*$/.test(eco[eco.length - 1].t)) eco.push(seg("."));
      corpo.push(eco);
    }
  }
  const notas = notasDaEtiqueta(c.notes);
  if (cfg.notas === "sim" && notas) corpo.push([seg(notas)]);
  return {
    numero: codigoEtiqueta(c),
    familia: fam.toUpperCase(),
    corpo,
    coletor: [cfg.coletor.trim(), num].filter(Boolean).join(" "),
    data: dataEtiqueta(c.date),
    adicionais: String(c.addColl || "").trim(),
    avisos,
  };
}

function fonte(doc, s, tam) {
  doc.setFont("times", s.b && s.i ? "bolditalic" : s.b ? "bold" : s.i ? "italic" : "normal");
  doc.setFontSize(tam);
}

/* Quebra segmentos com estilos diferentes em linhas que caibam na largura (mm). */
function quebrarSegmentos(doc, segs, largura, tam) {
  const pal = [];
  segs.forEach(s => String(s.t).split(/(\s+)/).forEach(p => { if (p) pal.push({ ...s, t: p }); }));
  const linhas = [[]];
  let w = 0;
  pal.forEach(p => {
    fonte(doc, p, tam);
    const pw = doc.getTextWidth(p.t);
    const espaco = /^\s+$/.test(p.t);
    if (!espaco && w + pw > largura && linhas[linhas.length - 1].length) {
      const ult = linhas[linhas.length - 1];
      while (ult.length && /^\s+$/.test(ult[ult.length - 1].t)) ult.pop();
      linhas.push([]);
      w = 0;
    }
    if (espaco && !linhas[linhas.length - 1].length) return;
    linhas[linhas.length - 1].push(p);
    w += pw;
  });
  return linhas;
}

/* "Caneta" de uma etiqueta: desenha em coordenadas locais (u ao longo dos 12 cm, v ao longo dos 7 cm)
 * e converte para a folha — em pé ou deitada (girada 90°, lendo de baixo para cima). */
function caneta(doc, x0, y0, deitada) {
  const P = deitada ? (u, v) => [x0 + v, y0 + ETQ_W - u] : (u, v) => [x0 + u, y0 + v];
  const ang = deitada ? 90 : 0;
  return {
    text(t, u, v, o = {}) {
      const w = doc.getTextWidth(t);
      const u0 = o.align === "right" ? u - w : o.align === "center" ? u - w / 2 : u;
      const [X, Y] = P(u0, v);
      doc.text(t, X, Y, ang ? { angle: ang } : undefined);
    },
    line(u1, v1, u2, v2) {
      const [a, b] = P(u1, v1), [c, d] = P(u2, v2);
      doc.line(a, b, c, d);
    },
  };
}

function desenharSegmentos(doc, pen, linha, u, v, tam) {
  linha.forEach(s => { fonte(doc, s, tam); pen.text(s.t, u, v); u += doc.getTextWidth(s.t); });
}

function etiquetaEstoura(doc, e) {
  const M = 6, L = ETQ_W - 2 * M, pt = 0.3528, vFam = 20.5;
  const vRodape = ETQ_H - 6.2 - (e.adicionais ? 4 : 0);
  const topo = vFam + 1.5, base = vRodape - 4.2;
  const tam = 6.5, passo = tam * pt * 1.32;
  const linhas = e.corpo.flatMap(l => quebrarSegmentos(doc, l, L, tam));
  if (!linhas.length) return false;
  return topo + passo * 0.9 + (linhas.length - 1) * passo > base + 0.5;
}

function desenharEtiqueta(doc, e, cfg, x0, y0, deitada = false) {
  const pen = caneta(doc, x0, y0, deitada);
  const M = 6;
  const L = ETQ_W - 2 * M;
  const pt = 0.3528;
  doc.setDrawColor(0); doc.setTextColor(0);
  doc.setLineWidth(0.35);
  pen.line(M, 4, ETQ_W - M, 4);
  pen.line(M, ETQ_H - 4, ETQ_W - M, ETQ_H - 4);
  // cabeçalho centralizado
  doc.setFont("helvetica", "bold"); doc.setFontSize(15);
  pen.text(cfg.titulo, ETQ_W / 2, 10.5, { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
  if (cfg.subtitulo) pen.text(cfg.subtitulo, ETQ_W / 2, 14.5, { align: "center" });

  // família · número
  const vFam = 20.5;
  doc.setFont("times", "bold"); doc.setFontSize(11);
  if (e.familia) pen.text(e.familia, M, vFam);
  if (e.numero) pen.text(e.numero, ETQ_W - M, vFam, { align: "right" });

  // rodapé: coletor · data e coletores adicionais
  const vRodape = ETQ_H - 6.2 - (e.adicionais ? 4 : 0);
  // corpo: encolhe a fonte até caber entre a família e o rodapé (mínimo 6,5 pt)
  const topo = vFam + 1.5, base = vRodape - 4.2;
  let tam = 10, linhas = [], alt = 0;
  for (let t = 10; t >= 6.5; t = Math.round((t - 0.25) * 100) / 100) {
    tam = t;
    linhas = e.corpo.flatMap(l => quebrarSegmentos(doc, l, L, tam));
    alt = linhas.length * tam * pt * 1.32;
    if (alt <= base - topo) break;
  }
  const passo = tam * pt * 1.32;
  let v = topo + passo * 0.9;
  linhas.forEach(l => { if (v <= base + 0.5) desenharSegmentos(doc, pen, l, M, v, tam); v += passo; });

  doc.setFont("times", "bold"); doc.setFontSize(10.5);
  if (e.coletor) pen.text(e.coletor, M, vRodape);
  if (e.data) pen.text(e.data, ETQ_W - M, vRodape, { align: "right" });
  if (e.adicionais) {
    doc.setFont("times", "normal"); doc.setFontSize(9);
    const add = doc.splitTextToSize("& " + e.adicionais.replace(/^&\s*/, ""), L)[0];
    pen.text(add, M, vRodape + 4);
  }
}

function marcasDeCorte(doc, x, y, w, h) {
  doc.setDrawColor(150); doc.setLineWidth(0.15);
  const c = 2.5, d = 1;
  [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].forEach(([cx, cy]) => {
    const sx = cx === x ? -1 : 1, sy = cy === y ? -1 : 1;
    doc.line(cx + sx * d, cy, cx + sx * (d + c), cy);
    doc.line(cx, cy + sy * d, cx, cy + sy * (d + c));
  });
  doc.setDrawColor(0);
}

/* Posições numa folha A4 retrato (210 × 297 mm).
 * "6": 4 em pé numa coluna + 2 deitadas na faixa lateral (aproveita ~81% da folha).
 * "4": 4 em pé, todas na mesma direção (~57%). */
function posicoesFolha(modo) {
  if (modo === "4") {
    const x = (210 - ETQ_W) / 2, y0 = (297 - 4 * ETQ_H) / 2;
    return [0, 1, 2, 3].map(k => ({ x, y: y0 + k * ETQ_H, deitada: false }));
  }
  const folga = (210 - ETQ_W - ETQ_H) / 3;
  const xA = folga, xB = folga + ETQ_W + folga;
  const yA = (297 - 4 * ETQ_H) / 2, yB = (297 - 2 * ETQ_W) / 2;
  return [
    ...[0, 1, 2, 3].map(k => ({ x: xA, y: yA + k * ETQ_H, deitada: false })),
    ...[0, 1].map(k => ({ x: xB, y: yB + k * ETQ_W, deitada: true })),
  ];
}

const porFolha = cfg => posicoesFolha(cfg.folha).length;

export function gerarPDFEtiquetas(regs, cfg) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  doc.setProperties({ title: `Etiquetas ${cfg.titulo}`, creator: "PhD Tracker" });
  const pos = posicoesFolha(cfg.folha);
  regs.forEach((c, i) => {
    const k = i % pos.length;
    if (i && !k) doc.addPage();
    const { x, y, deitada } = pos[k];
    marcasDeCorte(doc, x, y, deitada ? ETQ_H : ETQ_W, deitada ? ETQ_W : ETQ_H);
    desenharEtiqueta(doc, montarEtiqueta(c, cfg), cfg, x, y, deitada);
  });
  return doc;
}

let jspdfPronto = null;
export function carregarJsPDF() {
  if (window.jspdf) return Promise.resolve();
  if (jspdfPronto) return jspdfPronto;
  jspdfPronto = new Promise((ok, falha) => {
    const js = document.createElement("script");
    js.src = "./vendor/jspdf/jspdf.umd.min.js";
    js.onload = () => ok();
    js.onerror = () => { jspdfPronto = null; falha(new Error("não consegui carregar o gerador de PDF")); };
    document.head.appendChild(js);
  });
  return jspdfPronto;
}

let etqPool = [];
let etqSel = new Set();
let etqBusca = "";
let etqAncora = null;
let etqVisiveis = [];
let etqURL = null;
let exportCallbacks = {};
let exportModalsInited = false;

function parseCodeParts(code) {
  const raw = String(code || "").trim();
  if (!raw) return null;
  const m = raw.match(/^([A-Za-z]*)\s*-?\s*0*(\d+)([A-Za-z]*)$/);
  if (!m) return null;
  return {
    prefix: m[1].toUpperCase(),
    num: Number(m[2]),
    suffix: m[3].toUpperCase(),
  };
}

export function filtrarEtqPool(pool, query) {
  const raw = String(query || "").trim();
  if (!raw) return pool;
  const tokens = raw.split(/[,;]+/).map(t => t.trim()).filter(Boolean);
  if (!tokens.length) return pool;
  const multi = tokens.length > 1;
  const isIsoDateFrag = s => /^(?:19|20)\d{2}-\d{1,2}(?:-\d{1,2})?$/.test(s);

  const matchers = tokens.map(tok => {
    if (!isIsoDateFrag(tok)) {
      const rm = tok.match(/^([A-Za-z]+)?\s*-?\s*0*(\d+)\s*(?:–|—|\.\.|-)\s*([A-Za-z]+)?\s*-?\s*0*(\d+)$/);
      if (rm) {
        const p1 = (rm[1] || "").toUpperCase();
        const p2 = (rm[3] || "").toUpperCase();
        const n1 = Number(rm[2]), n2 = Number(rm[4]);
        if (p1 || p2 || n1 <= n2) {
          const lo = Math.min(n1, n2), hi = Math.max(n1, n2);
          const pref = p1 || p2;
          return r => {
            const cp = parseCodeParts(r.code);
            if (!cp || cp.num < lo || cp.num > hi) return false;
            if (p1 && p2 && p1 !== p2) return cp.prefix === p1 || cp.prefix === p2;
            return !pref || cp.prefix === pref;
          };
        }
      }
    }
    if (multi) {
      if (/^\d+$/.test(tok)) {
        const target = Number(tok);
        return r => {
          const cp = parseCodeParts(r.code);
          return !!cp && cp.num === target;
        };
      }
      const exact = parseCodeParts(tok);
      if (exact && exact.prefix) {
        return r => {
          const cp = parseCodeParts(r.code);
          return !!cp && cp.prefix === exact.prefix && cp.num === exact.num && (!exact.suffix || cp.suffix === exact.suffix);
        };
      }
    }
    const nq = normBusca(tok);
    const compactQ = nq.replace(/[\s-]+/g, "");
    const exactSingle = parseCodeParts(tok);
    return r => {
      const hay = normBusca([
        r.code, r.currentId, r.locality, r.site, r.municipality, r.host, r.hostGroup, r.date,
      ].filter(Boolean).join(" "));
      if (hay.includes(nq)) return true;
      if (compactQ) {
        const compactCode = normBusca(r.code || "").replace(/[\s-]+/g, "");
        if (compactCode.includes(compactQ)) return true;
      }
      if (exactSingle) {
        const cp = parseCodeParts(r.code);
        if (cp && (!exactSingle.prefix || cp.prefix === exactSingle.prefix)
          && cp.num === exactSingle.num
          && (!exactSingle.suffix || cp.suffix === exactSingle.suffix)) return true;
      }
      return false;
    };
  });

  return pool.filter(r => matchers.some(fn => fn(r)));
}

const etqSelecionados = () => etqPool.filter(r => etqSel.has(r.id));

function atualizarEtqPickerResumo() {
  const sum = $("#etq-picker-sum");
  if (!sum) return;
  const nSel = etqSelecionados().length;
  const total = etqPool.length;
  const filtroInfo = etqBusca.trim() ? ` · mostrando ${etqVisiveis.length}` : "";
  sum.textContent = `Selecionar coletas para imprimir (${nSel} de ${total} ${nSel === 1 ? "selecionada" : "selecionadas"}${filtroInfo})`;
}

function renderEtqPicker() {
  etqVisiveis = filtrarEtqPool(etqPool, etqBusca);
  atualizarEtqPickerResumo();
  const lista = $("#etq-lista");
  if (!lista) return;
  if (!etqVisiveis.length) {
    lista.innerHTML = `<div class="etq-lista-empty">Nenhuma coleta corresponde à busca “${esc(etqBusca.trim())}”.</div>`;
    return;
  }
  lista.innerHTML = etqVisiveis.map((r, i) => {
    const checked = etqSel.has(r.id);
    const loc = String(r.locality || "").trim();
    const dt = String(r.date || "").trim();
    return `<label class="etq-item${checked ? " sel" : ""}" data-id="${esc(r.id)}">`
      + `<input type="checkbox" class="etq-cb" data-i="${i}" data-id="${esc(r.id)}" ${checked ? "checked" : ""}>`
      + `<span class="etq-item-code">${esc(r.code || "(sem código)")}</span>`
      + `<span class="etq-item-main">`
      + `<i>${esc(r.currentId || "sem identificação")}</i>`
      + (loc ? ` <span class="etq-item-loc">· ${esc(loc)}</span>` : "")
      + `</span>`
      + (dt ? `<span class="etq-item-date">${esc(dt)}</span>` : "")
      + `</label>`;
  }).join("");
}

function syncEtqPickerChecks() {
  atualizarEtqPickerResumo();
  const lista = $("#etq-lista");
  if (!lista) return;
  lista.querySelectorAll(".etq-item").forEach(row => {
    const on = etqSel.has(row.dataset.id);
    row.classList.toggle("sel", on);
    const cb = row.querySelector("input.etq-cb");
    if (cb) cb.checked = on;
  });
}

function lerCfgEtq() {
  const f = $("#etq-form"), c = { ...ETQ_PADRAO };
  Object.keys(ETQ_PADRAO).forEach(k => { if (f.elements[k]) c[k] = f.elements[k].value; });
  lsSet(PREF_ETQ_CONFIG, JSON.stringify(c));
  return c;
}

function atualizarEtiquetas() {
  const cfg = lerCfgEtq();
  const regs = etqSelecionados();
  const nSel = regs.length;
  $("#etq-titulo").textContent = `Etiquetas de herbário — ${nSel} ${nSel === 1 ? "selecionada" : "selecionadas"}`;
  atualizarEtqPickerResumo();
  if (etqURL) {
    URL.revokeObjectURL(etqURL);
    etqURL = null;
  }
  const avisosEl = $("#etq-avisos");
  const gbifBtn = $("#etq-gbif");
  const gbifWrap = $("#etq-gbif-wrap");
  const baixarBtn = $("#etq-baixar");
  const previaEl = $("#etq-previa");

  if (!nSel) {
    $("#etq-resumo").textContent = "Nenhuma coleta selecionada — marque ao menos uma acima para gerar o PDF.";
    if (avisosEl) { avisosEl.innerHTML = ""; avisosEl.hidden = true; }
    if (gbifBtn) gbifBtn.hidden = true;
    if (gbifWrap) gbifWrap.hidden = true;
    if (baixarBtn) baixarBtn.disabled = true;
    if (previaEl) previaEl.src = "about:blank";
    return;
  }

  if (baixarBtn) baixarBtn.disabled = false;
  const doc = gerarPDFEtiquetas(regs.slice(0, porFolha(cfg)), cfg);
  let nEstouro = 0;
  const comAviso = regs.map(c => {
    const etq = montarEtiqueta(c, cfg);
    if (etiquetaEstoura(doc, etq)) {
      etq.avisos.push("texto excede o espaço no limite de 6,5 pt (parte pode ser cortada)");
      nEstouro++;
    }
    return { c, a: etq.avisos };
  }).filter(x => x.a.length);
  const n = porFolha(cfg), paginas = Math.ceil(nSel / n);
  $("#etq-resumo").innerHTML = `${nSel} ${nSel === 1 ? "etiqueta" : "etiquetas"} em ${paginas} ${paginas === 1 ? "folha" : "folhas"} A4 (${n} por folha)`
    + (nEstouro ? ` · <b>⚠ ${nEstouro}</b> com texto excedendo 6,5 pt` : "")
    + (comAviso.length ? ` · <b>${comAviso.length}</b> com avisos — dá para imprimir assim, ou ajustar antes:` : " · nenhuma com avisos.");
  if (avisosEl) {
    avisosEl.innerHTML = comAviso.slice(0, 60).map(({ c, a }) =>
      `<li><button type="button" class="link-btn" data-etq-abrir="${esc(c.id)}">${esc(c.code || "(sem código)")}</button> — ${esc(a.join(", "))}</li>`).join("")
      + (comAviso.length > 60 ? `<li>… e mais ${comAviso.length - 60}</li>` : "");
    avisosEl.hidden = !comAviso.length;
  }
  const sug = regs.filter(c => c.currentId && (!c.family || (!c.author && !NOME_SEM_AUTOR.test(c.currentId)))).length;
  if (gbifBtn) {
    gbifBtn.hidden = !sug;
    gbifBtn.textContent = `Completar família e autor pelo GBIF (${sug})`;
  }
  if (gbifWrap) gbifWrap.hidden = !sug;
  etqURL = URL.createObjectURL(doc.output("blob"));
  if (previaEl) previaEl.src = etqURL + "#toolbar=0&navpanes=0&view=FitH";
}

export async function abrirEtiquetas({ regs, mine, rotulo = "" }) {
  if (!mine) { toast("Etiquetas são para as suas coletas — abra “Minhas coletas”."); return; }
  const ordenados = regs.slice().sort((a, b) => String(a.code || "").localeCompare(String(b.code || ""), "pt-BR", { numeric: true }));
  if (!ordenados.length) { toast("Nenhuma coleta visível — ajuste a busca, os filtros ou a seleção."); return; }
  const btn = $("#btn-etq"), rot = btn ? btn.textContent : "";
  if (btn && !window.jspdf) { btn.disabled = true; btn.textContent = "Carregando…"; }
  try { await carregarJsPDF(); } catch (e) { toast(e.message); return; }
  finally { if (btn) { btn.disabled = false; btn.textContent = rot; } }
  etqPool = ordenados;
  etqSel = new Set(ordenados.map(r => r.id));
  etqBusca = "";
  etqAncora = null;
  const buscaEl = $("#etq-busca");
  if (buscaEl) buscaEl.value = "";
  const pickerEl = $("#etq-picker");
  if (pickerEl) pickerEl.open = ordenados.length > 6 && !/selecionad/i.test(rotulo);
  const cfg = etqConfig();
  const f = $("#etq-form");
  Object.keys(ETQ_PADRAO).forEach(k => { if (f.elements[k]) f.elements[k].value = cfg[k]; });
  f.oninput = () => { clearTimeout(f._t); f._t = setTimeout(atualizarEtiquetas, 350); };
  renderEtqPicker();
  atualizarEtiquetas();
  $("#etq-modal").showModal();
}

export async function baixarEtiquetas() {
  const regs = etqSelecionados();
  if (!regs.length) return;
  await carregarJsPDF();
  const cfg = lerCfgEtq();
  const doc = gerarPDFEtiquetas(regs, cfg);
  const cods = regs.map(c => String(c.code || "").trim().replace(/[^A-Za-z0-9_-]+/g, "")).filter(Boolean);
  const faixa = cods.length ? (cods.length === 1 ? cods[0] : `${cods[0]}-${cods[cods.length - 1]}`) : "";
  doc.save(`etiquetas${faixa ? "-" + faixa : ""}-${hojeLocal()}.pdf`);
  toast(`PDF com ${regs.length} ${regs.length === 1 ? "etiqueta" : "etiquetas"} gerado. Imprima em 100% (“tamanho real”), sem ajustar à página.`);
}

/* ================= Darwin Core =================
 * Padrão do GBIF/speciesLink/IPT: vírgula, UTF-8 sem BOM, nomes de termos oficiais.
 * Campos geográficos e taxonômicos por registro têm prioridade sobre o padrão do Material examinado. */
export function buildDarwinCoreData({ regs, mine, cfg = matConfig() }) {
  const [paisPadraoBruto = "", estadoPadrao = ""] = cfg.prefixo.split(",").map(t => t.trim());
  const paisPadrao = paisPadraoBruto ? paisPadraoBruto.charAt(0).toUpperCase() + paisPadraoBruto.slice(1).toLowerCase() : "";
  const codPadrao = codPaisDe(paisPadrao);
  const iso = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? v : "");
  const partes = v => { const m = iso(v).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? [m[1], String(+m[2]), String(+m[3])] : ["", "", ""]; };
  const associados = r => [
    r.host ? `host: ${r.host}${r.hostGroup ? ` (${grupoCurto(r.hostGroup)})` : ""}` : "",
    mine && r.substrate ? `substrate: ${r.substrate}` : "",
  ].filter(Boolean).join(" | ");
  const buildDynamic = r => {
    const dyn = {};
    if (mine) {
      if (String(r.surveyMode || "").trim()) dyn.surveyMode = String(r.surveyMode).trim();
      if (String(r.emergenceDepthCm ?? "").trim() !== "") {
        const num = Number(String(r.emergenceDepthCm).replace(",", "."));
        dyn.emergenceDepthCm = Number.isFinite(num) ? num : String(r.emergenceDepthCm).trim();
      }
      if (String(r.morphStage || "").trim()) dyn.morphStage = String(r.morphStage).trim();
      if (r.silica === "sim") dyn.silica = true;
      if (r.ctab === "sim") dyn.ctab = true;
      const cult = String(r.cultureCode || "").trim() || resolvedCultureCode(r);
      if (cult) dyn.cultureCode = cult;
      if (String(r.hostDna || "").trim()) dyn.hostDna = String(r.hostDna).trim();
      if (String(r.hostSeq || "").trim()) dyn.hostSeq = String(r.hostSeq).trim();
      if (String(r.hostGenbank || "").trim()) dyn.hostGenbank = String(r.hostGenbank).trim();
    } else {
      if (String(r.museomicsStatus || "").trim()) dyn.museomicsStatus = String(r.museomicsStatus).trim();
      if (String(r.loanReturnDate || "").trim()) dyn.loanReturnDate = String(r.loanReturnDate).trim();
      if (r.loanReturned === "sim" || r.loanReturned === true) dyn.loanReturned = true;
    }
    return Object.keys(dyn).length ? JSON.stringify(dyn) : "";
  };
  const termos = [
    "occurrenceID", "basisOfRecord", "institutionCode", "catalogNumber", "otherCatalogNumbers", "recordNumber", "recordedBy",
    "eventDate", "year", "month", "day", "country", "countryCode", "stateProvince", "municipality", "locality",
    "minimumElevationInMeters", "decimalLatitude", "decimalLongitude", "geodeticDatum", "coordinateUncertaintyInMeters",
    "scientificName", "scientificNameAuthorship", "kingdom", "family", "typeStatus", "identifiedBy", "dateIdentified",
    "associatedTaxa", "associatedSequences", "associatedMedia", "preparations", "dynamicProperties", "occurrenceRemarks",
  ];
  const linhas = regs.map(r => {
    const data = mine ? r.date : r.collDate;
    const [ano, mes, dia] = partes(data);
    const p = coordPar(r.lat, r.lon);
    const paisRaw = mine ? String(r.country || "").trim() : "";
    const estadoRaw = mine ? String(r.stateProv || "").trim() : "";
    const paisRec = paisRaw || paisPadrao;
    const codRec = codPaisDe(paisRec);
    const mesmoPais = !paisRaw || (codRec && codRec === codPadrao) || normTxt(paisRaw) === normTxt(paisPadrao);
    const estadoRec = estadoRaw || (mesmoPais ? estadoPadrao : "");
    const coletores = mine
      ? [cfg.coletor.trim(), ...String(r.addColl || "").split(/[;|]+/).map(s => s.trim())].filter(Boolean).join(" | ")
      : (r.collector || "");
    const voucher = mine ? String(r.voucher || "").trim() : "";
    const barcode = mine ? String(r.barcode || "").trim() : "";
    const typeRaw = String(r.typeStatus || "").trim();
    const v = {
      occurrenceID: mine ? (r.code || r.id) : `${r.collection || "colecao"}:${r.id}`,
      basisOfRecord: "PreservedSpecimen",
      institutionCode: mine ? cfg.herbario : (r.collection || ""),
      catalogNumber: mine ? (voucher || barcode) : String(r.catalogNumber || "").trim(),
      otherCatalogNumbers: mine && voucher && barcode && barcode !== voucher ? barcode : "",
      recordNumber: mine ? (r.code || "") : "",
      recordedBy: coletores,
      eventDate: iso(data), year: ano, month: mes, day: dia,
      country: paisRec, countryCode: codRec, stateProvince: estadoRec,
      municipality: mine ? (r.municipality || "") : "",
      locality: r.locality || "",
      minimumElevationInMeters: mine && String(r.altitude ?? "").trim() !== "" ? String(r.altitude).trim() : "",
      decimalLatitude: p ? String(p[0]) : "", decimalLongitude: p ? String(p[1]) : "",
      geodeticDatum: p ? "WGS84" : "",
      coordinateUncertaintyInMeters: p ? (r.gpsAcc || "") : "",
      scientificName: r.currentId || "",
      scientificNameAuthorship: mine ? (r.author || "") : "",
      kingdom: "Fungi",
      family: mine ? (r.family || "") : "",
      typeStatus: typeRaw && normTxt(typeRaw) !== "material adicional" ? typeRaw : "",
      identifiedBy: r.determiner || "", dateIdentified: r.detDate || "",
      associatedTaxa: associados(r),
      associatedSequences: String(r.genbank || "").split(/[,;\s]+/).filter(Boolean).join(" | "),
      associatedMedia: r.photos ? String(r.photos).trim() : "",
      preparations: mine ? (r.colltype || "") : "",
      dynamicProperties: buildDynamic(r),
      occurrenceRemarks: String(r.notes || "").replace(/\s*\n\s*/g, " | "),
    };
    return termos.map(t => v[t] ?? "");
  });
  return { termos, linhas };
}

export function exportarDarwinCore({ regs, mine }) {
  if (!regs.length) { toast("Nenhum registro visível — ajuste a busca, os filtros ou a seleção."); return; }
  const { termos, linhas } = buildDarwinCoreData({ regs, mine });
  const q = c => (/[",\n\r]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c));
  const txt = [termos, ...linhas].map(l => l.map(q).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([txt], { type: "text/csv;charset=utf-8" }));
  a.download = `darwin-core-${mine ? "coletas" : "amostras"}-${hojeLocal()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast(`Darwin Core: ${regs.length} ${regs.length === 1 ? "registro exportado" : "registros exportados"}.`);
}

export function initExportModals(callbacks = {}) {
  exportCallbacks = callbacks;
  if (exportModalsInited || typeof document === "undefined") return;
  exportModalsInited = true;

  $("#mat-copiar")?.addEventListener("click", () => copiarMaterial(true));
  $("#mat-copiar-txt")?.addEventListener("click", () => copiarMaterial(false));
  $("#mat-fechar")?.addEventListener("click", () => $("#mat-modal").close());

  $("#etq-busca")?.addEventListener("input", e => {
    etqBusca = e.target.value;
    etqAncora = null;
    renderEtqPicker();
  });
  $("#etq-picker")?.addEventListener("click", e => {
    const acao = e.target.closest("[data-etq-sel]")?.dataset.etqSel;
    if (!acao) return;
    etqAncora = null;
    if (acao === "todas") {
      const alvos = etqBusca.trim() ? etqVisiveis : etqPool;
      etqSel = new Set(alvos.map(r => r.id));
    } else if (acao === "nenhuma") {
      etqSel.clear();
    } else if (acao === "hemi") {
      etqSel = new Set(etqPool.filter(ehHemiptera).map(r => r.id));
    } else if (acao === "ult6") {
      etqSel = new Set(etqPool.slice(-6).map(r => r.id));
    } else if (acao === "ult12") {
      etqSel = new Set(etqPool.slice(-12).map(r => r.id));
    }
    syncEtqPickerChecks();
    atualizarEtiquetas();
  });
  let etqShiftDown = false;
  $("#etq-lista")?.addEventListener("mousedown", e => {
    etqShiftDown = !!e.shiftKey;
    if (e.shiftKey && e.target.closest(".etq-item")) e.preventDefault();
  });
  $("#etq-lista")?.addEventListener("click", e => {
    if (!e.target.matches("input.etq-cb")) return;
    const shift = Boolean(e.shiftKey || etqShiftDown);
    etqShiftDown = false;
    const i = Number(e.target.dataset.i);
    const marcar = e.target.checked;
    if (!Number.isInteger(i) || !etqVisiveis[i]) return;
    if (shift && etqAncora !== null && etqVisiveis[etqAncora]) {
      const [a, b] = [Math.min(etqAncora, i), Math.max(etqAncora, i)];
      for (let k = a; k <= b; k++) {
        if (marcar) etqSel.add(etqVisiveis[k].id);
        else etqSel.delete(etqVisiveis[k].id);
      }
    } else if (marcar) {
      etqSel.add(etqVisiveis[i].id);
    } else {
      etqSel.delete(etqVisiveis[i].id);
    }
    etqAncora = i;
    syncEtqPickerChecks();
    atualizarEtiquetas();
  });

  $("#etq-baixar")?.addEventListener("click", baixarEtiquetas);
  $("#etq-gbif")?.addEventListener("click", () => {
    const alvos = etqSelecionados();
    if (!alvos.length) return;
    completarFungoPeloGBIF({
      regs: alvos,
      dlg: $("#etq-modal"),
      btn: $("#etq-gbif"),
      pushUndo: exportCallbacks.pushUndo,
      onUpdated: refreshed => {
        const byId = new Map(refreshed.map(r => [r.id, r]));
        etqPool = etqPool.map(r => byId.get(r.id) || r);
        renderEtqPicker();
        atualizarEtiquetas();
      },
    });
  });
  $("#etq-fechar")?.addEventListener("click", () => $("#etq-modal").close());
  $("#etq-modal")?.addEventListener("close", () => {
    cancelarConsultaFungoGBIF();
    const b = $("#etq-gbif");
    if (b) b.disabled = false;
  });
  $("#etq-avisos")?.addEventListener("click", e => {
    const id = e.target.closest("[data-etq-abrir]")?.dataset.etqAbrir;
    if (!id) return;
    $("#etq-modal").close();
    exportCallbacks.openRecord?.("mine", id);
  });
}

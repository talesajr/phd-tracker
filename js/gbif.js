/* ================= GBIF: sugestão de grupo do hospedeiro e preenchimento de fungos =================
 * Fontes para hospedeiros: mapeamentos aprovados → nomes populares → GBIF.
 * Nada é aplicado sem você aprovar. */
import { HOST_FLAT } from "./config.js";
import {
  esc,
  limparNomeFungo,
  matchHostGroup,
  NOME_SEM_AUTOR,
  normTxt,
} from "./norm.js";
import { mapaAprendido, save, state } from "./state.js";
import { $, markDirty, renderDirty, toast } from "./ui.js";

export const NOMES_POPULARES = [
  [["formiga", "formigas", "ant", "ants", "formicidae"], "Hymenoptera — Formicidae"],
  [["vespa", "vespas", "wasp", "wasps", "abelha", "abelhas", "bee", "bees", "marimbondo"], "Hymenoptera"],
  [["besouro", "besouros", "beetle", "beetles", "weevil", "weevils", "gorgulho", "vagalume", "firefly"], "Coleoptera"],
  [["mariposa", "mariposas", "moth", "moths", "borboleta", "butterfly", "lagarta", "caterpillar"], "Lepidoptera"],
  [["mosca", "moscas", "fly", "flies", "mosquito"], "Diptera"],
  [["grilo", "grilos", "cricket", "crickets", "gafanhoto", "grasshopper", "esperanca", "katydid"], "Orthoptera"],
  [["cigarra", "cigarras", "cicada", "cicadas"], "Hemiptera — Auchenorrhyncha"],
  [["cigarrinha", "leafhopper", "planthopper", "froghopper", "spittlebug", "treehopper", "jequitiranaboia"], "Hemiptera — Auchenorrhyncha"],
  [["percevejo", "percevejos", "stink bug", "assassin bug", "true bug"], "Hemiptera — Heteroptera"],
  [["pulgao", "aphid", "cochonilha", "scale insect", "mealybug", "psilideo", "psyllid", "whitefly", "mosca branca"], "Hemiptera — Sternorrhyncha"],
  [["aranha", "aranhas", "spider", "spiders", "aranae", "araneae"], "Araneae"],
  [["cupim", "cupins", "termite", "termites"], "Blattodea — Isoptera"],
  [["barata", "baratas", "cockroach", "roach"], "Blattodea"],
  [["louva deus", "mantis", "mantid"], "Mantodea"],
  [["bicho pau", "stick insect", "phasmid"], "Phasmatodea"],
  [["opiliao", "harvestman"], "Opiliones"],
  [["acaro", "mite", "carrapato", "tick"], "Acari"],
  [["centopeia", "lacraia", "centipede"], "Chilopoda"],
  [["piolho de cobra", "embua", "millipede"], "Diplopoda"],
  [["libelula", "dragonfly", "damselfly"], "Odonata"],
];

const ISOPTERA = new Set([
  "termitidae", "rhinotermitidae", "kalotermitidae", "termopsidae", "archotermopsidae",
  "hodotermitidae", "mastotermitidae", "serritermitidae", "stolotermitidae", "stylotermitidae",
]);

const HEMI_SUBORDEM = {};
[
  ["Auchenorrhyncha", "Cicadidae Cicadellidae Cercopidae Membracidae Fulgoridae Flatidae Derbidae Delphacidae Achilidae Cixiidae Dictyopharidae Issidae Nogodinidae Ricaniidae Aphrophoridae Clastopteridae Tettigarctidae Kinnaridae Meenoplidae Tropiduchidae Acanaloniidae Caliscelidae Eurybrachidae Lophopidae Aetalionidae Melizoderidae Epipygidae"],
  ["Sternorrhyncha", "Aphididae Coccidae Pseudococcidae Diaspididae Margarodidae Monophlebidae Ortheziidae Eriococcidae Kerriidae Psyllidae Triozidae Aleyrodidae Phylloxeridae Adelgidae Asterolecaniidae Dactylopiidae Calophyidae Liviidae Carsidaridae Lecanodiaspididae Kermesidae Cerococcidae Putoidae Rhizoecidae"],
  ["Heteroptera", "Pentatomidae Reduviidae Coreidae Lygaeidae Miridae Alydidae Pyrrhocoridae Largidae Scutelleridae Tingidae Rhopalidae Cydnidae Belostomatidae Nepidae Gerridae Veliidae Notonectidae Corixidae Aradidae Berytidae Anthocoridae Nabidae Enicocephalidae Thyreocoridae Plataspidae Acanthosomatidae Dinidoridae Tessaratomidae Urostylididae Rhyparochromidae Blissidae Geocoridae Oxycarenidae Saldidae Hydrometridae Mesoveliidae Naucoridae Gelastocoridae Ochteridae Pleidae Cimicidae Hebridae Leptopodidae Dipsocoridae Schizopteridae Ceratocombidae Microphysidae Joppeicidae"],
  ["Coleorrhyncha", "Peloridiidae"],
].forEach(([sub, fams]) => fams.split(" ").forEach(f => { HEMI_SUBORDEM[f.toLowerCase()] = sub; }));

const ORDEM_SINONIMOS = {
  Uropygi: "Thelyphonida", Microcoryphia: "Archaeognatha", Thysanura: "Zygentoma", Embiidina: "Embioptera",
  Phasmida: "Phasmatodea", Phthiraptera: "Psocodea", Isoptera: "Blattodea — Isoptera",
  Ixodida: "Acari", Trombidiformes: "Acari", Sarcoptiformes: "Acari", Mesostigmata: "Acari", Opilioacarida: "Acari", Holothyrida: "Acari",
};

export function grupoDoTaxon(t) {
  const fam = String(t.family || "").toLowerCase(), ord = t.order || "", cls = t.class || "";
  if (fam === "formicidae") return "Hymenoptera — Formicidae";
  if (ISOPTERA.has(fam)) return "Blattodea — Isoptera";
  if (ord === "Hemiptera") return HEMI_SUBORDEM[fam] ? "Hemiptera — " + HEMI_SUBORDEM[fam] : "Hemiptera (indet.)";
  if (ORDEM_SINONIMOS[ord]) return ORDEM_SINONIMOS[ord];
  if (HOST_FLAT.includes(ord)) return ord;
  if (HOST_FLAT.includes(cls)) return cls; // Chilopoda, Diplopoda, Collembola…
  return "";
}

export function limparNomeHospedeiro(s) {
  const t = String(s).replace(/\(.*?\)/g, " ")
    .replace(/\b(sp|spp|cf|aff|nr|gr|complex|complexo|group|grupo|indet|larva|ninfa|adulto|degradado)\b\.?/gi, " ")
    .replace(/[?]/g, " ").replace(/\s+/g, " ").trim();
  return t.split(" ").filter(Boolean).slice(0, 2).join(" ");
}

export function porNomePopular(host) {
  const n = " " + normTxt(host) + " ";
  for (const [termos, grupo] of NOMES_POPULARES) {
    if (termos.some(t => n.includes(" " + normTxt(t) + " "))) return grupo;
  }
  return "";
}

export async function consultarGBIF(nome) {
  const url = "https://api.gbif.org/v1/species/match?kingdom=Animalia&phylum=Arthropoda&name=" + encodeURIComponent(nome);
  const r = await fetch(url);
  if (!r.ok) throw new Error("GBIF " + r.status);
  const j = await r.json();
  const grupo = j && j.matchType !== "NONE" ? grupoDoTaxon(j) : "";
  if (grupo) return { grupo, conf: j.confidence || 0, detalhe: [j.order, j.family].filter(Boolean).join(" · ") };
  return consultarGBIFAmplo(nome);
}

/* Plano B: a árvore principal do GBIF não tem subfamílias (Ponerinae, Cicadinae…).
 * A busca por nome em todas as listas tem — decide por votação entre os resultados. */
export async function consultarGBIFAmplo(nome) {
  const r = await fetch("https://api.gbif.org/v1/species?limit=20&name=" + encodeURIComponent(nome));
  if (!r.ok) return null;
  const votos = new Map();
  let validos = 0, exemplo = null;
  ((await r.json()).results || []).forEach(res => {
    if (/plant|fung|viridi|chromista|bacteria/i.test(res.kingdom || "")) return; // homônimos fora dos animais
    const g = grupoDoTaxon(res);
    if (!g) return;
    validos++;
    votos.set(g, (votos.get(g) || 0) + 1);
    if (!exemplo && res.family) exemplo = res;
  });
  if (!validos) return null;
  const [grupo, n] = [...votos].sort((a, b) => b[1] - a[1])[0];
  return { grupo, conf: Math.round(100 * n / validos), detalhe: [exemplo?.order, exemplo?.family, "busca ampla"].filter(Boolean).join(" · ") };
}

/* ---- modal de sugestão de grupo do hospedeiro ---- */

let sugItens = [];
let sugListaAtual = "collections";
let sugCallbacks = {};
let sugModalInited = false;

function atualizarBotaoSug() {
  const marcadas = [...$("#sug-corpo").querySelectorAll("tr")].filter(
    t => t.querySelector(".sug-ok").checked && t.querySelector(".sug-val").value.trim()
  );
  const nRegs = marcadas.reduce((soma, t) => soma + (sugItens[+t.dataset.i]?.ids.length || 0), 0);
  const b = $("#sug-aplicar");
  b.disabled = !marcadas.length;
  b.textContent = marcadas.length ? `Aplicar a ${nRegs} ${nRegs === 1 ? "registro" : "registros"}` : "Aplicar";
}

export function initGbifModal(callbacks = {}) {
  sugCallbacks = callbacks;
  if (sugModalInited || typeof document === "undefined") return;
  sugModalInited = true;

  $("#sug-corpo")?.addEventListener("input", e => {
    // editar a sugestão já marca a linha como aprovada
    if (e.target.matches(".sug-val")) e.target.closest("tr").querySelector(".sug-ok").checked = !!e.target.value.trim();
    atualizarBotaoSug();
  });
  $("#sug-corpo")?.addEventListener("change", atualizarBotaoSug);
  $("#sug-cancelar")?.addEventListener("click", () => $("#sug-modal").close());
  $("#sug-aplicar")?.addEventListener("click", () => {
    const lista = sugListaAtual;
    const entries = [], aprendidos = [];
    let n = 0;
    $("#sug-corpo").querySelectorAll("tr").forEach(t => {
      if (!t.querySelector(".sug-ok").checked) return;
      const grupo = matchHostGroup(t.querySelector(".sug-val").value);
      const it = sugItens[+t.dataset.i];
      if (!grupo || !it) return;
      it.ids.forEach(id => {
        const rec = state[lista].find(x => x.id === id);
        if (!rec || String(rec.hostGroup ?? "").trim()) return; // só preenche vazios
        entries.push({ id, before: { ...rec } });
        rec.hostGroup = grupo;
        n++;
      });
      aprendidos.push({ host: it.host, grupo });
    });
    // Q14: lembra o que você aprovou para preencher sozinho nos próximos registros
    aprendidos.forEach(({ host, grupo }) => {
      const id = "h:" + normTxt(host);
      const m = state.hostMap.find(x => x.id === id);
      if (m) { m.group = grupo; m.host = host; } else state.hostMap.push({ id, host, group: grupo });
    });
    sugCallbacks.pushUndo?.(`Grupo do hospedeiro em ${n} ${n === 1 ? "registro" : "registros"}`, lista, entries);
    $("#sug-modal").close();
    save({ dirtyLists: [lista, "hostMap"], views: ["coll", "dash", "mapa"] });
    markDirty(["coll", "dash", "mapa"]);
    renderDirty();
    toast(`Grupo preenchido em ${n} ${n === 1 ? "registro" : "registros"}.`, n > 0);
  });
}

export async function sugerirGrupos({ base, temSelecao, lista }) {
  const alvos = base.filter(r => String(r.host ?? "").trim() && !String(r.hostGroup ?? "").trim());
  if (!alvos.length) {
    toast(temSelecao ? "Nenhuma linha selecionada tem hospedeiro preenchido e grupo vazio." : "Nenhuma linha visível tem hospedeiro preenchido e grupo vazio.");
    return;
  }
  sugListaAtual = lista;
  const porHost = new Map();
  alvos.forEach(r => {
    const k = normTxt(r.host);
    if (!porHost.has(k)) porHost.set(k, { host: String(r.host).trim(), ids: [] });
    porHost.get(k).ids.push(r.id);
  });
  const itens = [...porHost.values()].sort((a, b) => b.ids.length - a.ids.length);

  const dlg = $("#sug-modal");
  const corpo = $("#sug-corpo");
  $("#sug-titulo").textContent = `Sugerir grupo do hospedeiro — ${itens.length} ${itens.length === 1 ? "nome" : "nomes"}, ${alvos.length} ${alvos.length === 1 ? "registro" : "registros"}`;
  corpo.innerHTML = itens.map((it, i) => `<tr data-i="${i}">
      <td><input type="checkbox" class="sug-ok" aria-label="Aprovar"></td>
      <td><b>${esc(it.host)}</b> <span class="sug-n">${it.ids.length} ${it.ids.length === 1 ? "registro" : "registros"}</span></td>
      <td><input class="sug-val" list="dl-grupo" placeholder="consultando…" autocomplete="off"></td>
      <td class="sug-fonte">…</td></tr>`).join("");
  sugItens = itens;
  $("#sug-aplicar").disabled = true;
  dlg.showModal();

  let fila = 0;
  const resolver = async () => {
    while (fila < itens.length) {
      const i = fila++;
      const it = itens[i];
      const linha = corpo.querySelector(`tr[data-i="${i}"]`);
      let sug = null;
      const aprendido = mapaAprendido(it.host);
      if (aprendido) sug = { grupo: aprendido, fonte: "aprovado antes", confiavel: true };
      if (!sug) { const g = porNomePopular(it.host); if (g) sug = { grupo: g, fonte: "nome popular", confiavel: true }; }
      if (!sug) {
        const nome = limparNomeHospedeiro(it.host);
        try {
          const r = nome ? await consultarGBIF(nome) : null;
          if (r) sug = { grupo: r.grupo, fonte: `GBIF · ${r.detalhe} · ${r.conf}%`, confiavel: r.conf >= 90 };
        } catch {
          if (linha) linha.querySelector(".sug-fonte").textContent = "sem conexão com o GBIF";
        }
      }
      if (!linha || !dlg.open) continue;
      const val = linha.querySelector(".sug-val");
      val.placeholder = "sem sugestão — digite";
      if (sug) {
        val.value = sug.grupo;
        linha.querySelector(".sug-fonte").textContent = sug.fonte;
        linha.querySelector(".sug-ok").checked = sug.confiavel;
      } else if (linha.querySelector(".sug-fonte").textContent === "…") {
        linha.querySelector(".sug-fonte").textContent = "não encontrado";
      }
      atualizarBotaoSug();
    }
  };
  await Promise.all([resolver(), resolver(), resolver(), resolver()]);
}

/* ---- família e autor do nome fúngico pelo GBIF (etiquetas) ---- */

let gbifRunId = 0;
export function cancelarConsultaFungoGBIF() {
  gbifRunId++;
}

export async function completarFungoPeloGBIF({ regs, dlg, btn, pushUndo, onUpdated }) {
  const runId = ++gbifRunId;
  const alvos = regs.filter(c => c.currentId && (!c.family || !c.author));
  const nomes = [...new Set(alvos.map(c => limparNomeFungo(c.currentId)).filter(Boolean))];
  btn.disabled = true;
  const res = new Map();
  let feitos = 0;
  try {
    await Promise.all([0, 1, 2, 3].map(async () => {
      while (nomes.length && dlg.open && runId === gbifRunId) {
        const n = nomes.shift();
        try {
          const r = await fetch("https://api.gbif.org/v1/species/match?kingdom=Fungi&name=" + encodeURIComponent(n));
          const j = await r.json();
          if (!dlg.open || runId !== gbifRunId) return;
          if (j && j.matchType !== "NONE" && j.kingdom === "Fungi") {
            const exato = j.rank === "SPECIES" && normTxt(j.canonicalName) === normTxt(n);
            let autor = "";
            if (exato) {
              autor = j.authorship || "";
              if (!autor && j.usageKey) {
                const sp = await (await fetch("https://api.gbif.org/v1/species/" + j.usageKey)).json();
                autor = sp.authorship || "";
              }
            }
            res.set(n, { familia: j.family || "", autor: autor.trim() });
          }
        } catch { /* sem rede: segue */ }
        if (dlg.open && runId === gbifRunId) btn.textContent = `Consultando o GBIF… ${++feitos}`;
      }
    }));
    // se a janela foi fechada enquanto consultava, aborta sem alterar nem salvar o estado
    if (!dlg.open || runId !== gbifRunId) return;
    const entries = [];
    let nFam = 0, nAut = 0;
    alvos.forEach(c => {
      const atual = state.collections.find(x => x.id === c.id);
      if (!atual) return;
      const r = res.get(limparNomeFungo(atual.currentId));
      if (!r) return;
      const antes = { ...atual };
      let mudou = false;
      if (!atual.family && r.familia) { atual.family = r.familia; nFam++; mudou = true; }
      if (!atual.author && r.autor && !NOME_SEM_AUTOR.test(atual.currentId)) { atual.author = r.autor; nAut++; mudou = true; }
      if (mudou) entries.push({ id: atual.id, before: antes });
    });
    const refreshedRegs = regs.map(c => state.collections.find(x => x.id === c.id) || c);
    if (entries.length) {
      pushUndo?.(`Família/autor pelo GBIF em ${entries.length} coletas`, "collections", entries);
      save({ dirtyLists: ["collections"], views: ["coll"] });
      markDirty(["coll"]);
      renderDirty();
    }
    onUpdated?.(refreshedRegs);
    toast(`GBIF: família em ${nFam} e autor em ${nAut} ${entries.length === 1 ? "coleta" : "coletas"}.`
      + (res.size < alvos.length ? " Os não encontrados ficaram em branco." : ""), entries.length > 0);
  } finally {
    btn.disabled = false;
  }
}

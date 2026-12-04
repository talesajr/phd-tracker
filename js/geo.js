/* ================= geometria amazônica, grade de cobertura e lacunas =================
 * Compartilhado entre Mapa e Campo & Viagens sem criar dependência circular entre views. */
import { MONTHS_PT, SITE_STAGES } from "../data/expedition-playbooks.js";
import { MESES_SECOS, PREF_MAPA_CELULA } from "./config.js";
import { coordPar, distKm, ehHemiptera, hojeLocal } from "./norm.js";
import {
  lsGet,
  lsSet,
  pontoDaColeta,
  siteDe,
  sitesDaViagem,
  state,
  viagemEncerrada,
} from "./state.js";

const PLANNED_STAGE_IDS = new Set(SITE_STAGES.filter(st => st.countsAsPlanned).map(st => st.id));
const KNOWN_STAGE_IDS = new Set(SITE_STAGES.map(st => st.id));
const ACTIVE_PLANNED_TRIP_STATUSES = new Set(["planejada", "confirmada"]);

let geoAmazonia = null;
let limiteIndex = null;
let celulasAmazonia = null; // { tamanho, chaves: Set } — calculado uma vez por tamanho de célula
let cacheAcesso = null;     // { tam, mapa: Map chave -> { rio, dRio, cidade, dCid, dBorda } }

let mapaCelula = (() => {
  const v = +lsGet(PREF_MAPA_CELULA);
  return v || 0.5;
})();

export function getGeoAmazonia() { return geoAmazonia; }
export function getMapaCelula() { return mapaCelula; }
export function setMapaCelula(tam) {
  mapaCelula = +tam || 0.5;
  lsSet(PREF_MAPA_CELULA, String(mapaCelula));
  return mapaCelula;
}

export async function carregarGeo() {
  if (!geoAmazonia) geoAmazonia = await (await fetch("./mapa/amazonia.json")).json();
  return geoAmazonia;
}

/* Pré-indexa caixas envolventes por anel e por blocos de 16 arestas (acelera 0,25° em >100×). */
export function indexarLimite() {
  if (limiteIndex || !geoAmazonia) return limiteIndex;
  const aneis = [], CHUNK = 16;
  let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
  geoAmazonia.limite.features.forEach(f => {
    const polis = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    polis.forEach(pol => pol.forEach(r => {
      if (r.length < 3) return;
      let rx0 = Infinity, ry0 = Infinity, rx1 = -Infinity, ry1 = -Infinity;
      const blocos = [];
      for (let start = 0; start < r.length; start += CHUNK) {
        const end = Math.min(start + CHUNK, r.length);
        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
        for (let i = start; i < end; i++) {
          const j = i === 0 ? r.length - 1 : i - 1;
          const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
          const xMin = xi < xj ? xi : xj, xMax = xi > xj ? xi : xj;
          const yMin = yi < yj ? yi : yj, yMax = yi > yj ? yi : yj;
          if (xMin < bx0) bx0 = xMin;
          if (xMax > bx1) bx1 = xMax;
          if (yMin < by0) by0 = yMin;
          if (yMax > by1) by1 = yMax;
        }
        if (bx0 < rx0) rx0 = bx0;
        if (bx1 > rx1) rx1 = bx1;
        if (by0 < ry0) ry0 = by0;
        if (by1 > ry1) ry1 = by1;
        blocos.push({ r, start, end, x0: bx0, y0: by0, x1: bx1, y1: by1, mx: r[start][0], my: r[start][1] });
      }
      if (rx0 < gx0) gx0 = rx0;
      if (rx1 > gx1) gx1 = rx1;
      if (ry0 < gy0) gy0 = ry0;
      if (ry1 > gy1) gy1 = ry1;
      aneis.push({ r, x0: rx0, y0: ry0, x1: rx1, y1: ry1, blocos });
    }));
  });
  limiteIndex = { x0: gx0, y0: gy0, x1: gx1, y1: gy1, aneis, blocos: aneis.flatMap(a => a.blocos) };
  return limiteIndex;
}

/* Ponto dentro do limite da Amazônia (ray casting com descarte por caixa envolvente). */
export function dentroDaAmazonia(lon, lat) {
  const idx = indexarLimite();
  if (!idx || lon < idx.x0 || lon > idx.x1 || lat < idx.y0 || lat > idx.y1) return false;
  let dentro = false;
  for (let a = 0; a < idx.aneis.length; a++) {
    const an = idx.aneis[a];
    if (lon < an.x0 || lon > an.x1 || lat < an.y0 || lat > an.y1) continue;
    const r = an.r, blocos = an.blocos, n = r.length;
    for (let b = 0; b < blocos.length; b++) {
      const bl = blocos[b];
      if (lat < bl.y0 || lat > bl.y1 || lon > bl.x1) continue;
      for (let i = bl.start; i < bl.end; i++) {
        const j = i === 0 ? n - 1 : i - 1;
        const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
        if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dentro = !dentro;
      }
    }
  }
  return dentro;
}

export function celulasDentro(tam) {
  if (celulasAmazonia?.tamanho === tam) return celulasAmazonia.chaves;
  const chaves = new Set();
  for (let lat = -21.5; lat < 11; lat += tam) {
    for (let lon = -80.6; lon < -42.6; lon += tam) {
      const i = Math.floor(lat / tam), j = Math.floor(lon / tam);
      if (dentroDaAmazonia((j + 0.5) * tam, (i + 0.5) * tam)) chaves.add(i + "," + j);
    }
  }
  celulasAmazonia = { tamanho: tam, chaves };
  return chaves;
}

export const chaveCelula = (lat, lon, tam) => Math.floor(lat / tam) + "," + Math.floor(lon / tam);

export function pontosDeEsforco() {
  const pts = [];
  state.collections.forEach(c => { const p = pontoDaColeta(c); if (p) pts.push(p); });
  return pts;
}

export function celulasComEsforco(tam) {
  const k = new Set();
  pontosDeEsforco().forEach(p => k.add(chaveCelula(p.lat, p.lon, tam)));
  return k;
}

/* Apenas localidades com estágio planejado (licenca_pedida, acesso_aberto, agendada),
 * legado `plan === "planejada"` sem estágio, ou ligadas a viagem ativa (planejada/confirmada)
 * entram na cobertura planejada — `candidato` e `mapeando` ficam de fora. */
export function celulasPlanejadas(tam, excetoViagemId = null) {
  const k = new Set();
  const hoje = hojeLocal();
  (state.sites || []).forEach(s => {
    if (!s) return;
    const ps = coordPar(s.lat, s.lon);
    if (!ps) return;
    const viaManual = s.stage && KNOWN_STAGE_IDS.has(s.stage)
      ? PLANNED_STAGE_IDS.has(s.stage)
      : s.plan === "planejada";
    const viaViagem = (state.trips || []).some(t =>
      t && t.id !== excetoViagemId
      && t.type === "campo"
      && !viagemEncerrada(t)
      && ACTIVE_PLANNED_TRIP_STATUSES.has(t.status)
      && (!t.start || (t.end || t.start) >= hoje)
      && sitesDaViagem(t).ids.includes(s.id)
    );
    if (viaManual || viaViagem) k.add(chaveCelula(ps[0], ps[1], tam));
  });
  return k;
}

/* Distâncias em km num plano local (equiretangular): suficiente para ranquear. */
const kmX = (lon, lat) => lon * 111.32 * Math.cos(lat * Math.PI / 180);
const kmY = lat => lat * 110.57;

function distPontoSegKm2(px, py, kx, ky, a, b) {
  const ax = a[0] * kx, ay = a[1] * ky, bx = b[0] * kx, by = b[1] * ky;
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
  const ex = px - (ax + t * dx), ey = py - (ay + t * dy);
  return ex * ex + ey * ey;
}

export function acessoDasCelulas(tam) {
  if (cacheAcesso?.tam === tam) return cacheAcesso.mapa;
  const CHUNK = 16;
  const rioBlocos = [];
  geoAmazonia.rios.features.filter(f => f.properties.r <= 7).forEach(f => {
    const nome = f.properties.n;
    f.geometry.coordinates.forEach(l => {
      for (let start = 1; start < l.length; start += CHUNK) {
        const end = Math.min(start + CHUNK, l.length);
        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
        for (let s = start; s < end; s++) {
          const ax = l[s - 1][0], ay = l[s - 1][1], bx = l[s][0], by = l[s][1];
          const xMin = ax < bx ? ax : bx, xMax = ax > bx ? ax : bx;
          const yMin = ay < by ? ay : by, yMax = ay > by ? ay : by;
          if (xMin < bx0) bx0 = xMin;
          if (xMax > bx1) bx1 = xMax;
          if (yMin < by0) by0 = yMin;
          if (yMax > by1) by1 = yMax;
        }
        rioBlocos.push({ nome, pts: l, start, end, x0: bx0, y0: by0, x1: bx1, y1: by1, mx: l[start][0], my: l[start][1] });
      }
    });
  });
  const bordaBlocos = indexarLimite()?.blocos || [];
  const cidades = geoAmazonia.cidades;
  const mapa = new Map();
  const ky = 110.57;
  celulasDentro(tam).forEach(k => {
    const [i, j] = k.split(",").map(Number);
    const lat = (i + 0.5) * tam, lon = (j + 0.5) * tam;
    const kx = 111.32 * Math.cos(lat * Math.PI / 180);
    const px = lon * kx, py = lat * ky;

    // 1º passo: cota superior justa pelo vértice-âncora de cada bloco → descarta ~98% dos blocos no 2º passo
    let dRio2 = Infinity, rio = "";
    for (let bi = 0; bi < rioBlocos.length; bi++) {
      const bl = rioBlocos[bi];
      const dx = bl.mx * kx - px, dy = bl.my * ky - py;
      const d2 = dx * dx + dy * dy;
      if (d2 < dRio2) { dRio2 = d2; rio = bl.nome; }
    }
    for (let bi = 0; bi < rioBlocos.length; bi++) {
      const bl = rioBlocos[bi];
      const cx = (lon < bl.x0 ? bl.x0 - lon : lon > bl.x1 ? lon - bl.x1 : 0) * kx;
      const cy = (lat < bl.y0 ? bl.y0 - lat : lat > bl.y1 ? lat - bl.y1 : 0) * ky;
      if (cx * cx + cy * cy >= dRio2) continue;
      const pts = bl.pts;
      for (let s = bl.start; s < bl.end; s++) {
        const d2 = distPontoSegKm2(px, py, kx, ky, pts[s - 1], pts[s]);
        if (d2 < dRio2) { dRio2 = d2; rio = bl.nome; }
      }
    }

    let dBorda2 = Infinity;
    for (let bi = 0; bi < bordaBlocos.length; bi++) {
      const bl = bordaBlocos[bi];
      const dx = bl.mx * kx - px, dy = bl.my * ky - py;
      const d2 = dx * dx + dy * dy;
      if (d2 < dBorda2) dBorda2 = d2;
    }
    for (let bi = 0; bi < bordaBlocos.length; bi++) {
      const bl = bordaBlocos[bi];
      const cx = (lon < bl.x0 ? bl.x0 - lon : lon > bl.x1 ? lon - bl.x1 : 0) * kx;
      const cy = (lat < bl.y0 ? bl.y0 - lat : lat > bl.y1 ? lat - bl.y1 : 0) * ky;
      if (cx * cx + cy * cy >= dBorda2) continue;
      const r = bl.r, n = r.length;
      for (let s = bl.start; s < bl.end; s++) {
        const prev = s === 0 ? n - 1 : s - 1;
        const d2 = distPontoSegKm2(px, py, kx, ky, r[prev], r[s]);
        if (d2 < dBorda2) dBorda2 = d2;
      }
    }

    let dCid2 = Infinity, cidade = "";
    for (let ci = 0; ci < cidades.length; ci++) {
      const c = cidades[ci];
      const dx = c[2] * kx - px, dy = c[1] * ky - py;
      const d2 = dx * dx + dy * dy;
      if (d2 < dCid2) { dCid2 = d2; cidade = c[0]; }
    }
    mapa.set(k, { rio, dRio: Math.sqrt(dRio2), cidade, dCid: Math.sqrt(dCid2), dBorda: Math.sqrt(dBorda2) });
  });
  cacheAcesso = { tam, mapa };
  return mapa;
}

export function rankLacunas(tam, n = 10) {
  if (!geoAmazonia) return [];
  const amaz = celulasDentro(tam);
  const cobertas = new Set([...celulasComEsforco(tam), ...celulasPlanejadas(tam)]);
  let refs = [...cobertas].map(k => { const [i, j] = k.split(",").map(Number); return [(i + 0.5) * tam, (j + 0.5) * tam]; });
  if (!refs.length) {
    const mao = geoAmazonia.cidades.find(c => c[0] === "Manaus");
    refs = [[mao ? mao[1] : -3.1, mao ? mao[2] : -60.02]];
  }
  const acesso = acessoDasCelulas(tam);
  const cand = [];
  amaz.forEach(k => {
    if (cobertas.has(k)) return;
    const [i, j] = k.split(",").map(Number);
    const lat = (i + 0.5) * tam, lon = (j + 0.5) * tam;
    let dGap = Infinity;
    refs.forEach(([la, lo]) => {
      const d = Math.hypot(kmX(lo, lat) - kmX(lon, lat), kmY(la) - kmY(lat));
      if (d < dGap) dGap = d;
    });
    const a = acesso.get(k);
    const fatorAcesso = Math.max(Math.exp(-a.dRio / 25), Math.exp(-a.dCid / 50));
    // lacuna com teto: além de 500 km tudo conta igual, senão as bordas mais distantes do limite
    // (Andes, transição com o Cerrado) sempre venceriam; células coladas na borda perdem peso
    const fatorLacuna = Math.min(dGap, 500) / 500;
    const fatorInterior = Math.min(1, a.dBorda / 120);
    const nota = fatorLacuna * (0.3 + 0.7 * fatorAcesso) * (0.35 + 0.65 * fatorInterior) + dGap / 1e6; // desempate: mais longe
    cand.push({ k, lat, lon, dGap, ...a, fatorAcesso, nota });
  });
  cand.sort((x, y) => y.nota - x.nota);
  // espalha as sugestões: nada a menos de 250 km de outra já escolhida
  const escolhidas = [];
  for (const c of cand) {
    if (escolhidas.every(e => Math.hypot(kmX(e.lon, c.lat) - kmX(c.lon, c.lat), kmY(e.lat) - kmY(c.lat)) > 250)) escolhidas.push(c);
    if (escolhidas.length >= n) break;
  }
  return escolhidas;
}

/* Quantas células novas (nem amostradas nem planejadas por outra viagem) esta viagem cobre. */
export function contribuicaoDaViagem(t) {
  const tam = mapaCelula;
  const esforco = celulasComEsforco(tam), outras = celulasPlanejadas(tam, t.id);
  const amaz = geoAmazonia ? celulasDentro(tam) : null;
  let novas = 0, revisitas = 0;
  new Set(sitesDaViagem(t).ids.map(id => state.sites.find(s => s.id === id))
    .map(s => s && coordPar(s.lat, s.lon)).filter(Boolean)
    .map(p => chaveCelula(p[0], p[1], tam))).forEach(k => {
      if (amaz && !amaz.has(k)) return;
      if (esforco.has(k) || outras.has(k)) revisitas++; else novas++;
    });
  return { novas, revisitas };
}

export const kmTxt = d => (d < 1 ? "menos de 1 km" : `${Math.round(d).toLocaleString("pt-BR")} km`);

/* Nome de uma lacuna: a cidade só se estiver perto; senão o rio; senão a coordenada. */
export const nomeLacuna = l => (l.cidade && l.dCid <= 80 ? `perto de ${l.cidade}`
  : l.rio && l.dRio <= 40 ? `rio ${l.rio}` : `${l.lat.toFixed(2)}, ${l.lon.toFixed(2)}`);

function formatMonthRange(months) {
  const set = new Set((months || []).map(Number).filter(m => Number.isInteger(m) && m >= 1 && m <= 12));
  if (!set.size) return "";
  if (set.size === 12) return "ano todo";
  const starts = [...set].filter(m => !set.has(m === 1 ? 12 : m - 1));
  if (starts.length === 1) {
    const start = starts[0];
    let end = start;
    while (set.has((end % 12) + 1)) end = (end % 12) + 1;
    const a = MONTHS_PT[start - 1].toLowerCase();
    const b = MONTHS_PT[end - 1].toLowerCase();
    return start === end ? a : `${a}–${b}`;
  }
  return [...set].sort((a, b) => a - b).map(m => MONTHS_PT[m - 1].toLowerCase()).join(", ");
}

/* Avalia sazonalidade e bloqueios físicos (cheia / ramal) usando wetMonths e blockedMonths
 * dos sítios ligados à viagem; cai para MESES_SECOS (Amazônia Central: jul–out) só sem override. */
export function avisoEstacao(t) {
  if (!t || t.type !== "campo" || !t.start) return "";
  const m1 = Number(String(t.start).slice(5, 7));
  if (!Number.isInteger(m1) || m1 < 1 || m1 > 12) return "";
  const m2Raw = t.end ? Number(String(t.end).slice(5, 7)) : m1;
  const m2 = Number.isInteger(m2Raw) && m2Raw >= 1 && m2Raw <= 12 ? m2Raw : m1;
  const meses = [];
  for (let m = m1, i = 0; i < 12; m = (m % 12) + 1, i++) {
    meses.push(m);
    if (m === m2) break;
  }

  const linkedSites = sitesDaViagem(t).ids
    .map(id => (state.sites || []).find(s => s && s.id === id))
    .filter(Boolean);

  const avisos = [];

  // 1. Meses bloqueados por cheia ou ramal intransitável (flag explícita)
  const blockedHits = [];
  linkedSites.forEach(s => {
    const bm = Array.isArray(s.blockedMonths)
      ? s.blockedMonths.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 12)
      : [];
    if (!bm.length) return;
    const hit = meses.filter(m => bm.includes(m));
    if (hit.length) blockedHits.push({ site: s, hit });
  });
  if (blockedHits.length === 1 && linkedSites.length === 1) {
    avisos.push(`bloqueio cheia/ramal (${formatMonthRange(blockedHits[0].hit)})`);
  } else if (blockedHits.length) {
    const desc = blockedHits.map(b => `${b.site.name}: ${formatMonthRange(b.hit)}`).join("; ");
    avisos.push(`bloqueio cheia/ramal (${desc})`);
  }

  // 2. Estação chuvosa específica dos sítios (com fallback para Amazônia Central)
  const sitesWithWet = linkedSites.filter(s => Array.isArray(s.wetMonths) && s.wetMonths.length);
  if (sitesWithWet.length) {
    const dryMsgs = [];
    sitesWithWet.forEach(s => {
      const wm = new Set(s.wetMonths.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 12));
      if (!wm.size) return;
      const secos = meses.filter(m => !wm.has(m)).length;
      if (!secos) return;
      const faixa = formatMonthRange([...wm]);
      const prefix = secos === meses.length ? "fora da estação chuvosa" : "parte fora da estação chuvosa";
      dryMsgs.push(sitesWithWet.length > 1 ? `${prefix} em ${s.name} (${faixa})` : `${prefix} (${faixa})`);
    });
    if (dryMsgs.length) avisos.push(dryMsgs.join(" · "));
  } else {
    const secos = meses.filter(m => MESES_SECOS.includes(m)).length;
    if (secos) {
      avisos.push(secos === meses.length ? "fora da estação chuvosa (nov–jun)" : "parte fora da estação chuvosa (nov–jun)");
    }
  }

  return avisos.join(" · ");
}

/* Contexto espacial e ecológico compartilhado para `scoreCandidateSite(site, ctx)`:
 * reúne pontos georreferenciados já amostrados, interflúvios, habitats, licenças e grants ativos.
 * Quando um `site` é informado, calcula também `dGapKm` via `distKm`. */
export function siteCoverageContext(arg = {}) {
  const isSiteObj = arg && typeof arg === "object"
    && ("lat" in arg || "lon" in arg || "stage" in arg || "biogeog" in arg);
  const hemiOnly = isSiteObj ? true : arg.hemiOnly !== false;
  const targetSite = isSiteObj ? arg : (arg.site || null);

  const collections = (state.collections || []).filter(c => c && (!hemiOnly || ehHemiptera(c)));
  const sampledPoints = [];
  const sampledInterfluves = new Set();
  const interfluveCounts = {};
  const sampledHabitats = new Set();

  collections.forEach(c => {
    const p = pontoDaColeta(c);
    if (p) sampledPoints.push([p.lat, p.lon]);
    const v = siteDe(c);
    if (v?.s) {
      if (v.s.biogeog && v.s.biogeog !== "fora_amazonia") {
        sampledInterfluves.add(v.s.biogeog);
        interfluveCounts[v.s.biogeog] = (interfluveCounts[v.s.biogeog] || 0) + 1;
      }
      if (Array.isArray(v.s.habitats)) {
        v.s.habitats.forEach(h => { if (h) sampledHabitats.add(h); });
      }
    }
  });

  // Sítios marcados explicitamente como `amostrada` também contam na cobertura ecológica
  (state.sites || []).forEach(s => {
    if (!s || s.stage !== "amostrada") return;
    const ps = coordPar(s.lat, s.lon);
    if (ps && !sampledPoints.some(([la, lo]) => distKm(la, lo, ps[0], ps[1]) < 0.1)) {
      sampledPoints.push(ps);
    }
    if (s.biogeog && s.biogeog !== "fora_amazonia") {
      sampledInterfluves.add(s.biogeog);
      if (!interfluveCounts[s.biogeog]) interfluveCounts[s.biogeog] = 1;
    }
    if (Array.isArray(s.habitats)) {
      s.habitats.forEach(h => { if (h) sampledHabitats.add(h); });
    }
  });

  const activeGrants = (state.grants || []).filter(g => g && g.status === "ativo");
  let activeGrantIds;
  if (activeGrants.length) {
    activeGrantIds = new Set();
    activeGrants.forEach(g => {
      if (g.id) activeGrantIds.add(g.id);
      const txt = `${g.name || ""} ${g.agency || ""} ${g.holder || ""}`.toLowerCase();
      if (/villum/.test(txt)) activeGrantIds.add("villum");
      if (/tsiino|hiwiida|amaz[oô]nia\s*\+\s*10/.test(txt)) activeGrantIds.add("tsiino_hiwiida");
      if (/pdse|sandu[ií]che/.test(txt)) activeGrantIds.add("capes_pdse");
      if (/fapeam/.test(txt)) activeGrantIds.add("fapeam");
      if (/cnpq|capes/.test(txt)) activeGrantIds.add("cnpq_capes");
    });
  }

  const ctx = {
    sampledPoints,
    sampledInterfluves,
    interfluveCounts,
    sampledHabitats,
    permits: state.permits || [],
    ...(activeGrantIds ? { activeGrantIds } : {}),
  };

  if (targetSite) {
    const ps = coordPar(targetSite.lat, targetSite.lon);
    if (ps && sampledPoints.length) {
      let minKm = Infinity;
      for (const [la, lo] of sampledPoints) {
        const d = distKm(ps[0], ps[1], la, lo);
        if (d < minKm) minKm = d;
      }
      if (Number.isFinite(minKm)) ctx.dGapKm = minKm;
    }
  }

  return ctx;
}


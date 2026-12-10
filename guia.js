// Guia de programação (EPG) da ponte, sem depender do Lumen: as MESMAS fontes e regras do
// guia do Lumen (backend/src/modules/epg), refeitas aqui em JavaScript simples.
//  - Fonte principal: o site meuguia.tv (nomes dos canais de hoje), lido devagar.
//  - Reserva: arquivos XMLTV gratuitos (open-epg brazil2, brazil1 e epg.pw).
//  - Liga cada canal da lista ao guia pelo NOME ("ESPN 2 FHD H.265" -> "espn 2").
// Atualiza a cada 6 h e guarda uma cópia em disco (guia-cache.json) para não começar vazio.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const HOUR = 60 * 60 * 1000;
const WINDOW_PAST = 3 * HOUR, WINDOW_FUTURE = 48 * HOUR;
const REFRESH = 6 * HOUR;
const MEUGUIA = 'https://meuguia.tv';
const CATEGORIES = ['Aberta', 'Documentarios', 'Esportes', 'Filmes', 'Infantil', 'Noticias', 'Series', 'Variedades'];
const PAUSE = 1500;            // entre páginas do meuguia.tv (sem sobrecarregar o site)
const BRASILIA = '-03:00';
const LAST_PROGRAM = HOUR;     // último programa do dia sem o seguinte na página
const XMLTV = [
  'https://www.open-epg.com/files/brazil2.xml',
  'https://www.open-epg.com/files/brazil1.xml',
  'https://epg.pw/xmltv/epg_BR.xml.gz'
];
const MAX_PROGRAM = 8 * HOUR;  // "preenchimento" de lacuna (um título por 24 h) não é programa
const MAX_NEXT_GAP = 6 * HOUR;
// Canais que as fontes XMLTV gratuitas trocam (ESPN antiga = ESPN 2 de hoje etc.): só o meuguia.tv
const SO_MEUGUIA = new Set(['espn', 'espn 2', 'espn 4', 'sportv 3', 'sportv3']);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- nomes (channel-name.matcher.ts do Lumen) ----------
const NOISE = /\b(fhd|uhd|hd|sd|4k|h\.?26[45]|hevc|fonte\s*\d+|alt(ernativo)?\s*\d*|backup|br|brasil|brazil|tv|canal|channel|24h|ao vivo|live|sinal\s*\d*|opcao\s*\d+|op\s*\d+)\b/g;
const ALIASES = { 'discovery id': 'investigation discovery', 'id investigacao discovery': 'investigation discovery', 'id discovery': 'investigation discovery' };
// Canais cujo nome, sem "TV"/"Canal"/"Channel", vira o de OUTRO canal das fontes de guia:
// "TV Universal" (da Igreja Universal) virava "universal" = "Universal Channel" (canal de séries).
// Comparados pelo nome sem as palavras de qualidade, mas com "tv", "canal" e "channel".
const NAO_LIGAR = new Set(['tv universal']);
const REGIONS = [[/ sp$/, ' sao paulo'], [/ rj$/, ' rio de janeiro'], [/ mg$/, ' belo horizonte'], [/ rs$/, ' porto alegre'],
  [/ pr$/, ' curitiba'], [/ df$/, ' brasilia'], [/ ba$/, ' salvador'], [/ pe$/, ' recife']];
function normalize(name) {
  return String(name || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[¹²³⁰-⁹*]+/g, ' ')
    .replace(/[[(][^\])]*[\])]/g, ' ').replace(/[✗✓|]/g, ' ').replace(/&/g, ' e ')
    .replace(/\.(br|pt|us)\b/g, ' ').replace(NOISE, ' ').replace(/[^a-z0-9+]+/g, ' ').trim().replace(/\s+/g, ' ');
}
const compact = (k) => k.replace(/ /g, '');
// Nome que, sem "TV"/"Brasil", sobra só uma palavra genérica: "Rede TV" e "Rede Brasil" viravam os
// dois "rede". Nesses casos a chave é o nome inteiro ("rede tv", "rede brasil").
const AMBIGUOS = new Set(['rede']);
function chave(name) { const k = normalize(name); return AMBIGUOS.has(k) ? nomeBruto(name) : k; }
function guideKeys(name) { const k = chave(name); return k ? [...new Set([k, compact(k)])] : []; }
function nomeBruto(name) {
  return String(name || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[¹²³⁰-⁹*]+/g, ' ').replace(/[[(][^\])]*[\])]/g, ' ')
    .replace(/\b(fhd|uhd|hd|sd|4k|h\.?26[45]|hevc|fonte\s*\d+|ao vivo)\b/g, ' ')
    .replace(/[^a-z0-9+]+/g, ' ').trim().replace(/\s+/g, ' ');
}
function listKeys(name) {
  if (NAO_LIGAR.has(nomeBruto(name))) return [];
  const k = chave(name);
  if (!k) return [];
  const c = [k, compact(k)];
  if (ALIASES[k]) c.push(ALIASES[k], compact(ALIASES[k]));
  for (const [re, city] of REGIONS) if (re.test(k)) {
    const a = k.replace(re, city), b = k.replace(re, '');
    c.push(a, compact(a), b, compact(b));
  }
  return [...new Set(c)];
}

// ---------- texto ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function entities(t) {
  return String(t).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : all; }
    return ENT[e.toLowerCase()] ?? all;
  });
}
const text = (html) => entities(String(html).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
function decode(buf) { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return buf.toString('latin1'); } }

async function download(url, max, timeout) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > max) throw new Error('arquivo grande demais');
  return buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf) : buf;
}

// ---------- meuguia.tv (meuguia.ts do Lumen) ----------
function parseChannel(html, now) {
  const page = html.replace(/<!--[\s\S]*?-->/g, '');
  const h1 = page.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const name = text(h1 ? h1[1] : '');
  if (!name) return null;
  const starts = [];
  let day = null, previous = -Infinity;
  const re = /<li class="subheader[^"]*">([^<]*)<\/li>|<div class='lileft time'>(\d{1,2}):(\d{2})<\/div>\s*<div class="licontent">\s*<h2>([\s\S]*?)<\/h2>(?:\s*<h3>([\s\S]*?)<\/h3>)?/g;
  for (const m of page.matchAll(re)) {
    if (m[1] !== undefined) { const d = m[1].match(/(\d{1,2})\/(\d{1,2})/); if (d) day = { d: +d[1], m: +d[2] }; continue; }
    if (!day) continue;
    let start = NaN;
    for (const y of [now.getUTCFullYear(), now.getUTCFullYear() + 1, now.getUTCFullYear() - 1]) {
      const t = Date.parse(`${y}-${String(day.m).padStart(2, '0')}-${String(day.d).padStart(2, '0')}T${m[2].padStart(2, '0')}:${m[3]}:00${BRASILIA}`);
      if (Number.isFinite(t) && Math.abs(t - now.getTime()) < 60 * 24 * HOUR) { start = t; break; }
    }
    if (!Number.isFinite(start)) continue;
    while (start <= previous) start += 24 * HOUR; // passou da meia-noite sem o cabeçalho do dia
    previous = start;
    const title = text(m[4]);
    if (!title) continue;
    starts.push({ start, title, category: m[5] ? text(m[5]) || undefined : undefined });
  }
  return {
    name,
    programs: starts.map((it, i) => ({
      title: it.title, start: it.start, stop: starts[i + 1] ? starts[i + 1].start : it.start + LAST_PROGRAM, category: it.category
    }))
  };
}
async function fetchMeuguia(from, to, log) {
  const codes = new Set();
  for (const c of CATEGORIES) {
    try {
      const html = decode(await download(`${MEUGUIA}/programacao/categoria/${c}`, 5 * 1024 * 1024, 20000));
      for (const m of html.matchAll(/href="\/programacao\/canal\/([A-Za-z0-9_-]{1,12})"/g)) codes.add(m[1]);
    } catch (e) { /* uma categoria fora do ar não impede as outras */ }
    await sleep(PAUSE);
  }
  if (!codes.size) throw new Error('meuguia.tv sem canais (site fora do ar ou mudou)');
  const g = { names: {}, programs: {} };
  for (const code of codes) {
    try {
      const ch = parseChannel(decode(await download(`${MEUGUIA}/programacao/canal/${code}`, 5 * 1024 * 1024, 20000)), new Date());
      if (ch && ch.programs.length) {
        const id = 'meuguia:' + code;
        g.names[id] = [ch.name];
        g.programs[id] = ch.programs.filter((p) => p.stop > from && p.start < to);
      }
    } catch (e) { /* canal com erro: fica com as reservas */ }
    await sleep(PAUSE);
  }
  if (!Object.keys(g.programs).length) throw new Error('meuguia.tv sem programação (o site mudou?)');
  log('guia: meuguia.tv com', Object.keys(g.programs).length, 'canais');
  return g;
}

// ---------- XMLTV (xmltv.parser.ts do Lumen) ----------
function xmltvDate(v) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/.exec(v || '');
  if (!m) return NaN;
  const z = m[7] || '+0000', off = (z[0] === '-' ? -1 : 1) * (+z.slice(1, 3) * 60 + +z.slice(3, 5));
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - off * 60000;
}
const attr = (a, n) => { const m = new RegExp(`\\b${n}="([^"]*)"`).exec(a); return m ? entities(m[1]) : undefined; };
function element(body, tag) {
  const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(body);
  if (!m) return undefined;
  return entities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim() || undefined;
}
function parseXmltv(xml, from, to) {
  const g = { names: {}, programs: {} };
  for (const m of xml.matchAll(/<channel\s([^>]*)>([\s\S]*?)<\/channel>/g)) {
    const id = attr(m[1], 'id');
    if (id) g.names[id] = [...m[2].matchAll(/<display-name\b[^>]*>([^<]*)<\/display-name>/g)].map((n) => entities(n[1]).trim()).filter(Boolean);
  }
  for (const m of xml.matchAll(/<programme\s([^>]*)>([\s\S]*?)<\/programme>/g)) {
    const ch = attr(m[1], 'channel'), start = xmltvDate(attr(m[1], 'start')), stop = xmltvDate(attr(m[1], 'stop'));
    if (!ch || !(stop > from) || !(start < to) || stop - start <= 0 || stop - start > MAX_PROGRAM) continue;
    const title = element(m[2], 'title');
    if (!title) continue;
    (g.programs[ch] = g.programs[ch] || []).push({ title, start, stop, category: element(m[2], 'category') });
  }
  for (const id in g.programs) g.programs[id].sort((a, b) => a.start - b.start);
  return g;
}

// ---------- fontes, ligação e agora/a seguir (guide-source.ts do Lumen) ----------
function makeSources() {
  return [{ name: 'meuguia.tv', meuguia: true, guide: null, index: new Map(), at: 0, error: null }]
    .concat(XMLTV.map((u) => ({ name: new URL(u).hostname + new URL(u).pathname.replace(/^.*\//, '/'), url: u, guide: null, index: new Map(), at: 0, error: null })));
}
function buildIndex(s) {
  s.index = new Map();
  if (!s.guide) return;
  for (const id in s.guide.names) {
    if (!(s.guide.programs[id] || []).length) continue;
    for (const n of s.guide.names[id].concat([id.replace(/\.[a-z]{2}$/i, '')])) for (const k of guideKeys(n)) if (!s.index.has(k)) s.index.set(k, id);
  }
}
function nowNext(programs, now) {
  const i = programs.findIndex((p) => p.stop > now);
  if (i < 0) return {};
  const c = programs[i], airing = c.start <= now, next = airing ? programs[i + 1] : c;
  const out = {};
  if (airing) out.now = c;
  if (next && next.start - now <= MAX_NEXT_GAP) out.next = next;
  return out;
}
const iso = (p) => p && { title: p.title, start: new Date(p.start).toISOString(), stop: new Date(p.stop).toISOString(), category: p.category };

function criarGuia(root, log) {
  const CACHE = path.join(root, 'guia-cache.json');
  const sources = makeSources();
  let refreshing = null, lastAt = 0, matchCache = new Map(), nowCache = null;
  let nomesLista = new Set(), itemsLista = null; // nomes (normalizados) da lista, para o "Nome 1/2"

  function procurar(keys) {
    const soMeuguia = keys.some((k) => SO_MEUGUIA.has(k)), out = [];
    for (const s of sources) {
      if (soMeuguia && !s.meuguia) continue;
      const id = keys.map((k) => s.index.get(k)).find(Boolean);
      if (id) out.push({ s, id });
    }
    return out;
  }
  // O guia tem canais numerados com esse nome ("sportv 2", "espn 3")? Então o número é do canal.
  function familiaNumerada(base) {
    return sources.some((s) => [2, 3, 4].some((n) => s.index.has(base + ' ' + n) || s.index.has(compact(base) + n)));
  }
  function matches(name) {
    if (matchCache.has(name)) return matchCache.get(name);
    let out = procurar(listKeys(name));
    // Listas que numeram as versões do mesmo canal: "Record News 1", "RECORD NEWS 2" = Record News.
    // "Nome 1" é sempre o canal "Nome". "Nome 2" ou mais só quando a lista também tem o "Nome 1" e o
    // guia não tem canais numerados com esse nome (assim "ESPN 5" e "Premiere 3" não pegam o guia
    // da ESPN ou do Premiere Clubes).
    const m = /^(.*\S)\s+([1-9])\s*$/.exec(String(name || ''));
    if (!out.length && m) {
      const base = m[1], nb = normalize(base);
      if (nb && (m[2] === '1' || (nomesLista.has(nb + ' 1') && !familiaNumerada(nb)))) out = procurar(listKeys(base));
    }
    matchCache.set(name, out);
    return out;
  }

  // { id do canal na lista: { now, next } } para todos os canais com guia (guardado 1 min)
  function agora(items) {
    const t = Date.now();
    if (nowCache && t - nowCache.at < 60000 && nowCache.items === items) return nowCache.value;
    if (items !== itemsLista) { itemsLista = items; nomesLista = new Set(items.map((it) => normalize(it.name))); matchCache = new Map(); }
    const value = {};
    for (const it of items) {
      const c = matches(it.name).map((m) => nowNext(m.s.guide.programs[m.id] || [], t));
      const best = c.find((e) => e.now) || c.find((e) => e.next);
      if (best) value[it.id] = { now: iso(best.now), next: iso(best.next) };
    }
    nowCache = { at: t, items, value };
    return value;
  }

  function salvar() {
    const o = { at: lastAt, sources: {} };
    for (const s of sources) if (s.guide) o.sources[s.name] = { at: s.at, guide: s.guide };
    try { fs.writeFileSync(CACHE, JSON.stringify(o)); } catch (e) { log('guia: não consegui salvar a cópia:', e.message); }
  }
  function carregar() {
    try {
      const o = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
      for (const s of sources) if (o.sources[s.name]) { s.guide = o.sources[s.name].guide; s.at = o.sources[s.name].at; buildIndex(s); }
      lastAt = o.at || 0;
      log('guia: cópia em disco carregada');
    } catch (e) { /* sem cópia ainda */ }
  }

  async function atualizar() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const from = Date.now() - WINDOW_PAST, to = Date.now() + WINDOW_FUTURE;
      await Promise.all(sources.map(async (s) => {
        try {
          s.guide = s.meuguia ? await fetchMeuguia(from, to, log)
            : parseXmltv(decode(await download(s.url, 150 * 1024 * 1024, 120000)), from, to);
          s.at = Date.now(); s.error = null; buildIndex(s);
        } catch (e) { s.error = e.message; log('guia:', s.name, 'falhou:', e.message); } // mantém a cópia anterior
      }));
      lastAt = Date.now(); matchCache = new Map(); nowCache = null;
      salvar();
      log('guia atualizado:', sources.map((s) => s.name + ' ' + (s.guide ? Object.keys(s.guide.programs).length : 0)).join(' | '));
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  function iniciar() {
    carregar();
    // Cópia com menos de 6 h: usa ela (uma fonte fora do ar não faz ler o meuguia.tv de novo a cada religada)
    if (!lastAt || Date.now() - lastAt >= REFRESH) atualizar();
    setInterval(atualizar, REFRESH).unref();
  }

  function status(items) {
    return {
      atualizado: lastAt ? new Date(lastAt).toISOString() : null, atualizando: !!refreshing,
      fontes: sources.map((s) => ({ nome: s.name, ok: !!s.guide && !s.error, canais: s.guide ? Object.keys(s.guide.programs).length : 0, erro: s.error })),
      canaisComGuia: items ? Object.keys(agora(items)).length : null, canais: items ? items.length : null
    };
  }

  return { iniciar, agora, atualizar, status, _listKeys: listKeys, _parseChannel: parseChannel, _matches: matches, _carregar: carregar,
    _usarNomes: (nomes) => { nomesLista = new Set(nomes.map(normalize)); matchCache = new Map(); } };
}

module.exports = { criarGuia };

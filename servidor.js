// Servidor do PC para a TV Samsung (2013, plataforma Orsay).
//  - Instala o app na TV ("Start User App Sync" busca http://IP-DO-PC/widgetlist.xml)
//  - Faz a "ponte" HTTPS -> HTTP para a TV antiga (só usada quando necessário)
//  - Mostra uma prévia do app no navegador: http://localhost/app/
// Uso:  node servidor.js        (sem instalar nada; precisa do Node.js 22 ou mais novo)
// Tutorial completo: README.md

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { Readable } = require('stream');
// IPv4 primeiro: alguns provedores (via Cloudflare) levam ~20 s para responder pelo IPv6
// e ~2 s pelo IPv4 (visto no servidor do Lumen com a ESPN 2)
require('dns').setDefaultResultOrder('ipv4first');

const ROOT = __dirname;
const APP_DIR = path.join(ROOT, 'app-tv');
const CONFIG_FILE = process.env.CONFIG || path.join(ROOT, 'config.json');
const VERSAO = '3.4';
// Nome interno muda a cada versão: a TV instala como app novo e não reaproveita arquivo antigo
const WIDGET_ID = 'LumenTV' + VERSAO.replace(/\D/g, '');

function loadConfig() {
  // Primeira vez (sem config.json): cria um com o modo lista, a partir do exemplo
  if (!process.env.CONFIG && !fs.existsSync(CONFIG_FILE)) {
    let ex = '{\n  "nomeApp": "Lumen TV",\n  "tipo": "lista",\n  "porta": 80,\n  "ponte": ""\n}\n';
    try { ex = fs.readFileSync(path.join(ROOT, 'exemplos', 'config.exemplo.json'), 'utf8'); } catch (e) { /* usa o padrão */ }
    fs.writeFileSync(CONFIG_FILE, ex);
    console.log('Criei o config.json (modo lista). Pode editar depois, se quiser.');
  }
  const c = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  c.porta = Number(process.env.PORTA || c.porta || 80);
  return c;
}

// IP da rede de casa. No Windows há placas virtuais (WSL, Hyper-V, VirtualBox, VMware, Docker)
// com IP 172.x ou 192.168.56.x que a TV não alcança: essas ficam por último.
function lanIp() {
  if (process.env.IP_TV) return process.env.IP_TV.trim();
  // No Android (Termux) a lista de placas de rede é bloqueada: aí fica sem o IP (ver "base" abaixo)
  let nets = {};
  try { nets = os.networkInterfaces(); } catch (e) { /* Android 11+ */ }
  const cands = [];
  for (const name of Object.keys(nets)) {
    for (const n of nets[name] || []) {
      if (n.family !== 'IPv4' && n.family !== 4) continue;
      if (n.internal || !/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address)) continue;
      let nota = 0;
      if (/vethernet|wsl|hyper-v|virtualbox|vmware|docker|vbox|loopback|tailscale|zerotier|vpn/i.test(name)) nota += 10;
      if (/^192\.168\.56\./.test(n.address)) nota += 10; // VirtualBox
      if (/^172\./.test(n.address)) nota += 2;
      cands.push({ ip: n.address, nota });
    }
  }
  cands.sort((x, y) => x.nota - y.nota);
  return cands.length ? cands[0].ip : '127.0.0.1';
}

// ---------- monta o pacote do app (.zip) ----------
function appFiles(cfg) {
  const out = [];
  (function walk(dir, rel) {
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f), r = rel ? rel + '/' + f : f;
      if (fs.statSync(full).isDirectory()) walk(full, r);
      else out.push({ name: r, data: fs.readFileSync(full) });
    }
  })(APP_DIR, '');
  // A TV guarda os arquivos do app antigo pelo caminho e reaproveita mesmo depois de atualizar.
  // Cada versão põe js/ e css/ numa pasta própria (ex.: v16/js/app.js): não tem como usar arquivo velho.
  const dir = 'v' + VERSAO.replace(/\D/g, '');
  out.push({ name: 'js/config.js', data: Buffer.from(configJs(cfg), 'utf8') });
  for (const f of out) {
    if (f.name === 'config.xml') {
      f.data = Buffer.from(f.data.toString('utf8').replace('{{NOME}}', xmlEsc(cfg.nomeApp || 'Minha TV')).replace('<ver>1.0</ver>', '<ver>' + VERSAO + '</ver>'), 'utf8');
    } else if (f.name === 'index.html') {
      f.data = Buffer.from(f.data.toString('utf8').replace(/(src|href)="(js|css)\//g, '$1="' + dir + '/$2/'), 'utf8');
    } else if (/^(js|css)\//.test(f.name)) {
      f.name = dir + '/' + f.name;
    }
  }
  return out;
}

function configJs(cfg) {
  // "ponte" no config.json: endereço da ponte que fica no servidor do Lumen (o PC pode ficar desligado)
  const base = cfg.ponte ? String(cfg.ponte).replace(/\/+$/, '') : 'http://' + lanIp() + (cfg.porta === 80 ? '' : ':' + cfg.porta);
  const c = {
    nomeApp: cfg.nomeApp, tipo: cfg.tipo,
    servidor: cfg.tipo === 'lista' ? '' : cfg.servidor, usuario: cfg.tipo === 'lista' ? '' : cfg.usuario, senha: cfg.tipo === 'lista' ? '' : cfg.senha,
    listaM3U: cfg.listaM3U, formato: cfg.formato, usarProxy: cfg.usarProxy, proxyBase: base, versao: VERSAO
  };
  return '/* Gerado automaticamente a partir do config.json */\nvar CONFIG = ' + JSON.stringify(c, null, 2) + ';\n';
}

function makeZip(entries) {
  const parts = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const comp = zlib.deflateRawSync(e.data);
    const crc = zlib.crc32(e.data) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(e.data.length, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    parts.push(lh, name, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10); ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(e.data.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    central.push(ch, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

function xmlEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

// ---------- ponte HTTPS -> HTTP ----------
// Cabeçalhos da TV repassados ao destino (login do Lumen precisa deles)
// (range: o player pede pedaços do MP4 para começar e para avançar/voltar no episódio)
const PASS_HEADERS = ['authorization', 'x-lumen-client', 'content-type', 'range'];

async function proxy(req, res, target, base, ua, ref, seg, fix) {
  const ctrl = new AbortController();
  res.on('close', () => ctrl.abort());
  const headers = { 'User-Agent': ua || req.headers['user-agent'] || 'Mozilla/5.0' };
  if (ref) headers.Referer = ref;
  for (const h of PASS_HEADERS) if (req.headers[h]) headers[h] = req.headers[h];
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const r = await fetch(target, {
    signal: ctrl.signal, redirect: 'follow', method: req.method, headers,
    body: hasBody ? await readBody(req) : undefined
  });
  const ct = r.headers.get('content-type') || 'application/octet-stream';
  const finalUrl = r.url || target;
  if (/mpegurl/i.test(ct) || /\.m3u8?(\?|$)/i.test(new URL(finalUrl).pathname)) {
    let text = await r.text();
    if (text.indexOf('#EXT-X-') >= 0) {
      // Playlist HLS: reescreve os endereços dos pedaços para também passarem pela ponte
      const extra = (ua ? '&ua=' + encodeURIComponent(ua) : '') + (ref ? '&ref=' + encodeURIComponent(ref) : '');
      const wrap = (u) => base + '/p?u=' + encodeURIComponent(new URL(u, finalUrl).href) + extra;
      text = text.split(/\r?\n/).map((l) => {
        const t = l.trim();
        if (!t) return l;
        if (t[0] !== '#') return wrap(t);
        return l.replace(/URI="([^"]+)"/g, (m, u) => 'URI="' + wrap(u) + '"');
      }).join('\n');
    }
    res.writeHead(r.status, { 'Content-Type': ct, 'Cache-Control': 'no-cache' });
    return res.end(text);
  }
  // Pedaço de vídeo do HLS: manda inteiro e com o tamanho (o player antigo da Samsung prefere)
  if (seg) {
    const buf = Buffer.from(await r.arrayBuffer());
    if (fix) fixLevel(buf);
    res.writeHead(r.status, { 'Content-Type': ct, 'Content-Length': buf.length });
    return res.end(buf);
  }
  const out = { 'Content-Type': ct };
  for (const [h, name] of [['content-length', 'Content-Length'], ['content-range', 'Content-Range'], ['accept-ranges', 'Accept-Ranges']]) {
    const v = r.headers.get(h);
    if (v) out[name] = v;
  }
  res.writeHead(r.status, out);
  if (!r.body) return res.end();
  Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
}

// ---------- canal ao vivo em HLS (mesma correção do BUG-128 da casca do Lumen) ----------
// O provedor redireciona a playlist para um endereço com código temporário que vence em ~40 s.
// O player da TV renovaria pelo endereço vencido e o canal travava em ~1 min. Aqui toda
// renovação volta ao endereço ORIGINAL; os pedaços de vídeo vão direto do provedor para a TV.
// v = número da variante quando o original é uma playlist "mestre" (várias qualidades).
async function livePlaylist(req, res, original, base, ua, ref, v) {
  const headers = { 'User-Agent': ua || req.headers['user-agent'] || 'Mozilla/5.0' };
  if (ref) headers.Referer = ref;
  const get = async (u) => {
    const r = await fetch(u, { headers, redirect: 'follow', cache: 'no-store' });
    return { status: r.status, url: r.url || u, text: await r.text() };
  };
  // Vídeo H.264 marcado com nível acima de 4.1: os pedaços passam pela ponte para corrigir a marcação
  if (v == null && !CODECS.has(original)) await detectCodec(original, ua, ref);
  const fix = FIX.has(original);
  let pl = await get(original);
  if (v != null && pl.text.indexOf('#EXT-X-STREAM-INF') >= 0) {
    const variants = uris(pl.text);
    pl = await get(new URL(variants[Math.min(+v, variants.length - 1)], pl.url).href);
  }
  const extra = (ua ? '&ua=' + encodeURIComponent(ua) : '') + (ref ? '&ref=' + encodeURIComponent(ref) : '');
  const isMaster = pl.text.indexOf('#EXT-X-STREAM-INF') >= 0;
  let idx = 0;
  const viaBridge = !!extra || fix; // pedaços que exigem cabeçalho (ou correção) passam pela ponte
  const rewrite = (u) => {
    const abs = new URL(u, pl.url).href;
    if (isMaster) return base + '/v/' + shortId({ kind: 'v', url: original, v: idx++, ua, ref }) + '.m3u8';
    if (viaBridge || /^https:/i.test(abs)) return base + '/s/' + shortId(fix ? { kind: 's', url: abs, ua, ref, fix: 1 } : { kind: 's', url: abs, ua, ref }) + '.ts';
    return abs;
  };
  // Formato antigo (HLS versão 3): o player da TV de 2013 recusa listas de versão nova
  const text = pl.text.replace(/^#EXT-X-VERSION:\d+/m, '#EXT-X-VERSION:3')
    .split(/\r?\n/).filter((l) => !/^#EXT-X-INDEPENDENT-SEGMENTS/.test(l)).join('\n');
  // Mestre com qualidades H.265 e H.264: a TV só vê as H.264 (idx continua contando todas)
  const lines = text.split(/\r?\n/);
  const hasAvc = isMaster && lines.some((l) => /^#EXT-X-STREAM-INF/.test(l) && codecFromText(l) === 'h264');
  let skip = false;
  const out = lines.map((l) => {
    const t = l.trim();
    if (!t) return l;
    if (hasAvc && /^#EXT-X-STREAM-INF/.test(t)) { skip = codecFromText(t) === 'h265'; if (skip) return null; }
    if (t[0] !== '#' && skip) { skip = false; idx++; return null; }
    if (t[0] !== '#') return rewrite(t);
    return l.replace(/URI="([^"]+)"/g, (m, u) => 'URI="' + (isMaster ? new URL(u, pl.url).href : rewrite(u)) + '"');
  }).filter((l) => l !== null).join('\n');
  res.writeHead(pl.status, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
  res.end(out);
}

// ---------- formato do vídeo (H.264 x H.265) ----------
// A TV de 2013 só decodifica H.264. Aqui a ponte lê o começo do vídeo de verdade (não confia
// no nome do canal): tabela PMT do MPEG-TS (tipo 0x1B = H.264, 0x24 = H.265) ou as caixas
// avc1/hvc1 do MP4. Resposta: { ok: fonte respondeu, codec: 'h264' | 'h265' | '?' }
// url -> { r, at }. Canal que respondeu vale 12 h (o formato de um canal não muda) e fica guardado
// em disco: ao reabrir o canal, a TV não espera a conferência de novo. Fora do ar: 2 min.
const CODECS = new Map();
const CODECS_FILE = path.join(ROOT, 'codecs-canais.json');
const CODEC_OK_MS = 12 * 60 * 60 * 1000, CODEC_FALHA_MS = 2 * 60 * 1000;
let codecsTimer = null;
function codecValido(hit) { return hit && Date.now() - hit.at < (hit.r.ok ? CODEC_OK_MS : CODEC_FALHA_MS); }
function gravarCodecs() {
  clearTimeout(codecsTimer);
  codecsTimer = setTimeout(() => {
    const o = {};
    for (const [u, h] of CODECS) if (h.r.ok && codecValido(h)) o[u] = h;
    try { fs.writeFileSync(CODECS_FILE, JSON.stringify(o)); } catch (e) { /* ignora */ }
  }, 5000);
}
function carregarCodecs() {
  let o = {};
  try { o = JSON.parse(fs.readFileSync(CODECS_FILE, 'utf8')); } catch (e) { return; }
  for (const u in o) {
    if (!codecValido(o[u])) continue;
    CODECS.set(u, o[u]);
    if (o[u].r.corrigido) FIX.add(u); // vídeo que precisa da correção de nível continua corrigido
  }
}

function codecFromText(t) {
  if (/\b(hvc1|hev1)\b/i.test(t)) return 'h265';
  if (/\bavc[13]\b/i.test(t)) return 'h264';
  return null;
}

// Lê só o começo da resposta (até "max" bytes) e corta a conexão
// enough(buf): depois de "max", continua lendo (até "upTo") enquanto enough() disser que falta
async function head(u, headers, max, upTo, enough) {
  const r = await fetch(u, { headers, redirect: 'follow', signal: AbortSignal.timeout(10000) });
  const chunks = []; let n = 0;
  if (r.body) {
    const reader = r.body.getReader();
    while (n < max || (enough && n < upTo && !enough(Buffer.concat(chunks)))) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); n += value.length;
    }
    try { await reader.cancel(); } catch (e) { /* ignora */ }
  }
  return { status: r.status, url: r.url || u, ct: r.headers.get('content-type') || '', buf: Buffer.concat(chunks) };
}

function tsCodec(buf) {
  let off = buf.indexOf(0x47);
  while (off >= 0 && off + 376 < buf.length && !(buf[off + 188] === 0x47 && buf[off + 376] === 0x47)) off = buf.indexOf(0x47, off + 1);
  if (off < 0) return null;
  const pmtPids = new Set();
  for (let pass = 0; pass < 2; pass++) {
    for (let i = off; i + 188 <= buf.length; i += 188) {
      if (buf[i] !== 0x47 || !(buf[i + 1] & 0x40)) continue; // só início de tabela
      const pid = ((buf[i + 1] & 0x1f) << 8) | buf[i + 2];
      let p = i + 4;
      const afc = (buf[i + 3] >> 4) & 3;
      if (afc === 2) continue;
      if (afc === 3) p += 1 + buf[p];
      p += 1 + buf[p]; // pointer field
      if (p + 12 > i + 188) continue;
      const len = ((buf[p + 1] & 0x0f) << 8) | buf[p + 2];
      const end = Math.min(p + 3 + len - 4, i + 188);
      if (pass === 0 && pid === 0 && buf[p] === 0x00) {
        for (let q = p + 8; q + 4 <= end; q += 4) {
          const prog = (buf[q] << 8) | buf[q + 1];
          if (prog) pmtPids.add(((buf[q + 2] & 0x1f) << 8) | buf[q + 3]);
        }
      }
      if (pass === 1 && pmtPids.has(pid) && buf[p] === 0x02) {
        const info = ((buf[p + 10] & 0x0f) << 8) | buf[p + 11];
        let found = null;
        for (let q = p + 12 + info; q + 5 <= end; q += 5 + (((buf[q + 3] & 0x0f) << 8) | buf[q + 4])) {
          if (buf[q] === 0x24) return 'h265';
          if (buf[q] === 0x1b) found = 'h264';
        }
        if (found) return found;
      }
    }
  }
  return null;
}

function mediaCodec(buf) {
  return tsCodec(buf) || codecFromText(buf.toString('latin1'));
}

// ---------- nível do H.264 ----------
// A TV de 2013 recusa H.264 marcado com nível acima de 4.1 (ex.: ESPN 2 em 1080p vem como 4.2),
// mesmo quando o vídeo (1080p a 30 qps) cabe no 4.1. A ponte troca só esse número no cabeçalho
// (SPS); a imagem não muda. Só vale para os vídeos que passam pela ponte (app da TV).
const FIX = new Set(); // endereços originais que precisam da correção
carregarCodecs();
const AVC_PROFILES = [66, 77, 88, 100];

// Procura o cabeçalho SPS (00 00 01 + tipo 7). Devolve as posições do byte de nível.
function spsLevels(buf) {
  const out = [];
  let i = buf.indexOf(Buffer.from([0, 0, 1]));
  while (i >= 0 && i + 6 < buf.length) {
    const nal = buf[i + 3];
    if (!(nal & 0x80) && (nal & 0x1f) === 7 && AVC_PROFILES.indexOf(buf[i + 4]) >= 0) out.push(i + 6);
    i = buf.indexOf(Buffer.from([0, 0, 1]), i + 3);
  }
  return out;
}

function avcLevel(buf) {
  const ps = spsLevels(buf);
  return ps.length ? buf[ps[0]] : 0;
}

function fixLevel(buf) {
  for (const p of spsLevels(buf)) if (buf[p] > 41 && buf[p] <= 52) buf[p] = 41;
}

// Junta os pedaços do vídeo de um MPEG-TS (sem os cabeçalhos de 188 bytes), para ler o SPS inteiro
function tsVideo(buf) {
  let vpid = -1;
  const out = [];
  for (let i = buf.indexOf(0x47); i >= 0 && i + 188 <= buf.length; i += 188) {
    if (buf[i] !== 0x47) { i = buf.indexOf(0x47, i + 1) - 188; if (i < -1) break; continue; }
    const pid = ((buf[i + 1] & 0x1f) << 8) | buf[i + 2];
    const afc = (buf[i + 3] >> 4) & 3;
    let o = i + 4;
    if (afc & 2) o += 1 + buf[o];
    if (!(afc & 1) || o >= i + 188) continue;
    const start = buf[i + 1] & 0x40;
    if (start && buf[o] === 0 && buf[o + 1] === 0 && buf[o + 2] === 1 && (buf[o + 3] & 0xf0) === 0xe0 && vpid < 0) vpid = pid;
    if (pid !== vpid) continue;
    if (start) o += 9 + buf[o + 8];
    if (o < i + 188) out.push(buf.slice(o, i + 188));
  }
  return out.length ? Buffer.concat(out) : buf;
}

// Largura x altura do vídeo, lidas do primeiro SPS (null se não achar)
function avcSize(buf) {
  const ps = spsLevels(buf);
  if (!ps.length) return null;
  const raw = buf.slice(ps[0] - 2, ps[0] + 120); // a partir do byte de perfil
  const b = [];
  for (let i = 0; i < raw.length; i++) { if (i >= 2 && raw[i] === 3 && raw[i - 1] === 0 && raw[i - 2] === 0) continue; b.push(raw[i]); }
  let p = 0;
  const bit = () => { const v = (b[p >> 3] >> (7 - (p & 7))) & 1; p++; return v; };
  const u = (n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 2 + bit(); return v; };
  const ue = () => { let z = 0; while (bit() === 0 && z < 31) z++; return 2 ** z - 1 + u(z); };
  const se = () => { const k = ue(); return k & 1 ? (k + 1) / 2 : -k / 2; };
  try {
    const prof = u(8); u(8); u(8); ue();
    let cf = 1;
    if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134].indexOf(prof) >= 0) {
      cf = ue(); if (cf === 3) bit();
      ue(); ue(); bit();
      if (bit()) {
        for (let i = 0; i < (cf !== 3 ? 8 : 12); i++) {
          if (!bit()) continue;
          let last = 8, next = 8;
          for (let j = 0; j < (i < 6 ? 16 : 64); j++) { if (next !== 0) next = (last + se() + 256) % 256; last = next === 0 ? last : next; }
        }
      }
    }
    ue();
    const poc = ue();
    if (poc === 0) ue();
    else if (poc === 1) { bit(); se(); se(); const n = ue(); for (let i = 0; i < n; i++) se(); }
    ue(); bit();
    const wm = ue() + 1, hm = ue() + 1, frameOnly = bit();
    if (!frameOnly) bit();
    bit();
    let w = wm * 16, h = hm * 16 * (2 - frameOnly);
    if (bit()) { // recorte (ex.: 1088 -> 1080)
      const sx = cf === 0 ? 1 : 2, sy = (cf === 1 ? 2 : 1) * (2 - frameOnly);
      const l = ue(), r = ue(), t = ue(), bo = ue();
      w -= (l + r) * sx; h -= (t + bo) * sy;
    }
    return (w > 0 && h > 0 && w <= 4096 && h <= 2304) ? { w, h } : null;
  } catch (e) { return null; }
}

// ---------- lista de canais própria (sem depender do Lumen) ----------
// canais.m3u fica na pasta da ponte. A ponte lê a lista e entrega ao app já separada (JSON),
// com um id fixo para cada canal (grupo + nome), e os logos que faltarem na lista vêm de
// logos-canais.json (nome -> endereço). Para trocar a lista basta substituir o arquivo.
// canais.m3u; se não houver, a primeira lista .m3u/.m3u8 da pasta (no Windows é fácil o nome
// virar "canais.m3u.m3u" ou ficar com outro nome)
function arquivoLista() {
  const p = path.join(ROOT, 'canais.m3u');
  if (fs.existsSync(p)) return p;
  try {
    const f = fs.readdirSync(ROOT).filter((n) => /\.m3u8?$/i.test(n)).sort()[0];
    if (f) return path.join(ROOT, f);
  } catch (e) { /* ignora */ }
  return p;
}
// Guia (EPG) próprio da ponte: mesmas fontes do Lumen (meuguia.tv + XMLTV), ligado pelo nome
const GUIA = require('./guia').criarGuia(ROOT, log);
let guiaLigado = false;
function ligarGuia() { if (!guiaLigado && carregarLista().items.length) { guiaLigado = true; GUIA.iniciar(); } }
const LOGOS_FILE = path.join(ROOT, 'logos-canais.json');
let LISTA = { mtime: 0, items: [], byId: new Map(), json: '{"items":[]}' };
function carregarLista() {
  let st;
  const LISTA_FILE = arquivoLista();
  try { st = fs.statSync(LISTA_FILE); } catch (e) { return LISTA; }
  let lmt = 0;
  try { lmt = fs.statSync(LOGOS_FILE).mtimeMs; } catch (e) { /* sem logos */ }
  const mt = st.mtimeMs + lmt;
  if (mt === LISTA.mtime) return LISTA;
  let logos = {};
  try { logos = JSON.parse(fs.readFileSync(LOGOS_FILE, 'utf8')); } catch (e) { logos = {}; }
  const items = [], byId = new Map(), vistos = {};
  let cur = null;
  for (const raw of fs.readFileSync(LISTA_FILE, 'utf8').split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    if (l.startsWith('#EXTINF')) {
      const at = (a) => { const m = new RegExp(a + '="([^"]*)"', 'i').exec(l); return m ? m[1] : ''; };
      const c = l.lastIndexOf(',');
      cur = { name: (c >= 0 ? l.slice(c + 1) : '').trim() || at('tvg-name') || 'Canal', group: at('group-title') || 'Outros', logo: at('tvg-logo') };
    } else if (cur && /^#EXTVLCOPT:http-user-agent=/i.test(l)) cur.ua = l.split('=').slice(1).join('=');
    else if (cur && /^#EXTVLCOPT:http-referr?er=/i.test(l)) cur.ref = l.split('=').slice(1).join('=');
    else if (cur && !l.startsWith('#')) {
      const base = cur.group + '|' + cur.name;
      vistos[base] = (vistos[base] || 0) + 1;
      const id = 'm' + require('crypto').createHash('sha1').update(base + '|' + vistos[base]).digest('hex').slice(0, 11);
      const it = { id, name: cur.name, category: cur.group, logo: cur.logo || logos[cur.name] || '', url: l };
      if (cur.ua) it.ua = cur.ua;
      if (cur.ref) it.ref = cur.ref;
      items.push(it); byId.set(id, it);
      cur = null;
    }
  }
  LISTA = { mtime: mt, items, byId, json: JSON.stringify({ items }) };
  log('lista de canais:', items.length, 'canais (' + path.basename(LISTA_FILE) + ')');
  return LISTA;
}

// ---------- qualidade de cada versão do canal ----------
// O mesmo canal vem em várias versões (SD, HD, FHD...) e o nome nem sempre diz a verdade.
// A ponte guarda a resolução real de cada versão (id do canal no Lumen): o app usa isso para
// tentar primeiro a de melhor qualidade. Medidas valem 7 dias (fora do ar: 6 h).
const MEDIDAS_FILE = path.join(ROOT, 'medidas-canais.json');
let MEDIDAS = {};
try { MEDIDAS = JSON.parse(fs.readFileSync(MEDIDAS_FILE, 'utf8')); } catch (e) { MEDIDAS = {}; }
let medidasTimer = null;
function gravarMedida(id, m) {
  MEDIDAS[id] = Object.assign(m, { at: Date.now() });
  clearTimeout(medidasTimer);
  medidasTimer = setTimeout(() => { try { fs.writeFileSync(MEDIDAS_FILE, JSON.stringify(MEDIDAS)); } catch (e) { /* ignora */ } }, 3000);
}
function medidaValida(m) {
  return m && Date.now() - m.at < (m.ok ? 7 * 24 : 6) * 60 * 60 * 1000;
}

// Fila de medição em segundo plano. Cada medida pede o link ao Lumen (conta na cota de
// "plays" da conta), então mede no máximo 20 canais a cada 10 min e para se o Lumen recusar.
const FILA = [];
let medindo = false, medidasJanela = [], pausaAte = 0;
function medirDepois(ids, auth, api) {
  for (const id of ids) {
    if (FILA.some((f) => f.id === id)) continue;
    const it = carregarLista().byId.get(id); // canal da lista própria: mede direto, sem o Lumen
    if (it) FILA.push({ id, item: it });
    else if (auth) FILA.push({ id, auth, api });
  }
  if (FILA.length > 200) FILA.splice(0, FILA.length - 200);
  proximaMedida();
}
async function proximaMedida() {
  if (medindo || !FILA.length) return;
  const agora = Date.now();
  medidasJanela = medidasJanela.filter((t) => agora - t < 10 * 60 * 1000);
  if (agora < pausaAte || medidasJanela.length >= 20) {
    setTimeout(proximaMedida, Math.max(pausaAte - agora, 60 * 1000));
    return;
  }
  medindo = true;
  const job = FILA.shift();
  try {
    if (job.item && !medidaValida(MEDIDAS[job.id])) {
      medidasJanela.push(Date.now());
      const u = job.item.url.replace(/^(https?:\/\/[^\/?#]+\/(?:live\/)?[^\/?#]+\/[^\/?#]+\/\d+)\.ts$/i, '$1.m3u8');
      const c = await detectCodec(u, job.item.ua, job.item.ref);
      gravarMedida(job.id, c.ok && c.codec !== 'h265' ? { ok: true, codec: c.codec, w: c.w || 0, h: c.h || 0 } : { ok: false, codec: c.codec === 'h265' ? 'h265' : '?' });
    } else if (!job.item && !medidaValida(MEDIDAS[job.id])) {
      medidasJanela.push(Date.now());
      const r = await fetch(job.api + '/api/tv/v1/play', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { Authorization: job.auth, 'x-lumen-client': 'samsung-orsay/1.0', 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: job.id })
      });
      if (r.status === 429) { pausaAte = Date.now() + 10 * 60 * 1000; FILA.unshift(job); }
      else if (r.ok) {
        const info = await r.json();
        let res = { ok: false, codec: '?' };
        for (const l of [info].concat(info.backups || [])) {
          if (!l || !l.url || l.streamType === 'embed') continue;
          const u = l.url.replace(/^(https?:\/\/[^\/?#]+\/(?:live\/)?[^\/?#]+\/[^\/?#]+\/\d+)\.ts$/i, '$1.m3u8');
          const c = await detectCodec(u, l.userAgent, l.referrer);
          if (c.codec === 'h265' && !res.ok) res.codec = 'h265';
          if (c.ok && c.codec !== 'h265') { res = { ok: true, codec: c.codec, w: c.w || 0, h: c.h || 0 }; break; }
        }
        gravarMedida(job.id, res);
      }
    }
  } catch (e) { /* tenta de novo outro dia */ }
  medindo = false;
  setImmediate(proximaMedida);
}

async function detectCodec(u, ua, ref) {
  const hit = CODECS.get(u);
  if (codecValido(hit)) return hit.r;
  const headers = { 'User-Agent': ua || 'Mozilla/5.0' };
  if (ref) headers.Referer = ref;
  let r = { ok: false, codec: '?' };
  try {
    let h = await head(u, headers, 96 * 1024);
    let text = h.buf.toString('utf8');
    if (h.status >= 400) r = { ok: false, codec: '?', status: h.status };
    else if (text.indexOf('#EXTM3U') < 0) r = { ok: true, codec: mediaCodec(h.buf) || '?' };
    else {
      r = { ok: true, codec: '?' };
      if (text.indexOf('#EXT-X-STREAM-INF') >= 0) {
        // Mestre: se alguma qualidade é H.264, a TV toca (a ponte esconde as H.265)
        const infs = text.split(/\r?\n/).filter((l) => /^#EXT-X-STREAM-INF/.test(l));
        const cs = infs.map((l) => codecFromText(l));
        for (const l of infs) {
          const m = /avc[13]\.[0-9a-f]{4}([0-9a-f]{2})/i.exec(l);
          if (m && parseInt(m[1], 16) > 41) { markFix(parseInt(m[1], 16)); break; }
        }
        // Resolução: a maior entre as qualidades que a TV pode tocar (H.264 ou sem codec informado)
        infs.forEach((l, i) => {
          const m = /RESOLUTION=(\d+)x(\d+)/i.exec(l);
          if (m && cs[i] !== 'h265' && +m[2] > (r.h || 0)) { r.w = +m[1]; r.h = +m[2]; }
        });
        if (cs.indexOf('h264') >= 0) { r.codec = 'h264'; return save(); }
        if (cs.length && cs.every((c) => c === 'h265')) { r.codec = 'h265'; return save(); }
        h = await head(new URL(uris(text)[0], h.url).href, headers, 64 * 1024);
        text = h.buf.toString('utf8');
      }
      if (/#EXT-X-KEY:METHOD=(AES|SAMPLE)/.test(text)) return save(); // criptografado: não dá para ler
      const map = /#EXT-X-MAP:.*URI="([^"]+)"/.exec(text);
      const seg = map ? map[1] : uris(text)[0];
      if (seg) {
        // O trecho nem sempre começa no cabeçalho SPS: lê até ~1 MB para achar o nível do H.264
        const s = await head(new URL(seg, h.url).href, headers, 96 * 1024, 1024 * 1024,
          (b) => !!map || tsCodec(b) !== 'h264' || spsLevels(b).some((p) => p + 400 < b.length));
        if (s.status < 400) {
          r.codec = mediaCodec(s.buf) || '?';
          const lv = r.codec === 'h264' ? avcLevel(s.buf) : 0;
          if (lv > 41) markFix(lv);
          const sz = r.codec === 'h264' ? avcSize(tsVideo(s.buf)) : null;
          if (sz) { r.w = sz.w; r.h = sz.h; }
        }
      }
    }
  } catch (e) { r = { ok: false, codec: '?', erro: e.cause ? (e.cause.code || e.cause.message) : e.message }; }
  return save();
  function markFix(lv) {
    r.nivel = lv / 10; r.corrigido = 4.1;
    if (FIX.size > 2000) FIX.clear();
    FIX.add(u);
  }
  function save() { CODECS.set(u, { r, at: Date.now() }); if (CODECS.size > 3000) CODECS.clear(); if (r.ok) gravarCodecs(); return r; }
}

// Endereços curtos (/s/<id>.ts e /v/<id>.m3u8): o player antigo se perde com URLs longas e codificadas
const SHORT = new Map();
function shortId(entry) {
  const id = require('crypto').createHash('sha1').update(JSON.stringify(entry)).digest('hex').slice(0, 16);
  SHORT.set(id, Object.assign(entry, { at: Date.now() }));
  if (SHORT.size > 5000) {
    const old = Date.now() - 10 * 60 * 1000;
    for (const [k, e] of SHORT) if (e.at < old) SHORT.delete(k);
  }
  return id;
}

function uris(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && l[0] !== '#');
}

// A ponte só atende aparelhos da rede de casa (não vira uma ponte aberta para a internet)
function isLan(addr) {
  const a = String(addr || '').replace(/^::ffff:/, '');
  return a === '::1' || a === '127.0.0.1' || /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
}

// ---------- capas e logos ----------
const IMGS = new Map(); // url -> { type, data } (as mais usadas ficam; limite ~40 MB)
let imgBytes = 0;
async function image(res, target) {
  if (!/^https?:\/\//i.test(target || '')) { res.writeHead(400); return res.end(); }
  let hit = IMGS.get(target);
  if (hit) { IMGS.delete(target); IMGS.set(target, hit); }
  else {
    const r = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    const type = r.headers.get('content-type') || 'image/jpeg';
    if (!r.ok || !/^image\//i.test(type)) { res.writeHead(404); return res.end(); }
    hit = { type, data: Buffer.from(await r.arrayBuffer()) };
    if (hit.data.length < 3 * 1024 * 1024) {
      IMGS.set(target, hit); imgBytes += hit.data.length;
      for (const [k, v] of IMGS) { if (imgBytes <= 40 * 1024 * 1024) break; IMGS.delete(k); imgBytes -= v.data.length; }
    }
  }
  res.writeHead(200, { 'Content-Type': hit.type, 'Content-Length': hit.data.length, 'Cache-Control': 'public, max-age=604800' });
  res.end(hit.data);
}

// Logos de canal em miniatura (até 160x90). Algumas listas trazem logos de 1920x1080 ou maiores,
// e a TV de 2013 fica lenta (pula canais) abrindo essas imagens. Logo PNG: a própria ponte diminui
// (miniPng, abaixo). Outros formatos (JPEG etc.): o wsrv.nl, um serviço gratuito de redimensionar
// imagens. A miniatura é feita uma vez por logo e fica guardada em logos-cache/. Sem miniatura, o
// logo original só é usado se já for pequeno; senão o canal fica sem logo.
const LOGOS_DIR = path.join(ROOT, 'logos-cache');
const LOGO_MAX_W = 160, LOGO_MAX_H = 90;
const logoFalhou = new Map(), logoBuscando = new Map();
function dimensoes(b) {
  try {
    if (b[0] === 0x89 && b[1] === 0x50) return [b.readUInt32BE(16), b.readUInt32BE(20)];
    if (b.slice(0, 3).toString() === 'GIF') return [b.readUInt16LE(6), b.readUInt16LE(8)];
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length && b[i] === 0xff) {
        const m = b[i + 1], l = b.readUInt16BE(i + 2);
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
        i += 2 + l;
      }
    }
  } catch (e) { /* cabeçalho estranho */ }
  return null;
}
async function baixarImagem(u, timeout) {
  const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
  const type = (r.headers.get('content-type') || '').split(';')[0];
  if (!r.ok || !/^image\//i.test(type)) throw new Error('HTTP ' + r.status);
  const data = Buffer.from(await r.arrayBuffer());
  if (data.length > 15 * 1024 * 1024) throw new Error('grande demais');
  return { type, data };
}
// ---- PNG: lê, diminui (média da área, sem bordas escuras no transparente) e grava de novo ----
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunkPng(tipo, dados) {
  const t = Buffer.from(tipo, 'ascii'), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(dados.length); crc.writeUInt32BE(crc32(Buffer.concat([t, dados])));
  return Buffer.concat([len, t, dados, crc]);
}
function miniPng(b, maxW, maxH) {
  if (!(b[0] === 0x89 && b.slice(1, 4).toString() === 'PNG')) return null;
  let i = 8, w = 0, h = 0, depth = 0, tipo = 0, entrelacado = 0, pal = null, trns = null;
  const idat = [];
  while (i + 8 <= b.length) {
    const len = b.readUInt32BE(i), t = b.slice(i + 4, i + 8).toString('ascii'), d = b.slice(i + 8, i + 8 + len);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; tipo = d[9]; entrelacado = d[12]; }
    else if (t === 'PLTE') pal = d;
    else if (t === 'tRNS') trns = d;
    else if (t === 'IDAT') idat.push(d);
    else if (t === 'IEND') break;
    i += 12 + len;
  }
  const canais = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[tipo];
  if (!w || !h || !canais || entrelacado || w * h > 26e6 || (tipo === 3 && !pal)) return null;
  const bpp = Math.max(1, (canais * depth) >> 3), linha = Math.ceil(w * canais * depth / 8);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  if (raw.length < (linha + 1) * h) return null;
  const esc = Math.min(1, maxW / w, maxH / h), W = Math.max(1, Math.round(w * esc)), H = Math.max(1, Math.round(h * esc));
  const soma = new Float64Array(W * H * 4), peso = new Float64Array(W * H);
  let ant = Buffer.alloc(linha), cur = Buffer.alloc(linha);
  const maxv = (1 << depth) - 1, a1 = depth === 16 ? 2 : 1;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (linha + 1)], o = y * (linha + 1) + 1;
    for (let x = 0; x < linha; x++) {
      const v = raw[o + x], a = x >= bpp ? cur[x - bpp] : 0, c = x >= bpp ? ant[x - bpp] : 0, u = ant[x];
      let p;
      if (f === 0) p = v; else if (f === 1) p = v + a; else if (f === 2) p = v + u; else if (f === 3) p = v + ((a + u) >> 1);
      else if (f === 4) { const pp = a + u - c, pa = Math.abs(pp - a), pb = Math.abs(pp - u), pc = Math.abs(pp - c); p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? u : c); }
      else return null;
      cur[x] = p & 0xff;
    }
    const ty = Math.min(H - 1, Math.floor(y * H / h));
    for (let x = 0; x < w; x++) {
      let r, g, bl, al = 255;
      if (depth < 8) {
        const bit = x * depth, v = (cur[bit >> 3] >> (8 - depth - (bit & 7))) & maxv;
        if (tipo === 3) { r = pal[v * 3]; g = pal[v * 3 + 1]; bl = pal[v * 3 + 2]; al = trns && v < trns.length ? trns[v] : 255; }
        else { r = g = bl = Math.round(v * 255 / maxv); if (trns && trns.length >= 2 && v === trns.readUInt16BE(0)) al = 0; }
      } else {
        const k = x * canais * a1, s = (n) => cur[k + n * a1];
        if (tipo === 3) { const v = cur[x]; r = pal[v * 3]; g = pal[v * 3 + 1]; bl = pal[v * 3 + 2]; al = trns && v < trns.length ? trns[v] : 255; }
        else if (tipo === 0) { r = g = bl = s(0); if (trns && trns.length >= 2 && depth === 8 && s(0) === trns.readUInt16BE(0)) al = 0; }
        else if (tipo === 4) { r = g = bl = s(0); al = s(1); }
        else if (tipo === 2) { r = s(0); g = s(1); bl = s(2); if (trns && trns.length >= 6 && depth === 8 && r === trns.readUInt16BE(0) && g === trns.readUInt16BE(2) && bl === trns.readUInt16BE(4)) al = 0; }
        else { r = s(0); g = s(1); bl = s(2); al = s(3); }
      }
      const t = ty * W + Math.min(W - 1, Math.floor(x * W / w)), q = t * 4, fa = al / 255;
      soma[q] += r * fa; soma[q + 1] += g * fa; soma[q + 2] += bl * fa; soma[q + 3] += al; peso[t]++;
    }
    const tmp = ant; ant = cur; cur = tmp;
  }
  const out = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = y * W + x, q = t * 4, n = peso[t] || 1, al = soma[q + 3] / n, o = y * (W * 4 + 1) + 1 + x * 4;
      const fa = al > 0 ? 255 / (al * n) : 0;
      out[o] = Math.round(soma[q] * fa); out[o + 1] = Math.round(soma[q + 1] * fa); out[o + 2] = Math.round(soma[q + 2] * fa); out[o + 3] = Math.round(al);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunkPng('IHDR', ihdr),
    chunkPng('IDAT', zlib.deflateSync(out, { level: 9 })), chunkPng('IEND', Buffer.alloc(0))]);
}

async function fazerMiniatura(target) {
  const arq = path.join(LOGOS_DIR, require('crypto').createHash('sha1').update(target).digest('hex').slice(0, 24) + '.png');
  try { return { type: 'image/png', data: fs.readFileSync(arq) }; } catch (e) { /* ainda não tem */ }
  const guardar = (m) => { try { fs.mkdirSync(LOGOS_DIR, { recursive: true }); fs.writeFileSync(arq, m.data); } catch (e) { /* fica só na memória */ } return m; };
  let o = null;
  try { o = await baixarImagem(target, 15000); } catch (e) { /* tenta pelo wsrv.nl */ }
  if (o) {
    let png = null;
    try { png = miniPng(o.data, LOGO_MAX_W, LOGO_MAX_H); } catch (e) { /* PNG estranho */ }
    if (png) return guardar({ type: 'image/png', data: png });
  }
  try {
    const m = await baixarImagem('https://wsrv.nl/?url=' + encodeURIComponent(target) + '&w=' + LOGO_MAX_W + '&h=' + LOGO_MAX_H +
      '&fit=inside&we&output=png', 20000);
    const d = dimensoes(m.data);
    if (d && d[0] <= LOGO_MAX_W && d[1] <= LOGO_MAX_H) return guardar(m);
  } catch (e) { /* wsrv.nl fora do ar ou não aceita o site do logo */ }
  if (!o) throw new Error('logo fora do ar');
  const d = dimensoes(o.data);
  if (d && d[0] <= 400 && d[1] <= 400 && o.data.length <= 150 * 1024) return o;
  throw new Error('logo grande demais');
}
async function logo(res, target) {
  if (!/^https?:\/\//i.test(target || '')) { res.writeHead(400); return res.end(); }
  const chave = 't:' + target;
  let hit = IMGS.get(chave);
  if (!hit) {
    if (Date.now() - (logoFalhou.get(target) || 0) < 3600 * 1000) { res.writeHead(404); return res.end(); }
    let p = logoBuscando.get(target);
    if (!p) { p = fazerMiniatura(target).finally(() => logoBuscando.delete(target)); logoBuscando.set(target, p); }
    try { hit = await p; } catch (e) { logoFalhou.set(target, Date.now()); res.writeHead(404); return res.end(); }
    IMGS.set(chave, hit); imgBytes += hit.data.length;
  }
  res.writeHead(200, { 'Content-Type': hit.type, 'Content-Length': hit.data.length, 'Cache-Control': 'public, max-age=604800' });
  res.end(hit.data);
}

function readBody(req) {
  return new Promise((ok, fail) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c)).on('end', () => ok(Buffer.concat(chunks))).on('error', fail);
  });
}

// ---------- servidor ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.xml': 'text/xml; charset=utf-8', '.png': 'image/png', '.woff': 'font/woff' };

const server = http.createServer(async (req, res) => {
  const cfg = loadConfig();
  const ip = lanIp();
  // Endereço da ponte nos links que voltam para a TV: o mesmo que a TV usou para chegar aqui
  // (serve também no celular, onde não dá para descobrir o próprio IP)
  const host = /^[\w.\-]+(:\d+)?$/.test(req.headers.host || '') ? req.headers.host : '';
  const base = process.env.PONTE_BASE || 'http://' + (host || ip + (cfg.porta === 80 ? '' : ':' + cfg.porta));
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  const alvo = p.startsWith('/live') ? (url.searchParams.get('u') || '').replace(/^https?:\/\/([^/]+)\/(?:live\/)?(?:[^/]+\/[^/]+\/(\d+))?.*$/, '$1 $2') : '';
  if (p !== '/i') log(req.socket.remoteAddress, req.method, p.startsWith('/p') ? '/p (ponte)' : p, alvo,
    req.headers.range ? 'range=' + req.headers.range : '', (req.headers['user-agent'] || '').slice(0, 50));
  try {
    if (p === '/widgetlist.xml') {
      const zip = makeZip(appFiles(cfg));
      const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<rsp stat="ok">\n<list>\n' +
        '<widget id="' + WIDGET_ID + '">\n<title>' + xmlEsc(cfg.nomeApp || 'Minha TV') + '</title>\n' +
        '<compression size="' + zip.length + '" type="zip"/>\n<description>Player de TV ao vivo</description>\n' +
        '<download>' + base + '/Widget/' + WIDGET_ID + '.zip</download>\n</widget>\n</list>\n</rsp>\n';
      res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
      return res.end(xml);
    }
    if (p === '/Widget/' + WIDGET_ID + '.zip') {
      const zip = makeZip(appFiles(cfg));
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': zip.length });
      return res.end(zip);
    }
    if (/^\/(p|live|s|v|f|reg|i|codec|medir|qualidade|canais|guia)(\/|$)/.test(p) && !isLan(req.socket.remoteAddress)) {
      res.writeHead(403); return res.end('só para a rede de casa');
    }
    // Guia: agora e a seguir de cada canal da lista ({ id: { now, next } }); /guia/status = situação das fontes
    if (p === '/guia' || p === '/guia/status') {
      ligarGuia();
      const L = carregarLista();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(p === '/guia' ? GUIA.agora(L.items) : GUIA.status(L.items)));
    }
    // Canais da lista própria (canais.m3u na pasta da ponte), já separados para o app
    if (p === '/canais') {
      const L = carregarLista();
      res.writeHead(L.items.length ? 200 : 404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(L.items.length ? L.json : '{"items":[],"erro":"sem lista"}');
    }
    // Capas e logos (https): a TV de 2013 não abre, a ponte busca e guarda na memória
    if (p === '/i') return url.searchParams.get('t') ? await logo(res, url.searchParams.get('u')) : await image(res, url.searchParams.get('u'));
    if (p === '/codec') {
      const target = url.searchParams.get('u');
      if (!/^https?:\/\//i.test(target || '')) { res.writeHead(400); return res.end('{"ok":false}'); }
      const r = await detectCodec(target, url.searchParams.get('ua'), url.searchParams.get('ref'));
      // ch: id da versão do canal que a TV está abrindo; a primeira fonte que serve dá a qualidade
      const ch = url.searchParams.get('ch');
      if (ch && /^[\w-]{1,40}$/.test(ch) && r.ok && r.codec !== 'h265' && r.h) gravarMedida(ch, { ok: true, codec: r.codec, w: r.w, h: r.h });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(r));
    }
    // Selos de qualidade da lista de canais: { id: altura } de tudo que já foi medido
    if (p === '/qualidade') {
      const out = {};
      for (const id in MEDIDAS) if (medidaValida(MEDIDAS[id]) && MEDIDAS[id].ok && MEDIDAS[id].h) out[id] = MEDIDAS[id].h;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(out));
    }
    // Qualidade das versões de um canal (?ids=a,b,c). Responde na hora com o que já sabe e,
    // com a sessão do Lumen da TV, mede as que faltam em segundo plano.
    if (p === '/medir') {
      const ids = String(url.searchParams.get('ids') || '').split(',').filter((x) => /^[\w-]{1,40}$/.test(x)).slice(0, 12);
      const out = {}, faltam = [];
      for (const id of ids) { if (medidaValida(MEDIDAS[id])) out[id] = MEDIDAS[id]; else faltam.push(id); }
      const auth = req.headers.authorization;
      if (faltam.length) medirDepois(faltam, auth, process.env.LUMEN_API || cfg.servidor || 'http://127.0.0.1:3000');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(out));
    }
    // Episódio em MP4: o app registra o link e recebe um endereço curto (/f/<id>.mp4).
    // Antes confere se a fonte responde, para o app pular logo para a próxima fonte se não.
    if (p === '/reg') {
      const target = url.searchParams.get('u');
      if (!/^https?:\/\//i.test(target || '')) { res.writeHead(400); return res.end('{"ok":false}'); }
      const ua = url.searchParams.get('ua'), ref = url.searchParams.get('ref');
      let status = 0;
      try {
        const h = { 'User-Agent': ua || 'Mozilla/5.0', Range: 'bytes=0-1' };
        if (ref) h.Referer = ref;
        const r = await fetch(target, { headers: h, redirect: 'follow', signal: AbortSignal.timeout(12000) });
        status = r.status;
        try { await r.body?.cancel(); } catch (e) { /* ignora */ }
      } catch (e) { status = 0; }
      const ok = status === 200 || status === 206;
      const id = ok ? shortId({ kind: 'f', url: target, ua, ref }) : null;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok, status, url: ok ? base + '/f/' + id + '.mp4' : null }));
    }
    const short = /^\/([svf])\/([0-9a-f]{16})\.(ts|m3u8|mp4)$/.exec(p);
    if (short) {
      const e = SHORT.get(short[2]);
      if (!e) { res.writeHead(404); return res.end(); }
      e.at = Date.now();
      if (e.kind === 's') return await proxy(req, res, e.url, base, e.ua, e.ref, true, e.fix);
      if (e.kind === 'f') return await proxy(req, res, e.url, base, e.ua, e.ref, false);
      return await livePlaylist(req, res, e.url, base, e.ua, e.ref, e.v);
    }
    if (p === '/p' || p.startsWith('/p/')) {
      const target = url.searchParams.get('u');
      if (!/^https?:\/\//i.test(target || '')) { res.writeHead(400); return res.end('endereço inválido'); }
      return await proxy(req, res, target, base, url.searchParams.get('ua'), url.searchParams.get('ref'), url.searchParams.get('seg') === '1');
    }
    if (p === '/live' || p.startsWith('/live/')) {
      const target = url.searchParams.get('u');
      if (!/^https?:\/\//i.test(target || '')) { res.writeHead(400); return res.end('endereço inválido'); }
      return await livePlaylist(req, res, target, base, url.searchParams.get('ua'), url.searchParams.get('ref'), url.searchParams.get('v'));
    }
    if (p === '/app/js/config.js') {
      res.writeHead(200, { 'Content-Type': MIME['.js'] });
      return res.end(configJs(cfg));
    }
    if (p === '/' || p === '/app') { res.writeHead(302, { Location: '/app/' }); return res.end(); }
    if (p.startsWith('/app/')) {
      const rel = p === '/app/' ? 'index.html' : p.slice(5);
      const file = path.normalize(path.join(APP_DIR, rel));
      if (!file.startsWith(APP_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      return fs.createReadStream(file).pipe(res);
    }
    res.writeHead(404); res.end();
  } catch (e) {
    if (e.name === 'AbortError') return;
    const alvo = (url.searchParams.get('u') || '').replace(/\/\/([^/]+)\/(live\/)?([^/]+)\/([^/]+)\/(\d+)/, '//$1/$2***/***/$5');
    console.error('Erro:', e.message, e.cause ? '(' + (e.cause.code || e.cause.message) + ')' : '', alvo.slice(0, 160));
    if (!res.headersSent) { res.writeHead(502); res.end('erro: ' + e.message); } else res.destroy();
  }
});

function log(...a) { console.log(new Date().toLocaleTimeString('pt-BR'), ...a.map((x) => String(x).replace(/^::ffff:/, ''))); }

const cfg0 = loadConfig();
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error('A porta ' + cfg0.porta + ' já está em uso por outro programa. Feche-o ou mude "porta" no config.json (a instalação na TV exige a porta 80).');
  else console.error(e);
  process.exit(1);
});
server.listen(cfg0.porta, () => {
  const ip = lanIp();
  ligarGuia(); // com uma lista de canais, o guia já começa a ser montado (leva uns minutos na 1ª vez)
  console.log('Servidor da TV ligado.');
  if (ip !== '127.0.0.1') console.log('  IP deste PC para colocar na TV:  ' + ip);
  console.log('  Prévia no navegador:             http://localhost' + (cfg0.porta === 80 ? '' : ':' + cfg0.porta) + '/app/');
  const n = carregarLista().items.length;
  console.log(n ? '  Lista de canais:                 ' + n + ' canais' : '  ATENÇÃO: nenhuma lista .m3u nesta pasta. Coloque a sua lista aqui com o nome canais.m3u.');
  // Pacote para instalar por pendrive: pasta "pendrive\userwidget" (copie a pasta userwidget para o pendrive)
  if (!process.env.PONTE_BASE && !process.env.SO_PONTE) {
    try {
      const dir = path.join(ROOT, 'pendrive', 'userwidget');
      fs.mkdirSync(dir, { recursive: true });
      for (const f of fs.readdirSync(dir)) if (/\.zip$/i.test(f)) fs.unlinkSync(path.join(dir, f));
      fs.writeFileSync(path.join(dir, WIDGET_ID + '.zip'), makeZip(appFiles(loadConfig())));
      console.log('  Para instalar por pendrive:      copie a pasta  pendrive\\userwidget  para o pendrive');
    } catch (e) { console.log('  (não consegui gerar o pacote do pendrive: ' + e.message + ')'); }
  }
  if (!process.env.SO_PONTE) console.log('Deixe esta janela aberta enquanto assiste na TV. Ctrl+C para desligar.');
});

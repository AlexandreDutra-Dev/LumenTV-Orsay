/* Lumen TV: entra com a conta do Lumen e usa a API da TV (/api/tv/v1), a mesma do
   cliente leve da TV Box. Os canais vêm por categoria; o link de cada canal é pedido
   na hora (POST /api/tv/v1/play), com as fontes reserva. */
var Lumen = {
  PAGE: 120,          // máximo por página aceito pelo servidor
  token: null,
  beat: null,

  url: function (path) { return Source.wrap(Source.base() + path); },

  // Modo "lista": os canais vêm da lista própria guardada na ponte (canais.m3u), sem o Lumen.
  // O resto do app (versões, qualidade, favoritos, recentes) funciona igual.
  local: function () { return CONFIG.tipo === 'lista'; },
  lista: null, listaWait: null,
  loadLista: function (cb) {
    var self = this;
    if (this.lista) return cb(null, this.lista);
    if (this.listaWait) { this.listaWait.push(cb); return; }
    this.listaWait = [cb];
    httpGet(Vod.bridge() + '/canais', function (err, txt) {
      var data = null;
      try { data = JSON.parse(txt); } catch (e) {}
      var w = self.listaWait; self.listaWait = null;
      var e = (data && data.items && data.items.length) ? null
        : (err ? 'Não consegui falar com a ponte (' + (CONFIG.proxyBase || 'servidor') + '). Ela está ligada?' : 'A lista de canais está vazia na ponte.');
      if (!e) self.lista = data.items;
      for (var i = 0; i < w.length; i++) w[i](e, self.lista);
    });
  },

  // Chamada à API com a sessão. Se a sessão caiu (401), entra de novo uma vez.
  api: function (method, path, body, cb, retried) {
    var self = this;
    if (this.local()) return cb('Sem o Lumen neste modo.');
    var go = function () {
      var headers = { 'x-lumen-client': 'samsung-orsay/1.0', 'Authorization': 'Bearer ' + self.token };
      if (body) headers['Content-Type'] = 'application/json';
      httpReq(method, self.url(path), headers, body ? JSON.stringify(body) : null, function (err, txt, status, xhr) {
        if (status === 401 && !retried) { self.token = null; Store.set('lumenToken', null); return self.api(method, path, body, cb, true); }
        if (err) return cb(self.message(txt, status, err));
        var data;
        try { data = JSON.parse(txt); } catch (e) { return cb('Resposta inválida do Lumen.'); }
        cb(null, data, xhr);
      });
    };
    if (this.token) go();
    else this.login(function (err) { if (err) cb(err); else go(); });
  },

  message: function (txt, status, err) {
    var m = null;
    try { m = JSON.parse(txt).message; } catch (e) {}
    if (m && typeof m === 'object' && m.join) m = m.join(' ');
    if (status === 0) return 'Não consegui falar com o servidor do Lumen (' + Source.base() + '). Ele está ligado?';
    return m ? String(m) : ('Erro do Lumen (' + err + ')');
  },

  login: function (cb) {
    var self = this;
    if (this.local()) return cb(null);
    this.token = this.token || Store.get('lumenToken', null);
    if (this.token) { this.startBeat(60); return cb(null); }
    var headers = { 'x-lumen-client': 'samsung-orsay/1.0', 'Content-Type': 'application/json' };
    var body = JSON.stringify({ login: CONFIG.usuario, password: CONFIG.senha });
    httpReq('POST', this.url('/api/auth/app/login'), headers, body, function (err, txt, status) {
      if (err) return cb(self.message(txt, status, err));
      var data;
      try { data = JSON.parse(txt); } catch (e) { return cb('Resposta inválida do Lumen.'); }
      self.token = data.token;
      Store.set('lumenToken', data.token);
      self.startBeat(data.heartbeatSeconds || 60);
      cb(null);
    });
  },

  // Sinal de "app aberto" para o painel do Lumen mostrar a TV online
  startBeat: function (seconds) {
    var self = this;
    if (this.beat) return;
    this.beat = setInterval(function () {
      self.api('POST', '/api/auth/heartbeat', {}, function () {});
    }, Math.max(15, seconds) * 1000);
  },

  loadCategories: function (cb) {
    if (this.local()) {
      return this.loadLista(function (err, items) {
        if (err) return cb(err);
        var seen = {}, cats = [];
        for (var i = 0; i < items.length; i++) {
          var g = items[i].category;
          if (!seen[g]) { seen[g] = true; cats.push({ id: 'c:' + g, name: g, lumenCat: g, channels: null }); }
        }
        cb(null, cats);
      });
    }
    this.api('GET', '/api/tv/v1/sections', null, function (err, data) {
      if (err) return cb(err);
      var list = data.channels || [], cats = [];
      for (var i = 0; i < list.length; i++) {
        if (list[i].count > 0) cats.push({ id: 'c:' + list[i].name, name: list[i].name, lumenCat: list[i].name, channels: null });
      }
      if (!cats.length) return cb('O Lumen não tem canais cadastrados.');
      cb(null, cats);
    });
  },

  // Busca as páginas da categoria até completar
  loadChannels: function (cat, cb) {
    var self = this, all = [];
    if (this.local()) {
      return this.loadLista(function (err, items) {
        if (err) return cb(err);
        for (var i = 0; i < items.length; i++) if (items[i].category === cat.lumenCat) all.push(items[i]);
        cat.channels = Lumen.collapse(all);
        cb(null, cat.channels);
      });
    }
    var page = function (offset) {
      var q = '/api/tv/v1/channels?category=' + encodeURIComponent(cat.lumenCat) + '&offset=' + offset + '&limit=' + self.PAGE;
      self.api('GET', q, null, function (err, data) {
        if (err) return cb(err);
        var items = data.items || [];
        for (var i = 0; i < items.length; i++) all.push(items[i]);
        if (items.length && all.length < data.total) return page(all.length);
        cat.channels = Lumen.collapse(all);
        cb(null, cat.channels);
      });
    };
    page(0);
  },

  chan: function (c, num) {
    return { id: 'l' + c.id, lid: c.id, num: num, name: c.name, logo: c.logo };
  },

  // ---------- versões do mesmo canal (ESPN 2, ESPN 2 HD, ESPN 2 FHD, ESPN 2 FHD H.265...) ----------
  // Na lista aparece uma entrada só; ao abrir, o app tenta da melhor qualidade para a pior e
  // guarda a versão que funcionou para abrir direto nela da próxima vez.
  ACC: { 'Á': 'A', 'À': 'A', 'Â': 'A', 'Ã': 'A', 'Ä': 'A', 'É': 'E', 'È': 'E', 'Ê': 'E', 'Í': 'I', 'Ó': 'O', 'Ô': 'O', 'Õ': 'O', 'Ö': 'O', 'Ú': 'U', 'Ü': 'U', 'Ç': 'C' },

  // Nome sem a marca de qualidade: "ESPN 2 FHD H.265" -> "ESPN 2", "CNN Brasil (1080p)" -> "CNN Brasil",
  // "RTP 1 (720p) [Not 24/7]" -> "RTP 1". Outros parênteses ficam: "TV Brusque (SC)".
  label: function (name) {
    var s = String(name || '').replace(/[¹²³⁰-⁹*]+/g, ' ')
      .replace(/\(\s*\d{3,4}\s*[pPiI]\s*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ').replace(/ˢᴰ|ᴴᴰ/g, ' ')
      .replace(/\s+-\s+FONTE\s*\d+\s*$/i, '')
      .replace(/(^|\s)(FULL\s*HD|FHD|HD|SD|UHD|4K|H\.?26[45]|HEVC)(?=\s|$)/gi, ' ')
      .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    return s || String(name || '');
  },

  // Chave do grupo: sem acentos e com os erros de digitação conhecidos da lista corrigidos
  key: function (name) {
    var s = this.label(name).toUpperCase(), o = '';
    for (var i = 0; i < s.length; i++) o += this.ACC[s.charAt(i)] || s.charAt(i);
    return o.replace(/NETWOORK/g, 'NETWORK').replace(/HEALT\b/g, 'HEALTH')
      .replace(/[^A-Z0-9+&!]+/g, ' ').replace(/^\s+|\s+$/g, '');
  },

  // Qualidade pelo nome (palpite, até a ponte medir de verdade)
  rank: function (name) {
    var n = String(name || '').replace(/[¹²³⁰-⁹*]+/g, ' '), p = /\(\s*(\d{3,4})\s*[pi]\s*\)/i.exec(n);
    if (p) return Math.min(+p[1], 1080);   // "(720p)" na lista do Lista IPTV
    if (/ᴴᴰ/.test(n)) return 720;
    if (/ˢᴰ/.test(n)) return 360;
    if (/(^|\s)(FHD|FULL\s*HD|UHD|4K)(\s|$)/i.test(n)) return 1080;
    if (/(^|\s)HD(\s|$)/i.test(n)) return 720;
    if (/(^|\s)SD(\s|$)/i.test(n)) return 360;
    return 480;
  },

  // Lista do Lumen -> canais do app, juntando as versões do mesmo canal
  collapse: function (items) {
    var out = [], seen = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i], k = this.key(it.name);
      if (seen[k] !== undefined) { if (!out[seen[k]].logo && it.logo) out[seen[k]].logo = it.logo; continue; }
      seen[k] = out.length;
      var c = this.chan(it, out.length + 1);
      c.name = this.label(it.name);
      out.push(c);
    }
    return out;
  },

  // Guia (EPG): agora e a seguir de todos os canais (/api/epg/now, ~85 KB), guardado 10 min.
  // Volta { now, next } do canal: primeiro a versão que está tocando, depois as outras versões
  // do mesmo canal (o guia às vezes só está ligado a uma delas). null = canal sem guia.
  epg: null, epgAt: 0, epgBusy: false, epgWait: [],
  guia: function (ch, lid, cb) {
    var self = this, now = new Date().getTime();
    var pick = function () {
      var ids = [lid, ch.lid], g = (self.groups && self.groups[self.key(ch.name)]) || [], i;
      for (i = 0; i < g.length; i++) ids.push(g[i].id);
      for (i = 0; i < ids.length; i++) {
        var e = ids[i] && self.epg && self.epg[ids[i]];
        if (e && e.now) return cb(e);
      }
      cb(null);
    };
    var velho = !this.epg || now - this.epgAt > 10 * 60 * 1000;
    // Se o programa guardado já acabou, busca de novo (no máx. 1x por minuto)
    if (!velho && this.epg) {
      var e0 = this.epg[lid] || this.epg[ch.lid];
      if (e0 && e0.now && this.when(e0.now.stop) < now && (!e0.next || this.when(e0.next.stop) < now) && now - this.epgAt > 60000) velho = true;
    }
    if (!velho) return pick();
    this.epgWait.push(pick);
    if (this.epgBusy) return;
    this.epgBusy = true;
    var fim = function (err, data) {
      self.epgBusy = false;
      if (!err && data) { self.epg = data; self.epgAt = new Date().getTime(); }
      var w = self.epgWait; self.epgWait = [];
      for (var j = 0; j < w.length; j++) w[j]();
    };
    // Lista própria: o guia vem da ponte (mesmas fontes do Lumen, montado por ela mesma)
    if (this.local()) {
      return httpGet(Vod.bridge() + '/guia', function (err, txt) {
        var d = null;
        try { d = JSON.parse(txt); } catch (e) {}
        // Guia ainda vazio (ponte acabou de ligar): tenta de novo em 1 min, não em 10
        if (d) for (var k in d) if (d.hasOwnProperty(k)) return fim(null, d);
        if (d) self.epgAt = new Date().getTime() - 9 * 60 * 1000;
        fim(err || 'vazio', d ? (self.epg || {}) : null);
      });
    }
    this.api('GET', '/api/epg/now', null, fim);
  },

  // Horário ISO do servidor ("2026-12-10T02:30:00.000Z") em ms, sem depender do Date.parse da TV
  when: function (iso) {
    var m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?/.exec(String(iso || ''));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) : 0;
  },

  // Todas as versões do canal (de todas as categorias), na ordem da lista do Lumen
  ensureGroups: function (idx) {
    if (this.groups || !idx) return;
    this.groups = {};
    for (var id in idx) {
      if (!idx.hasOwnProperty(id)) continue;
      var k = this.key(idx[id].name);
      (this.groups[k] = this.groups[k] || []).push(idx[id]);
    }
  },

  // Selo de qualidade: a melhor altura já medida pela ponte entre as versões do canal (0 = sem medida)
  medidas: null, medidasAt: 0, medidasVer: 0,
  loadQuality: function (cb) {
    var self = this, now = new Date().getTime();
    var fim = function () { if (cb) cb(); };
    if ((this.medidas && now - this.medidasAt < 5 * 60 * 1000) || (Platform.isTV && !Vod.bridge())) return fim();
    this.medidasAt = now;
    this.allChannels(function (idx) {
      self.ensureGroups(idx);
      httpGet(Vod.bridge() + '/qualidade', function (err, txt) {
        try { self.medidas = JSON.parse(txt); self.medidasVer++; } catch (e) {}
        fim();
      });
    });
  },
  quality: function (ch) {
    if (!this.medidas || !ch || !ch.name) return 0;
    var g = (this.groups && this.groups[this.key(ch.name)]) || [], best = this.medidas[ch.lid] || 0;
    for (var i = 0; i < g.length; i++) if ((this.medidas[g[i].id] || 0) > best) best = this.medidas[g[i].id];
    return best;
  },

  versions: function (ch, cb) {
    var self = this;
    this.allChannels(function (idx) {
      self.ensureGroups(idx);
      var list = (self.groups[self.key(ch.name)] || []).slice();
      var has = false;
      for (var i = 0; i < list.length; i++) if (list[i].id === ch.lid) has = true;
      if (!has) list.unshift({ id: ch.lid, name: ch.name, logo: ch.logo });
      cb(list);
    });
  },

  // Ordem de tentativa: melhor qualidade primeiro (medida pela ponte; sem medida, pelo nome).
  // A versão que funcionou da última vez vai na frente, a não ser que a ponte já saiba de
  // uma melhor que ainda não falhou nesta TV.
  order: function (key, list, med) {
    var pref = Store.get('verPref', {})[key], bad = Store.get('verBad', {}), now = new Date().getTime();
    var score = function (m) {
      var d = med[m.id], s;
      if (d) s = d.ok ? (d.h || Lumen.rank(m.name)) : (d.codec === 'h265' ? -2000 : -1000);
      else s = Lumen.rank(m.name) - 1;
      if (bad[m.id] && now - bad[m.id] < 6 * 3600 * 1000) s -= 5000;
      return s;
    };
    for (var i = 0; i < list.length; i++) { list[i].__s = score(list[i]); list[i].__i = i; }
    list.sort(function (a, b) { return (b.__s - a.__s) || (a.__i - b.__i); });
    for (var j = 0; j < list.length; j++) {
      if (list[j].id !== pref || list[j].__s < 0) continue;
      // Vai na frente de todas, menos das que a ponte já mediu com qualidade maior
      var p = list.splice(j, 1)[0], at = 0;
      while (at < list.length && med[list[at].id] && med[list[at].id].ok && list[at].__s > p.__s) at++;
      list.splice(at, 0, p);
      break;
    }
    return list;
  },

  // Guarda a versão que abriu (ou a que falhou) para a próxima vez
  versionOk: function (key, lid) {
    var p = Store.get('verPref', {}); p[key] = lid; Store.set('verPref', p);
    var b = Store.get('verBad', {}); if (b[lid]) { delete b[lid]; Store.set('verBad', b); }
  },
  versionBad: function (key, lid) {
    var b = Store.get('verBad', {}), now = new Date().getTime();
    for (var k in b) if (b.hasOwnProperty(k) && now - b[k] > 6 * 3600 * 1000) delete b[k];
    b[lid] = now; Store.set('verBad', b);
    var p = Store.get('verPref', {}); if (p[key] === lid) { delete p[key]; Store.set('verPref', p); }
  },

  // Canal -> lista de "versões a tentar" (o link de cada uma é pedido só na hora de tentar)
  resolve: function (ch, cb) {
    var self = this, key = this.key(ch.name);
    this.versions(ch, function (list) {
      var ids = [];
      for (var i = 0; i < list.length && i < 12; i++) ids.push(list[i].id);
      var done = false;
      var go = function (med) {
        if (done) return; done = true;
        var ord = self.order(key, list, med || {}), out = [];
        for (var j = 0; j < ord.length; j++) out.push({ ver: ord[j], key: key, med: (med || {})[ord[j].id] || null, total: ord.length });
        cb(null, out);
      };
      if (list.length < 2 || !Vod.bridge() && Platform.isTV) return go({});
      // Lista própria: a ponte mede direto os links (o que ela ainda não sabe, mede em segundo plano)
      // A ponte responde na hora com o que já mediu (e mede o resto em segundo plano)
      setTimeout(function () { go({}); }, 4000);
      httpReq('GET', Vod.bridge() + '/medir?ids=' + ids.join(','), self.local() ? {} : { 'Authorization': 'Bearer ' + self.token }, null, function (err, txt) {
        var med = null;
        try { med = JSON.parse(txt); } catch (e) {}
        go(med || {});
      });
    });
  },

  // Todos os canais (para mostrar nome e logo dos "Canais recentes" da conta)
  allChannels: function (cb) {
    var self = this;
    if (this.index) return cb(this.index);
    if (this.indexWait) { this.indexWait.push(cb); return; }
    this.indexWait = [cb];
    var idx = {}, count = 0;
    if (this.local()) {
      return this.loadLista(function (err, items) {
        for (var i = 0; !err && i < items.length; i++) idx[items[i].id] = items[i];
        self.index = idx;
        var w = self.indexWait; self.indexWait = null;
        for (var j = 0; j < w.length; j++) w[j](idx);
      });
    }
    var done = function () {
      self.index = idx;
      var w = self.indexWait; self.indexWait = null;
      for (var i = 0; i < w.length; i++) w[i](idx);
    };
    var page = function (offset) {
      self.api('GET', '/api/tv/v1/channels?offset=' + offset + '&limit=' + self.PAGE, null, function (err, data) {
        if (err) return done();
        var items = data.items || [];
        for (var i = 0; i < items.length; i++) { idx[items[i].id] = items[i]; count++; }
        if (items.length && count < data.total) return page(count);
        done();
      });
    };
    page(0);
  },

  play: function (ch, cb) {
    if (this.local()) {
      var self = this;
      return this.allChannels(function (idx) {
        var it = idx && idx[ch.lid];
        if (!it || !it.url) return cb('Canal não está mais na lista.');
        var url = self.liveHls(it.url);
        var lk = Source.link(url, Source.isHls(url), it.ua, it.ref);
        lk.lid = ch.lid;
        cb(null, [lk]);
      });
    }
    this.api('POST', '/api/tv/v1/play', { id: ch.lid }, function (err, info) {
      if (err) return cb(err);
      var raw = [info].concat(info.backups || []), links = [];
      for (var i = 0; i < raw.length; i++) {
        var l = raw[i];
        if (!l || !l.url || l.streamType === 'embed') continue; // player de site: não roda na TV
        var url = Lumen.liveHls(l.url);
        var lk = Source.link(url, l.streamType === 'hls' || Source.isHls(url), l.userAgent, l.referrer);
        lk.lid = ch.lid;
        links.push(lk);
      }
      if (!links.length) return cb('Este canal só abre no app web.');
      cb(null, links);
    });
  },

  // Canal ao vivo em .ts vira .m3u8 (toca contínuo), igual ao cliente da TV Box
  liveHls: function (url) {
    var m = /^(https?:\/\/[^\/?#]+\/(?:live\/)?[^\/?#]+\/[^\/?#]+\/\d+)\.ts$/i.exec(url);
    return m ? m[1] + '.m3u8' : url;
  }
};

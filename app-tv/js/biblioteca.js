/* Biblioteca da conta do Lumen (/api/sync): as MESMAS chaves e formatos do app web e do app
   da TV Box. Onde parou cada episódio (movieProgress), o último episódio de cada série
   (seriesProgress), o que já foi assistido (watched) e os canais vistos (history).
   Ver no celular e continuar na TV (e o contrário) funciona porque todos gravam aqui. */
var Biblioteca = {
  MIN: 60,          // menos de 1 min não conta como "começou"
  FIM: 0.92,        // a partir de 92% conta como assistido
  MAXP: 60, MAXW: 5000, MAXH: 30,
  dados: {}, at: {}, offset: 0, loaded: false,

  // Hora do servidor (o relógio da TV de 2013 pode estar errado; "o mais recente vence")
  now: function () { return new Date().getTime() + this.offset; },

  carregar: function (cb) {
    var self = this;
    if (CONFIG.tipo !== 'lumen') {
      // Sem o Lumen: o histórico (canais recentes) fica guardado só na TV
      var loc = Store.get('lib', null);
      if (loc && loc.d) { this.dados = loc.d; this.at = loc.a || {}; }
      this.loaded = true;
      if (cb) cb(); return;
    }
    Lumen.api('GET', '/api/sync', null, function (err, snap, xhr) {
      if (!err && snap) {
        self.dados = {}; self.at = {};
        for (var k in snap) {
          if (snap.hasOwnProperty(k) && snap[k] && typeof snap[k] === 'object' && snap[k].hasOwnProperty('value')) {
            self.dados[k] = snap[k].value; self.at[k] = snap[k].updatedAt || 0;
          }
        }
        try { var d = Date.parse(xhr.getResponseHeader('Date')); if (d) self.offset = d - new Date().getTime(); } catch (e) {}
        self.loaded = true;
        Store.set('lib', { d: self.dados, a: self.at });
      } else if (!self.loaded) {
        var c = Store.get('lib', null);
        if (c) { self.dados = c.d || {}; self.at = c.a || {}; }
      }
      if (cb) cb();
    });
  },

  isObj: function (v) { return v && Object.prototype.toString.call(v) === '[object Object]'; },
  obj: function (k) { return this.isObj(this.dados[k]) ? this.dados[k] : {}; },
  arr: function (k) { var v = this.dados[k]; return (v && v.length !== undefined && typeof v !== 'string') ? v : []; },
  copia: function (k, vazio) {
    var v = this.dados[k];
    return v === undefined ? vazio : JSON.parse(JSON.stringify(v));
  },

  // fn(valorAtual) -> valor novo (ou null = nada a mudar). Se outro aparelho gravou depois,
  // pega o dele e aplica a mudança de novo, para não apagar o que foi feito lá.
  gravar: function (key, vazio, fn, retried) {
    var self = this, value = fn(this.copia(key, vazio));
    if (value === null) return;
    var at = Math.max(this.now(), (this.at[key] || 0) + 1);
    this.dados[key] = value; this.at[key] = at;
    Store.set('lib', { d: this.dados, a: this.at });
    if (!Platform.isTV || CONFIG.tipo !== 'lumen') return; // prévia no PC / sem o Lumen: fica só na TV
    Lumen.api('PUT', '/api/sync/' + key, { value: value, updatedAt: at }, function (err, res) {
      if (err || !res || !res.updatedAt || res.updatedAt === at || retried) return;
      self.dados[key] = res.value; self.at[key] = res.updatedAt;
      self.gravar(key, vazio, fn, true);
    });
  },

  // ---------- episódios e filmes ----------
  posicao: function (id) {
    var e = this.obj('movieProgress')[id];
    return (e && e.position >= this.MIN) ? Math.floor(e.position) : 0;
  },

  fracao: function (id) {
    var e = this.obj('movieProgress')[id];
    if (this.assistido(id) && !e) return 1;
    return (e && e.duration > 0) ? Math.min(1, e.position / e.duration) : 0;
  },

  assistido: function (id) { return this.obj('watched').hasOwnProperty(id); },

  salvarProgresso: function (id, pos, dur) {
    var self = this;
    if (!(dur > 0) || pos < this.MIN) return;
    var fim = pos >= dur * this.FIM;
    this.gravar('movieProgress', {}, function (cur) {
      var outros = [];
      for (var k in cur) if (cur.hasOwnProperty(k) && k !== id && self.isObj(cur[k])) outros.push([k, cur[k]]);
      outros.sort(function (a, b) { return (b[1].updatedAt || 0) - (a[1].updatedAt || 0); });
      var novo = {};
      if (fim) { if (!cur.hasOwnProperty(id)) return null; }
      else {
        var antes = cur[id] || {};
        var e = { position: pos, duration: dur, updatedAt: self.now() };
        if (antes.source !== undefined) e.source = antes.source; // fonte escolhida no app web
        novo[id] = e;
      }
      for (var i = 0; i < outros.length && i < self.MAXP - 1; i++) novo[outros[i][0]] = outros[i][1];
      return novo;
    });
    if (fim) this.marcarAssistido(id);
  },

  marcarAssistido: function (id) {
    var self = this;
    this.gravar('watched', {}, function (cur) {
      if (cur.hasOwnProperty(id)) return null;
      var novo = {}, n = 1;
      novo[id] = self.now();
      for (var k in cur) { if (!cur.hasOwnProperty(k) || n >= self.MAXW) continue; novo[k] = cur[k]; n++; }
      return novo;
    });
  },

  // ---------- séries ----------
  serie: function (sid) {
    var e = this.obj('seriesProgress')[sid];
    return this.isObj(e) ? e : null;
  },

  salvarSerie: function (sid, ep) {
    var self = this;
    this.gravar('seriesProgress', {}, function (cur) {
      var s = self.isObj(cur[sid]) ? cur[sid] : null;
      if (s && s.episodeId === ep.epId) return null;
      var e = { episodeId: ep.epId, season: ep.season, episode: ep.episode, updatedAt: self.now() };
      if (s && s.preferredSource !== undefined) e.preferredSource = s.preferredSource;
      if (s && s.preferredLanguage) e.preferredLanguage = s.preferredLanguage;
      cur[sid] = e;
      return cur;
    });
  },

  // IDs de filmes/séries para "Continuar assistindo", mais recentes primeiro
  continuar: function () {
    var itens = [], seen = {}, out = [], k;
    var f = this.obj('movieProgress'), s = this.obj('seriesProgress');
    for (k in f) if (f.hasOwnProperty(k)) itens.push([k, (f[k] && f[k].updatedAt) || 0]);
    for (k in s) if (s.hasOwnProperty(k)) itens.push([k, (s[k] && s[k].updatedAt) || 0]);
    itens.sort(function (a, b) { return b[1] - a[1]; });
    for (var i = 0; i < itens.length && out.length < 40; i++) {
      if (seen[itens[i][0]] || !/^[a-f0-9-]+$/.test(itens[i][0])) continue;
      seen[itens[i][0]] = true; out.push(itens[i][0]);
    }
    return out;
  },

  // ---------- canais ----------
  canalAssistido: function (lid) {
    var self = this;
    this.gravar('history', [], function (cur) {
      if (cur[0] && cur[0].id === lid) return null;
      var novo = [{ id: lid, watchedAt: self.now() }];
      for (var i = 0; i < cur.length && novo.length < self.MAXH; i++) if (cur[i] && cur[i].id !== lid) novo.push(cur[i]);
      return novo;
    });
  },

  historico: function () {
    var a = this.arr('history'), out = [];
    for (var i = 0; i < a.length; i++) if (a[i] && a[i].id) out.push(a[i].id);
    return out;
  }
};

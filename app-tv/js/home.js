/* Início no estilo do Lumen: destaque "Escolhido para você" no topo (troca a cada 10 s) e, embaixo,
   as fileiras: Continuar assistindo (da conta do Lumen), canais recentes, canais favoritos e as
   listas de animes. ◄► anda na fileira (no destaque: Assistir/Detalhes), ▲▼ troca de fileira. */
var Home = {
  ORDER: ['hero', 'cont', 'rec', 'fav', 'a:rating', 'a:new'],
  map: {}, rows: [], ri: 0, token: 0,
  heroCache: {}, hi: 0, hb: 0, heroTimer: null,

  show: function () {
    UI.footer('OK abrir &nbsp;·&nbsp; <span class="red">●</span> favoritar canal &nbsp;·&nbsp; ▲ menu');
    this.favs();
    this.render();
    this.load();
    this.startHero();
    var self = this;
    Lumen.loadQuality(function () { if (App.scr === self && App.mode === 'menu') self.render(); });
  },

  load: function () {
    var self = this, token = ++this.token;
    this.moved = false; this.ri = 0;
    Biblioteca.carregar(function () {
      if (token !== self.token) return;
      if (App.ANIMES) self.continuar(token);
      self.recentes(token);
    });
    if (!this.listas && App.ANIMES) {
      this.listas = true;
      var lists = [{ sort: 'rating', name: 'Animes mais bem avaliados' }, { sort: 'new', name: 'Animes com novidades' }];
      for (var i = 0; i < lists.length; i++) (function (l) {
        Lumen.api('GET', '/api/tv/v1/series?category=Animes&sort=' + l.sort + '&limit=24', null, function (err, data) {
          if (err || !data) { if (l.sort === 'rating') self.listas = false; return; }
          var items = [];
          for (var j = 0; j < (data.items || []).length; j++) items.push(UI.title(data.items[j]));
          self.set('a:' + l.sort, { title: l.name, items: items });
          if (l.sort === 'rating') self.setHero(items);
        });
      })(lists[i]);
    }
  },

  // ---------- destaque ----------
  // Os 8 animes mais bem avaliados; sinopse e imagem de fundo vêm da página de cada um
  setHero: function (items) {
    var h = [];
    for (var i = 0; i < items.length && h.length < 8; i++) if (!items[i].off) h.push(items[i]);
    if (!h.length) return;
    this.hi = 0;
    this.set('hero', { title: '', items: h, hero: true });
    this.heroDetail(0);
  },

  heroDetail: function (i) {
    var self = this, row = this.map.hero;
    if (!row || !row.items[i]) return;
    var it = row.items[i];
    if (this.heroCache[it.id]) return;
    this.heroCache[it.id] = { loading: true };
    Lumen.api('GET', '/api/tv/v1/series/' + encodeURIComponent(it.id), null, function (err, d) {
      self.heroCache[it.id] = err ? { failed: true } : d;
      if (!err && App.scr === self && App.mode === 'menu' && self.heroItem() === it) self.render();
    });
  },

  heroItem: function () { var r = this.map.hero; return r ? r.items[this.hi % r.items.length] : null; },

  startHero: function () {
    var self = this;
    clearInterval(this.heroTimer);
    this.heroTimer = setInterval(function () {
      var r = self.map.hero;
      if (!r || App.scr !== self || App.mode !== 'menu' || self.rows[self.ri] !== r) return; // só com o destaque na tela
      self.hi = (self.hi + 1) % r.items.length;
      self.heroDetail(self.hi);
      self.heroDetail((self.hi + 1) % r.items.length); // já busca o próximo
      self.render();
    }, 10000);
  },

  renderHero: function (focused) {
    var it = this.heroItem(), d = this.heroCache[it.id] || {}, r = this.map.hero;
    UI.fundo(d.background || null);
    var meta = [];
    if (d.year || it.sub) meta.push(esc(d.year || it.sub));
    if (d.rating) meta.push('<span class="nota">★ ' + (Math.round(d.rating * 10) / 10) + '</span>');
    if (d.genres && d.genres.length) meta.push(esc(d.genres.slice(0, 3).join(', ')));
    if (d.seasons && d.seasons.length) {
      var n = 0;
      for (var s = 0; s < d.seasons.length; s++) if (d.seasons[s].number > 0) n++;
      if (n) meta.push(n + (n === 1 ? ' temporada' : ' temporadas'));
    }
    var h = '<div id="hero"><div class="badge">ESCOLHIDO PARA VOCÊ</div><div class="tit">' + esc(d.title || it.title) + '</div>' +
      '<div class="meta">' + meta.join(' &nbsp;·&nbsp; ') + '</div>' +
      '<div class="sin">' + esc(d.description || (d.loading ? '' : '')) + '</div><div class="btns">' +
      '<span class="btn pri' + (focused && this.hb === 0 ? ' cur' : '') + '">▶ Assistir</span>' +
      '<span class="btn' + (focused && this.hb === 1 ? ' cur' : '') + '">Detalhes</span></div><div class="dots">';
    for (var i = 0; i < r.items.length; i++) h += '<i' + (i === this.hi % r.items.length ? ' class="on"' : '') + '></i>';
    return h + '</div></div>';
  },

  // ---------- fileiras ----------
  continuar: function (token) {
    var self = this, ids = Biblioteca.continuar();
    if (!ids.length) return this.set('cont', null);
    Lumen.api('GET', '/api/tv/v1/titles?ids=' + ids.slice(0, 60).join(','), null, function (err, list) {
      if (token !== self.token || err || !list) return;
      var items = [];
      for (var i = 0; i < list.length; i++) {
        var t = list[i], sp = t.kind === 'series' ? Biblioteca.serie(t.id) : null;
        var sub = sp ? (sp.season ? 'T' + sp.season + ' · ' : 'Especial · ') + 'Ep ' + sp.episode : (t.year ? String(t.year) : '');
        items.push(UI.title(t, sub, Biblioteca.fracao(sp ? sp.episodeId : t.id)));
      }
      self.set('cont', items.length ? { title: 'Continuar assistindo', items: items } : null);
    });
  },

  recentes: function (token) {
    var self = this, ids = Biblioteca.historico();
    if (!ids.length) return this.set('rec', null);
    Lumen.allChannels(function (idx) {
      if (token !== self.token || !idx) return;
      var raw = [], items = [];
      for (var i = 0; i < ids.length; i++) if (idx[ids[i]]) raw.push(idx[ids[i]]);
      raw = Lumen.collapse(raw); // versões do mesmo canal viram uma entrada só
      for (i = 0; i < raw.length && items.length < 20; i++) items.push(UI.chan(raw[i]));
      self.set('rec', items.length ? { title: 'Canais recentes', items: items, wide: true } : null);
    });
  },

  favs: function () {
    var f = Store.get('favs', []), items = [];
    for (var i = 0; i < f.length; i++) items.push(UI.chan(f[i]));
    this.set('fav', items.length ? { title: 'Canais favoritos', items: items, wide: true } : null, true);
  },

  // Troca uma fileira mantendo o foco onde estava
  set: function (key, row, quiet) {
    var focusKey = this.rows[this.ri] ? this.rows[this.ri].key : null;
    var old = this.map[key];
    if (row) { row.key = key; row.ci = old ? Math.min(old.ci, row.items.length - 1) : 0; row.cs = old ? old.cs : 0; }
    this.map[key] = row;
    this.rows = [];
    for (var i = 0; i < this.ORDER.length; i++) if (this.map[this.ORDER[i]]) this.rows.push(this.map[this.ORDER[i]]);
    this.ri = 0;
    if (this.moved) for (var j = 0; j < this.rows.length; j++) if (this.rows[j].key === focusKey) this.ri = j;
    if (!quiet && App.scr === this) this.render();
  },

  rowHtml: function (r, cur) {
    var n = r.wide ? 6 : 8;
    r.cs = UI.scroll(r.ci, r.cs, n);
    var count = r.items.length > n ? '<span class="n">' + (r.ci + 1) + ' de ' + r.items.length + '</span>' : '';
    return '<div class="hrow' + (r.wide ? ' wide' : '') + '"><div class="htit">' + esc(r.title) + count + '</div><div class="strip">' +
      UI.strip(r.items, cur ? r.ci : -1, r.cs, n, r.wide) + '</div></div>';
  },

  render: function () {
    if (App.scr !== this) return;
    var h = '', focused = App.inScreen(), first = this.rows[this.ri];
    if (!this.rows.length) { UI.fundo(null); UI.tela().innerHTML = '<div id="home"><div class="empty">Carregando...</div></div>'; return; }
    if (first && first.hero) {
      // No topo: destaque + a primeira fileira logo abaixo
      h = this.renderHero(focused);
      var next = this.rows[this.ri + 1];
      UI.tela().innerHTML = h + '<div id="home" class="comHero">' + (next ? this.rowHtml(next, false) : '') + '</div>';
      return;
    }
    UI.fundo(null);
    for (var i = this.ri; i < this.rows.length && i < this.ri + 2; i++) h += this.rowHtml(this.rows[i], i === this.ri && focused);
    UI.tela().innerHTML = '<div id="home">' + h + '</div>';
  },

  onKey: function (k) {
    var K = Platform.K, r = this.rows[this.ri];
    if (!r) return k === K.UP ? 'top' : (k === K.RETURN ? 'back' : true);
    if (r.hero) {
      if (k === K.LEFT) this.hb = 0;
      else if (k === K.RIGHT) this.hb = 1;
      else if (k === K.ENTER) { Detalhe.open(this.heroItem(), this, this.hb === 0); return true; }
    } else if (k === K.LEFT) r.ci = Math.max(0, r.ci - 1);
    else if (k === K.RIGHT) r.ci = Math.min(r.items.length - 1, r.ci + 1);
    if (k === K.UP) { if (this.ri === 0) return 'top'; this.ri--; this.moved = true; }
    else if (k === K.DOWN) this.moved = true, this.ri = Math.min(this.rows.length - 1, this.ri + 1);
    else if (k === K.ENTER) {
      var it = r.items[r.ci];
      if (it.t === 'title') { Detalhe.open(it, this); return true; }
      var list = [];
      for (var i = 0; i < r.items.length; i++) list.push(r.items[i].ch);
      App.play(list, r.ci);
      return true;
    } else if (k === K.RED) {
      if (!r.hero && r.items[r.ci].t === 'chan') { App.toggleFav(r.items[r.ci].ch); this.favs(); }
    } else if (k === K.RETURN) return 'back';
    this.render();
    return true;
  }
};

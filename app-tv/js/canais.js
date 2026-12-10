/* Canais: categorias à esquerda, canais (com logo) à direita. É também a tela que aparece por
   cima do vídeo quando se aperta OK/VOLTAR num canal. */
var ROWS = 11;
var FAV_ID = '__fav';
var REC_ID = '__rec';

var Canais = {
  cats: null,
  ci: 0, ct: 0, hi: 0, ht: 0, focus: 'cats', loadToken: 0,

  show: function () {
    UI.footer('OK assistir &nbsp;·&nbsp; <span class="red">●</span> favoritar &nbsp;·&nbsp; CH+/CH− página &nbsp;·&nbsp; números: canal');
    UI.tela().innerHTML = '<div id="cats"></div><div id="chans"></div>';
    var self = this;
    if (CONFIG.tipo === 'lumen' || CONFIG.tipo === 'lista') Lumen.loadQuality(function () { if (App.scr === self) self.render(); });
    if (this.cats) { this.selectCat(this.ci, null, true); return; }
    document.getElementById('chans').innerHTML = '<div class="empty">Carregando categorias...</div>';
    Source.loadCategories(function (err, cats) {
      if (err) { if (App.scr === self) document.getElementById('chans').innerHTML = '<div class="empty">' + esc(err) + '</div>'; return; }
      self.cats = [{ id: FAV_ID, name: '★ Favoritos', channels: null }, { id: REC_ID, name: 'Recentes', channels: null }].concat(cats);
      if (App.scr !== self) return;
      // Abre nos favoritos; sem favoritos, nos recentes; sem nada, na primeira categoria
      Biblioteca.carregar(function () {
        if (App.scr !== self) return;
        self.selectCat(Store.get('favs', []).length ? 0 : (Biblioteca.historico().length ? 1 : 2));
      });
    });
  },

  selectCat: function (i, after, keep) {
    if (!this.cats || i < 0 || i >= this.cats.length) return;
    if (!keep) { this.hi = 0; this.ht = 0; }
    this.ci = i;
    if (this.ci < this.ct) this.ct = this.ci;
    if (this.ci >= this.ct + ROWS) this.ct = this.ci - ROWS + 1;
    var cat = this.cats[i], token = ++this.loadToken;
    if (cat.id === FAV_ID) cat.channels = Store.get('favs', []);
    if (cat.id === REC_ID) cat.channels = null; // sempre refeita (muda a cada canal assistido)
    this.render();
    if (cat.id === REC_ID) {
      var ids = Biblioteca.historico();
      if (!ids.length) { cat.channels = []; this.render(); if (after) after([]); return; }
      Lumen.allChannels(function (idx) {
        if (token !== Canais.loadToken) return;
        var raw = [];
        for (var r = 0; r < ids.length; r++) if (idx && idx[ids[r]]) raw.push(idx[ids[r]]);
        cat.channels = Lumen.collapse(raw); // versões do mesmo canal viram uma entrada só
        if (App.scr === Canais) Canais.render();
        if (after) after(cat.channels);
      });
      return;
    }
    if (cat.channels) { if (after) after(cat.channels); return; }
    document.getElementById('chans').innerHTML = '<div class="empty">Carregando canais...</div>';
    Source.loadChannels(cat, function (err, chans) {
      if (token !== Canais.loadToken || App.scr !== Canais) return;
      if (err) { document.getElementById('chans').innerHTML = '<div class="empty">' + esc(err) + '</div>'; return; }
      Canais.render();
      if (after) after(chans);
    });
  },

  chans: function () { return this.cats && this.cats[this.ci] ? (this.cats[this.ci].channels || []) : []; },

  moveChan: function (i) {
    var n = this.chans().length;
    if (!n) return;
    this.hi = Math.max(0, Math.min(n - 1, i));
    if (this.hi < this.ht) this.ht = this.hi;
    if (this.hi >= this.ht + ROWS) this.ht = this.hi - ROWS + 1;
  },

  favChanged: function () {
    var c = this.cats && this.cats[this.ci];
    if (c && c.id === FAV_ID) { c.channels = Store.get('favs', []); if (this.hi >= c.channels.length) this.moveChan(c.channels.length - 1); }
  },

  onDigit: function (n) {
    var list = this.chans(), idx = -1;
    for (var i = 0; i < list.length; i++) if (String(list[i].num) === String(n)) { idx = i; break; }
    if (idx < 0 && n <= list.length) idx = n - 1;
    if (idx < 0) { App.status('Canal ' + n + ' não encontrado', 1500); return; }
    this.focus = 'chans'; this.moveChan(idx); this.render();
  },

  onKey: function (k) {
    var K = Platform.K;
    if (!this.cats) return k === K.UP ? 'top' : (k === K.RETURN ? 'back' : true);
    if (k === K.RETURN) {
      if (this.focus === 'chans') this.focus = 'cats';
      else return 'back';
    } else if (k === K.UP && this.focus === 'cats' && this.ci === 0) return 'top';
    else if (k === K.UP || k === K.DOWN || k === K.CH_UP || k === K.CH_DOWN) {
      var step = (k === K.UP) ? -1 : (k === K.DOWN) ? 1 : (k === K.CH_UP) ? -ROWS : ROWS;
      if (this.focus === 'cats') { var n = Math.max(0, Math.min(this.cats.length - 1, this.ci + step)); if (n !== this.ci) this.selectCat(n); }
      else this.moveChan(this.hi + step);
    } else if (k === K.RIGHT || (k === K.ENTER && this.focus === 'cats')) {
      var cc = this.cats[this.ci];
      if (cc && (!cc.channels || cc.channels.length)) this.focus = 'chans';
    } else if (k === K.LEFT) this.focus = 'cats';
    else if (k === K.ENTER && this.focus === 'chans') {
      if (this.chans().length) App.play(this.chans(), this.hi);
      return true;
    } else if (k === K.RED && this.focus === 'chans') {
      App.toggleFav(this.chans()[this.hi]);
    }
    this.render();
    return true;
  },

  // Redesenha a tela. Quando só a seleção andou dentro das mesmas linhas, troca só o destaque
  // (sem refazer as linhas e os logos): na TV de 2013 refazer tudo a cada tecla deixa a lista lenta.
  win: '', winList: null,
  render: function () {
    var focused = App.inScreen(), h = '', i;
    var catsEl = document.getElementById('cats'), chansEl = document.getElementById('chans');
    if (!catsEl || !this.cats) return;
    var cat0 = this.cats[this.ci], p0 = App.playing(), favs = Store.get('favs', []);
    var win = this.ci + '|' + this.ct + '|' + this.ht + '|' + (cat0 && cat0.channels ? cat0.channels.length : -1) + '|' + focused +
      '|' + this.focus + '|' + (p0 ? p0.id : '') + '|' + favs.length + '|' + Lumen.medidasVer;
    if (win === this.win && cat0.channels === this.winList && chansEl.firstChild && cat0.channels && cat0.channels.length) {
      var rows = chansEl.childNodes;
      for (i = 0; i < rows.length; i++) {
        var want = (this.ht + i === this.hi && focused && this.focus === 'chans'), has = /(^|\s)cur(\s|$)/.test(rows[i].className);
        if (want !== has) rows[i].className = want ? rows[i].className + ' cur' : rows[i].className.replace(/(^|\s)cur(?=\s|$)/, '');
      }
      return;
    }
    this.win = win; this.winList = cat0 && cat0.channels;
    var favId = {};
    for (i = 0; i < favs.length; i++) favId[favs[i].id] = true;
    for (i = this.ct; i < Math.min(this.cats.length, this.ct + ROWS); i++) {
      var cls = (i === this.ci) ? (focused && this.focus === 'cats' ? 'cur' : 'sel') : '';
      h += '<div class="row ' + cls + '">' + esc(this.cats[i].name) + '</div>';
    }
    catsEl.innerHTML = h;
    var cat = this.cats[this.ci];
    if (!cat || !cat.channels) return;
    var list = cat.channels, p = p0, pk = p && p.lid ? Lumen.key(p.name) : null;
    if (!list.length) {
      this.win = '';
      chansEl.innerHTML = '<div class="empty">' + (cat.id === FAV_ID ? 'Nenhum favorito ainda. Aperte o botão VERMELHO num canal para favoritar.' : cat.id === REC_ID ? 'Os canais que você assistir aparecem aqui.' : 'Nenhum canal nesta categoria.') + '</div>';
      return;
    }
    h = '';
    for (i = this.ht; i < Math.min(list.length, this.ht + ROWS); i++) {
      var c = list[i];
      var cl = (i === this.hi && focused && this.focus === 'chans') ? 'cur' : '';
      var on = p && (p.id === c.id || (pk && c.lid && pk === Lumen.key(c.name)));
      if (on) cl += ' playing';
      h += '<div class="row ' + cl + '"><span class="num">' + (on ? '▶' : esc(String(c.num || i + 1))) + '</span>' +
        '<span class="lg">' + (c.logo ? '<img src="' + esc(UI.logo(c.logo)) + '">' : '') + '</span>' +
        esc(c.name) + (favId[c.id] ? ' <span class="fav">★</span>' : '') + (c.lid ? UI.badge(Lumen.quality(c)) : '') + '</div>';
    }
    chansEl.innerHTML = h;
  }
};

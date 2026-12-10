/* Página do anime/série (ou filme): capa, sinopse, botão Continuar (do minuto em que parou,
   salvo na conta do Lumen), temporadas e episódios com o progresso de cada um. */
var Detalhe = {
  ROWS: 5,
  t: null, d: null, seasons: [], all: [], back: null,
  focus: 'btns', bi: 0, si: 0, ei: 0, et: 0, btns: [], token: 0,

  // autoplay: veio do "Assistir" do destaque do Início (já toca o botão principal)
  open: function (t, back, autoplay) {
    this.t = t; this.back = back; this.d = null; this.seasons = []; this.all = [];
    this.focus = 'btns'; this.bi = 0; this.si = 0; this.ei = 0; this.et = 0; this.btns = [];
    App.go(this);
    var self = this, token = ++this.token;
    Vod.loadTitle(t, function (err, d, seasons, all) {
      if (token !== self.token) return;
      if (err) { App.status(err, 4000); App.go(back || Home); return; }
      self.d = d; self.seasons = seasons; self.all = all;
      self.refresh(true);
      if (autoplay && self.btns[0] && App.scr === self) { var b0 = self.btns[0]; self.play(b0.ep, b0.start, b0.sources); }
    });
  },

  show: function () {
    UI.footer('OK assistir &nbsp;·&nbsp; ◄► temporada &nbsp;·&nbsp; CH+/CH− página &nbsp;·&nbsp; VOLTAR volta');
    if (this.d) this.refresh(false); else this.render();
  },

  // Monta os botões a partir do progresso da conta (muda depois de assistir)
  refresh: function (moveToResume) {
    var all = this.all, b = [], movie = this.t.kind === 'movie';
    if (movie) {
      var m = all[0], pos = Biblioteca.posicao(m.epId), vs = m.versions || [];
      if (vs.length > 1) {
        for (var v = 0; v < vs.length && v < 3; v++) {
          var src = [vs[v].id];
          for (var w = 0; w < m.sources.length; w++) if (m.sources[w] !== vs[v].id) src.push(m.sources[w]);
          b.push({ label: (pos ? '▶ Continuar · ' : '▶ ') + (vs[v].audio || 'Versão ' + (v + 1)) + (pos ? ' · ' + clock(pos * 1000) : ''), ep: m, sources: src });
        }
      } else b.push({ label: pos ? '▶ Continuar · ' + clock(pos * 1000) : '▶ Assistir', ep: m });
      if (pos) b.push({ label: '↺ Do começo', ep: m, start: 0 });
    } else {
      var sp = Biblioteca.serie(this.d.id), r = null, i;
      if (sp) for (i = 0; i < all.length; i++) if (all[i].epId === sp.episodeId) r = all[i];
      if (r) {
        var p = Biblioteca.posicao(r.epId);
        var nx = Vod.nextOf(all, r.idx);
        if (!p && Biblioteca.assistido(r.epId) && nx >= 0) {
          r = all[nx];
          b.push({ label: '▶ Próximo · ' + this.short(r), ep: r, start: 0 });
        } else {
          b.push({ label: '▶ Continuar · ' + this.short(r) + (p ? ' · ' + clock(p * 1000) : ''), ep: r });
          if (p) b.push({ label: '↺ Episódio do começo', ep: r, start: 0 });
        }
      } else {
        r = all[0];
        b.push({ label: '▶ Assistir · ' + this.short(r), ep: r });
      }
      if (moveToResume) this.goEp(r);
    }
    this.btns = b;
    if (this.bi >= b.length) this.bi = 0;
    this.render();
  },

  short: function (ep) { return (ep.season ? 'T' + ep.season + ' · ' : 'Especial · ') + 'Ep ' + ep.episode + (ep.audio ? ' · ' + ep.audio : ''); },

  // Deixa a lista de episódios mostrando "ep"
  goEp: function (ep) {
    for (var s = 0; s < this.seasons.length; s++) {
      for (var e = 0; e < this.seasons[s].eps.length; e++) {
        if (this.seasons[s].eps[e] === ep) { this.si = s; this.ei = e; this.et = Math.max(0, Math.min(e - 1, this.seasons[s].eps.length - this.ROWS)); }
      }
    }
  },

  render: function () {
    var t = this.t, d = this.d || {}, focused = App.inScreen(), h = '';
    UI.fundo(d.background || null, true); // imagem grande por trás, igual ao Lumen
    h += '<div id="dposter">' + (t.pic || d.poster ? '<img src="' + esc(UI.img(d.poster || t.pic)) + '">' : '') + '</div>';
    h += '<div id="dinfo"><div id="dtit">' + esc(d.title || t.title) + '</div>';
    var meta = [];
    if (d.year) meta.push(d.year);
    if (d.rating) meta.push('<span class="nota">★ ' + (Math.round(d.rating * 10) / 10) + '</span>');
    if (d.genres && d.genres.length) meta.push(esc(d.genres.slice(0, 3).join(', ')));
    if (this.seasons.length) meta.push(this.all.length + ' episódios');
    if (d.runtime) meta.push(esc(d.runtime));
    h += '<div id="dmeta">' + meta.join(' &nbsp;·&nbsp; ') + '</div>';
    h += '<div id="dsin">' + (this.d ? esc(d.description || 'Sem sinopse.') : 'Carregando...') + '</div><div id="dbtns">';
    for (var i = 0; i < this.btns.length; i++) {
      h += '<span class="btn' + (i === 0 ? ' pri' : '') + (focused && this.focus === 'btns' && i === this.bi ? ' cur' : '') + '">' + esc(this.btns[i].label) + '</span>';
    }
    h += '</div></div>';
    if (this.seasons.length) {
      h += '<div id="dseas">';
      for (var s = 0; s < this.seasons.length; s++) {
        var cl = s === this.si ? (focused && this.focus === 'seasons' ? ' cur' : ' act') : '';
        h += '<span class="pill' + cl + '">' + esc(this.seasons[s].name) + '</span>';
      }
      h += '</div><div id="deps">';
      var eps = this.seasons[this.si].eps;
      for (var e = this.et; e < eps.length && e < this.et + this.ROWS; e++) {
        var ep = eps[e], f = Biblioteca.fracao(ep.epId), done = Biblioteca.assistido(ep.epId);
        var c = (focused && this.focus === 'eps' && e === this.ei ? ' cur' : '') + (ep.off ? ' off' : '');
        h += '<div class="row ep' + c + '"><span class="en">Ep ' + pad(ep.episode) + '</span>' + esc(ep.title || '') +
          (ep.audio ? ' <span class="au">' + esc(ep.audio) + '</span>' : '') +
          (done ? '<span class="ok">✓ visto</span>' : (f > 0 ? '<span class="pg"><i style="width:' + Math.round(f * 100) + '%"></i></span>' : '')) + '</div>';
      }
      if (eps.length > this.ROWS) h += '<div class="more">' + (this.ei + 1) + ' de ' + eps.length + '</div>';
      h += '</div>';
    }
    UI.tela().innerHTML = '<div id="det">' + h + '</div>';
  },

  play: function (ep, start, sources) {
    App.playEp(this.all, ep.idx, start, sources);
  },

  onKey: function (k) {
    var K = Platform.K, eps = this.seasons[this.si] ? this.seasons[this.si].eps : [];
    if (k === K.RETURN) return 'back';
    if (!this.d) return true;
    if (this.focus === 'btns') {
      if (k === K.LEFT) this.bi = Math.max(0, this.bi - 1);
      else if (k === K.RIGHT) this.bi = Math.min(this.btns.length - 1, this.bi + 1);
      else if (k === K.DOWN && this.seasons.length) this.focus = this.seasons.length > 1 ? 'seasons' : 'eps';
      else if (k === K.UP) return 'top';
      else if (k === K.ENTER && this.btns[this.bi]) { var bt = this.btns[this.bi]; this.play(bt.ep, bt.start, bt.sources); return true; }
    } else if (this.focus === 'seasons') {
      if (k === K.LEFT || k === K.RIGHT) {
        var n = this.si + (k === K.LEFT ? -1 : 1);
        if (n >= 0 && n < this.seasons.length) { this.si = n; this.ei = 0; this.et = 0; }
      } else if (k === K.DOWN || k === K.ENTER) this.focus = 'eps';
      else if (k === K.UP) this.focus = 'btns';
    } else {
      var step = k === K.UP ? -1 : k === K.DOWN ? 1 : k === K.CH_UP ? -this.ROWS : k === K.CH_DOWN ? this.ROWS : 0;
      if (k === K.UP && this.ei === 0) this.focus = this.seasons.length > 1 ? 'seasons' : 'btns';
      else if (step) { this.ei = Math.max(0, Math.min(eps.length - 1, this.ei + step)); this.et = UI.scroll(this.ei, this.et, this.ROWS); }
      else if (k === K.LEFT || k === K.RIGHT) {
        var m = this.si + (k === K.LEFT ? -1 : 1);
        if (m >= 0 && m < this.seasons.length) { this.si = m; this.ei = 0; this.et = 0; }
      } else if (k === K.ENTER && eps[this.ei]) { this.play(eps[this.ei]); return true; }
    }
    this.render();
    return true;
  }
};

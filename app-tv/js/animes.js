/* Animes: escolhe a lista (Mais bem avaliados / Novidades / A a Z) e anda numa grade de capas.
   As páginas seguintes chegam sozinhas quando se aproxima do fim. */
var Animes = {
  COLS: 8, ROWS: 2,
  cats: null, li: 0, gi: 0, gt: 0, focus: 'lists',

  show: function () {
    if (!this.cats) this.cats = Vod.categories();
    UI.footer('OK abrir &nbsp;·&nbsp; CH+/CH− página &nbsp;·&nbsp; VOLTAR menu');
    this.ensure();
    this.render();
  },

  cat: function () { return this.cats[this.li]; },

  ensure: function () {
    var self = this, c = this.cat();
    var have = c.channels ? c.channels.length : 0;
    if (c.channels && (have >= c.total || this.gi < have - this.COLS * 3)) return;
    Vod.loadMore(c, function (err) {
      if (err) { App.status(err, 4000); return; }
      if (App.scr === self && self.cat() === c) self.render();
    });
  },

  render: function () {
    var c = this.cat(), focused = App.inScreen(), h = '<div id="lists">';
    for (var i = 0; i < this.cats.length; i++) {
      var cl = i === this.li ? (focused && this.focus === 'lists' ? ' cur' : ' act') : '';
      h += '<span class="pill' + cl + '">' + esc(this.cats[i].name) + '</span>';
    }
    h += (c.total ? '<span class="count">' + c.total + ' títulos</span>' : '') + '</div><div id="grid">';
    var items = c.channels || [];
    if (!c.channels) h += '<div class="empty">Carregando animes...</div>';
    var row0 = Math.floor(this.gt / this.COLS) * this.COLS;
    for (var j = row0; j < items.length && j < row0 + this.COLS * this.ROWS; j++) {
      h += UI.card(items[j], focused && this.focus === 'grid' && j === this.gi);
    }
    UI.tela().innerHTML = h + '</div>';
  },

  move: function (i) {
    var items = this.cat().channels || [];
    if (!items.length) return;
    this.gi = Math.max(0, Math.min(items.length - 1, i));
    var row = Math.floor(this.gi / this.COLS), top = Math.floor(this.gt / this.COLS);
    if (row < top) top = row;
    if (row >= top + this.ROWS) top = row - this.ROWS + 1;
    this.gt = top * this.COLS;
    this.ensure();
  },

  onKey: function (k) {
    var K = Platform.K;
    if (this.focus === 'lists') {
      if (k === K.LEFT || k === K.RIGHT) {
        var n = this.li + (k === K.LEFT ? -1 : 1);
        if (n >= 0 && n < this.cats.length) { this.li = n; this.gi = 0; this.gt = 0; this.ensure(); }
      } else if (k === K.DOWN || k === K.ENTER) { if ((this.cat().channels || []).length) this.focus = 'grid'; }
      else if (k === K.UP) return 'top';
      else if (k === K.RETURN) return 'back';
    } else {
      var col = this.gi % this.COLS;
      if (k === K.LEFT) { if (col > 0) this.move(this.gi - 1); }
      else if (k === K.RIGHT) { if (col < this.COLS - 1) this.move(this.gi + 1); }
      else if (k === K.UP) { if (this.gi < this.COLS) this.focus = 'lists'; else this.move(this.gi - this.COLS); }
      else if (k === K.DOWN) this.move(this.gi + this.COLS);
      else if (k === K.CH_UP) this.move(this.gi - this.COLS * this.ROWS);
      else if (k === K.CH_DOWN) this.move(this.gi + this.COLS * this.ROWS);
      else if (k === K.ENTER) { Detalhe.open(this.cat().channels[this.gi], this); return true; }
      else if (k === K.RETURN) { this.focus = 'lists'; }
    }
    this.render();
    return true;
  }
};

/* Buscar: teclado na tela (ou os números do controle) e resultados em capas: animes e séries,
   filmes e canais. A busca é feita no Lumen (/api/tv/v1/search) logo depois que para de digitar. */
var Busca = {
  KEYS: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R',
    'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  SPECIAL: ['espaço', 'apagar', 'limpar'],
  KC: 6, RC: 5, RR: 2,
  q: '', ki: 0, focus: 'kb', items: [], ri: 0, rt: 0, msg: '', timer: null, token: 0,

  show: function () {
    UI.footer('OK digita/abre &nbsp;·&nbsp; números do controle também digitam &nbsp;·&nbsp; VOLTAR apaga');
    this.render();
  },

  krows: function () { return Math.ceil(this.KEYS.length / this.KC) + 1; },

  // Tecla na posição ki (a última fileira tem 3 teclas largas, de 2 colunas cada)
  keyAt: function (ki) {
    if (ki < this.KEYS.length) return this.KEYS[ki];
    return this.SPECIAL[Math.floor((ki - this.KEYS.length) / 2)];
  },

  type: function (key) {
    if (key === 'espaço') { if (this.q && this.q.slice(-1) !== ' ') this.q += ' '; }
    else if (key === 'apagar') this.q = this.q.slice(0, -1);
    else if (key === 'limpar') this.q = '';
    else if (this.q.length < 40) this.q += key.toLowerCase();
    this.schedule();
  },

  schedule: function () {
    var self = this;
    clearTimeout(this.timer);
    var q = this.q.replace(/^\s+|\s+$/g, '');
    if (q.length < 2) { this.items = []; this.msg = q.length ? 'Digite pelo menos 2 letras' : ''; this.ri = 0; this.rt = 0; return; }
    this.msg = 'Buscando...';
    this.timer = setTimeout(function () { self.search(q); }, 700);
  },

  search: function (q) {
    var self = this, token = ++this.token;
    // Lista própria: procura pelo nome do canal na própria lista (sem o Lumen)
    if (Lumen.local()) {
      return Lumen.allChannels(function (idx) {
        if (token !== self.token) return;
        var k = Lumen.key(q), raw = [], items = [];
        for (var id in idx) if (idx.hasOwnProperty(id) && Lumen.key(idx[id].name).indexOf(k) >= 0) raw.push(idx[id]);
        var chs = Lumen.collapse(raw);
        for (var i = 0; i < chs.length && i < 60; i++) { var it = UI.chan(chs[i]); it.sub = 'Canal'; items.push(it); }
        self.msg = items.length ? items.length + (items.length === 1 ? ' resultado' : ' resultados') : 'Nada encontrado para "' + q + '"';
        self.items = items; self.ri = 0; self.rt = 0;
        if (App.scr === self) self.render();
      });
    }
    Lumen.api('GET', '/api/tv/v1/search?q=' + encodeURIComponent(q), null, function (err, r) {
      if (token !== self.token) return;
      var items = [], i;
      if (err) self.msg = err;
      else {
        for (i = 0; App.ANIMES && i < (r.series || []).length; i++) items.push(UI.title(r.series[i]));
        for (i = 0; App.ANIMES && i < (r.movies || []).length; i++) items.push(UI.title(r.movies[i], (r.movies[i].year ? r.movies[i].year + ' · ' : '') + 'Filme'));
        var chs = Lumen.collapse(r.channels || []); // uma entrada por canal (as versões ficam juntas)
        for (i = 0; i < chs.length; i++) {
          var it = UI.chan(chs[i]);
          it.sub = 'Canal'; items.push(it);
        }
        self.msg = items.length ? items.length + (items.length === 1 ? ' resultado' : ' resultados') : 'Nada encontrado para "' + q + '"';
      }
      self.items = items; self.ri = 0; self.rt = 0;
      if (App.scr === self) self.render();
    });
  },

  render: function () {
    var focused = App.inScreen(), h = '<div id="bq">' + esc(this.q) + '<span class="caret">|</span></div><div id="kb">';
    for (var i = 0; i < this.KEYS.length; i++) {
      h += '<span class="key' + (focused && this.focus === 'kb' && this.ki === i ? ' cur' : '') + '">' + this.KEYS[i] + '</span>';
    }
    for (var s = 0; s < this.SPECIAL.length; s++) {
      var on = focused && this.focus === 'kb' && this.ki >= this.KEYS.length && Math.floor((this.ki - this.KEYS.length) / 2) === s;
      h += '<span class="key wide' + (on ? ' cur' : '') + '">' + this.SPECIAL[s] + '</span>';
    }
    h += '</div><div id="bmsg">' + esc(this.msg) + '</div><div id="bres">';
    var row0 = Math.floor(this.rt / this.RC) * this.RC;
    for (var j = row0; j < this.items.length && j < row0 + this.RC * this.RR; j++) {
      h += UI.card(this.items[j], focused && this.focus === 'res' && j === this.ri);
    }
    if (!this.items.length && !this.q) h += '<div class="empty">Procure um anime, série, filme ou canal.</div>';
    UI.tela().innerHTML = '<div id="busca">' + h + '</div>';
  },

  moveRes: function (i) {
    this.ri = Math.max(0, Math.min(this.items.length - 1, i));
    var row = Math.floor(this.ri / this.RC), top = Math.floor(this.rt / this.RC);
    if (row < top) top = row;
    if (row >= top + this.RR) top = row - this.RR + 1;
    this.rt = top * this.RC;
  },

  onDigit: function (d) { this.type(d); this.render(); },

  onKey: function (k) {
    var K = Platform.K;
    if (this.focus === 'kb') {
      var n = this.KEYS.length, row = Math.floor(this.ki / this.KC), col = this.ki % this.KC, last = this.krows() - 1;
      // Na última fileira cada tecla ocupa 2 colunas: anda de tecla em tecla (0, 2, 4)
      var wide = row === last || this.ki >= n;
      if (this.ki >= n) { row = last; col = this.ki - n; }
      var stepC = wide ? 2 : 1;
      if (k === K.LEFT) { if (col - stepC >= 0) col = wide ? (Math.floor(col / 2) - 1) * 2 : col - 1; }
      else if (k === K.RIGHT) {
        if (col + stepC <= this.KC - 1) col = wide ? (Math.floor(col / 2) + 1) * 2 : col + 1;
        else if (this.items.length) { this.focus = 'res'; this.render(); return true; }
      }
      else if (k === K.UP) { if (row === 0) return 'top'; row--; }
      else if (k === K.DOWN) { if (row < last) row++; }
      else if (k === K.ENTER) this.type(this.keyAt(this.ki));
      else if (k === K.RETURN) { if (!this.q) return 'back'; this.type('apagar'); }
      this.ki = row === last ? n + Math.floor(col / 2) * 2 : row * this.KC + col;
    } else {
      var c = this.ri % this.RC;
      if (k === K.LEFT) { if (c === 0) this.focus = 'kb'; else this.moveRes(this.ri - 1); }
      else if (k === K.RIGHT) { if (c < this.RC - 1) this.moveRes(this.ri + 1); }
      else if (k === K.UP) { if (this.ri < this.RC) return 'top'; this.moveRes(this.ri - this.RC); }
      else if (k === K.DOWN) this.moveRes(this.ri + this.RC);
      else if (k === K.RETURN) this.focus = 'kb';
      else if (k === K.ENTER) {
        var it = this.items[this.ri];
        if (it.t === 'title') { Detalhe.open(it, this); return true; }
        var list = [];
        for (var i = 0; i < this.items.length; i++) if (this.items[i].t === 'chan') list.push(this.items[i].ch);
        for (var j = 0; j < list.length; j++) if (list[j] === it.ch) { App.play(list, j); return true; }
      } else if (k === K.RED && this.items[this.ri].t === 'chan') App.toggleFav(this.items[this.ri].ch);
    }
    this.render();
    return true;
  }
};

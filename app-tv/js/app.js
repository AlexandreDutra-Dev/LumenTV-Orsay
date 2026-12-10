/* App: abas (Início, Canais, Animes, Buscar), troca de telas e o vídeo em tela cheia.
   Cada tela tem show(), render() e onKey(tecla) -> true (tratou), 'top' (subir para as abas)
   ou 'back' (VOLTAR não usado pela tela). */
var App = {
  TABS: [],
  ti: 0, onTabs: false, scr: null, from: null,
  mode: 'menu',
  playList: null, playIdx: -1, prev: null,
  ANIMES: false, // true volta com a aba Animes
  numBuf: '', numTimer: null, bannerTimer: null, statusTimer: null,
  playToken: 0, links: [], linkIdx: 0, startSec: 0, savedAt: 0, sentAt: 0,
  startOverride: null, sourcesOverride: null,

  start: function () {
    Platform.init();
    Platform.onState = function (t, ms) { App.status(t, ms); };
    Platform.onFail = function () { return App.nextLink(); };
    Platform.onEnd = function () { return App.nextEpisode(); };
    Platform.onTime = function (ms) { App.onTime(ms); };
    Platform.onStart = function () { App.started(); };
    // Logo do Lumen: nome em letras espaçadas, com o "TV" em verde
    var nome = CONFIG.nomeApp || 'Minha TV', m = /^(.*?)\s*TV$/i.exec(nome);
    document.getElementById('appName').innerHTML = (m && m[1] ? esc(m[1].toUpperCase()) + '<b>TV</b>' : esc(nome)) +
      '<span class="ver">v' + esc(CONFIG.versao || '') + '</span>';
    this.TABS = (CONFIG.tipo === 'lumen' || CONFIG.tipo === 'lista')
      ? [{ name: 'Início', scr: Home }, { name: 'Canais', scr: Canais }, { name: 'Animes', scr: Animes }, { name: 'Buscar', scr: Busca }]
      : [{ name: 'Canais', scr: Canais }];
    // Animes desligados por enquanto: some a aba, as fileiras/destaque do Início e os animes da busca
    // Sem os animes o Início não tem o que mostrar: o app abre direto nos Canais (com Recentes e Favoritos)
    if (!this.ANIMES) for (var ti = this.TABS.length - 1; ti >= 0; ti--) if (this.TABS[ti].scr === Animes || this.TABS[ti].scr === Home) this.TABS.splice(ti, 1);
    this.tick(); setInterval(function () { App.tick(); }, 30000);
    var go = function () { App.go(App.TABS[0].scr); };
    if (CONFIG.tipo === 'lumen') {
      this.status('Entrando no Lumen...', 0);
      Lumen.login(function (err) {
        if (err) { App.status(err, 0); return; }
        App.status('', 0);
        go();
      });
    } else go();
  },

  tick: function () {
    var d = new Date();
    document.getElementById('clock').innerHTML = pad(d.getHours()) + ':' + pad(d.getMinutes());
  },

  // ---------- telas ----------
  tab: function (i) {
    if (this.TABS[i].scr !== this.scr) UI.fundo(null);
    this.ti = i; this.onTabs = true;
    this.scr = this.TABS[i].scr;
    this.renderTabs();
    this.scr.show();
  },

  go: function (scr) {
    if (scr !== this.scr) UI.fundo(null); // cada tela decide se tem imagem de fundo
    this.scr = scr; this.onTabs = false;
    for (var i = 0; i < this.TABS.length; i++) if (this.TABS[i].scr === scr) this.ti = i;
    this.renderTabs();
    scr.show();
  },

  inScreen: function () { return !this.onTabs; },

  renderTabs: function () {
    var h = '';
    for (var i = 0; i < this.TABS.length; i++) {
      var on = i === this.ti;
      h += '<span class="tab' + (on ? (this.onTabs ? ' cur' : ' act') : '') + '">' + esc(this.TABS[i].name) + '</span>';
    }
    document.getElementById('tabs').innerHTML = h;
  },

  // ---------- favoritos (canais, guardados na TV) ----------
  isFav: function (ch) {
    var f = Store.get('favs', []);
    for (var i = 0; i < f.length; i++) if (f[i].id === ch.id) return true;
    return false;
  },

  toggleFav: function (ch) {
    if (!ch || ch.type) return;
    var f = Store.get('favs', []), out = [], removed = false;
    for (var i = 0; i < f.length; i++) { if (f[i].id === ch.id) removed = true; else out.push(f[i]); }
    if (!removed) out.push({ id: ch.id, lid: ch.lid, num: out.length + 1, name: ch.name, logo: ch.logo, url: ch.url, hls: ch.hls });
    Store.set('favs', out);
    this.status(removed ? 'Removido dos favoritos' : 'Adicionado aos favoritos', 1500);
    Canais.favChanged();
  },

  // ---------- reprodução ----------
  // Episódio/filme: start = segundos (0 = do começo; undefined = de onde parou, pela conta)
  playEp: function (list, idx, start, sources) {
    this.startOverride = start;
    this.sourcesOverride = sources || null;
    this.play(list, idx);
  },

  play: function (list, idx) {
    if (!list || !list.length) return;
    idx = (idx + list.length) % list.length;
    var ch = list[idx], cur = this.playing();
    // OK no canal que já está tocando (voltou ao menu só para olhar): fecha o menu e continua,
    // sem carregar de novo. Se o canal tinha falhado, aí sim tenta abrir de novo.
    if (this.mode === 'menu' && cur && !this.failed && ch.type !== 'episode' && cur.type !== 'episode' &&
        (cur.id === ch.id || (cur.lid && ch.lid && Lumen.key(cur.name) === Lumen.key(ch.name)))) {
      this.playList = list; this.playIdx = idx;
      this.showVideo();
      this.banner();
      return;
    }
    if (cur && cur.id !== ch.id) { this.saveProgress(true); this.prev = { list: this.playList, idx: this.playIdx }; }
    this.playList = list; this.playIdx = idx;
    if (this.mode === 'menu') this.from = this.scr;
    var ep = ch.type === 'episode', o = this.startOverride;
    if (ep) {
      this.startSec = (o !== undefined && o !== null) ? o : Biblioteca.posicao(ch.epId);
      if (!ch.isMovie && ch.seriesId) Biblioteca.salvarSerie(ch.seriesId, ch);
    } else {
      this.startSec = 0;
      Store.set('last', ch);
      if (ch.lid) Biblioteca.canalAssistido(ch.lid);
    }
    this.startOverride = null;
    var sources = this.sourcesOverride; this.sourcesOverride = null;
    this.savedAt = 0; this.sentAt = new Date().getTime();
    var token = ++this.playToken;
    // Zera antes do banner: senão ele mostrava a versão e o guia do canal anterior
    this.links = []; this.linkIdx = 0; this.sawH265 = false; this.quality = null; this.failed = false;
    this.showVideo();
    this.banner();
    Platform.stop();
    clearTimeout(this.watchdog);
    Source.resolve(sources ? { type: 'episode', sources: sources } : ch, function (err, links) {
      if (token !== App.playToken) return;
      if (err) { App.status(err, 5000); return; }
      App.links = links;
      App.playLink(0);
    });
  },

  // Confere a lista do canal antes de abrir o player: fonte morta pula na hora para a reserva.
  playLink: function (i) {
    this.linkIdx = i;
    var l = this.links[i], token = this.playToken, ch = this.playing();
    var ep = ch && ch.type === 'episode', pv = i > 0 ? this.links[i - 1] : null;
    this.status(ep ? (i > 0 ? 'Tentando a fonte ' + (i + 1) + '...' : (this.startSec ? 'Continuando de ' + clock(this.startSec * 1000) + '...' : 'Abrindo o episódio...'))
      : (!pv ? 'Abrindo o canal...' : ((l.ver || (pv.lid && l.lid !== pv.lid)) ? 'Tentando outra versão do canal...' : 'Tentando a fonte reserva...')), 0);
    // Versão do canal: pede os links dela ao Lumen só agora e coloca no lugar
    if (l.ver) {
      Lumen.play({ lid: l.ver.id }, function (err, links) {
        if (token !== App.playToken || App.linkIdx !== i) return;
        if (err || !links || !links.length) {
          Lumen.versionBad(l.key, l.ver.id);
          if (!App.nextLink()) { Platform.stop(); App.giveUp(false); }
          return;
        }
        for (var j = 0; j < links.length; j++) { links[j].key = l.key; links[j].vname = l.ver.name; links[j].h = l.med && l.med.ok ? l.med.h : 0; }
        Array.prototype.splice.apply(App.links, [i, 1].concat(links));
        App.playLink(i);
      });
      return;
    }
    if (l.lazy) {
      Vod.resolveSource(l.lazy, function (err, link) {
        if (token !== App.playToken || App.linkIdx !== i) return;
        if (err) {
          if (!App.nextLink()) { Platform.stop(); App.giveUp(true); }
          return;
        }
        App.links[i] = link;
        App.playLink(i);
      });
      return;
    }
    var start = ep ? this.startSec : 0;
    // A ponte lê o começo do vídeo: fonte fora do ar ou em H.265 (a TV de 2013 não toca) pula
    // na hora para a próxima, sem o player ficar "carregando" para sempre.
    if (l.orig && (CONFIG.tipo === 'lumen' || CONFIG.tipo === 'lista') && !l.codecOk) {
      var cq = Vod.bridge() + '/codec?u=' + encodeURIComponent(l.orig) +
        (l.ua ? '&ua=' + encodeURIComponent(l.ua) : '') + (l.ref ? '&ref=' + encodeURIComponent(l.ref) : '') +
        (l.lid && !ep ? '&ch=' + encodeURIComponent(l.lid) : '');
      httpGet(cq, function (err, txt) {
        if (token !== App.playToken || App.linkIdx !== i) return;
        var r = null;
        try { r = JSON.parse(txt); } catch (e) {}
        l.codecOk = true;
        if (!r) return App.playLink(i); // ponte antiga: confere do jeito de antes
        if (!r.ok || r.codec === 'h265') {
          if (r.codec === 'h265') App.sawH265 = true;
          if (!App.nextLink()) { Platform.stop(); App.giveUp(ep); }
          return;
        }
        if (r.h) l.h = r.h;
        App.open(l, start, ep); // a fonte respondeu e é H.264: abre direto
      });
      return;
    }
    if (!l.hls) { this.open(l, start, ep); return; }
    this.checkPlaylist(l, i, start);
  },

  // Abre no player. Canal: se em 15 s não começar a tocar (nem dar erro), passa para a próxima versão.
  open: function (l, start, ep) {
    var token = this.playToken, i = this.linkIdx, mark = token + ':' + i;
    clearTimeout(this.watchdog);
    if (!ep) {
      this.watchdog = setTimeout(function () {
        if (token !== App.playToken || App.linkIdx !== i || App.startedMark === mark) return;
        if (!App.nextLink()) { Platform.stop(); App.giveUp(false); }
      }, 15000);
    }
    Platform.play(l.url, l.hls, start);
  },

  // O vídeo começou: guarda a versão do canal que funcionou (abre direto nela da próxima vez)
  started: function () {
    var mark = this.playToken + ':' + this.linkIdx;
    if (this.startedMark === mark) return;
    this.startedMark = mark;
    clearTimeout(this.watchdog);
    var l = this.links[this.linkIdx], ch = this.playing();
    if (!l || !ch || ch.type === 'episode') return;
    this.quality = { name: l.vname && l.vname !== ch.name ? l.vname : '', h: l.h || 0 };
    if (l.key && l.lid) Lumen.versionOk(l.key, l.lid);
    if (document.getElementById('banner').style.display === 'block') this.banner();
  },

  // Nenhuma fonte serviu: diz o motivo (formato H.265 ou fora do ar)
  giveUp: function (ep) {
    this.failed = true;
    if (this.sawH265) this.status('Este ' + (ep ? 'vídeo' : 'canal') + ' só tem transmissão em H.265, formato que esta TV (2013) não consegue tocar. Assista na TV Box ou no celular.', 9000);
    else this.status(ep ? 'Nenhuma fonte abriu. Tente outro episódio.' : 'Canal fora do ar no momento. Tente outro.', 6000);
  },

  checkPlaylist: function (l, i, start) {
    var token = this.playToken;
    httpGet(l.url, function (err, txt) {
      if (token !== App.playToken || App.linkIdx !== i) return;
      if (err || String(txt).indexOf('#EXTM3U') < 0) {
        if (!App.nextLink()) { Platform.stop(); App.giveUp(false); }
        return;
      }
      App.open(l, start, false);
    });
  },

  nextLink: function () {
    var cur = this.links[this.linkIdx], nx = this.links[this.linkIdx + 1];
    // Acabaram as fontes desta versão do canal: fica marcada como "não abriu" por 6 h
    if (cur && cur.key && cur.lid && (!nx || nx.ver || nx.lid !== cur.lid)) Lumen.versionBad(cur.key, cur.lid);
    if (this.linkIdx + 1 >= this.links.length) return false;
    this.playLink(this.linkIdx + 1);
    return true;
  },

  // Onde parou: guardado a cada segundo na memória e enviado à conta do Lumen a cada 30 s
  // (e ao pausar, trocar de episódio ou sair)
  onTime: function (ms) {
    var ch = this.playing();
    if (!ch || ch.type !== 'episode') return;
    if (ms > 1000) this.savedAt = ms;
    if (new Date().getTime() - this.sentAt > 30000) this.saveProgress(false);
    if (document.getElementById('banner').style.display === 'block') this.bannerTime();
  },

  saveProgress: function (final) {
    var ch = this.playing();
    this.sentAt = new Date().getTime();
    if (!ch || ch.type !== 'episode' || !this.savedAt || !Platform.duration) return;
    Biblioteca.salvarProgresso(ch.epId, Math.floor(this.savedAt / 1000), Math.floor(Platform.duration / 1000));
    if (final) this.savedAt = 0;
  },

  // Fim do episódio: marca como visto e passa para o próximo sozinho
  nextEpisode: function () {
    var ch = this.playing();
    if (!ch || ch.type !== 'episode') return false;
    if (Platform.duration) { this.savedAt = Platform.duration; this.saveProgress(true); }
    var nx = ch.isMovie ? -1 : Vod.nextOf(this.playList, this.playIdx);
    if (nx < 0) { this.stopEpisode(); return true; }
    this.startOverride = 0;
    this.play(this.playList, nx);
    return true;
  },

  // Sai do episódio: grava onde parou e volta para a página do anime
  stopEpisode: function () {
    this.saveProgress(true);
    Platform.stop();
    this.playList = null; this.playIdx = -1;
    this.status('', 0);
    this.showMenu(Detalhe.d ? Detalhe : (this.from || Home));
  },

  playing: function () { return (this.playList && this.playIdx >= 0) ? this.playList[this.playIdx] : null; },

  showVideo: function () {
    this.mode = 'video';
    document.getElementById('menu').style.display = 'none';
  },

  showMenu: function (scr) {
    this.mode = 'menu';
    var m = document.getElementById('menu');
    m.className = this.playing() ? 'overVideo' : '';
    m.style.display = 'block';
    document.getElementById('banner').style.display = 'none';
    this.go(scr || this.scr || Home);
  },

  // Faixa de baixo: logo, nome, número, qualidade (canal) ou tempo e progresso (episódio), hora
  banner: function () {
    var ch = this.playing();
    if (!ch) return;
    var ep = ch.type === 'episode', b = document.getElementById('banner'), d = new Date();
    var logo = !ep && ch.logo, q = this.quality;
    document.getElementById('bannerLogo').innerHTML = logo ? '<img src="' + esc(UI.logo(ch.logo)) + '">' : '';
    document.getElementById('bannerLogo').style.display = logo ? 'block' : 'none';
    b.className = logo ? 'comLogo' : '';
    document.getElementById('bannerClock').innerHTML = pad(d.getHours()) + ':' + pad(d.getMinutes());
    document.getElementById('bannerNum').innerHTML = ep ? '' : 'Canal ' + esc(String(ch.num || this.playIdx + 1));
    document.getElementById('bannerName').innerHTML = ep
      ? esc(ch.series) + (ch.isMovie ? '' : ' · ' + esc(ch.name))
      : esc(ch.name) + (this.isFav(ch) ? ' <span style="color:#fde047">★</span>' : '');
    var st = '';
    if (!ep && q) {
      // Versão que está tocando, sem o nome do canal e sem o "H.265" enganoso da lista: "versão FHD · 1080p"
      var v = q.name ? String(q.name).replace(ch.name, '').replace(/H\.?265|HEVC|[*¹²³]|\([^)]*\)|\[[^\]]*\]|ˢᴰ|ᴴᴰ/gi, '').replace(/^\s+|\s+$/g, '') : '';
      st = UI.badge(q.h) + (v ? 'versão ' + esc(v) : '') + (q.h ? (v ? ' · ' : '') + q.h + 'p' : '');
    }
    document.getElementById('bannerState').innerHTML = st;
    document.getElementById('bannerBar').style.display = ep ? 'block' : 'none';
    if (ep) this.bannerTime();
    else this.bannerGuia(ch);
    b.style.display = 'block';
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(function () { if (!Platform.paused) b.style.display = 'none'; }, 4000);
  },

  // Guia do canal no banner: programa de agora (horário, "faltam N min", barra verde) e o próximo.
  // Sem guia, o banner fica do tamanho de antes.
  bannerGuia: function (ch) {
    var self = this, b = document.getElementById('banner'), l = this.links[this.linkIdx];
    // Só a versão DESTE canal conta (nunca a do canal anterior)
    var lid = l && l.lid && (l.lid === ch.lid || l.key === Lumen.key(ch.name)) ? l.lid : null;
    var guia = function (e) {
      var now = new Date().getTime(), agora = null, depois = null, t = new Date();
      if (e) {
        var a = e.now, n = e.next;
        if (a && Lumen.when(a.stop) <= now && n) { a = n; n = null; } // o de agora já acabou: o próximo está no ar
        if (a && Lumen.when(a.start) <= now + 60000 && Lumen.when(a.stop) > now) { agora = a; depois = n; }
      }
      if (!agora) { b.className = b.className.replace(/\s*comGuia/g, ''); return; }
      var ini = Lumen.when(agora.start), fim = Lumen.when(agora.stop);
      var hm = function (ms) { var d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
      var falta = Math.max(1, Math.ceil((fim - now) / 60000));
      document.getElementById('guiaAgora').innerHTML =
        '<span class="falta">' + (falta >= 60 ? 'faltam ' + Math.floor(falta / 60) + ' h ' + pad(falta % 60) : 'faltam ' + falta + ' min') + '</span>' +
        '<span class="hora">' + hm(ini) + ' – ' + hm(fim) + '</span>' + esc(agora.title);
      document.getElementById('guiaBarra').firstChild.style.width = Math.min(100, Math.max(0, Math.round((now - ini) / (fim - ini) * 1000) / 10)) + '%';
      document.getElementById('guiaDepois').innerHTML = depois
        ? '<b>A seguir</b> &nbsp;' + hm(Lumen.when(depois.start)) + ' &nbsp;' + esc(depois.title) : '';
      if (!/comGuia/.test(b.className)) b.className += ' comGuia';
    };
    if (!ch.lid) return guia(null);
    // Mostra já o que está guardado; se precisar buscar, completa quando chegar (se ainda for o mesmo canal)
    Lumen.guia(ch, lid, function (e) { if (self.playing() === ch) guia(e); });
  },

  bannerTime: function () {
    var t = Platform.time, d = Platform.duration;
    var ch = this.playing();
    document.getElementById('bannerState').innerHTML = (Platform.paused ? '❚❚ &nbsp;' : '') +
      clock(t) + (d ? ' / ' + clock(d) : '') + (ch && ch.audio ? ' &nbsp;·&nbsp; ' + esc(ch.audio) : '');
    document.getElementById('bannerBar').firstChild.style.width = (d ? Math.min(100, Math.round(t / d * 1000) / 10) : 0) + '%';
  },

  // Barrinha de volume do app (só aparece se a TV não mostrou a dela)
  volume: function (v) {
    if (!v) return;
    var box = document.getElementById('vol');
    document.getElementById('volIco').innerHTML = 'Vol'; // texto: a fonte da TV de 2013 não tem emoji
    document.getElementById('volBar').firstChild.style.width = (v.mute ? 0 : Math.min(100, v.vol)) + '%';
    document.getElementById('volNum').innerHTML = v.mute ? 'mudo' : String(v.vol);
    box.style.display = 'block';
    clearTimeout(this.volTimer);
    this.volTimer = setTimeout(function () { box.style.display = 'none'; }, 2500);
  },

  status: function (t, ms) {
    var s = document.getElementById('status');
    clearTimeout(this.statusTimer);
    if (!t) { s.style.display = 'none'; return; }
    s.innerHTML = esc(t);
    s.style.display = 'block';
    if (ms) this.statusTimer = setTimeout(function () { s.style.display = 'none'; }, ms);
  },

  // ---------- números do controle ----------
  digit: function (d) {
    if (this.mode === 'menu' && this.scr === Busca && !this.onTabs) { Busca.onDigit(d); return; }
    if (this.mode === 'menu' && this.scr !== Canais) return;
    var cur = this.playing();
    if (this.mode === 'video' && cur && cur.type === 'episode') return;
    if (this.numBuf.length >= 4) this.numBuf = '';
    this.numBuf += d;
    var box = document.getElementById('numEntry');
    box.innerHTML = this.numBuf; box.style.display = 'block';
    clearTimeout(this.numTimer);
    this.numTimer = setTimeout(function () { App.commitNum(); }, 1500);
  },

  commitNum: function () {
    var n = parseInt(this.numBuf, 10);
    this.numBuf = '';
    document.getElementById('numEntry').style.display = 'none';
    if (!n) return;
    if (this.mode !== 'video') { this.onTabs = false; this.renderTabs(); Canais.onDigit(n); return; }
    var list = this.playList, idx = -1;
    if (!list) return;
    for (var i = 0; i < list.length; i++) if (String(list[i].num) === String(n)) { idx = i; break; }
    if (idx < 0 && n <= list.length) idx = n - 1;
    if (idx < 0) { this.status('Canal ' + n + ' não encontrado', 1500); return; }
    this.play(list, idx);
  },

  // ---------- teclas ----------
  onKey: function (e) {
    e = e || window.event;
    var k = e.keyCode, K = Platform.K;
    for (var d = 0; d < 10; d++) if (k === K.NUMS[d]) { this.digit(String(d)); return; }
    if (K.VOL_UP && (k === K.VOL_UP || k === K.VOL_DOWN || k === K.MUTE)) {
      this.volume(Platform.volume(k === K.MUTE ? 0 : k === K.VOL_UP ? 1 : -1));
      return;
    }
    if (k === K.RETURN) Platform.block(e);
    if (k === K.EXIT) { this.saveProgress(true); return; } // a TV fecha o app sozinha

    var cur = this.playing();
    if (this.mode === 'video' && cur && cur.type === 'episode') {
      // Episódio: OK pausa, ◄► 10 s, ◄◄ ►► 1 min, CH troca de episódio, VOLTAR sai (salvando)
      if (k === K.RETURN || k === K.STOP) this.stopEpisode();
      else if (k === K.ENTER || k === K.PLAY || k === K.PAUSE) { Platform.togglePause(); this.saveProgress(false); this.banner(); }
      else if (k === K.LEFT) { Platform.jump(-10); this.banner(); }
      else if (k === K.RIGHT) { Platform.jump(10); this.banner(); }
      else if (k === K.RW) { Platform.jump(-60); this.banner(); }
      else if (k === K.FF) { Platform.jump(60); this.banner(); }
      else if (k === K.CH_UP || k === K.UP) { var nx2 = cur.isMovie ? -1 : Vod.nextOf(this.playList, this.playIdx); if (nx2 >= 0) { this.startOverride = 0; this.play(this.playList, nx2); } }
      else if (k === K.CH_DOWN || k === K.DOWN) { if (!cur.isMovie && this.playIdx > 0) { this.startOverride = 0; this.play(this.playList, this.playIdx - 1); } }
      else if (k === K.INFO || k === K.GREEN) this.banner();
      return;
    }
    if (this.mode === 'video') {
      if (k === K.ENTER || k === K.RETURN || k === K.GREEN) this.showMenu(this.from);
      else if (k === K.CH_UP || k === K.UP) this.play(this.playList, this.playIdx + 1);
      else if (k === K.CH_DOWN || k === K.DOWN) this.play(this.playList, this.playIdx - 1);
      else if (k === K.PRECH && this.prev) this.play(this.prev.list, this.prev.idx);
      else if (k === K.INFO || k === K.LEFT || k === K.RIGHT) this.banner();
      else if (k === K.RED) { this.toggleFav(this.playing()); this.banner(); }
      else if (k === K.STOP) { Platform.stop(); this.playList = null; this.playIdx = -1; this.showMenu(this.from); }
      return;
    }

    if (this.onTabs) {
      if (k === K.LEFT || k === K.RIGHT) {
        var n = this.ti + (k === K.LEFT ? -1 : 1);
        if (n >= 0 && n < this.TABS.length) this.tab(n);
      } else if (k === K.DOWN || k === K.ENTER) {
        if (this.scr !== this.TABS[this.ti].scr) this.tab(this.ti);
        this.onTabs = false; this.renderTabs(); this.scr.render();
      } else if (k === K.RETURN && this.playing()) { this.showVideo(); this.banner(); }
      else if (k === K.RETURN && this.ti !== 0) this.tab(0);
      return;
    }
    if (k === K.PRECH && this.playing()) { this.showVideo(); this.banner(); return; }
    var r = this.scr.onKey(k);
    if (r === 'top') { this.onTabs = true; this.renderTabs(); this.scr.render(); }
    else if (r === 'back') {
      if (this.scr === Detalhe) { Detalhe.d = null; this.go(Detalhe.back || Home); }
      else if (this.playing()) { this.showVideo(); this.banner(); }
      else { this.onTabs = true; this.renderTabs(); this.scr.render(); }
    }
  }
};

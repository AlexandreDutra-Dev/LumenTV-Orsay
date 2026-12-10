/* Fonte de canais: Lumen TV (conta do Lumen), login Xtream (servidor/usuário/senha) ou lista M3U.
   Canal = { id, num, name, url, hls }  (no Lumen: { id, lid, num, name }, o link vem na hora) */
var Source = {
  // Passa pela "ponte" do PC quando o endereço é https (a TV de 2013 não aceita HTTPS moderno)
  // ua/ref: cabeçalhos que alguns canais exigem (o player da TV não consegue mandar; a ponte manda)
  wrap: function (url, ua, ref) {
    var extra = (ua ? '&ua=' + encodeURIComponent(ua) : '') + (ref ? '&ref=' + encodeURIComponent(ref) : '');
    // Prévia no navegador do PC: sempre pela ponte (o navegador bloqueia outros endereços)
    if (!Platform.isTV) return '/p?u=' + encodeURIComponent(url) + extra;
    var p = CONFIG.usarProxy;
    var need = (p === true) || (p === 'auto' && (/^https:/i.test(url) || extra));
    if (need && CONFIG.proxyBase) return CONFIG.proxyBase + '/p?u=' + encodeURIComponent(url) + extra;
    return url;
  },

  // Canal ao vivo em HLS: a lista é renovada pelo PC sempre no endereço original (senão trava
  // em ~1 min quando o código temporário do provedor vence; BUG-128 da casca do Lumen).
  wrapLive: function (url, ua, ref) {
    var extra = (ua ? '&ua=' + encodeURIComponent(ua) : '') + (ref ? '&ref=' + encodeURIComponent(ref) : '');
    var base = Platform.isTV ? CONFIG.proxyBase : '';
    if (Platform.isTV && (!base || CONFIG.usarProxy === false)) return this.wrap(url, ua, ref);
    return base + '/live/canal.m3u8?u=' + encodeURIComponent(url) + extra;
  },

  link: function (url, hls, ua, ref) {
    // orig/ua/ref: a ponte confere o formato do vídeo no endereço original
    return { url: hls ? this.wrapLive(url, ua, ref) : this.wrap(url, ua, ref), hls: hls, orig: url, ua: ua, ref: ref };
  },

  // Links para tocar um canal, em ordem (principal + reservas). cb(erro, [{url, hls}])
  resolve: function (ch, cb) {
    if (ch.type === 'episode') {
      var lazy = [];
      for (var i = 0; i < ch.sources.length; i++) lazy.push({ lazy: ch.sources[i] });
      return cb(null, lazy);
    }
    if (ch.lid) return Lumen.resolve(ch, cb); // versões do canal, da melhor para a pior
    cb(null, [this.link(ch.url, ch.hls)]);
  },

  isHls: function (url) { return /\.m3u8(\?|$)/i.test(url); },

  base: function () { return String(CONFIG.servidor || '').replace(/\/+$/, ''); },

  xtreamApi: function (action, extra) {
    return this.base() + '/player_api.php?username=' + encodeURIComponent(CONFIG.usuario) +
      '&password=' + encodeURIComponent(CONFIG.senha) + '&action=' + action + (extra || '');
  },

  loadCategories: function (cb) {
    if (CONFIG.tipo === 'lumen' || CONFIG.tipo === 'lista') return Lumen.loadCategories(cb);
    if (CONFIG.tipo === 'm3u') return this.loadM3U(cb);
    httpGet(this.wrap(this.xtreamApi('get_live_categories')), function (err, txt) {
      if (err) return cb('Falha ao falar com o servidor (' + err + ')');
      var list;
      try { list = JSON.parse(txt); } catch (e) { return cb('Resposta inválida do servidor. Confira usuário e senha.'); }
      if (!list || !list.length) return cb('O servidor não retornou categorias. Confira usuário e senha.');
      var cats = [];
      for (var i = 0; i < list.length; i++) {
        cats.push({ id: String(list[i].category_id), name: list[i].category_name, channels: null });
      }
      cb(null, cats);
    });
  },

  loadChannels: function (cat, cb) {
    if (cat.channels) return cb(null, cat.channels);
    if (cat.kind === 'animes') return Vod.loadMore(cat, cb);
    if (CONFIG.tipo === 'lumen' || CONFIG.tipo === 'lista') return Lumen.loadChannels(cat, cb);
    var self = this;
    httpGet(this.wrap(this.xtreamApi('get_live_streams', '&category_id=' + encodeURIComponent(cat.id))), function (err, txt) {
      if (err) return cb('Falha ao carregar canais (' + err + ')');
      var list;
      try { list = JSON.parse(txt); } catch (e) { return cb('Resposta inválida do servidor.'); }
      var ext = (CONFIG.formato === 'ts') ? 'ts' : 'm3u8';
      var chans = [];
      for (var i = 0; i < (list || []).length; i++) {
        var s = list[i];
        var url = self.base() + '/live/' + encodeURIComponent(CONFIG.usuario) + '/' +
          encodeURIComponent(CONFIG.senha) + '/' + s.stream_id + '.' + ext;
        chans.push({ id: 'x' + s.stream_id, num: s.num || (i + 1), name: s.name, url: url, hls: ext === 'm3u8' });
      }
      cat.channels = chans;
      cb(null, chans);
    });
  },

  loadM3U: function (cb) {
    var self = this;
    httpGet(this.wrap(CONFIG.listaM3U), function (err, txt) {
      if (err) return cb('Falha ao baixar a lista (' + err + ')');
      var lines = txt.split(/\r?\n/), groups = {}, order = [], pending = null, n = 0;
      for (var i = 0; i < lines.length; i++) {
        var l = lines[i].replace(/^\s+|\s+$/g, '');
        if (!l) continue;
        if (l.indexOf('#EXTINF') === 0) {
          var g = /group-title="([^"]*)"/i.exec(l);
          var comma = l.lastIndexOf(',');
          pending = { name: comma >= 0 ? l.substring(comma + 1) : 'Canal', group: (g && g[1]) || 'Outros' };
        } else if (l.charAt(0) !== '#' && pending) {
          n++;
          if (!groups[pending.group]) { groups[pending.group] = []; order.push(pending.group); }
          groups[pending.group].push({ id: 'm' + l, num: n, name: pending.name, url: l, hls: self.isHls(l) });
          pending = null;
        }
      }
      if (!n) return cb('A lista está vazia ou em formato desconhecido.');
      var cats = [];
      for (var j = 0; j < order.length; j++) cats.push({ id: 'g' + j, name: order[j], channels: groups[order[j]] });
      cb(null, cats);
    });
  }
};

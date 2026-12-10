/* Animes do Lumen: listas de títulos (em páginas), temporadas/episódios e as fontes de cada
   episódio (Fonte 1, 2, 3...). O vídeo (MP4 ou HLS) passa pela ponte do servidor, que abre os
   links https para a TV de 2013 e confere antes se a fonte responde. */
var Vod = {
  PAGE: 40,
  LISTS: [
    { sort: 'rating', name: 'Mais bem avaliados' },
    { sort: 'new', name: 'Novidades' },
    { sort: 'default', name: 'A a Z' }
  ],

  categories: function () {
    var out = [];
    for (var i = 0; i < this.LISTS.length; i++) {
      out.push({ id: 'a:' + this.LISTS[i].sort, name: this.LISTS[i].name, kind: 'animes', sort: this.LISTS[i].sort, channels: null, total: null });
    }
    return out;
  },

  // Primeira página (ou a próxima) de títulos da lista
  loadMore: function (cat, cb) {
    var have = cat.channels ? cat.channels.length : 0;
    if (cat.loading || (cat.total !== null && have >= cat.total)) return cb(null, cat.channels || []);
    cat.loading = true;
    var q = '/api/tv/v1/series?category=Animes&sort=' + cat.sort + '&offset=' + have + '&limit=' + this.PAGE;
    Lumen.api('GET', q, null, function (err, data) {
      cat.loading = false;
      if (err) return cb(err);
      var list = cat.channels || [], items = data.items || [];
      for (var i = 0; i < items.length; i++) list.push(UI.title(items[i]));
      cat.channels = list;
      cat.total = data.total;
      cb(null, list);
    });
  },

  // Página do título: detalhes + temporadas (séries) ou versões (filmes).
  // Cada episódio vira um item tocável: { id, epId, type:'episode', series, seriesId, season, episode, sources }
  loadTitle: function (t, cb) {
    var movie = t.kind === 'movie';
    Lumen.api('GET', '/api/tv/v1/' + (movie ? 'movies/' : 'series/') + encodeURIComponent(t.id), null, function (err, d) {
      if (err) return cb(err);
      var seasons = [], all = [];
      if (movie) {
        var vs = d.versions || [], ids = [];
        for (var v = 0; v < vs.length; v++) if (vs[v].available !== false) ids.push(vs[v].id);
        for (v = 0; v < vs.length; v++) if (vs[v].available === false) ids.push(vs[v].id);
        if (!ids.length) ids = [d.id];
        all.push({ id: 'e' + d.id, epId: d.id, type: 'episode', isMovie: true, name: d.title, series: d.title,
          seriesId: d.id, sources: ids, versions: vs, idx: 0 });
        return cb(null, d, [], all);
      }
      var list = (d.seasons || []).slice().sort(function (a, b) {
        return (a.number === 0 ? 999 : a.number) - (b.number === 0 ? 999 : b.number);
      });
      for (var s = 0; s < list.length; s++) {
        var eps = [], src = list[s].episodes || [];
        for (var e = 0; e < src.length; e++) {
          var ep = src[e], n = list[s].number;
          var item = { id: 'e' + ep.id, epId: ep.id, type: 'episode', series: d.title, seriesId: d.id,
            season: ep.season !== undefined ? ep.season : n, episode: ep.episode, title: ep.title, audio: ep.audio,
            name: (n ? 'T' + n + ' · ' : 'Especial · ') + 'Ep ' + pad(ep.episode) + (ep.title ? ' · ' + ep.title : ''),
            sources: (ep.sources && ep.sources.length) ? ep.sources : [ep.id], off: ep.available === false };
          item.idx = all.length;
          eps.push(item); all.push(item);
        }
        if (eps.length) seasons.push({ number: list[s].number, name: list[s].number ? 'Temporada ' + list[s].number : 'Especiais', eps: eps });
      }
      if (!all.length) return cb('Este título ainda não tem episódios.');
      cb(null, d, seasons, all);
    });
  },

  // Próximo episódio de verdade: número diferente e, se houver, no mesmo áudio (Dublado/Legendado)
  nextOf: function (all, idx) {
    var cur = all[idx], alt = -1;
    for (var i = idx + 1; i < all.length; i++) {
      var e = all[i];
      if (e.season === cur.season && e.episode === cur.episode) continue;
      if (!cur.audio || e.audio === cur.audio) return i;
      if (alt < 0) alt = i;
    }
    return alt;
  },

  bridge: function () { return Platform.isTV ? (CONFIG.proxyBase || '') : ''; },

  // Uma fonte do episódio -> link que a TV toca. cb(erro, {url, hls})
  resolveSource: function (sourceId, cb) {
    var self = this;
    Lumen.api('POST', '/api/tv/v1/play', { id: sourceId, check: true }, function (err, info) {
      if (err) return cb(err);
      var cands = [info].concat(info.backups || []), i = 0;
      var next = function () {
        while (i < cands.length && (!cands[i] || !cands[i].url || cands[i].streamType === 'embed')) i++;
        if (i >= cands.length) return cb('Fonte indisponível');
        var l = cands[i++];
        var isHls = l.streamType === 'hls' || Source.isHls(l.url);
        if (isHls) return cb(null, Source.link(l.url, true, l.userAgent, l.referrer));
        // MP4: a ponte registra, confere e devolve um endereço curto
        var q = self.bridge() + '/reg?u=' + encodeURIComponent(l.url) +
          (l.userAgent ? '&ua=' + encodeURIComponent(l.userAgent) : '') + (l.referrer ? '&ref=' + encodeURIComponent(l.referrer) : '');
        httpGet(q, function (e2, txt) {
          var r = null;
          try { r = JSON.parse(txt); } catch (x) {}
          if (e2 || !r || !r.ok) return next();
          cb(null, { url: r.url, hls: false });
        });
      };
      next();
    });
  }
};

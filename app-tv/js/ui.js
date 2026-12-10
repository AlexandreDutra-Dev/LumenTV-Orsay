/* Peças de tela usadas por todas as telas: cartões (capa/logo), fileiras e imagens. */
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function pad(n) { return (n < 10 ? '0' : '') + n; }
// ms -> "12:34" ou "1:02:03"
function clock(ms) {
  var t = Math.floor((ms || 0) / 1000), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  return (h ? h + ':' + pad(m) : m) + ':' + pad(s);
}

var UI = {
  // Imagem pela ponte do servidor (a TV de 2013 não abre https moderno). Capas do TMDB vêm
  // menores (w185) para carregar rápido; o fundo da página do anime vem em w780.
  img: function (url, big) {
    if (!url) return '';
    url = String(url);
    if (/image\.tmdb\.org\/t\/p\/w\d+/.test(url)) url = url.replace(/\/t\/p\/w\d+/, big ? '/t/p/w780' : '/t/p/w185');
    if (Platform.isTV && !/^https:/i.test(url)) return url;
    return (Platform.isTV ? (CONFIG.proxyBase || '') : '') + '/i?u=' + encodeURIComponent(url);
  },

  // Logo de canal: sempre pela ponte, que entrega uma miniatura pequena. Algumas listas trazem logos
  // de 1920x1080 ou maiores, e a TV de 2013 trava abrindo essas imagens a cada tecla.
  logo: function (url) {
    if (!url) return '';
    var base = Platform.isTV ? (CONFIG.proxyBase || '') : '';
    if (Platform.isTV && !base) return String(url);
    return base + '/i?t=1&u=' + encodeURIComponent(String(url));
  },

  // Título do Lumen (filme/série) -> item de cartão
  title: function (t, sub, frac) {
    return { t: 'title', kind: t.kind || 'series', id: t.id, title: t.title, pic: t.poster,
      sub: sub !== undefined ? sub : (t.year ? String(t.year) : ''), frac: frac || 0, off: t.available === false };
  },

  // Canal -> item de cartão (logo)
  chan: function (ch) { return { t: 'chan', title: ch.name, pic: ch.logo, logo: true, ch: ch }; },

  card: function (it, cur, wide) {
    var c = 'card' + (cur ? ' cur' : '') + (it.off ? ' off' : '') + (it.logo ? ' logo' : '') + (wide ? ' wide' : '');
    var pic = it.pic ? '<img src="' + esc(it.logo ? UI.logo(it.pic) : UI.img(it.pic)) + '">' : '<span class="ph">' + esc(it.title) + '</span>';
    var bar = it.frac > 0 ? '<div class="bar"><i style="width:' + Math.max(4, Math.round(it.frac * 100)) + '%"></i></div>' : '';
    if (it.ch) bar += UI.badge(Lumen.quality(it.ch));
    return '<div class="' + c + '"><div class="pic">' + pic + bar + '</div><div class="ct">' + esc(it.title) + '</div>' +
      '<div class="cs">' + esc(it.sub || '') + '</div></div>';
  },

  // Cartões visíveis de uma fileira (de "top" a top+n), com o "cur" destacado (-1 = nenhum)
  strip: function (items, cur, top, n, wide) {
    var h = '';
    for (var i = top; i < items.length && i < top + n; i++) h += this.card(items[i], i === cur, wide);
    return h;
  },

  // Primeira posição visível para que "i" apareça numa janela de "n"
  scroll: function (i, top, n) {
    if (i < top) return i;
    if (i >= top + n) return i - n + 1;
    return top;
  },

  // Selo de qualidade do canal (altura medida pela ponte): FULL HD / HD / SD
  badge: function (h) {
    if (!h) return '';
    return h >= 1000 ? '<span class="q">FULL HD</span>' : h >= 700 ? '<span class="q hd">HD</span>' : '<span class="q sd">SD</span>';
  },

  // Imagem grande por trás do topo (destaque do Início e página do anime). Sem url: esconde.
  // curto: só atrás da parte de cima (página do anime, que tem a lista de episódios embaixo)
  fundo: function (url, curto) {
    var f = document.getElementById('fundo'), s = document.getElementById('fundoSombra');
    f.className = s.className = curto ? 'curto' : '';
    var src = url ? UI.img(url, true) : '';
    if (!src) { f.style.display = 'none'; s.style.display = 'none'; UI.fundoUrl = ''; return; }
    if (UI.fundoUrl !== src) { UI.fundoUrl = src; f.src = src; }
    f.style.display = 'block'; s.style.display = 'block';
  },

  tela: function () { return document.getElementById('tela'); },
  footer: function (t) { document.getElementById('footer').innerHTML = t; }
};

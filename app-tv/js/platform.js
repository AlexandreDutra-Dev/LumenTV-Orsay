/* Camada de plataforma: Samsung Orsay (TV 2013) ou navegador do PC (para testes).
   Escrito em ES5 puro: o navegador da TV é de 2013. */
var Platform = {
  isTV: false,
  widgetAPI: null,
  pluginAPI: null,
  tvKey: null,
  player: null,
  video: null,
  K: {},
  onState: null, // callback(texto) para mostrar "Carregando...", erro etc.
  onStart: null, // o vídeo começou a tocar

  init: function () {
    this.isTV = (typeof Common !== 'undefined' && Common.API && Common.API.Widget);
    if (this.isTV) {
      this.widgetAPI = new Common.API.Widget();
      this.tvKey = new Common.API.TVKeyValue();
      this.pluginAPI = new Common.API.Plugin();
      var t = this.tvKey;
      this.K = {
        LEFT: t.KEY_LEFT, RIGHT: t.KEY_RIGHT, UP: t.KEY_UP, DOWN: t.KEY_DOWN,
        ENTER: t.KEY_ENTER, RETURN: t.KEY_RETURN, EXIT: t.KEY_EXIT,
        CH_UP: t.KEY_CH_UP, CH_DOWN: t.KEY_CH_DOWN, PRECH: t.KEY_PRECH,
        RED: t.KEY_RED, GREEN: t.KEY_GREEN, INFO: t.KEY_INFO,
        FF: t.KEY_FF, RW: t.KEY_RW, PLAY: t.KEY_PLAY, PAUSE: t.KEY_PAUSE, STOP: t.KEY_STOP,
        VOL_UP: t.KEY_VOL_UP, VOL_DOWN: t.KEY_VOL_DOWN, MUTE: t.KEY_MUTE,
        NUMS: [t.KEY_0, t.KEY_1, t.KEY_2, t.KEY_3, t.KEY_4, t.KEY_5, t.KEY_6, t.KEY_7, t.KEY_8, t.KEY_9]
      };
      this.player = document.getElementById('pluginPlayer');
      this.player.OnBufferingStart = 'Platform_onBufStart';
      this.player.OnBufferingComplete = 'Platform_onBufDone';
      this.player.OnRenderingComplete = 'Platform_onEnd';
      this.player.OnConnectionFailed = 'Platform_onFail';
      this.player.OnNetworkDisconnected = 'Platform_onFail';
      this.player.OnStreamNotFound = 'Platform_onFail';
      this.player.OnRenderError = 'Platform_onFail';
      this.player.OnCurrentPlayTime = 'Platform_onTime';
      this.player.OnStreamInfoReady = 'Platform_onInfo';
      try { this.player.SetDisplayArea(0, 0, 960, 540); } catch (e) {}
      // Começa a mostrar o vídeo com menos carregado (cerca de 2 s de vídeo em 1080p): abre mais rápido.
      // Se a TV não aceitar, fica o padrão dela.
      try { this.player.SetInitialBuffer(1536 * 1024); } catch (e) {}
      try { this.player.SetPendingBuffer(1024 * 1024); } catch (e) {}
      this.audio = document.getElementById('pluginAudio');
      this.widgetAPI.sendReadyEvent();
      // Volume/mudo: devolve as teclas para a própria TV (barra de volume normal da Samsung).
      // Cada chamada no seu try (antes, se a primeira falhasse, as outras nem rodavam) e de novo
      // depois de 1 s e 4 s, porque o plugin às vezes ainda não está pronto quando o app abre.
      // Se mesmo assim as teclas chegarem ao app, ele mesmo muda o volume (Platform.volume).
      var self = this;
      var liberar = function () {
        try { document.getElementById('pluginObjectNNavi').SetBannerState(1); } catch (e) {}
        try { self.pluginAPI.unregistKey(t.KEY_VOL_UP); } catch (e) {}
        try { self.pluginAPI.unregistKey(t.KEY_VOL_DOWN); } catch (e) {}
        try { self.pluginAPI.unregistKey(t.KEY_MUTE); } catch (e) {}
      };
      liberar();
      setTimeout(liberar, 1000);
      setTimeout(liberar, 4000);
    } else {
      // Navegador do PC: teclado simula o controle remoto
      this.K = {
        LEFT: 37, RIGHT: 39, UP: 38, DOWN: 40, ENTER: 13, RETURN: 8, EXIT: 27,
        CH_UP: 33, CH_DOWN: 34, PRECH: 80, RED: 82, GREEN: 71, INFO: 73,
        FF: 190, RW: 188, PLAY: 75, PAUSE: 75, STOP: 83,
        NUMS: [48, 49, 50, 51, 52, 53, 54, 55, 56, 57]
      };
      this.video = document.getElementById('browserVideo');
      var obj = document.getElementById('pluginPlayer');
      if (obj) obj.style.display = 'none';
      document.addEventListener('keydown', function (e) { App.onKey(e); }, false);
    }
    document.getElementById('anchor').focus();
  },

  // Impede que VOLTAR feche o app
  block: function (event) {
    if (this.isTV) { try { this.widgetAPI.blockNavigation(event); } catch (e) {} }
    if (event && event.preventDefault) event.preventDefault();
  },

  // startSec: continuar de onde parou (episódios)
  play: function (url, isHls, startSec) {
    this.stop();
    this.paused = false; this.time = 0; this.duration = 0;
    if (this.isTV) {
      var u = isHls ? url + '|COMPONENT=HLS' : url;
      if (startSec > 0) { try { this.player.ResumePlay(u, startSec); return; } catch (e) {} }
      this.player.Play(u);
    } else {
      // No PC só simulamos (o Chrome não toca HLS/TS nativamente)
      window.__lastPlayed = url;
      if (this.onState) this.onState('(simulação no PC) tocando: ' + url, 3000);
      setTimeout(function () { if (Platform.onStart) Platform.onStart(); }, 0);
    }
  },

  stop: function () {
    if (this.isTV) { try { this.player.Stop(); } catch (e) {} }
  },

  paused: false, time: 0, duration: 0,

  // Avança (+) ou volta (-) em segundos
  jump: function (sec) {
    if (!this.isTV) { this.time = Math.max(0, this.time + sec * 1000); return; }
    try { if (sec > 0) this.player.JumpForward(sec); else this.player.JumpBackward(-sec); } catch (e) {}
  },

  // Volume pelo plugin de áudio da Samsung (só quando a TV não pegou as teclas sozinha).
  // dir: +1 sobe, -1 desce, 0 liga/desliga o mudo. Devolve { vol, mute } ou null.
  volume: function (dir) {
    var a = this.audio;
    if (!this.isTV || !a) return null;
    try {
      if (dir === 0) a.SetUserMute(a.GetUserMute() ? 0 : 1);
      else {
        if (a.GetUserMute()) a.SetUserMute(0);
        a.SetVolumeWithKey(dir > 0 ? 0 : 1); // 0 = sobe, 1 = desce
      }
      return { vol: Number(a.GetVolume()) || 0, mute: !!a.GetUserMute() };
    } catch (e) { return null; }
  },

  togglePause: function () {
    this.paused = !this.paused;
    if (!this.isTV) return;
    try { if (this.paused) this.player.Pause(); else this.player.Resume(); } catch (e) {}
  }
};

// O plugin da Samsung chama funções globais pelo nome
function Platform_onBufStart() { if (Platform.onState) Platform.onState('Carregando...', 0); }
function Platform_onBufDone() { if (Platform.onState) Platform.onState('', 0); if (Platform.onStart) Platform.onStart(); }
function Platform_onEnd() {
  if (Platform.onEnd && Platform.onEnd()) return; // episódio: passa para o próximo
  if (Platform.onState) Platform.onState('Transmissão encerrada', 4000);
}
function Platform_onTime(ms) {
  Platform.time = Number(ms) || 0;
  if (Platform.time > 0 && Platform.onStart) Platform.onStart(); // o vídeo está andando
  if (Platform.onTime) Platform.onTime(Platform.time);
}
function Platform_onInfo() { try { Platform.duration = Number(Platform.player.GetDuration()) || 0; } catch (e) {} }
function Platform_onFail() {
  // Tenta a próxima fonte; só avisa quando não sobrar nenhuma
  if (Platform.onFail && Platform.onFail()) return;
  if (Platform.onState) Platform.onState('Não foi possível abrir este canal', 5000);
}

var Store = {
  get: function (k, def) {
    try { var v = window.localStorage.getItem('mtv_' + k); return v ? JSON.parse(v) : def; }
    catch (e) { return (Store.mem[k] !== undefined) ? Store.mem[k] : def; }
  },
  set: function (k, v) {
    Store.mem[k] = v;
    try { window.localStorage.setItem('mtv_' + k, JSON.stringify(v)); } catch (e) {}
  },
  mem: {}
};

function httpGet(url, cb) {
  httpReq('GET', url, null, null, function (err, txt) { cb(err, txt); });
}

// cb(erro, texto, status). erro é null só para 2xx.
function httpReq(method, url, headers, body, cb) {
  var xhr = new XMLHttpRequest();
  var done = false;
  var timer = setTimeout(function () {
    if (done) return; done = true; try { xhr.abort(); } catch (e) {}
    cb('tempo esgotado', '', 0);
  }, 30000);
  xhr.onreadystatechange = function () {
    if (xhr.readyState !== 4 || done) return;
    done = true; clearTimeout(timer);
    if (xhr.status >= 200 && xhr.status < 300) cb(null, xhr.responseText, xhr.status, xhr);
    else cb('erro HTTP ' + xhr.status, xhr.responseText, xhr.status, xhr);
  };
  xhr.open(method, url, true);
  for (var h in (headers || {})) if (headers.hasOwnProperty(h)) xhr.setRequestHeader(h, headers[h]);
  xhr.send(body);
}

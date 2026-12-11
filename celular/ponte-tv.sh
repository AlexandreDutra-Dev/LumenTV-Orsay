#!/usr/bin/env bash
# Liga, desliga e acompanha a ponte do Lumen TV no celular (Termux).
#   ponte-tv            liga (ou mostra que já está ligada)
#   ponte-tv parar      desliga
#   ponte-tv status     diz se está ligada e o endereço para colocar no app da TV
#   ponte-tv log        últimas linhas do registro
#   ponte-tv atualizar  baixa a lista de canais agora
DIR="$(cd "$(dirname "$0")" && pwd)"
LOG="$DIR/ponte.log"
PORTA="$(grep -oE '"porta": *[0-9]+' "$DIR/config-ponte.json" 2>/dev/null | grep -oE '[0-9]+$')"; PORTA="${PORTA:-8090}"

vivo() { [ -f "$DIR/$1.pid" ] && kill -0 "$(cat "$DIR/$1.pid")" 2>/dev/null; }

# IP do celular no Wi-Fi. O Android novo esconde isso dos apps; se não der, mostra onde ver.
meu_ip() {
  local s
  s="$( (ifconfig wlan0 || /system/bin/ifconfig wlan0) 2>/dev/null | grep -oE 'inet (addr:)?([0-9]{1,3}\.){3}[0-9]{1,3}' | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | head -n 1)"
  echo "$s"
}

endereco() {
  local ip
  ip="$(meu_ip)"
  if [ -n "$ip" ]; then
    echo "Endereço da ponte para o app da TV:  http://$ip:$PORTA"
  else
    echo "Endereço da ponte para o app da TV:  http://IP-DO-CELULAR:$PORTA"
    echo "  (veja o IP em Configurações > Wi-Fi > rede conectada > Avançado > Endereço IP)"
  fi
}

atualizar() {
  local url novo n
  url="$(grep -vE '^\s*(#|$)' "$DIR/lista-url.txt" 2>/dev/null | head -n 1 | tr -d '\r ')"
  [ -n "$url" ] || { echo "Sem endereço em lista-url.txt: a lista não é atualizada sozinha."; return 0; }
  novo="$DIR/canais-novo.m3u"
  if ! curl -fsSL --retry 3 --max-time 120 "$url" -o "$novo"; then
    rm -f "$novo"; echo "$(date '+%d/%m %H:%M') lista: falhou o download, mantive a atual"; return 1
  fi
  n="$(grep -c '^#EXTINF' "$novo" || true)"
  if ! head -c 200 "$novo" | grep -q '#EXTM3U' || [ "${n:-0}" -lt 1 ]; then
    rm -f "$novo"; echo "$(date '+%d/%m %H:%M') lista: o arquivo baixado não é uma lista M3U, mantive a atual"; return 1
  fi
  if [ -f "$DIR/canais.m3u" ] && cmp -s "$novo" "$DIR/canais.m3u"; then
    rm -f "$novo"; echo "$(date '+%d/%m %H:%M') lista: sem mudanças ($n canais)"; return 0
  fi
  [ -f "$DIR/canais.m3u" ] && mv -f "$DIR/canais.m3u" "$DIR/canais-anterior.m3u"
  mv -f "$novo" "$DIR/canais.m3u"
  echo "$(date '+%d/%m %H:%M') lista: atualizada ($n canais)"
}

# Fica rodando em segundo plano: religa a ponte se ela cair e atualiza a lista uma vez por dia
laco() {
  ( while true; do sleep 86400 & echo $! > "$DIR/espera.pid"; wait $!; atualizar >> "$LOG" 2>&1; done ) &
  echo $! > "$DIR/atualizador.pid"
  ( sleep 5; atualizar >> "$LOG" 2>&1 ) &
  cd "$DIR" || exit 1
  while true; do
    # registro com no máximo ~2 MB
    [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 2000000 ] && tail -n 2000 "$LOG" > "$LOG.tmp" && mv -f "$LOG.tmp" "$LOG"
    CONFIG="$DIR/config-ponte.json" SO_PONTE=1 node servidor.js >> "$LOG" 2>&1 &
    echo $! > "$DIR/node.pid"
    wait $!
    echo "$(date '+%d/%m %H:%M') a ponte parou; religando em 5 s" >> "$LOG"
    sleep 5
  done
}

case "${1:-ligar}" in
  ligar)
    if vivo laco; then echo "A ponte já está ligada."; endereco; exit 0; fi
    command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock   # não deixa o Android pausar a ponte
    nohup bash "$0" _laco > /dev/null 2>&1 &
    echo $! > "$DIR/laco.pid"
    sleep 3
    if vivo node; then echo "Ponte ligada."; else echo "A ponte não ligou. Veja: ponte-tv log"; exit 1; fi
    endereco
    ;;
  _laco) laco ;;
  parar)
    for p in laco atualizador espera node; do vivo "$p" && kill "$(cat "$DIR/$p.pid")" 2>/dev/null; rm -f "$DIR/$p.pid"; done
    command -v termux-wake-unlock >/dev/null 2>&1 && termux-wake-unlock
    echo "Ponte desligada."
    ;;
  status)
    if vivo node; then echo "Ponte ligada."; endereco; else echo "Ponte desligada. Para ligar: ponte-tv"; fi
    ;;
  log) tail -n "${2:-40}" "$LOG" 2>/dev/null || echo "Ainda não há registro." ;;
  atualizar) atualizar ;;
  *) sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//' ;;
esac

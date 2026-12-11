#!/usr/bin/env bash
# Instala (ou atualiza) a ponte do Lumen TV num celular Android, dentro do Termux.
# A ponte fica na porta 8090; a TV toca os canais através dela, sem precisar do PC.
#
# Uso, dentro do Termux:
#   curl -fsSL https://raw.githubusercontent.com/AlexandreDutra-Dev/LumenTV-Orsay/main/celular/instalar-ponte.sh | bash
#
# Rodar de novo atualiza os arquivos da ponte e mantém a sua lista de canais.
set -eu

REPO_TAR="${PONTE_TAR:-https://github.com/AlexandreDutra-Dev/LumenTV-Orsay/archive/refs/heads/main.tar.gz}"
LISTA_PADRAO="https://raw.githubusercontent.com/Lu-a-png/Lista-IPTV/main/Canais.m3u"
DIR="${PONTE_DIR:-$HOME/ponte-tv}"
PORTA="${PONTE_PORTA:-8090}"

msg() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
erro() { printf '\n\033[1;31mERRO: %s\033[0m\n' "$*" >&2; exit 1; }

# ---------- 1. Node.js ----------
node_ok() { command -v node >/dev/null 2>&1 && node -e 'process.exit(+process.versions.node.split(".")[0] >= 18 ? 0 : 1)' 2>/dev/null; }
if ! node_ok; then
  command -v pkg >/dev/null 2>&1 || erro "Este script é para o Termux (Android). Num PC, use o LIGAR-SERVIDOR.bat."
  msg "Instalando o Node.js (pode levar alguns minutos)"
  yes | pkg upgrade -y || true   # Termux recém-instalado precisa atualizar antes
  pkg install -y nodejs-lts
  node_ok || erro "O Node.js não foi instalado. Rode de novo este comando."
fi
msg "Node.js $(node -v) pronto"

# ---------- 2. Arquivos da ponte ----------
msg "Baixando a ponte do GitHub"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl -fsSL --retry 3 "$REPO_TAR" -o "$TMP/ponte.tar.gz" || erro "Não consegui baixar do GitHub. O celular está com internet?"
tar -xzf "$TMP/ponte.tar.gz" -C "$TMP"
SRC="$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
[ -f "$SRC/servidor.js" ] || erro "O arquivo baixado não tem a ponte (servidor.js)."
mkdir -p "$DIR"
cp "$SRC/servidor.js" "$SRC/guia.js" "$DIR/"
rm -rf "$DIR/app-tv"
cp -r "$SRC/app-tv" "$DIR/app-tv"
cp "$SRC/celular/ponte-tv.sh" "$DIR/ponte-tv.sh"
chmod 700 "$DIR/ponte-tv.sh"

[ -f "$DIR/config-ponte.json" ] || printf '{\n  "nomeApp": "Lumen TV",\n  "porta": %s\n}\n' "$PORTA" > "$DIR/config-ponte.json"
if [ ! -f "$DIR/lista-url.txt" ]; then
  cat > "$DIR/lista-url.txt" <<EOF
# Endereço da lista de canais que a ponte baixa ao ligar e depois uma vez por dia.
# Para usar outra lista, troque o endereço abaixo. Para não atualizar sozinho, apague a linha.
$LISTA_PADRAO
EOF
fi

# ---------- 3. Comando "ponte-tv" e partida automática ----------
BIN="${PREFIX:-/usr/local}/bin"
if [ -d "$BIN" ] && [ -w "$BIN" ]; then
  printf '#!%s\nexec bash "%s/ponte-tv.sh" "$@"\n' "$(command -v bash)" "$DIR" > "$BIN/ponte-tv"
  chmod 700 "$BIN/ponte-tv"
fi
# Termux:Boot: liga a ponte sozinha quando o celular reinicia
mkdir -p "$HOME/.termux/boot"
printf '#!%s\nbash "%s/ponte-tv.sh" ligar\n' "$(command -v bash)" "$DIR" > "$HOME/.termux/boot/ponte-tv"
chmod 700 "$HOME/.termux/boot/ponte-tv"

# ---------- 4. Lista de canais ----------
if [ ! -f "$DIR/canais.m3u" ]; then
  msg "Baixando a lista de canais"
  bash "$DIR/ponte-tv.sh" atualizar || true
fi

# ---------- 5. Liga ----------
bash "$DIR/ponte-tv.sh" parar >/dev/null 2>&1 || true
bash "$DIR/ponte-tv.sh" ligar

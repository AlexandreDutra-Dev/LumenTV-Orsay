@echo off
rem Baixa (ou atualiza) a lista de canais do projeto Lista IPTV: https://github.com/Lu-a-png/Lista-IPTV
cd /d "%~dp0"
echo Baixando a lista de canais...
curl.exe -fL --retry 2 -o canais-novo.m3u "https://raw.githubusercontent.com/Lu-a-png/Lista-IPTV/main/Canais.m3u"
if errorlevel 1 (
  echo.
  echo Nao consegui baixar a lista. Confira a internet e tente de novo.
  if exist canais-novo.m3u del canais-novo.m3u
  pause
  exit /b 1
)
move /y canais-novo.m3u canais.m3u >nul
echo.
echo Pronto! A lista foi salva como canais.m3u nesta pasta.
echo Se a ponte ja estiver ligada, ela usa a lista nova sozinha. Na TV, feche e abra o app.
pause

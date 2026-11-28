@echo off
cd /d "%~dp0"
where node >nul 2>nul
if not errorlevel 1 (
  node scripts\serve.mjs --open
  if errorlevel 1 pause
  exit /b
)
where py >nul 2>nul
if not errorlevel 1 (
  echo Abra http://127.0.0.1:4173 no navegador. Ctrl+C encerra.
  py -3 -m http.server 4173 --bind 127.0.0.1 --directory dist
  if errorlevel 1 pause
  exit /b
)
echo Instale Node.js 22 LTS ou Python 3 para executar o jogo.
pause

#!/bin/sh
cd "$(dirname "$0")" || exit 1
if command -v node >/dev/null 2>&1; then
  exec node scripts/serve.mjs --open
fi
if command -v python3 >/dev/null 2>&1; then
  echo 'ExploraStruct — abra http://127.0.0.1:4173 no navegador. Ctrl+C encerra.'
  exec python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
fi
echo 'Instale Node.js 22 LTS ou Python 3 para servir o jogo localmente.' >&2
exit 1

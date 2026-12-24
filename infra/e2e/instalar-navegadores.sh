#!/usr/bin/env bash
# Chromium e WebKit do Playwright, com os pacotes de sistema deles (~140 MB de apt).
#
# O apt só desiste de espelho fora do ar, nunca de espelho lento. Em 24/12/2026 o da Azure entregou
# 85 kB/s e o e2e bateu nos 25 minutos do job baixando pacote, sem rodar um teste (#744). O normal
# são 35 s: passou de 4 min, sai o espelho da Azure e tenta de novo. O que já baixou o apt aproveita.
set -euo pipefail
cd "$(dirname "$0")/../.."

# `sudo` por fora do `timeout`: o apt roda como root, e só root consegue pará-lo.
pacotes() {
  sudo timeout --kill-after=10 "$1" "$(command -v node)" node_modules/playwright/cli.js install-deps chromium webkit
}

if ! pacotes "${1:-4m}"; then
  echo "::warning::apt lento ou fora do ar; tentando sem o espelho da Azure"
  sudo sed -i '/azure\.archive/d' /etc/apt/apt-mirrors.txt
  sudo dpkg --configure -a
  pacotes 8m
fi

npm --workspace apps/web exec -- playwright install chromium webkit

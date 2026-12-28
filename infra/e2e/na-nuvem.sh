#!/usr/bin/env bash
# Roda o e2e numa sessao na nuvem (ou em qualquer Linux com Docker) ANTES do push, com o mesmo
# banco, a mesma semente e o mesmo build do CI. Um erro aqui custa um minuto; no PR, dez.
#
#   bash infra/e2e/na-nuvem.sh e2e/painel-jornada-funil.spec.ts   # so estes arquivos
#   SEM_BUILD=1 bash infra/e2e/na-nuvem.sh e2e/x.spec.ts          # so o spec mudou: usa o ultimo build
#   bash infra/e2e/na-nuvem.sh                                    # conferencias SQL, integracao e a suite inteira
#
# O banco fica de pe entre as rodadas e e montado de novo quando uma migracao ou a semente muda.
# NOVO=1 forca: use quando o teste anterior deixou dado que atrapalha.
#
# So o CI prova o WebKit e `painel-cartao-compartilhavel` (o servidor busca um emoji numa CDN que a
# rede da sessao barra; aqui ele falha sempre). O resto da suite passa: 387 testes em 6 minutos.
set -euo pipefail

raiz=$(cd "$(dirname "$0")/../.." && pwd)
cd "$raiz"
guardado=${E2E_ESTADO:-$HOME/.cache/girumo-e2e}
mkdir -p "$guardado"
host=girumo-e2e-local.supabase.co

# O banco responde nesta maquina: o proxy da sessao nao pode ficar no meio.
export NO_PROXY="${NO_PROXY:+$NO_PROXY,}$host" no_proxy="${no_proxy:+$no_proxy,}$host"

if ! docker info >/dev/null 2>&1; then
  sudo -E nohup dockerd >"$guardado/dockerd.log" 2>&1 &
  for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 1; done
  docker info >/dev/null 2>&1 || { tail -20 "$guardado/dockerd.log"; echo "o Docker nao subiu"; exit 1; }
fi

# --- banco ---
# Impressao do que monta o banco: a ordem, cada migracao, os objetos da nuvem, as opcoes do Supabase e a semente.
marca=$({ cat deploy/supabase/apply-order.txt infra/e2e/*.sql infra/e2e/*.txt infra/e2e/subir-banco-local.sh infra/e2e/supabase/config.toml apps/web/scripts/semear-e2e-local.ts
  grep -vE '^\s*(#|$)' deploy/supabase/apply-order.txt | tr -d '\r' | xargs cat; } | sha256sum | cut -d' ' -f1)
de_pe() { curl -sSf -o /dev/null --max-time 5 --cacert "${NODE_EXTRA_CA_CERTS:-}" "https://$host/auth/v1/health" -H "apikey: ${SUPABASE_ANON_KEY:-}" 2>/dev/null; }

if [ -s "$guardado/env" ]; then set -a; . "$guardado/env"; set +a; fi
if [ -n "${NOVO:-}" ] || [ "$(cat "$guardado/marca" 2>/dev/null)" != "$marca" ] || ! de_pe; then
  rm -f "$guardado/marca" "$guardado/env"
  # Docker Hub direto: a rede da sessao barra os outros dois registros, e o CLI perde um minuto tentando.
  export SUPABASE_TELEMETRY_DISABLED=1 SUPABASE_INTERNAL_IMAGE_REGISTRY="${SUPABASE_INTERNAL_IMAGE_REGISTRY:-docker.io}"
  npx --yes "${SUPABASE_CLI:-supabase@2.122.1}" stop --workdir infra/e2e --no-backup >/dev/null 2>&1 || true
  pkill -f infra/e2e/supabase-do-navegador.mjs || true
  portas=$(cat /proc/sys/net/ipv4/ip_local_reserved_ports)
  [[ ",$portas," == *,54320-54329,* ]] ||
    sudo sysctl -q -w "net.ipv4.ip_local_reserved_ports=${portas:+$portas,}54320-54329"
  GITHUB_ENV="$guardado/env" bash infra/e2e/subir-banco-local.sh
  set -a; . "$guardado/env"; set +a
  npm --workspace apps/web exec tsx -- scripts/semear-e2e-local.ts
  echo "$marca" >"$guardado/marca"
fi

# --- app: os mesmos valores do passo "Ambiente do app" em .github/actions/suite-e2e ---
export HUBFLOW_USE_SUPABASE=1 NEXT_PUBLIC_APP_ENV=development NEXT_PUBLIC_APP_URL=http://localhost:3000
export NEXT_PUBLIC_SUPABASE_ANON_KEY="$SUPABASE_ANON_KEY"
export ENGINE_TOKEN=ci-sem-engine-nao-usado CRON_SECRET=ci-sem-cron-nao-usado
export RASTREIO_DOC_PEPPER=ci-pepper-do-rastreio-so-para-o-e2e-000000

[ $# -gt 0 ] || bash infra/e2e/conferencias-sql.sh
[ $# -gt 0 ] || RUNNER_TEMP="$guardado" bash infra/e2e/integracao.sh
# SEM_BUILD=1 so vale sobre um build daqui: o `npm run build` comum sai sem as variaveis do banco de teste, e a
# suite falha sem motivo. A marca mora no .next, que todo build novo esvazia.
feito=apps/web/.next/do-e2e
if [ "${SEM_BUILD:-0}" = 1 ] && [ ! -e "$feito" ]; then
  echo "SEM_BUILD=1: o ultimo build nao e deste script; montando de novo"
  SEM_BUILD=0
fi
if [ "${SEM_BUILD:-0}" != 1 ]; then
  npm run web:build
  touch "$feito"
fi

# O servidor guarda em disco o que leu do banco. No CI ele nasce vazio; aqui a rodada anterior deixa resposta velha.
rm -rf apps/web/.next/cache/fetch-cache

export CI=1 E2E_WEB_COMMAND="npm run start"
[ -n "${E2E_CHROMIUM:-}" ] || [ ! -x /opt/pw-browsers/chromium ] || export E2E_CHROMIUM=/opt/pw-browsers/chromium
# Os arquivos vem antes: `--project` engole tudo o que vier depois dele.
npm --workspace apps/web exec -- playwright test "$@" --trace off --reporter list --project chromium --project chromium-admin

#!/usr/bin/env bash
# Sobe um Supabase so desta rodada (Docker), e aplica nele a cadeia inteira de
# deploy/supabase/apply-order.txt, que ja inclui a migracao do proprio PR.
# Sem segredo: as chaves sao as de demonstracao do CLI, lidas de `supabase status`.
set -euo pipefail

SUPABASE_CLI=${SUPABASE_CLI:-supabase@2.122.1}
raiz=$(cd "$(dirname "$0")/../.." && pwd)
cd "$raiz"

export SUPABASE_TELEMETRY_DISABLED=1
npx --yes "$SUPABASE_CLI" start --workdir infra/e2e

estado=$(npx --yes "$SUPABASE_CLI" status --workdir infra/e2e -o json)
banco=$(jq -er .DB_URL <<<"$estado")

# `postgres` nao e superusuario na imagem do Supabase, igual a nuvem: e o mesmo papel com
# que a Management API aplica as migracoes em dev e em prod.
#
# Um `-c` com o arquivo inteiro, e nao `-f`: vai como UMA consulta, numa transacao
# implicita so, que e como `infra/scripts/apply-migrations.ts` manda.
inicio=$SECONDS
total=0
erro=$(mktemp)
aplicar() {
  if ! psql "$banco" -X -q -v ON_ERROR_STOP=1 -c "$(cat "$1")" >/dev/null 2>"$erro"; then
    echo "::error::migracao falhou no banco local: $1"
    cat "$erro"
    exit 1
  fi
  total=$((total + 1))
}

aplicar infra/e2e/objetos-da-nuvem.sql
while IFS= read -r arquivo; do
  arquivo=${arquivo%$'\r'}
  case $arquivo in ''|'#'*) continue ;; esac
  while read -r fora antes; do
    if [ "$antes" = "$arquivo" ]; then aplicar "$fora"; fi
  done < <(grep -v '^#' infra/e2e/fora-da-ordem.txt)
  aplicar "$arquivo"
done < deploy/supabase/apply-order.txt
echo "$total arquivos SQL aplicados em $((SECONDS - inicio))s"

# O PostgREST guarda o schema em cache.
psql "$banco" -X -q -c "notify pgrst, 'reload schema'"

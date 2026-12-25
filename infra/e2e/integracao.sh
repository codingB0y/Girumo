#!/usr/bin/env bash
# Testes de integracao das stores (`*.integration.test.ts`), contra o banco apontado por
# E2E_SUPABASE_URL (o local, no PR) ou SUPABASE_URL (o de dev, no diario). Sao os unicos que provam leitura acima do teto de 1000 linhas do PostgREST,
# que corta SEM erro (PRs #300 e #337). No `verify` eles se pulam: la nao ha banco.
#
# O tenant e aquele em que o usuario de E2E cai ao logar: a rota de login pega a membership
# aceita mais antiga, e aqui tambem.
set -euo pipefail

export SUPABASE_URL=${E2E_SUPABASE_URL:-$SUPABASE_URL}
url=${SUPABASE_URL%/}
user=$(jq -n '{email: env.E2E_EMAIL, password: env.E2E_PASSWORD}' |
  curl -sSf "$url/auth/v1/token?grant_type=password" \
    -H "apikey: $SUPABASE_ANON_KEY" -H "Content-Type: application/json" --data-binary @- |
  jq -er .user.id) || { echo "::error::login do usuario de E2E falhou"; exit 1; }
E2E_TENANT_ID=$(curl -sSf "$url/rest/v1/memberships?select=tenant_id&user_id=eq.$user&accepted_at=not.is.null&order=created_at.asc&limit=1" \
    -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" |
  jq -er '.[0].tenant_id') || { echo "::error::consulta de memberships falhou ou nao achou membership aceita"; exit 1; }
export E2E_TENANT_ID

rodar() {
  local tap="$RUNNER_TEMP/integracao.tap"
  npm --workspace apps/web exec tsx -- --import ./src/test/server-only-shim.mjs \
    --test-reporter=spec --test-reporter-destination=stdout \
    --test-reporter=tap --test-reporter-destination="$tap" \
    --test "$1"

  # Teste pulado sai 0, e glob que nao casa nada tambem: sem esta conferencia,
  # um E2E_TENANT_ID renomeado deixaria o passo verde sem rodar teste nenhum.
  grep -qx '# skipped 0' "$tap" && grep -qE '^# pass [1-9]' "$tap" ||
    { echo "::error::nenhum teste de $1 rodou de verdade (pulado ou fora do glob)"; exit 1; }
}
rodar "src/**/*.integration.test.ts"

# Enche duas lojas em todas as tabelas: por ultimo e sozinho, porque as filas e as faxinas dos testes de cima olham todas as
# lojas. E so no banco do PR, que e quem define E2E_SUPABASE_URL (o e2e-dev.yml roda contra o de dev, que guarda dado de
# verdade). O teste se pula sozinho fora do endereco local, e ai a conferencia acima reprova.
if [ -n "${E2E_SUPABASE_URL:-}" ]; then rodar "src/**/*.banco-local.test.ts"; fi

#!/usr/bin/env bash
# Sobe um Supabase so desta rodada (Docker), e aplica nele a cadeia inteira de
# deploy/supabase/apply-order.txt, que ja inclui a migracao do proprio PR.
# Sem segredo: as chaves sao as de demonstracao do CLI, lidas de `supabase status`, e as
# senhas dos usuarios de teste sao sorteadas a cada rodada.
#
# Mexe em /etc/hosts e entrega o resultado em $GITHUB_ENV: roda no GitHub Actions ou por
# infra/e2e/na-nuvem.sh, que faz o papel dele numa sessao na nuvem.
set -euo pipefail

SUPABASE_CLI=${SUPABASE_CLI:-supabase@2.122.1}
: "${GITHUB_ENV:?fora do GitHub Actions, use infra/e2e/na-nuvem.sh}"
raiz=$(cd "$(dirname "$0")/../.." && pwd)
cd "$raiz"

# As portas de infra/e2e/supabase/config.toml. Quem reserva e o primeiro passo do job.
[[ ",$(cat /proc/sys/net/ipv4/ip_local_reserved_ports)," == *,54320-54329,* ]] ||
  { echo "::error::portas 54320-54329 sem reserva: outra conexao pode ocupa-las"; exit 1; }

export SUPABASE_TELEMETRY_DISABLED=1
npx --yes "$SUPABASE_CLI" start --workdir infra/e2e

# "Require current password when updating": ligada em producao, e o config.toml do CLI nao tem a chave. O mesmo
# conteiner de Auth, com a variavel a mais. Sem ela a troca de senha pela aba Conta falhou so em producao (12/2026).
auth=supabase_auth_girumo-e2e
do_auth=$(docker inspect "$auth")
docker rm -f "$auth" >/dev/null
docker run -d --name "$auth" --network supabase_network_girumo-e2e --network-alias auth --restart unless-stopped \
  --env-file <(jq -r '.[0].Config.Env[]' <<<"$do_auth") -e GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_CURRENT_PASSWORD=true \
  --label com.supabase.cli.project=girumo-e2e --label com.docker.compose.project=girumo-e2e \
  "$(jq -r '.[0].Config.Image' <<<"$do_auth")" auth >/dev/null
docker restart supabase_kong_girumo-e2e >/dev/null # guarda o endereco do conteiner antigo

estado=$(npx --yes "$SUPABASE_CLI" status --workdir infra/e2e -o json)
banco=$(jq -er .DB_URL <<<"$estado")

# Autovacuum desligado: o banco vive minutos, e o ANALYZE dele cai na hora que quiser. Se pega uma
# tabela antes de um teste carregar 1.500 linhas, o planejador acha que a loja tem uma linha so, e o
# plano muda de uma rodada para outra. Foi assim que `attribution_people` passou dos 8 s do
# statement_timeout (24/12/2026, #707). Ela ja nao depende disso (20261225060000_funil_sem_laco_aninhado);
# outra consulta pode depender.
# O teto de 8 s fica como esta: e o de producao. `jit` desligado tambem e o de producao.
#
# Pede superusuario; e o unico passo que nao usa o papel `postgres`.
admin=${banco/postgres:postgres@/supabase_admin:postgres@}
psql "$admin" -X -q -v ON_ERROR_STOP=1 -c "alter system set autovacuum = off" \
  -c "alter system set jit = off" -c "select pg_reload_conf()" >/dev/null
sleep 1 # o reload e assincrono
[ "$(psql "$banco" -X -At -c "select current_setting('autovacuum') || current_setting('jit')")" = offoff ] ||
  { echo "::error::autovacuum ou jit seguem ligados no banco local"; exit 1; }

# `postgres` nao e superusuario na imagem do Supabase, igual a nuvem: e o mesmo papel com
# que a Management API aplica as migracoes em dev e em prod.
#
# Um `-c` com o arquivo inteiro, e nao `-f`: vai como UMA consulta, numa transacao
# implicita so, que e como `infra/scripts/apply-migrations.ts` manda.
inicio=$SECONDS
total=0
erro=$(mktemp)
aplicar() {
  # Sem isto, arquivo inexistente viraria consulta vazia: psql sai 0 e a migracao some calada.
  [ -s "$1" ] || { echo "::error::arquivo SQL ausente ou vazio: $1"; exit 1; }
  if ! psql "$banco" -X -q -v ON_ERROR_STOP=1 -c "$(cat "$1")" >/dev/null 2>"$erro"; then
    echo "::error::migracao falhou no banco local: $1"
    cat "$erro"
    exit 1
  fi
  total=$((total + 1))
}

aplicar infra/e2e/objetos-da-nuvem.sql
fora_aplicadas=0
# `read` sem IFS vazio tira os espacos das pontas; o `||` le a ultima linha mesmo sem \n no fim,
# e e ali que entra a migracao do PR. Mesma leitura de `lerOrdem`, em apply-migrations.ts.
while read -r arquivo || [ -n "$arquivo" ]; do
  arquivo=${arquivo%$'\r'}
  case $arquivo in ''|'#'*) continue ;; esac
  while read -r fora antes; do
    if [ "$antes" = "$arquivo" ]; then aplicar "$fora"; fora_aplicadas=$((fora_aplicadas + 1)); fi
  done < <(grep -v '^#' infra/e2e/fora-da-ordem.txt)
  aplicar "$arquivo"
done < deploy/supabase/apply-order.txt
if [ "$fora_aplicadas" -ne "$(grep -vc '^#' infra/e2e/fora-da-ordem.txt)" ]; then
  echo "::error::linha de infra/e2e/fora-da-ordem.txt aponta para arquivo que saiu de apply-order.txt"
  exit 1
fi
echo "$total arquivos SQL aplicados em $((SECONDS - inicio))s"

# O PostgREST guarda o schema em cache.
psql "$banco" -X -q -c "notify pgrst, 'reload schema'"

# --- porta HTTPS para o navegador (o porque esta em supabase-do-navegador.mjs) ---
# O hifen garante que o nome nunca e de um projeto real: ref do Supabase so tem letras.
host_navegador=girumo-e2e-local.supabase.co
tls=$(mktemp -d)
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$host_navegador" \
  -addext "subjectAltName=DNS:$host_navegador" -keyout "$tls/chave.pem" -out "$tls/cert.pem" 2>/dev/null
impressao=$(openssl x509 -in "$tls/cert.pem" -pubkey -noout | openssl pkey -pubin -outform der |
  openssl dgst -sha256 -binary | base64)
echo "127.0.0.1 $host_navegador" | sudo tee -a /etc/hosts >/dev/null
sudo sysctl -q -w net.ipv4.ip_unprivileged_port_start=443
api=$(jq -er .API_URL <<<"$estado")
nohup node infra/e2e/supabase-do-navegador.mjs "$tls/cert.pem" "$tls/chave.pem" "$api" >"$tls/log" 2>&1 &

curl -sSf --retry 20 --retry-connrefused --retry-delay 1 --cacert "$tls/cert.pem" \
  "https://$host_navegador/auth/v1/health" -H "apikey: $(jq -er .ANON_KEY <<<"$estado")" >/dev/null

# --- o que os passos seguintes leem ---
sortear() {
  local valor
  valor=$(openssl rand -hex 24)
  echo "::add-mask::$valor" >&2
  echo "$valor"
}
{
  # O app usa o nome publico tambem no servidor, como na nuvem: link assinado do Storage sai
  # com o host de SUPABASE_URL, e a CSP barraria 127.0.0.1. Ja semente, integracao e specs
  # escrevem direto com a service role, e so por 127.0.0.1 (E2E_SUPABASE_URL).
  echo "SUPABASE_URL=https://$host_navegador"
  echo "E2E_SUPABASE_URL=$api"
  echo "SUPABASE_ANON_KEY=$(jq -er .ANON_KEY <<<"$estado")"
  echo "SUPABASE_SERVICE_ROLE_KEY=$(jq -er .SERVICE_ROLE_KEY <<<"$estado")"
  echo "NEXT_PUBLIC_SUPABASE_URL=https://$host_navegador"
  echo "NODE_EXTRA_CA_CERTS=$tls/cert.pem"
  echo "E2E_CERTIFICADO_LOCAL=$impressao"
  echo "AUTH_SECRET=$(sortear)"
  echo "E2E_EMAIL=qa-user@girumo.test"
  echo "E2E_PASSWORD=$(sortear)"
  echo "E2E_ADMIN_EMAIL=qa-plataforma@girumo.test"
  echo "E2E_ADMIN_PASSWORD=$(sortear)"
  echo "E2E_SESSAO_EMAIL=qa-sessao@girumo.test"
  echo "E2E_SESSAO_PASSWORD=$(sortear)"
} >>"$GITHUB_ENV"

#!/usr/bin/env bash
# Roda as conferencias do banco (infra/tests/*.sql) contra o Supabase local do e2e. Cada script cria dado
# falso, levanta `FALHOU: ...` se a regra quebrou e desfaz tudo no rollback. Ha regra provada so ali.
#
# Script novo entra sozinho. O que fica de fora esta em infra/tests/fora-do-ci.txt, com o motivo.
# Pede o banco de subir-banco-local.sh ja com a loja de teste: dois scripts usam um usuario de auth.users.
# Um so, a mao: psql <o endereco abaixo> -X -q -v ON_ERROR_STOP=1 -f infra/tests/<script>.sql
set -euo pipefail
cd "$(dirname "$0")/../.."

# Nunca dev nem producao: o endereco e fixo (a porta e a de infra/e2e/supabase/config.toml), e o `env -i`
# la embaixo impede que um PGHOSTADDR ou PGSERVICE esquecido no ambiente o desvie.
banco=postgresql://postgres:postgres@127.0.0.1:54322/postgres

# Vai ao lado da fila. O resto roda um por vez de proposito, porque disputa entre si: varios dao `grant` em
# tenant_settings (dois travam a tabela inteira), e journey_clean volta sem limpar nada se outra sessao a
# estiver rodando. So entra aqui script lento que mexe apenas nas linhas das lojas dele.
ao_lado=(jornada-relatorio-check)

de_fora=infra/tests/fora-do-ci.txt
fora=' '
while read -r nome motivo; do
  # Lista que ninguem confere apodrece: linha sem motivo, ou de script que saiu, reprova.
  [ -n "$motivo" ] && [ -f "infra/tests/$nome.sql" ] ||
    { echo "::error file=$de_fora::linha sem motivo, ou de script que nao existe mais: $nome"; exit 1; }
  fora+="$nome "
done < <(grep -vE '^\s*(#|$)' "$de_fora")

fila=()
for arquivo in infra/tests/*.sql; do
  nome=$(basename "$arquivo" .sql)
  # Com a subconsulta nula ou vazia, `not (null)` e nulo, o `if` nao entra e o defeito passa calado.
  if linha=$(grep -niEm1 'if +not *\( *select' "$arquivo"); then
    echo "::error file=$arquivo,line=${linha%%:*}::$nome: troque 'if not (select ...) then' por 'if (select ...) is not true then'"; exit 1
  fi
  [[ "$fora ${ao_lado[*]} " == *" $nome "* ]] && continue
  # Script que so mostra o resultado contaria como "ok" para sempre.
  grep -qiE "raise exception|assert " "$arquivo" ||
    { echo "::error file=$arquivo::$nome nunca reprova: falta um raise exception 'FALHOU: ...'"; exit 1; }
  fila+=("$nome")
done

saida=$(mktemp -d)
rodar() {
  local nome inicio codigo
  for nome in "$@"; do
    inicio=${EPOCHREALTIME//[.,]/} codigo=0
    env -i PATH="$PATH" timeout 120 psql "$banco" -X -q -v ON_ERROR_STOP=1 -f "infra/tests/$nome.sql" \
      >"$saida/$nome" 2>&1 || codigo=$?
    [ "$codigo" -eq 0 ] && touch "$saida/$nome.ok"
    [ "$codigo" -eq 124 ] && echo "ERROR:  passou de 120 s e foi interrompido" >>"$saida/$nome"
    printf '%-9s %5d ms  %s\n' "$([ "$codigo" -eq 0 ] && echo ok || echo REPROVOU)" \
      $(((${EPOCHREALTIME//[.,]/} - inicio) / 1000)) "$nome"
  done
}
rodar "${ao_lado[@]}" &
rodar "${fila[@]}"
wait

reprovadas=0
for nome in "${ao_lado[@]}" "${fila[@]}"; do
  [ -e "$saida/$nome.ok" ] && continue
  reprovadas=$((reprovadas + 1))
  # psql:infra/tests/x.sql:34: ERROR:  FALHOU: ...
  linha=$(grep -m1 -oP '^psql:[^:]+:\K\d+(?=: ERROR)' "$saida/$nome" || true)
  motivo=$(grep -m1 -oP '(ERROR|FATAL|error):\s+\K.*' "$saida/$nome" || true)
  echo "::error file=infra/tests/$nome.sql,line=${linha:-1}::$nome: ${motivo//%/%25}"
  cat "$saida/$nome"
done
echo "$((${#ao_lado[@]} + ${#fila[@]} - reprovadas)) conferencias passaram, $reprovadas reprovaram, em ${SECONDS}s"
echo "De fora (o motivo esta em $de_fora):$fora"
[ "$reprovadas" -eq 0 ]

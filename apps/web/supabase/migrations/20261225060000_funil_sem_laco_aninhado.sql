-- Funil de anúncios: a tabela e a gaveta "quem veio deste anúncio" deixam de depender da estatística do banco.
--
-- Idempotente. Vai nos DOIS bancos. Depende de 20261208120000_funil_segunda_chave.sql, a última definição das duas
-- funções. Só acrescenta ajustes a elas: corpo, argumentos e retorno são os mesmos, e o resultado também. Não muda
-- deploy/supabase/schema-baseline.json, porque a assinatura do drift não vê os `set` de uma função. Conferir com
-- infra/tests/funil-segunda-chave-check.sql (dev e prod) e infra/tests/funil-loja-nova-check.sql (só local).
--
-- O problema (24/12/2026): a loja importa muitos contatos de uma vez, ou acabou de conectar. Até o próximo ANALYZE
-- automático o planejador acha que ela tem uma linha e escolhe laço aninhado: para cada contato que entrou pelo
-- anúncio relê todos os contatos, e para cada par todos os cadastros. Com 1.500 contatos a gaveta passa de 50 s, e o
-- statement_timeout corta em 8 s. attribution_report tem a mesma fraqueza, com volume um pouco maior.
--
-- `as materialized` não resolve: as listas do `with` que pesam já são materializadas (são lidas mais de uma vez), e a
-- estimativa errada vai junto. Índice também não: a junção é entre essas listas, não entre tabelas. Resolve tirar o
-- laço aninhado das opções. Toda junção daqui tem igualdade, então sobra hash ou merge, e o custo passa a crescer com
-- a SOMA das listas, não com o produto. Nada se perde: o crédito olha para trás, então as funções leem a loja inteira
-- de qualquer jeito. Medições e planos: docs/decisions/2026-12-24-funil-sem-laco-aninhado.md.
--
-- `jit = off` vem junto. Um laço não tem outra forma (cada pedido com os e-mails do seu contato), e o planejador passa
-- a dar a ele um custo altíssimo, que ligaria o JIT e somaria segundos de compilação onde ele estiver ligado.
--
-- QUEM RECRIAR UMA DAS DUAS: `create or replace function` apaga os `set` que não forem reescritos. Leve os três (o
-- teste "sem laço aninhado" de relatorio-anuncios.integration.test.ts cobra).

alter function public.attribution_report(uuid, date, date)
  security definer
  set search_path = ''
  set enable_nestloop = off
  set jit = off;

revoke all on function public.attribution_report(uuid, date, date) from public, anon, authenticated;
grant execute on function public.attribution_report(uuid, date, date) to service_role;

alter function public.attribution_people(uuid, date, date, text, text, text)
  security definer
  set search_path = ''
  set enable_nestloop = off
  set jit = off;

revoke all on function public.attribution_people(uuid, date, date, text, text, text) from public, anon, authenticated;
grant execute on function public.attribution_people(uuid, date, date, text, text, text) to service_role;

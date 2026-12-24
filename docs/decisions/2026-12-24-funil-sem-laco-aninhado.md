# Decisão (2026-12-24): o funil de anúncios não usa laço aninhado

## O problema

`attribution_people` alimenta a gaveta "quem veio deste anúncio". Quando uma loja importava muitos contatos de uma
vez, ou acabava de conectar, a gaveta passava dos 8 s do `statement_timeout` e falhava até o próximo ANALYZE
automático. Foi o que derrubou 4 testes no CI em 24/12/2026.

`attribution_report`, a tabela por anúncio, tem as mesmas junções e a mesma fraqueza, com volume um pouco maior.

## A causa

O Postgres escolhe o plano pela estatística, que é uma amostra da tabela. A loja que não estava na amostra é estimada
em **uma linha**, e para uma linha o laço aninhado é o plano mais barato. Com 1.500 contatos de verdade, ele vira laço
dentro de laço: para cada contato que entrou, relê todos os contatos, e para cada par relê todos os cadastros. São
3,4 bilhões de linhas lidas (`loops=2250000`, no plano do fim deste documento).

O salto é brusco. Na mesma carga, com o `auto_explain` ligado, a função antiga leva 0,45 s com 1.200 contatos e
4 min 31 s com 1.500.

## A decisão

As duas funções rodam com `enable_nestloop = off` e `jit = off`, que valem só dentro delas (migração
`20261225060000_funil_sem_laco_aninhado.sql`). O texto da consulta é o mesmo, então o resultado também é.

- **Por que resolve.** Toda junção das duas tem uma igualdade, então sobra hash ou merge. Cada lista passa a ser lida um
  número fixo de vezes, qualquer que seja a estimativa.
- **Por que não perde nada.** O crédito procura o último cadastro antes do evento, então as funções já leem a loja
  inteira. Não há busca pontual por índice que pudesse ficar mais lenta.
- **Por que `jit = off`.** Um laço não tem outra forma: cada pedido com os e-mails do seu contato. O planejador passa a
  dar a ele um custo altíssimo, e custo alto liga o JIT, que gasta segundos compilando a consulta. Em produção o JIT já
  está desligado; o ajuste vale para o dia em que não estiver.

## O que foi medido

Postgres 17 local, dado inventado, tempo da gaveta:

| Carga | Antes | Depois |
|---|---|---|
| 1.500 contatos sem comprar, logo depois do ANALYZE (o caso do CI) | mais de 50 s | 0,04 s |
| Loja nova com site, página e Bling, 150 de cada, sem ANALYZE | mais de 75 s | 0,03 s |
| Loja nova com 5.000 contatos, entre lojas já analisadas | 8,6 s | 0,2 s |
| Loja com 50.000 contatos, tudo analisado | 1,1 s | 1,1 s |

O resultado das duas versões foi comparado nas chamadas do teste de integração e em bancos aleatórios com caso de borda
(empate de data, limite exato de 7 e de 90 dias, pedido sem telefone, e-mail repetido, outra loja): nenhuma diferença.

## O que não resolveu

- **`as materialized` em todas as listas:** a gaveta continuou acima de 10 s. As que pesam já eram materializadas
  (cada uma é lida mais de uma vez), e a estimativa errada vai junto.
- **Tirar `or` das junções:** não há nenhum desde `20261208120000_funil_segunda_chave.sql`.
- **Índice:** a junção é entre as listas do `with`, não entre tabelas.
- **Reescrever só a exclusão mais cara:** 0,4 s com 1.500 contatos, mas 3,9 s com 5.000 e mais de 9 s com 20.000. O
  laço mudava de lugar.

## Para quem for mexer

- `create or replace function` apaga os `set` que não forem reescritos. Quem recriar uma das duas leva os três. O teste
  "sem laço aninhado" de `relatorio-anuncios.integration.test.ts` cobra isso, sem precisar de banco.
- Junção nova precisa de igualdade. Sem ela o Postgres volta ao laço, mesmo com o ajuste.
- O gate de drift não vê os `set` de uma função. Em dev e prod quem confere é
  `infra/tests/funil-segunda-chave-check.sql`.
- Para reproduzir num Postgres local: `infra/tests/funil-loja-nova-check.sql`. Com as funções antigas ele para em
  `canceling statement due to statement timeout`.

## O plano, antes e depois

Lista `sem_compra` (quem entrou e não comprou), 1.500 contatos, tirado de dentro da função com `auto_explain`. O
primeiro `rows` é a estimativa; `actual` é o que aconteceu. Custos e linhas de memória cortados.

Antes:

```
->  Aggregate  (rows=1) (actual rows=1 loops=1)
      ->  Unique  (rows=1) (actual rows=1500 loops=1)
            ->  Nested Loop Anti Join  (rows=1) (actual rows=1500 loops=1)
                  Join Filter: ((p_4.created_at >= e_1.entered_at) AND (p_4.lead_id = e_1.id))
                  ->  Nested Loop Anti Join  (rows=1) (actual rows=1500 loops=1)
                        Join Filter: ((p_3.created_at >= e_1.entered_at) AND (p_3.chave = e_1.chave))
                        ->  Nested Loop  (rows=1) (actual rows=1500 loops=1)
                              Join Filter: (c_6.id = k_3.id)
                              ->  Nested Loop  (rows=1) (actual rows=1500 loops=1)
                                    Join Filter: (e_2.id = e_1.id)
                                    ->  Unique  (rows=1) (actual rows=1500 loops=1)
                                          ->  Sort  (rows=1) (actual rows=1500 loops=1)
                                                ->  Hash Join  (rows=1) (actual rows=1500 loops=1)
                                                      Hash Cond: (c_6.chave = e_2.chave)
                                                      Join Filter: ((c_6.created_at <= e_2.entered_at) AND (c_6.created_at >= (e_2.entered_at - '7 days'::interval)))
                                                      ->  CTE Scan on cadastros c_6  (rows=3) (actual rows=1500 loops=1)
                                                      ->  Hash  (rows=1) (actual rows=1500 loops=1)
                                                            ->  CTE Scan on entradas e_2  (rows=1) (actual rows=1500 loops=1)
                                    ->  Nested Loop Anti Join  (rows=1) (actual rows=1500 loops=1500)
                                          Join Filter: ((p_5.created_at >= e_1.entered_at) AND (c_5.chave = e_1.chave))
                                          ->  CTE Scan on entradas e_1  (rows=1) (actual rows=1500 loops=1500)
                                          ->  Nested Loop  (rows=1) (actual rows=0 loops=2250000)
                                                Join Filter: (pc_2.pedido_id = p_5.id)
                                                ->  Hash Join  (rows=1) (actual rows=0 loops=2250000)
                                                      Hash Cond: (c_5.id = pc_2.cadastro_id)
                                                      ->  CTE Scan on cadastros c_5  (rows=3) (actual rows=1500 loops=2250000)
                                                      ->  Hash  (rows=1) (actual rows=0 loops=1)
                                                            ->  CTE Scan on pedido_credito pc_2  (rows=1) (actual rows=0 loops=1)
                                                                  Filter: (casou_por = 'email'::text)
                                                ->  CTE Scan on pedidos p_5  (rows=2) (never executed)
                              ->  CTE Scan on do_anuncio k_3  (rows=1) (actual rows=1500 loops=1500)
                        ->  CTE Scan on pedidos p_3  (rows=2) (actual rows=0 loops=1500)
                  ->  CTE Scan on pedidos p_4  (rows=2) (actual rows=0 loops=1500)
```

Depois:

```
->  Aggregate  (rows=1) (actual rows=1 loops=1)
      ->  Unique  (rows=1) (actual rows=1500 loops=1)
            ->  Merge Anti Join  (rows=1) (actual rows=1500 loops=1)
                  Merge Cond: (e_1.id = p_4.lead_id)
                  Join Filter: (p_4.created_at >= e_1.entered_at)
                  ->  Merge Join  (rows=1) (actual rows=1500 loops=1)
                        Merge Cond: (ec.lead_id = e_1.id)
                        ->  Sort  (rows=1) (actual rows=1500 loops=1)
                              ->  Hash Join  (rows=1) (actual rows=1500 loops=1)
                                    Hash Cond: (k_3.id = ec.cadastro_id)
                                    ->  CTE Scan on do_anuncio k_3  (rows=1) (actual rows=1500 loops=1)
                                    ->  Hash  (rows=1) (actual rows=1500 loops=1)
                                          ->  Subquery Scan on ec  (rows=1) (actual rows=1500 loops=1)
                                                ->  Unique  (rows=1) (actual rows=1500 loops=1)
                                                      ->  Sort  (rows=1) (actual rows=1500 loops=1)
                                                            ->  Hash Join  (rows=1) (actual rows=1500 loops=1)
                                                                  Hash Cond: (c_6.chave = e_2.chave)
                                                                  Join Filter: ((c_6.created_at <= e_2.entered_at) AND (c_6.created_at >= (e_2.entered_at - '7 days'::interval)))
                                                                  ->  CTE Scan on cadastros c_6  (rows=3) (actual rows=1500 loops=1)
                                                                  ->  Hash  (rows=1) (actual rows=1500 loops=1)
                                                                        ->  CTE Scan on entradas e_2  (rows=1) (actual rows=1500 loops=1)
                        ->  Sort  (rows=1) (actual rows=1500 loops=1)
                              ->  Hash Right Anti Join  (rows=1) (actual rows=1500 loops=1)
                                    Hash Cond: (c_5.chave = e_1.chave)
                                    Join Filter: (p_5.created_at >= e_1.entered_at)
                                    ->  Hash Join  (rows=1) (actual rows=0 loops=1)
                                          Hash Cond: (c_5.id = pc_2.cadastro_id)
                                          ->  CTE Scan on cadastros c_5  (rows=3) (actual rows=1 loops=1)
                                          ->  Hash  (rows=1) (actual rows=0 loops=1)
                                                ->  Hash Join  (rows=1) (actual rows=0 loops=1)
                                                      Hash Cond: (p_5.id = pc_2.pedido_id)
                                                      ->  CTE Scan on pedidos p_5  (rows=2) (actual rows=0 loops=1)
                                                      ->  Hash  (rows=1) (never executed)
                                                            ->  CTE Scan on pedido_credito pc_2  (rows=1) (never executed)
                                                                  Filter: (casou_por = 'email'::text)
                                    ->  Hash  (rows=1) (actual rows=1500 loops=1)
                                          ->  Hash Right Anti Join  (rows=1) (actual rows=1500 loops=1)
                                                Hash Cond: (p_3.chave = e_1.chave)
                                                Join Filter: (p_3.created_at >= e_1.entered_at)
                                                ->  CTE Scan on pedidos p_3  (rows=2) (actual rows=0 loops=1)
                                                ->  Hash  (rows=1) (actual rows=1500 loops=1)
                                                      ->  CTE Scan on entradas e_1  (rows=1) (actual rows=1500 loops=1)
                  ->  Sort  (rows=2) (actual rows=0 loops=1)
                        ->  CTE Scan on pedidos p_4  (rows=2) (actual rows=0 loops=1)
```

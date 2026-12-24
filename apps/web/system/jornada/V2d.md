# Jornada V2d: acertos da venda com detalhe

Sem rota nova. Migração `20261225040000_jornada_vendas_acertos.sql`.

## Contrato

- **Esquecer marca, não apaga.** `journey_forget` grava `forgotten_at` (só a hora) em `site_captures`, `lp_captures` e
  `chat_sessions`: os cadastros com qualquer telefone que era só dela, a conversa que virou um desses cadastros, e a conversa sem
  cadastro no mesmo navegador (`fbp`). `reprocessar` pula os marcados. Cadastro feito depois nasce sem marca, e vale.
- **`journey_sales.items_source`** (`bling`, `yampi`, `manual`): quem gravou `items`. Quem decide é a função, pela fonte da
  chamada. Numa troca de par, só os itens da Yampi vão com a Yampi. Nulo com itens = gravados antes da coluna: vale a regra
  antiga (`store_number` preenchido = Bling).
- **`journey_clean`** devolve também `termos` e `cliques`: `search_terms_daily` e `google_click_keywords` saem no prazo da
  visita (400 dias).

## Passagem

- `store_number` é gravado com 20 comparações iguais **seguidas** no canal de venda do pedido no Bling (`canais` em
  `journey_sources.state`, fonte `detalhe`; 0 = sem canal). Uma diferente zera a conta do canal, que se refaz sozinha. `iguais` e
  `diferentes` seguem somando tudo (prova P6) e não decidem mais nada. Pedido lido durante a pausa fica sem número;
- o cron do Bling dá a cada loja uma parte igual do que sobra para o detalhe, de 8 a 20 s (`tempoDoDetalhe`,
  `app/api/cron/bling/executar.ts`). Até umas 20 lojas com a fila cheia, todas leem em toda execução; acima disso, algumas ficam
  para a seguinte. As lojas em dia giram uma posição por execução, e quem ficou de fora da última vem antes;
- tabela nova que guarde telefone ou navegador e alimente o `reprocessar` precisa da mesma marca no `journey_forget`;
- `organic_queries_daily` (G3) também guarda o que a pessoa digitou e ainda não tem prazo: quem a preencher põe na faxina;
- limites do esquecer: quem foi esquecida **antes** deste PR não tem marca (só o contato do Bling e a venda em `orders` a
  reconhecem); telefone que a Jornada não sabia ser dela não é marcado; e, com `reprocessar` rodando na mesma hora, o lote de até
  100 cadastros já lido pode recriá-la: esquecer de novo resolve;
- mexeu nas três funções: rodar `infra/tests/jornada-acertos-check.sql`, além dos de rastro e vendas.

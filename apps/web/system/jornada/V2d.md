# Jornada V2d: acertos da venda com detalhe

Sem rota nova. Migração `20261225040000_jornada_vendas_acertos.sql`.

## Contrato

- **Esquecer marca, não apaga.** `journey_forget` grava `forgotten_at` (só a hora) em `site_captures`, `lp_captures` e
  `chat_sessions`: os cadastros com qualquer telefone que era só dela, a conversa que virou um desses cadastros, e a conversa sem
  cadastro no mesmo navegador (`fbp`). `reprocessar` pula os marcados. Cadastro feito depois nasce sem marca, e vale. Das visitas
  sem pessoa nesses navegadores saem também o `fbp`, os cliques e a cidade.
- **`journey_sales.items_source`** (`bling`, `yampi`, `manual`): quem gravou `items`. Quem decide é a função, pela fonte da
  chamada. Numa troca de par, só os itens da Yampi vão com a Yampi. Nulo com itens = gravados antes da coluna: sem par, são do
  Bling; com par, vale a regra antiga (`store_number` preenchido = Bling).
- **`journey_clean`** devolve também `termos` e `cliques`: `search_terms_daily` e `google_click_keywords` saem no prazo da
  visita (400 dias).

## Passagem

- `store_number` é gravado com 20 comparações iguais **seguidas** no canal de venda do pedido no Bling (`canais` em
  `journey_sources.state`, fonte `detalhe`; 0 = sem canal). Uma diferente zera a conta do canal, que se refaz sozinha. `iguais` e
  `diferentes` seguem somando tudo (prova P6) e não decidem mais nada. Pedido lido durante a pausa fica sem número;
- o cron do Bling dá a cada loja uma parte igual do que sobra para o detalhe, de 8 a 20 s (`montarFila` e
  `tempoDoDetalhe`, `app/api/cron/bling/executar.ts`). Até 20 lojas com a fila cheia, todas leem em toda execução; acima disso, um
  bloco por vez. Pior intervalo medido, com 3 s de trabalho por loja: 3 execuções com 40 lojas, 11 com 60, 80 (quase 7 h) com 80.
  A partir daí o cron precisa ser dividido. Uma loja por execução, a da vez, abre a fila e sempre lê;
- no deploy `canais` nasce vazio: loja que já mandava o número recomeça a contagem;
- **a marca só é lida pelo `reprocessar`.** `origemParaCadastro` (`jornada-visitas.ts`) e `ultimoCadastroDaPessoa`
  (`site-captures.ts`) ainda copiam origem e `fbp` de um cadastro marcado. Filtrar ali só depois da migração em produção, noutro PR;
- tabela nova que guarde telefone ou navegador e alimente o `reprocessar` precisa da mesma marca no `journey_forget`;
- `organic_queries_daily` (G3) também guarda o que a pessoa digitou e ainda não tem prazo: quem a preencher põe na faxina;
- limites do esquecer: quem foi esquecida **antes** deste PR não tem marca (só o contato do Bling e a venda em `orders` a
  reconhecem); telefone que a Jornada não sabia ser dela não é marcado; e, com `reprocessar` rodando na mesma hora, o lote de até
  100 cadastros já lido pode recriá-la: esquecer de novo resolve;
- mexeu nas três funções: rodar `infra/tests/jornada-acertos-check.sql`, além dos de rastro e vendas.

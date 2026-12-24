# Jornada V2c: detalhe do pedido do Bling e reprocessar

## `POST /api/admin/tenants/[id]/jornada/reprocessar`

Platform admin only (`getAdminContext`, else 401). Body `{ dias: 1..90 }`, integer and nothing else (else 400). Unknown store → 404.
Turns the store's sign-ups (`site_captures`, `lp_captures`) and chat sessions of the last `dias` days into `retroativo` visits and
recomputes the credit of the sales in the period. Repeating gives the same result.

→ `200 { terminou: boolean, visitas: number, puladas: number, vendas: number }`, counts of this call only (`visitas` includes the
ones that already existed). `terminou: false` = out of time (240 s): call again with the same `dias` to continue (within one day;
after that it starts over). `409` when the Jornada is off for the store or another run is in progress; `500` keeps the position.
Writes one row in `logs` (`admin.jornada.reprocessar`) with the admin's id, never the e-mail.

## Passagem de bastão

- `detalhe` é o último passo de `sincronizarLoja`, só no cron, com a fila vazia. Deixa 25 s livres para outra rodada da fila. Usa o cliente da rodada: nunca criar
  outro. Até 20 pedidos por execução, do mais novo para o mais antigo. Erro dele não chega ao cartão nem ao disjuntor do Bling;
- quem pede a leitura é a tarefa `bling` (`detail_pending`): ao nascer (vendas de até 90 dias) e, a cada mudança do pedido, até 7
  dias e sem a visita do código (`precisaDoDetalhe`, `lib/jornada/vendas/detalhe-regras.ts`);
- `obterDetalheDoPedido` (`lib/bling/api.ts`) é o único leitor da observação: dela só saem os candidatos a código. Campo novo entra ali;
- `journey_sources`, fonte `detalhe`, guarda a prova P6 em `state`, só números: `lidos`, `com_itens`, `com_observacao`, `com_codigo`,
  `com_numero`, `iguais`, `diferentes`, `apagados`. `store_number` só é gravado com 20 `iguais` e nenhum `diferentes`;
- a linha `detalhe` só é tocada quando há pedido à espera: `last_ok_at` velho não quer dizer parada (X2);
- o código liga a **venda** ao visitante (`visitor_via = 'codigo'`); não identifica a pessoa do navegador;
- `reprocessar` (fonte `reprocessar`): visita `retroativo` por cadastro ou conversa, com chaves que saem do id da linha. A pessoa vem só
  do telefone: o e-mail foi digitado, e a via `retroativo` junta como porta forte. Visita com `consent = 'sem_resposta'` (C2a);
- quem pediu para ser esquecida é pulada pelo que ainda a aponta (contato do Bling, venda em `orders`). Quem só tinha visita, sem
  venda, não deixa marca: o cadastro dela em `site_captures` a traria de volta. Esquecer precisa apagar o cadastro também.
- **antes de rodar `reprocessar` em loja que já usou "esquecer"**, resolver o item acima. Vale também para quem tinha dois telefones:
  só o do contato do Bling é reconhecido;
- limite do V1: numa troca de par, `journey_sale_upsert` decide de quem são os itens por `store_number`. Enquanto ele não é gravado, a
  venda do Bling que perde o par da Yampi perde também os itens lidos, e só volta a lê-los se o pedido mudar em 7 dias. Pede migração;
- venda gravada antes deste PR não nasce pedindo a leitura: loja ligada antes dele precisaria de `detail_pending = true` à mão.

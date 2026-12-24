# Jornada V2b: vendas da Yampi

Sem rota nova: `GET /api/cron/jornada` (`V2a.md`) ganha a tarefa `yampi`, que também aparece em `feitas`. Nada chama a API da
Yampi. Prazos: `bling` 70 s, `yampi` 40 s, `vendas` 60 s, `credito` 70 s; somam os 240 s, e quem chega diminui os outros.

## Passagem de bastão

Tarefa `yampi` do cron: lê `yampi_events` por cursor (`<received_at>|<id>`), fora de `CONSUMIDORES`. Para quem vem depois:

- `lerAvisoDaYampi` (`lib/jornada/vendas/aviso-yampi.ts`) é o único leitor do aviso na Jornada: documento, nome, endereço e IP
  não saem dele, e o e-mail só em hash. Campo novo entra ali, com o teste que procura dado de pessoa;
- com `metadata[gj]` de um visitante da loja: via `yampi` (confirmada). Sem ele, e com fonte, UTM, `gclid` ou `pagina`: visita
  `retroativo`, uma por compra (carrinho e pedido caem na mesma), via `retroativo`. Sem nada: só o contato;
- a fonte é a primeira com valor entre `utm_source`, `src`, `source` e `origem` (`PARAMETROS_DA_FONTE`, a regra do chat e do
  cadastro do site). As três últimas só se leem do `metadata`;
- a mensagem de recuperação da própria Yampi não é origem: com `utm_source` = `WhatsApp_Yampi`, ou `Email` com `utm_medium`
  começando em `frequency`, as cinco UTMs do pedido são ignoradas e fica o que o site mandou (`metadata`, clique, `pagina`);
- a visita `retroativo` nasce com `consent = 'sem_resposta'`: quem manda conversão ou público (C2a) olha a resposta da
  **pessoa** em todos os visitantes dela, e não só a da visita;
- `landing_host` e `landing_path` podem ser nulos nela: a Yampi manda só o nome da página, e o host sai de `journey_pages` ou do
  primeiro site autorizado;
- pagamento recusado chega sem carrinho nem pedido: vale só como contato;
- quem foi esquecida: o que ela fez antes disso (pedido, carrinho ou recusa) não a traz de volta. O id dela sai dos avisos dos
  pedidos esquecidos; quem só teve carrinho não deixa essa marca, e volta se a Yampi repetir o aviso dele (aceito: em 30 dias,
  nenhum carrinho se repetiu);
- situação que a tabela não conhece entra como `aberta` e fica 7 dias em `last_error` (X2).
- clique sem `gclid` (`fbclid`, `ttclid`, `gbraid`, `wbraid`) sozinho não abre visita; pedido recuperado sem dado do site e sem
  contato fica sem origem.

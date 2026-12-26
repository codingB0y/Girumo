# Jornada V5: comprou estando no grupo

25/12/2026. Migrações `20261225290000_jornada_comprou_no_grupo.sql` e `20261226100000_sales_by_group.sql`; conferência `infra/tests/jornada-comprou-no-grupo-check.sql`.

## Por que

A regra aprovada credita o grupo quando a pessoa entrou nele antes do pedido. O código só lia `leads`, e quem já era membro
na primeira leitura do grupo não vira lead, de propósito (`lib/groups/leads-do-sync.ts`). A compra dessa gente saía "sem
origem".

## Contrato

- **`journey_sales_in_group(p_tenant, p_vendas uuid[]) → uuid[]`**, só `service_role`: das vendas pedidas, as de quem
  estava num grupo da loja quando comprou. Desde 26/12/2026 a regra mora em `sales_first_group`, a mesma de "Quanto cada
  grupo vendeu" (`system/planos/V1-A.md`): entrou por um grupo antes da compra, ou já tinha aparecido na lista de um e ainda
  estava nela na última leitura antes da compra. A folga fixa de dois dias saiu.
- **Não conta:** grupo que a loja não administra, equipe (admin de qualquer grupo), número da própria loja, telefone de
  mais de uma pessoa, número de fora do Brasil, quem saiu antes de comprar, quem só apareceu na lista depois e pessoa
  esquecida.
- **A escada sem visita** (`lib/jornada/credito.ts`): recompra → entrou no grupo → declarada → **já estava no grupo** →
  nenhuma. Só muda venda que ficaria sem origem. Sem a data da entrada, o que a cliente contou vale mais: a vendedora
  corrige marcando a origem na venda.
- O crédito é o mesmo de quem entrou no grupo (`via` = `grupo`, canal WhatsApp, certeza `telefone`): telas, relatório e
  textos não mudam. "Entrou num grupo antes do pedido" continua verdade.

## Passagem

- **Regra nova refaz todas as vendas, uma vez.** `REGRA` em `lib/jornada/vendas/credito.ts` sobe junto com a regra do
  crédito, ou com o que ela lê. O cron vê que `journey_sources.state.regra` (fonte `credito`) é outra e passa por todas as
  vendas da loja, em lotes, continuando de onde parou; depois volta à última semana, uma vez por dia. Não precisa de
  migração nem do botão "Refazer os 90 dias".
- `group_participants` só diz que a pessoa estava lá, não quando entrou. Quem entra depois da primeira leitura do grupo
  segue virando lead, pelo aviso do WhatsApp ou pela leitura seguinte: esse caminho não mudou.
- Medido numa loja de verdade: 9 mil membros e 350 vendas em 0,2 s.

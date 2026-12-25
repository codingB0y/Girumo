# Jornada V5: comprou estando no grupo

25/12/2026. Migração `20261225290000_jornada_comprou_no_grupo.sql`; conferência `infra/tests/jornada-comprou-no-grupo-check.sql`.

## Por que

A regra aprovada credita o grupo quando a pessoa entrou nele antes do pedido. O código só lia `leads`, e quem já era membro
na primeira leitura do grupo não vira lead, de propósito (`lib/groups/leads-do-sync.ts`). A compra dessa gente saía "sem
origem".

## Contrato

- **`journey_sales_in_group(p_tenant, p_vendas uuid[]) → uuid[]`**, só `service_role`: das vendas pedidas, as de quem
  estava num grupo da loja quando comprou. Lê `group_participants`: a pessoa já tinha aparecido na lista (`first_seen_at`)
  e ainda estava nela na última leitura do grupo, ou numa de até dois dias antes da compra.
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

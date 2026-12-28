# T9: loja que começou a ser medida no meio do período — 28/12/2026

O gasto da conta de anúncio chega com meses para trás. A visita, só do dia em que a etiqueta entrou. Num período que começa
antes disso, o cone dividia o gasto de 30 dias pelas pessoas de poucos dias, e o custo por pessoa saía muito maior do que o de
verdade.

## Contrato

`GET /api/jornada/relatorio` ganha `medidaDesde`: o dia (`AAAA-MM-DD`, em São Paulo) da primeira visita medida da loja, ou `null`
sem nenhuma. A visita montada depois (`origin = 'retroativo'`) não conta. É da loja: não muda com o período nem com o funil.

## Na tela

`medidaNoMeio` (`lib/jornada/tela-funil.ts`, puro) decide. Quando `medidaDesde` vem depois do primeiro dia do período:

- o cone diz desde que dia as visitas são contadas, em qualquer funil;
- o custo por pessoa não sai. O gasto do período continua no cartão e no fim do cone.

O que não muda: o cartão "Gasto em anúncio" e o retorno, que contam pela venda, e não pela visita. Quando falta origem em alguma
venda, eles já dizem "pelo menos" ([T6](T6-retorno-por-rede.md)).

## Passagem

- No banco, `journey_rel_visit_cost` segue a mesma regra desde o T7: por isso os outros funis e os cortes por origem, página e
  palavra já não mostravam gasto nesses períodos. Quem mudar uma muda a outra.
- `medidaDesde` é uma leitura a mais, junto do relatório. O índice `journey_visits_tenant_started_idx` serve; ela passa pelas
  visitas montadas, que são as mais antigas.

# Planos V1, PR A: a conta de quanto cada grupo vendeu

26/12/2026. Migração `20261226100000_sales_by_group.sql`; conferência `infra/tests/sales-by-group-check.sql`.

## A regra

> A venda é do primeiro grupo em que a Girumo viu a compradora, entre os grupos em que ela estava quando comprou.

Mora só em `sales_first_group`. "Estava" é uma das duas:

1. entrou por ele: contato com o grupo de origem e `entered_at` antes da compra;
2. está na lista do grupo: `first_seen_at` antes da compra e, na última leitura feita antes dela, ainda estava lá. Quem está na
   última leitura do próprio grupo continua nele: loja com dois números lê os grupos em horas diferentes.

A leitura que só trouxe o número da loja (o WhatsApp às vezes devolve o grupo assim) não conta como leitura do grupo.

Ganha a data mais antiga; empate, o menor `whatsapp_group_id`. Não contam: grupo que a loja não administra, equipe, número da
loja, telefone de mais de uma pessoa, número de fora do Brasil e pessoa esquecida. A venda fica "fora dos grupos", nunca some.

## Contrato

- **`sales_by_group(p_tenant, p_from, p_to)`**: `whatsapp_group_id`, `group_name`, `total`, `sales`, `buyers`. Grupo nulo é
  "fora dos grupos" e só vem quando há venda fora. A soma das linhas é o total do período.
- **`sales_counted`**: o que é venda. Tudo o que está em `orders`; com a Jornada ligada e sem o Bling ativo, também a paga na
  Yampi que não tem pedido em `orders`. A mesma conta de `journey_rel_sales`, para o funil e este bloco darem o mesmo total.
- **`sales_months(p_tenant)`**: os meses de Brasília com venda, do mais novo para o mais antigo.
- **`sales_by_campaign(p_tenant)`**: tudo o que está em `orders`, por campanha.
- **`GET /api/resultados/por-grupo?mes=AAAA-MM`**: `{ mes, total, vendas, grupos: [{ id, nome, total, vendas, compradoras }],
  fora: { total, vendas }, meses }`. Sem `mes`, o de agora. `nome` pode ser nulo.
- **`GET /api/resultados/vendas`**: `{ total, vendas, campanhas: [{ id, total }] }`.
- As duas rotas: dono, admin e operador; vendedora recebe 403. A loja é a da sessão.

## Passagem

- `journey_sales_in_group` usa a mesma regra. `REGRA` do crédito foi a 3: o cron refaz todas as vendas uma vez.
- O nome é o de agora em `groups`. Grupo que saiu da lista da loja continua com as vendas dele e com o último
  nome que os contatos guardaram; sem contato, o nome vem nulo.
- **Limites conhecidos.** O banco guarda só a última vez em que cada pessoa apareceu, não cada leitura de cada grupo:
  em loja com dois números que leem em horas diferentes, quem comprou e saiu do grupo antes da leitura seguinte dele pode
  ficar "fora dos grupos". E o pedido do Bling visto em outro dia é gravado às 12h: quem entrou no grupo à tarde e comprou
  no mesmo dia fica fora.
- Entre a compra na Yampi e a venda que a vendedora anota do mesmo pedido, a Jornada junta as duas na rodada seguinte (5 min).
  Até lá, em loja sem Bling, as duas aparecem.

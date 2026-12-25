# Jornada V6: marcar de onde veio a venda sem origem

25/12/2026. Migração `20261225300000_jornada_marcar_origem.sql`; conferência `infra/tests/jornada-relatorio-check.sql`.

## Por que

O funil mostra quanto ficou "Sem origem", e poucas vendas grandes somam a maior parte desse valor. Marcar essas vendas é
rápido, mas a lista de clientes vinha por data, e "Como conheceu a loja?" não tinha resposta para quem já comprava antes de
a loja usar a Girumo.

## Contrato

- **"Já era cliente"** (`ja_era_cliente`) entra em `journey_sales.declared`, no `POST /api/vendas/[id]/origem` e na tela. É
  origem contada como as outras: `via` = `declarada`, canal "Já era cliente", `tipo` = `indefinido`.
- **Quem já era cliente não faz primeira compra.** Da venda marcada em diante, `first_purchase` é falso, mesmo que a
  marcada seja cancelada. As de antes dela não mudam. O filtro "Primeira compra" do funil fica só com cliente nova.
- **A lista "Sem origem"** (`journey_people_page`, `p_filtro` = `sem_origem`) vem do maior valor para o menor. Os outros
  filtros seguem pela data mais nova. O cursor continua sendo `<número>_<id>`: quem chama não muda.

## Passagem

- A lista de respostas mora em três lugares: `ORIGENS_DECLARADAS` (`lib/vendas/tipos.ts`), `CANAL_DECLARADO`
  (`lib/jornada/credito.ts`) e a conferência `journey_sales_declarada_valida` no banco. `rodada.integration.test.ts` marca
  uma venda com cada resposta: faltando um dos três, ele reprova.
- `REGRA` do crédito não subiu: nenhuma venda gravada tinha a resposta nova.

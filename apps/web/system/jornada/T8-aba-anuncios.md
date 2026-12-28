# T8: na aba Anúncios, o total só divide pelo gasto o que veio de campanha com gasto — 28/12/2026

A aba conta todo cadastro com origem: o de anúncio, o do link da bio e o que chegou sem nada no link. O retorno e o custo por
cadastro do total dividiam tudo isso pelo gasto que a Girumo conhece. A linha da campanha estava certa; o total, não.

## Contrato

Nenhuma rota nova, e o banco não muda. A regra mora em `lib/resultados/conta-do-gasto.ts` (puro): `contaDoGasto(relatorio)`
soma as campanhas com gasto, e o cartão do topo, o funil e o pé da tabela leem dela.

| Linha de campanha | Entra no custo e no retorno do total? |
|---|---|
| Com gasto, tenha cadastro ou não | Sim |
| Com `gasto: 0`: a conta conhece a campanha, e o gasto do período é zero ou está na linha de outro texto da mesma campanha | Sim |
| Com `gasto: null`: ninguém sabe o gasto dela | Não. A nota diz quantas são |
| Sem campanha no link, "(sem UTM)" | Não |
| De conversa, sem venda ligada (o retorno dela já era `–`) | Não, nem o gasto. A nota diz quanto ficou de fora |

- `gasto: 0` na linha é novo, e só em loja com a Jornada (`comGastoDaJornada`). Na tabela sai `–`, como antes.
- Cadastros, degraus, vendido e pedidos do total continuam de todo mundo.
- Há gasto e nenhum cadastro ligado a ele: `–`, nunca `0,0×`. Com cadastro e sem venda, `0,0×` é verdade.
- Todo cadastro em campanha com gasto: a tela é a de antes, sem nota.
- `vendido` do topo se chama "Vendido pra quem se cadastrou": inclui quem não veio de anúncio.
- Sem `ads:manage` nada muda: o gasto chega `null`, e não há nota.

Isto troca a regra do total na spec `2026-10-10-funil-anuncios-design.md` (§1, "Gasto proporcional"): lá ele dividia tudo.

## Passagem

- A pessoa que comprou por duas campanhas está nas duas linhas. O custo por comprador usa no máximo os compradores do total.
- Conta com leitura parada não é tratada aqui: quem avisa é o Funil e a tela Rastreamento.

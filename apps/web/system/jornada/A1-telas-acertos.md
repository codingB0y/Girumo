# Jornada: acertos de tela — 24/12/2026

## Feito

- **Funil sem visita medida** (loja só com anúncio que abre o WhatsApp): com venda com origem ou gasto no período, o aviso de
  instalar fica em cima e embaixo vão período, planilha, números da loja e a tabela. Sem nenhum dos dois, como antes; só os
  botões de período ficam quando o escolhido não é o de 30 dias, para dar para voltar. Regra: `temOrigemOuGasto` (`lib/jornada/tela-funil.ts`).
- **Prévia do código em aparelho dividido** (`verCodigo`): a mesma `aparelhosDivididos` da tela Clientes; só visitas sem pessoa. Sem
  nenhuma, a rota responde `{ aparelhoDividido: true }` (200) e a tela diz isso, em vez de "Não achei esse código".

## Não feito

- **Número do conjunto em Clientes:** não reproduz. A linha do tempo, o resumo e a lista não desenham `conjunto`
  (`lib/jornada/tela-clientes.ts`, `textoDaOrigem`), ao contrário do que diz `campanha-pelo-conjunto.md`.
  Se a URL do anúncio tiver o número no `utm_campaign`, é ele que aparece como campanha; isso é outro acerto.

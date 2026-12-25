# F3 — Brinde que não aparece: o editor diz por quê

## Contrato

- `store_product_sync.gift` recusado agora leva `conta`: `{"recusados":[{"motivo":"desativado","campos":[...]}],"conta":"loja-exemplo"}`.
  Os 5 guardados vêm em ordem: `desativado`, `prazo`, `produto` e depois o resto.
- `motivoSemBrinde` (`lib/yampi/brinde.ts`): um motivo, ou null (leitura com mais de 60 min, outra conta, nada recusado).
- `RespostaDoEditor.brindeRecusado?`: só o motivo, só em modelo com `mostraBrinde` e sem brinde. `campos` não sai do banco.
- Tela: aviso nas partes `brinde` (Loja) e `gaveta` (`aviso-do-brinde.tsx`). A página pública não usa o motivo.

## Passagem

- Recusa gravada antes desta mudança não tem `conta`: fica sem aviso até a leitura seguinte (até 10 min).
- O editor lê o motivo ao abrir a página: depois de arrumar na Yampi, é preciso recarregar.

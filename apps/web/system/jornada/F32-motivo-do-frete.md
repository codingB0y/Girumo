# Jornada F32: por que o frete não saiu

## Contrato

Nenhuma rota nem resposta muda: quem compra vê o mesmo de antes. Migração `20261230020000_motivo_do_frete.sql`: duas colunas
em `yampi_connections`, vazias em toda loja.

- **`quote_error`:** por que a última consulta de frete não saiu, numa linha. Vazio = a última saiu, com ou sem opção.
- **`quote_error_at`:** quando.

| O que a Yampi fez | `quote_error` |
|---|---|
| Recusou (4xx) | `HTTP 422: <frase dela> · <campo> (<o que ela disse dele>)` |
| Recusou sem frase nem campo | `HTTP 404: {status_code:number}`: nomes e tipos do que veio |
| Aceitou, e nada do que veio se lê | `HTTP 200: [{service:string}]`: também só nomes e tipos |
| Não respondeu em 4 s | `sem resposta` |
| 429 ou 5xx | `HTTP 429`, `HTTP 500` |
| 401 | nada: a conexão já fica como `credencial_invalida` |

Conectar a Yampi de novo apaga as duas. Nenhuma tela salva pedido desde o F33.

`YampiErro.motivo` só vem para quem chama a API com `comMotivo` (hoje, só o frete). A mensagem do erro e as linhas de log
continuam fixas, sem nada do que a Yampi escreveu.

## Passagem

- **Por que existe:** a recusa virava `recusou_NNN` no log e o resto se perdia. Não dava para saber se o problema era o pedido
  de teste, o CEP ou o frete configurado na Yampi.
- **O que ele mostrou (30/12/2026):** `HTTP 422: 422 Unprocessable Entity · order_id (Pedido inválido para realizar nova
  cotação de frete)`, igual em três CEPs. O que isso mudou: `F33-frete-no-pagamento.md`.
- **Nenhuma tela mostra.**
- **O que não entra:** CEP, número de pedido, telefone, documento, e-mail e link viram `…` (`lib/yampi/motivo.ts`). Da forma
  de uma resposta saem nomes e tipos, nunca um valor.
- **Não atrasa quem compra:** a gravação corre em `after()`. Se falhar, sai uma linha fixa no log e a resposta é a mesma.
- **Formato desconhecido deixou de contar como "sem frete":** guarda a consulta, conta para a pausa das três recusas e sai no
  log como `outro_formato`. O conserto, se acontecer, é a função `opcao` de `lib/yampi/frete.ts`.
- A gravação só vale para o pedido que foi consultado: outro salvo no meio não herda o motivo.

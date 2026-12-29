# Jornada V7: grupo só quando se sabe que foi num grupo

28/12/2026. Sem rota nova e sem migração.

## Por que

O tipo `grupo` da visita é de todo link aberto no WhatsApp, num grupo ou numa conversa, e na tela ele se chama "Grupo e
WhatsApp". A frase da venda dizia "Veio de um grupo do WhatsApp" para os dois. O cartão "Link para postar" (F30) dá um link
próprio para conversa (`?src=wa`), e a venda de quem o abriu diria que a pessoa veio de um grupo.

## Contrato

- **`deGrupo`** entra em `ultima` e `antes` de `GET /api/jornada/codigo/[codigo]` e de `POST /api/jornada/quem`. É verdadeiro
  quando a fonte ou o meio do link tem a palavra "grupo" (`postadoEmGrupo`, em `lib/jornada/entrada.ts`): `src=grupo`,
  `src=grupo-ofertas`, `utm_medium=grupo`. A marca em si não sai do servidor.
- **`rastro.texto`** de `GET /api/vendas` e **`origem`** de `GET /api/jornada/hoje` usam a mesma regra.

| De onde veio | Frase |
|---|---|
| estava num grupo da loja (lista de membros) | Veio de um grupo do WhatsApp |
| link com a marca de grupo | Veio de um grupo do WhatsApp (ou do Facebook, conforme o canal) |
| link aberto no WhatsApp, sem a marca | Veio do WhatsApp |
| recompra, com a primeira compra pela lista de membros | Recompra: veio de um grupo do WhatsApp |
| recompra, com a primeira compra por um link do WhatsApp | Recompra: veio do WhatsApp |

O crédito não guarda a marca: `estadoDaOrigem` a lê da visita, numa consulta para a lista inteira. Na recompra e depois que
a visita sai do banco (400 dias) a marca não existe mais, e a frase fica em "WhatsApp".

Nada muda no funil, na conta do crédito nem nas vendas já gravadas. A planilha dos cortes passa a dizer "grupo e WhatsApp" na
coluna Tipo, como a tela.

## Passagem

- Frase nova sobre uma visita do tipo `grupo` usa `deOndeVeio` (`lib/painel/origem-da-venda.ts`): o tipo sozinho não prova que
  foi num grupo.
- Nos testes, `soAsPedidas` (`test/postgrest-filtrante.ts`) devolve só as colunas que a consulta pediu, como o banco. Sem a marca
  no `select`, eles reprovam.

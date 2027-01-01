# F36: o mês vira sozinho em todo texto

Sem migração, sem campo novo, e a `versao` dos modelos não muda.

## Contrato

- **`{mes}` vale onde `{loja}` vale:** em todo texto de toda página (artigo do blog, oferta, quiz, página de texto…), na lista e
  no feed do blog, no título e na descrição da busca, nos dados que a busca lê e na mensagem de um link do WhatsApp. Vira o mês
  de Brasília na hora da visita: `janeiro de 2027`. Antes valia em três modelos.
- **No dia 1º a cópia cai:** o mês entra na `versao` de `/api/site/frente`. O site da loja que fica na frente larga as cópias que
  guardou, e a primeira visita do mês já lê o mês certo.
- **Endereço de artigo novo:** sai do título sem o `{mes}`.
- **Editor:** a dica "{mes} vira o mês de hoje." aparece uma vez por parte, quando algum texto dela usa a marca e a ajuda do
  campo ainda não diz isso.

## Passagem

- A troca mora só em `trocarLojaEMes` (`lib/modelos/contexto.ts`). Marca nova que não dependa de produto entra ali, na lista
  `MARCAS` de `components/painel/modelos/campos.tsx` e, se muda sem nada mudar no banco, em `versaoDasPaginas`.
- Não use no que já passou: a legenda de um print com o preço de um mês, ou "consultado em outubro de 2026", continua digitada.
- Publicar um artigo de novo muda o "atualizado em" dele. Com `{mes}` no texto, virar o mês não pede publicação.
- O título de busca da página de produto (`/produto/<slug>`) e o de cada produto só aceitam as marcas do produto: com `{mes}`, vale
  a regra de sempre.
- **Voltar atrás:** reverter o PR. Texto que já usa `{mes}` fora da Loja, do Início e da nota do Catálogo passaria a mostrar a
  marca crua: trocar antes pelo mês digitado.

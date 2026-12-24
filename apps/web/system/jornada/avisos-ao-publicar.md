# Avisos ao publicar — 24/12/2026

A loja sabe, no campo e na hora de publicar, qual botão a página vai esconder e qual produto não vai aparecer ou não dá para comprar.

## Contrato

- `POST /api/site/paginas/[id]/publicar` e `…/versoes/[versao]` → o `200` ganha `avisos: { parte, campo, nome, texto }[]`, na ordem da
  tela, `[]` sem nada a dizer. Aviso nunca trava: a loja precisa poder mexer numa página no ar enquanto o produto não volta.
- `GET /api/site/paginas/[id]` → `paginas[]` ganha `situacao`; novo `redirecionamentos: { "<antigo>": "<novo>" }`.
- `lib/modelos/avisos.ts` (puro) é a regra única. `avisoDoCampo(campo, valor, dados)` → a frase ou `null`: o editor mostra
  embaixo do campo, a publicação na folha "Sua página está no ar".
- **Botão:** página em rascunho ou pausada; endereço antigo que não leva a página nenhuma; botão para produto.
- **Produto:** escondido ou fora do catálogo, em todo campo `produtos`. O resto depende do `papel` do campo no modelo:

| `papel` | O que a página faz | Avisa também |
|---|---|---|
| (nenhum) | só mostra o produto | nada |
| `compra` | botão de pagar em cada um | sem estoque, sem link de pagamento |
| `compra_junta` | um botão paga todos; sem um deles a opção sai | sem estoque, sem link, pela opção inteira |
| `indica` | sem estoque, o produto sai da página | sem estoque |
| `dados` | só acrescenta dado a um produto que a página já mostra | nada, nem escondido |

## Passagem

- **Modelo novo:** todo campo `produtos` ganha o `papel` que tem na página. `avisos.test.ts` monta a página e compara com a frase:
  o modelo novo entra ali.
- **M11:** com o modelo de produto pronto, trocar a frase fixa de `avisoDoLink` pela da página `/produto` (`avisoDaPagina`), e
  conferir o produto do link, que pode não existir mais. Hoje um modelo qualquer publicado em `/produto` faz o botão aparecer e cair
  em 404 (`destinoDoLink` só olha se há página no ar).
- Voltar para a aba do editor relê páginas, endereços e produtos.
- Voltar atrás: reverter o PR. Não há migração.

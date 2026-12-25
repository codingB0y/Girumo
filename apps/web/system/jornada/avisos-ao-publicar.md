# Avisos ao publicar — 24/12/2026

A loja sabe, no campo e na hora de publicar, qual botão a página vai esconder e qual produto não vai aparecer ou não dá para comprar.

## Contrato

- `POST /api/site/paginas/[id]/publicar` e `…/versoes/[versao]` → o `200` ganha `avisos: { parte, campo, nome, texto }[]`, na ordem da
  tela, `[]` sem nada a dizer. Aviso nunca trava: a loja precisa poder mexer numa página no ar enquanto o produto não volta.
- `GET /api/site/paginas/[id]` → `paginas[]` ganha `situacao`; novo `redirecionamentos: { "<antigo>": "<novo>" }`.
- `lib/modelos/avisos.ts` (puro) é a regra única. `avisoDoCampo(campo, valor, dados)` → a frase ou `null`: o editor mostra
  embaixo do campo, a publicação na folha "Sua página está no ar".
- **Botão:** página em rascunho ou pausada; endereço antigo que não leva a página nenhuma; botão para
  produto sem página do modelo Produto em `/produto`, ou para um produto que não existe, está escondido ou saiu do catálogo.
- **Produto:** escondido ou fora do catálogo, em todo campo `produtos`. O resto depende do `papel` do campo no modelo:

| `papel` | O que a página faz | Avisa também |
|---|---|---|
| (nenhum) | só mostra o produto | nada |
| `compra` | botão de pagar em cada um | sem estoque, sem link de pagamento |
| `compra_junta` | um botão paga todos; sem um deles a opção sai | sem estoque, sem link, pela opção inteira |
| `indica` | sem estoque, o produto sai da página | sem estoque |
| `dados` | só acrescenta dado a um produto que a página já mostra | nada, nem escondido |

- **Frete** (25/12): página de modelo com `mostraFrete` (Loja, Início, Produto e Oferta) numa loja com a Yampi conectada e sem o
  pedido de teste (M9b). Vem com `link`, como o da política: o que resolve está noutra tela. O link abre o próprio campo
  (`#yampi-frete`), no último cartão de Integrações. Some quando a loja salva o pedido. Loja sem Yampi, ou com a conexão caída,
  não recebe: lá falta conectar, e o cartão da Yampi já diz.

## Passagem

- **Modelo novo:** todo campo `produtos` ganha o `papel` que tem na página. `avisos.test.ts` monta a página e compara com a frase:
  o modelo novo entra ali. Se ele leva o script da sacola, ganha também `mostraFrete` (o mesmo teste cobra).
- Voltar para a aba do editor relê páginas, endereços e produtos.
- **Link que abre um ponto de uma tela do painel:** cada cartão lê o seu e cresce quando chega, então um `scrollIntoView` só para no
  lugar errado. `components/painel/ir-ate.ts` acompanha até 8 s, ou até a pessoa mexer na tela.
- Voltar atrás: reverter o PR. Não há migração.

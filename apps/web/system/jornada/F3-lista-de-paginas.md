# F3: lista da tela Páginas

Com 23 páginas, no celular "Suas páginas" só começava depois de todos os modelos, e os artigos se misturavam às páginas.
Sem migração.

## O que mudou

- Loja com alguma página (pronta ou de captação) vê "Suas páginas" antes de "Modelos". Carregando ou com erro, também:
  não dá para afirmar que ela não tem nenhuma.
- Páginas-modelo em um cartão só, uma linha cada (`ListaDoSite`): nome, "modelo · endereço", situação e "Fora do Google".
  Ordem: `/` primeiro, depois pelo endereço (`organizarPaginas`).
- Artigos (`modelo === "artigo"`) em "Artigos do blog", um `<details>` que abre sozinho com até 3. Dentro, do mais novo
  para o mais antigo (a ordem da API). `listarPaginas` desempata `created_at` por `path`, não por `id`.
- Com modelos na tela, "Nova página" leva a `#paginas-modelos` (foco no título) e o formulário de captação fica no link
  "Só quer uma página simples de captação? Criar uma", no fim da seção.
- Loja sem modelos: tela igual à de antes. As etiquetas de captação não mudaram.

## Conferir

`prontas.test.ts`, `site-paginas.test.ts` e `e2e/painel-paginas-lista.spec.ts` (390px, 22 páginas inventadas).

## Ficou como estava

O botão "Criar minha primeira página", do cartão de loja sem página, ainda abre o formulário de captação.

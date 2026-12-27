# F28: a página vai até a borda do celular

Sem migração, sem campo novo, e a `versao` dos modelos não muda.

## Contrato

- Toda página de modelo sai com `viewport-fit=cover`. A barra do pé encosta na borda do iPhone, e os
  `env(safe-area-inset-*)` do CSS passam a valer.
- Com o celular deitado, o recorte da câmera ficaria em cima do texto. `renderPagina` põe a margem dos lados no `body`, antes
  do CSS do modelo. Em pé e no computador ela é zero.
- `corDoNavegador` do modelo (`principal`, `destaque`, `fundo` ou `texto`) é a cor da barra do navegador no celular, já com a cor
  da loja e o ajuste do contraste. Sem ele, o navegador decide. Hoje: `loja` e `produto` com a principal, `quiz` com o fundo.
- O balão do chat fica acima da barra do pé em toda largura que tem a barra: até 899 px.
- A página "não encontrada" da loja não muda: não tem nada na borda, e ela também responde no domínio de links, que está em
  anúncio (`e2e/dominio-de-links.spec.ts` compara letra por letra).

## Passagem

- O que é `position:fixed` não herda a margem do `body`: conta os lados na própria regra, como o `.barra` dos modelos, a gaveta
  do carrinho, o aviso de cookies da etiqueta (`medidor/a.ts`) e o chat em tela cheia (`conversa.css`). Barra nova sem isso
  reprova em `render.test.ts`.
- Modelo que trata os lados do jeito dele zera a margem no `body`, como o quiz.
- Mudou a largura em que a barra some? Mude junto a do balão, em `chat-na-pagina.ts`. O mesmo teste compara as duas.
- Deitado, a faixa ao lado da página fica na cor do fundo dela, como o Safari faz numa página sem `cover`.
- No Chromium, dá para imitar o recorte com `Emulation.setSafeAreaInsetsOverride` (CDP): ver `e2e/modelos-inicio.spec.ts`.

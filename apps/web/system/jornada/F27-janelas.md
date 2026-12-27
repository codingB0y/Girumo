# F27: a janela da página em qualquer navegador

Vale para o vídeo, a foto ampliada, os tamanhos e a ficha do catálogo. Sem migração, sem campo novo, e a `versao` dos modelos
não muda.

## Contrato

- Janela de modelo é um `popover`: o atributo sem valor, um botão com `popovertarget` e o X com `popovertargetaction="hide"`. É por
  ` popover ` no corpo, com um espaço de cada lado, que `renderPagina` sabe que a página tem janela.
- Só na página pública que tem janela entram `comJanelas(css)` e `SCRIPT_DAS_JANELAS` (`lib/modelos/janelas.ts`), este antes do
  script do modelo. A prévia do editor não roda script: lá a janela é a do navegador.
- O escuro em volta é o `::before` da janela. O toque ali fecha, não chega ao que está atrás, e o foco volta a quem abriu.
- `data-toque-fecha` na janela: qualquer toque fecha, também dentro dela (a foto ampliada).
- Navegador sem `popover` (iPhone até o iOS 16, Chrome até o 113): a janela vira um `<dialog>` com os mesmos atributos e filhos, com
  `hidePopover()` e com o aviso `toggle` (`newState` `open` e `closed`). Sem `<dialog>` também, ela fica escondida.
- No CSS do modelo, `:popover-open` sai como `:is(:popover-open,[open])`.

## Passagem

- Janela nova: não use o `::before` dela (um teste reprova), nem `transform`, `filter` ou animação de posição nela. O escuro é
  `position:fixed` e passaria a caber só na janela.
- A janela tem a largura do que mostra. Faixa vazia ao lado do vídeo conta como dentro, e o toque nela não fecha: foi por isso que
  a da oferta ganhou `width:fit-content`.
- No script do modelo, ouça `toggle` e leia `e.newState`; para fechar, `hidePopover()`. `querySelector(":popover-open")` dá erro em
  navegador antigo, então fica dentro de `try`. Lá é o próprio `<dialog>` que prende o foco.
- A de tamanhos abre de dentro da do vídeo. No navegador atual ela fica por cima, e fechar volta ao vídeo. No `<dialog>` abre uma
  por vez: a do vídeo fecha.
- Para testar sem o recurso, troque a palavra `popover` no HTML que chega, como em `e2e/modelos-loja.spec.ts`.

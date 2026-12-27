# F26: a cor da página sai calculada do servidor

Sem migração, sem campo novo, e a `versao` dos modelos não muda.

## Contrato

- `comCoresProntas(css)` (`lib/modelos/cor-pronta.ts`, puro) roda em `renderPagina`: vale na página pública, na prévia do editor
  e na galeria.
- O modelo escreve o tom a partir da marca, como sempre: `color-mix(in srgb, …)`, `oklch(from …)` ou `rgb(from …)`. A página sai
  com o valor pronto: hexadecimal, `rgb(r g b/a)` quando há transparência, ou `oklch()` quando a variável foi desenhada em
  `oklch()`, para não perder o tom que o hexadecimal não alcança.
- A conta entende hexadecimal, `rgb()`, `oklch()`, `transparent`, `var()` de cor da página e, num canal, uma operação só
  (`calc(l + .15)`). O que ela não entende sai como entrou.
- O `@supports (color:oklch(from …))` sai da página quando tudo dentro dele foi calculado. Os comentários do CSS também saem.

## Passagem

- Fica para o navegador só a cor que depende de onde o elemento está: `currentColor` e variável que muda fora do `:root`.
  Navegador sem `color-mix()` descarta essa declaração inteira. Hoje sobra uma, a borda tracejada do esgotado, que nele sai na
  cor do texto.
- Quem erra a conta: iPhone até o iOS 16.1 e Chrome até o 110 (não têm `color-mix()`); iPhone do iOS 16.4 ao 17.6 e Chrome do 119
  ao 121 (cor relativa de uma versão antiga da regra, com o `@supports` respondendo que sim).
- Modelo novo entra sozinho na conferência: `cor-pronta.test.ts` monta cada um de `MODELOS_PRONTOS` com três marcas e reprova se
  sobrar conta de cor.

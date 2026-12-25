# F2: "último produto visto" no topo da Loja

## Contrato

Parte nova `visto` da Loja (pode esconder). Sem migração e sem subir a `versao`.

```json
{ "visto_olho": "Você estava vendo", "visto_botao": "Continuar" }
```

- Sem `visto_olho` a tira não existe: Loja já gravada não muda. `visto_botao` vazio vale "Continuar".
- `localStorage`: `girumo_visto` (no host da Girumo, `girumo_visto_<marca da loja>`), valor `{ slug, nome, foto, em }`.
  Grava na página do produto ao abrir e, na Loja, no toque em comprar ou no vídeo de um cartão.
- Aparece entre 30 minutos e 30 dias depois, só para produto com cartão e estoque na Loja. Leva à página do produto; sem
  ela no ar, ao cartão.

## Passagem

- Nada sai do navegador. O que é lido é conferido: endereço na lista da própria página, nome por `textContent` cortado em
  60, foto só do próprio host.
- `renderPagina` põe o nonce em `<script data-nonce>` escrito pelo `corpo` de um modelo (script antes da primeira pintura).
- A página do produto ganhou atributos `data-visto*` no `<main>`.
- O toque de comprar só guarda com a tira na página (com `visto_olho`).

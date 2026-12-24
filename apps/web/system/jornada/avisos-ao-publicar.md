# Avisos ao publicar — 24/12/2026

A loja sabe, no campo e na hora de publicar, qual botão a página vai esconder e qual produto não vai aparecer.

## Contrato

- `POST /api/site/paginas/[id]/publicar` e `…/versoes/[versao]` → o `200` ganha `avisos: { parte, campo, nome, texto }[]`, na ordem da
  tela, `[]` sem nada a dizer. Aviso não trava: a página já está no ar.
- `GET /api/site/paginas/[id]` → `paginas[]` ganha `situacao`; novo `redirecionamentos: { "<antigo>": "<novo>" }`.
- `lib/modelos/avisos.ts` (puro) é a regra única. `avisoDoCampo(campo, valor, dados)` → a frase ou `null`: o editor mostra
  embaixo do campo, a publicação na folha "Sua página está no ar".
- **Avisa:** botão para página em rascunho ou pausada; endereço antigo que não leva a página nenhuma; botão para produto sem a
  página `/produto` no ar; produto escondido ou fora do catálogo; sem estoque; sem link de pagamento, só onde a página vende.
- **Trava** (`422`, `sem_destino`, no primeiro campo): a página vive de produto e nenhum dos escolhidos aparece. Falta de
  estoque nunca trava.
- Campo `produtos` do modelo: `compra: "cada" | "juntos"` = a página tem botão de pagar para eles (`juntos` = um botão para todos,
  e faltando um a opção inteira sai); `semAviso` = o campo só acrescenta dado a um produto que a página já mostra.

## Passagem

- **Modelo novo:** campo `produtos` com botão de pagar leva `compra`. "Vive de produto" = campo `produtos` obrigatório, fora de lista
  opcional e de parte que se pode esconder: não precisa marcar nada.
- **M11:** link `produto` com um produto que não existe mais ainda não trava nem avisa. A regra entra em `semDestino`
  (`lib/modelos/publicar.ts`).
- Voltar para a aba do editor relê páginas e endereços (`comMarcaNova`); a lista de produtos, só ao recarregar. O que a
  publicação responde é sempre o de agora.
- Voltar atrás: reverter o PR. Não há migração.

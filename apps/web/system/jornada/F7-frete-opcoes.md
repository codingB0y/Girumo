# Jornada F7: as opções do frete

## Contrato

A rota não mudou. Muda o que o navegador escreve (`lib/modelos/frete/navegador.ts`):

- **Bloco da página** (`[data-frete-sku]`): as três mais baratas, em duas linhas (nome e prazo, preço à direita), com
  "Você escolhe a entrega na hora de pagar." em cima. **Gaveta:** todas, na ordem da rota.
- Preço zero é "Grátis". Prazo `"N dia(s)"` vira "Chega em até N dias" (na gaveta com contas, o texto de `sacola_prazo`);
  texto livre sai como veio.
- Lista vazia: "O frete aparece na tela de pagamento, antes de você pagar." Rota ou rede com erro (e conferência da sacola
  falhada): "Não deu para calcular agora. " antes da mesma frase.

## Passagem

O desenho do bloco mora em `CSS_DA_SACOLA` (`.gf[data-frete-sku]`); cada modelo dá só o fundo, pelas variáveis dele
(`--branco`, caindo em `--marca-fundo`). `sacola/script.gerado.ts` está com 5.952 de 6.144 bytes em gzip.

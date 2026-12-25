# Frases que os scripts das páginas escrevem

## Contrato

Sem campo novo e sem migração.

- `dddDaLoja(marca)`, em `lib/modelos/marca.ts`: o DDD do WhatsApp dos Dados da loja, ou 11 quando não há número do Brasil.
- Grupo VIP e Quiz levam esse DDD em `data-ddd` no campo do número. O script lê dali o exemplo da mensagem de erro.

## Passagem

- Artigo: quando o navegador não deixa copiar, o botão passa a dizer "Copie o endereço na barra do navegador".
- CEP errado no bloco de frete do Produto e da Oferta: mesmo peso de letra da mensagem de frete que falhou.
- CEP na gaveta da sacola: o foco é a cor da borda, como na página original. O `outline` transparente só aparece no modo
  de alto contraste do sistema, em que a cor da borda some.
- O retrato do quiz (`quiz.test.ts`) mudou só pelo `data-ddd`: sem esse atributo o HTML continua igual byte a byte.

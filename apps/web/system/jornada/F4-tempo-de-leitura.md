# F4 — Tempo de leitura igual ao do blog de origem

## Contrato
Sem campo novo e sem migração. A conta: palavras do `corpo` divididas por 200, arredondadas para o mais próximo, no
mínimo 1. `wordCount` dos dados da busca segue a mesma conta.

- **Entram** os textos do convite do meio (`chamada_*`), uma vez por bloco `chamada`: sem título ele não sai, sem destino
  não sai o segundo botão.
- **Ficam fora** os blocos `pergunta`, o subtítulo logo antes deles, o resumo do começo, e o nome e o preço dos produtos
  (não estão no conteúdo).
- **Palavra** é tudo o que fica entre espaços, e cada marca (`**`, link) vale um espaço: `**kit**.` são duas, como no blog
  de origem. A `|` sozinha, que separa as linhas da etiqueta, não conta.

## Passagem
O número é gravado ao publicar (`site_pages.seo.minutos`). Artigo já publicado só muda na lista na próxima publicação;
a página do artigo calcula na hora.

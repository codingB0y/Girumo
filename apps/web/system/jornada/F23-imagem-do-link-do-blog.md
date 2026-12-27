# F23: a imagem do link da página do blog

## Contrato

- Página do blog sem imagem escolhida em "Como aparece na busca": o link dela numa conversa mostra a imagem do artigo mais novo, a
  mesma que o link desse artigo mostra (a escolhida nele, ou a capa). Antes era a primeira foto da página, em geral a de quem
  escreve.
- A imagem que a loja escolhe na página do blog vence. Sem artigo no ar, ou com o mais novo sem imagem nenhuma, volta a valer a
  primeira foto da página.
- Vale na página publicada e na miniatura do painel. Nenhum outro modelo segue os artigos.
- `ArtigoNaLista.imagemDoLink` (opcional): o id da mídia. Falta no que o cache guardou antes deste PR, por até 5 minutos; quem lê
  cai na primeira foto da página.

## Passagem

- A ordem é a da lista: o primeiro é o artigo em destaque.
- `buscaPadrao` recebe os artigos em `artigos`; quem chama sem eles tem o resultado de antes.
- Loja que já tinha escolhido uma imagem para a página do blog continua com ela: para seguir o mais novo, é tirar a imagem no painel.

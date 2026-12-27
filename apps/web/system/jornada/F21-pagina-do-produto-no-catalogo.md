# F21: cada produto com a própria página dentro do catálogo

## Contrato

- O modelo Catálogo ganhou "O que o cartão abre" (`cartao_abre`). `compra`, que é o padrão, fica como era. Com `aqui`,
  `<catálogo>/<slug do produto>` é a página dele: preço por peça e total, vídeo, conta da revenda, fotos que abrem grandes, o que
  dá para conferir antes de pagar e os outros do grupo. O pedido é pelo WhatsApp, com produto, preço e código na mensagem. Dali
  ninguém vai ao pagamento.
- Quem tem página: `modelo.comPagina({ conteudo, produtos, caminho })`, na ordem da lista. Não tem: catálogo sem preço à mostra
  ou que é a página inicial; produto de "Produtos que continuam na página de compra" (`na_compra`), cujo cartão segue levando a
  ela; e slug igual ao de um grupo ou de uma categoria, porque aquele endereço já era deles.
- Respostas: 200 na página; `302` para a geral quando o produto acabou e a loja esconde os esgotados, como na categoria vazia; 404
  no que a loja não tem. O endereço mantido (F16) vale aqui também: `/catalogo/kit` pode abrir `/catalogo/<slug>`.
- `resolverFilho` pode dizer `inteiro` (o título não leva o da página de cima) e `imagem` (a do compartilhamento).
- `data-girumo-produto` só existe nos dois botões de pedir e no preço total do produto aberto. É por ele que a etiqueta e o site da
  loja sabem de quem é a visita e quanto custa.
- Com a opção desligada, o HTML do catálogo é o mesmo de antes, byte a byte.

## Passagem

- `Parte.doProduto`: a parte só vale com a opção ligada. Sem ela o editor não mostra a parte, e o que está escrito ali não trava
  publicar nem vira aviso (`partesEmUso`). Escolhida, a prévia abre um produto, e o seletor troca de qual.
- Campo vazio sai com o texto de sempre. O que afirma algo da loja (`promessa`) nunca tem texto de sempre. Marca sem valor neste
  produto derruba a frase inteira; marca que não existe aparece como foi digitada.
- As contas são as da página de produto (`valoresDasMarcas`), com a linha de "Conta por peça" do SKU. `{o}` e `{os}` são novas nas
  duas páginas: seguem a palavra da loja, como em "Os conjuntos" e "As calças".
- O CSS desta página só vai nela (`cssDaPagina`). O vídeo no toque é o mesmo trecho da página inicial (`video-no-toque.ts`).
- Com o site da loja na frente (F15), o endereço mantido entra na lista que ele lê; os outros chegam pelo começo `/catalogo/*`.
- O `sitemap.xml` lista a página de cada produto no endereço que a visita vê, se o próprio catálogo pode aparecer na busca. O dia é
  o da publicação do catálogo: a leitura da Yampi muda a data dela várias vezes por dia, e data que muda à toa faz o Google deixar
  de acreditar nas do site inteiro. As categorias não entram.
- `FILHOS`: `soDeBaixo` = o caminho sozinho não é página (`/produto`); `naBusca` = os endereços de baixo que o mapa lista.
- A página não leva dado estruturado de produto.

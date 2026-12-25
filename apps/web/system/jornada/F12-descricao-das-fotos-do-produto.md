# A descrição de cada foto do produto

## Contrato

- A gaveta de Produtos ganha **Descrição das fotos** (`store_products.showcase.descricaoDasFotos`: id da foto → texto, até 500 letras,
  opcional), só para as fotos que a loja enviou. É o `alt` da foto na página de produto (a pequena e a ampliada) e na ficha do catálogo.
- Foto sem descrição, na página de produto: `<nome do produto>, foto N`. Antes ia vazia, e o Google não tinha o que ler dela. Vale também
  para a foto da Yampi que ficou sem texto por causa do nome próprio.
- `PATCH /api/site/produtos/<sku>` sem a chave deixa o gravado, como `fotos`; com a chave, grava só as de fotos que estão em `fotos`.

## Passagem

- O texto é guardado pelo id, não pela posição: mudar a ordem não troca a descrição de foto, e tirar a foto tira a descrição ao salvar.
- Nos cartões (Loja, Início, Catálogo) a foto continua com `alt` vazio de propósito: o nome do produto está escrito ao lado.
- Tamanho novo do produto herda as descrições junto com as fotos (`vitrineDosIrmaos`).

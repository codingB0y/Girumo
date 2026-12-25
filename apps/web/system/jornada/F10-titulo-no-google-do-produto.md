# O título de cada produto no Google

## Contrato

- A gaveta de Produtos ganha **Título no Google** (`store_products.showcase.tituloNaBusca`, até 120 letras, opcional). Vale para
  `<title>` e `og:title` de `<página de produto>/<slug>`.
- Quem manda, na ordem: o título do produto, o da página de produto (só com marca de produto) e `<nome> · <loja>`.
- Aceita as marcas da página de produto. Exemplo: `Conjunto infantil no atacado por {preco}` → `Conjunto infantil no atacado por R$ 120`.
  Marca sem valor naquele produto volta para o título da página.
- `PATCH /api/site/produtos/<sku>` sem a chave deixa o gravado, como `nome` e `fotos`; com a chave vazia, apaga.

## Passagem

- O nome na página, o dado estruturado, o endereço e a etiqueta continuam os do produto: só a busca muda.
- A lista das marcas é `lib/modelos/produto/marcas.ts`, sem import, e o tipo dela obriga `valoresDasMarcas` a preencher todas. Marca nova
  entra lá, e a gaveta passa a aceitar.
- A gaveta recusa marca que não existe (`{preço}`): no ar ela faria o título voltar ao da página sem avisar.
- O cartão "Como aparece na busca" da página usa de amostra um produto sem título próprio, senão o que se digita não apareceria.
- Serve para a loja que traz o domínio de outro site: o produto muda de endereço (com redirecionamento), mas o título pode continuar o
  mesmo que o Google já conhece.

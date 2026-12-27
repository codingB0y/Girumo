# F19: o feed do blog e o dia de cada artigo no mapa

## Contrato

- `GET <blog>/feed.xml` no domínio do site da loja (`/blog/feed.xml` com o blog em `/blog`): Atom, `application/atom+xml`. O site
  da loja que fica na frente (F15) busca o mesmo em `/s/_raiz<blog>/feed.xml`.
  - Existe enquanto a página do blog está no ar. Um por loja, o da página que dá a moldura dos artigos. Na Girumo e no domínio de
    links não há feed: ali nenhuma página vai para a busca.
  - Traz até 100 artigos, na ordem da lista, e só os que a loja deixa aparecer na busca. Título e resumo do feed são os da página do
    blog na busca.
  - `published` e `updated` são os mesmos dias que a página do artigo diz em `datePublished` e `dateModified`.
  - Banco fora: 503, nunca um feed vazio.
- A lista do blog e cada artigo, no domínio do site, levam `<link rel="alternate" type="application/atom+xml" href="…/feed.xml">`.
- `sitemap.xml`: o `lastmod` de um artigo é o `dateModified` da página dele. Antes era o dia da publicação aqui, e um artigo
  trazido de outro site parecia ter mudado só por estrear. O da lista é o da última publicação dela ou de um artigo.
- `ArtigoNaLista.atualizadoEm` (opcional): falta no que o cache guardou antes deste PR, por até 5 minutos. Quem lê cai no dia da
  publicação.

## Passagem

- O endereço do feed sai de `feedDaLoja(mapa, modelo)` (`rota-publica.ts`), e o arquivo, de `feedDoBlog` (`blog/feed.ts`, puro).
- Texto da loja no XML passa por `paraXml`: a quebra de linha que vem do Word é um caractere que o XML não aceita, e um só faz o
  leitor recusar o arquivo inteiro.
- O feed ainda não aponta para um hub (WebSub) nem alguém avisa os buscadores quando a loja publica: é o próximo PR.

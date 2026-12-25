# Aparecer no Google

## Contrato

- `PUT /api/site/paginas/[id]/busca` aceita `aparecer` (boolean, opcional), junto de `rev`, `titulo`, `descricao` e `imagem`.
  `false` grava `site_pages.seo.indexar: false`; `true` apaga a chave; sem `aparecer`, `indexar` fica como estava.
  As outras chaves de `seo` (`publicado_em`, `minutos`) não mudam. Vale na hora. Valor que não é boolean = `400`.
  Exemplo: `{ "rev": 7, "titulo": "Loja Exemplo", "descricao": "", "imagem": null, "aparecer": false }` → `200 { "rev": 8 }`.
- `GET /api/site`: cada item de `paginas` traz `foraDoGoogle: true` quando a loja desligou; sem a chave, aparece.

## Passagem

- A escolha é da página (`site_pages.seo`), não da versão: publicar e voltar versão não mexem nela.
- Só vale no domínio do site. Em `girumo.com.br/s/…` toda página já é `noindex` e não há `sitemap.xml`.
- Página de produto ou de catálogo desligada leva junto os endereços de baixo (robots e `sitemap.xml`).
- Páginas prontas não têm "duplicar". Se ganharem, a cópia precisa levar `seo.indexar`.

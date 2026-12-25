# O que o buscador lê nas páginas prontas

## Contrato

- `<head>` de toda página publicada: `og:type`, `og:locale`, `og:site_name`, `og:title`, `og:description`, `og:url`, `og:image` e
  `twitter:card`. Na busca (`busca.indexar`), `robots` é `max-image-preview:large`; fora dela, `noindex`. Artigo leva também
  `article:published_time`, `article:modified_time` e `article:section`.
- Dado estruturado (`Modelo.dadosDaBusca(c)`), por modelo:
  - `inicio`: `Store`, `WebSite` (o nome do site que aparece no resultado) e `FAQPage`.
  - `blog`: `Blog` com cada artigo no ar, e `BreadcrumbList`.
  - `artigo`: `BlogPosting`, `BreadcrumbList`, `FAQPage` (blocos `pergunta`) e um `VideoObject` por bloco `video` com capa.
- Peças comuns em `lib/modelos/dados-da-busca.ts`: `imagemDaBusca` (1200 px), `lojaQuePublica`, `trilha`, `perguntasFrequentes`.
- Campo novo e opcional no artigo: `atualizado` (dd/mm/aaaa), a data da última mudança de um texto que veio de outro site. Exemplo:
  `{ "data": "29/10/2026", "atualizado": "31/10/2026" }` → `dateModified: 2026-10-31T12:00:00-03:00`.

## Passagem

- Foto e logo saem no endereço da própria página e sempre por `/_next/image`: o `robots.txt` barra `/api`.
- `dateModified`: a primeira publicação aqui não conta como mudança; publicar de novo conta. Vale a data mais nova entre `data`,
  `atualizado` e a última publicação.
- `ContextoDaPagina.url` agora vem em toda página pública, e não só nas do blog.
- O Google parou de mostrar as perguntas (`FAQPage`) no resultado; o dado fica para os outros leitores.
- Página nova que mostra vídeo e tem data pode usar o mesmo `VideoObject`; sem data o Google recusa.

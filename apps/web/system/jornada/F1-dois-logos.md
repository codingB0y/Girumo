# Jornada F1: dois logos

## Contrato

- `site_settings.brand.logoClaro`: **id de mídia** da loja (o mesmo formato de `brand.logo`: o caminho do arquivo no
  Storage em base64url, upload com `kind` `lp-logo`), ou `null`. Chave ausente = `null`. Sem migração.
  Exemplo inventado (o id decodifica para `00000000-…/media/…-000000000001.png`):

  ```json
  {
    "nome": "Loja Exemplo",
    "logo": "MDAwMDAwMDAtMDAwMC00MDAwLTgwMDAtMDAwMDAwMDAwMDAwL21lZGlhLzAwMDAwMDAwLTAwMDAtNDAwMC04MDAwLTAwMDAwMDAwMDAwMS5wbmc",
    "logoClaro": "MDAwMDAwMDAtMDAwMC00MDAwLTgwMDAtMDAwMDAwMDAwMDAwL21lZGlhLzAwMDAwMDAwLTAwMDAtNDAwMC04MDAwLTAwMDAwMDAwMDAwMi5wbmc"
  }
  ```

- `PUT /api/site/loja`: `form.logoClaro` é opcional. Ausente mantém o gravado; `null` ou `""` remove; id novo passa pela
  mesma conferência de `logo` (upload da própria loja), e o erro sai com `campo: "logoClaro"`.
- Quem escolhe o logo é `logoSobre(marca, fundo)` (`lib/modelos/marca.ts`). Modelo novo chama essa função, nunca lê
  `marca.logo` direto. Ícone, JSON-LD, imagem de compartilhar e 404 usam sempre `logo`.

| Modelo | Atrás do logo | Logo |
|---|---|---|
| Loja, Produto, Início, Catálogo | cabeçalho na cor principal | claro se o texto sobre a principal é claro; senão o normal |
| Atendimento | topo escuro em qualquer cor | `logo_claro` da página, depois o claro, depois o normal |
| Oferta, Quiz, Blog, artigo | cor de fundo da loja | normal |
| Grupo VIP | selo na cor de fundo (dentro do topo principal) | normal |

## Passagem

- Loja que não preencheu o campo novo: o HTML sai igual ao de antes (`lib/modelos/logo.test.ts`). `versao` dos modelos
  não mudou e página publicada não precisa ser republicada.
- "Fundo claro" é premissa: a loja que escolher uma **cor de fundo escura** continua com o logo normal em Oferta, Quiz,
  Grupo VIP, Blog e artigo. Se precisar, é um caso a mais em `logoSobre`.
- A tela não sugere o logo claro a partir do link da bio.

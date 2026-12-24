# Jornada A1: uma CSP só no domínio de links

## O que era

No domínio de links (`links.loja.com.br`), `/<slug>` levava duas CSPs: a estática da regra geral do `next.config` e a com nonce
do middleware. A Vercel manda as duas e o navegador exige as duas, então o Pixel e a etiqueta do Google ficavam barrados. O
`next start` junta as duas num cabeçalho só: rodando local não aparece.

## O que mudou

- `next.config.ts` (`noDominioDeLinks`): no domínio de links, o que tem formato de link na raiz e a prévia do editor ficam sem a
  CSP da configuração. Os outros headers não mudam.
- `middleware.ts`: a configuração não diferencia maiúscula e o link na raiz diferencia. O 404 de `/Maiuscula` leva
  `default-src 'none'; frame-ancestors 'none'`.
- Host do Girumo e domínio com formato de site: nada muda.

## CSP de cada caminho no domínio de links

| Caminho | CSP | Quem põe |
| --- | --- | --- |
| `/` | com nonce (bio) | middleware |
| `/<slug>`, inclusive `/chat`, `/login`, `/signup`, `/lp`, `/admin`, `/painel`, `/editor-preview`, `/s`, `/bio` | com nonce (link) | middleware |
| `/Maiuscula`, `/Vip-X`, `/Login`, `/Editor-Preview` | `default-src 'none'` | middleware (404) |
| `/r/…`, `/c/…`, `/p/…`, `/rastreio`, `/rastreio/<código>`, `/s/…` | com nonce | middleware |
| `/api`, `/api/…` | a do painel | next.config |
| `/demo` (308 para a raiz), caminho com mais de um segmento, com ponto, `_` ou `%20` | a do painel | next.config |

## Sem CSP desde antes (não mudou)

Todos são 404 em texto puro ou redirect, sem documento para proteger:

- `/p`, `/r`, `/c` e as formas com maiúscula (`/R`, `/S`, `/Bio`, `/Rastreio`);
- `/bio/…`, `/chat/…`, `/editor-preview/…`, `/rastreio/a/b/c`;
- o redirect que tira a barra do fim (`/vip/`), que na Vercel sai antes dos headers.

## Como conferir em produção

Trocar pelo domínio de links de uma loja e por um link que exista:

```bash
curl -sI https://links.loja.com.br/<slug> | grep -ci '^content-security-policy:'   # 1
curl -sI https://links.loja.com.br/<slug> | grep -i '^content-security-policy:'    # tem 'nonce-
curl -sI https://links.loja.com.br/Maiuscula | grep -i '^content-security-policy:' # default-src 'none'
curl -sI https://links.loja.com.br/so/mais/fundo | grep -ci '^content-security-policy:' # 1
```

O teste `e2e/dominio-de-links-csp.spec.ts` conta as duas fontes em separado, pelo `routes-manifest.json` e pelo servidor.

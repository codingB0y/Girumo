# O ícone da loja no domínio dela

## Contrato

- Dados da loja ganha **Ícone do site** (`site_settings.brand.icone`, id de mídia da loja, opcional). `PUT /api/site/loja` confere
  como o logo: imagem de outra loja é 400 com `campo: "icone"`; formulário sem a chave deixa o gravado.
- No domínio do site, dois endereços fixos respondem PNG quadrado com a imagem inteira, guardado por uma hora:
  - `/favicon.ico`: 96 × 96, transparente em volta. Sem ícone, sai do logo.
  - `/apple-touch-icon.png`: 180 × 180, fundo branco. Só com o ícone.
- Sem imagem, ou com arquivo que não é PNG, JPEG ou WebP de verdade, os dois dão o 404 com a cara da loja, nunca o ícone da Girumo.
- `<head>`: no domínio do site, `<link rel="icon" href="/favicon.ico">` e, com o ícone, o `apple-touch-icon`. Nos outros hosts
  (`www.girumo.com.br/s/…` e domínio de links) `/favicon.ico` é o da Girumo, então a imagem da loja continua saindo por
  `/_next/image`.

## Passagem

- O endereço não muda quando a imagem muda, de propósito: o Google pede endereço estável para o ícone, e a loja que traz o domínio
  de outro site quase sempre já tem `/favicon.ico`.
- Quem monta a imagem é `lib/modelos/icone-do-site.ts`, com o `sharp` carregado só no pedido do ícone: a rota é a mesma de todas as
  páginas da loja.
- Arquivo novo de raiz que seja da loja, e não da Girumo: entra na lista de `beforeFiles` do `next.config.ts` e em
  `rota-do-dominio.ts`.
- No `sharp`, o `flatten` vale antes da moldura do `contain`: para o fundo branco, os dois levam a mesma cor.

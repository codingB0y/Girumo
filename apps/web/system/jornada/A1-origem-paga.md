# Anúncio da Meta sem `utm_medium=paid` — 24/12/2026

Link de anúncio com `utm_medium=feed` ou com o posicionamento da Meta saía como "Instagram (orgânico)", e o gasto caía na linha errada.

## Regra (só na família da Meta: Instagram, Facebook, Meta, Threads)

- **Posicionamento** no `utm_medium` (o que o `{{placement}}` escreve, com a plataforma na frente: `Facebook_Mobile_Feed`,
  `Instagram_Stories`, `instagram_reels`…) é pago. Mora em `classificarOrigem`. Maiúscula e minúscula não contam.
- **Ou número que só a Meta preenche** (10 a 25 dígitos em `utm_id`, `utm_term`, `ad_id` ou `utm_content` / `nome|id`) **junto com
  `fbclid`**. Mora em `classificarEntrada`. Não vale quando a fonte ou o meio tem `bio`, `grupo(s)` ou `privado`.
- O `utm_id` passa a ir no pacote (`u.i`, opcional), como os outros UTMs; o número é filtrado no servidor. Não é guardado: sem
  coluna e sem migração. A etiqueta `w.js` ficou com 17 bytes de folga no orçamento.

## Limites

- Anúncio só com `feed`, `stories` ou `reels` e sem nenhum desses números continua orgânico.
- Post escrito à mão com um número de 10 dígitos ou mais nesses campos (telefone só com dígitos) e com `fbclid` conta como pago.
- A lista de posicionamentos não foi conferida na documentação da Meta: nome novo entra em `POSICIONAMENTOS_DA_META`.
- Voltar atrás: a etiqueta nova em cache manda `u.i`, e o servidor antigo recusa o pacote inteiro quando a URL tem `utm_id`.

- Visitante "só medir": o contato vai sem `fbclid`. Se ele chegar antes do primeiro pacote, a visita nasce orgânica e o
  pacote seguinte não a troca (como antes).

## O que muda na leitura

- Visitas já guardadas não mudam. Visita criada depois (inclusive por reprocessamento ou venda da Yampi) já usa a regra.
- **Conversas do chat** (`origemDaSessao`) e **últimos cadastros do site** (`situacao-do-cadastro.ts`) classificam na hora de ler:
  registros antigos da família da Meta com posicionamento no `utm_medium` passam de "(orgânico)" para "(pago)". Só a regra do
  posicionamento vale neles; a dos números, não.

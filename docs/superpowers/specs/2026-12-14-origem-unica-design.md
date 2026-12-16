# Origem única da visita (pago e orgânico) · desenho

Data: 14/12/2026. Pedido do dono: juntar tudo que diz a origem (`utm_source`, `src`, `origem`) num campo só e
registrar também a visita orgânica.

## Decisões

1. **Um campo só: `utm_source`.** Na leitura da URL vale o primeiro com valor entre `utm_source`, `src`, `source`
   e `origem` (`apps/web/src/lib/origem/fonte.ts`). Vale no carregador do chat, na página do chat aberta direto e
   no cadastro do site (`page_url`). Sem coluna nova e sem migração.
2. **Orgânico é o referrer.** Visita sem parâmetro guarda a página de entrada e o site de onde veio (só origem e
   caminho, sem query). A classificação sai na leitura (`apps/web/src/lib/origem/classificar.ts`), então vale
   para o que já estava gravado.
3. **Anúncio ou link marcado vale 90 dias.** Visita orgânica não apaga origem marcada (UTM, `fbclid`, `gclid`):
   o `fbc` do Meta depende do carimbo do clique. Entre visitas sem marca vale o último site de fora; navegação
   interna (mesmo host ou subdomínio) e visita sem referrer não mudam nada.
4. **Pago só com prova.** `gclid` ou `utm_medium` de mídia paga (`paid`, `cpc`, `ppc` e parecidos). `fbclid`
   sozinho não prova: o Meta põe em link de publicação também. Nesse caso o tipo fica "indefinido" e a tela não
   chuta.
5. **Rótulo.** "Google (pago)", "Google (orgânico)", "Instagram (orgânico)", "Direto", ou o texto da fonte quando
   ela não é conhecida. "Meta" genérico vira Instagram ou Facebook quando o referrer diz qual.

## Fora deste desenho

- O cadastro do site (`POST /api/integracoes/cadastro`) não recebe referrer: o orgânico dele depende de o site da
  loja mandar esse campo, que é mudança de contrato.
- `attribution_report` continua agrupando pelo `utm_source` cru (a tela Resultados passou a usar a tabela única: ver o adendo no fim).
- Conversão no Google Ads pelo servidor: o `gclid` fica guardado e hoje só existe o evento `girumo_lead` no
  `dataLayer` do site.

## Adendo (14/12/2026): tela Resultados agrupa pela tabela única

A aba Anúncios (Resultados) deixou de ter três grupos fixos (Instagram, Facebook, Outros) e passou a agrupar o `utm_source` de `por_origem` pela tabela única de canais (`canalDaFonte` em `lib/origem/classificar.ts`):

- Fonte conhecida vira o canal (Google, Instagram, Facebook, WhatsApp, TikTok...). Fonte vazia ou desconhecida soma em "Outros".
- O canal "Meta" (`meta`, `an`, `msg`, `{{site_source_name}}`) aparece como "Meta (outros)", para não se confundir com Instagram e Facebook, que também são do Meta.
- No máximo 5 canais com nome, do maior para o menor número de cadastros (empate: maior vendido, depois nome); o excedente soma em "Outros", sempre por último. Grupo zerado não aparece.
- Sem migração: `por_origem` segue vindo com o `utm_source` cru, e a tela não separa pago de orgânico.

Ajuste no mesmo dia: o teto subiu de 4 para 5 canais com nome (com dados reais o Google ficava dentro de "Outros"), e a grade do bloco "por onde" passou a `repeat(auto-fit, minmax(9rem, 1fr))`: uma coluna no celular e linha cheia no desktop com 3, 5 ou 6 cartões.

## Adendo (14/12/2026): cadastro do site guarda o referrer

`POST /api/integracoes/cadastro` passou a aceitar `referrer` (opcional), o `document.referrer` da primeira página da visita:

- Guarda só `origin + pathname` (sem query nem fragmento), até 1000 caracteres, na coluna nova `site_captures.referrer`. Valor que não é texto, não é URL http(s) ou passa de 2048 caracteres vira `null`: o campo nunca derruba um cadastro.
- O insert só cita a coluna quando há valor, para o deploy não depender da ordem com a migração.
- "Últimos cadastros recebidos" ganhou a coluna Origem, calculada na leitura por `classificarOrigem` (o `gclid` sai da `page_url`). Visita do Google sem UTM aparece como "Google (orgânico)".
- `attribution_report` e a tela Resultados seguem sem usar o referrer do cadastro.

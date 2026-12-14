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
- `attribution_report` e a tela Resultados continuam agrupando pelo `utm_source` cru.
- Conversão no Google Ads pelo servidor: o `gclid` fica guardado e hoje só existe o evento `girumo_lead` no
  `dataLayer` do site.

# Campanha pelo número do conjunto — 24/12/2026

O gasto e a venda se encontravam só pelo número do anúncio ou pelo texto do `utm_campaign`. A loja escreve esse texto à mão, e ele
raramente é o nome da campanha na Meta. O número do conjunto chega sozinho no `utm_term` e já era guardado: agora ele também vale.

## Contrato

- **`journey_rel_match(p_tenant, p_numeros, p_textos)`** (nova, só service-role): a campanha de muitos pares de uma vez. Número é
  `"anúncio|conjunto"` (`concat_ws` de `ad_id` e de `adset`, este só com 10 a 25 dígitos: nome de conjunto não vale); texto é o
  `utm_campaign`. Decide o **primeiro número que a plataforma conhece**; sem nenhum, o texto. Devolve `numero` (o que decidiu, ou vazio) e
  `campanha` (nula se nada casou ou se a conta não soma).
- **`journey_ad_match(p_tenant, p_ad_id, p_campaign)`**: um par só; `p_ad_id` passa a aceitar também o número de um conjunto.
- **Quem usa:** relatório, cortes, o aviso de gasto sem venda e a aba Anúncios ([T10](T10-campanha-pelo-numero.md)). `ad_id` que não
  está em `ad_entities` não é anúncio: é código de produto ou anúncio criado depois da última leitura.
- **Entrada:** em visita paga sem `ad_id` na URL, `utm_content` só com número é o id do anúncio (`{{ad.id}}` da Meta, `{creative}` do Google).
- Migração `20261225140000`: a função nova e cinco corpos. Prova: `infra/tests/jornada-conjunto-check.sql`.

## Passagem

- Quem juntar visita ou venda com gasto chama `journey_rel_match`, e não `ad_id` sozinho: a maioria das visitas de anúncio não tem `ad_id`.
- Vale para trás pelo número do conjunto: as visitas já guardadas passam a casar assim que a loja conecta a Meta, sem reprocessar.
- Nunca uma chamada de `journey_ad_match` por par: com 400 conjuntos e vários textos, o corte passa do limite de 8 s. E função chamada
  por linha dentro de `journey_report` ou `journey_breakdown` herda o `force_custom_plan` deles e planeja a cada chamada.
- Meio escrito à mão ("feed") ainda deixa a visita como orgânica, e o gasto do conjunto dela aparece na linha orgânica do corte por origem.
- A linha do tempo de Clientes não mostra o conjunto (conferido no A1).
- Voltar atrás: reverter o PR não desfaz função. Migração nova, com os corpos de `20261224230000` e `20261225030000`.

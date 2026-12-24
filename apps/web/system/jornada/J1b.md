# J1b: pacote fora de ordem e hora da resposta — 25/12/2026

## Contrato

- `POST /api/p/j` e `POST /api/p/j/contato` aceitam `ct?: number`: quando a pessoa respondeu ao aviso, em **segundos** desde
  1970, ao lado de `cv`. No futuro vale agora; torta (zero, negativa, com fração, texto) é como se não viesse, sem perder o
  pacote; sem ela, vale a hora do pacote. Com `c: 0` é ignorada. No contato, só o "só medir" é gravado: o "pode" continua
  vindo pelo pacote.
- `journey_ingest` lê `consent_at` (ISO, opcional) no corpo, e `CorpoDaIngestao` ganhou o campo.
- **Resposta:** vale a mais nova; no mesmo segundo, "só medir". "Só medir" guarda a maior versão já respondida; "pode" fica
  com a do aviso que a pessoa leu. Resposta repetida sem hora avança `consent_at` até a do último pacote.
- **Entrada:** `direto` ou vazia dá lugar, inteira, à que chega com origem; `direto` depois de uma com origem
  não acrescenta nada além da página de chegada em `pages`. Exceção, `fbp` e `fbc`: são cookies do navegador e completam a origem nos dois
  sentidos (com `fbclid`, só o `fbc` do mesmo clique). De duas com origem vale a primeira, e a outra só completa.
- **Fonte** que começa com `ads` ou `anuncio` (seguida de fim, `-`, `_`, espaço ou número) é `pago`, qualquer que seja o
  `utm_medium`. O canal é o do clique, o do referrer ou o próprio nome da fonte, nessa ordem.

## Passagem

- **J4b (`f.js` e `POST /api/p/j/contato`):** mandar `ct` ao lado de `cv`, no pacote e no contato, com a hora de
  verdade. GPC e "só medir" guardado sem hora: sem `ct`. "Pode" guardado sem hora: `ct: 1`, e não sem `ct`, senão cada
  pacote o renovaria e ele passaria na frente de um "só medir" com hora. O contato não grava o "pode", então o pacote
  da etiqueta com ele tem de sair também. Só o "só medir" do contato leva a hora ao banco. `ct` torta some, mas campo que o
  esquema não conhece ainda derruba o pacote inteiro.
- As visitas gravadas pelo servidor (`servidor.ts`, do J5) já mandam em `consent_at` a hora que está no cookie `_gjc`.
- Limites aceitos: com o relógio do aparelho adiantado, respostas no futuro viram "agora" e vale a que chega por último, até
  o próximo pacote; etiqueta antiga em cache, com "pode" sem `ct`, vale pela hora do pacote; com três ou mais pacotes, o
  aparelho e a versão da resposta ainda podem depender da ordem (a garantia é para pares).
- `surface` e `origin` da visita continuam sendo os do primeiro pacote que chegou, assim como a ordem de `pages` e `products`.

# T11: na aba Anúncios, o nome do conjunto e do anúncio no lugar do número — 28/12/2026

Muito link de anúncio sai com `utm_term={{adset.id}}`. A aba mostrava esse número, que não diz nada a quem lê, mesmo com o nome já
guardado em `ad_entities` pela leitura do gasto.

## Contrato

`GET /api/resultados/anuncios?jornada=1`, na loja com a Jornada: a linha ganha `nomes: { conjunto?, anuncio? }` quando o link só
trouxe o número e a conta tem o nome. Sem o parâmetro ou sem a Jornada, a resposta e as consultas são as de sempre.

- `campanha`, `conjunto` e `anuncio` seguem com o texto do link: são a chave da linha e o que a gaveta "Ver quem" pergunta.
- O número é o de `numerosDoLink` (de 10 a 25 dígitos), como no T10. O nome é o de hoje na conta, conte ela no gasto ou não.
- Duas linhas do mesmo lugar sairiam com o mesmo nome (campanha duplicada na conta, ou link que antes trazia o nome): quem veio
  por número mostra "Nome (número)", como a campanha repetida no funil.
- O operador também recebe os nomes. Gasto continua só com `ads:manage`.
- Se a leitura dos nomes falhar, a aba sai com os números.

A regra está em `lib/resultados/nomes-da-conta.ts` (puro); a leitura, em `lib/stores/jornada-nomes-dos-anuncios.ts`.

## Passagem

- O rodapé do cartão do gasto contava só os lançamentos ("1 lançamento") embaixo de um gasto que vinha da conta. Na loja com a
  Jornada e gasto no período, ele diz "o automático e, onde não há, o lançado".
- Continuam com o texto do link: a campanha, o título de Contatos aberto pela gaveta e a lista de conversas do chat.

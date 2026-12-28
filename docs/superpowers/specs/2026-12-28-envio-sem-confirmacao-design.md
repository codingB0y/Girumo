# Envio sem confirmação: não repetir o post no grupo — design

**Data:** 28/12/2026 · **Status:** três PRs (este, do envio; depois o e-mail e o aviso; depois o painel).

## Problema

O worker esperava 15 s pela resposta da Evolution. Sem resposta, devolvia o comando à fila, até 5 vezes. Só que a Evolution não para
quando a gente desiste de esperar: ela segue com o envio. Cada tentativa podia ser mais uma cópia do mesmo post no grupo.

O mesmo acontecia com o comando de lease vencido: worker reiniciado no meio do envio, ou banco fora na hora de gravar que saiu.

Até aqui isso era aceito ("at-least-once", no comentário de `send-command.ts`). Esta decisão troca o lado do erro.

## Decisão

**Na dúvida, não repete.** Post faltando dá para postar outra vez; post repetido no grupo não dá para tirar.

| O que aconteceu | Saiu? | O que o worker faz |
|---|---|---|
| A conexão com a Evolution nem abriu, ou 502/504 na hora | não | tenta de novo, com espera crescente (como já era) |
| A Evolution respondeu com erro | não | tenta de novo (como já era) |
| Sem resposta em 90 s, conexão caída no meio, 502/504 depois de 5 s | não se sabe | fecha com aviso, sem tentar de novo |
| Lease vencido (worker caiu, banco fora na hora de gravar) | não se sabe | fecha com aviso, sem tentar de novo |

"Fecha com aviso" é `status = 'failed'` com a marca `semConfirmacao` no `payload` (irmã de `foraDoTeto` e `mentionAllCortado`). Não
virou status novo porque a fila inteira, o painel e as contas de limite já sabem o que é `failed`. Quem fecha é sempre
`app.requeue_expired_commands`: quando a Evolution não responde, o worker só deixa o comando sem desfecho, e o lease vence em 2 min.
Um caminho só para os dois casos.

A loja lê: "O WhatsApp não confirmou se o post chegou. Olhe no grupo antes de postar de novo."

**O que se sabe fica gravado.** Sem desfecho o post vira dúvida, então:

- o desfecho é gravado mesmo que a contagem (janela do anti-ban, breaker) falhe, com até 3 tentativas em 4 s;
- `app.complete_engine_command` só aceita "não saiu" de comando ainda em `processing`: a resposta que chega depois de o post fechar não
  o devolve à fila, e repetir a gravação não conta duas vezes. "Saiu" vale mesmo atrasado.

## Por que 90 s

- O Baileys desiste sozinho de uma consulta ao WhatsApp em 60 s. Esperando mais que isso, o envio travado volta como **erro da
  Evolution**, que é certeza de que não saiu, e a fila tenta de novo.
- Cabe nos 2 min do lease de `claim_send_commands`, com folga para gravar o desfecho.
- 15 s cortava envio bom: vídeo leva 6 s na mediana e 1 em cada 100 passa de 14,9 s (outubro a dezembro de 2026).

## O que fica como está

- **Um número travado segura os outros.** O loop de envio espera o lote inteiro, agora por até 90 s. Com muitas lojas postando ao
  mesmo tempo, dar um loop por número.
- **Erro da Evolution depois de mandar** (o banco dela fora, por exemplo) ainda conta como "não saiu" e tenta de novo. Raro, e já era assim.
- **Limite de posts por grupo no dia e intervalo de 2 h** continuam sem contar `failed`, para a loja poder postar de novo na hora quando
  olhar no grupo e não achar. O preço: se o post tinha chegado, o próximo pode sair sem o intervalo.
- **Evolution que cai nos primeiros 5 s com a mensagem já mandada.** Pelo gateway isso volta igual a uma Evolution reiniciando (502 na
  hora), e o envio tenta de novo. Tratar todo 502 como dúvida perderia o post de toda reinicialização. Com o worker ligado direto na
  Evolution (`http://evolution:8080`) o caso não existe: a conexão caída já é "não se sabe".
- **Banco fora por mais que alguns segundos** na hora de gravar: o post fecha como dúvida mesmo que não tenha saído.
- **Criação de grupo** (`evolution-groups.ts`, 30 s) tem a mesma dúvida e não entrou aqui.

## Como conferir

`infra/tests/envio-sem-confirmacao-check.sql` no banco. No worker, `evolution-sender.test.ts` (um servidor de verdade que não responde,
cai no meio ou está desligado), `send-command.test.ts` e `send-loop.test.ts`.

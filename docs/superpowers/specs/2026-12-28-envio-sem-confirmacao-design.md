# Envio sem confirmação: não repetir o post no grupo — design

**Data:** 28/12/2026 · **Status:** cinco PRs (o envio; o e-mail e o aviso; religar o número travado; o painel; recuperar o post preso).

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
| A Evolution mandou e falhou ao gravar no banco dela (400 com `PrismaClient…Error`) | quase certo que sim | fecha com aviso, sem repetir |
| Sem resposta em 110 s, conexão caída no meio, 502/504 depois de 5 s | não se sabe | fecha com aviso, sem tentar de novo |
| Sem resposta em 110 s, com o número religado no meio (só grupo) | quase certo que não | confere depois de 10 min e só manda de novo com duas provas de que não saiu |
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

## Número travado: religar com o envio ainda esperando

Às vezes a conexão de um número trava dentro da Evolution. O estado segue `open`, mas nada sai nem entra até o WhatsApp derrubar a
conexão, uns 50 min depois, e até lá todo post fecha como dúvida.

**Decisão.** Envio calado por 45 s: o worker pergunta o estado do número e, se for `open`, religa só ele (`POST /instance/restart`; a
sessão continua, não pede QR Code), no máximo uma vez a cada 10 min por número. O envio **continua esperando**, até 110 s.

**Só religa se o banco da Evolution responder.** Ao reconectar, ela lê os ajustes do número no banco dela. Se essa leitura falha, ela
perde a reconexão e o número fica morto, dizendo `open`, até alguém reiniciar a Evolution inteira. Banco travado também deixa o envio
calado, então o worker faz essa mesma leitura antes (`GET /settings/find`). Sem resposta, não mexe, e o número sobrevive. Com o Redis dela
travado, religar é seguro.

**Causa mais provável** (reproduzida em laboratório; não há prova de que foi ela em 28/12). Uma mudança de configuração feita no celular,
como arquivar ou silenciar uma conversa, faz o Baileys 7.0.0-rc.9 sincronizar (`resyncAppState`). A sincronização segura a mesma trava de
todos os envios e a única fila de recebimento, então a Evolution também para de confirmar os avisos ao WhatsApp, que derruba a conexão uns
50 min depois. Há três jeitos de ela não terminar nunca. Banco da Evolution travado não explica essa queda: com ele parado, ela segue
confirmando tudo.

| Como trava | O envio preso, depois de religar | Os próximos posts |
|---|---|---|
| O WhatsApp não responde à sincronização | volta como erro em até 60 s, a fila manda de novo, chega uma vez | saem na hora |
| A lista de mudanças diz que tem mais e não avança | igual | saem na hora |
| O download das mudanças é cortado no meio | não volta: confere e manda de novo (seção seguinte) | saem na hora |

**O laboratório** foi a imagem de produção inteira (com Postgres e Redis), sem rede, com o WhatsApp trocado por um de mentira. Em 84 pedidos
de religar na pior hora (conexão caindo, já reconectando, dois pedidos juntos) o número ficou sempre com uma conexão só. Com o banco dela
caindo no meio de uma religada, o número morreu, e daí vem a conferência de cima.

**O que o laboratório não prova:** nele, a sincronização voltava a funcionar a cada conexão nova. O WhatsApp entrega de novo o aviso que
ficou sem resposta, e se a sincronização travar outra vez, os posts fecham como dúvida até a próxima religada, 10 min depois.

**Por que não desistir do envio ao religar.** Um envio pedido no instante em que o número reconectava ficou 60 s preso e depois **saiu**
pela conexão nova. Quem desiste e manda de novo repete o post no grupo.

**O que não foi escolhido:**

- **Corrigir a biblioteca na nossa imagem.** Tira só a causa conhecida, e cada imagem nova pede um Redeploy à mão no Coolify. Vale se o log
  mostrar números travando com frequência. O Baileys 7.3.1 já corrige os três casos; a Evolution 2.3.8 ainda traz a rc.9.
- **Reiniciar o container.** Derruba os números de todas as lojas.

## O post que ficou preso: conferir e mandar de novo

**O caso (29/12/2026).** O número ficou mudo às 9h45. O post das 10h14 esperou 45 s, o worker religou a conexão, os outros sete posts da
manhã saíram, e esse fechou como dúvida: a Evolution nunca respondeu. No laboratório, só a terceira linha da tabela acima faz isso. A
mensagem só vai para o WhatsApp de dentro da trava que a sincronização segura, e na conexão que morreu ninguém solta essa trava.

**Decisão.** Envio de grupo que passou dos 110 s **depois de religar** volta para a fila uma vez, com `presoEm` (a hora do envio) no
`payload`. Depois de 10 min, ele só sai de novo com duas provas de que a primeira tentativa morreu:

1. **O número já postou em algum grupo depois dele**, há mais de 1 min. Se o preso é de mídia, o que serve de prova também tem que ser.
2. **A última mensagem nossa naquele grupo é de antes dele** (`POST /chat/findMessages`).

| O que o worker encontra | O que faz |
|---|---|
| as duas provas | não saiu: manda de novo |
| nenhum post do número desde então | ele ainda pode estar esperando dentro da Evolution: fecha com aviso |
| no grupo, mensagem nossa mais nova que ele, ou a menos de 1 min dele | pode ser o próprio post, ou a loja postando à mão: fecha com aviso |
| no grupo, nenhum registro nosso, ou a Evolution não responde | não prova nada: fecha com aviso |

- **Por que a primeira prova.** A Evolution só registra o que já mandou, e não mostra o que ainda espera dentro dela. Com o Redis dela fora
  do ar, o envio espera sem prazo e sai quando ele volta. No laboratório, só com a segunda prova, o grupo recebeu **duas cópias**. Os
  envios passam todos pela mesma conexão com o Redis, em ordem: se um post mais novo passou, o que esperava antes dele também passou.
- **Por que 10 min.** O arquivo que ainda baixava ou subia quando o número foi religado sai depois, pela conexão nova, e cada um tem a sua
  transferência: um post mais novo pode passar na frente. O Node desiste de um upload parado em 5 min, e o Baileys tenta então o endereço
  seguinte do WhatsApp: 10 min cobrem dois endereços parados.
- **O que sobra.** Um envio que passe uns 12 min baixando o arquivo da nossa nuvem ou subindo para o WhatsApp, e mesmo assim termine, ainda
  repetiria o post. No maior arquivo aceito (30 MB) isso é menos de 43 KB/s o tempo todo. O normal são 6 s.
- **Uma vez só.** Se prender de novo, fecha com aviso.
- **O último post do bloco, ou a loja de um grupo só,** não tem outro post que sirva de prova: fecha com aviso, como antes, só
  que uns 14 min depois do post, e não 2.
- **Enquanto espera,** o painel mostra "Na fila" (ou "Enviando", se outro grupo já recebeu o mesmo post). Excluir a campanha cancela o que
  está na fila. Se ela foi excluída nos 110 s em que o post ainda estava em voo, ele volta para a fila mesmo assim, como já acontecia com a
  nova tentativa de quem voltou com erro.
- **Se a fila cancelar o post nessa espera** (worker fora do ar por 25 min, freio de saídas, convalescença), ele fecha como "Não enviado",
  e não como dúvida. Só estaria errado se ele tivesse saído bem nesse meio tempo.
- **Só grupo.** Conversa de pessoa pode estar registrada por outro endereço (o LID), e essa busca não foi conferida.
- **As outras dúvidas continuam dúvida.** Sem religar, o envio ainda pode sair quando a conexão cair e voltar. Conexão cortada no meio pode
  ser a Evolution caindo logo depois de mandar.
- **Para desfazer,** esperar não haver comando `queued` com `presoEm`: a versão antiga do worker mandaria sem conferir.

**Religar antes de postar, quando o número está quieto há muito tempo, não serve:** silêncio não é trava. Em 15/12/2026 oito posts saíram de
primeira depois de 12 a 36 min sem nenhum sinal do número.

## Os prazos

- **45 s para religar.** Envio normal leva 6 s, e passar de 15 s é raro. Religar no meio de um envio lento mas são não o perde: no
  laboratório, o vídeo que ainda subia para o WhatsApp saiu pela conexão nova, uma vez só.
- **110 s para desistir.** Depois de religar, o envio preso leva até 60 s para voltar: é o prazo em que o Baileys desiste sozinho de uma
  consulta ao WhatsApp. Volta como **erro da Evolution**: não saiu. Cabe nos 2 min do lease de `claim_send_commands`,
  com folga para gravar o desfecho e, no post preso, para os 5 s da conferência.
- **Eram 15 s**, e isso cortava envio bom: vídeo leva 6 s na mediana e 1 em cada 100 passa de 14,9 s (outubro a dezembro de 2026).

## O que fica como está

- **Um número travado segura os outros.** O loop de envio espera o lote inteiro, agora por até 110 s. Com muitas lojas postando ao
  mesmo tempo, dar um loop por número.
- **Limite de posts por grupo no dia e intervalo de 2 h** continuam sem contar `failed`, para a loja poder postar de novo na hora quando
  olhar no grupo e não achar. O preço: se o post tinha chegado, o próximo pode sair sem o intervalo.
- **Evolution que cai nos primeiros 5 s com a mensagem já mandada.** Pelo gateway isso volta igual a uma Evolution reiniciando (502 na
  hora), e o envio tenta de novo. Tratar todo 502 como dúvida perderia o post de toda reinicialização. Com o worker ligado direto na
  Evolution (`http://evolution:8080`) o caso não existe: a conexão caída já é "não se sabe".
- **Banco fora por mais que alguns segundos** na hora de gravar: o post fecha como dúvida mesmo que não tenha saído.
- **Rede da Evolution parada por mais de 30 s sem a conexão cair.** O Baileys devolve erro, mas deixa a mensagem na fila da conexão
  (`sendRawMessage`). Se a rede voltar antes de a conexão cair, a nova tentativa sai junto com ela. Não vimos acontecer.
- **Criação de grupo** (`evolution-groups.ts`, 30 s) tem a mesma dúvida e não entrou aqui.

## Como conferir

`infra/tests/envio-sem-confirmacao-check.sql` no banco. No worker, `evolution-sender.test.ts` (um servidor de verdade que não responde,
cai no meio, trava ou está desligado), `send-command.test.ts` e `send-loop.test.ts`.

Post recuperado, no banco: `select * from engine_commands where payload ? 'presoEm'`. Com `status = 'done'`, ele foi conferido e mandado de
novo; com `failed` e `semConfirmacao`, ficou na dúvida.

Em produção, o worker avisa no log: `número travado na Evolution: conexão religada`. Sem o log, dá para ver no banco: o comando fica com
`attempts = 1` e `status = 'done'`, e a instância tem um `connection.update` `open` no mesmo minuto.

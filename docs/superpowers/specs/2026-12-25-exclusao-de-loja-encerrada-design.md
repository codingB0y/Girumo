# Exclusão de loja encerrada: cumprir os 90 dias da política — design

**Data:** 25/12/2026 · **Status:** entregue em três PRs (data e aviso; exclusão; tela e chave). A chave nasce desligada.

## Pedido

A política de privacidade (seção 9) promete: depois do encerramento, apagar ou anonimizar em até 90 dias, com duas
exceções, os registros de acesso (6 meses, Marco Civil, art. 15) e os documentos fiscais. Nada no código fazia isso. A
promessa fica como está, e passa a existir a rotina que a cumpre. Quem decide apagar é o dono do produto: por padrão, nenhuma
loja é apagada sem o toque dele.

## Quando a loja está encerrada

`organizations.closed_at`, gravada por um trigger e não por cada rota: qualquer caminho que tire a loja de `active` grava a
data, e voltar para `active` limpa. Vale para os caminhos de hoje (o dono apaga a conta, o admin suspende uma ou várias), para
os que vierem e para quem mexer por SQL. De `suspended` para `canceled` a data não anda: conta desde a primeira.

Quem é o único dono de mais de uma loja encerra todas ao apagar a conta, e não só a que está aberta: sem o login, ninguém
cancelaria a cobrança das outras. A loja que tem outro dono continua com ele, inteira: pagando e postando.

Cancelar a assinatura não encerra a loja: ela perde o plano e continua lá.

Encerrar cancela o plano, também o que o admin deu à mão e o antigo grátis, que não têm assinatura no Stripe. Mas não tira o
acesso: quem ainda tem login entra e pode assinar de novo. Por isso **loja encerrada com um plano valendo não é apagada**, nem
pelo botão nem pela rotina, e o aviso dela pede para reativar ou, se é para apagar mesmo assim, para revogar o plano na página
dela ou cancelar a assinatura no Stripe. A assinatura nova não reativa sozinha: desfaria uma suspensão por abuso.

| Dia | O que acontece |
|---|---|
| 0 | `closed_at` |
| 60 | a loja entra em "Vencem em até 30 dias", o admin é avisado (e de novo a cada semana) e o botão de apagar já funciona |
| 87 | com a chave ligada, a rotina apaga a loja que o dono encerrou (três dias de folga para um parceiro fora do ar) |
| 90 | venceu: aviso novo na hora, mais grave, e outro a cada semana, até apagar |

O botão vale antes do dia 90 porque a promessa é **em até** 90 dias: só depois do prazo seria tarde.

A loja suspensa nunca sai sozinha, nem com a chave ligada: quem a tirou do ar fomos nós, e ela pode voltar. Para ela o toque é
sempre de uma pessoa. Continua suspensa a que nós suspendemos e o dono depois apagou a conta, e fica suspensa a que alguém tocou
em "Excluir" e não saiu: esse toque valeu para aquela hora, e não para a rotina terminar meses depois. Quem diz que ela foi
suspensa é `suspended_at`, além do `status`: um `canceled` gravado por cima não a apaga, e só reativar a limpa.

## O que a rotina faz

`/api/cron/encerramentos`, uma vez por dia. Lê quem venceu e quem vence nos próximos 30 dias e grava no sino do admin um aviso
por loja e por semana: rodar duas vezes no dia não repete, porque o código do aviso sai da loja, da data, da fase e da semana.
Quando há aviso novo, manda também um e-mail aos administradores da plataforma, só com a quantidade e o link da tela: sem nome
de loja. **Não apaga loja nenhuma**, a não ser com a chave ligada. O registro de acesso que completou 6 meses sai toda manhã, de
todas as lojas, com a chave ou sem ela: é prazo da política
([`2026-12-26-registros-de-acesso-design.md`](2026-12-26-registros-de-acesso-design.md)).

Conta também, de novo, o que há das lojas já apagadas. Um envio de arquivo (o endereço dele vale 2 h) ou uma sincronização que já
tinha começado pode gravar depois de a loja sair, e quatro tabelas não têm FK que recuse. Sobrou alguma coisa: a exclusão volta
para "Por terminar". A loja que alguém restaurou à mão fica de fora: com a exclusão aberta, o banco não a deixaria voltar.

Por último, o sino avisa do que ficou por terminar: um aviso por semana para cada exclusão aberta, e um para os registros de
acesso que a rotina já devia ter apagado. Vem depois dela e não depende da chave. Com ela ligada, o que sobrou aí é o que a
rotina não conseguiu, e ninguém estaria olhando.

A chave ("Apagar sem o toque") mora no banco, em `store_deletion_settings`, e nasce desligada. Liga-se na tela, com confirmação,
e fica gravado quem ligou e quando. Linha ausente vale como desligada. Se não der para ler, nenhuma loja sai e o cron responde
500. Ligada, a rotina apaga depois de avisar: as lojas que o dono encerrou, do dia 87 em diante, e as exclusões que pararam
depois de a loja sair. A chave é lida antes de cada loja e de novo antes do ponto sem volta, junto com o prazo e com quem
encerrou. O que não couber em uma manhã fica para a outra, e o sino avisa.

No botão, quem apagou lê a resposta na tela. Na rotina ninguém está olhando, e a resposta vai para o sino: a loja que ela tentou
e não apagou, com o motivo (o mesmo motivo toca uma vez por semana), e o parceiro que não desligou, tenha a loja saído ou não. Se
o sino não guardar um desses avisos, o texto fica no log e o cron responde 500.

## A tela

`/admin/encerramentos`: a chave, as exclusões por terminar, as lojas vencidas, as que vencem em até 30 dias, as que têm mais
tempo pela frente, as lojas sem dono, os registros de acesso que a rotina não conseguiu apagar e as 20 últimas exclusões. Cada
loja mostra as datas, quanto sai (linhas por tabela, arquivos e logins) e o botão, que pede o nome dela. A loja com um plano
valendo e a dona dos planos aparecem sem botão, com o motivo. A parte que não deu para ler diz isso, e não vira lista vazia.

## O que apagar uma loja quer dizer

Um caminho só (`src/lib/encerramento/apagar-loja.ts`), usado pela tela nova, pelo "Excluir" da ficha da loja e pela rotina com
a chave ligada. A exclusão em massa sai: cada loja pede o nome dela. A ordem, com cada passo repetível:

1. Confere o nome digitado no servidor. Recusa a loja do sistema e qualquer outra que seja dona do catálogo de planos (`plans`):
   sem ela os planos da plataforma cairiam juntos. Recusa também a loja ativa que a página mostrava encerrada: alguém a reativou
   depois que a página abriu, e o plano que a protegeria foi cancelado quando ela encerrou.
2. Recusa se o banco tiver tabela com `tenant_id` sem destino declarado em `destinos.ts`.
3. Pergunta ao Stripe, e não só ao banco, se a loja ainda tem assinatura que cobra. Tem: recusa, e diz para suspender antes ou,
   na que já está encerrada, cancelar por lá. O banco não conhece a assinatura criada à mão no Dashboard, e a atrasada não
   concede plano mas segue cobrando. Olha o cliente da loja no Stripe e o da assinatura que o webhook gravou, que podem ser
   dois. Assinatura que diz ser de outra loja não conta, nem é cancelada. Depois olha o plano no banco, por último, porque o
   Stripe demora: um plano valendo recusa. Só então chama `encerrarLoja`, que cancela a assinatura, encerra o plano e fecha a
   página de pagamento que ficou aberta. Se ela cancelou uma assinatura, alguém assinou nesse instante: a loja fica, suspensa.
   Se o número oficial do WhatsApp não saiu, para. Se saiu há menos de um dia, também: a
   linha dele em `journey_whatsapp` é o único jeito de achar uma conta que termine de nascer no parceiro, e é o cron da Jornada
   que a solta.
4. Solta os parceiros. Evolution, Instagram e Meta travam se falharem (seguiriam recebendo dado ou cobrando), e o que sai da
   Zernio sai de vez, sem os 30 dias que ela guarda ao desconectar. Google Ads, Yampi, Bling e o domínio na Vercel são por
   melhor esforço, como já é ao desconectar: a loja sai mesmo assim, e a resposta diz qual conferir por lá, também quando a
   exclusão para depois disso. O acesso a eles já saiu do banco, e na próxima vez não haveria mais como saber.
5. Confere de novo o nome, o plano, a cobrança e se a loja continua encerrada. Desligar leva de segundos a minutos, e nesse meio
   alguém pode tê-la reativado ou dado um plano a ela: aí ela fica.
6. Abre a linha do registro, com a contagem. É o ponto sem volta, e o banco o guarda dos dois lados, com dois triggers: a
   exclusão não começa com a loja `active`, e com a exclusão aberta a loja não volta a `active`. Conferir pelo código deixaria
   sempre um instante entre olhar e começar. Também não começa depois de a loja sair: de dois toques juntos, só um deixa prova.
7. Copia o que ainda falta dos registros de acesso das pessoas da loja.
8. Apaga os logins que só serviam a esta loja. Quem participa de outra loja, quem foi convidado para outra e quem administra a
   plataforma, fica. A marca que derruba as sessões encerradas sai só depois do login: antes, ele ficando, elas voltariam a valer.
9. Apaga os arquivos dela, em qualquer bucket do Supabase e no Cloudflare R2, se ligado. Acesso ao R2 pela metade é erro, e não
   "sem arquivo".
10. Apaga cada tabela com linha dela, em lotes e na ordem declarada, e por fim a loja. Não basta apagar a loja e deixar o resto
   cair pela FK: quatro tabelas não têm FK, três têm sem cascata, e o PostgREST corta cada comando em 8 s.
11. Conta de novo. Só fecha o registro se não sobrou nada.
12. Tira do cache as páginas públicas da loja (bio, site e páginas antigas), que mostram nome, endereço e WhatsApp dela. Sem isso
    cada uma ainda abriria uma vez, para o próximo visitante.

Parou no meio: a loja continua na lista, e tocar de novo segue de onde parou. A mensagem diz o que já aconteceu: nada, a loja
encerrada sem dado nenhum apagado, ou parte apagada. A que já perdeu alguma coisa não pode ser reativada, só terminada.

### O que fica, e por quê

| O que | Onde | Até quando |
|---|---|---|
| Registros de acesso: IP, data e hora, e o código do login e da loja, sem nome nem e-mail | `access_records` | 6 meses de cada acesso |
| Documentos fiscais | no Stripe, no cliente da loja | prazo da lei tributária |
| Prova da exclusão: código da loja, datas e quantidades | `store_deletions` | sempre |
| A palavra do endereço da bio, sem ligação com a loja | `bio_slugs` | sempre: o endereço nunca vai para outra loja (decisão de 19/10/2026) |

Desde 26/12/2026 o registro é gravado na hora de cada acesso, e não só aqui: quem grava, quando e por quanto tempo está em
[`2026-12-26-registros-de-acesso-design.md`](2026-12-26-registros-de-acesso-design.md). A sessão do Supabase e o aceite dos termos
também têm IP e hora, e os dois somem junto com o login. Por isso, antes de apagar o login, entra o dia que ainda não tinha
registro, ao apagar a loja e quando o dono apaga a própria conta. Nesse caso entra ainda o acesso daquele momento. Fica de fora a
sessão que só o nosso servidor abriu (login por senha que o navegador ainda não renovou): o IP dela é o nosso.

## Lojas sem dono

Há lojas antigas `active` sem nenhum dono. Não têm data de encerramento e a rotina nunca as apaga. A tela mostra cada uma
com a mesma contagem e o mesmo botão, e quem decide é o dono do produto. É também onde aparece a loja cujo dono apagou a conta
e a marca de encerrada falhou.

## Tabela nova com `tenant_id`

`src/lib/encerramento/destinos.ts` diz o que acontece com cada tabela: `APAGAR` (na ordem em que saem), `SOZINHAS` (vão embora
com outra), `GUARDAR` (fica, com o motivo) ou `IMPEDE`. O teste `apagar-loja.banco-local.test.ts` monta duas lojas com linha em
todas as tabelas, apaga uma pelo caminho de verdade, no banco que o CI monta para cada PR, e reprova se:

- existir tabela com `tenant_id` sem destino, ou destino de tabela que não existe mais;
- alguma tabela ficar sem linha na loja de teste (`infra/e2e/loja-com-tudo.sql`);
- sobrar o código da loja ou o texto dela em qualquer tabela de `public`, `app`, `auth` ou `storage`, fora as exceções;
- a loja vizinha perder uma linha ou um arquivo.

Arquivo novo continua em `<tenant_id>/…`: é por esse começo que os arquivos da loja são achados, em qualquer bucket.

## Consequências

- Apagar a loja apaga também a marca do cartão que já usou o teste grátis (`trial_card_fingerprint`): aquele cartão pode
  usar de novo.
- Os códigos de loja e de login que ficam em `access_records` e `store_deletions` não têm FK de propósito: existem para depois
  que a loja e o login se foram.

# Jornada C2c: acertos da revisão das conversões

Uma revisão independente do C2b achou seis casos. Este arquivo vale sobre o `C2a.md` e o `C2b.md` onde os contradiz. Nenhuma loja tem
`conversions` nem o aviso ligados.

## PR 1: quem pode sair (25/12/2026, sem migração)

### Contrato

- **O "pode" deste pedido vale antes de chegar ao banco.** `podeMandar` recebe `podeNaVersao`, a versão do texto no cookie. Continuam
  barrando: "só medir" em qualquer aparelho, descadastro, esquecimento, "pode" a texto antigo e GPC com o aviso ligado.
- **Página pronta:** com o aviso ligado, o cadastro grava também o "pode" do cookie, com a versão e a hora dele, como o pacote da etiqueta
  faria. Assim a linha da fila não depende de um pacote que pode ser bloqueado. `guardarResposta` recebe `resposta`, e não `soMedir`.
- **Chat:** a conversa aberta numa página da Girumo traz o cookie: o "pode" dele vale já, e é gravado no visitante, se for o mesmo; o "só
  medir" dele também conta. No site da loja ele não vem, e o `w.js` não tem espaço para mandá-lo
  (24 bytes até o teto): sem "pode", o servidor espera 7 s, mais que os 5 s do pacote da etiqueta, e pergunta mais uma vez. Pela fila, a linha
  fica `pulado`, `sem_permissao`, e é olhada de hora em hora por 7 dias.
- **Quem saiu da lista não sai em caminho nenhum do cadastro:** nem pelo servidor com a Jornada desligada (chat, página e link com `?cid=`), nem
  pelo pixel da tela. Na página, `pixel: null`; no chat, `evento: "-"`, e a conversa não avisa nada ao site (pixel, `girumo:lead` e
  `dataLayer`). A lista é lida em até 600 ms (`telefoneEmOptout`); sem saber, só a loja com aviso cala. O `concluir`
  repetido responde pelo telefone gravado, e não pelo do corpo.
- **Link:** a resposta de cada pessoa e `?cid=` vale por 1 minuto na instância, e se repete (também para quem saiu da lista nesse minuto). O teto de 20 por minuto continua, para as
  instâncias juntas.

### O que deixou de valer

- `C2b.md`: "Loja sem aviso e sem `conversions`: só o descadastro e o esquecimento barram" vale agora também com a Jornada desligada, no chat,
  na página e no link. O Bling já olhava o descadastro.
- `C2a.md`: "Cadastro de página sem o cookie da visita grava a resposta num navegador sem visita (…): 'só medir', GPC com aviso, ou nenhuma".
  Grava também o "pode", se o aviso está ligado e ele é à versão atual.

### Limites

- **Quem digita um número consegue ver que o pixel não disparou:** é o preço de não disparar. Cada tentativa grava um cadastro que a loja vê, e tem
  teto por IP.
- **Conversa aberta antes do deploy:** o `c.js` antigo não conhece o `"-"` e ainda dispara o pixel de quem saiu da lista.
- **`?cid=` de quem saiu da lista, repassado,** cala por 24 h o Lead do servidor de quem clicar nele. Para o `cid` falar só pelo primeiro navegador
  seria preciso guardar qual foi, e com a Jornada desligada não há chave de navegador.
- **Chat que leva ao grupo:** a tela do `/r/` ainda dispara o pixel da campanha no clique de quem saiu da lista. É o evento do clique, e não o
  do cadastro; o do servidor não sai.
- **Trocou "só medir" por "pode" e enviou em seguida:** o Lead do caminho antigo não sai; na fila, sai. Na dúvida, não manda.
- Mais de 20 instâncias perguntando pela mesma pessoa no mesmo minuto: as seguintes negam, como antes.

## PR 2: a mesma compra conta uma vez (25/12/2026, migração `20261225230000_jornada_compra_uma_vez.sql`)

### Contrato

- **Loja com Yampi** (conectada, ou com venda de lá nos últimos 7 dias): `bling-<id>` espera o número da loja também quando a Yampi **não** avisa a
  plataforma, por até 6 h **contadas da entrada na fila** (`created_at`), e não da venda: o Bling data de ontem ao meio-dia o pedido que só viu hoje. Loja sem
  Yampi não espera. O `InitiateCheckout` só espera como antes.
- **O par apareceu e a conversão da Yampi já saiu:** ela fica, inteira, e a do Bling que não saiu é apagada por `conversion_collect`. Enquanto as duas
  estão na fila, a do Bling não sai (`parNaFila`). No Google: a do Bling que pode ter chegado (sem resposta, ou na mão de uma rodada) continua, e a
  da Yampi vai a zero; e nada se apaga antes de ele dizer se contou a da Yampi (`request_id`).
- **Par só por telefone e valor, com o detalhe por ler, não decide nada:** pode ser outra compra. Só vale com o número lido, igual, venda cancelada ou
  2 dias passados; a do Bling que esperou 6 h por ele sai da fila.
- **`conversion_collect` não depende mais do plano que o banco escolhe:** a venda da Yampi é achada pela chave, por igualdade, e o laço fica desligado só
  no bloco que olha a loja inteira. 10 mil linhas com 5 mil pares novos: de 7 a 38 s antes, 0,7 s agora (bloco 9 do check).
- **A escolha da loja fica guardada ao ligar,** em `journey_sources`, fonte `conversoes_escolha`: linha própria, sem trava, e a rodada nunca a escreve.
  Loja que ligou e desligou antes da primeira rodada termina a fila com ela.

### O que deixou de valer

- `C2b.md`: "Se a Yampi já avisa a plataforma, espera também o número da loja, por até 6 h". Agora, também se ela não avisa. Nessas lojas a Purchase do
  Bling sai quando o detalhe do pedido é lido, e não em 5 a 10 min.
- `C2a.md`: "nulo = desligado: (…) uma leitura por rodada". São três.

### Limites

- **O número da loja só vale depois de 20 iguais seguidos no canal** (V2c). Antes disso, par com telefone ou valor diferente não se forma, e a compra
  pode contar duas vezes.
- **Pedido cancelado e importado de novo no Bling:** na Meta, a conversão da Yampi continua valendo e a nova não sai.
- **Par por telefone e valor desfeito depois de 6 h de fila, ou de 2 dias da venda:** a do Bling já saiu da fila, e na Meta não volta.
- **Par que só aparece depois das 6 h, com as duas já enviadas:** no Google a da Yampi vai a zero; na Meta não há como desfazer.
- **Desligada, o Google não tem emissor antigo:** a venda paga nesse tempo não entra ao religar. Já era assim.

## PR 3: sem a Jornada, o que a pessoa já disse continua valendo (25/12/2026, sem migração)

### Contrato

- **Loja que desligou a Jornada com o aviso ligado:** "só medir", esquecimento e descadastro já dados barram no chat, na página, no link e no Bling. Quem
  não respondeu sai como antes, porque ninguém mais pode responder. No link, o navegador vem do cookie. Sem conseguir ler a resposta da pessoa, não manda.
- **Loja encerrada (`organizations.status` diferente de `active`) não manda nada pelo servidor.** `meta_enabled` e `chat_enabled` ficam como estão: ao
  reativar, volta. O pedido do Bling fica "sem contato ou sem permissão", que não é final.
- **`situacaoDaLoja`** (`stores/jornada-sites.ts`): uma leitura para as duas coisas, guardada por 5 min na instância, depois da resposta, e que nunca cria
  a linha de `journey_sites`. Se falhar, tenta de novo e
  usa a última que a instância leu; sem nenhuma, nada muda no que sempre saiu, com aviso no log. O cron da Jornada também deixa de fora a loja encerrada.
- **O dono apaga a própria conta:** com a loja encerrada e o login apagado, `organizations.status` vira `canceled`, se não sobrar outro dono. Falha aqui vai para o console, com o id da
  loja, e não desfaz a exclusão.

### O que deixou de valer

- `A1-loja-encerrada.md`, "Limite": o servidor não manda mais nada da loja encerrada, e o caminho antigo confere a resposta ao aviso e o esquecimento.
- `C2c.md`, PR 1: "Jornada desligada: só o descadastro é conferido" vale só para a loja que não tinha o aviso ligado.

### Limites

- **`canceled` faz a engine receber 403 em toda rota,** como já era com a suspensa: um envio que estava saindo nesse instante não recebe a confirmação.
- Só o servidor. O pixel da tela da página e do link da loja encerrada continua no ar com elas.
- Reativar ou encerrar pelo admin chega às outras instâncias em até 5 min.
- Loja que apagou a conta antes deste PR continua `active`: ninguém mexeu nelas.

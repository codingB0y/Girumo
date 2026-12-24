# Jornada C2a: fila de conversões

Desligada em todas as lojas. Migração `20261225080000_jornada_conversoes.sql`. Sem rota nova.

## Contrato

- **Liga e desliga:** `journey_sites.conversions` (nulo = desligado: nada entra na fila, nada sai, uma leitura por rodada).
  `{ yampi_ja_avisa: { meta, google }, meta_campaign_id, google: { account_id, contato_bom, venda } | null }`. O que não tem essa forma vale como nulo.
- **`GET|PATCH /api/jornada/ajustes`** ganhou `conversoes` (o objeto inteiro, ou `null` para desligar). O pixel tem de ser de uma
  campanha da loja com código de acesso; a conta, a que ela conectou no Google Ads; cada ação, `UPLOAD_CLICKS` e ativa nessa conta.
  O código do pixel nunca volta na resposta.
- **O que esta fila manda hoje:** contato bom (Meta e Google), venda paga ao Google (todas) e à Meta só a da Yampi em loja sem Bling
  (conexão `reconectar` conta como loja com Bling). `contato` e `pedido` já têm corpo e envio, e ninguém os põe na fila até o C2b.
- **`podeSair`** (`lib/jornada/conversoes/decidir.ts`) é a única regra de permissão. `podeAnuncio` e `podeIrAoMeta` são casos dela.
  Arquivo novo que fale com a Meta ou o Google reprova `decidir.test.ts` até passar por ela.
- **Uma linha por** (plataforma, evento, chave) e por (plataforma, evento, venda). A conversão segue o pedido: linha da Yampi absorvida
  pela do Bling leva a conversão, com a chave que já tinha.
- **`next_at`** nulo = a fila acabou com a linha. `claim` = quem está com ela, por 10 minutos. Morreu no meio: volta com a mesma chave.
- **Quem recusou:** vale o "só medir" de qualquer navegador em que a pessoa esteve, mesmo que hoje ele seja de outra, e o de quem divide
  com ela um telefone ou e-mail que iria sair (o descadastro também). O "pode" só vale do navegador que hoje é dela. Cadastro de página
  sem o cookie da visita grava a resposta num navegador sem visita (`guardarResposta`): "só medir", GPC com aviso, ou nenhuma.
- **Contato bom:** até 500 por dia, por loja e plataforma. A chave da etiqueta é pública, e o teto segura contato inventado.
- **Tentativas:** sem resposta, 12 vezes, de 5 min a 12 h; evento recusado sozinho, 3 vezes. Pulado que pode voltar é olhado de hora
  em hora, até 7 dias do acontecido.
- **Código recusado** (Meta 190, 10, 2xx; Google 401, 403): a plataforma para na loja, um aviso no sino (`#conversoes-meta`,
  `#conversoes-google`), nenhuma tentativa gasta. Volta na rodada seguinte à troca do código, ou em 6 h com o mesmo.
- **Google "aceito" não é "contado":** `request_id` e `request_index` esperam 30 min, e `requestStatus:retrieve` diz quem foi recusado
  (`falhou`, `last_error = google <RAZAO>`). Problema da conta ou da ação (termos por assinar, ação desligada), ou lote inteiro recusado, vira
  `pulado`, `sem_conta`, e volta sozinho; a loja lê o motivo em `journey_sources.last_error`, sem sino. `DUPLICATE_TRANSACTION_ID` é reenvio nosso, e vale como enviado.
- **`consent`** só vai ao Google quando a pessoa disse "pode".

## O que a tela (C5) diz de cada linha

| `status`, `reason` | Quer dizer |
|---|---|
| `enviado`, `cancelada`, `value = 0` (Google) | o pedido foi cancelado: o valor saiu; a contagem continua |
| `enviado`, `cancelada`, `value > 0` | cancelado, e não há como desfazer (Meta), ou a pessoa não permite mandar mais nada (Google) |
| `falhou`, `cancelada` | o Google recusou a correção: o valor continua lá |
| `pulado`, `cancelada` | cancelado antes de sair: nada foi mandado |
| `falhou` | `last_error` traz só código (`meta 100/2804050`, `google EVENT_TOO_OLD`) |

## Passagem

- **C2b:** pôr na fila com `enfileirar` (`stores/jornada-conversoes.ts`) e mandar com `esvaziarFila(loja, { ids, daHora: { ip, userAgent } })`
  no mesmo `after()`; o que já saiu pelo emissor antigo entra com `jaEnviada: true`. `contato` do Google precisa de `destino`
  (`destinoDoGoogle(conta, acao)`), porque a conta é a do chat. `contato` da Meta sem `destino` usa o pixel de `conversions`: passar o id do
  pixel da campanha do chat ou do link. `conversion_collect` só colhe Purchase da Meta sem Bling (`p_sem_bling`): ao trocar o do Bling,
  essa condição muda. A loja que conecta o Bling com a fila ligada tem, até o C2b, dois emissores de Purchase.
- **C3:** `podeSair({ uso: "publico" })`, `respostaDaPessoa`, `lerDadosDaFila` (navegadores, telefones e e-mails da pessoa),
  `numerosDaChave` e `telefonesParaGoogle`, `enviarCorpo` e `lerResultado` (`google/data-manager.ts`), `enviarDividindo`. `journey_merge` e
  `journey_forget` de agora em diante partem do corpo **desta** migração.
- **Ordem das migrações:** a linha do C2a fica no fim do `apply-order.txt`, depois do V2d. Os dois reescrevem `journey_forget` e
  `journey_clean`. Quem os reescrever de novo põe a linha depois desta, e não na própria marca lá em cima.
- **`journey_clean`** devolve também `conversoes` (400 dias). Prazos do cron: `bling` 70, `yampi` 40, `vendas` 50, `credito` 50, `conversoes` 30.
- `conversoes` reparte o prazo entre as lojas (`repartir` em `Tarefa`). Uma chamada em curso pode passar do prazo em até 10 s.
- **`yampi_ja_avisa`** é por plataforma desde o C2b: `{ meta, google }`. O booleano antigo ainda se lê, e vale para as duas.
- **`action_source` = `other`** no contato bom e na venda da Yampi: `website` exige o navegador da pessoa, que a fila não guarda.
- Correção de valor no Google só até 28 dias do acontecido: depois ele pode contar uma conversão nova.
- Ao ligar cada plataforma, nada de antes sai (`journey_sources`, fonte `conversoes`, `state.desde`); desligar e ligar recomeça. O que já
  estava na fila ao desligar ainda sai, se a loja religar em 7 dias.
- **Envio ao Google sem resposta, e o pedido cancelado antes da nova tentativa:** vai valendo zero, porque pode ter chegado.
- **Limite aceito** (decisão da ficha: o "pode" de quem ligou o telefone pelo formulário vale para a pessoa): quem digita o telefone de
  outra num navegador com "pode" autoriza por ela, se ela nunca respondeu. "Só medir" dela vence sempre.

## Ligar numa loja, com teste (é do Igor)

1. **Meta:** no Gerenciador de Eventos, aba "Eventos de teste", copiar o código `TEST…` e colar na integração da campanha. O código só vale
   se essa campanha for a **escolhida** em `meta_campaign_id`.
2. **Google:** criar duas ações "Importar, cliques", secundárias, na conta conectada. "Testar conexão" do chat já usa `validateOnly`; para um
   evento da fila, `corpoDoLote(alvo, [evento], true)` com `enviarCorpo`. Com `validateOnly` não há resultado para conferir depois.
3. `PATCH /api/jornada/ajustes { conversoes: { yampi_ja_avisa, meta_campaign_id, google: { account_id, contato_bom, venda } } }`. Antes,
   perguntar à loja se a Yampi já tem o pixel ou o Google dela configurado.
4. Esperar uma rodada (5 min) e fazer uma compra de teste. Olhar `conversion_outbox` e os "Eventos de teste".
5. Certo: tirar o código de teste da campanha. 30 min depois, conferir que `request_id` ficou nulo e a linha segue `enviado`.
6. Desligar: `PATCH { conversoes: null }`.

# Jornada — entregas 3 e 4: verba no lugar certo, atendimento ligado e extras (17 PRs)

> Índice: `2026-12-23-jornada-00-indice.md` (regras gerais, revisão, fechamento). Aqui estão os contratos destas duas
> entregas e uma ficha por PR. Card do quadro: `jornada`. Cada PR começa quando a
> dependência dele deixa. Tudo nasce desligado; **ligar** numa loja o envio de conversão, de público ou o número do
> atendimento é só com o OK do Igor.

**Aceite da entrega 3** (na loja-piloto):
1. Gasto de 7 dias na Girumo igual ao do Google Ads e ao do Gerenciador da Meta, por campanha, com até 1% de diferença.
2. Toda visita dos últimos 30 dias com clique do Google tem palavra, ou o motivo de não ter (campanha sem palavra, clique
   ainda não processado).
3. Uma venda de teste aparece **uma vez só** na Meta e no Google, com o valor certo, conferida nas telas deles.
4. Uma lista de exclusão ligada pelo Igor numa campanha de teste; quem é esquecido na Girumo sai da lista no envio
   seguinte.

**Aceite da entrega 4:** dez conversas de verdade ligadas à visita sem ninguém copiar código, com o aplicativo da
vendedora igual ao de antes; e a origem conhecida medida antes e depois.

---

## Contratos da entrega 3

### Gasto e palavras (G1a a G4)

Todas com RLS ligado e **sem policy para `authenticated`**: gasto é dado de caixa e só sai pelas rotas, para quem tem
`ads:manage`.

| Tabela | Colunas além de `tenant_id` |
|---|---|
| `ad_accounts` (pk `tenant_id, platform, account_id`) | `platform` (`google`, `meta`); `account_name`; `currency`, `timezone`; `tax_pct numeric(5,2)` (vazio = "sem imposto" escrito na tela); `included boolean` (conta entra na soma; a loja desliga a que foi escolhida errada); `status` (`ativa`, `reautorizar`, `erro`); `last_sync_at`, `last_error` |
| `ad_entities` (pk `tenant_id, platform, kind, external_id`) | `account_id`; `kind` (`campanha`, `conjunto`, `anuncio`); `parent_id`; `name`; `known_names text[]` ≤ 20 (todo nome já visto); `picks text[]` (nome que a loja apontou à mão para esta: um nome aponta para uma só em toda a loja); `status`; `synced_at` |
| `ad_spend_daily` (pk `tenant_id, platform, day, campaign_id, adset_id, ad_id`) | `account_id`; `cost numeric(12,2)`, `impressions`, `clicks`; `lost_budget numeric(5,2)` (parte das buscas perdida por falta de verba; só Google, só na linha da campanha). Conjunto e anúncio vazios = `''` |
| `ad_keywords_daily` (pk `tenant_id, day, campaign_id, adset_id, keyword, match_type`) | `cost`, `impressions`, `clicks`: quanto custou cada palavra comprada |
| `google_click_keywords` (pk `tenant_id, gclid`) | `day`; `campaign_id`, `adset_id`, `ad_id`; `keyword`, `match_type` |
| `search_terms_daily` (pk `tenant_id, day, campaign_id, adset_id, term`) | `impressions`, `clicks`, `cost`: o que a pessoa digitou |
| `organic_queries_daily` (pk `tenant_id, day, page, query`) | `impressions`, `clicks`, `position numeric(6,2)` |

**Como o gasto acha a venda.** Pelo `ad_id` do crédito; sem ele, pelo texto do link em `known_names` (sem diferença de
maiúscula e de espaço nas pontas). Dois candidatos com o mesmo nome: vale o que está em `picks`; sem ele, não escolhe,
mostra "nome repetido" e a loja liga à mão. Gasto sem venda aparece; venda paga sem gasto aparece com `–`, nunca com zero.

**Automático e lançado à mão nunca somam.** Campanha com gasto diário num dia ignora o lançamento à mão daquele dia, e a
tela diz "trocado pelo automático". Plataforma sem conexão (TikTok, Kwai) continua à mão.

```ts
// lib/stores/jornada-gasto.ts
export type PalavraDoClique = { palavra: string; campanhaId: string; conjuntoId: string; anuncioId: string };
export async function palavrasDosCliques(tenantId: string, gclids: readonly string[]): Promise<Map<string, PalavraDoClique>>;
export async function gravarGasto(tenantId: string, plataforma: Plataforma, dias: LinhaDeGasto[]): Promise<void>;
```

O G1a reescreve o corpo de `journey_spend` e de `journey_ad_match` (índice, T1) para ler as tabelas novas. Nenhuma tela lê
gasto por outro caminho.

### Emissor de conversões (C2a, C2b)

| Tabela | Colunas além de `tenant_id` |
|---|---|
| `conversion_outbox` (pk `id`) | `event` (`contato`, `contato_bom`, `pedido`, `venda`); `platform` (`meta`, `google`); `event_key`; `dest_ref` (o pixel ou a conta e a conversão escolhidos na hora de enfileirar); `person_id`, `visit_id`, `sale_id`, `capture_id`; `occurred_at`; `value numeric(12,2)`; `status` (`pendente`, `enviado`, `pulado`, `falhou`); `reason`; `attempts`, `next_at`, `sent_at` |

`journey_sites` ganha `conversions jsonb`: `{ yampi_ja_avisa: boolean, meta_campaign_id: string | null, google: {
account_id, contato_bom, venda } | null }`.

- **Nenhum dado pessoal na fila.** Telefone e e-mail em hash são montados na hora do envio, a partir de onde já moram.
- **Duas travas contra a conta em dobro:** único por `(tenant_id, platform, event, event_key)` e, quando há venda, por
  `(tenant_id, platform, event, sale_id)`. A segunda pega a venda que nasceu na Yampi e depois ganhou par no Bling: a
  chave mudaria, a venda não.
- `event_key` é o mesmo de hoje e **não muda depois de enfileirado**: `event_id` da conversa ou do cadastro; `bling-<id>`
  na venda; `bling-ic-<id>` no pedido; `yampi-<número>` quando só existe na Yampi.
- **A primeira tentativa sai na hora**, em `after()`; o cron de 5 minutos cuida do que falhou.
- `contato` só para cadastro das portas `chat` e `pagina`. Nas portas `site` e `form` o site da loja já manda o Lead dele.
- **Contato bom**, uma vez por pessoa a cada 30 dias: terminou o chat sem ser desqualificada, terminou o quiz, pôs na
  sacola, calculou frete ou voltou em outro dia.
- **Venda da Yampi:** com `yampi_ja_avisa` ligado, venda com `yampi_order_id` é pulada. Não depende dos canais marcados na
  conexão do Bling (`meta_skip_store_ids`), que continuam valendo para o que é só do Bling.

`reason` de `pulado`:

| Motivo | Volta para a fila? |
|---|---|
| `velho`, `ja_avisado_pela_yampi`, `descadastro` | nunca |
| `sem_permissao` | se a pessoa responder "pode", até 7 dias do acontecido |
| `desligado`, `sem_dado`, `sem_conta` | quando a loja corrigir, até 7 dias do acontecido |

| Momento | Meta | Google |
|---|---|---|
| Deixou contato | `Lead` | conversão que o chat já usa |
| Contato bom | `ContatoBom` (evento da loja) | ação escolhida pela loja, secundária |
| Pedido aberto | `InitiateCheckout` | não envia |
| Venda paga | `Purchase` com valor | ação de compra escolhida pela loja, com valor, secundária até o Igor promover |

```ts
// lib/jornada/conversoes/ — puro: decidir.ts (o que sai e por quê), meta.ts e google.ts (o corpo)
export type MotivoDePular =
  | "sem_permissao" | "sem_dado" | "sem_conta" | "ja_avisado_pela_yampi" | "velho" | "descadastro" | "desligado";
export type Decisao = { envia: true } | { envia: false; motivo: MotivoDePular };
export function podeSair(p: {
  uso: "conversao" | "publico"; aviso: "sem_aviso" | "aviso"; resposta: Consentimento; visitou: boolean;
  semVisita: boolean;          // `consent.sem_visita` da loja
  declarado: boolean;          // `consent.declarado_em` preenchido
  descadastrada: boolean;
}): Decisao;
```

**A única regra de permissão do produto**, para conversão e para público. A revisão confere linha a linha:

| Pessoa | Conversão | Público |
|---|---|---|
| Pediu descadastro | não (`descadastro`) | não |
| Respondeu "só medir", em qualquer navegador dela | não (`sem_permissao`) | não |
| Loja sem aviso ligado | sim, como hoje; a tela pede para ligar o aviso | só se a loja declarou que pode usar a lista |
| Loja com aviso, respondeu "pode" | sim | sim |
| Loja com aviso, visitou e não respondeu | não | não |
| Loja com aviso, nunca visitou | segue o interruptor da loja (ligado por padrão: é o que acontece hoje) | o interruptor **e** a declaração |

### Públicos (C3 a C5)

| Tabela | Colunas além de `tenant_id` |
|---|---|
| `audiences` (pk `id`) | `name`; `rule jsonb`; `use` (`parecidas`, `volta`, `fora`); `active`; `people_count`, `counted_at` |
| `audience_syncs` (pk `audience_id, platform`) | `enabled`; `external_id`; `status` (`pequena`, `enviando`, `pronta`, `erro`); `matched_pct`; `last_ok_at`, `last_error` |
| `audience_members` (pk `audience_id, platform, member`) | `member text` (a pessoa, ou o hash do telefone de quem está no grupo e ainda não é pessoa); `person_id` (nulo no segundo caso); `sent_hashes text[]` (o que foi mandado, já em hash), `sent_at`: é o que permite mandar só a diferença e tirar quem saiu |
| `audience_removals` (pk `id`) | `audience_id`, `platform`, `hashes text[]`; `asked_at`, `done_at`, `attempts`: quem sai da lista ou é esquecido entra aqui **antes** de a pessoa ser apagada. A linha some 7 dias depois de confirmada |

```ts
export type Regra = {
  base: "pagou" | "acima_de" | "contato_sem_compra" | "sacola" | "sumiu" | "no_grupo" | "fora_do_perfil" | "viu_produto" | "frete";
  dias: number;                       // 1 a 365
  valor?: number; produto?: string; funil?: ChaveDoFunil;
};
```

`audience_people(p_tenant uuid, p_regra jsonb) returns table (person_id uuid, telefone text)` é a única definição de cada
lista: a contagem da tela, o envio e o teste usam a mesma, e cada pessoa ainda passa por `podeSair`. As oito prontas são
as do quadro `Publicos`. "Montar um público" escolhe base, período e um filtro; não há fórmula livre.

**Quem está no grupo quase nunca é pessoa na Jornada** (só vira quem visitou ou comprou). Na base `no_grupo`, quem ainda
não é vem com `person_id` nulo e a chave do telefone; nas outras bases, `telefone` é nulo. Não se cria `journey_people`
para o grupo inteiro. Quem depois vira pessoa não sai nem entra de novo na lista: o hash é o mesmo.

---

## G1a — Banco do gasto e gasto do Google

As sete tabelas, a leitura diária do gasto, e `journey_spend` e `journey_ad_match` novas.

**Arquivos.** `<data>_jornada_gasto.sql` e os três de sempre · `infra/tests/jornada-gasto-check.sql` ·
`src/lib/jornada/gasto/{google,casar,ritmo}.ts` · `src/lib/stores/jornada-gasto.ts` · `src/app/api/cron/anuncios/route.ts`
(4 vezes por dia) · `vercel.json` e `request-access-policy.ts` · `src/lib/google-ads/conexao.ts`.

**Como.** Conexão e token são os que já existem (`tokenDaLoja`, `googleads_connections`; a permissão atual cobre). Hoje só
conecta o Google quem tem o chat ligado (`CHAT_DESLIGADO`): passa a valer para chat **ou** Jornada. Relê 7 dias em toda
rodada e 30 uma vez por dia, porque o Google corrige o gasto para trás; na primeira vez, 90 dias em fatias.

**O que provar.**
- Total da campanha = soma dos anúncios dela mais uma linha sem anúncio com a diferença (campanha sem anúncio por
  palavra, como a Performance Max): o total bate com o do Google.
- Mais de 5 páginas de resposta não perde linha em silêncio.
- Campanha renomeada continua ligada; dois anúncios com o mesmo nome não são escolhidos no chute.
- Moeda diferente de real, ou fuso que não é o de São Paulo nem outro do Brasil em UTC−3 (Bahia, Fortaleza, Recife, Maceió,
  Belém, Araguaína, Santarém): a tela avisa e não soma. Conta trocada continua somando até a loja desligar.
- Automático e à mão no mesmo dia: conta um só.
- Token recusado marca `reautorizar` e não apaga gasto antigo.
- A aba Anúncios de hoje continua com o gasto que ela já mostrava para quem não ligou a Jornada.

**Segurança.** A consulta é montada no servidor, sem texto do navegador; id conferido por `ID_DE_CONTA`; mensagem do
Google nunca vai para a tela.

## G1b — A palavra de cada clique

**Primeira tarefa: prova P8.** Lê `click_view` (a palavra de cada `gclid`; o Google só aceita **um dia por consulta**), o
custo por palavra e o que a pessoa digitou. Depois de gravar, preenche `journey_visits.keyword` e manda recalcular o
crédito das vendas afetadas.

**Provar:** `gclid` repetido, de outra loja, ou de campanha sem palavra; clique de hoje, que o Google ainda não processou,
fica com o motivo e é tentado de novo; dia que falhou no meio recomeça nele; palavra que chegou depois da venda muda o
crédito sem mudar o valor; `gbraid` e `wbraid` (iPhone) não têm palavra, e a tela diz isso.

## G2 — Gasto da Meta

**Prova P4 depois do merge:** a documentação da Zernio já responde a forma dos dados, e o PR sobe sem loja conectada. A
primeira conexão confere 7 dias com o Gerenciador. Aprovada: conexão de anúncios pela Zernio, leitura por dia, campanha,
conjunto e anúncio, nas mesmas tabelas. Reprovada: a tela aceita a planilha exportada do Gerenciador (CSV em português e
em inglês), com prévia antes de gravar.

**Provar:** 7 dias iguais ao Gerenciador; campanha apagada mantém o histórico; duas contas de anúncio na mesma loja;
planilha com ponto e vírgula, vírgula decimal e cabeçalho traduzido; a mesma planilha enviada duas vezes não dobra.
A taxa de imposto da conta vem sugerida (Meta: 13,83% por cima do gasto) e a loja confirma antes de valer.

## G3 — Palavra de graça

**Prova P2 depois do merge:** o PR sobe sem loja ligada, e o "Testar" da tela é quem responde. O dono da propriedade no
Search Console soma o e-mail de leitura da Girumo; a tela mostra o passo a passo com o e-mail pronto para copiar e testa
na hora. Leitura diária de página e palavra (os dados fecham com 2 a 3 dias de atraso: relê 5 dias), 16 meses para trás
na primeira vez, em fatias.

**A estimativa**, função pura `dividirPorPalavra(vendas, consultas)`: as vendas com crédito na busca de graça que
entraram por uma página são divididas pelas palavras que deram clique **naquela página** nos 28 dias anteriores, na
proporção dos cliques. O que o Google esconde por privacidade vira "outras palavras". A soma por página não muda.

**Provar:** soma das partes = total, no centavo (resto vai para a maior); página sem clique registrado vira "não
informada"; toda linha sai com `estimado: true`; propriedade de domínio e de prefixo; e-mail removido vira
`reautorizar`, não erro.

## G4 — Tela Palavras e o retorno em todo lugar

O quadro `Palavras`, mais o gasto e o retorno nas colunas dos cortes da aba Funil e da aba Anúncios. "Pago" e "de graça"
lado a lado; `≈` em tudo que é estimado; três recomendações escritas por regra fixa, com o número que a sustenta:
- **cabe mais verba:** retorno acima da média da loja e mais de 20% das buscas perdidas por falta de verba;
- **paga e já aparece:** palavra comprada em que a loja está entre as três primeiras de graça;
- **falta página:** palavra que vende no anúncio e está depois da 10ª posição de graça.

Sem gasto lido, a coluna mostra "ligar o Google Ads", não zero. Recomendação com menos de 3 vendas não aparece.

**Provar:** cada regra no limite; planilha com as mesmas linhas da tela; quem não tem `ads:manage` não recebe gasto do
servidor.

---

## C1 — Aviso de cookies

`public/j/a.js` (até 4 KB com gzip), baixado pela etiqueta **só** quando a loja ligou o aviso e a pessoa ainda não
respondeu. Duas escolhas do mesmo tamanho e destaque, "Pode" e "Só medir a visita", e o link da política.

- **A resposta** fica em `localStorage["girumo_c"]` e no cookie `_gjc` (`<1|2>.<versão>.<segundos em base 36>`), com o sufixo da
  loja no host da Girumo, e vai no pacote (`c`, `cv`, `ct`). Mudar a versão do texto pergunta de novo. `window.Girumo.consentimento()` deixa o
  site que já tem aviso próprio mandar a resposta dele.
- **No que a loja já usa**, se existir na página: `fbq('consent', …)` e `gtag('consent', 'update', …)` com os quatro
  campos do Google.
- **Nas páginas da Girumo** (bio, em `lib/bio/render/script.ts`; `/p/`, em `tracking-scripts.tsx`; e `/s/`), com o aviso
  ligado, o pixel e o GA4 carregam com a permissão **negada** e só liberam depois do "Pode". A tela de entrada do `/r/` lê
  o cookie no servidor e, sem "pode", não dispara pixel. Com o aviso desligado, tudo como hoje.

**Tela** em Rastreamento: texto, link da política, prévia, ligar e desligar, a declaração sobre a própria lista, o
interruptor da venda sem visita, e a porcentagem de cada resposta. Antes de ligar, diz o efeito: quem não responde deixa
de virar evento de anúncio.

**Provar:** fecha com teclado e leitor de tela, sem prender o foco; não cobre o botão de comprar nem o chat em 360 px;
não aparece para robô; sem resposta, nada de anúncio sai, conferido na rede do navegador nas quatro superfícies;
"Preferências de cookies" reabre; `GPC` ligado já conta como "só medir" e não pergunta. **Texto:** o padrão e a política
passam pelo jurídico da loja antes de ligar (quem liga é a loja).

## C2a — Fila de conversões

A fila, `podeSair`, o envio para a Meta e o Google e os eventos que **não existem hoje**: contato bom, venda no Google e a
venda paga na Yampi de loja sem Bling. Os emissores de hoje não mudam neste PR.

**Primeira tarefa: prova P11** (dá para desfazer uma conversão no Google?).

**Decidido:** o "pode" de quem ligou o telefone pelo formulário vale para a pessoa, como em qualquer formulário de hoje.
Quem barra é "só medir" em qualquer navegador dela. A visita `retroativo` nasce `sem_resposta`: a resposta se olha em todos
os visitantes da pessoa, e não na visita.

**Provar.**
- A tabela de `podeSair` inteira, com venda que chega pelo Bling de quem respondeu "só medir" no site, e com a pessoa que
  respondeu diferente em dois aparelhos.
- A venda que nasceu na Yampi e ganhou par no Bling sai uma vez só.
- `yampi_ja_avisa` ligado e desligado, com e sem Bling.
- Um evento recusado não derruba os outros do lote: recusa geral divide o lote até achar o torto.
- Mais de 7 dias: `velho`. Tentativas com espera crescente e teto; credencial inválida para a loja e avisa.
- Motivo que volta para a fila volta, e o que não volta fica.
- Pedido cancelado depois de enviado: no Google, retrata se a P11 permitir; na Meta não há como desfazer. A tela diz o que
  aconteceu em cada caso.

**Segurança.** Hash montado em memória, nunca em log; código de acesso do pixel só no servidor; a loja escolhe o pixel e
a conta, e o id é conferido contra o que ela conectou.

## C2b — Troca dos emissores de hoje

**Por loja, e só com `conversions` preenchido:** sem ele, tudo sai como hoje, com a Jornada ligada ou não (há loja que
só mede). Com ele, o emissor antigo passa a vez para a fila: `enviarLeadDoChat`, `enviarConversaoDoChat`, o do Bling em
`processar-meta.ts` e o Lead do cadastro da página (M3). O Lead do link de campanha (`short-link-click.ts`) continua
saindo dele, mas passa por `podeSair`, em `after()`.

**Provar:** troca no meio do dia, nos dois sentidos: nenhum evento em dobro e nenhum perdido (mesmo `event_key`; o que saiu
pelo antigo entra na fila como `enviado`); os estados que o emissor do Bling já tinha (`fora_da_janela`, `sem_pixel`,
`sem_dados`) viram os motivos certos; loja sem `conversions` manda **o mesmo corpo de hoje**, comparado campo a
campo; o tempo do `/r/` não muda.

## C3 — Públicos e o envio para o Google

**Prova P9, respondida pela documentação:** a conexão que a loja já fez (escopo `datamanager`) cria, enche e esvazia a
lista; mínimo de 100 pessoas; até 540 dias; conta pequena só observa e exclui; e o pedido exige que a loja tenha
aceitado os termos do Google, então o aceite dela é gravado antes. As quatro tabelas, `audience_people`, a contagem
diária e o envio pelo Data Manager (incluir e remover), com a permissão que a conexão já tem. Reescreve `journey_merge`
e `journey_forget` para alcançarem as listas.

**Provar:** só entra quem `podeSair` deixa; saiu da regra, sai da lista no envio seguinte; **esquecer a pessoa põe a
remoção na fila antes de apagar a chave**, e ela sai das plataformas mesmo depois de apagada; pessoa juntada não vai duas
vezes; lista pequena fica `pequena` e entra sozinha quando crescer; nunca manda telefone ou e-mail sem hash; duas rodadas
ao mesmo tempo não se atropelam; a loja B não vê nem envia lista da A.

## C4 — Públicos da Meta

Pelas mesmas tabelas e regras, com a conexão do G2. Se a P4 reprovar: "Baixar a lista", arquivo no formato da Meta já em
hash, com o passo a passo de envio (e o aviso de que ali a retirada é à mão).

**Provar:** criação, inclusão, remoção e lista apagada direto na Meta; o termo de públicos personalizados não aceito vira
uma instrução clara, não um erro.

## C5 — Tela Públicos

O quadro `Publicos`: oito listas prontas com liga e desliga por plataforma, "achadas", os quatro avisos com a contagem de
7 dias, as duas recomendações e o recado sobre quem aceitou. A nota de qualidade da Meta é lida com o código que a loja
já colou e só existe para evento de site: para venda fechada no WhatsApp a tela mostra quantas foram aceitas, não a nota.

**Provar:** ligar pede confirmação dizendo quantas pessoas vão; motivo de cada `pulado` em português; lista `pequena`
explicada; nada de número inventado quando a plataforma ainda não respondeu.

---

## Contratos da entrega 4

### Conversa ligada (W1, W2)

| Tabela | Colunas além de `tenant_id` |
|---|---|
| `journey_whatsapp` (pk `tenant_id`) | `provider`; `account_ref`; `phone_key`; `status` (`ativa`, `caiu`); `connected_by`, `connected_at`; `last_signal_at`, `last_error` |
| `journey_talks` (pk `id`) | `contact_ref` (id da pessoa no provedor), `person_id`, `visit_id`; `started_at`, `last_in_at`, `last_out_at`; `first_reply_seconds`; `ad_id`, `ctwa_clid`; única por `(tenant_id, contact_ref, started_at)`; conversa nova depois de 7 dias parada |

```ts
// lib/jornada/conversa/tipos.ts — o que qualquer provedor entrega. Não existe função de enviar, de propósito.
export type AvisoDeConversa = {
  tenantId: string; direcao: "chegou" | "saiu"; contato: string; telefone: string | null; em: Date;
  codigos: string[];                                              // já extraídos; o texto morre aqui
  anuncio: { adId: string | null; clique: string | null } | null;
};
export function lerAviso(corpo: unknown, tenantId: string): AvisoDeConversa | null;    // null: grupo, status, mídia sem texto
```

O texto da mensagem existe só dentro de `lerAviso`: não vai para tabela, log, erro nem fila. Quem cria `journey_talks`
cuida dela em `journey_merge` e `journey_forget` no mesmo PR.

### Teste A/B (X4)

`site_tests` (pk `id`): `page_id`; `field` (um campo de texto da página); `options jsonb` (a publicada e até duas
variações); `status` (`rodando`, `parado`); `started_at`, `ended_at`; `winner`. A opção de cada pessoa sai de uma conta
só, igual no servidor e no banco: o primeiro byte do sha256 de `<visitor_key>:<id do teste>`, dividido pelo número de
opções. Nada é gravado na visita.

---

## W1 — WhatsApp do atendimento pela API oficial

**Só começa com a prova P1 aprovada e o "sim" da loja-piloto.** Conexão pela tela Rastreamento, no mesmo número do
aplicativo; a rota do aviso `POST /api/whatsapp/aviso`, com assinatura conferida e segredo próprio, separada da do
Instagram; as duas tabelas; o aviso "caiu".

**Provar:** corpo sem assinatura, com assinatura velha ou de outra loja é recusado sem dica; grupo, lista de transmissão e
status são ignorados; mensagem repetida não conta de novo; **teste que procura o texto da mensagem em tudo que foi
gravado e logado e não acha**; desligar pela Girumo não mexe no aplicativo; a rota nova tem o teto dela no middleware.

**Texto da tela**, antes de ligar: o que a Girumo lê, o que não guarda, que o aplicativo continua igual e que é preciso
abrir o aplicativo ao menos a cada 14 dias.

## W2 — Conversa vira venda com origem

Código na mensagem → visita → pessoa (`codigo`). Sem código, telefone → pessoa (`conversa`). Conversa que nasce de
anúncio cria uma visita `whatsapp` com o anúncio. A visita ganha a marca `conversa` em `did`; na loja com o número
ligado, a faixa "chamaram no WhatsApp" conta essa marca, e não mais o toque no botão.

**A volta para a Meta** (venda que nasceu de um clique em anúncio de WhatsApp) é um campo a mais no emissor: espera o C2b.
Se o W2 subir antes, ela fica para um PR pequeno depois.

**Provar:** código de outra loja; código de outra pessoa colado por engano (vale o telefone, e a visita não muda de dono);
cliente antiga que chama sem ter visitado; pessoa sem telefone à mostra; tempo de resposta fora do horário da loja não
entra na média; ligar o número não muda o cone dos dias em que ele não estava ligado.

---

## X1 — Resumo de segunda

O e-mail semanal que já existe (`weeklyReportEmail`, no cron de e-mails) ganha, para loja com a Jornada: vendido e
comparação, as três origens que mais venderam, a maior perda do cone e **uma** ação recomendada. O mesmo resumo fica num
cartão da aba Funil.

**Provar:** loja sem venda recebe um texto que faz sentido; quem não tem `ads:manage` não recebe gasto; quem saiu do
e-mail continua fora; loja sem Jornada recebe o de hoje, igual.

## X2 — Avisos que evitam prejuízo

No sino: anúncio gastando sem venda há 3 dias (com o gasto e o nome); produto anunciado sem estoque; página do anúncio
fora do ar; queda forte de visita comparada ao mesmo dia da semana; quem calculou frete e saiu acima do normal. Cada
aviso abre no lugar certo e pode ser calado por 7 dias (`journey_sites.muted_alerts`). Não há e-mail diário na Girumo, e
este PR não cria um: o que importa da semana vai no resumo de segunda.

**Provar:** um aviso por problema; sem alarme em loja nova; anúncio com menos de R$ 50 gastos não vira aviso; o aviso some
quando o problema acaba; aviso calado volta sozinho no oitavo dia; quem não tem `ads:manage` não recebe o de gasto.

## X3 — "Quem é essa pessoa?" e nota do contato

Na área da vendedora: cola o código ou o telefone e vê o que a cliente olhou, de onde veio e o que já comprou. A nota
(frio, morno, quente) sai de regra aberta e explicada: revende, orçamento, produto visto, frete calculado, voltou ao
site, já comprou. A lista do dia começa por quem está quente e sem resposta.

**Provar:** a vendedora não vê gasto nem outra loja; telefone só para quem já o vê hoje; a nota mostra os motivos; pessoa
esquecida não volta.

## X4 — Teste A/B de título e botão

Nas páginas feitas na Girumo: até duas variações por página, sorteio pela chave do visitante (a mesma pessoa vê sempre a
mesma), e o resultado lido no cone. O vencedor sai por **venda ou contato**, com o mínimo de pessoas escrito na tela;
antes disso, "ainda não dá para dizer". Quem viu mais de uma variação (dois aparelhos) sai da conta.

**Provar:** divisão perto do igual; a conta do servidor e a do banco dão a mesma opção em mil chaves; sem piscar na
abertura (o servidor já manda a página certa, cada variação com o seu cache); robô fora da conta; parar o teste publica a
escolhida; duas variações iguais não dão vencedor (simulação com mil rodadas, até 5% de falso vencedor).

---

## Ideias que ficam para depois destas quatro entregas

Valor do cliente por origem em 90 e 180 dias, lucro por origem com o custo do produto, QR e cupom com origem, mapa de
vendas por cidade e tempo de resposta por vendedora. Todas usam dado que estas entregas já guardam: nenhuma pede tabela
nova de rastro.

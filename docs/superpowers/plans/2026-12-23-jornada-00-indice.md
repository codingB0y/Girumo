# Jornada — índice da série (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Ligar tudo o que a pessoa faz, do primeiro clique até a venda paga, numa tela só em forma de cone; dizer de
onde veio cada venda; devolver a venda para a Meta e para o Google; e dar à loja as páginas da piloto como modelos
prontos, já medidos.

**Architecture:** Uma etiqueta no navegador (dentro do `w.js` do chat, ou `t.js` sozinho) dá uma chave aleatória à
pessoa e manda eventos sem dado pessoal para `POST /api/p/j`. O contato passa por outra porta e liga a chave a uma
pessoa por prova forte. Um cron **lê** `orders`, `bling_orders` e `yampi_events` (ninguém chama a Jornada de dentro do
Bling nem da Yampi) e grava a venda com o crédito. Os relatórios são RPCs só de `service_role`. As páginas-modelo são
HTML montado no servidor, como o link da bio.

**Tech Stack:** Next 15.5 (route handlers, middleware Edge, `after()`), Supabase/Postgres 17 (migração pelo CI),
zod 4, `tsx --test`, esbuild (etiqueta commitada), Playwright, Meta CAPI, Google Ads API v26 e Data Manager, Zernio.

**Spec:** `docs/superpowers/specs/2026-12-23-jornada-design.md` (pedido, decisões D1 a D20, telas, limites).
**Mockup (privado):** https://claude.ai/artifact/QT9PMF13Voj1FXcYEApWC9 — vale a estrutura e os textos; os números são
exemplo e nada dele entra no repo como dado de teste.
**Card do quadro (prod):** `jornada` (rastro, venda e telas) e `modelos-da-loja` (páginas).

## Como esta série é escrita

Um índice com os contratos (este) e uma **ficha por PR**, em quatro arquivos. Não há plano com código completo: quem
executa escreve a própria lista de tarefas curta a partir da ficha, com teste antes do código, e segue o contrato à
risca. Mudou o contrato? Pare e avise a sessão coordenadora.

| Arquivo | Conteúdo |
|---|---|
| `2026-12-23-jornada-fase-0-provas.md` | O que provar antes, o critério e o que muda se falhar |
| `2026-12-23-jornada-entrega-1-funil.md` | J1 a J6, V1 a V3, T1 a T5 |
| `2026-12-23-jornada-entrega-2-modelos.md` | M1 a M17 (com o contrato dos modelos) |
| `2026-12-23-jornada-entregas-3-e-4.md` | G1 a G4, C1 a C5, W1, W2, X1 a X4 (com os contratos deles) |

## Entregas e pontos de parada

Cada entrega termina com a prova na loja-piloto e um "segue" do Igor antes da próxima.

1. **De onde vem cada venda** (14 PRs). Etiqueta, pessoa, venda, cone, clientes e rastreamento. Prova: vendido da
   Jornada = vendido de hoje, no centavo, em 90 dias; origem conhecida medida antes e depois.
2. **Modelos e loja** (17 PRs). Motor, editor, produtos da Yampi, sacola e os modelos, um por PR. Prova: comparação
   ponto a ponto com a página original. Corre em paralelo com a entrega 1.
3. **Verba no lugar certo** (9 PRs). Gasto, palavra, aviso de cookies, conversões e públicos.
4. **Atendimento ligado e extras** (6 PRs). WhatsApp oficial ligado à visita e as ideias que o Igor escolher. W1 e W2
   sobem para logo depois da entrega 1 se a prova P1 passar: é o elo que mais aumenta a origem conhecida.

## Ordem e dependências

`Mig` = tem migração. `Seg` = revisão de segurança obrigatória antes de sair do draft. Peso: **alto** (banco, dado
pessoal, dinheiro, dono de rota viva) ou **padrão** (tela com mockup, cópia fiel, cliente de API que já existe).

| PR | Branch | Depende | Mig | Seg | Peso | Entrega |
|---|---|---|---|---|---|---|
| J1 banco do rastro | `feat/jornada-banco` | — | sim | sim | alto | Tabelas de visita, evento, pessoa e chave; RPCs de gravar, identificar, esquecer e limpar; liberação por loja |
| J2 núcleo | `feat/jornada-nucleo` | — | | | alto | Funções puras: código, pacote, entrada, funis, caminho |
| J3 coletor | `feat/jornada-coletor` | J1, J2 | | sim | alto | `POST /api/p/j`, configuração pública, stores, liga e desliga no admin |
| J4 etiqueta | `feat/jornada-etiqueta` | J2, J3 | | sim | alto | Medidor no `w.js` e no `t.js`: visita, cliques, WhatsApp, Yampi, troca de domínio |
| J5 superfícies | `feat/jornada-superficies` | J3 | | sim | alto | Bio, `/r/`, `/c/` e `/p/` carregam a visita |
| J6 contatos | `feat/jornada-contatos` | J3, J4 | | sim | padrão | Chat, cadastro do site, formulário e Instagram viram pessoa |
| V1 banco da venda | `feat/jornada-vendas-banco` | J1, J2 | sim | sim | alto | Venda, crédito, fontes; função pura do crédito |
| V2 vendas | `feat/jornada-vendas` | V1, J6 | | sim | alto | Cron que lê Bling, Yampi e vendas manuais; itens e observação; 90 dias para trás |
| V3 ligar à venda | `feat/jornada-ligar-venda` | V2 | | | padrão | Busca do código e "como conheceu" na tela Vendas |
| T1 relatório | `feat/jornada-relatorio` | V1 | sim | sim | alto | RPCs e rotas do cone, dos cortes e das pessoas |
| T2 tela Funil | `feat/jornada-tela-funil` | T1 | | | padrão | O cone, os números, as vendas por dia e os cortes |
| T3 tela Clientes | `feat/jornada-tela-clientes` | T1 | | | padrão | Lista, linha do tempo, ligar, baixar e esquecer |
| T4 tela Rastreamento | `feat/jornada-tela-rastreamento` | J3, V2 | | | padrão | Fontes, páginas achadas, instalação |
| T5 celular e avisos | `feat/jornada-celular-avisos` | T2, T4 | | | padrão | Cone em 390 px; etiqueta parou, WhatsApp caiu |
| M1 a M17 | arquivo da entrega 2 | J1 | M1, M7, M14 | M1, M2, M9, M14 | misto | Modelos, editor, produtos, sacola, domínio principal |
| G, C, W, X | arquivo das entregas 3 e 4 | V2 | vários | vários | misto | Gasto, palavra, aviso, conversões, públicos, WhatsApp, extras |

**Vez de cada um** (no máximo dois executores ao mesmo tempo e **uma migração aberta por vez**):

```
J1 ∥ J2 → J3 ∥ M1 → J4 ∥ M2 → J5 ∥ M3 → V1 ∥ J6 → V2 ∥ M4+M5 → T1 ∥ M6 → T2 ∥ M7 → T3 ∥ M8 → T4 ∥ V3 → T5 ∥ M9 …
```

**Por que uma migração por vez.** O `drift` já tolera o objeto que veio da migração de outro PR aberto
(`infra/scripts/migracoes-outros-prs.ts`), então PR sem migração não fica vermelho por causa dos outros. Dois PRs **com**
migração ao mesmo tempo ainda se atrapalham: a baseline lida em dev levaria o objeto do outro, e as duas linhas no fim do
`apply-order.txt` conflitam.

## Contrato entre os PRs

Nome é contrato: tipo, coluna, função, rota e valor de texto como está aqui. Coluna em inglês, valor em português, como
no chat do site.

### Tipos — `apps/web/src/lib/jornada/tipos.ts` (J2)

```ts
export const SUPERFICIES = ["site", "pagina", "bio", "link", "chat", "instagram", "whatsapp"] as const;
export type Superficie = (typeof SUPERFICIES)[number];

/** `TipoDeOrigem` de `lib/origem/classificar.ts` mais "grupo" (link postado em grupo ou mandado na conversa). */
export type TipoDaEntrada = "pago" | "organico" | "grupo" | "direto" | "indefinido";

export const TIPOS_DE_EVENTO = [
  "pagina", "clique", "whatsapp", "produto", "sacola", "frete", "checkout", "video", "form", "chat", "grupo",
] as const;
export type TipoDeEvento = (typeof TIPOS_DE_EVENTO)[number];

export type Consentimento = "sem_resposta" | "pode" | "so_medir";
export type Aparelho = "celular" | "computador" | "tablet";

export type TipoDeChave = "telefone" | "email" | "whatsapp" | "instagram" | "yampi" | "bling";
/** telefone = `chaveDoTelefone` (DDD + 8 finais); email = sha256 do e-mail em minúsculas; o resto = id do provedor. */
export type ChaveDePessoa = { tipo: TipoDeChave; valor: string };

export type ViaDaLigacao =
  | "cadastro" | "chat" | "formulario" | "codigo" | "conversa" | "yampi" | "instagram" | "bling" | "retroativo";
export type Certeza = "confirmada" | "telefone" | "declarada" | "nenhuma";
/** confirmada: codigo, conversa, yampi, instagram. telefone: cadastro, chat, formulario, bling, retroativo. */
export function certezaDaVia(via: ViaDaLigacao | null): Certeza;

export type FunilPronto = "todos" | "vip" | "x1" | "loja" | "catalogo" | "quiz" | "bio";
export type ChaveDoFunil = FunilPronto | `f_${string}`;
```

### Código, pacote e entrada — `lib/jornada/` (J2)

```ts
// codigo.ts — base32 de Crockford (sem i, l, o, u), 128 bits, 26 caracteres minúsculos
export function novaChave(aleatorio: (bytes: number) => Uint8Array): string;
export function codigoCurto(visitante: string): string;              // 5 primeiros, maiúsculos: "7K3F2"
/** Candidatos num texto livre (mensagem, observação), já normalizados (O→0, I/L→1), sem repetir, no máximo 10. */
export function codigosNoTexto(texto: string): string[];
/** "Oi! (CAT)" → "Oi! (CAT·7K3F2)"; sem parêntese no fim → "Oi! (7K3F2)"; já tem código → troca. */
export function comCodigo(mensagem: string, codigo: string): string;

// pacote.ts — corpo de POST /api/p/j: text/plain com JSON, até 8 KB
export type Pacote = {
  v: 1;
  k: string;            // gs_… (loja) ou gw_… (chat da loja)
  g: string;            // chave do visitante
  s: string;            // chave da visita (mesmo formato)
  c: 0 | 1 | 2;         // 0 sem resposta, 1 pode, 2 só medir
  cv?: number;          // versão do aviso respondido
  d: "c" | "p" | "t";   // celular, computador, tablet
  o?: EntradaDaVisita;  // só no primeiro pacote da visita
  e: EventoDoPacote[];  // 1 a 20
};
export type EntradaDaVisita = {
  w: Superficie; h: string; p: string; r?: string;   // host, caminho sem query, host do referrer
  u?: { s?: string; m?: string; c?: string; t?: string; n?: string };  // utm source, medium, campaign, term, content
  a?: string;                                        // `ad_id` da URL: só dígitos, até 25
  x?: Partial<Record<"fbclid" | "gclid" | "gbraid" | "wbraid" | "ttclid" | "fbc" | "fbp", string>>;
};
export type EventoDoPacote = {
  i: string;            // 16 caracteres; repetir não conta de novo
  t: TipoDeEvento; a: number;                 // quando, em ms; o servidor limita a [agora − 24 h, agora + 5 min]
  h: string; p: string;
  l?: string; r?: string; n?: number;         // rótulo (até 120), produto (até 80), valor
};
export function lerPacote(texto: string): { ok: true; pacote: Pacote } | { ok: false };

// entrada.ts — usa classificarOrigem; vira "grupo" quando o canal é WhatsApp ou o meio é grupo/privado.
// utm_term é a PALAVRA em canal de busca (Google, Bing) e o CONJUNTO nos outros (é como a Meta preenche).
// "nome|120210000000000000" no utm_content: nome à esquerda, id do anúncio à direita.
export type EntradaClassificada = {
  canal: string; tipo: TipoDaEntrada;
  campanha: string | null; conjunto: string | null; anuncio: string | null; anuncioId: string | null;
  palavra: string | null;
};
export function classificarEntrada(e: EntradaDaVisita): EntradaClassificada;

// caminho.ts — sem query nem fragmento, sem barra no fim, minúsculo no host, até 200 caracteres; id longo vira ":id"
export function caminhoLimpo(url: string): { host: string; caminho: string } | null;

// funis.ts
export type QuandoDaFaixa =
  | "visita" | "interesse" | "contato" | "chat" | "form" | "whatsapp" | "produto" | "sacola" | "checkout"
  | "grupo_saida" | "grupo_entrada" | "pedido" | "pago";
export type Funil = { chave: ChaveDoFunil; nome: string; faixas: { nome: string; quando: QuandoDaFaixa }[] };
export const FUNIS_PRONTOS: readonly Funil[];                 // nomes e faixas da spec, "Funis prontos"
export function funilDoCaminho(caminho: string): FunilPronto | null;   // palpite; a loja corrige na tela
```

### Banco do rastro (J1)

Toda tabela: `tenant_id uuid not null references public.organizations(id) on delete cascade`, RLS ligado, uma policy
`select` com `app.has_membership(tenant_id)`, escrita revogada de `authenticated`, `anon` sem nada, `service_role` com
tudo. FKs compostas `(tenant_id, …)`. Funções `security definer` com `set search_path = ''`, executadas só por
`service_role`.

| Tabela | Colunas além de `tenant_id` |
|---|---|
| `journey_sites` (pk `tenant_id`) | `site_key` único `^gs_[a-z0-9]{16}$`; `allowed_domains text[]` ≤ 20; `checkout_hosts text[]` ≤ 5 (domínio do pagamento); `consent jsonb` (`modo`: `sem_aviso` ou `aviso`, `versao`, `texto`, `link`); `own_keys text[]` (chaves de telefone da própria loja); `window_days int` 90, de 7 a 180; `custom_funnels jsonb` ≤ 5; `created_at`, `updated_at` |
| `journey_visitors` (pk `id`) | `visitor_key` `^[0-9a-hjkmnp-tv-z]{26}$`; `code` gerada: `upper(left(visitor_key, 5))`; `person_id`, `person_at`; `device`; `consent`, `consent_at`, `consent_version`; `first_seen_at`, `last_seen_at`. Único `(tenant_id, visitor_key)`; índice `(tenant_id, code)` |
| `journey_visits` (pk `id`) | `visitor_id`; `visit_key` único por loja; `person_id`, `person_via`, `person_at`; `started_at`, `last_at`; `surface`; `landing_host`, `landing_path`, `referrer_host`; `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`; o que `classificarEntrada` leu: `channel`, `kind`, `campaign`, `adset`, `ad`, `ad_id`, `keyword`; `fbclid`, `gclid`, `gbraid`, `wbraid`, `ttclid`, `fbc`, `fbp`; `city`, `region`; `funnels text[]` ≤ 12, `pages text[]` ≤ 40, `products text[]` ≤ 40; `interested_at`, `contact_at`, `whatsapp_at`, `cart_at`, `checkout_at`; `consent`; `origin` (`etiqueta`, `servidor`, `retroativo`). Índices `(tenant_id, started_at desc)`, `(tenant_id, person_id, started_at)`, `(tenant_id, visitor_id, started_at)`, `(tenant_id, gclid)` e `(tenant_id, fbp)` parciais |
| `journey_events` (pk `id bigint`) | `visit_id`; `event_key` único por loja; `kind`; `at`; `host`, `path`, `label`, `product`, `value numeric(12,2)`; `received_at`. Índices `(tenant_id, at desc)`, `(tenant_id, visit_id)`, `(tenant_id, product, at)` parcial |
| `journey_people` (pk `id`) | `merged_into`; `lead_id`; `first_seen_at`, `created_at` |
| `journey_keys` (pk `tenant_id, kind, value`) | `person_id`; `shared boolean`; `source`; `first_seen_at`, `last_seen_at` |
| `journey_pages` (pk `tenant_id, host, path`) | `funnel`; `source` (`auto`, `manual`, `modelo`); `ignored`; `first_seen_at`, `last_seen_at`. Teto de 500 por loja |

`tenant_settings.journey_enabled boolean not null default false`, com o gatilho de guarda igual ao do chat.
`site_captures.source` passa a aceitar também `form` e `pagina`.

```
journey_ingest(p_tenant uuid, p_corpo jsonb)
  returns table (visit_id uuid, visitor_id uuid, person_id uuid)
  -- uma transação: visitante, visita, eventos (repetido não conta), listas da visita, *_at (o menor vale), páginas
journey_identify(p_tenant uuid, p_visitante text, p_visita text, p_chaves jsonb, p_via text, p_lead uuid, p_quando timestamptz)
  returns uuid            -- a pessoa que ficou
journey_merge(p_tenant uuid, p_fica uuid, p_sai uuid) returns uuid   -- usada pelo identify e pelo botão "Unir com outra pessoa"
journey_forget(p_tenant uuid, p_pessoa uuid) returns boolean
journey_clean(p_dias_evento int, p_dias_visita int, p_limite int) returns jsonb
```

**Regras do `journey_identify`** (é o que a revisão confere primeiro):
1. Trava consultiva por loja e chave, sempre na mesma ordem (sem impasse entre dois pedidos).
2. Chave que está em `own_keys` da loja é ignorada.
3. Achou uma pessoa: é ela. Nenhuma: cria. Mais de uma: **só junta se as chaves vieram juntas na mesma chamada** e
   nenhuma é `shared`; a mais antiga fica, as outras apontam `merged_into`, e chaves, visitas, visitantes e vendas
   mudam de dono. Junção que deixaria a pessoa com mais de cinco telefones ou cinco e-mails não acontece: a chave que
   ligou as duas vira `shared` e nunca mais junta ninguém.
4. `p_visitante` pode ser nulo (contato do Bling). Com visitante, vale **a última prova** (`p_quando` ≥ `person_at`): o
   visitante e a visita informada passam a ser dessa pessoa; as outras visitas dele **sem pessoa** viram dela por
   herança (`person_via` nulo); visita que já tem pessoa não muda. É o que separa duas clientes no mesmo celular e
   conserta o telefone digitado errado na primeira vez.
5. Repetir a mesma chamada não muda nada.

`journey_forget` apaga as chaves e a pessoa, troca a `visitor_key` por outra aleatória, limpa cliques de anúncio e
cidade das visitas, e tira pessoa, telefone e visitante das vendas (o valor e o crédito ficam, sem dono, com
`forgotten_at`). `journey_ingest` guarda no máximo 200 eventos por visita.

### Coletor (J3)

- `POST /api/p/j` — `text/plain`, até 8 KB. Ordem: robô fora (`isBotUserAgent`) → `lerPacote` → loja pela chave (cache
  5 min) → Jornada ligada → `Origin` autorizado → teto (60 por minuto por IP e loja, 3.000 por minuto por loja) →
  responde **204** → `after()`: classifica, cidade e estado pelos cabeçalhos da Vercel, `journey_ingest`. Recusa também é
  204, sem dica. Nunca grava IP nem user-agent.
- `POST /api/p/j/contato` — `{ v:1, k, g, s, c, p, t?, m?, n? }` (página, telefone, e-mail, nome). Mesma ordem, teto de 6
  por minuto por IP. Grava `site_captures` (`source = 'form'`) e chama `journey_identify`. Só para formulário que a loja
  ligou na tela Rastreamento.
- `GET /api/p/j/c/<chave>` — público, `Access-Control-Allow-Origin: *`, CDN 5 min:
  `{ ligado: boolean, aviso: null | { versao, texto, link }, forms: string[], checkout: string[] }`. Loja desligada: `{ "ligado": false }`.
- Fica em `/api/p/` de propósito: já é liberado no domínio do lojista (`customHostRoute`) e fora do middleware no host da
  Girumo. O teto mora no handler, como em `/api/p/track`.

**Stores** (`lib/stores/jornada-*.ts`, todas com `.eq("tenant_id", …)`):

```ts
// jornada-sites.ts
export async function lojaPelaChave(chave: string): Promise<SiteDaJornada | null>;  // gs_ ou gw_; null se desligada
export async function lerSite(tenantId: string): Promise<SiteDaJornada>;            // cria na primeira vez
export async function salvarSite(tenantId: string, muda: MudancaDoSite): Promise<SiteDaJornada>;
export async function origemAutorizadaNaLoja(site: SiteDaJornada, origin: string | null): Promise<boolean>;
// jornada-visitas.ts
export async function gravarPacote(tenantId: string, corpo: CorpoDaIngestao): Promise<VisitaGravada>;
export async function identificar(tenantId: string, i: Identificacao): Promise<string>;
export async function visitantePeloCodigo(tenantId: string, codigo: string, ate: Date): Promise<VisitanteAchado | null>;
export async function visitantePeloFbp(tenantId: string, fbp: string, em: Date): Promise<VisitanteAchado | null>;  // 24 h
export async function esquecer(tenantId: string, pessoaId: string): Promise<boolean>;
```

`visitantePeloCodigo`: nos 30 dias antes de `ate`, primeiro quem tocou no WhatsApp, depois o mais recente.

### Etiqueta (J4)

Fonte em `lib/jornada/medidor/`, empacotada por `scripts/build-chat-widget.mjs`: dentro de `public/chat/w.js` (teto
sobe de 6 para 11 KB com gzip) e sozinha em `public/j/t.js` (até 7 KB). A linha do `t.js`:
`<script async src="https://www.girumo.com.br/j/t.js" data-girumo="gs_…"></script>`.

- **Começa** lendo `GET /api/p/j/c/<chave>`. `ligado: false` → não faz mais nada. Até a resposta, os eventos esperam na
  memória; nada sai do navegador antes disso.
- **Chave** em `localStorage["girumo_g"]` e no cookie `_gj` (400 dias, `SameSite=Lax`, `Secure`, no domínio-pai quando o
  site autorizado permite). Visita nova: 30 minutos parada, ou URL com campanha diferente.
- **Página**: entrada e troca de endereço sem recarregar. **Clique**: link, botão e `[data-girumo-evento]`, com o texto
  até 60 caracteres (nunca valor de campo).
- **WhatsApp**: link `wa.me`, `api.whatsapp.com` ou `whatsapp://` ganha o código no texto na hora do toque
  (`comCodigo`), sem impedir o clique.
- **Yampi**: link de pagamento (`/r/<TOKEN>` nos hosts de `checkout`, ou token em maiúsculas em qualquer host) ganha
  `metadata[gj]=<chave do visitante>`; o que já existe na URL fica. Link `/r/<slug>` da Girumo é minúsculo e segue a
  regra da troca de domínio.
- **Produto e sacola**: `data-girumo-produto`, depois `data-sku`, depois `Product` do dado estruturado da página.
- **Vídeo**: 3 s, 50% e fim. **Formulário**: começou e enviou (sem conteúdo).
- **Troca de domínio**: link para outro domínio da loja ou da Girumo ganha `?gv=<visitante>.<minuto>`; quem recebe aceita
  por 2 minutos, guarda e tira da URL.
- **Envio**: `sendBeacon`, com `fetch` `keepalive` de reserva; a cada 5 s com fila, ao esconder a página e antes de sair.
- `window.Girumo = { visita(): string; consentimento(v: "pode" | "so_medir"): void; evento(nome: string, dados?): void }`.
- Nada lança para fora; `navigator.globalPrivacyControl` ligado vale como "só medir".

### Superfícies da Girumo (J5)

`lib/jornada/servidor.ts`: `visitaDoServidor(req, { tenantId, superficie, funil, caminho }) → { visitante, visita, cookies: string[], registrar(eventos): Promise<void> }`.
Lê `?gv=` ou o cookie; sem nenhum, cria. No host da Girumo o cookie é **por loja** (`_gj_<8 da chave da loja>`): a mesma
pessoa em duas lojas tem duas chaves, e uma loja nunca enxerga a outra. `registrar` roda em `after()`. Falhou qualquer
coisa: a página ou o redirecionamento seguem como hoje.

### Banco da venda (V1)

| Tabela | Colunas além de `tenant_id` |
|---|---|
| `journey_sales` (pk `id`) | `order_id`, `bling_order_id bigint`, `yampi_order_id text` (cada um único por loja quando existe; pelo menos um preenchido); `yampi_number`; `person_id`, `phone_key`; `status` (`aberta`, `paga`, `cancelada`); `sold_at`, `paid_at`; `value numeric(12,2)`; `first_purchase boolean`; `items jsonb`; `visitor_id` (achado por código ou metadata), `visitor_via`; `declared` (`instagram`, `google`, `grupo`, `indicacao`, `loja_fisica`, `outro`), `declared_by`, `declared_at`; `detail_pending boolean`; `credited_at`; `forgotten_at`; `updated_at` |
| `journey_sale_credits` (pk `sale_id, model`) | `model` (`ultimo`, `primeiro`); `via` (`visita`, `grupo`, `declarada`, `recompra`, `nenhuma`); `certainty`; `visit_id`; `kind`, `channel`, `campaign`, `adset`, `ad`, `ad_id`, `keyword`, `landing`, `funnel` |
| `journey_sources` (pk `tenant_id, source`) | `cursor text`; `last_ok_at`, `last_signal_at`, `last_error`; `state jsonb` |

`journey_sale_upsert(p_tenant uuid, p_venda jsonb) returns uuid` junta Yampi e Bling **na mesma linha**: primeiro pelo
número da loja no pedido do Bling (se a prova P6 confirmar o campo), senão pela mesma chave de telefone, mesmo valor e até 3 dias
de diferença, e só quando há **um** candidato. Valor e situação do Bling vencem os da Yampi.

**Quem manda no "paga".** `orders` é a lista de vendas que a Girumo já mostra: venda com `order_id` é `paga`, com o
valor e a data de `orders`. Loja com Bling conectado: pago na Yampi e ainda sem venda no Bling fica `aberta`. Loja sem
Bling: pago na Yampi é `paga`. Assim o Vendido da Jornada é igual ao de hoje por construção, e não por sorte.

```ts
// lib/jornada/credito.ts (V1) — puro; a única regra de crédito do produto
export type VisitaParaCredito = {
  id: string; em: Date; tipo: TipoDaEntrada; canal: string; via: ViaDaLigacao | null;
  campanha: string | null; conjunto: string | null; anuncio: string | null; anuncioId: string | null;
  palavra: string | null; pagina: string | null; funil: ChaveDoFunil | null;
};
export type VendaParaCredito = {
  em: Date; primeiraCompra: boolean; visitas: VisitaParaCredito[];
  entradaNoGrupo: { em: Date; grupo: string } | null;
  declarada: string | null; creditoDaPrimeira: Credito | null;
};
export type Credito = {
  via: "visita" | "grupo" | "declarada" | "recompra" | "nenhuma"; certeza: Certeza; visitaId: string | null;
  tipo: TipoDaEntrada | null; canal: string | null; campanha: string | null; conjunto: string | null;
  anuncio: string | null; anuncioId: string | null; palavra: string | null; pagina: string | null;
  funil: ChaveDoFunil | null;
};
export function creditos(v: VendaParaCredito, janelaDias: number): { ultimo: Credito; primeiro: Credito };
```

- **último**: a visita mais nova com `tipo` diferente de `direto`, do começo da janela até o fim do dia do pedido; só
  havendo direta, a direta mais nova; sem visita → grupo → declarada → recompra (herda `creditoDaPrimeira`) → nenhuma.
- **primeiro**: a visita mais antiga da pessoa que não seja direta; sem visita, a mesma escada.
- Recompra com visita nova dentro da janela credita a visita. `first_purchase` separa as duas nos filtros.

### Vendas (V2)

`GET /api/cron/jornada` a cada 5 min (mais 07:00 UTC para a faxina), no molde de `cron/yampi`: tarefas independentes, cada
uma com trava, cursor em `journey_sources` e prazo próprio; falha de uma não segura as outras.

1. `bling`: linhas de `bling_orders` com `updated_at` depois do cursor → pessoa pelo contato (telefone, e-mail) → venda.
2. `vendas`: `orders` sem Bling, por `created_at`; reconcilia 90 dias uma vez por dia (venda apagada some).
3. `yampi`: `yampi_events` por `received_at`. Carrinho → contato e sacola; pedido → venda, com o visitante de
   `metadata[gj]` (no aviso, `metadata.data[]` com `{ key, value }`). Sem `gj`, o `utm_*` do aviso e os campos `pagina`,
   `src` e `gclid` do `metadata`, quando existem, viram uma visita `retroativo`. **A Girumo guarda esses avisos só 30
   dias:** o cursor nunca pode ficar parado tanto tempo.
4. `detalhe`: venda com `detail_pending` → `GET /pedidos/vendas/{id}` do Bling: itens, número da loja e observação;
   `codigosNoTexto(observação)` → `visitantePeloCodigo`. A observação **não é guardada**.
5. `credito`: vendas novas ou mudadas, e as dos últimos 7 dias uma vez por dia (contato que chegou depois).
6. `faxina`: `journey_clean(90, 400, …)`.

`reprocessar(tenantId, dias)`: cria visita `retroativo` para cada `site_captures`, `lp_captures` e sessão de chat com
origem, e refaz as vendas. Roda pelo admin, uma vez por loja, e pode repetir.

### Relatório (T1)

Só `service_role`; período em dia de São Paulo, validado por `lib/resultados/periodo-anuncios.ts`.

```
journey_report(p_tenant uuid, p_de date, p_ate date, p_funil text, p_credito text, p_compras text) returns jsonb
journey_breakdown(p_tenant uuid, p_de date, p_ate date, p_por text, p_funil text, p_credito text, p_compras text) returns jsonb
journey_people_page(p_tenant uuid, p_de date, p_ate date, p_filtro text, p_busca text, p_depois text, p_limite int) returns jsonb
journey_person(p_tenant uuid, p_pessoa uuid) returns jsonb
journey_spend(p_tenant uuid, p_de date, p_ate date)
  returns table (platform text, campaign text, adset text, ad text, cost numeric)
  -- a única fonte de gasto dos relatórios: na entrega 1 lê `ad_spend` por dia; o G1 troca só o corpo dela
```

```ts
export type RelatorioDaJornada = {
  vendido: number; pagos: number; abertos: number;
  anterior: { vendido: number; pagos: number };
  certeza: { confirmada: number; telefone: number; declarada: number; nenhuma: number };   // em R$
  faixas: { nome: string; pessoas: number }[];             // cumulativas: cada uma ≥ a seguinte
  fora: { pedidos: number; valor: number };                // compraram sem visita medida
  tipos: { tipo: TipoDaEntrada | "sem"; valor: number; pedidos: number }[];   // somam o vendido
  dias: { dia: string; tipo: TipoDaEntrada | "sem"; valor: number }[];
};
export type LinhaDoCorte = {
  chave: string; nome: string; detalhe: string | null; tipo: TipoDaEntrada | "sem" | null; estimado: boolean;
  visitas: number; contatos: number; pedidos: number; vendido: number;
  gasto: number | null; retorno: number | null;           // null para quem não tem `ads:manage`
};
```

- `faixas[0]` = pessoas com visita no funil; quem pagou conta em todas as faixas de cima.
- `tipos` e o corte `origem` são exclusivos e somam o vendido. `pagina` e `produto` não são: a mesma venda aparece em
  cada um por onde passou.
- Rotas: `GET /api/jornada/relatorio`, `/cortes`, `/pessoas`, `/pessoas/[id]`, `/planilha`; `POST /pessoas/[id]/esquecer`;
  `GET /api/jornada/fontes`; `GET`/`PATCH /api/jornada/paginas` e `/ajustes`; `GET /api/jornada/codigo/[codigo]`;
  `POST /api/vendas/[id]/origem`. A loja sai sempre da sessão. As duas últimas entram também no acesso da vendedora
  (`ROTAS.vendas` em `lib/auth/modulos.ts`), sem telefone e sem gasto na resposta.

## Global Constraints

- TypeScript estrito, `@/`, kebab-case em arquivo, português nos nomes de domínio como no chat e na bio.
- **Nunca** dado pessoal em log, URL, evento ou mensagem de erro. Telefone e e-mail só em `site_captures`, `leads` e
  contatos do Bling, onde já estão; na Jornada só a chave.
- Toda store com `.eq("tenant_id", …)`. Id vindo do navegador nunca é confiado sem conferir a loja.
- O caminho vivo não espera a Jornada: tudo dela em `after()` ou no cron, com `try/catch` e log sem dado pessoal.
- **Loja com `journey_enabled = false` não muda em nada**: mesma tela, mesma resposta, mesmo peso de página.
- Dado de teste inventado: "Loja Exemplo", `loja-exemplo.com.br`, `+5511900000000`. Nada da loja-piloto.
- Texto de tela em português simples, sem termo de marketing ("retorno", não "ROAS"; "visitas", não "sessões").
- Host público só `www`, por `getPublicSiteUrl()`. Ler `apps/web/node_modules/next/dist/docs/` antes de mexer em route
  handler, middleware ou `next.config`.
- Rota nova: `apps/web/system/API_CONTRACTS.md`; passagem de bastão em `apps/web/system/NEXT.md`.
- Migração idempotente, linha no fim de `deploy/supabase/apply-order.txt`, baseline no mesmo PR, e um
  `infra/tests/jornada-*-check.sql` com o que o `drift` não vê (RLS, policy, ACL, CHECK, índice, corpo de função).
- Nenhuma mensagem de WhatsApp sai pela Jornada.
- **Gate local** antes de cada push: `npm test` · `npm run engine:test` · `npm --workspace apps/web exec tsc -- --noEmit`
  com `tsconfig.json` e com `tsconfig.e2e.json` · `lint` · `build` · `chat:check` quando tocar na etiqueta.

## Review Focus

1. **Outra loja:** um visitante, uma pessoa ou uma venda atravessa `tenant_id` em algum join? Teste com duas lojas e o
   mesmo telefone, o mesmo código e o mesmo `fbp`.
2. **Junção errada:** dois clientes no celular da loja; telefone da loja no cadastro; e-mail genérico. Ninguém se junta.
3. **Venda em dobro:** Yampi antes do Bling, Bling antes da Yampi, os dois com valor igual no mesmo dia para a mesma
   pessoa (dois pedidos de verdade).
4. **Caminho vivo:** com a RPC lenta ou fora do ar, `/r/`, bio, chat e cadastro respondem igual e no mesmo tempo.
5. **Etiqueta em site alheio:** site com `Object.prototype` mexido, sem `localStorage`, com CSP, com outro script
   segurando o clique. Nenhum erro no console do cliente.
6. **Número que não bate:** soma das faixas, dos tipos e do corte por origem contra o vendido. Teste de propriedade.
7. **Fuso:** venda às 23h de São Paulo entra no dia certo.
8. **Forja:** pacote com chave de outra loja, `Origin` trocado, evento velho, lista gigante, texto com HTML.
9. **Consentimento:** "só medir" nunca vira público nem conversão com dado da pessoa, nem quando a venda chega pelo Bling.

## Fechamento de cada PR

1. Tarefas com teste que falha antes do código; push depois de cada uma.
2. Revisão do diff por um revisor novo com a ficha, o contrato e o "Review Focus"; nos marcados `Seg`, revisão de
   segurança (RLS, privilégio, `security definer`, isolamento, dado pessoal, injeção).
3. PR em draft, CI, cinco checks verdes, sair do draft, squash. Migração que apaga dado: perguntar antes.
4. Card no quadro no mesmo passo:
   `select public.move_card('jornada', '<status>', '<motivo>', 'PR #N');` — `no_ar_verificado` só com prova da hora.
5. PR com tela: foto em 390, 768 e 1280 px no corpo do PR, comparada com o quadro do mockup.
6. Relatório para a sessão coordenadora: o que entrou, desvios, pendências, o que aprendeu de durável e o consumo.

## Decisões em aberto para o Igor

1. **Ordem:** a recomendação é tocar as entregas 1 e 2 juntas e parar para olhar. Trocar a ordem não muda contrato.
2. **WhatsApp oficial no número do atendimento:** depende da prova P1 e do "sim" da loja.
3. **Ideias da entrega 4:** X1 (resumo de segunda) e X2 (avisos de prejuízo) recomendadas primeiro.
4. **Venda de quem nunca abriu o site** (só existe no Bling): hoje a Girumo já avisa a Meta. A recomendação é manter até
   o jurídico da loja dizer outra coisa, com um interruptor dela. Quem respondeu "só medir" não sai em caso nenhum.
5. **Preço:** decidir depois de 30 dias na piloto (spec, "O que depende do Igor").

# Jornada — entrega 2: modelos de página, produtos e loja (20 PRs)

> Índice: `2026-12-23-jornada-00-indice.md` (regras gerais, revisão, fechamento). Aqui estão o **contrato dos modelos** e
> uma ficha por PR. Corre em paralelo com a entrega 1. Card do quadro: `modelos-da-loja`.

**Aceite da entrega** (na loja-piloto):
1. Cada modelo, com o conteúdo da página original, tem menos de **0,5% de pontos diferentes** em 360, 390, 768 e
   1280 px, e cada mancha diferente está explicada.
2. O Igor troca texto, foto e cor de uma página pelo celular e publica em menos de 5 minutos, sem ajuda.
3. Uma compra de verdade sai de uma página-modelo e aparece no cone com a origem certa.

## Contrato dos modelos

### Um modelo — `src/lib/modelos/tipos.ts` (M2)

```ts
export const MODELOS = [
  "grupo-vip", "atendimento", "loja", "produto", "oferta", "catalogo", "quiz", "inicio", "blog", "artigo",
] as const;
export type IdDoModelo = (typeof MODELOS)[number];

type Base = { id: string; nome: string; ajuda?: string; opcional?: true };
export type Campo =
  | (Base & { tipo: "texto"; max: number; linhas?: number; promessa?: true })   // promessa: pede confirmação
  | (Base & { tipo: "foto"; proporcao: readonly [number, number]; minimo: readonly [number, number] })
  | (Base & { tipo: "video" })                       // link do YouTube, do Vimeo ou de um .mp4/.webm já hospedado
  | (Base & { tipo: "link" })                        // página da loja, grupo, WhatsApp, produto ou https
  | (Base & { tipo: "liga" })
  | (Base & { tipo: "escolha"; opcoes: readonly { valor: string; nome: string }[] })
  | (Base & { tipo: "produtos"; min: number; max: number })
  | (Base & { tipo: "chat" })                        // um chat do site da própria loja
  | (Base & { tipo: "campanha" })                    // a campanha cujo link leva ao grupo
  | (Base & { tipo: "rico"; max: number })           // M17: lista de blocos, nunca HTML
  | (Base & { tipo: "lista"; min: number; max: number; item: readonly Campo[] });

export type Parte = { id: string; nome: string; podeEsconder?: true; campos: readonly Campo[] };

export type Modelo = {
  id: IdDoModelo; versao: number; nome: string; descricao: string; funil: FunilPronto;
  filhos?: "produto" | "categoria";                  // uma linha atende `<caminho>/<slug>` de cada um
  partes: readonly Parte[];
  exemplo: Conteudo;                                 // o texto de exemplo; foto é `{ exemplo: "<arquivo>" }`
  css: string;                                       // igual ao original; nenhum style= no HTML
  corpo(c: ContextoDaPagina): string;                // HTML por concatenação, tudo por `escapeHtml`
  script: string | null;                             // um arquivo pequeno por modelo, com nonce
  dadosDaBusca?(c: ContextoDaPagina): object[];      // JSON-LD
};
/** Plano, por id de campo: `{ titulo: "…", beneficios: [{ texto: "…" }], foto_capa: { midia, foco, alt } }`. */
export type Conteudo = Record<string, ValorDeCampo>;

export type Marca = {
  nome: string; logo: string | null; cores: Record<"principal" | "destaque" | "fundo" | "texto", string>;
  cnpj: string | null; endereco: string | null; whatsapp: string | null; instagram: string | null;
  politicas: { nome: string; url: string }[];
};
/** O que o navegador pode ver de um produto. **Não existe custo aqui**, e é de propósito. */
export type ProdutoNaPagina = {
  sku: string; produto: string; nome: string; slug: string; preco: number; precoPromocional: number | null;
  temEstoque: boolean; fotos: { url: string; alt: string }[]; categoria: string | null; vitrine: Vitrine;
};
/** O que a loja escreve por produto (`store_products.showcase`). O preço nunca está aqui. */
export type Vitrine = {
  resumo: string | null; selo: string | null; ordem: number | null; visivel: boolean;
  noKit: string[]; idades: string | null; video: string | null;
};
export type ContextoDaPagina = {
  modo: "publica" | "previa"; conteudo: Conteudo; marca: Marca; escondidas: readonly string[];
  produtos: readonly ProdutoNaPagina[]; filho: string | null;      // o slug do produto ou da categoria
  endereco(caminho: string): string;                 // o prefixo certo em cada endereço (tabela "Endereço")
  foto(campo: string): { src: string; alt: string; foco: string } | null;
};
export type DadosDaPagina = {
  modelo: Modelo; contexto: ContextoDaPagina; busca: Busca;
  medidor: { chave: string } | null;                 // a linha do `t.js`; null com a Jornada desligada
  rastreio: { pixel: string | null; ga4: string | null };
};
export type Busca = { titulo: string; descricao: string; imagem: string | null; indexar: boolean; canonica: string | null };

export function esquemaDoModelo(m: Modelo): z.ZodType<Conteudo>;     // sai de `partes`: formulário e validação nunca divergem
export function pendencias(m: Modelo, c: Conteudo, confirmadas: readonly string[]): Pendencia[];  // o que trava publicar
export function renderPagina(d: DadosDaPagina, o: { modo: "publica" | "previa"; nonce: string | null }): string;
```

- **A mesma função** desenha a página pública e a prévia do editor, como em `lib/bio/render`. Cada parte sai com
  `data-parte="<id>"`: é o que liga o clique na prévia ao campo.
- `corpo` recebe a **marca** de `site_settings`, uma vez só para todas as páginas. No texto, `{loja}` vira o nome.
- Mudar um modelo publicado: campo novo é opcional; tirar ou renomear campo pede `versao` nova e uma função de
  passagem, com teste do conteúdo antigo.
- Modelo não tem cor escrita no HTML: as cores do original viram variáveis no topo do CSS, com o valor original como
  padrão. A loja troca a cor da marca; o contraste mínimo é garantido por `garante` (`lib/bio/cores.ts`).
- **Fonte** do original fica hospedada aqui (`/fonts/…`), nunca num servidor de fora: a CSP só aceita a própria origem, e
  fonte de terceiro entrega o IP da visita. Conferir a licença antes.
- **Vídeo é link** (`lerVideo`, de `lib/bio/video.ts`): YouTube, Vimeo ou um arquivo `.mp4`/`.webm` já hospedado pela
  loja. A Girumo não recebe envio de vídeo.
- **Peso:** HTML, CSS e script de um modelo não passam do que a página original manda.

### Banco

| Tabela | Colunas além de `tenant_id` |
|---|---|
| `site_settings` (pk `tenant_id`) | `slug` único; `brand jsonb` (`Marca`); `menu jsonb` ≤ 8 itens; `tracking jsonb` (`pixel`, `ga4`: só o id público, nunca token); `created_at`, `updated_at` |
| `site_pages` (pk `id`) | `path` único por loja (`^/[a-z0-9]+(-[a-z0-9]+)*(/…)*$` ou `/`, até 120); `name`; `model`, `model_version`; `draft jsonb`; `published jsonb`, `published_version int`, `published_at`; `status` (`rascunho`, `no_ar`, `pausada`); `hidden text[]` (partes escondidas); `confirmed text[]` (promessas confirmadas); `seo jsonb` (`titulo`, `descricao`, `imagem`, `indexar`); `rev int`; datas |
| `site_page_versions` (pk `page_id, version`) | `content jsonb` (com as partes escondidas); `model_version`; `published_by`, `published_at`. Ficam as 20 últimas |
| `site_redirects` (pk `tenant_id, from_path`) | `to_path`; `created_at`. Teto de 500 por loja. Usada quando um slug muda (M11) e na troca do site antigo (M14b) |
| `store_products` (M7, pk `tenant_id, sku_id`) | `product_id`; `name`, `slug`; `category`; `price`, `promo_price`, `cost`; `stock`; `weight`, `height`, `width`, `length`; `images jsonb`; `checkout_host`, `checkout_token`; `active`; `showcase jsonb` (`Vitrine`); `synced_at` |

- `site_captures` ganha `tags text[]`, até 12 etiquetas de 40 caracteres (as respostas do quiz, M16).
- `tenant_settings.site_enabled` com gatilho de guarda.
- `site_publish(p_tenant, p_page, p_rev, p_por) returns int` publica numa transação e recusa `rev` velho (`versao`), como
  `chat_publicar`.
- **`store_products` não tem policy para `authenticated`:** a tabela guarda o custo. Só o servidor lê.
- RLS, FKs compostas e privilégios seguem a regra do índice ("Banco do rastro").

### Endereço

| Onde | Endereço | Observação |
|---|---|---|
| Girumo | `www.girumo.com.br/s/<loja>/<caminho>` | sempre `noindex` |
| Domínio de links da loja | `links.loja.com.br/s/<caminho>` | `/<slug>` continua sendo link de campanha, sem mudar nada |
| Domínio principal (M14b) | `loja.com.br/<caminho>` | página primeiro; não achou, link de campanha |

- Rota interna única: `src/app/s/[...caminho]/route.ts`, com `/s/_dominio/…` para os dois últimos.
- O que a página chama fica em `/api/p/site/*`, que já é liberado no domínio da loja.
- A rota procura nesta ordem: a página do caminho inteiro; a página do caminho de cima, se o modelo tem `filhos`
  (`/produto/<slug>`, `/catalogo/<categoria>`); `site_redirects`; 404 com a cara da loja.
- Reservados, que nenhuma página pode usar: `/api`, `/s`, `/r`, `/c`, `/p`, `/j`, `/bio`, `/chat`, `/rastreio`, `/painel`,
  `/login`, `/fonts`.

### Foto e texto de exemplo

- O **texto** de exemplo é o da página original, com nome, endereço, CNPJ, telefone, número e promessa trocados por
  `{loja}` ou por frase neutra. Fica no editor e pode ser publicado; campo `promessa` pede "é verdade na minha loja".
- A **foto** de exemplo é neutra (peça de roupa, sem rosto, com licença de uso), nas mesmas medidas do original, com a
  etiqueta "exemplo". Página com foto de exemplo não publica.
- **Foto, nome ou número da loja-piloto não entra no repositório**, nem em teste, nem em print de PR: o repo é público.
  O conteúdo original usado na comparação é lido na hora, da página no ar, para uma pasta fora do repositório.

### Comparador — `infra/scripts/comparar-modelo.mjs` (M3)

`node infra/scripts/comparar-modelo.mjs --modelo grupo-vip --original <url> --conteudo <arquivo fora do repo>`: abre os
dois no Chromium, congela animação, carrega fonte e imagem, fotografa a página inteira nas quatro larguras, compara
ponto a ponto e grava as três imagens (original, modelo, diferença) fora do repo. O modelo é desenhado direto por
`renderPagina`, sem banco. Saída: a tabela com a porcentagem por largura, que vai no corpo do PR. O original fica no ar
durante a série; a sessão coordenadora passa o endereço no prompt.

---

## M1 — Banco do site

As quatro primeiras tabelas, `site_captures.tags`, `site_publish`, a liberação `site_enabled`, as stores
`site-ajustes.ts` e `site-paginas.ts` e o interruptor do admin. Molde: a migração do chat do site.

**Provar:** RLS, ACL e EXECUTE; caminho repetido na mesma loja recusado e livre em outra; publicar com `rev` velho não
grava; a 21ª versão apaga a primeira; endereço reservado recusado, e `/r-de-roupa` aceito; loja B não lê página da A;
redirecionamento de um caminho para ele mesmo, em círculo ou para fora da loja é recusado; o 501º é recusado; etiqueta
com 41 caracteres é recusada.

## M2 — Motor e rota pública

`lib/modelos/{tipos,campos,render,marca,partes}.ts`, a rota `/s/[...caminho]`, a superfície `site` em
`lib/security/csp.ts`, o cache em dois passos no molde de `lib/bio/cache.ts` (tags por loja e por página) e a linha do
`t.js` na página, como o índice descreve em "Etiqueta (J4)".

**CSP `site`:**

| Diretiva | Valor |
|---|---|
| `default-src`, `object-src`, `base-uri`, `frame-ancestors` | `'none'` |
| `script-src` | nonce e `'strict-dynamic'`, com os mesmos caminhos de Meta e Google da bio |
| `style-src` | nonce |
| `img-src` | `'self' data: https:` (a foto do produto mora na Yampi) |
| `media-src` | `https:` |
| `font-src` | `'self'` |
| `connect-src` | a própria origem, o host público da Girumo e os hosts fixos de Meta e Google |
| `frame-src` | o host público da Girumo (chat), YouTube sem cookie e Vimeo |
| `form-action` | `'self'` |

**Armadilha conhecida, seis registros.** Rota pública nova que não entra em todos nasce presa no login, com duas CSP ou no
host errado: `surfaceForPath` (`csp.ts`), `matcher` (`middleware.ts`), a exceção de `headers()` (`next.config.ts`),
`customHostRoute` (`host.ts`, com `host.test.ts`), `robots.ts` e `domain-redirects.ts`. Um teste para cada.

**Provar:** conteúdo com HTML, aspas e `javascript:` sai como texto; nenhum `style=` e nenhum `on…=` no HTML; página
pausada, loja desligada e loja de outro domínio dão 404 seco; publicar troca a página na hora; a página abre sem
JavaScript; link interno leva o prefixo certo nos três endereços; o domínio de links continua com a bio na raiz e o link
de campanha em `/<slug>`; **uma** CSP só na resposta, conferida no preview da Vercel, e não só em `next start`.

## M3 — Modelo Grupo VIP, o cadastro da página e o comparador

O menor modelo primeiro, para provar o caminho inteiro. **Partes:** faixa do topo; chamada (título, destaque, texto);
benefícios (1 a 4); fotos; formulário (WhatsApp e botão); como funciona; rodapé.

**O cadastro** — `POST /api/p/site/cadastro`, usado também pelo quiz:
1. valida o telefone no servidor e grava `site_captures` (`source = 'pagina'`), com o `event_id` que a página gerou
   (repetir não duplica) e a origem de `origemParaCadastro`; com a Jornada desligada, a origem é a da URL da página;
2. identifica a pessoa na Jornada, via `formulario`;
3. manda o Lead, no navegador e no servidor, com o mesmo id, para o pixel da campanha escolhida (se a página carrega outro
   pixel, o da loja, o Lead vai só para o da campanha);
4. devolve o link do grupo dessa campanha com `?cid=<cadastro>`.

**Um Lead por cadastro.** O `/r/` manda um Lead próprio a cada clique, com id novo: aqui viraria dois. Com `cid` de um
cadastro da porta `pagina`, da mesma loja, o `/r/` conta o clique e o grupo e **não** manda evento para a Meta. A
conferência do `cid`, que hoje roda depois da resposta, passa a correr junto com a leitura da campanha, só quando o link
traz `cid`: o tempo dos links de anúncio, que não trazem, não muda.

**Provar:** comparação abaixo de 0,5%; erro de telefone do original (mensagem e foco); duplo toque não cadastra duas
vezes; grupo cheio segue a regra do rodízio que já existe; `cid` de outra porta ou de outra loja não cala o Lead do `/r/`;
o relatório de hoje não perde o anúncio (o mesmo teste do J3).

**Sem JavaScript** o formulário ainda envia, e a resposta é uma página curta com o botão do grupo. Não é
redirecionamento: a `form-action` da CSP vale também para onde o envio redireciona, e o navegador barraria o WhatsApp.

## M4 — Galeria e editor

Em Páginas: a galeria (quadro `Modelos`) e o editor (quadro `Editor`) em `/painel/pages/site/[id]`. O formulário nasce de
`partes`; a prévia é a mesma função da página pública, em iframe sem script, com 300 ms de espera (molde:
`components/painel/link-da-bio/previa.tsx`). Salvar sozinho com `rev`; conflito mostra "outra pessoa salvou antes". As
páginas antigas (v3) continuam na mesma lista, editáveis.

**Clicar numa parte da prévia abre o campo dela.** O iframe fica com `sandbox="allow-same-origin"`, sem `allow-scripts`, na
altura inteira do conteúdo, e quem rola é a caixa de fora. O clique cai numa camada por cima, e
`contentDocument.elementFromPoint(…)` acha a `data-parte`. Ouvinte posto de fora direto no documento da prévia não
dispara no Safari quando falta `allow-scripts`; por isso a camada.

**Provar:** todo tipo de campo; limite de tamanho com contador; desfazer a última mudança; celular em 390 px (campo e
prévia em abas); teclado e leitor de tela (a lista de partes faz o mesmo que o clique); sair com mudança não salva avisa;
conteúdo inválido vindo da API não quebra a tela; nenhum script da página roda dentro da prévia.

## M5a — Fotos, vídeo e dados da loja

Envio e corte de foto pela biblioteca que já existe (`campo-de-foto.tsx`, `lp-media`), com texto alternativo obrigatório;
vídeo por link, com a capa; e a tela "Dados da loja": nome, logo, cores, CNPJ, endereço, WhatsApp, Instagram, políticas,
pixel e GA4, preenchidos uma vez para todas as páginas (pixel e GA4 já sugeridos com os do link da bio).

**Provar:** foto menor que o mínimo avisa antes de cortar; mudar a marca muda todas as páginas na hora; cor sem contraste
é ajustada e a tela diz; link de vídeo que não é dos aceitos explica quais são; CNPJ com dígito errado avisa.

## M5b — Publicar

Publicar, pausar, versões e voltar para uma versão; endereço da página; título, descrição e imagem da busca e do
WhatsApp. **Publicar grava o endereço da página em `journey_pages`** com `source = 'modelo'` e o funil do modelo, em cada
host ativo da loja; funil corrigido pela loja (`manual`) nunca é trocado.

**Provar:** a lista do que falta para publicar aponta o campo; foto de exemplo trava; promessa sem confirmação trava;
voltar versão cria versão nova; mudar o endereço de uma página no ar cria o redirecionamento; loja com a Jornada desligada
publica igual.

## M6 — Modelo Atendimento (WhatsApp 1 a 1)

**Partes:** chamada com vídeo ou foto; produtos em três faixas (nome, resumo, foto); como funciona (3 a 5 passos); vídeos
da loja com visor; prova (prints ou fotos com legenda); a loja (vídeo, endereço, mapa em link); perguntas (3 a 10);
atendimento com o chat **encaixado**; rodapé.

**O chat dentro da página.** O domínio da loja onde a página está no ar entra sozinho nos sites autorizados daquele chat.
O host da Girumo é diferente: hoje ele é recusado de propósito (`normalizarDominio`, em `lib/chat/dominios.ts`), porque é
o mesmo para todas as lojas. Passa a valer **só** para o chat que uma página `no_ar` da **mesma loja** usa, conferido no
servidor (`abrir`, em `lib/chat/api-publica.ts`, e o `frame-ancestors` da conversa). Não vira item da lista da loja.

**Provar:** o chat abre encaixado nas quatro larguras; chat de outra loja, chat fora de página publicada e página pausada
são recusados no host da Girumo; sem chat, o bloco vira botão de WhatsApp com o código; vídeo só carrega no toque;
carrossel com dedo, teclado e leitor de tela.

## M7 — Produtos da Yampi

`store_products`, a leitura do catálogo com a conexão que já existe (`yampiGet`) e a atualização: cron de hora em hora,
botão "Atualizar agora" e aviso de pedido (baixa de estoque).

**Primeira tarefa: o que falta da prova P7.** O aviso de pedido já traz, por item, o SKU, o token e o link de compra, preço,
promoção, estoque, peso e medidas. Falta ver no catálogo: a foto e o host dela, a categoria e a paginação com `include`.

**Provar:** paginação inteira; produto apagado na Yampi some da vitrine e não quebra página publicada; preço
promocional; variação sem estoque; credencial vencida mostra o aviso que já existe e não apaga produto; duas
atualizações ao mesmo tempo não se atropelam; `showcase` da loja sobrevive à atualização; o cron novo está na lista
exata de `request-access-policy.ts`.

**Segurança:** `cost` é segredo da loja. A leitura que serve página, sacola e prévia escolhe as colunas pelo nome e
devolve `ProdutoNaPagina`, que não tem custo; um teste procura o valor do custo no HTML, no JSON-LD e nas respostas de
`/api/p/site/*`. A tabela não tem policy para `authenticated`.

## M8 — Tela Produtos

Quadro `Produtos`: lista com foto, preço, estoque e selo "vem da Yampi" no que não se edita; texto de vitrine, selo,
ordem e visível no que se edita; onde o produto aparece; visto e vendido no período (dados da Jornada, quando ligada).
O host das fotos da Yampi (achado no M7) entra no `img-src` do painel: sem ele a foto não aparece nem aqui nem na prévia,
que herda a CSP do painel.

**Provar:** nada de preço editável, nem pela API; ordenar com teclado; loja sem Yampi vê como conectar; quem não é dono
nem administrador não vê custo, também pela API.

## M9a — Sacola e pagamento

`lib/modelos/sacola/*` (navegador) e `/api/p/site/sacola`. A sacola mora no navegador (SKU e quantidade), com o nome
separado por loja no host da Girumo (`girumo_sacola_<loja>`); o servidor devolve preço e estoque **da tabela**, nunca do
navegador; o botão monta o link de pagamento da Yampi com os itens (`TOKEN:2,TOKEN:1`), `metadata[pagina]` e
`metadata[gj]`.

**Provar:** preço adulterado no navegador não muda nada; item sem estoque avisa e sai; a sacola de uma loja não aparece na
outra no host da Girumo; `sacola` e `checkout` chegam na visita; fechar e abrir a página mantém os itens; produto que
saiu do catálogo some da sacola com aviso; gaveta com foco preso e fechar no teclado.

**Segurança:** a credencial da loja e o custo do produto nunca chegam ao navegador; o link de pagamento só usa
`checkout_host` e `checkout_token` da tabela; mensagem de erro sem detalhe do provedor.

## M9b — Frete antes de pagar

`POST /api/p/site/frete`: CEP e itens → opções com preço e prazo. **Primeira tarefa: prova P10** (arquivo da fase 0).

- **Pela Yampi**, com a conexão que a loja já tem: `POST /v2/{alias}/logistics/shipping-costs` devolve o mesmo frete do
  pagamento. Ela pede o `order_id` de um pedido que exista na loja; a prova diz se aceita um pedido antigo com outro CEP
  e outros itens. O limite é de 60 consultas por minuto: guardar a resposta por CEP e itens, por 30 minutos.
- **Reserva:** Melhor Envio, com peso e medidas do catálogo. Pede a permissão `shipping-calculate`, que a conexão de hoje
  não tem (a loja reconecta).
- **Sem nenhum dos dois:** "o frete aparece no pagamento".

**Provar:** CEP inválido; teto por IP e por loja (é uma porta pública que gasta o limite da loja); provedor lento ou fora
cai no texto, sem travar a compra; `frete` chega na visita, sem o CEP em lugar nenhum.

## M10 — Modelo Loja com sacola

**Partes:** cabeçalho com menu; três destaques giratórios; prateleira principal; categorias em bolhas; até quatro
prateleiras; prova; a loja; perguntas; rodapé; a gaveta da sacola (M9a) com o frete (M9b).

**Provar:** comparação; menu, giro, prateleira com arrasto, gaveta e foco preso dentro dela; 40 produtos sem perder
desempenho (a foto principal aparece em até 2,5 s em 4G no celular médio); produto escondido ou sem estoque.

## M11 — Modelo Página do produto

**Uma linha em `site_pages` serve todos os produtos** (`filhos: "produto"`): a loja escreve uma vez o que é comum, e cada
produto visível abre em `/produto/<slug>`. O que é de cada um (resumo, o que vem no kit, idades, vídeo) mora na `Vitrine`,
que a tela Produtos edita.

**Partes:** galeria com vídeo; nome, preço e estoque (Yampi); o que vem no kit; idades e tamanhos; frete; prova;
perguntas; produtos parecidos; barra de compra fixa no celular.

**Provar:** comparação; dado estruturado `Product` com preço e disponibilidade da tabela; produto que saiu do catálogo
mostra "acabou" e sugere parecidos, sem 404 seco; slug que muda grava em `site_redirects`, e o endereço velho leva ao
novo, sem corrente de dois saltos; `/produto` sozinho leva à loja.

## M12 — Modelo Oferta com checkout

**Partes:** chamada com prova; dois a quatro produtos em fichas comparáveis; onde fica a loja; prova da semana; três
cartões de dúvida antes do Pix; passo a passo do botão até a entrega; nome que aparece no Pix; perguntas; fecho.

**Provar:** comparação; quantidade por ficha; compra direta (sem sacola) e com sacola; preço do conjunto calculado do
preço da Yampi, nunca digitado.

## M13 — Modelo Catálogo

**Partes:** chamada; grade por categoria com filtro; ficha com "chamar no WhatsApp" (mensagem com o produto e o código);
como funciona; a loja; rodapé. Uma página geral e uma por categoria (`filhos: "categoria"`).

**Provar:** comparação; filtro na URL; imagem só quando chega perto da tela; categoria vazia some; o toque registra
`produto` e `whatsapp` com o SKU. O botão é um link de WhatsApp de verdade, e não um envio de formulário: é o que deixa a
etiqueta pôr o código.

## M14a — Domínio principal: banco, raiz e DNS

- `custom_domains` ganha `purpose` (`links` ou `site`, padrão `links`) e `alias_hostname` (o par com ou sem `www`);
  `unique (tenant_id)` vira `unique (tenant_id, purpose)`. Não apaga dado.
- Domínio raiz (`loja.com.br`), hoje recusado, passa a valer para `site`: registro A com o IP que a Vercel recomenda para
  aquele domínio (`recommendedIPv4`), CNAME para o `www`, e o par cadastrado lá com redirecionamento 308. Nada disso fica
  escrito no código: sai da resposta da Vercel.
- O passo a passo de DNS diz, antes de tudo, o que **não** mexer: MX, SPF e os servidores de nome. O e-mail da loja não
  pode cair.

**Armadilha.** As funções de `lib/stores/custom-domains.ts` partem de "um domínio por loja": `getCustomDomain`,
`saveVerification` e `deleteCustomDomain` filtram só pela loja. Com dois, a verificação de um mexeria no outro, e
"remover" apagaria os dois. Todas ganham `purpose`, e quem chama hoje (`/api/dominio`, `/api/dominio/verificar`,
cadastro do site, link da bio, Instagram, rastreio e chat) passa a pedir `links`.

**Provar:** cada chamador de hoje com os dois domínios cadastrados; remover um não toca no outro; domínio ativo numa loja
não entra em outra; loja B não vê o da A; a tela diz qual registro falta, com o valor.

## M14b — Domínio principal: rotas, mapa e endereços antigos

**Uma rota decide.** No domínio de lojista, o middleware não tem banco e não sabe se aquele host é `links` ou `site`. Ele
passa a mandar para **uma** rota interna o que hoje divide sozinho (a raiz, `/<slug>`) e os caminhos novos, com o nonce e
**sem** CSP na resposta. A rota acha a loja e o uso pelo host e escolhe:
- domínio de links: como hoje (bio na raiz, link de campanha em `/<slug>`), byte a byte;
- domínio principal: página do site → link de campanha → `site_redirects` → 404 com a cara da loja.

A CSP sai da rota, uma só, conforme o que ela serviu.

**Também aqui:** `robots.txt` e `sitemap.xml` por host (caminho com ponto não passa pelo middleware e hoje cairia no da
Girumo); título, descrição e canônica por página; importar uma lista de endereços antigos → `site_redirects` (301); ao
ativar o domínio, regravar em `journey_pages` as páginas publicadas, com o host novo.

**Cabeçalhos.** A regra estática do `next.config.ts` pega os hosts de lojista e soma uma segunda CSP e um HSTS com
`includeSubDomains`. No domínio principal, esse HSTS obrigaria HTTPS em **todos** os subdomínios da loja, inclusive os que
não são nossos. Host de lojista sai dessa regra: HSTS sem `includeSubDomains`, e CSP só da rota.

**Provar, num deploy de verdade** (o `next start` não soma cabeçalho como a Vercel): domínio de links sem nenhuma
diferença, comparado antes e depois (corpo, status, cabeçalhos e tempo); uma CSP só; `www` e sem `www`; loja B não serve
no domínio da A; sitemap só com página `no_ar` e indexável; e2e do link de campanha com pixel.

**Só entra no ar para a piloto quando** os modelos dela tiverem passado na comparação e o Igor disser "pode".

## M15 — Modelo Início da loja

**Partes:** cabeçalho; chamada; categorias; mais vendidos; vídeos; prova; confiança no Pix; atendimento com chat; onde
fica; perguntas; blog; fecho; rodapé. Usa peças prontas dos modelos anteriores. O bloco do blog só aparece quando houver
artigo publicado.

**Provar:** comparação; cada parte pode ser escondida sem quebrar o ritmo da página; dado estruturado `Store` e `FAQPage`.

## M16 — Modelo Quiz

**Partes:** 3 a 12 perguntas de um toque; telas de meio ("anotado…") com texto por resposta; captura do WhatsApp;
"escolhendo…"; resultado com o produto indicado, prova e como funciona.
A regra de indicação é uma tabela simples (resposta soma ponto em produto), com empate decidido pela ordem.

O cadastro é o do M3, com as respostas em `site_captures.tags`: só o rótulo da opção, nunca texto livre.

**Provar:** comparação em cada tipo de tela; voltar uma pergunta; barra de progresso; toda combinação de respostas chega
num produto ativo (teste que percorre tudo); sem JavaScript aparece o WhatsApp da loja; responder tudo manda `form`; cada
resposta manda `clique` com o rótulo `pergunta:<n>`, uma vez por visita, e a aba Funil mostra, no funil Quiz, em que
pergunta as pessoas pararam (uma contagem por pergunta, sem função nova no banco; últimos 90 dias, que é quanto o evento
dura).

## M17 — Blog

Modelos `blog` (lista) e `artigo` (título, capa, texto com subtítulos, citação, lista, foto, tabela e **produto
ligado**), com índice, "continue lendo", dado estruturado `BlogPosting`, mapa do site e tempo de leitura. Cada artigo é
uma linha em `site_pages`, em `/blog/<slug>`; a lista mostra os publicados.

**Texto rico é lista de blocos**, gravada como dado e desenhada por nós. Colar de um site ou do Word vira bloco; HTML
nunca é guardado nem devolvido.

**Provar:** comparação; colar com script, `iframe`, `onerror` e link `javascript:` não passa nada; artigo que vendeu
aparece no corte por página; importar os textos que a loja já tem, com o mesmo endereço.

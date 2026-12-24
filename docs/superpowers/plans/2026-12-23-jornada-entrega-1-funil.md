# Jornada — entrega 1: de onde vem cada venda (16 PRs)

> Índice e contratos: `2026-12-23-jornada-00-indice.md`. Cada ficha abaixo é um PR. Leia a ficha, o trecho do contrato
> que ela cita, "Global Constraints" e "Review Focus". Escreva a sua lista de tarefas curta (3 a 8), com o teste antes
> do código. Nome de tabela, coluna, função e rota vem do índice, sem mudar.

**Aceite da entrega** (sessão coordenadora, na loja-piloto, por leitura):
1. Vendido da Jornada = `sum(orders.value)` do mesmo período, no centavo, em 7, 30 e 90 dias.
2. Origem conhecida medida no dia em que a etiqueta liga, 7 e 30 dias depois. Sem número prometido: a tela mostra.
3. Uma compra de teste do Igor (toque na bio → site → WhatsApp com o código → pedido) aparece inteira na linha do tempo.
4. `/r/`, bio, chat e cadastro respondem no mesmo tempo de antes (medir antes do J5 e depois).
5. A aba Anúncios e a origem das vendas do Bling dão os mesmos números de antes da entrega.

---

## J1 — Banco do rastro

**Objetivo.** As sete tabelas, as cinco funções, a liberação por loja e `site_captures.source` aceitando `form` e
`pagina`, como em "Banco do rastro (J1)" do índice.

**Arquivos.** `apps/web/supabase/migrations/<data>_jornada_rastro.sql` · `deploy/supabase/apply-order.txt` ·
`deploy/supabase/schema-baseline.json` · `infra/tests/jornada-rastro-check.sql`. Molde: `20261207120000_chat_do_site.sql`
e `infra/tests/chat-do-site-check.sql`.

**O que provar** (Postgres 16 local, com o mínimo do schema; tudo entre `begin` e `rollback`; duas lojas falsas):
- RLS ligado e uma policy só de leitura por tabela; `anon` sem nada; `authenticated` só `select`; EXECUTE das RPCs e da
  função de guarda só para `service_role`.
- `journey_ingest`: primeiro pacote cria tudo; o mesmo pacote de novo não muda nada; pacote sem entrada não apaga a origem,
  e entrada repetida só completa o que estava vazio;
  listas sem repetição e com teto; cada `*_at` guarda o menor; 201º evento da visita não entra; 501ª página da loja não
  entra; visitante com pessoa faz a visita nova nascer com ela e com a mesma `person_via`; `did` junta os tipos de evento
  sem repetir, em ordem, e continua certo depois que a faxina apaga os eventos; página com funil corrigido pela loja não
  volta ao palpite; `form` numa página nova marca `achado`, e numa página `desligado` não muda nada.
- `journey_identify`, um caso por regra do índice, mais:
  - telefone e e-mail juntos: o e-mail de uma pessoa sem telefone junta as duas; o de uma pessoa com **outro** telefone vira
    `shared` e não junta ninguém;
  - os mesmos dois casos com `p_via` `cadastro`, `formulario` e `chat`: ninguém se junta, nada muda de dono e nada vira
    `shared`;
  - duas clientes no mesmo celular ficam duas, cada uma com a sua visita; telefone da própria loja não vira pessoa; a
    sexta chave não junta e marca `shared`; chamada velha repetida depois de uma nova não desfaz;
  - o código depois do cadastro, da mesma pessoa, sobe a `person_via`; o cadastro depois do código não desce;
  - a loja B com o mesmo telefone não enxerga nada da A.
- **Concorrência** (duas conexões de verdade): a mesma chave nova duas vezes ao mesmo tempo cria uma pessoa só; duas
  junções cruzadas (A com B e B com A) terminam sem impasse e sem ciclo.
- `journey_merge` com as pessoas trocadas, com a mesma pessoa dos dois lados, com pessoa de outra loja e com quem já foi
  juntada antes: nunca perde visita nem chave, e nunca fecha um ciclo em `merged_into`.
- `journey_forget` e `journey_clean` devolvem o que fizeram, e a segunda vez devolve zero. O visitante de quem respondeu
  "só medir" sobrevive à faxina.
- O arquivo aplicado duas vezes seguidas não falha.

**Armadilhas.**
- `site_captures_source_valido` é CHECK: derrubar e recriar com guarda, mantendo `site` e `chat`.
- `search_path = ''`: todo nome com esquema, inclusive `public.phone_key`.
- FK composta com `on delete set null` sem a lista de colunas anularia o `tenant_id`: escrever `set null (person_id)`.
- Conferência em comando separado da escrita: `select` na mesma expressão de uma CTE que escreve vê a foto antiga.
- As funções deste PR ainda não conhecem venda: o caso de venda é do V1, que as reescreve.

---

## J2 — Núcleo puro

**Objetivo.** `lib/jornada/{tipos,codigo,visita,pacote,entrada,caminho,funis}.ts` como no contrato. Sem banco, sem rede, sem
`Date.now()` escondido. O mesmo código roda no servidor e na etiqueta: nada de `node:*` nem import pesado (zod só em
`pacote.ts`, que a etiqueta não importa; ela usa os tipos).

**O que provar.**
- `codigo.ts`: 26 caracteres do alfabeto certo, e em dez mil chaves os 5 primeiros sempre têm letra e número; `7k3f2`,
  `7K3F2` e `7K3FZ` lidos sem erro; `O` vira `0`, `I` e `L` viram `1`; `codigosNoTexto` acha o código entre parênteses
  primeiro, depois solto na frase, sem repetir, no máximo 10; palavra comum ("CARTA", "LOJAS"), número solto, CEP e
  tamanho ("P M G 10") não são código.
- `comCodigo`: os quatro formatos do contrato; é idempotente e troca código velho por novo; mensagem do chat com
  `Código X` na última linha vira `Código X·7K3F2`; mensagem no teto de 1.000 caracteres perde texto, nunca o código.
- `gv`: devolve o visitante e a visita; vale por 2 minutos e aceita relógio 1 minuto adiantado; de outra loja, mais no
  futuro que isso ou torto devolve `null`.
- `visita.ts`, uma tabela de casos: link da própria loja com `utm_source` diferente continua a visita; o mesmo link sem
  referrer, com o toque visto há 1 minuto, também; anúncio novo no meio da visita abre outra; recarregar a página do
  anúncio não abre; link do grupo (sem referrer, sem toque, campanha diferente) abre; busca do Google sem campanha no meio
  da visita continua; volta da página de pagamento continua; `_fbp` que aparece depois não muda a marca; 30 minutos
  parada abre; `gv` válido continua. Subdomínio que a loja não autorizou é de fora.
- `pacote.ts`: chave a mais, evento 21, 8.193 bytes, número fora de faixa, caractere de controle e evento só do servidor
  (`chat`, `conversa`) são recusados; tempo do evento é limitado, não recusado.
- `entrada.ts`: uma tabela de casos com os links reais do dia a dia (anúncio com `fbclid`, bio do Instagram, busca do
  Google sem parâmetro, `gclid`, link mandado no grupo com `utm_medium=grupo` ou `privado`, link do grupo só com
  `utm_source=grupo-ofertas`, `bio-ofertas` com `fbclid` e sem meio (Instagram, orgânico, e não indefinido),
  `google-perfil`, `chat-girumo` (direto), anúncio de clique para WhatsApp, que continua `pago`, e link sem nada).
  Reaproveita `classificarOrigem`; não duplica regra. `utm_term` do Google é palavra e o da Meta é conjunto; `ad_id` da
  URL e `nome|id` no `utm_content` dão o mesmo resultado; `{{ad.id}}` que chegou sem ser trocado é tratado como vazio.
- `caminho.ts`: tira query, fragmento e barra final; número com seis dígitos ou mais, UUID e hexadecimal longo viram
  `:id`; nome de produto com número curto fica (`/comprar/kit-10-pecas`).
- `funis.ts`: nomes iguais aos da spec e `quando` igual à tabela do índice, linha por linha; palpite por palavra do caminho
  (`vip`, `atendimento`, `comprar`, `loja`, `produto`, `checkout`, `catalogo`, `quiz`, `links`, `bio`); caminho
  desconhecido devolve `null`.

---

## J3 — Coletor

**Objetivo.** As três rotas de "Coletor (J3)", as stores e o interruptor do admin.

**Arquivos.** `src/app/api/p/j/route.ts`, `src/app/api/p/j/contato/route.ts`, `src/app/api/p/j/c/[chave]/route.ts` ·
`src/lib/jornada/coletor.ts` (toda a lógica, com dependências por parâmetro, no molde de `lib/chat/api-publica.ts`) ·
`src/lib/stores/jornada-sites.ts`, `jornada-visitas.ts` · `setJourneyEnabled` em `lib/stores/tenant-settings.ts` ·
`src/app/api/admin/tenants/[id]/jornada/route.ts` e o botão na tela do admin (molde: `…/chat/route.ts`, com a linha em
`logs`) · `apps/web/system/API_CONTRACTS.md`.

**O que provar.**
- A ordem das guardas: robô, corpo grande, JSON torto, chave desconhecida, loja desligada, `Origin` de fora e teto
  estourado respondem **204 com o mesmo corpo vazio** e não chamam o banco (ou só o necessário para saber).
- `Origin` aceito: site em `allowed_domains`, domínio próprio ativo da loja, sites do chat da loja e os hosts da Girumo.
  `null`, `http`, porta estranha e subdomínio não listado: recusados.
- `gw_` do chat resolve para a mesma loja que `gs_`.
- Banco lento ou fora: a resposta continua 204 e sai antes (tudo em `after()`); o log não tem corpo, chave de visitante
  nem caminho com query.
- Evento com `host` que não é da loja não vira página nem visita. Referrer de host da loja não vira origem.
- `contato`: só página ligada em `forms`; telefone inválido e e-mail inválido são ignorados em silêncio; com telefone,
  grava `site_captures` com o `event_id` do envio (repetição não duplica) e a origem da última visita não direta; só com
  e-mail, identifica sem gravar linha.
- **O relatório de hoje não perde o anúncio:** cadastro antigo com UTM, visita nova direta e formulário enviado →
  `attribution_report` e `origemDaVenda` dão a mesma origem de antes.
- `c/<chave>`: `ligado: false` para loja desligada e para chave que não existe (sem dizer qual dos dois), CORS aberto,
  `cache-control` de 5 minutos na CDN; `loja` é a marca de 8 caracteres e nunca o id da loja.

**Armadilhas.**
- `/api/p/` está fora do middleware no host da Girumo: **o teto tem de estar no handler**. Usar `checkRateLimit` com id
  próprio por loja e por IP em hash.
- `sendBeacon` manda `text/plain`: ler com `req.text()` e limitar por **bytes** lidos, não por caracteres.
- A cidade vem codificada em URL no cabeçalho `x-vercel-ip-city`; `x-vercel-ip-country-region` é a sigla do estado.

---

## J1b — Coletor: pacote fora de ordem e hora da resposta

**Objetivo.** Quatro acertos em `journey_ingest` e no coletor, achados pelo J4 e pelo J6, e uma regra em
`classificarEntrada`. PR pequeno, com uma migração (`create or replace`).

**O que muda.**
1. **Aparelho:** o pacote atrasado completa o que falta (`else coalesce(g.device, excluded.device)`). O servidor grava a
   visita sem aparelho quando chega antes da etiqueta.
2. **Entrada:** `direto` ou vazia não tranca a visita. Se depois chega, na mesma visita, uma entrada com origem, o bloco
   inteiro da entrada é trocado (página de chegada, referrer, UTM, cliques e o que `classificarEntrada` leu), nunca coluna por
   coluna: metade de uma e metade de outra é uma origem que não existiu.
3. **Resposta do aviso pela hora dela** (`ct`, no índice), e não pela do pacote: aba aberta com a resposta velha não pode
   desfazer a nova.
4. "Só medir" sem versão não apaga a `consent_version` guardada.
5. **Fonte que começa com `ads` ou `anuncio` é anúncio**, mesmo sem `utm_medium`. O canal sai do clique ou do referrer; sem
   eles, fica o próprio nome. Link de anúncio marcado só com `src=ads-…` hoje sairia como orgânico.

**O que provar.** Cada par de pacotes na ordem e trocado dá a mesma linha; "só medir" e "pode" no mesmo segundo; `ct` no
futuro vale agora, e torto é ignorado, sem perder o pacote; pacote sem `ct` se comporta como antes; `ads` no meio do nome
(`bads-loja`) não é anúncio.

---

## J4 — Etiqueta

**Objetivo.** Tudo de "Etiqueta (J4)" do índice, dentro do `w.js` e no `t.js`.

**Arquivos.** `src/lib/jornada/medidor/{index,chave,visita,cliques,links,fila,video,formulario}.ts` · entrada nova
`src/lib/jornada/medidor/t.ts` · `src/lib/chat/widget/carregador.ts` (chama o medidor no começo, isolado) ·
`scripts/build-chat-widget.mjs` (mais uma saída e os tetos novos) · `public/chat/w.js` e `public/j/t.js` gerados ·
`next.config.ts` (cache de `/j/t.js` igual ao de `/chat/w.js`) · `e2e/jornada-etiqueta.spec.ts` (molde:
`chat-carregador.spec.ts`) · `playwright.config.ts` e `.github/workflows/verify.yml` (o projeto WebKit, abaixo).

**O que provar.** Peças puras em teste de unidade; o resto no navegador de verdade (sem banco, com o coletor falso):
- com `ligado: false`, nenhum pedido sai e nada é gravado no navegador; com erro na configuração, idem;
- página aberta, troca de endereço por `history.pushState`, clique, WhatsApp, grupo (`chat.whatsapp.com`), Yampi, vídeo e
  envio de formulário, cada um uma vez;
- o link do WhatsApp ganha o código e **abre normalmente**; sem texto, vira "Olá! (7K3F2)"; com texto terminado em
  `(CAT)`, vira `(CAT·7K3F2)`;
- o link da Yampi mantém token, quantidades (`TOKEN:2,TOKEN:1`) e `metadata` que já existiam, inclusive quando o script da
  loja reescreve o `href` no mesmo toque, antes ou depois da etiqueta;
- botão sem link vira o evento certo pelo atributo ou pelo texto, e o envio do formulário segue sem atraso;
- `?gv=` da mesma loja é aceito por 2 minutos, some da URL sem recarregar e não sobrescreve parâmetro da loja; o de outra
  loja é jogado fora;
- **link de dentro não muda a origem:** quem veio do anúncio e toca no link do chat (`utm_source` próprio, aba nova)
  continua na mesma visita, com a origem do anúncio; da bio para o site, com UTM no botão, a visita é uma só;
- no host da Girumo, duas lojas abertas no mesmo navegador têm chave, cookie e código diferentes;
- sem `localStorage`, sem cookie, com `Object.prototype` mexido e com `sendBeacon` ausente: nenhum erro, a página segue;
- o chat continua igual: a suíte do carregador passa inteira, e o `ola` leva a visita para dentro do chat (chaves
  opcionais no contrato de mensagens; conversa velha em cache continua funcionando);
- `GPC` ligado manda `c: 2`.

**WebKit.** Hoje o Playwright do repo só tem Chromium. Este PR cria um projeto WebKit que roda **só** esta suíte e
instala o navegador no `verify.yml`. O contêiner da nuvem não tem WebKit: rode aqui em Chromium e deixe o CI provar o
resto.

**Armadilhas.**
- `w.js` tem cache de 10 minutos mais 1 dia de `stale-while-revalidate`: versão velha e nova convivem. Mudança de
  mensagem entre `w.js` e `c.js` só com campo opcional, e `mensagens.ts` tem de **ler o campo novo pelo nome**: o
  validador do `ola` monta o objeto na mão e joga fora o que não conhece.
- Teto do `w.js` sobe para 11 KB com gzip, e o do `t.js` é 7,5 KB; o PR diz no corpo quanto ocupou. Passou disso, corta recurso, não o teto.
- O pixel cria o `_fbp` depois da etiqueta: ler na hora de mandar, não ao começar. É por ele que o cadastro acha a visita.
- Não pôr `preventDefault` em link nenhum. Decorar no `pointerdown` e no `click`, na fase de captura.
- Ler só `href`, `data-*` e o texto do botão. Nunca `value` de campo.
- `lerPacote` recusa o pacote **inteiro** se um texto tem quebra de linha, tab ou meio emoji: juntar os espaços e cortar o
  rótulo em 60 caracteres sem partir um emoji ao meio.

---

## J4b — O contato digitado num formulário do site

**Objetivo.** Quem escreve telefone ou e-mail num formulário que a loja ligou na tela Rastreamento vira contato da Jornada.

**Arquivos.** `src/lib/jornada/medidor/formulario-contato.ts` → `public/j/f.js` (arquivo à parte, para não pesar no `w.js` nem
no `t.js`) · `scripts/build-chat-widget.mjs` · o carregamento em `medidor/index.ts` · `src/lib/jornada/medidor/chave.ts` (`ct`).

**Como.** A etiqueta só carrega o `f.js` quando a página aberta (`host` + `caminho`) está em `forms`. No `submit`, lê
**apenas** telefone, e-mail e nome, achados por `type`, `autocomplete`, `name` e rótulo, e manda uma vez, por
`sendBeacon`, para `POST /api/p/j/contato`. A partir daqui a etiqueta também manda `ct`.

**O que provar.** Senha, campo escondido, CPF, CNPJ, cartão e qualquer outro campo nunca saem do navegador (olhar a rede, e não
só a função); sem `preventDefault` e sem atraso; envio duplo, formulário que valida e recusa, e site que troca de página sem
recarregar; formulário dentro de `shadow DOM` ou `iframe` não quebra nada; telefone que o servidor da loja já mandou minutos
antes (`/api/integracoes/cadastro`) não vira dois cadastros; página fora de `forms` não baixa o arquivo.

---

## J5 — Bio, links e páginas da Girumo

**Objetivo.** As superfícies que já são nossas entram na jornada sem script novo onde não precisa.

**Arquivos.** `src/lib/jornada/servidor.ts` · `src/lib/bio/rota-publica.ts`, `src/lib/bio/cache.ts`,
`src/lib/bio/render/script.ts`, `src/lib/bio/toque.ts` · `src/lib/links/short-link-click.ts` ·
`src/app/p/[slug]/page.tsx` e `src/components/pages/tracking-scripts.tsx`.

**Como.**
- **Bio:** a visita nasce no servidor (cookie na resposta); o toque já existente registra `clique`; no toque, o script da
  página acrescenta `?gv=` em link da própria loja e o código em link de WhatsApp. O dado em cache da bio não traz o id da
  loja: este PR soma `tenantId` a ele (só no servidor, nunca no HTML).
- **`/r/` e `/c/`:** visita `link`, evento `grupo` com o grupo escolhido, e a visita anterior quando vem `gv` ou cookie.
  `?ig=` identifica a pessoa pelo contato do Instagram dono do `ref` (via `instagram`).
- **`/p/`:** carrega `/j/t.js` da mesma origem, com o nonce da página.

**O que provar.**
- Loja desligada: HTML, cabeçalhos e tempo iguais aos de hoje (comparação byte a byte do HTML da bio com e sem a loja
  ligada, exceto o trecho novo).
- Robô não cria visita. `HEAD` não cria visita.
- O redirecionamento de `/r/` sai igual quando o banco da Jornada falha ou demora, e o grupo lembrado (cookie que já
  existe) continua valendo. A leitura de "ligada" corre junto com as que a rota já faz: o tempo do 302 não muda.
- Cookie por loja no host da Girumo; no domínio da loja, um só. A loja B não lê o cookie da A.
- `gv` vencido, torto ou de outra loja é ignorado e some da URL de destino.
- Da bio para o site e do site para o `/r/`, a visita é uma só; clique de anúncio no `/r/` com outra campanha abre outra.

**Armadilhas.** `/r/` é o link que está nos anúncios e nos grupos: nada de novo **em série** antes da resposta. O
`Set-Cookie` tem de sair tanto no 302 quanto na tela de entrada.

---

## J6 — Contatos que já chegam

**Objetivo.** Chat, cadastro do site e página da Girumo passam a ligar a visita à pessoa. (O Direct é do J5, pelo `?ig=`.)

**Arquivos.** `src/lib/jornada/contatos.ts` (uma função por porta, todas em `after()` e sem derrubar a porta) ·
`src/app/api/integracoes/cadastro/route.ts` e `src/lib/integracoes/cadastro-do-site.ts` · `src/lib/chat/api-publica.ts`,
`src/lib/chat/widget/{mensagens,origem,api}.ts` · `src/app/api/p/lead/route.ts`.

**Como.**
- **Cadastro do site:** campo opcional `visita` (`<visitante>.<visita>`, com `.2` no fim em "só medir"; torto é ignorado);
  sem ele, procura o visitante com o mesmo `fbp`
  nas últimas 24 horas. O site da loja não muda nada.
- **Chat:** `abrir` (a sessão nasce na primeira resposta) e `concluir` aceitam `jornada: { g, s }` opcional, vindo do
  `ola`. `abrir` grava o evento `chat` na visita; `concluir` identifica a pessoa. A mensagem pronta do WhatsApp ganha o
  código no fim (`Código LOJ·7K3F2`, ou `(7K3F2)` em loja sem código próprio), sem mexer no que a loja escreveu. Conversa desqualificada não identifica ninguém.
  Conversa de teste não grava nada.
- **`/api/p/lead`:** identifica pelo telefone, via `formulario`.

**O que provar.** Cada porta com e sem visita; corpo antigo continua aceito (o `strictObject` só ganha campo opcional);
`fbp` igual em outra loja não liga; dois visitantes com o mesmo `fbp` nas 24 horas: vale o mais recente; mensagem do chat
no teto de tamanho não perde o código; falha da Jornada não muda a resposta da porta.

---

## V1 — Banco da venda e regra do crédito

**Objetivo.** `journey_sales`, `journey_sale_credits`, `journey_sources`, `journey_sale_upsert`,
`journey_orders_missing`, a função pura `creditos()` com a store que grava, e `journey_merge`, `journey_forget` e
`journey_clean` reescritas para alcançar as vendas.

**Arquivos.** `<data>_jornada_vendas.sql` e os três de sempre · `infra/tests/jornada-vendas-check.sql` ·
`src/lib/jornada/credito.ts` · `src/lib/stores/jornada-vendas.ts`.

**O que provar.**
- `journey_sale_upsert`: Yampi antes do Bling, Bling antes da Yampi, os dois ao mesmo tempo (duas conexões) → **uma**
  linha. Dois pedidos de verdade da mesma pessoa, no mesmo dia e com o mesmo valor, nas duas fontes → **dois pares**, em
  qualquer ordem de chegada. O número que chega depois absorve a linha solta, e nada se perde (visitante, itens, origem
  contada). Pedido sem telefone não casa por aproximação. Repetição não muda nada.
- A tabela de situações do índice, linha por linha, com avisos da Yampi fora de ordem.
- Apagar a venda em `orders` (à mão e pelo Bling) **não dá erro**, tira ela do vendido na hora, e o pedido que volta a ser
  venda no Bling reencontra a mesma linha.
- `creditos()`, tabela de casos: anúncio e depois visita direta → anúncio; só direta → direta, a mais nova no último e a
  mais antiga no primeiro; visita depois do pedido não conta, mas no mesmo dia conta; fora da janela não conta para o
  último e conta para o primeiro; sem visita: recompra herda origem e certeza; recompra cuja primeira não tem origem cai
  para o grupo; grupo antes do pedido; declarada; nada → nenhuma. Recompra com visita nova credita a visita.
- Cancelar a primeira compra faz da segunda `first_purchase`; pedido aberto e nunca pago não conta como compra anterior.
- Propriedade: para qualquer conjunto de vendas, a soma dos créditos por tipo é igual ao total.
- `journey_merge` e `journey_forget` com venda: a venda muda de dono, ou fica sem dono com `forgotten_at` e o crédito.
- `journey_clean` apaga a página automática sem visita há mais de `p_dias_visita` (`p_dias_evento` em loja com mais de 400
  páginas) e não toca nas outras (a regra está no índice, "Banco do rastro").

---

## V2a — Bling, vendas lançadas à mão e crédito

**Objetivo.** O cron `/api/cron/jornada` com as tarefas `bling`, `vendas`, `credito` e `faxina`.

**Arquivos.** `src/app/api/cron/jornada/route.ts` · `src/lib/jornada/vendas/{rodada,bling,manuais,credito,faxina}.ts` ·
`vercel.json` · `src/lib/security/request-access-policy.ts` e o teste dele.

**O que provar.**
- Cada tarefa para no prazo dela, avança o cursor só depois de gravar e recomeça do mesmo ponto se cair no meio.
- Conexão do Bling com problema: a tarefa anota em `journey_sources.last_error` (sem dado pessoal) e as outras seguem.
- Venda lançada à mão com data de semana passada entra na rodada seguinte.
- Pedido do Bling que deixou de ser venda e voltou (outro id em `orders`) reencontra a mesma linha, com a tarefa `vendas`
  rodando antes ou depois da `bling`.
- Contato do Bling sem telefone nem e-mail não vira pessoa; o mesmo telefone em dois contatos é uma pessoa.
- **Conferência em produção depois do merge:** Vendido por dia dos últimos 90 dias igual ao de `orders`, dia a dia.

**Armadilhas.**
- Caminho novo de cron fora da lista exata de `classifyRequest` devolve 401 calado, com CI verde.
- `orders` não tem `updated_at`: o valor é sempre lido dela, nunca de uma cópia.
- Nada neste PR chama a API do Bling: só lê `bling_orders` e `bling_contacts`.

---

## V2b — Yampi

**Objetivo.** A tarefa `yampi`: carrinho, pedido e pagamento viram contato, sacola e venda, com itens e visita.

**Arquivos.** `src/lib/jornada/vendas/yampi.ts` · uma linha em `rodada.ts`.

**O que provar.** Com os avisos de `lib/yampi/__fixtures__` e os da fase 0 do Recuperar:
- carrinho com `metadata[gj]` vira contato e sacola na visita certa; sem `gj`, visita `retroativo` só quando o aviso tem
  UTM, `src`, clique ou `pagina`; sem nada disso, só o contato;
- pedido recuperado por mensagem da própria Yampi fica com a origem do carrinho, e não com "WhatsApp";
- pedido criado, pago, separado, enviado e entregue, na ordem e embaralhados, dão a mesma linha; reembolso e recusa
  cancelam; alias que não existe na tabela fica `aberta` e aparece em `last_error`;
- loja com Bling: pago na Yampi sem venda no Bling não soma no vendido; loja sem Bling: soma, e a mesma venda lançada à mão
  não dobra;
- 30 dias de avisos lidos de uma vez, com pausa no meio, sem pular nem repetir;
- IP, documento e endereço do pedido não entram em lugar nenhum.

**Armadilhas.**
- Existe um ponto de extensão para quem ouve a Yampi (`CONSUMIDORES`, em `lib/yampi/consumidores.ts`). **A Jornada não
  entra nele:** erro dela faria o Rastreio rodar de novo, e ler por cursor também dá os 30 dias que já estão guardados.
- O molde de leitura do pedido é `lib/rastreio/pedido-yampi.ts`; o mapa de situações é o do índice, não o do Rastreio.

---

## V2c — Itens e código do pedido do Bling, e 90 dias para trás

**Objetivo.** O passo `detalhe` no fim de `sincronizarLoja`, e o `reprocessar`.

**A prova P6 é o próprio passo.** Ele compara o número da loja com o da Yampi e guarda só as contagens, em
`journey_sources.state`. `store_number` passa a ser mandado depois de 20 iguais e nenhum diferente naquela loja; até lá, o
casamento fica em telefone, valor e data, que já resolve todos os casos medidos.

**Arquivos.** `src/lib/bling/sincronizar.ts` (um passo a mais, isolado) · `src/lib/bling/api.ts` (leitura do detalhe) ·
`src/lib/jornada/vendas/{detalhe,reprocessar}.ts` · `src/app/api/admin/tenants/[id]/jornada/reprocessar/route.ts`.

**O que provar.**
- O detalhe corre **depois** da fila de pedidos, dentro da mesma trava, com teto por rodada; sem tempo, fica para a
  próxima, e a sincronização de hoje não atrasa.
- Lido uma vez por versão do pedido: se ele muda, relê, por até 7 dias e enquanto não achou visitante pelo código. Pedido que
  some ou dá erro não trava os outros, não conta contra a conexão do Bling, e vinte ruins não seguram o próximo.
- O código na observação é achado (com texto em volta, em minúscula, com `O` no lugar de `0`); a observação **não
  aparece** em linha, log ou erro.
- Loja com a Jornada desligada: nenhuma chamada a mais ao Bling.
- `reprocessar` duas vezes seguidas dá o mesmo resultado; cadastro que veio do chat e cadastro com visita medida não
  criam visita `retroativo`.

**Armadilha.** O OAuth do Bling troca o token a cada renovação: usar só o cliente da rodada (`clienteDaRodada`), nunca um
paralelo, nem na prova P6.

---

## V3 — Ligar à venda

**Objetivo.** Quem vende acha a visita pelo código e diz a origem quando não há rastro.

**Arquivos.** `src/app/api/jornada/codigo/[codigo]/route.ts` · `src/app/api/vendas/[id]/origem/route.ts` ·
`src/lib/auth/modulos.ts` (as duas rotas em `ROTAS.vendas`) · `saleBody` com `codigo` opcional ·
`src/components/painel/vendas/*`.

**Tela.**
- **Loja sem Bling:** campo "Código da conversa" no registro da venda; embaixo, o que a cliente viu (página, produto,
  quando, de onde), sem telefone e sem gasto.
- **Loja com Bling** (`blingAtivo`): a venda não é registrada aqui, então o campo não aparece. No lugar, uma linha explica
  que o código vai na observação do pedido no Bling, com um exemplo.
- **Nas duas:** a busca pelo código, e "Como conheceu a loja?" com seis opções de um toque na venda sem rastro. A vendedora
  vê as próprias; dono, administrador e operador veem todas, inclusive as do Bling.

**Rota.** `POST /api/vendas/[id]/origem` aceita **ou** `{ codigo }` **ou** `{ declarada }`, nada além. Se a venda ainda não
tem linha na Jornada, cria antes, e recalcula o crédito na hora.

**O que provar.** Vendedora só mexe na própria venda, dentro das regras que já existem; código de outra loja responde
"não achei" igual a código que não existe; código com `O` no lugar de `0` funciona; trocar a origem registra quem trocou;
corpo com os dois campos é recusado; loja desligada não vê nada disso. **Segurança:** o PR mexe no mapa de acesso.

---

## T1 — Relatório

**Objetivo.** As seis funções, as rotas do T1 e os tipos de "Relatório (T1)" do índice. `journey_spend` nasce lendo o
gasto lançado à mão, repartido por dia como o relatório de anúncios já faz, e `journey_ad_match` casa pelo nome.

**Arquivos.** `<data>_jornada_relatorio.sql` e os três de sempre · `infra/tests/jornada-relatorio-check.sql` ·
`src/lib/jornada/{relatorio,pessoas}.ts` (zod do retorno, molde `lib/resultados/relatorio-anuncios.ts`) ·
`src/app/api/jornada/{relatorio,cortes,pessoas,planilha}/**` · teste de integração em DEV, molde
`relatorio-anuncios.integration.test.ts`.

**O que provar.**
- **O vendido parte de `orders`:** venda sem linha na Jornada, apagada agora há pouco ou com valor mudado no Bling entra
  certa, com "sem origem" quando for o caso.
- Cumulativo: cada faixa ≥ a seguinte, em todo funil e em todo período (propriedade, com dados sorteados).
- A conta por pedido: com visita medida antes + `fora` = todos os pedidos do período; `tipos`, `certeza` e o corte
  `origem` somam o vendido, no centavo.
- Trocar o funil de uma página muda o cone do passado na hora; apagar os eventos com mais de 90 dias não muda faixa
  nenhuma; quem visitou em novembro e pagou em dezembro está no cone de dezembro; visita `retroativo` dá crédito e não
  entra em "Visitaram".
- Mesma pessoa em dois aparelhos conta uma vez; anônima em dois conta duas.
- "Entraram no grupo" usa `leads.entered_at` com a chave do telefone, até 7 dias depois da visita.
- O gasto repartido pelos funis soma o gasto das campanhas com visita; trocar o funil não muda os números da loja toda.
- Venda às 23h30 de São Paulo entra no dia certo; período de 400 dias passa, 401 é recusado com a mensagem de hoje.
- Vendedora e operador sem `ads:manage` recebem `gasto` e `retorno` nulos **do servidor**, não escondidos na tela.
- Loja grande (100 mil visitas, 1 milhão de eventos, 3 mil vendas): até 1,5 s em 90 dias, com `explain` no corpo do PR.

**Como caber no tempo.** Num ensaio local (100 mil visitas, 20 mil pessoas, 90 dias), abrir `did` de cada visita com
`unnest` levou 1,9 s; calcular a faixa **uma vez por combinação de `did`** (são poucas dezenas) e juntar vendas, contatos e
entradas no grupo por pessoa antes do `join` levou 0,9 s, com o mesmo resultado. É por isso que `did` é gravado em ordem.

**Armadilha.** `jsonb_agg` sem `order by` muda de ordem entre bancos; `numeric` chega como texto no PostgREST em alguns
caminhos: o zod converte e confere.

---

## T2 — Tela Funil

**Objetivo.** As abas de Resultados e o quadro `Main` do mockup como a primeira.

**Arquivos.** `src/app/painel/resultados/page.tsx` · `src/components/painel/resultados/secoes-do-resultados.tsx` ·
`src/components/painel/resultados/funil/{aba,numeros,cone,vendas-por-dia,cortes,avisos}.tsx` ·
`src/lib/jornada/tela-funil.ts` (textos, porcentagens e arredondamento, puros) · e2e `painel-jornada-funil.spec.ts`.

**Regras de tela.**
- Loja com a Jornada desligada vê Resultados **exatamente** como hoje. Ligada: o cone em cima e a visão geral atual
  embaixo, com todos os blocos que ela já tem. Aba sem tela pronta não aparece.
- Os quatro números são da loja toda e não mudam com o funil; a escolha do funil mostra o vendido de cada um.
- O cone é um desenho de faixas com largura proporcional, piso de 12% para a faixa pequena não sumir, e o número sempre
  escrito, com a porcentagem que seguiu e o custo por pessoa (`doFunil.gasto`). Clicar na faixa abre quem parou ali
  (Clientes já filtrado).
- "Sem visita medida" fica ao lado do cone, com pedidos e valor, só no funil da loja toda.
- Período, crédito, funil e corte ficam na URL.
- Quatro estados sempre: carregando, vazio ("a etiqueta ainda não mandou visita" com o botão de instalar), erro e
  período sem venda.
- Porcentagem com base menor que 20 pessoas aparece como número, não como porcentagem.
- Tabela em 390 px vira cartões. Sem barra de rolagem lateral.

---

## T3 — Tela Clientes

**Objetivo.** O quadro `Clientes`: lista com busca, linha do tempo e ações.

**Arquivos.** `src/components/painel/resultados/clientes/*` · `src/app/api/jornada/pessoas/**` (se faltar algo no T1).

**Regras de tela.** Busca por nome, telefone inteiro ou código; paginação por cursor; filtros "sem origem", "comprou",
"parou na sacola", "voltou". A linha do tempo mostra visitas, conversas, grupo, sacola, pedidos e a **certeza de cada
ligação** com a palavra da spec. "Ligar à venda" para pedido sem origem (a rota é a do V3). "Unir com outra pessoa"
mostra as duas lado a lado, pede confirmação e avisa que não se desfaz. "Baixar os dados" gera um arquivo da pessoa.
"Esquecer esta pessoa" pede confirmação escrita, diz o que apaga (a ligação na Girumo) e o que não apaga (o contato no
Bling, na Yampi e no grupo). Unir, baixar e esquecer são só de quem tem `settings:connection`.

**O que provar.** Telefone aparece só para quem já o vê hoje em Contatos; nome com HTML é texto; pessoa juntada
(`merged_into`) abre a que ficou; loja B não abre pessoa da A pelo id.

---

## T4 — Tela Rastreamento

**Objetivo.** O quadro `Rastreamento` e as rotas dele (`fontes`, `paginas`, `ajustes`): o que está ligado, o que falta e a
instalação.

**Também aqui: o link do anúncio com o número dele.** `PARAMETROS_DE_URL`
(`src/components/painel/configuracoes/site-proprio-painel.tsx`) ganha `&ad_id={{ad.id}}` no fim. O nome do anúncio muda e
se repete; o número não. A tela de Rastreamento mostra o mesmo texto para copiar e avisa que anúncio já no ar só passa a
mandar o número depois de editado. Link velho, sem `ad_id`, continua valendo.

**Regras de tela.** Uma linha por fonte (site, bio, links, chat, WhatsApp, Yampi, Bling, grupos, Instagram, Google) com
o último sinal em palavras ("há 3 minutos") e o que fazer quando parou. Páginas achadas no site, com o funil escolhido
num seletor (grava `source = 'manual'`, senão a faxina leva a correção junto) e "não é da loja" para ignorar. Números da própria loja (`own_keys`), que já vêm com os que estão conectados na
Girumo (`instances`) e o WhatsApp do chat do site e que a loja completa; domínios autorizados, domínio do pagamento e
formulários achados (cada um com liga e desliga). A linha de instalação para site sem chat; com o chat instalado, diz
que não falta nada. Para site que abre o WhatsApp pelo próprio servidor, o passo do cookie `_gj` com o texto pronto para
mandar a quem cuida do site. "Reprocessar 90 dias" é só do admin da Girumo.

**O que provar.** Quem não tem `settings:connection` vê e não muda, também pela API; domínio colado com `https://` e barra
vira host limpo; host da Girumo e domínio de outra loja não entram na lista; página de outra loja não entra; salvar
derruba o cache da loja na hora.

---

## T5 — Celular e avisos

**Objetivo.** O quadro `Celular` e os avisos que evitam prejuízo mais básicos.

**Como.** Resultados em 390 px com o cone, os quatro números e as vendas do dia primeiro. No sino
(`/api/notifications/alerts`, de 3 em 3 horas), dois avisos novos: etiqueta sem sinal há 24 h numa loja que tinha visita
todo dia; Bling ou Yampi sem sinal há 24 h com venda no período. **O aviso de WhatsApp dos grupos desconectado já existe**
no e-mail e no sino: aqui ele só ganha a faixa dentro do funil Grupo VIP, dizendo desde quando as entradas não são
contadas. Um aviso por problema aberto, sem repetir; some quando volta.

**O que provar.** Loja nova ou parada não recebe aviso; fim de semana sem visita não vira alarme (compara com o mesmo
dia da semana); o aviso leva ao lugar certo da tela Rastreamento; ninguém recebe dois avisos do mesmo WhatsApp caído.

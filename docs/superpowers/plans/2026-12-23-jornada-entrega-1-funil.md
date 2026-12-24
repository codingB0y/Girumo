# Jornada — entrega 1: de onde vem cada venda (14 PRs)

> Índice e contratos: `2026-12-23-jornada-00-indice.md`. Cada ficha abaixo é um PR. Leia a ficha, o trecho do contrato
> que ela cita, "Global Constraints" e "Review Focus". Escreva a sua lista de tarefas curta (3 a 8), com o teste antes
> do código. Nome de tabela, coluna, função e rota vem do índice, sem mudar.

**Aceite da entrega** (sessão coordenadora, na loja-piloto, por leitura):
1. Vendido da Jornada = `sum(orders.value)` do mesmo período, no centavo, em 7, 30 e 90 dias.
2. Origem conhecida medida no dia em que a etiqueta liga, 7 e 30 dias depois. Sem número prometido: a tela mostra.
3. Uma compra de teste do Igor (toque na bio → site → WhatsApp com o código → pedido) aparece inteira na linha do tempo.
4. `/r/`, bio, chat e cadastro respondem no mesmo tempo de antes (medir antes do J5 e depois).

---

## J1 — Banco do rastro

**Objetivo.** As sete tabelas, as quatro RPCs, a liberação por loja e `site_captures.source` aceitando `form` e
`pagina`, como em "Banco do rastro (J1)" do índice.

**Arquivos.** `apps/web/supabase/migrations/<data>_jornada_rastro.sql` · `deploy/supabase/apply-order.txt` ·
`deploy/supabase/schema-baseline.json` · `infra/tests/jornada-rastro-check.sql`. Molde: `20261207120000_chat_do_site.sql`
e `infra/tests/chat-do-site-check.sql`.

**O que provar** (Postgres 16 local, com o mínimo do schema; tudo entre `begin` e `rollback`; duas lojas falsas):
- RLS ligado e uma policy só de leitura por tabela; `anon` sem nada; `authenticated` só `select`; EXECUTE das RPCs e da
  função de guarda só para `service_role`.
- `journey_ingest`: primeiro pacote cria tudo; o mesmo pacote de novo não muda nada; pacote sem `o` não apaga a origem;
  listas sem repetição e com teto; cada `*_at` guarda o menor; 201º evento da visita não entra; 501ª página da loja não
  entra; visitante com pessoa faz a visita nova nascer com ela, por herança.
- `journey_identify`, um caso por regra do índice, mais: telefone e e-mail juntos ligam duas pessoas que existiam
  separadas; separados, não; duas clientes no mesmo celular ficam duas, cada uma com a sua visita; telefone da própria
  loja não vira pessoa; a sexta chave não junta e marca `shared`; chamada velha repetida depois de uma nova não desfaz;
  a loja B com o mesmo telefone não enxerga nada da A.
- `journey_merge` com as pessoas trocadas, com a mesma pessoa dos dois lados, com pessoa de outra loja e com quem já foi
  juntada antes: nunca perde visita, venda nem chave, e nunca fecha um ciclo em `merged_into`.
- `journey_forget` e `journey_clean` devolvem o que fizeram, e a segunda vez devolve zero.
- O arquivo aplicado duas vezes seguidas não falha.

**Armadilhas.**
- Função nova em `public` nasce executável por `authenticated` (privilégio padrão do dono), e nem o gate de drift nem o
  gatilho de `anon` pegam: `revoke all … from public, anon, authenticated` e `grant execute … to service_role` na mesma
  migração, para as quatro e para a de guarda.
- `site_captures_source_valido` é CHECK: derrubar e recriar com guarda, mantendo `site` e `chat`.
- `search_path = ''`: todo nome com esquema, inclusive `public.phone_key`.
- Conferência em comando separado da escrita: `select` na mesma expressão de uma CTE que escreve vê a foto antiga.

---

## J2 — Núcleo puro

**Objetivo.** `lib/jornada/{tipos,codigo,pacote,entrada,caminho,funis}.ts` como no contrato. Sem banco, sem rede, sem
`Date.now()` escondido. O mesmo código roda no servidor e na etiqueta: nada de `node:*` nem import pesado (zod só em
`pacote.ts`, que a etiqueta não importa; ela usa os tipos).

**O que provar.**
- `codigo.ts`: 26 caracteres do alfabeto certo; `7k3f2`, `7K3F2` e `7K3FZ` lidos sem erro; `O` vira `0`, `I` e `L` viram
  `1`; `codigosNoTexto` acha o código entre parênteses primeiro, depois solto na frase, sem repetir, no máximo 10;
  `comCodigo` é idempotente e troca código velho por novo.
- `pacote.ts`: chave a mais, evento 21, 8.193 bytes, número fora de faixa e caractere de controle são recusados; tempo
  do evento é limitado, não recusado.
- `entrada.ts`: uma tabela de casos com os links reais do dia a dia (anúncio com `fbclid`, bio do Instagram, busca do
  Google sem parâmetro, `gclid`, link mandado no grupo com `utm_medium=grupo` ou `privado`, link sem nada). Reaproveita
  `classificarOrigem`; não duplica regra. `utm_term` do Google é palavra e o da Meta é conjunto; `ad_id` da URL e
  `nome|id` no `utm_content` dão o mesmo resultado; `{{ad.id}}` que chegou sem ser trocado é tratado como vazio.
- `caminho.ts`: tira query, fragmento e barra final; número com seis dígitos ou mais, UUID e hexadecimal longo viram
  `:id`; nome de produto com número curto fica (`/comprar/kit-10-pecas`).
- `funis.ts`: nomes e faixas iguais aos da spec; palpite por palavra do caminho (`vip`, `atendimento`, `comprar`, `loja`,
  `produto`, `checkout`, `catalogo`, `quiz`, `links`, `bio`); caminho desconhecido devolve `null`.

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
- `contato`: só página ligada em `forms`; telefone inválido e e-mail inválido são ignorados em silêncio; grava
  `site_captures` com `source = 'form'` e o `event_id` do pacote (repetição não duplica).
- `c/<chave>`: `ligado: false` para loja desligada e para chave que não existe (sem dizer qual dos dois), CORS aberto,
  `cache-control` de 5 minutos na CDN.

**Armadilhas.**
- `/api/p/` está fora do middleware no host da Girumo: **o teto tem de estar no handler**. Usar `checkRateLimit` com id
  próprio por loja e por IP em hash.
- `sendBeacon` manda `text/plain`: ler com `req.text()` e limitar por **bytes** lidos, não por caracteres.
- A cidade vem codificada em URL no cabeçalho `x-vercel-ip-city`; `x-vercel-ip-country-region` é a sigla do estado.

---

## J4 — Etiqueta

**Objetivo.** Tudo de "Etiqueta (J4)" do índice, dentro do `w.js` e no `t.js`.

**Arquivos.** `src/lib/jornada/medidor/{index,chave,visita,cliques,links,fila,video,formulario}.ts` · entrada nova
`src/lib/jornada/medidor/t.ts` · `src/lib/chat/widget/carregador.ts` (chama o medidor no começo, isolado) ·
`scripts/build-chat-widget.mjs` (mais uma saída e os tetos novos) · `public/chat/w.js` e `public/j/t.js` gerados ·
`next.config.ts` (cache de `/j/t.js` igual ao de `/chat/w.js`) · `e2e/jornada-etiqueta.spec.ts` (molde:
`chat-carregador.spec.ts`).

**O que provar.** Peças puras em teste de unidade; o resto no navegador de verdade (Chromium e WebKit, sem banco, com o
coletor falso):
- com `ligado: false`, nenhum pedido sai e nada é gravado no navegador; com erro na configuração, idem;
- página aberta, troca de endereço por `history.pushState`, clique, WhatsApp, Yampi, vídeo e envio de formulário, cada
  um uma vez;
- o link do WhatsApp ganha o código e **abre normalmente**; sem texto, vira "Olá! (7K3F2)"; com texto terminado em
  `(CAT)`, vira `(CAT·7K3F2)`;
- o link da Yampi mantém token, quantidades e `metadata` que já existiam;
- `?gv=` é aceito por 2 minutos, some da URL sem recarregar e não sobrescreve parâmetro da loja;
- sem `localStorage`, sem cookie, com `Object.prototype` mexido e com `sendBeacon` ausente: nenhum erro, a página segue;
- o chat continua igual: a suíte do carregador passa inteira, e o `ola` leva a visita para dentro do chat (chaves
  opcionais no contrato de mensagens; conversa velha em cache continua funcionando);
- `GPC` ligado manda `c: 2`.

**Armadilhas.**
- `w.js` tem cache de 10 minutos mais 1 dia de `stale-while-revalidate`: versão velha e nova convivem. Mudança de
  mensagem entre `w.js` e `c.js` só com campo opcional.
- Teto do `w.js` sobe para 11 KB com gzip, e o PR diz no corpo quanto ocupou. Passou disso, corta recurso, não o teto.
- Não pôr `preventDefault` em link nenhum. Decorar no `pointerdown` e no `click`, na fase de captura.
- Ler só `href`, `data-*` e o texto do botão. Nunca `value` de campo.

---

## J5 — Bio, links e páginas da Girumo

**Objetivo.** As superfícies que já são nossas entram na jornada sem script novo onde não precisa.

**Arquivos.** `src/lib/jornada/servidor.ts` · `src/lib/bio/rota-publica.ts`, `src/lib/bio/render/script.ts`,
`src/lib/bio/toque.ts` · `src/lib/links/short-link-click.ts` · `src/app/p/[slug]/page.tsx` e
`src/components/pages/tracking-scripts.tsx`.

**Como.**
- **Bio:** a visita nasce no servidor (cookie na resposta); o toque já existente registra `clique`; no toque, o script da
  página acrescenta `?gv=<visitante>.<minuto>` em link da própria loja e o código em link de WhatsApp.
- **`/r/` e `/c/`:** visita `link`, evento `grupo` com o grupo escolhido, e a visita anterior quando vem `gv` ou cookie.
  `?ig=` identifica a pessoa pelo contato do Instagram dono do `ref` (via `instagram`).
- **`/p/`:** carrega `/j/t.js` da mesma origem, com o nonce da página.

**O que provar.**
- Loja desligada: HTML, cabeçalhos e tempo iguais aos de hoje (comparação byte a byte do HTML da bio com e sem a loja
  ligada, exceto o trecho novo).
- Robô não cria visita. `HEAD` não cria visita.
- O redirecionamento de `/r/` sai igual quando o banco da Jornada falha, e o grupo lembrado (cookie que já existe)
  continua valendo.
- Cookie por loja no host da Girumo; no domínio da loja, um só. A loja B não lê o cookie da A.
- `gv` vencido, torto ou de outra loja é ignorado e some da URL de destino.

**Armadilhas.** `/r/` é o link que está nos anúncios e nos grupos: nada antes da resposta além de ler cookie. O
`Set-Cookie` tem de sair tanto no 302 quanto na tela de entrada.

---

## J6 — Contatos que já chegam

**Objetivo.** Chat, cadastro do site, página da Girumo e Direct passam a ligar a visita à pessoa.

**Arquivos.** `src/lib/jornada/contatos.ts` (uma função por porta, todas em `after()` e sem derrubar a porta) ·
`src/app/api/integracoes/cadastro/route.ts` e `src/lib/integracoes/cadastro-do-site.ts` · `src/lib/chat/api-publica.ts`,
`src/lib/chat/widget/{mensagens,origem,api}.ts` · `src/app/api/p/lead/route.ts`.

**Como.**
- **Cadastro do site:** campo opcional `visita` (`<visitante>.<visita>`); sem ele, procura o visitante com o mesmo `fbp`
  nas últimas 24 horas. O site da loja não muda nada.
- **Chat:** `concluir` aceita `jornada: { g, s }` opcional, vindo do `ola`. A mensagem pronta do WhatsApp sai com o
  código. Conversa desqualificada não identifica ninguém.
- **`/api/p/lead`:** identifica pelo telefone, via `formulario`.

**O que provar.** Cada porta com e sem visita; corpo antigo continua aceito (o `strictObject` só ganha campo opcional);
`fbp` igual em outra loja não liga; dois visitantes com o mesmo `fbp` nas 24 horas: vale o mais recente; falha da
Jornada não muda a resposta da porta.

---

## V1 — Banco da venda e regra do crédito

**Objetivo.** `journey_sales`, `journey_sale_credits`, `journey_sources`, `journey_sale_upsert` e a função pura
`creditos()` com a store que grava.

**Arquivos.** `<data>_jornada_vendas.sql` e os três de sempre · `infra/tests/jornada-vendas-check.sql` ·
`src/lib/jornada/credito.ts` · `src/lib/stores/jornada-vendas.ts`.

**O que provar.**
- `journey_sale_upsert`: Yampi antes do Bling, Bling antes da Yampi, os dois ao mesmo tempo → **uma** linha. Dois
  pedidos de verdade da mesma pessoa, no mesmo dia e com o mesmo valor → **duas** linhas (há dois candidatos, então não
  casa por aproximação). Pedido cancelado e depois reaberto. Pedido sem telefone. Repetição não muda nada.
- "Quem manda no paga", os três casos do índice.
- `creditos()`, tabela de casos: anúncio e depois visita direta → anúncio; só direta → direta; visita depois do pedido
  não conta, mas no mesmo dia conta; fora da janela não conta para o último e conta para o primeiro; sem visita com
  entrada no grupo antes do pedido; declarada; recompra sem visita herda; recompra com visita nova credita a visita;
  nada → nenhuma.
- Propriedade: para qualquer conjunto de vendas, a soma dos créditos por tipo é igual ao total.

---

## V2 — Vendas entram sozinhas

**Objetivo.** O cron `/api/cron/jornada` com as seis tarefas de "Vendas (V2)" do índice, e o `reprocessar`.

**Primeira tarefa: prova P6** (arquivo da fase 0), por rota do super admin que devolve só forma. O resultado decide se
o casamento Yampi e Bling usa o número da loja ou só telefone, valor e data. Hoje a segunda regra já resolve todos os
casos medidos.

**Arquivos.** `src/app/api/cron/jornada/route.ts` · `src/lib/jornada/vendas/{bling,manuais,yampi,detalhe,credito,faxina,
reprocessar}.ts` · `src/lib/bling/api.ts` (leitura do detalhe: itens, `numeroLoja`, observação) · `vercel.json` ·
`src/lib/security/request-access-policy.ts` e o teste dele · `src/app/api/admin/tenants/[id]/jornada/reprocessar/route.ts`.

**O que provar.**
- Cada tarefa para no prazo dela, avança o cursor só depois de gravar e recomeça do mesmo ponto se cair no meio.
- Conexão do Bling ou da Yampi com problema: a tarefa anota em `journey_sources.last_error` (sem dado pessoal) e as
  outras seguem.
- Observação do pedido: o código é achado, a observação **não aparece** em linha, log ou erro.
- O detalhe do Bling é lido uma vez por venda, no ritmo do cliente que já existe, atrás da fila de pedidos (nunca na
  frente dela).
- Carrinho da Yampi vira contato e sacola na visita do `metadata[gj]`; sem `gj`, só contato.
- `reprocessar` duas vezes seguidas dá o mesmo resultado.
- **Conferência em produção depois do merge:** Vendido por dia dos últimos 90 dias igual ao de `orders`, dia a dia.

**Armadilhas.**
- Caminho novo de cron fora da lista exata de `classifyRequest` devolve 401 calado, com CI verde.
- `.select()` sem `.range()` corta em 1.000 linhas sem erro: paginar com ordem estável.
- `orders` não tem `updated_at`: por isso a reconciliação diária de 90 dias.
- O OAuth do Bling troca o token a cada renovação: usar só o cliente que já existe, nunca um paralelo.

---

## V3 — Ligar à venda

**Objetivo.** Quem vende acha a visita pelo código e diz a origem quando não há rastro.

**Arquivos.** `src/app/api/jornada/codigo/[codigo]/route.ts` · `src/app/api/vendas/[id]/origem/route.ts` ·
`src/lib/auth/modulos.ts` (as duas rotas em `ROTAS.vendas`) · `src/components/painel/vendas/*`.

**Tela.** Em Vendas: campo "Código da conversa" no registro da venda; embaixo, o que a cliente viu (página, produto,
quando, de onde), sem telefone e sem gasto. Venda sem rastro mostra "Como conheceu a loja?" com seis opções de um toque.
Um texto curto explica onde o código aparece na conversa.

**O que provar.** Vendedora só mexe na própria venda, dentro das regras que já existem; código de outra loja responde
"não achei" igual a código que não existe; código com `O` no lugar de `0` funciona; trocar a origem recalcula o crédito
na hora e registra quem trocou; loja desligada não vê nada disso.

---

## T1 — Relatório

**Objetivo.** As cinco funções, as rotas e os tipos de "Relatório (T1)" do índice. `journey_spend` nasce lendo o gasto
lançado à mão, repartido por dia como o relatório de anúncios já faz.

**Arquivos.** `<data>_jornada_relatorio.sql` e os três de sempre · `infra/tests/jornada-relatorio-check.sql` ·
`src/lib/jornada/{relatorio,pessoas}.ts` (zod do retorno, molde `lib/resultados/relatorio-anuncios.ts`) ·
`src/app/api/jornada/*` · teste de integração em DEV, molde `relatorio-anuncios.integration.test.ts`.

**O que provar.**
- Cumulativo: cada faixa ≥ a seguinte, em todo funil e em todo período (propriedade, com dados sorteados).
- `tipos` somam o vendido; `fora` mais quem está no cone soma os pedidos.
- Mesma pessoa em dois aparelhos conta uma vez; anônima em dois conta duas.
- "Entraram no grupo" usa `leads.entered_at` com a chave do telefone, até 7 dias depois da visita (a regra que já vale).
- Venda às 23h30 de São Paulo entra no dia certo; período de 400 dias passa, 401 é recusado com a mensagem de hoje.
- Vendedora e operador sem `ads:manage` recebem `gasto` e `retorno` nulos **do servidor**, não escondidos na tela.
- Loja grande (100 mil visitas, 1 milhão de eventos, 3 mil vendas): até 1,5 s em 90 dias, com `explain` no corpo do PR.

**Armadilha.** `jsonb_agg` sem `order by` muda de ordem entre bancos; `numeric` chega como texto no PostgREST em alguns
caminhos: o zod converte e confere.

---

## T2 — Tela Funil

**Objetivo.** O quadro `Main` do mockup vira a primeira aba de Resultados.

**Arquivos.** `src/app/painel/resultados/page.tsx` · `src/components/painel/resultados/secoes-do-resultados.tsx` ·
`src/components/painel/resultados/funil/{aba,numeros,cone,vendas-por-dia,cortes,avisos}.tsx` ·
`src/lib/jornada/tela-funil.ts` (textos, porcentagens e arredondamento, puros) · e2e `painel-jornada-funil.spec.ts`.

**Regras de tela.**
- Loja com a Jornada desligada vê Resultados **exatamente** como hoje. Ligada: o cone em cima e a visão geral atual
  embaixo, com todos os blocos que ela já tem.
- O cone é um desenho de faixas com largura proporcional, piso de 12% para a faixa pequena não sumir, e o número sempre
  escrito. Clicar na faixa abre quem parou ali (Clientes já filtrado).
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
ligação** com a palavra da spec. "Ligar à venda" para pedido sem origem. "Unir com outra pessoa" mostra
as duas lado a lado, pede confirmação e avisa que não se desfaz. "Baixar os dados" gera um arquivo da pessoa.
"Esquecer esta pessoa" pede confirmação escrita, diz o que apaga (a ligação na Girumo) e o que não apaga (o contato no
Bling, na Yampi e no grupo). Unir, baixar e esquecer são só de quem tem `settings:connection`.

**O que provar.** Telefone aparece só para quem já o vê hoje em Contatos; nome com HTML é texto; pessoa juntada
(`merged_into`) abre a que ficou; loja B não abre pessoa da A pelo id.

---

## T4 — Tela Rastreamento

**Objetivo.** O quadro `Rastreamento`: o que está ligado, o que falta e a instalação.

**Regras de tela.** Uma linha por fonte (site, bio, links, chat, WhatsApp, Yampi, Bling, grupos, Instagram, Google) com
o último sinal em palavras ("há 3 minutos") e o que fazer quando parou. Páginas achadas no site, com o funil escolhido
num seletor e "não é da loja" para ignorar. Números da própria loja, domínios autorizados, domínio do pagamento e
formulários achados (cada um com liga e desliga). A linha de instalação para site sem chat; com o chat instalado, diz
que não falta nada. "Reprocessar 90 dias" é só do admin da Girumo.

**O que provar.** Quem não tem `settings:connection` vê e não muda; domínio colado com `https://` e barra vira host
limpo; página de outra loja não entra; salvar derruba o cache da loja na hora.

---

## T5 — Celular e avisos

**Objetivo.** O quadro `Celular` e os avisos que evitam prejuízo mais básicos.

**Como.** Resultados em 390 px com o cone, os quatro números e as vendas do dia primeiro. No sino
(`/api/notifications/alerts`): etiqueta sem sinal há 24 h numa loja que tinha visita todo dia; WhatsApp dos grupos
desconectado (o e-mail já existe; falta o sino e o aviso dentro do funil, que diz o que deixou de ser contado); Bling ou
Yampi sem sinal há 24 h com venda no período. Um aviso por
problema aberto, sem repetir; some quando volta.

**O que provar.** Loja nova ou parada não recebe aviso; fim de semana sem visita não vira alarme (compara com o mesmo
dia da semana); o aviso leva ao lugar certo da tela Rastreamento.

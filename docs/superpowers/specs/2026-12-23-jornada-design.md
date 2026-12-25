# Jornada: do primeiro clique até a venda paga, num lugar só — design

**Data:** 23/12/2026 · **Status:** aprovado em 24/12/2026 e entregue em 25/12/2026 (`docs/superpowers/plans/2026-12-23-jornada-resultado.md`).
**Índice do plano:** `docs/superpowers/plans/2026-12-23-jornada-00-indice.md` (contratos, ordem, regras). Onde os dois
divergirem em detalhe de implementação, vale o índice.
**Mockup (privado):** https://claude.ai/artifact/QT9PMF13Voj1FXcYEApWC9 — quatro páginas: "Funil e vendas" (Funil,
Clientes, Palavras, Públicos, Rastreamento, Celular), "Modelos de página" (Modelos, Editor, Produtos), "Como liga tudo"
(Hoje, Elo) e "O plano" (entregas, ordem, ideias). Valem a estrutura e os textos; o CSS vira classe do painel. Os números
do mockup são exemplo.
**Loja-piloto:** a mesma do chat do site. Nome, números e análise dela ficam nas notas privadas: este repositório é
público.

## Pedido

1. Uma feature que liga tudo dentro da Girumo: chat, páginas, cliques, grupos, WhatsApp e vendas (hoje pelo Bling e
   pela Yampi). Quem põe qualquer informação no site ou no domínio da loja entra no funil.
2. Rastrear desde o toque no link da bio e saber de onde veio cada cliente e o que mais vende: orgânico, pago e no
   total, até a palavra buscada no Google.
3. Uma tela geral de análise em forma de cone, com as vendas da loja toda ou por funil, página, campanha, palavra e
   produto.
4. Os desenhos do site da loja-piloto viram modelos **exatamente iguais**; o cliente troca foto, texto e cor. O texto
   de exemplo fica lá para ele editar.
5. Sugestões de melhoria em rastreio, conversão e públicos de Meta e Google, e ideias de funções a mais.

## A ideia em uma frase

Cada visita ganha um código. O código vai junto pela bio, pelo site, pelo chat, pelo link de pagamento e pela mensagem
do WhatsApp, até encontrar um telefone, um e-mail ou um pedido. A venda paga volta para o clique que a trouxe e, se a
pessoa aceitou, volta também para a Meta e para o Google.

## O que já existe e o que falta

| Peça | Hoje | Falta |
|---|---|---|
| Cadastro com anúncio | `site_captures` e `lp_captures` guardam UTM, `fbclid`, `fbc`, `fbp`; `attribution_report` casa por telefone ou e-mail na leitura | Só existe para quem deixou contato. A visita antes do cadastro não é vista |
| Chat do site | `w.js` já roda em todas as páginas da loja que tem o chat e guarda a origem 90 dias no navegador | A origem só sai do navegador quando a conversa termina |
| Link da bio | Conta visitas e toques por dia (`bio_contagens`) | Não liga o toque à pessoa |
| Links `/r/` e `/c/` | `link_click_events`, rodízio de grupo, código do Instagram (`?ig=`) | O clique não carrega a visita |
| Páginas v3 | `landing_pages`, 4 modelos, `POST /api/p/track` e `/lead` | Modelos próprios da Girumo, destino só grupo, sem produto, sem loja |
| Bling | Pedido vira venda com origem `anuncio`, `grupo` ou `sem_origem`; Purchase para a Meta | Só acha quem se cadastrou antes com o mesmo telefone. Itens e observação do pedido não são lidos |
| Yampi | Avisos de carrinho, pedido e pagamento em `yampi_events`; o UTM e o `metadata` do link chegam inteiros | UTM e `metadata` não são lidos. Catálogo e estoque também não |
| WhatsApp do atendimento | Número conectado só para mandar (Recuperar e Rastreio) | Toda mensagem recebida é descartada: a conversa nunca se liga à visita |
| Google Ads | Conexão OAuth da loja, conversão pelo servidor | Gasto e palavra não são lidos |
| Gasto em anúncio | `ad_spend`, digitado à mão | Leitura diária da Meta e do Google |
| Domínio próprio | Um endereço por loja (links, bio, páginas, rastreio de pedido) | O site inteiro da loja (raiz, produtos, blog) no domínio principal |

Medido em produção na loja-piloto: a maior parte do valor vendido fecha com a vendedora no WhatsApp e é digitada no
Bling sem nenhum rastro antes. **O elo que falta é visita → conversa → pedido.** Os números estão nas notas privadas.

## Como funciona

1. **Clique.** Anúncio, bio, busca do Google, grupo, Direct ou link mandado na conversa.
2. **Visita com código.** A etiqueta dá à pessoa uma chave aleatória; os cinco primeiros caracteres são o código curto
   (`7K3F2`). A visita guarda de onde veio, as páginas, os produtos, a sacola e o frete.
3. **Contato.** Formulário, chat, quiz, carrinho da Yampi ou conversa no WhatsApp: a visita ganha pessoa, e as visitas
   anteriores do mesmo navegador passam a ser dela.
4. **Pedido.** Yampi (o código vai no link de pagamento) ou Bling (telefone, e-mail ou código). O crédito é calculado e
   gravado na venda.
5. **O anúncio aprende.** Venda paga de quem aceitou volta para a Meta e para o Google com o valor certo.

## Decisões

| # | Decisão | Alternativas descartadas |
|---|---|---|
| D1 | **Chave própria, aleatória, guardada no navegador.** Nada de "impressão digital" do aparelho, IP ou user-agent guardados | Fingerprint: ilegal sem consentimento, instável e reprovado pelo iOS |
| D2 | **O medidor vai dentro do `w.js`**, que já está instalado. Loja sem chat usa `t.js`, com a mesma linha. Páginas da Girumo já saem com ele | Segundo script para o cliente instalar; Google Tag Manager (mais um painel e mais um bloqueio) |
| D3 | **Tabelas novas `journey_*`; nada do que existe sai.** `attribution_report`, a aba Anúncios e o Purchase do Bling seguem iguais até o novo provar que bate | Trocar as tabelas atuais (regressão certa no que já vende) |
| D4 | **Pessoas só se juntam por prova forte:** o mesmo telefone, ou o mesmo contato no Bling, na Yampi, no Instagram ou no WhatsApp. **E-mail nunca junta telefones diferentes** (é o da família ou o da loja), formulário aberto na internet nunca junta duas pessoas que já existem, e o mesmo aparelho não junta ninguém | Juntar por navegador: o celular da loja viraria "um cliente" com cem compras. Juntar por e-mail: quem digita o e-mail de outra pessoa ficaria com a história dela |
| D5 | **Crédito padrão: último clique que não seja direto, janela de 90 dias.** Um toque mostra o primeiro clique. Sem visita, a recompra herda a origem da primeira compra, com a etiqueta "recompra"; depois valem o grupo e o que a cliente contou | Modelos com peso por toque: ninguém confere no dedo, e a loja não decide verba com meio pedido |
| D6 | **O cone conta pessoas e é cumulativo:** cada faixa conta quem chegou ali ou passou dali. Venda sem visita medida fica ao lado do cone, com o valor, para o total bater com o Vendido | Contar quem comprou como se tivesse visitado: o cone ficaria bonito e falso |
| D7 | **O crédito fica gravado na venda e pode ser recalculado.** Muda, só aqui, a regra de 10/10 ("cálculo na leitura"): os eventos expiram em 90 dias, então calcular só na leitura perderia a história | Calcular sempre na leitura |
| D8 | **WhatsApp em três níveis.** (0) o código vai no fim da mensagem pronta e a vendedora cola na observação do pedido; (1) o número do atendimento ligado pela **API oficial, no mesmo número do aplicativo**; (2) a primeira mensagem de anúncio de clique para WhatsApp diz qual anúncio foi | Ligar o número principal da loja pela conexão não oficial (risco de banimento do número que vende) |
| D9 | **Palavra paga é certa, palavra de graça é estimada.** A paga vem por clique; a de graça vem do Search Console por página, sempre com "≈" | Mostrar palavra orgânica como certeza: o Google não informa quem buscou |
| D10 | **Gasto do Google pela conexão que já existe; gasto da Meta pela Zernio**, que a Girumo já usa no Instagram | App próprio da Meta com permissão avançada: revisão e verificação de empresa antes do primeiro número |
| D11 | **Medir é uma coisa, anunciar é outra.** Medir a própria loja usa aviso e saída simples. Com o aviso ligado, visita só vira público ou conversão com "pode". Quem disse "só medir" não sai em caso nenhum. Venda de quem nunca abriu o site segue a escolha da loja, que hoje já é avisar a Meta | Um "aceito tudo" só |
| D12 | **Públicos começam por exclusão** (quem já comprou, quem já está no grupo) | Começar por semelhantes: conta pequena não tem lista grande o bastante |
| D13 | **Um emissor só de conversões**, com fila, repetição e uma chave por pedido. Os emissores de hoje passam para ela loja por loja | Mais um emissor ao lado dos três que existem (contagem em dobro) |
| D14 | **Modelo = página pronta no servidor, com o CSS original e o conteúdo em campos.** Mesma receita do link da bio e do rastreio de pedido: HTML montado no servidor, script e estilo só com nonce | Montar com as seções da v3 (não fica igual); construtor livre de arrastar (o cliente quebra o desenho) |
| D15 | **`site_pages` é tabela nova**, com um endereço por página dentro da loja. `landing_pages` continua no ar, editável, sem migração forçada | Esticar `landing_pages`: endereço único no mundo, destino obrigatório em grupo |
| D16 | **Nome, preço, estoque e link vêm da Yampi e não se digitam.** A loja edita só o texto de vitrine | Preço digitado na página: um dia a página promete um valor e cobra outro |
| D17 | **O pagamento continua na Yampi.** A sacola é da página; o botão leva os itens para o checkout | Checkout próprio (dinheiro, antifraude e nota são outro produto) |
| D18 | **O site inteiro pode morar no domínio principal da loja**, escolhido pelo lojista. O site atual da piloto fica no ar até a versão nova bater em tudo | Trocar o site no primeiro dia |
| D19 | **Liberação por loja** (`journey_enabled`), ligada pelo admin; a piloto primeiro | Ligar para todos sem ninguém ter olhado |
| D20 | **Prazo de guarda:** evento 90 dias, visita 400 dias, venda sempre. "Esquecer esta pessoa" apaga a ligação com ela | Guardar tudo para sempre |
| D21 | **Link de dentro não muda a origem.** Botão da bio, link do chat ou menu do site com UTM própria continua a mesma visita; o crédito fica com quem trouxe a pessoa | Toda UTM abre visita nova: o link do chat tomaria o crédito do anúncio |

## O que cada número quer dizer

| Nome na tela | Regra |
|---|---|
| Visitaram | Pessoas com visita medida no período, mais quem comprou no período e tem visita medida antes. Pessoa conhecida conta uma vez, mesmo em dois aparelhos; anônima conta por navegador |
| Mostraram interesse | Viram um produto, deram play num vídeo, responderam o chat, puseram na sacola, calcularam frete ou tocaram num botão de compra ou de WhatsApp |
| Deixaram contato | A loja tem telefone ou e-mail: formulário, chat, quiz, carrinho da Yampi ou conversa ligada |
| Fizeram pedido | Pedido aberto ou pago no Bling ou na Yampi. O mesmo pedido nos dois conta uma vez |
| Pagaram | Pedido em situação de venda no Bling; em loja sem Bling, venda lançada à mão ou paga na Yampi. Cancelado sai |
| Vendido | Soma dos pedidos pagos, lida da mesma lista de vendas que a Girumo já mostra: bate no centavo por construção |
| Origem conhecida | Parte do vendido com crédito diferente de "sem origem", aberta em confirmada, pelo telefone e contada pela cliente |
| Retorno | Vendido pela origem dividido pelo gasto dela |

**Certeza de cada ligação**, sempre visível na ficha da pessoa:

| Certeza | Como a venda achou a visita |
|---|---|
| Confirmada | Código no link de pagamento da Yampi, código na mensagem ou na observação do pedido, link único do Direct, conversa ligada pelo número oficial |
| Pelo telefone | O telefone ou o e-mail do pedido é o mesmo do cadastro, do chat ou do carrinho |
| Contada pela cliente | A vendedora marcou "como conheceu a loja" |
| Sem origem | Nada disso. Aparece com o valor, nunca escondida |

**Ordem do crédito quando não há visita:** a origem da primeira compra da mesma pessoa ("recompra"); entrada num grupo
antes do pedido; o que a cliente contou; já estar num grupo da loja no dia da compra, quando não se sabe a data da
entrada (V5); "sem origem".

## Funis prontos

Cada página pertence a um funil. Página feita na Girumo já nasce no funil do modelo; página de fora é achada sozinha
pela etiqueta, e a loja só diz o funil. A mesma pessoa pode passar por mais de um: por funil a soma pode passar do
total, e a tela diz isso.

| Funil | Faixas do cone |
|---|---|
| Loja toda | visitaram → mostraram interesse → deixaram contato → fizeram pedido → pagaram |
| Grupo VIP | abriram a página → deixaram o WhatsApp → foram para o grupo → entraram no grupo → compraram |
| WhatsApp 1 a 1 | abriram a página → falaram com o chat → chamaram no WhatsApp → abriram pedido → pagaram |
| Loja com checkout | abriram a loja → viram um produto → puseram na sacola → foram para o pagamento → pagaram |
| Catálogo | abriram o catálogo → viram um produto → tocaram no WhatsApp → deixaram contato → compraram |
| Quiz | abriram o quiz → responderam tudo → deixaram o WhatsApp → fizeram pedido → pagaram |
| Link da bio | abriram a bio → tocaram num botão → deixaram contato → fizeram pedido → pagaram |

Até cinco funis próprios por loja (por exemplo, uma data comemorativa), com as faixas da Loja toda e só as páginas
escolhidas.

## Telas

Tudo em **Resultados**, com as abas Funil, Clientes, Anúncios, Palavras, Públicos e Rastreamento. A Visão geral atual
passa a ser a segunda parte da aba Funil; `/painel/resultados/anuncios` continua no mesmo endereço.

- **Funil** (quadro `Main`): período, crédito (último ou primeiro clique), quatro números, escolha do funil, cone com a
  porcentagem que seguiu e o custo por pessoa, quem parou em cada faixa, vendas por dia e a tabela por origem, página,
  campanha, palavra ou produto. Baixar planilha.
- **Clientes** (`Clientes`): busca por nome, telefone ou código; a linha do tempo de cada pessoa, com a certeza de cada
  ligação; "Ligar à venda" para pedido sem origem; baixar e esquecer os dados da pessoa.
- **Palavras** (`Palavras`): palavra paga e de graça lado a lado, com posição, cliques, contatos, vendido e retorno, e
  três recomendações escritas a partir dos números.
- **Públicos** (`Publicos`): listas prontas que se atualizam todo dia, o que é avisado à Meta e ao Google e a qualidade.
- **Rastreamento** (`Rastreamento`): cada fonte com o último sinal, o que fazer para enxergar mais vendas, páginas
  achadas no site e instalação.
- **Celular** (`Celular`): o cone e a lista do dia em 390 px.
- **Páginas** (`Modelos`, `Editor`, `Produtos`): galeria de modelos, editor com o desenho travado e produtos da Yampi.

Gasto e retorno só aparecem para quem tem `ads:manage`, como na aba Anúncios. A vendedora não vê os Resultados: ela tem
a busca do código e "Ligar à venda" dentro de Vendas.

## Modelos de página

O site da piloto já separa conteúdo de desenho (o texto entra em lugares marcados). O modelo segue a mesma ideia: HTML
e CSS iguais aos originais, cada texto, foto e cor num campo com limite.

| Modelo | Funil | O cliente troca | Travado |
|---|---|---|---|
| Grupo VIP | Grupo VIP | faixa, título, texto, benefícios, fotos, botão, cor | ordem, tipografia, espaços |
| Atendimento | WhatsApp 1 a 1 | título, provas, vídeos, passos, chat usado | ordem, carrossel, posição do chat |
| Loja com sacola | Loja com checkout | destaque, produtos e ordem, vídeos, perguntas | cartão do produto, sacola, frete |
| Página do produto | Loja com checkout | textos de vitrine, vídeo, o que vem, idades | preço, estoque e link (Yampi) |
| Oferta com checkout | Loja com checkout | até quatro produtos, prova, garantia | bloco de pagamento |
| Catálogo | Catálogo | produtos, categorias, mensagem do WhatsApp | grade, filtro |
| Quiz | Quiz | perguntas, respostas, kit indicado | barra de progresso, uma pergunta por tela |
| Início da loja | Loja toda | destaque, categorias, vídeos, endereço | ordem das partes |
| Links da bio | Link da bio | já existe no link da bio | — |
| Blog | Busca de graça | textos, capa, produto ligado | tipografia, índice, "continue lendo" |

**"Exatamente igual" tem medida.** Com o conteúdo original, o modelo e a página original são fotografados em 360, 390,
768 e 1280 px; a diferença tem de ficar abaixo de 0,5% dos pontos, e cada ponto diferente explicado. Mesma fonte, mesmo
movimento, mesmo tempo. Sem isso o PR do modelo não sobe.

**O que muda de propósito:** nome da loja, logo, CNPJ, endereço, WhatsApp e cor saem dos dados da loja, uma vez só para
todas as páginas. Vídeo entra por link (YouTube, Vimeo ou arquivo já hospedado): a Girumo não recebe envio de vídeo.

**Exemplo não vai ao ar.** O texto de exemplo fica no editor e pode ser publicado como está, com duas exceções:
- foto de exemplo leva a etiqueta "exemplo" e trava a publicação até ser trocada (não é justo a foto de uma loja, ou o
  rosto da dona dela, aparecer no site de outra);
- frase com número ou promessa ("mais de X revendedoras", "entrega em 24 horas") pede um "é verdade na minha loja"
  antes de publicar.

## Melhorias de resultado

**Rastreio**
1. Código na mensagem do WhatsApp e no link de pagamento: é o que liga a venda que hoje não tem rastro.
2. Ler o que a Yampi já manda no aviso: UTM do anúncio, página de onde saiu e, por item, link de compra, estoque, peso e
   medidas. O dado já está guardado e ninguém lê; é o ganho mais rápido.
3. Ligar o cadastro à visita pelo `fbp`, que o site já envia, sem mexer no site.
4. Número do atendimento pela API oficial no mesmo número do aplicativo: a conversa se liga sozinha, o aplicativo da
   vendedora continua igual, e o anúncio de clique para WhatsApp passa a dizer qual anúncio foi.
5. Itens e observação do pedido do Bling, para saber qual produto cada origem vende.
6. Cidade e estado da visita (sem guardar IP) e do pedido.
7. **Id do anúncio no link, não só o nome** (`ad_id={{ad.id}}`). O nome que a Meta põe no link é o do dia da publicação:
   anúncio renomeado perde a ligação com o gasto. O gerador de link já sai com os dois.

**Conversões para os anúncios**
1. Avisar quatro momentos, não um: deixou contato, contato bom, pedido aberto e venda paga. O anúncio aprende mais cedo.
2. Valor real em cada venda e, quando a loja quiser, valor pela margem do produto.
3. **Retorno com o imposto dentro.** O Gerenciador da Meta mostra o gasto sem os 12,15% de imposto cobrados desde janeiro
   de 2026: R$ 100 de anúncio custam R$ 113,83. A loja põe a taxa uma vez e o retorno passa a ser o de verdade.
4. Mandar o clique original (`fbc`, `gclid`, `gbraid`, `wbraid`) junto com telefone e e-mail em hash.
5. Uma chave por pedido: Yampi, Bling e pixel nunca contam a mesma venda duas vezes.
6. Enviar em até 7 dias (limite da Meta) e lote sem evento torto: um evento inválido derruba o lote inteiro.

**Públicos**
1. Exclusões primeiro: quem comprou nos últimos 60 dias e quem já está no grupo param de ver o anúncio de conquista.
2. Volta ao carrinho, ao kit visto e ao frete calculado, só com quem aceitou.
3. Melhores clientes (acima do valor que a loja definir) como base de semelhantes na Meta.
4. No Google, lista de conta pequena serve para observar e excluir; segmentar só por ela pede histórico e gasto que a
   conta ainda não tem. A tela diz isso em vez de prometer.

**Conversão na página**
1. Frete antes de pagar e aviso de quem calculou e saiu.
2. Dado estruturado de produto, perguntas e loja, mapa do site e título por página, para a busca de graça.
3. Teste A/B de título e botão com o vencedor decidido por venda, não por clique.

## Ideias a mais (por impacto, para decidir depois)

1. **"Quem é essa pessoa?"** — a vendedora cola o código ou o telefone e vê o que a cliente olhou antes de responder.
2. **Resumo da segunda** no e-mail que a Girumo já manda nesse dia, e no painel: quanto vendeu, o que mais trouxe venda e
   onde pôr a verba. No WhatsApp do dono só depois do número oficial (mensagem automática não sai de número comum).
3. **Avisos que evitam prejuízo:** etiqueta parou, WhatsApp caiu, anúncio gastando sem venda há 3 dias, estoque zerado
   em produto anunciado.
4. **Tempo de resposta da vendedora** e quanto cada hora de espera custa em venda (só com o número oficial).
5. **Nota do contato** (revende, orçamento, kit visto, voltou ao site) para a vendedora chamar primeiro quem compra.
6. **Quanto vale um cliente por origem:** recompra e valor em 90 e 180 dias por canal.
7. **QR com origem** para balcão, sacola e etiqueta de envio; cupom por origem para live e influenciadora.
8. **Produto muito visto e pouco comprado**, com a causa provável (preço, frete, estoque).
9. **Lucro por origem**, com o custo do produto: verba pelo que sobra, não pelo que fatura.
10. **Gerador de link padrão**, para nenhum link sair sem origem.
11. **"Como conheceu a loja?"** em um toque no pedido, quando não há rastro.
12. **Mapa de vendas por cidade**, para escolher onde anunciar.

Nenhuma ideia manda mensagem no privado de quem não falou com a loja, põe pessoa em grupo pelo número ou troca de
número para escapar de bloqueio.

## Privacidade e segurança

- **Dado mínimo:** evento sem nome, telefone, e-mail, IP nem user-agent; endereço sem o que vem depois do `?`. Contato
  passa por rota separada. E-mail só em hash.
- **Aviso de cookies** com duas escolhas de mesmo peso, "Pode" e "Só medir a visita". Sem resposta, mede e não anuncia.
  Medição da própria audiência se apoia em interesse legítimo com transparência; anúncio, em consentimento (guia de
  cookies da ANPD). O texto do aviso e da política passa pelo jurídico da loja antes de ligar.
- **A chave pública não dá poder:** quem forja evento não cria venda, não lê nada e não vê outra loja. Origem do site
  conferida, tetos por IP e por loja, robô fora.
- **Banco:** RLS e policy de leitura por loja em toda tabela, escrita só do servidor, filtro por `tenant_id` em toda
  consulta. Gasto e público sem policy para `authenticated`.
- **WhatsApp:** da mensagem recebida lê-se só o código e o anúncio de origem, em memória. O texto não é guardado nem vai
  para log. Nada é enviado pela Jornada.
- **Direitos da pessoa:** baixar e esquecer, na ficha dela.

## Limites que não dá para prometer

- **Palavra de graça por pessoa:** o Google não informa. Sempre estimativa.
- **Palavra do anúncio:** a certa em cada clique é a palavra que a loja comprou. O texto exato que a pessoa digitou o
  Google só entrega somado por dia, sem dizer quem clicou. Campanha sem palavra (Performance Max) mostra só a campanha.
- **iPhone:** o Safari apaga em 7 dias o que um script grava num site de fora. Nas páginas da Girumo no domínio da loja
  dura mais. Depois do contato, o telefone resolve.
- **Trocou de aparelho ou saiu do navegador do Instagram antes de deixar contato:** são duas visitas até o telefone
  juntar.
- **Bloqueador de anúncio** pode barrar a etiqueta em site de fora.
- **Usuário do WhatsApp sem número à mostra:** a conversa pode chegar só com o identificador; o código na mensagem é o
  que liga.
- **Venda que ninguém registra** no Bling nem na Yampi não existe para a Girumo.

## Fora de escopo nesta série

Modelo de crédito com peso por toque; leitura do conteúdo das conversas; construtor livre de páginas; checkout próprio;
marketplaces; gasto de TikTok, Kwai e Pinterest (a origem deles aparece, o gasto não); CRM.

## Riscos

| Risco | O que segura |
|---|---|
| Etiqueta atrapalhar o site do cliente | Tudo em `try/catch`, teto de tamanho no CI, sem mexer no DOM além do link tocado; desliga pelo painel em até 5 minutos |
| Contar a venda duas vezes (Yampi e Bling) | Uma linha por pedido, casada por número, telefone e valor; teste com os dois na mesma loja |
| Juntar duas pessoas | Só prova forte junta; e-mail não junta telefones, formulário público não junta ninguém, telefone da própria loja e chave usada por muita gente ficam de fora |
| Número da tela diferente do Bling | O relatório parte da lista de vendas de hoje; aceite da entrega 1: igual, no centavo, em 90 dias |
| Dois Leads por cadastro nas páginas novas | O link do grupo fica calado quando o clique vem de um cadastro que já avisou a Meta |
| Cópia do desenho entre lojas | A loja-piloto autoriza por escrito; foto e nome dela não saem no exemplo |
| Conexão não oficial do número que vende | O caminho recomendado é o oficial; o outro só com aviso claro e escolha da loja |
| Banco crescer ou tela lenta | Evento 90 dias, teto de páginas por loja, limpeza diária; o cone de 90 dias com 100 mil visitas levou 0,9 s num ensaio local |

## O que depende do Igor

1. Aprovar este plano, o mockup e a ordem das entregas.
2. Provas da fase 0 que pedem conta ou aparelho do Igor: número de teste na API oficial, conta de anúncios na Zernio,
   acesso no Search Console e dois minutos com um iPhone. Nenhuma segura as entregas 1 e 2.
3. Confirmar com a loja-piloto o uso do desenho como modelo.
4. Preço: a recomendação é ligar só na piloto por 30 dias e decidir com o resultado na mão. Sugestão de partida: Funil,
   Clientes e Rastreamento em todos os planos; Palavras, Públicos e site no domínio principal como adicional.

## Fontes conferidas em 23 e 24/12/2026

- Meta: [API de Conversões](https://developers.facebook.com/documentation/ads-commerce/conversions-api/using-the-api),
  [conversões por mensagem](https://developers.facebook.com/documentation/ads-commerce/conversions-api/business-messaging),
  [públicos personalizados](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/guides/custom-audiences),
  [identificador de usuário do WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids)
- WhatsApp oficial no mesmo número do aplicativo: [Zernio](https://zernio.com/blog/whatsapp-coexistence),
  [conexão](https://docs.zernio.com/platforms/whatsapp/connect), [preço](https://docs.zernio.com/pricing/whatsapp),
  [países sem suporte](https://www.alibabacloud.com/help/doc-detail/2990523.html) (Nigéria e África do Sul)
- Google: [Data Manager para listas](https://developers.google.com/ads/blog/posts/2026/03/changes-to-customer-match-support-in),
  [requisitos de listas](https://support.google.com/adspolicy/answer/6299717?hl=en),
  [palavra por clique](https://developers.google.com/google-ads/api/fields/v26/click_view),
  [limites do Search Console](https://developers.google.com/search/blog/2022/10/performance-data-deep-dive)
- Safari: [cookies e subdomínios](https://webkit.org/blog/11338/cname-cloaking-and-web-privacy/) ·
  ANPD: [guia de cookies](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/processo-guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf)
- Imposto nos anúncios da Meta: [Convergência Digital](https://convergenciadigital.com.br/governo/reforma-tributaria-dona-do-instagram-e-facebook-inclui-cbs-e-ibs-na-nota-fiscal/),
  [Tecnoblog](https://tecnoblog.net/noticias/meta-decide-repassar-os-custos-com-impostos-no-brasil-para-os-anunciantes/) ·
  Nome congelado no link: [Meta](https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/url-tags-for-tracking)
- Yampi: [avisos](https://docs.yampi.com.br/api-reference/introduction-webhook),
  [produtos](https://docs.yampi.com.br/api-reference/catalogo/produtos/listar-produtos),
  [frete](https://docs.yampi.com.br/api-reference/logistica/calcular-frete/simular-frete-de-um-pedido),
  [limite de consultas](https://docs.yampi.com.br/api-reference/rate-limit/introduction)
- Vercel: [domínio raiz e DNS](https://vercel.com/docs/platforms/multi-tenant-platforms/configuring-domains),
  [redirecionamento do par com `www`](https://vercel.com/docs/rest-api/projects/add-a-domain-to-a-project) ·
  Safari e prévia sem script: [WebKit 218086](https://bugs.webkit.org/show_bug.cgi?id=218086)

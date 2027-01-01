# Jornada — resultado da série

**Data:** 25/12/2026, em dia em 30/12/2026 · **Estado:** tudo o que o índice previa está na `main` e no ar. O que falta depende de conta
conectada, de venda de verdade ou de alguém da loja.

> Índice e contratos: `2026-12-23-jornada-00-indice.md`. O contrato vivo de cada peça é a passagem dela em
> `apps/web/system/jornada/<PR>.md`: onde ela e o índice divergirem, vale a passagem.
> Sem dado de cliente aqui: nome da loja-piloto, números e textos ficam nas notas privadas.

## O que entrou

| Entrega | Peça → PR |
|---|---|
| 1. De onde vem cada venda | J1 #700 · J2 #699 · J3 #703 · J1b #724 · J4 #709 · J4b #730 #734 · J5 #714 · J6 #717 · V1 #708 · V2a #710 · V2b #715 · V2c #723 · V2d #746 #748 · V3 #719 · V4 #780 · V5 #854 · V6 #859 #862 · V7 #973 · V8 #987 · link para postar (F30) #972 · T1 #712 · T2 #718 · T3 #731 · T4 #726 · T5 #735 |
| 2. Modelos e loja | M1 #702 · M2 #704 · M3 #722 · M4 #728 · M5a #741 · M5b #742 · M6 #740 · M7 #713 · M8 #743 · M9a #729 · M9b #753 · M10 #767 · M10b #779 · M11 #776 · M12 #747 · M13 #739 · M14a #720 · M14b #738 · M15 #789 · M16 #732 · M16b #766 · M16c #774 · M17 #775 · avisos ao publicar #763 · página de texto #826 |
| 3. Verba no lugar certo | G1a #716 · G1b #737 · G2 #768 · G3 #765 · G4 #777 · campanha pelo conjunto #770 · C1 #745 · C2a #764 · C2b #771 · C2c #788 #793 #799 · C3 #772 · C4 #783 · C5 #781 · C5b #796 · retorno por rede e nome da campanha (T6 a T11) #950 #951 #952 #953 #955 #956 #959 |
| 4. Atendimento e extras | W0 #773 · W0b #787 · W1 #782 · W2 #792 · X1 #727 · X2 #751 · X3 #749 · X4 #769 |
| Igual à página original (F1 a F7) | #804 a #853, com o arquivo `F<n>-*.md` de cada assunto |
| Igual no que não se vê (F8 a F12) | o que o buscador lê #865 · ícone do site #868 · título do produto no Google #869 · quiz com o texto de cada situação #872 · descrição de cada foto do produto #873 |
| No domínio da loja, com o site dela na frente (F15 a F29, F34 a F36) | endereços que a Girumo atende #925 #926 #927 · produto no endereço de sempre #924 · chat no botão #928 · um aviso só por cadastro #929 · a cópia sabe quando mudou #930 · blog: feed, mapa e aviso aos buscadores #931 #932 · uma página por produto no catálogo #934 #935 · nome do trecho #936 · imagem do link do blog #937 · capa do vídeo #938 · cores e janelas em todo navegador #940 #941 · borda do celular #944 · link e dados da loja #945 · detalhes do celular #988 · filtro do catálogo na hora (`F35-filtro-na-hora.md`) · o mês vira sozinho em todo texto #991 |
| Acertos | A1 #785 #790 #798 #801 #803 · produto que vende sem estoque #797 · loja nova nasce com as páginas #800 · política da Girumo #786 · texto da política ao ligar uma lista (F13) #874 · aviso ao desconectar ou trocar a conta do Google (F14) #875 · prévia do editor à vista (F25) #939 · nome da transportadora (F31) #975 · por que o frete não saiu (F32) #984 · frete na tela de pagamento (F33) #985 |

## Como cada coisa nasce, e onde liga

Tudo o que manda dado para fora ou usa o número da loja nasce desligado, loja por loja.

| O quê | Nasce | Onde liga | Antes de ligar |
|---|---|---|---|
| Páginas prontas (`site_enabled`) | ligado em todas as lojas | admin da Girumo | nada; a loja publica quando quiser |
| Medição (`journey_enabled`) | desligado | admin, cartão Jornada; depois a loja instala por Resultados › Rastreamento | a política de privacidade da loja dizer que mede |
| Frete na página | "O frete aparece na tela de pagamento" | não liga: a Yampi recusou o pedido de teste (P10) | uma loja sem cálculo próprio pedir. Os dois caminhos estão em `F33-frete-no-pagamento.md` |
| Domínio principal da loja | não existe | Configurações › Conexão › Domínio do site | endereços antigos cadastrados, e foto e vídeo fora do domínio que vai mudar |
| Domínio com o site da loja na frente | nenhum endereço | `custom_domains.front_paths`, por SQL (sem tela); a lista vazia devolve tudo ao site da loja em cerca de 1 minuto | o site da loja saber buscar a página (`F15-site-na-frente.md`) e a página da Girumo igual à dela |
| Anúncios da Meta (gasto) | desligado | admin, "Anúncios da Meta"; depois a loja conecta em Resultados › Anúncios | preço da Zernio depois de 31/12/2026 (`G2.md`) |
| Busca de graça (Search Console) | desligado | Resultados › Rastreamento | a Girumo ligar a API no Google, uma vez só; e o dono da propriedade somar o e-mail leitor (`G3.md`) |
| Aviso de cookies | desligado | Resultados › Rastreamento | jurídico da loja aprovar o texto (`C1.md`) |
| Conversões pela regra nova e públicos | desligado | Resultados › Públicos | a política de privacidade da loja contar o que sai: a folha de ligar uma lista dá o texto (`F13-*.md`). `C5.md`, listas de passos. Se a Yampi já avisa a Meta, marcar isso antes |
| WhatsApp do atendimento | desligado | admin; depois Resultados › Rastreamento | teste de `W1.md` com um número que não seja o da loja |

## Provas da fase 0

| ID | Resultado | Evidência |
|---|---|---|
| P1 | **Confirmado pela documentação**, não provado com número. As listas de transmissão daquele número ficam só para leitura, o WhatsApp para Windows para, e o aplicativo precisa ser aberto a cada 14 dias | roteiro da P1 e os 7 passos de `W1.md` |
| P2 | não provado: falta ligar a Search Console API no projeto da Girumo no Google, e depois uma propriedade com o e-mail leitor | `G3.md`, "Conferir na primeira loja ligada" |
| P3 | **Confirmado de ponta a ponta.** Um carrinho de verdade voltou da Yampi com o código da visita, e as visitas da pessoa se juntaram. Em 26/12/2026 voltou também um pedido **pago**: link do grupo no Instagram, quiz, contato, pagamento e venda num rastro só, com certeza confirmada. Em 28/12/2026, um pedido de teste saiu de uma página da Girumo no domínio da loja: chegou à Yampi, ao Bling e ao funil numa venda só, com a origem confirmada e o preço igual ao da página. No dia seguinte saiu dali a primeira compra **paga** de cliente: link da bio, vídeos, frete, sacola e cartão, numa visita só | `V2b.md`; `journey_sale_credits`, `certainty = 'confirmada'` |
| P4 | não provado: falta a primeira conta conectada. Meta de diferença: até 1% em 7 dias, sem imposto | `G2.md` |
| P5 | não provado no iPhone | nada depende dela |
| P6 | **Em parte.** Os itens vêm em todo pedido. O número da loja no Bling **não** é o do pedido da Yampi, então o par sai por telefone, valor e data, e quase todos acham o dele. A observação veio vazia em todos os pedidos lidos: ninguém na piloto escreve nela, e o código colado à mão ainda não apareceu | `V2c.md`; contagens em `journey_sources`, fonte `detalhe` |
| P7 | **Confirmado:** o catálogo inteiro da piloto foi lido em 1 s, sem campo estranho | `M7.md` |
| P8 | **Confirmado** na primeira conta ligada: palavra por clique, custo por palavra e termos pesquisados, dia a dia. A soma ainda não foi comparada com o painel do Google | `G1b.md` |
| P9 | **Confirmado** na primeira loja que ligou: a conexão que ela já tinha criou e encheu as listas, e o Google reconheceu mais de 90% das pessoas em cada uma, duas a três horas depois do envio. Abaixo de 100 pessoas a lista fica como pequena e ninguém é mandado. Conta nova ou de gasto baixo só pode excluir e observar | `C3.md` |
| P10 | **Reprovada** em 30/12/2026. A Yampi não calcula em cima de um pedido de teste já cancelado: "Pedido inválido para realizar nova cotação de frete", em três CEPs. Vale a reserva: o frete aparece na tela de pagamento | `F32-motivo-do-frete.md`, `F33-frete-no-pagamento.md` |
| P11 | **Não dá para desfazer.** No Google o pedido cancelado passa a valer zero e continua contado; na Meta fica como foi | `C2a.md` |
| P12 | **Eram duas políticas.** O #798 deixou uma só no domínio de links; falta olhar o cabeçalho de um link de loja no ar | `A1-csp-dos-links.md` |

## O que ainda não foi visto funcionando de verdade

- Venda ligada pelo código do anúncio (W0). A venda paga ligada pelo código da visita foi vista em 26/12/2026 (P3).
- Venda de WhatsApp ligada pelo código que a vendedora escreve na observação do Bling (depende de a equipe escrever).
- Brinde da Yampi com a regra **ativa** (só foi lida desligada).
- Contato digitado num formulário de site (J4b), e a etiqueta ao lado do pixel e do GTM da própria loja.
- Tudo o que passa pela Zernio (G2, C4, C5b, W0b, W1, W2).
- Uma campanha usando uma lista do Google (passo 7 de `C3.md`). A entrada e a saída de pessoas já foram vistas, sem erro.
- O aviso aos buscadores (F20) no domínio de uma loja: ele só sai pelo botão Publicar, e desde que o domínio entrou as
  páginas foram gravadas direto no banco.

## Decisões que valem daqui para a frente

- **O site da loja pode ficar na frente.** A loja que já tem site não precisa apontar o domínio: o site dela busca na Girumo só
  os endereços da lista, guarda a cópia e responde com a página dele se a Girumo falhar (`F15-site-na-frente.md`).
- **Retorno de anúncio só conta a rede com conta lida** (`T6-retorno-por-rede.md`), e período que começa antes da medição diz
  isso em vez de inventar custo por pessoa (`T9-medida-desde.md`).
- **Só o domínio principal da loja entra no Google.** Em `www.girumo.com.br/s/…` e no domínio de links a página é `noindex`.
- **A página pública responde `no-store`** porque o nonce muda a cada pedido. O conteúdo sai de um cache de 5 minutos;
  produto, estoque e brinde são lidos na hora. Teste que grava direto no banco lê o valor velho: salvar pela rota.
- **Número na página é número de verdade:** estoque, "tantas pessoas viram", frete e brinde só aparecem quando existem, e
  o que é promessa pede a confirmação da loja ao publicar.
- **Quem publica fica sabendo do que falta** (`avisos-ao-publicar.md`), sem travar.
- **Mudou a regra do crédito, ou o que ela lê?** Subir `REGRA` em `lib/jornada/vendas/credito.ts`: o cron refaz todas as
  vendas da loja uma vez, sem migração (`V5-comprou-no-grupo.md`). **Até quando a visita conta** mora em dois lugares, o
  crédito e o funil do banco: os dois mudam juntos (`V8-visita-ate-o-pedido.md`).
- **Todo envio à Meta ou ao Google passa por `podeSair`** (C2a). Arquivo novo que fale com eles sem perguntar reprova.
- **Mudou o que sai numa lista de clientes?** O texto da política na folha de ligar muda no mesmo PR (`F13-*.md`).
- **A conexão do Google Ads serve a tudo:** chats, gasto, palavras, avisos de venda e listas. Peça nova que passe por ela
  entra também na pergunta do "Desconectar" (`F14-*.md`).
- **O número que vende não entra na conexão não oficial** (D8 da spec).
- **Campo novo de promessa** precisa aparecer na página como a folha de publicar diz (`folha-como-a-pagina.test.ts`).

## Comparar um modelo com a página original

O `infra/scripts/comparar-modelo.mjs` mede foto, tamanho e lugar de cada bloco, parado e no topo. Ele **não vê**, e foi
onde sobrou diferença:

- movimento (roda com movimento reduzido), o que aparece ao rolar e a barra fixa;
- o que abre depois do toque: gaveta, vídeo, menu, CEP;
- larguras entre o celular e o computador, e o celular mais estreito que 390 px;
- nome de produto com palavra comprida, e o que o site da frente põe por cima da página (o balão do chat);
- frases que só o script escreve, e as telas de falha;
- produto esgotado, um tamanho só, brinde ligado;
- cor clara sobre clara: branco e off-white passam pelo mesmo limiar;
- o que não está na tela: descrição das fotos, título e dados para o buscador, ícone.

Comparar peso só com os dois lados comprimidos: o servidor local não comprime.

## Deixado de fora, medido

- O corte "Palavra" do Funil usa a chave antiga (sem tirar acento). Em produção as duas dão os mesmos grupos.
- Visita que chega de aplicativo (`android-app://…`) conta como direta. Nenhuma conversa do chat guardou uma entrada dessas.
- Frete calculado na página pelo Melhor Envio ou por um pedido em rascunho na Yampi (só se uma loja sem cálculo próprio
  pedir: `F33-frete-no-pagamento.md`), volta da conversa do WhatsApp para a Meta, e envio de vídeo para a biblioteca (hoje é link).

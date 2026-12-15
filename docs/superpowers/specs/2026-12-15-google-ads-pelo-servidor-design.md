# Conversão do Google Ads pelo servidor (chat do site)

## Problema
Hoje a página da loja dispara a conversão do Google pela tag
(`gtag('event','conversion',{ send_to, transaction_id: <evento da conversa> })`). Com bloqueador de
anúncio ela se perde. O Lead do Meta já sai pelo servidor (`lead-meta.ts`); o do Google não.

## Decisão: Data Manager API com conta de serviço
`POST https://datamanager.googleapis.com/v1/events:ingest`, escopo `https://www.googleapis.com/auth/datamanager`.

- Pela documentação, não pede developer token (a confirmar no primeiro envio real).
- A loja só adiciona o e-mail da conta de serviço do Girumo como usuária da conta dela no Google Ads.
- O fluxo OAuth com consentimento de cada loja pediria verificação do app pelo Google.

A credencial é a variável `GOOGLE_ADS_SERVICE_ACCOUNT_JSON` (JSON da chave, cru ou em base64). Sem ela,
ou sem conta configurada no chat, nada é enviado (entra "apagado").

## O que sai
Só o id do clique (`gclid`), o id da conversa (`transactionId`) e a data e hora. Nenhum dado da pessoa,
nem em hash. Só envia se a sessão tem `gclid` (sem ele não há como atribuir).

## Deduplicação
Pelo `transactionId` (o `event_id` da sessão, o mesmo da tag) dentro da mesma ação de conversão. Por isso
a ação configurada no chat tem de ser a da tag do site. É o recurso "multi-source conversions", em beta:
a rota por API pode exigir liberação da conta pelo Google, e a fonte nova passa 14 dias só em relatório
antes de valer para lance.

Alternativa quando a conta não tem a liberação: uma ação de conversão de importação, marcada como
secundária, para não contar em dobro.

## Ajuste e carimbo
`ajustes.googleAds = { conta, conversao }` (conta: 10 dígitos; conversão: id numérico), só do servidor:
nunca vai para o documento público nem para o widget. `chat_sessions.gads_sent_at` é carimbado só quando o
Google aceitou.

## Risco conhecido: a conta de serviço é uma só para todas as lojas
Como a credencial é da plataforma, qualquer loja que digitar o ID de uma conta do Google Ads que já deu
acesso ao Girumo consegue mandar conversão para ela. O estrago é limitado: o Google só atribui com um
clique daquela conta, e o chat público da loja dona já aceita conversa de qualquer pessoa. Antes de abrir
o chat para mais lojas, é preciso amarrar cada conta do Google Ads a uma loja só (recusar no salvar a
conta que já está em chat de outra loja). Hoje o chat está ligado em uma loja-piloto: fica como
pendência, não como bloqueio.

## Tela
A aba Instalar do chat ganhou o bloco "Google Ads" no passo "Anúncios e pixel". Ele só aparece quando
esta instalação do Girumo tem a credencial (`GET .../instalacao` devolve `googleAds.contaDeServico`, o
e-mail da conta de serviço; a chave nunca sai do servidor). Passo a passo da loja:

1. No Google Ads: Administrador, Acesso e segurança, adicionar o e-mail mostrado como usuário com acesso Padrão (o botão Copiar ajuda).
2. Colar o ID da conta (10 números; vale com os traços, só os dígitos são guardados) e o ID da ação de conversão (o número depois de `ctId=` no endereço da ação).
3. Salvar a instalação e clicar em "Testar conexão".

O teste (`POST /api/chat-do-site/[id]/google-ads/teste`) lê conta e conversão do chat SALVO, pega a
conversa mais recente deste chat com clique do Google e envia com `validateOnly: true`: o Google confere
acesso, conta e ação, e nada é gravado (nem `gads_sent_at`). Resultados: `ok`, `sem_conta`,
`sem_credencial`, `sem_conversa`, `sem_acesso` (401/403), `sem_entrada` (a chave do Girumo não entrou no
Google) e `recusou` (mensagem do Google, até 300 caracteres, sem o clique). Limite de 6 por minuto por loja.

No detalhe da conversa, "Conversão enviada ao Google Ads" mostra a data e hora de `gads_sent_at`, ou "não".

O log de envio passou a registrar `[chat/gads] <loja>: conversão aceita (pedido <requestId>)`. "Aceita"
quer dizer recebida para processar, não contada: o `requestId` serve para consultar o diagnóstico da
ingestão no Google depois.

## Fora deste PR
Capturar `gbraid`/`wbraid`; reenvio de falhas; dados da
pessoa em hash; conexão por OAuth.

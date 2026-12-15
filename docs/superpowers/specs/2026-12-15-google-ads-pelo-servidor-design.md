# Conversão do Google Ads pelo servidor (chat do site)

## Problema
Hoje a página da loja dispara a conversão do Google pela tag
(`gtag('event','conversion',{ send_to, transaction_id: <evento da conversa> })`). Com bloqueador de
anúncio ela se perde. O Lead do Meta já sai pelo servidor (`lead-meta.ts`); o do Google não.

## Decisão: Data Manager API com conta de serviço
`POST https://datamanager.googleapis.com/v1/events:ingest`, escopo `https://www.googleapis.com/auth/datamanager`.

- Não pede developer token.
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

## Fora deste PR
Tela de configuração e botão de teste (PR 2); capturar `gbraid`/`wbraid`; reenvio de falhas; dados da
pessoa em hash; conexão por OAuth.

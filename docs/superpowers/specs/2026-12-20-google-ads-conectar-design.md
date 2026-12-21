# Google Ads: botão "Conectar Google Ads" (20/12/2026)

## Problema
O envio da conversão do chat ao Google Ads pelo servidor (spec de 15/12/2026) pede que a loja adicione um
e-mail técnico no Google Ads e digite dois IDs. Lojista leigo não consegue.

## Decisão
A loja clica em "Conectar Google Ads", entra com a conta Google dela e autoriza. O Girumo guarda a
autorização da loja (cifrada), lista a conta de anúncios e a ação de conversão, e passa a enviar a conversão
com a autorização da própria loja. O caminho da conta de serviço continua existindo como reserva.

Ganho de segurança: cada loja só alcança as contas do próprio login. Some o risco "uma conta de serviço para
todas as lojas" descrito no spec de 15/12.

## Permissões pedidas ao Google
`openid email` (mostrar "Conectado como"), `https://www.googleapis.com/auth/adwords` (listar contas e ações
de conversão, criar a ação do Girumo) e `https://www.googleapis.com/auth/datamanager` (enviar a conversão).
A pessoa pode desmarcar uma delas na tela do Google: sem as duas últimas, a conexão não é gravada.

## Banco
- `googleads_connections`: uma linha por loja. Guarda o refresh token selado (`secret-box`, contexto
  `googleads:<loja>:refresh`), o e-mail do Google, a conta de anúncios escolhida e, se houver, a conta gerente
  por onde o acesso passa. Desconectar apaga a linha. O access token não é guardado.
- `googleads_oauth_states`: o state do OAuth (só o sha256), preso à loja e a quem pediu, 10 minutos, um uso.
- As duas só para o servidor: RLS ligado, nenhuma policy, ACL só `service_role`.

## Rotas
- `POST /api/integracoes/google-ads/conectar`: começa (papel com `settings:connection`, chat liberado).
- `GET /api/integracoes/google-ads/retorno`: volta do Google; autentica por state + cookie; sempre redireciona.
- `GET /api/integracoes/google-ads`: estado da conexão, sem token.
- `DELETE /api/integracoes/google-ads`: revoga no Google e apaga.

Entra apagado: sem `GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET` no servidor, o `conectar` e o
retorno respondem "indisponível" e a tela não mostra o botão. O estado e o desconectar funcionam sem elas.

## Etapas
1. PR A: banco, OAuth e as quatro rotas (este documento).
2. PR B: Google Ads API (listar contas, inclusive por conta gerente; listar e criar a ação de conversão do
   tipo importação por clique, secundária) e o envio usando a autorização da loja. Só quem conectou vê a lista
   de contas: um login de agência alcança contas de outros clientes.
3. PR C: a tela na aba Instalar do chat.

## O que só o dono do Girumo faz, uma vez
No projeto do Google Cloud do Girumo: ativar a Data Manager API e a Google Ads API, pedir o nível "Explorer"
da Google Ads API, configurar a tela de consentimento (externa, em produção), criar o cliente OAuth do tipo
aplicativo da Web com o endereço de retorno do app, e pôr as duas variáveis no servidor. Depois, com o botão
no ar, pedir a verificação do app ao Google. Enquanto não verificado: aviso de "app não verificado" e teto
de 100 pessoas conectadas.

## Não verificado
Nenhuma chamada real ao Google foi feita na construção (não há credencial no CI). A primeira conexão real é
a prova.

## PR B (21/12/2026)

- `GET …/google-ads/contas` lista o que o login alcança (direto e por conta gerente); `PUT …/google-ads/conta`
  confere no Google e grava a escolha; `POST …/chat-do-site/[id]/google-ads/ativar` cria ou reaproveita a ação
  `Girumo: conversa do chat` e grava conta e ação no chat.
- A ação é secundária (`primaryForGoal: false`): aparece nos relatórios e não muda os lances. Quem promove é a
  loja, no Google Ads.
- Só quem conectou lista e escolhe a conta (um login de agência alcança contas de outros clientes).
- Credencial do envio e do teste: se a conta do chat é a escolhida na conexão da loja, vale a autorização da
  loja; se ela não vale mais, nada sai no lugar. Nos outros casos, a conta de serviço do Girumo, como antes.
- Revogar um token derruba a autorização inteira daquele login para o app. Só revogamos quando nenhuma outra
  conexão usa o mesmo login (comparado pelo e-mail); se a conferência falha, não revogamos.
- Se a loja trocar de conta de anúncios ou desconectar, os chats já ativados continuam com a conta antiga e
  passam ao modo da conta de serviço, que provavelmente não tem acesso a ela: é preciso ativar de novo em cada
  chat (a tela do PR C deve avisar).
- O nível de acesso à API é do projeto do Google Cloud: até o Google liberar o "Explorer", as chamadas voltam
  como `acesso_pendente`.
- Não verificado: nenhuma chamada real ao Google foi feita (nem Google Ads API, nem Data Manager com token de
  usuário).

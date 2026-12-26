# Registros de acesso: guardar os 6 meses de verdade — design

**Data:** 26/12/2026 · **Status:** um PR. Resolve o limite que a spec da exclusão deixou aberto
([`2026-12-25-exclusao-de-loja-encerrada-design.md`](2026-12-25-exclusao-de-loja-encerrada-design.md)).

## Pedido

A política de privacidade (seção 9) diz que os registros de acesso ficam guardados por 6 meses (Marco Civil da Internet, art. 15:
data, hora e IP). Era verdade pela metade. A única fonte era a sessão aberta no Supabase Auth, que some quando a pessoa toca em
"Sair" ou troca a senha. A partir daqui o servidor grava cada acesso na hora, sair não apaga, e cada registro é apagado quando
completa 6 meses.

A política não muda: ela já declara o IP com data e hora (seção 3), a obrigação legal como base (seção 6) e o prazo (seção 9).

## O que vira registro

| Quando | `source` | Quantos |
|---|---|---|
| Entrada por senha, cadastro ou Google | `entrada` | sempre |
| Uso com a sessão já aberta | `uso` | um por pessoa, IP e dia, e só no dia que ainda não tem registro dela naquele IP |
| Pedido de apagar a própria conta | `exclusao` | sempre |
| O que só a sessão aberta ou o aceite dos termos tem, na hora de apagar o login | `sessao`, `aceite` | um por IP e dia, e só no dia que ainda não tem registro dela naquele IP |

O dia é o de Brasília. Cada linha de `access_records` tem o código do login, o da loja, o IP, a data e hora e a origem. Sem e-mail,
sem nome e sem o navegador da pessoa.

### Uso com a sessão aberta também conta

A sessão dura 30 dias, e quem não toca em "Sair" passa semanas sem digitar a senha. Gravando só a entrada, esses dias ficariam sem
registro nenhum, e a lei fala da data e hora de **uso**, não de login.

Um por pessoa, IP e dia é o mínimo que ainda responde "esta pessoa usou daqui neste dia". O painel faz dezenas de chamadas por
tela: gravar todas encheria a tabela sem dizer nada a mais. O que se perde é a hora dos outros acessos do mesmo dia, do mesmo IP.

Quem garante o "um por dia" é um índice único no banco. O painel abre com várias chamadas ao mesmo tempo, em mais de um servidor, e
cada servidor só sabe do que ele mesmo gravou.

### Quem não tem loja, ou tem várias

`tenant_id` continua obrigatório: é a loja em que a pessoa estava. Quem não tem loja, e quem está no `/admin`, fica com a loja da
plataforma (`00000000-0000-0000-0000-000000000001`), a mesma que já aparece em `logs` nesses casos. Quem tem várias fica com a que
abriu, e a regra do dia é da pessoa: trocar de loja não repete o registro. Se o navegador pede uma loja de que ela já saiu, a chamada
é recusada e nada é gravado: a próxima grava com a loja certa.

### O que não é acesso da pessoa

- **Um admin da Girumo no lugar dela.** O acesso é dele, e entra no nome dele: um por IP e dia, como o de qualquer pessoa. Em que
  loja ele entrou, e quando, fica em `logs` (`admin.impersonate.start`). A sessão que o admin abre leva o código dele assinado
  (`imp`), que passa para o cookie novo se ele trocar a senha. O cookie `dz_impersonate` não serve para isso: dura 2 h, e a sessão
  dura 30 dias. No lugar de outra pessoa o `/admin` não abre, nem se ela também for admin: o que fosse feito ali sairia no nome
  dela.
- Senha errada, token do Google recusado, sessão encerrada e conta já apagada.
- Quem visita o site ou a bio de uma loja. Não há login, e a seção 5 da política diz que o IP não é guardado com a visita.

## Onde grava

- **Entradas:** `login`, `signup` e `oauth-complete`, as três rotas que abrem uma sessão. Não há outra: redefinir a senha leva ao
  login, e um token pego direto no Supabase Auth aparece como uso na primeira chamada. Um teste reprova a rota nova que abrir sessão
  sem gravar.
- **Uso:** os três lugares que conferem a sessão: `getTenantContext`, `getAdminContext` e `findMembershipTenantId` (disparo,
  agendamentos, links, mídia, assinatura e outras rotas que leem o cookie por `lib/session.ts`). Fora deles ficam o próprio "Sair" e
  `POST /api/members/accept`, que nenhuma tela chama.

A entrada espera a gravação, no máximo 3 segundos. O uso grava depois da resposta. **Não gravar nunca impede ninguém de entrar:** o
erro vai para o log do servidor (`[acesso] entrada de <código> sem registro: <motivo>`, sem IP e sem e-mail), e a próxima chamada
com a sessão aberta grava o uso.

## Os 6 meses

A rotina da manhã (`/api/cron/encerramentos`) começa apagando todo registro com mais de 184 dias, o maior semestre possível. Nenhum
sai antes de completar 6 meses, e nenhum passa mais que uns 4 dias disso. Vale para todas as lojas: é prazo da política, e não
decisão por loja. Por isso não pergunta pela chave "Apagar sem o toque" nem espera o resto da rotina.

Se ela não conseguir, o cron responde 500. Passados 2 dias do prazo, o sino do admin toca (uma vez por semana), e a tela
`/admin/encerramentos` mostra quantos são, com o botão que apaga.

## Apagar uma loja, ou a própria conta

Os registros ficam (`GUARDAR`, em `lib/encerramento/destinos.ts`). A cópia feita antes de apagar o login agora só completa o que
falta: um por pessoa, IP e dia, contando os que já estavam gravados. O pedido de apagar a conta entra sempre.

## O que veio antes

A migração copia uma vez o último acesso de cada sessão aberta e os aceites dos termos, que sumiriam no próximo "Sair". O que já
tinha se perdido não volta: os 6 meses só ficam completos no fim de junho de 2027.

## Proteção

Só o servidor lê e grava: RLS ligado sem policy, `anon` e `authenticated` sem privilégio, e `record_access` só para `service_role`.
Nenhuma tela mostra um registro, só quantidades. Entregar um deles a alguém é decisão da Justiça, feita à mão no banco.

## Por que não ligar o registro do Supabase Auth

`auth.audit_log_entries` está desligado em produção (vazio em 26/12/2026), e ligar não resolve: guarda o e-mail, vem sem o IP no
login por senha (quem fala com o Auth é o nosso servidor), não vê o uso com a sessão aberta e não apaga aos 6 meses.

## Limites

- **Porta de origem.** O Decreto 12.975, de 20/05/2026, acrescentou o art. 15-A ao Decreto 8.771/2016: o dever de guarda passa a
  incluir a porta lógica de origem, sempre que ela for necessária para identificar o aparelho. No celular, muita gente divide o
  mesmo IP. A Vercel não informa essa porta à aplicação (documentação dos cabeçalhos lida em 26/12/2026), e por isso ela não é
  gravada. O texto do decreto foi lido em fontes secundárias: confirmar no oficial, com quem cuida do jurídico.
- **Pedido para guardar por mais tempo.** Uma autoridade pode pedir a guarda além dos 6 meses (art. 15, § 2º). A rotina não sabe
  disso: é preciso separar os registros antes que ela os apague.

## Testes

| O que prova | Onde |
|---|---|
| Entrar grava, em cada porta, e o banco fora do ar não impede o login | `lib/auth/registro-de-acesso.test.ts` |
| Sair não apaga, com o Auth e o banco de verdade | `lib/auth/registro-de-acesso.banco-local.test.ts` |
| O vencido sai, de qualquer loja, e o de 5 meses fica | `lib/encerramento/rotina.banco-local.test.ts` |
| A limpeza roda toda manhã, com a chave desligada e mesmo se o resto falhar | `app/api/cron/encerramentos/route.test.ts` |
| Apagar a loja preserva, sem repetir | `lib/encerramento/apagar-loja.banco-local.test.ts` |
| Um por dia, permissões e a cópia de `keep_access_records` | `infra/tests/registros-de-acesso-check.sql` |

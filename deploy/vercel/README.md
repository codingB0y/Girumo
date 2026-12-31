# HUBFLOW Web - Deploy Vercel

Este guia publica `apps/web` na Vercel usando Root Directory `apps/web`.

## Preflight

Rodar localmente antes de abrir deploy:

```powershell
npm run verify:local
```

## Projeto Vercel

1. Criar projeto na Vercel.
2. Conectar o repositorio GitHub raiz.
3. Configurar **Root Directory** como:

```txt
apps/web
```

4. Manter `apps/web/vercel.json` como fonte dos comandos:

```txt
installCommand: npm ci
buildCommand: NODE_OPTIONS=--max-old-space-size=4096 npm run build
outputDirectory: .next
framework: nextjs
```

## As versoes que o site e o worker instalam

A Vercel so enxerga `apps/web`, e o Docker do worker so `apps/worker`. Cada um instala com `npm ci` pela trava da propria
pasta (`package-lock.json`), e os testes instalam pela trava da raiz. Para ir ao ar o que foi testado, **as travas das duas
pastas nascem da trava da raiz**, e nunca sao editadas nem refeitas a mao: um `npm install` dentro delas mexe so na da raiz.

Mudou uma dependencia (no `package.json` de uma das duas, ou so a versao na trava da raiz)? Na raiz do repositorio:

```bash
npm run deploy:lock        # acerta a trava da raiz e gera as duas a partir dela
npm run check:deploy-lock  # confere, sem rede; e o passo que o job `verify` roda
```

e envie no mesmo commit as travas que mudarem. O comando e Node puro e da o mesmo resultado no Windows, no Mac e no Linux.

- Pacote que perde o topo do `node_modules` ganha uma copia dentro de quem o usa. Por isso as travas nao sao iguais a da raiz
  linha a linha; o que a conferencia cobra e que cada dependencia chegue a mesma versao nela e na da pasta.
- Ela tambem reprova dependencia que so esta no `package.json` e peca nativa que falte (`@next/swc`, `@img/sharp`,
  `lightningcss`, `@tailwindcss/oxide`: a maquina da Vercel e linux x64 com glibc).
- Por fim, ela ensaia o `npm ci` de cada um (`--dry-run`) numa pasta fora do repositorio. `overrides` no `package.json` da
  raiz nao chega a eles: precisa estar tambem no da pasta.
- Sao dois deploys separados, um na Vercel e outro no Coolify. Se um falha, ele fica na versao anterior e o outro sobe na nova.

### Node

O site roda no Node 22: `engines.node` em `apps/web/package.json`, que vence o que estiver no painel da Vercel. O CI
(`node-version` do `verify` e do `e2e`) e os Docker do worker e da engine (`FROM node:22...`) usam o mesmo 22. Troque os
tres juntos.

## So a `main` gera deploy

`git.deploymentEnabled` em `apps/web/vercel.json` desliga o deploy de preview das outras branches.

Motivo (medido em 25/12/2026): a Vercel cobra por minuto de build, tambem no plano Pro. Em dezembro, 2/3 dos minutos
de build eram previews de PR (508 builds de ~3 min), e quase nada os usava: o preview nao tem env de Supabase e nenhum
dos checks obrigatorios depende dele (o `e2e` faz o proprio build no GitHub Actions).

Precisa de um preview (conferir header ou CSP na Vercel, por exemplo)? Na propria branch, acrescente o nome dela ao mapa
e tire a linha antes do merge:

```json
"deploymentEnabled": { "**": false, "main": true, "claude/minha-branch": true }
```

A Vercel le o arquivo do commit enviado, e uma regra `true` vence as `false`.

## Memoria do build

Em 27/12/2026 dois builds seguidos falharam na Vercel, depois de 12 e de 10 minutos, com o CI verde. O CI nao ve esse
problema: la nao ha DSN do Sentry e a maquina tem 16 GB. Com o Sentry ligado, o Next juntava servidor, edge e navegador
num processo so. Medido fora da Vercel, com 4 CPUs, sem cache e com o Sentry ligado:

| Compilacao | Limite do Node | Memoria da maquina | Resultado |
|---|---|---|---|
| num processo so | sem limite | 11 GB | passa em 224 s, pico de 9,2 GB |
| num processo so | 4 GB | 11 GB | passa em 208 s, pico de 7,7 GB |
| cada etapa num processo | o padrao, 2 GB | 8 GB | falha aos 87 s: "heap out of memory" |
| cada etapa num processo | 4 GB | 8 GB | passa em 200 s, pico de 5,2 GB |

Sao duas pecas, e uma sem a outra nao cabe em 8 GB (a maquina Standard):

- `experimental.webpackBuildWorker` em `apps/web/next.config.ts`;
- `NODE_OPTIONS=--max-old-space-size=4096` no `buildCommand` de `apps/web/vercel.json`.

## Variaveis

Usar o template:

```txt
deploy/vercel/.env.production.example
```

Obrigatorias:

```txt
NEXT_PUBLIC_APP_URL
NEXT_PUBLIC_SALES_WHATSAPP_URL
AUTH_SECRET
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_URL
SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
STRIPE_SECRET_KEY
STRIPE_WEBHOOK_SECRET
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
STRIPE_PRICE_ESSENCIAL
STRIPE_PRICE_GROWTH
ENGINE_TOKEN
HUBFLOW_DATA_DIR
```

`NEXT_PUBLIC_SALES_WHATSAPP_URL` e opcional, mas recomendado para a landing. Se ficar vazio, o CTA principal usa `/signup`.

`SUPABASE_SERVICE_ROLE_KEY` deve existir apenas em server env da Vercel. Nunca expor no client.

## Dominio

Configurar:

```txt
https://app.seudominio.com
```

Depois atualizar:

- `NEXT_PUBLIC_APP_URL` na Vercel;
- Supabase Auth Site URL;
- Supabase Auth Redirect URLs;
- Stripe webhook URL;
- `APP_URL` no Coolify da engine.

## Deployment Protection

Para o app publico funcionar, desativar protecao de deploy da Vercel no ambiente usado por clientes:

```txt
Settings -> Deployment Protection
Vercel Authentication: Disabled
```

Se essa protecao ficar ativa, rotas como `/signup`, `/api/auth/signup`, `/api/health` e `/api/billing/webhook` podem redirecionar para `vercel.com/sso-api`, quebrando cadastro, healthcheck e webhook Stripe.

## Validacao Pos-Deploy

Rodar:

```powershell
npm run verify:online -- -AppUrl "https://app.seudominio.com"
```

O app deve retornar:

```json
{
  "service": "hubflow-web",
  "status": "ok"
}
```

Se retornar `degraded`, revisar:

- `checks.env`;
- `checks.stripePrices`;
- `checks.database`;
- `checks.planCount`;
- `checks.storage`.

## Falhas Comuns

- Build falha por caminho: conferir `vercel.json`.
- `npm ci` falha na Vercel ou no Coolify: a trava da pasta nao acompanha o `package.json`. Rodar `npm run deploy:lock`.
- Build verde no CI e vermelho na Vercel, depois de muitos minutos: memoria. Ver "Memoria do build".
- `/api/health` degraded: envs ou Supabase incompletos.
- Login falha: conferir Supabase Auth URL Configuration.
- Checkout desabilitado: conferir `STRIPE_PRICE_*`.
- Webhook falha: conferir `STRIPE_WEBHOOK_SECRET`.

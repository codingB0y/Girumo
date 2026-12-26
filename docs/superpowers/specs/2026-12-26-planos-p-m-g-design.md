# Planos P, M e G: um catálogo só, e o plano liga o que promete — design

**Data:** 26/12/2026 · **Status:** aprovado pelo Igor em 26/12/2026.
**Fonte dos números:** `apps/web/src/lib/billing/plan-catalog.ts`. Se este texto e o arquivo divergirem, vale o arquivo.
**Repositório público:** aqui não entra número de loja nem estratégia de preço. Isso fica nas notas privadas.

## O problema

1. O plano tem nome que não diz nada para quem compra (Essencial, Growth, Operação) e preço escrito à mão em mais de dez
   telas.
2. **Comprar um plano não liga nada.** Jornada e chat só ligam pelo admin. Bling, Yampi, Anúncios e lista de compradoras
   estão abertos em qualquer plano.
3. **Trocar de plano sai errado.** O portal do Stripe troca o preço, mas o webhook lê o plano do `metadata`, que não muda:
   a loja paga o novo e fica com os limites do velho.
4. O teto de contatos e de campanhas barra o envio de quem cresceu, e a página promete "quantos grupos você tiver".

## Os três tamanhos

| | **P · Grupos** | **M · Grupos e anúncio** | **G · Tudo montado** |
|---|---|---|---|
| Preço por mês | R$ 197 | R$ 297 | R$ 697 |
| `plans.code` (não muda) | `ESSENCIAL` | `GROWTH` | `PERFORMANCE_MAX` |
| Grupos, pessoas e campanhas | sem teto | sem teto | sem teto |
| Equipe | 3 | 10 | 50 |
| Fotos e vídeos guardados | 5 GB | 20 GB | 50 GB |
| Liga a mais | nada | Jornada, Anúncios, site completo, chat, Yampi | tudo do M, e Instagram, Bling, lista de compradoras |
| Como compra | sozinha, 7 dias de teste no cartão | igual | fechado com a gente, sem botão de assinar |

O Instagram no P e no M continua sendo o add-on de hoje, cobrado na hora e fora do teste.

## Regra acima de todas: quem já assina não sente nada

- Paga o que já paga. O preço de quem assina vem do Stripe, nunca do catálogo.
- O plano não desliga o que o admin ligou à mão, e não mexe em loja que não trocou de plano nem de assinatura.
- Plano dado à mão não cobra: não conta como receita.
- Loja de antes desta mudança (`plan_features` nulo) não ganha trava nenhuma.
- Descer de plano não apaga dado. A exceção é a que já existe: Instagram desligado apaga as pessoas em 30 dias.

## Contratos

### 1. O plano sai do preço

Em `upsertSubscription` (`lib/billing/stripe-webhook.ts`), o plano é o de `plans.stripe_price_id` igual ao preço do item da
assinatura. Preço que não está no catálogo mantém o plano do `metadata`: é o caso de quem ficou num preço antigo.

### 2. O preço cobrado

O webhook grava `subscriptions.metadata.price_cents` com o `unit_amount` do item. Toda tela que mostra quanto **uma loja**
paga lê isso e só cai no catálogo quando falta. A cortesia do admin, no mesmo plano, mantém o preço que a loja já tem.

### 3. O que o plano liga

`tenant_settings.plan_features text[]`, nula por padrão, com gatilho que só deixa o servidor escrever.

- **Nula:** loja de antes. Nada trava.
- **Preenchida:** o que o plano deu. `[]` é o P.

`applyPlan(tenantId, plano | null)`, num upsert só com as chaves e a lista:

| Recurso | Ligar | Desligar (só se estiver na lista e o plano novo não tiver) |
|---|---|---|
| Jornada, chat | liga a chave e entra na lista **se estava desligada ou já estava na lista**. Ligada fora da lista é "à mão": fica fora | desliga a chave. Jornada também solta as conexões de Meta e WhatsApp, como o interruptor do admin |
| Instagram | liga a chave e entra sempre na lista | desliga como o add-on desliga, a menos que haja add-on vivo |
| Anúncios, site completo, Yampi, Bling, lista de compradoras | só entram na lista | saem da lista |

`site_enabled` fica sempre ligado: a página do grupo vem em todos os tamanhos.

**Quando:** no webhook, **antes** de gravar a assinatura (senão a retomada de uma falha não vê a mudança).

- Mudou o id da assinatura ou o plano, e ela não está cancelada: aplica o plano.
- Acabou de ser cancelada: aplica `null`. Lista preenchida vira `[]`; lista nula continua nula.
- Evento mais velho que o último gravado não aplica. `past_due`, e a volta dele, não mexem em nada.
- Conceder ou revogar plano pelo admin também aplica.

O add-on de Instagram que acaba não desliga o Instagram de quem tem ele no plano.

O admin que liga ou desliga Jornada e chat tira o nome da lista: dali em diante é "à mão".

### 4. As travas

`tenantHasFeature(tenantId, recurso)`: lista nula libera; senão, tem de estar na lista. Trava responde **403** com
`{ code: "fora_do_plano", size: "m" | "g", error }`, e não 402, que abre o paywall de quem não tem plano.

| Tamanho | O que trava | O que **não** trava |
|---|---|---|
| P | criar e publicar modelo que não seja o da página do grupo; domínio do site; Anúncios; conectar a Yampi | o que já está no ar; domínio dos links; Yampi para quem tem Recuperar ou Rastreio |
| P e M | conectar o Bling; ligar lista de compradoras | Bling já ligado segue; desligar lista sempre pode |

A tela travada diz o que a função faz, em que tamanho vem e quanto custa a mais, com um botão para o WhatsApp de vendas.

### 5. A letra vai da página ao checkout

`/signup?plano=p|m` guarda o tamanho no navegador e a oferta do teste abre com ele marcado. `g` ou qualquer outra coisa
cai no padrão. O G nunca abre checkout: a tela leva ao WhatsApp.

### 6. O catálogo no banco

Uma migração, depois de 1 e 2 no ar: copia para `metadata.price_cents` o preço de hoje das assinaturas do Stripe que ainda
não têm, e então troca nome, preço e limites das três linhas de `plans`. O `stripe_price_id` do G fica nulo e a variável de
ambiente dele deixa de valer: sem isso a tela diria um preço e o Stripe cobraria outro.

## Ordem

1. **Quem já paga continua igual:** contratos 1 e 2.
2. **O plano liga as funções:** contrato 3, em dois PRs (coluna e regra; depois o webhook).
3. **As travas:** contrato 4.
4. **O cadastro leva a letra:** contrato 5.
5. **O catálogo no banco e nas telas:** contrato 6, painel, e-mail e Termos.
6. **A página nova em `/`**, com 1 a 5 no ar.
7. Depois: trocar P e M pelo painel, e a venda do G por link (preço novo no Stripe, primeira cobrança só depois do ok).

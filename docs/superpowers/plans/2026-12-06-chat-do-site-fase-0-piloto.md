# Chat do site — Fase 0: rastrear o chat da piloto agora (sem código na Girumo)

**Goal:** Cada lead **qualificado** do chat que já roda no site da loja-piloto entra hoje no funil de anúncios da
Girumo (cadastro com o anúncio de origem, venda do Bling creditada, Purchase com `fbc`/`fbp`), sem esperar a fase 1.

**Onde é o trabalho:** no Worker da Cloudflare do site da piloto, que não está neste repositório. Na Girumo nada
muda: a rota `POST /api/integracoes/cadastro` já existe e já é usada pelo formulário do grupo VIP do mesmo site.

**Índice da série:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`.
**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (seção "Fase 0").

## O contrato que o Worker usa (já em produção)

`POST https://app.girumo.com.br/api/integracoes/cadastro`, servidor a servidor.

- `authorization: Bearer <chave gk_live_… da loja>` (a mesma variável secreta que o `/api/lead` do site já usa).
- Corpo JSON **estrito** (campo a mais é erro 400), até 8 KB:

  | Campo | Regra |
  |---|---|
  | `whatsapp` | texto, até 40; a Girumo normaliza. Número inválido → 422 `numero` |
  | `page_url` | URL `http(s)` da página **com a query string da visita**: os UTMs e o `fbclid` são lidos daqui |
  | `event_id` | `^[A-Za-z0-9_-]{8,100}$`; o mesmo do `fbq('track','Lead', …, { eventID })` do site |
  | `fbc`, `fbp` | opcionais, formato do cookie do Meta (`fb.1.<n>.<valor>`) |

- Respostas: 201 (novo) ou 200 (mesmo `event_id` de novo) com `{ redirect, capture_id }`; 401 chave; 409 `link`
  (a integração da loja está sem link de campanha); 429; 5xx.

## Checklist

- [ ] **1. Conferir se o Worker já faz isso.** No código do `/api/atendimento`, procurar a chamada a
  `api/integracoes/cadastro`. Se já existe, pular para o passo 4.
- [ ] **2. Acrescentar a chamada**, do mesmo jeito que o `/api/lead` do grupo VIP faz: só quando a conversa terminou
  qualificada (a rota já só recebe quem passou), um tiro só com tempo máximo de 2 s, e falha da Girumo **não** segura
  a visitante (o WhatsApp da vendedora abre de qualquer jeito). Mandar `whatsapp`, `page_url` (a URL que o
  navegador mandou, com a query string), `event_id` (o mesmo do pixel) e `fbc`/`fbp` quando o navegador mandar.
  Não mandar nome, respostas nem temperatura: a rota recusa campo a mais.
- [ ] **3. Publicar o Worker** e fazer uma conversa de teste até o fim, com um número de teste e a URL com UTMs de
  teste (`?utm_source=teste&utm_campaign=fase0&utm_content=chat`).
- [ ] **4. Conferir na Girumo** (prod, só leitura):

  ```sql
  select created_at, utm_campaign, utm_content, fbclid is not null as tem_clique, page_url
  from public.site_captures
  where tenant_id = '<id da loja-piloto>'
  order by created_at desc
  limit 5;
  ```

  Esperado: a linha do teste, com `utm_campaign = 'fase0'`. E em Resultados › Anúncios, o cadastro aparece na
  campanha `fase0`.
- [ ] **5. Anotar o limite conhecido.** A origem só vem quando o anúncio aponta direto para a página do chat com os
  UTMs: quem entra pela página principal e abre o chat depois chega sem anúncio. A fase 1 resolve isso (o
  carregador guarda a origem da primeira página). Enquanto isso, os anúncios do atendimento devem apontar para
  `/atendimento?utm_…`.
- [ ] **6. Fonte do site num repositório privado.** O projeto do site está só na máquina, sem git. Antes da fase 4
  (modelos de página portados do visual do site) ele precisa estar num repositório privado. Não é pré-requisito da
  fase 1.

## O que esta fase não faz

- Não separa lead do chat de lead do grupo VIP nos relatórios (os dois entram como cadastro do site). A coluna
  `source` chega no PR 1 da fase 1.
- Não guarda o desqualificado. Isso é da fase 1 (`chat_sessions`).
- Não manda `Lead` pelo servidor (CAPI): o site já dispara o `Lead` do navegador. O CAPI do chat é da fase 1.

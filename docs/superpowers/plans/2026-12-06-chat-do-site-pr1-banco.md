# Chat do site — PR 1: Banco (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O banco do chat do site passa a existir: onde moram o roteiro, cada versão publicada e cada conversa, a liberação por loja e as duas operações que precisam de trava (publicar e concluir). Só banco. As stores em TypeScript são dos PRs 3 e 7.

**Architecture:** Uma migração idempotente cria `chat_flows`, `chat_flow_versions` e `chat_sessions` (RLS ligado, uma policy de leitura por tabela para membro da loja, escrita só de `service_role`), acrescenta `source`, `chat_session_id` e `email_hash` em `site_captures` e `chat_enabled` em `tenant_settings`, com trigger de guarda própria. `chat_publicar` trava a linha do chat, grava a versão seguinte e publica. `chat_concluir` trava a sessão antes de tudo, grava o cadastro em `site_captures` com `on conflict (tenant_id, event_id) do nothing` e marca a sessão como qualificada: o segundo pedido espera a trava, lê `qualificado` e devolve o mesmo cadastro. As duas RPCs são `security definer` com `search_path` vazio, filtram por `p_tenant` e executam só como `service_role`. O teste deste PR é a conferência em SQL (`infra/tests/chat-do-site-check.sql`), que roda em transação desfeita nos dois bancos.

**Tech Stack:** Postgres/Supabase (plpgsql; migração aplicada pelo CI, `infra/scripts/apply-migrations.ts`), `supabase db query --linked` para a conferência e o dry-run, `tsx --test` (node:test) nos dois testes de repositório que leem a migração.

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (fase 1: dados, privacidade, eventos no Meta).
**Índice:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`. Contrato, Global Constraints e Review Focus do índice valem aqui. A seção "Banco (PR 1)" de lá é a especificação de colunas e assinaturas; este plano traz o SQL completo e não repete a explicação.
**Revisão de segurança:** agente `Security Engineer` sobre `git diff origin/main...HEAD` antes do merge (índice, "Fechamento de cada PR").

## Constantes deste PR (exatas)

- **Branch e worktree:** `feat/chat-pr1-banco` em `.claude/worktrees/chat-pr1-banco`. Não depende de nenhum PR da série.
- **Migração:** `apps/web/supabase/migrations/20261207120000_chat_do_site.sql`. A mesma string, sem mudar nada, é a última linha de `deploy/supabase/apply-order.txt`. O PR 3 procura `chat_do_site` no `apply-order` de `main` antes de começar.
- **Conferência:** `infra/tests/chat-do-site-check.sql`.
- **Erros das RPCs** (`raise exception` sem `errcode`: no PostgREST chegam com `code` `P0001` e o nome em `message`):
  - `chat_publicar`: `chat_nao_encontrado` (chat que não existe ou de outra loja).
  - `chat_concluir`: `sessao_nao_encontrada` (não existe ou é de outra loja), `sessao_desqualificada`, `whatsapp_invalido` (o número não dá chave de telefone; ver "Desvios do índice").
- **Trava da liberação:** função e trigger `tenant_settings_guard_chat_flag`. `authenticated` ou `anon` mudando `chat_enabled` recebe `42501` com a mensagem `chat_enabled so pode ser alterado pelo servidor`.
- **Policies:** `chat_flows_tenant_read`, `chat_flow_versions_tenant_read`, `chat_sessions_tenant_read` (todas `for select to authenticated using (app.has_membership(tenant_id))`).
- **Constraints que as stores leem no 23505:** `chat_flows_public_id_key` (id público repetido: gerar outro) e `chat_sessions_tenant_event_unique`.
- **Formato do id público:** `^gw_[a-z0-9]{16}$` (CHECK `chat_flows_public_id_formato`).
- **Valores:** `chat_flows.status` em `draft`, `published`, `paused`; `chat_sessions.status` em `aberta`, `qualificado`, `desqualificado`; `site_captures.source` em `site`, `chat`; `site_captures.email_hash` casa com `^[0-9a-f]{64}$` ou é nulo.
- **Lojas falsas da conferência:** TA `c4a70000-0000-4000-8000-00000000000a`, TB `c4a70000-0000-4000-8000-00000000000b`; chats F1 `c4a70000-0000-4000-8000-0000000000f1` (TA, `gw_c4a7000000000ta1`) e FB `c4a70000-0000-4000-8000-0000000000f2` (TB, `gw_c4a7000000000tb1`). Telefones `+55119000000xx`. Tudo dentro de `begin … rollback`.
- **Baseline:** 6 chaves novas e 2 que mudam de valor em `deploy/supabase/schema-baseline.json` (`objetos`). Valores medidos num Postgres 16 com o schema reproduzindo a baseline de `main` de 06/12 (`t|site_captures` = `32c76f072e6493f3606f33a7f2f65908` e `t|tenant_settings` = `f8dd15dcffb88d6a3e9df991d7337f85` antes da migração). Valem enquanto nenhuma outra migração mexer nas colunas dessas duas tabelas antes deste PR:

  ```json
  {
    "f|chat_concluir(p_tenant uuid, p_sessao uuid, p_whatsapp text, p_email_hash text, p_campos jsonb, p_respostas jsonb, p_preenchidos text[], p_fim text, p_etiqueta text, p_codigo text, p_tracked_link uuid)": "35092b7254fc371f510583888e33af88",
    "f|chat_publicar(p_tenant uuid, p_flow uuid, p_roteiro jsonb, p_por uuid)": "230eb6b5304a2bb1f0668777e23a16b0",
    "f|tenant_settings_guard_chat_flag()": "e8c9208442517f72c1f64ecc6b5cfb2d",
    "t|chat_flow_versions": "be9824b9df25c4c59b3a9083771d5767",
    "t|chat_flows": "d7b3ebc4eb4499529e23d7d56ee5cc14",
    "t|chat_sessions": "c25c3abe529472e975bb202303f0f0d4",
    "t|site_captures": "670d40b79346a819818e449d8d76a99d",
    "t|tenant_settings": "441c3a63447b3ed384af983dcd7e019b"
  }
  ```

## O cadastro do chat no funil de anúncios (conferido em `main`)

Pergunta do índice: cadastro com `tracked_link_id` nulo e `source = 'chat'` entra no relatório e casa com pedido?

Entra e casa, sem mexer em relatório.

- `public.attribution_report` (`20261010130100_funil_anuncios_relatorio.sql`, CTE `cadastros`) lê toda linha de `site_captures` da loja com `phone_key is not null`. Não filtra por `tracked_link_id` nem por `source`.
- O pedido casa pela chave do telefone (CTE `pedido_credito`, janela de 90 dias). `public.attribution_people` (`20261011120000`) copia os mesmos CTEs. `ultimoCadastroDaChave` (`lib/stores/site-captures.ts`), que dá a origem da venda do Bling e o Purchase, também lê só por loja e chave.
- Por isso `chat_concluir` recusa número que não dá chave (`whatsapp_invalido`): cadastro sem `phone_key` ficaria fora do relatório.
- O que depende de link: a coluna "foram" conta clique no `/r/` com `?cid=` do cadastro (CTE `cliques`) e "entraram" conta entrada em grupo (CTE `entradas`, tabela `leads`). Chat com destino WhatsApp soma em cadastros, pedidos, compradores e vendido, e fica com 0 em "foram" e "entraram". Chat com destino grupo passa pelo `/r/` com `?cid=` (PR 3) e conta nas duas.
- Prova: bloco 7 da conferência (Task 4) chama a função de verdade com um cadastro do chat sem link e um pedido do mesmo telefone.

Nenhum ajuste de relatório entra neste PR. O filtro grupo × chat na aba Anúncios é o PR 18 (índice, "Fases 2 e 3"), e o casamento do pedido também por e-mail é o PR 11 (índice, "E-mail e segunda chave"). Até lá o cadastro do chat soma em "cadastros" junto com o do site.

## Review Focus deste PR

Itens 3, 4 e 5 do índice, mais três que só existem no banco.

1. **Dado pessoal de quem não passou (item 3).** `chat_sessions` não tem coluna de telefone. `fields` e `capture_id` só com `status = 'qualificado'` (CHECKs `chat_sessions_fields_so_qualificado` e `chat_sessions_capture_so_qualificado`), recusado por insert e por update. `chat_concluir` nunca qualifica sessão desqualificada. Task 1 (bloco 2) e Task 4 (bloco 5).
2. **Lead em dobro (item 4).** `chat_concluir` trava a sessão antes de ler o estado; a segunda chamada devolve o mesmo `capture_id` com `novo = false` e não muda nada. O cadastro usa o `event_id` da sessão e `on conflict (tenant_id, event_id) do nothing`. Task 4 (bloco 5, incluindo a ordem das instruções no corpo da função).
3. **Outra loja (item 5).** As duas RPCs filtram por `p_tenant` na linha travada; chat ou sessão de outra loja dá "não encontrado". A FK composta `(tenant_id, flow_id)` impede versão ou sessão de uma loja apontar para chat de outra. Link de campanha de outra loja vira nulo no cadastro. Policies por `app.has_membership(tenant_id)`. Tasks 1, 3 e 4 (blocos 2, 4, 5 e 6).
4. **Privilégios.** `anon` sem nada; `authenticated` só lê; EXECUTE das duas RPCs e da função de guarda fora de `public`, `anon` e `authenticated`. O default privilege do Supabase dá EXECUTE a `authenticated` em função nova e nenhum event trigger tira: o `revoke` explícito é obrigatório (`privilegio-definer.test.ts` cobra). Tasks 1 a 4 (blocos 1, 3, 4, 5 e 6) e Task 5.
5. **A liberação não é do lojista.** `chat_enabled` só muda pelo servidor, mesmo que um grant por coluna apareça no futuro. Task 2 (bloco 3).
6. **Migração reaplicável.** O arquivo roda duas vezes sem erro (o job pode morrer entre aplicar e registrar). Todo dry-run aplica duas vezes.

**Antes de começar** (raiz do checkout principal, PowerShell):

```powershell
git fetch origin main
git ls-tree --name-only origin/main apps/web/supabase/migrations/20261010130000_funil_anuncios_tabelas.sql apps/web/supabase/migrations/20261010130100_funil_anuncios_relatorio.sql apps/web/supabase/migrations/20261030120000_base_comum_yampi_privado.sql apps/web/supabase/migrations/20260822180000_schema_signature.sql infra/tests/rastreio-check.sql infra/scripts/apply-migrations.ts
git show origin/main:deploy/supabase/apply-order.txt | Select-String '\.sql\s*$' | Select-Object -Last 1
git show origin/main:deploy/supabase/schema-baseline.json | Select-String '"t\|site_captures"|"t\|tenant_settings"'
git grep -c "chat_do_site" origin/main -- deploy/supabase/apply-order.txt
gh pr list --state open --search "chat in:title" --json number,title,headRefName
git worktree add .claude/worktrees/chat-pr1-banco -b feat/chat-pr1-banco origin/main
```

Expected:

- O `ls-tree` lista os 6 caminhos. Faltou um, parar.
- A última migração do `apply-order` tem carimbo menor que `20261207120000` (em 06/12 era `20261205120000_notifications_rastreio_problema_unico.sql`). Se já existe carimbo igual ou maior, trocar `20261207120000` pelo `AAAAMMDDHHMMSS` do dia em todo lugar deste plano (nome do arquivo, linha do `apply-order`, cabeçalho da conferência) antes de criar qualquer arquivo.
- A baseline de `main` traz `32c76f072e6493f3606f33a7f2f65908` em `t|site_captures` e `f8dd15dcffb88d6a3e9df991d7337f85` em `t|tenant_settings`. Outro valor: alguém mexeu numa das duas tabelas. O plano segue igual, mas os dois hashes esperados dessas tabelas em "Constantes" deixam de valer (vale o que a conferência imprimir em dev).
- O `git grep -c` não devolve nada (a migração ainda não está em `main`). Devolveu contagem: o trabalho já foi entregue, parar.
- O `gh pr list` não mostra outro PR aberto com migração de chat. Mostrou: ler o diff dele antes de criar a migração (CLAUDE.md, "conferir também as branches abertas").
- `node_modules` por junction (índice, "Ambiente do worktree").

Depois, duas consultas só de leitura. Em **dev** (`wfjuwogxaupyadwhvoxy`), para confirmar que nada do PR existe e que as dependências existem:

```sql
select
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('chat_flows', 'chat_flow_versions', 'chat_sessions')) as tabelas_do_chat,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'site_captures'
      and column_name in ('source', 'chat_session_id', 'email_hash')) as colunas_novas,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'tenant_settings' and column_name = 'chat_enabled') as liberacao,
  to_regclass('public.campaign_groups') is not null as campaign_groups,
  to_regclass('public.tracked_links') is not null as tracked_links,
  to_regprocedure('app.has_membership(uuid)') is not null as has_membership,
  to_regprocedure('public.phone_key(text)') is not null as phone_key,
  to_regprocedure('public.schema_signature()') is not null as schema_signature,
  exists (select 1 from pg_constraint
           where conrelid = 'public.site_captures'::regclass
             and conname = 'site_captures_tenant_event_unique') as unico_por_evento;
```

Expected: `0, 0, 0, true, true, true, true, true, true`. Número diferente de zero: o objeto já existe, ler antes de seguir. Um `false`: parar e avisar.

Em **prod** (`nidoatbxaylrkcgbszns`), o card:

```sql
select key, status from public.board_features where key = 'chat-do-site';
```

Sem linha, criar (formato do spec do quadro). Se o classificador recusar a escrita em prod, o comando vai para a lista do Igor no fim e o plano segue:

```sql
insert into public.board_features (key, title, area, status, summary, priority)
values ('chat-do-site', 'Chat do site (pré-atendimento embutível)', 'Páginas', 'nao_existe',
        'Chat de pré-atendimento que o lojista cola no site: qualifica, grava o cadastro com a origem do anúncio e entrega no WhatsApp da vendedora. Spec docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md; planos 2026-12-06-chat-do-site-*.',
        'alta')
on conflict (key) do nothing;
```

| Arquivo | Responsabilidade |
|---|---|
| `apps/web/supabase/migrations/20261207120000_chat_do_site.sql` | três tabelas, três colunas em `site_captures`, `chat_enabled` com guarda, `chat_publicar`, `chat_concluir`, RLS, ACL e comentários |
| `deploy/supabase/apply-order.txt` | a migração no fim da ordem |
| `infra/tests/chat-do-site-check.sql` | conferência nos dois bancos (7 blocos, `rollback` no fim); imprime a assinatura para a baseline |
| `deploy/supabase/schema-baseline.json` | +3 `t\|`, +3 `f\|`, e `t\|site_captures` e `t\|tenant_settings` com hash novo |

**Não dar push antes das Tasks 1 a 4 verdes no dry-run.** O `migrate-dev` grava o nome do arquivo em `ops.applied_migrations` e não reaplica arquivo editado. Erro achado depois do push se conserta com outra migração, não editando esta.

**Conferência:** de `apps\web`, com `supabase\.temp\project-ref` = `wfjuwogxaupyadwhvoxy` (senão `supabase link --project-ref wfjuwogxaupyadwhvoxy --yes`):

```powershell
supabase db query --linked -o json -f ..\..\infra\tests\chat-do-site-check.sql
```

**Dry-run** = `begin;` + migração + migração (idempotência) + conferência. O `rollback;` do fim da conferência desfaz tudo, inclusive a migração (o `begin;` da conferência só dá aviso de transação já aberta). Da raiz do worktree:

```powershell
$raiz = (git rev-parse --show-toplevel)
$mig = [System.IO.File]::ReadAllText("$raiz/apps/web/supabase/migrations/20261207120000_chat_do_site.sql")
$chk = [System.IO.File]::ReadAllText("$raiz/infra/tests/chat-do-site-check.sql")
$dry = Join-Path $env:TEMP "chat-do-site-dry-run.sql"
[System.IO.File]::WriteAllText($dry, "begin;`n$mig`n$mig`n$chk", (New-Object System.Text.UTF8Encoding $false))
Push-Location "$raiz/apps/web"
supabase db query --linked -o json -f $dry
Pop-Location
```

Passou quando não há erro e a última linha traz `r` com as assinaturas. Falhou quando a saída traz `FALHOU: …`. Depois de cada dry-run, a consulta de leitura do "Antes de começar" tem de continuar em `0, 0, 0` (nada ficou no banco). Se o classificador recusar DDL mesmo em transação desfeita, registrar e seguir: a prova passa a ser a conferência em dev depois do `migrate-dev` (Task 5, Step 5), e aí qualquer erro custa uma migração de conserto.

### Task 1: Tabelas, origem do cadastro, RLS e privilégios

**Files:** Create `infra/tests/chat-do-site-check.sql` (preâmbulo, blocos 1 e 2, fim), `apps/web/supabase/migrations/20261207120000_chat_do_site.sql` (cabeçalho e seções 1 a 5) · Modify `deploy/supabase/apply-order.txt`.

**Interfaces:**
- Consumes: `public.organizations(id)`; `public.campaign_groups(id)`; `public.site_captures` com a constraint `site_captures_tenant_event_unique` e `public.phone_key(text)` (`20261010130000`); `app.has_membership(uuid)` (`20261007120100`); `public.schema_signature()` (`20260822180000`).
- Produces: `chat_flows`, `chat_flow_versions`, `chat_sessions`; `site_captures.source`, `.chat_session_id`, `.email_hash`; as três policies de leitura e os grants. Colunas e tipos são os da seção "Banco (PR 1)" do índice; os nomes de constraint, índice e policy estão no SQL abaixo e a conferência cobra cada um pelo nome.

- [ ] **Step 1: Conferência que falha.** Criar `infra/tests/chat-do-site-check.sql`:

```sql
-- Conferência do PR 1 do Chat do site (migração 20261207120000_chat_do_site.sql), nos DOIS bancos, depois
-- de aplicar. Rodar de apps\web (dev pode ser pelo executor; prod é do Igor, depois do migrate-prod):
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\chat-do-site-check.sql
--
-- Existe porque o gate de drift não vê RLS, policy, ACL, CHECK, índice, trigger nem corpo de função.
-- Tudo o que escreve fica entre begin e rollback: duas lojas falsas (TA, TB, ids c4a70000-…) e os chats,
-- conversas, cadastros e o pedido delas. Cada bloco levanta 'FALHOU: …' e o script para ali. Leitura de
-- conferência sempre num comando separado da escrita (memória finding-select-na-mesma-expressao-ve-snapshot-antigo).
-- now() é um só na transação inteira: os asserts de data usam igualdade.
-- Sem erro, a última linha traz `r` com a assinatura dos objetos para a baseline (dentro da transação).
-- Antes da migração o bloco 1 falha com 'FALHOU: tabela public.chat_flows ausente': é o RED.
--
-- Lojas: TA = c4a70000-0000-4000-8000-00000000000a, TB = …0b. Chats: F1 (TA) = …f1, FB (TB) = …f2.
-- Dado inventado: telefones +55119000000xx, nada de loja real.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('c4a70000-0000-4000-8000-00000000000a', 'c4a70000-0000-4000-8000-00000000000a',
   'Check chat TA', 'check-chat-c4a7-ta'),
  ('c4a70000-0000-4000-8000-00000000000b', 'c4a70000-0000-4000-8000-00000000000b',
   'Check chat TB', 'check-chat-c4a7-tb');

-- 1) Contrato das tabelas: as três com RLS e UMA policy, só de leitura, para authenticated, por
--    app.has_membership(tenant_id); anon sem nada; authenticated só com SELECT; service_role com
--    SELECT/INSERT/UPDATE/DELETE. Colunas novas de site_captures, constraints pelo nome, FKs e índices.
do $$
declare
  v_tabela text;
  v_ruins text;
begin
  foreach v_tabela in array array['public.chat_flows', 'public.chat_flow_versions', 'public.chat_sessions'] loop
    if to_regclass(v_tabela) is null then
      raise exception 'FALHOU: tabela % ausente', v_tabela;
    end if;
    if not (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_tabela)) then
      raise exception 'FALHOU: RLS desligado em %', v_tabela;
    end if;
    if (select count(*) from pg_policy p where p.polrelid = to_regclass(v_tabela)) <> 1
       or not exists (
         select 1 from pg_policy p
          where p.polrelid = to_regclass(v_tabela) and p.polcmd = 'r' and p.polpermissive
            and p.polroles = array[(select r.oid from pg_roles r where r.rolname = 'authenticated')]
            and pg_get_expr(p.polqual, p.polrelid) like '%has_membership(tenant_id)%'
            and p.polwithcheck is null
       ) then
      raise exception 'FALHOU: % precisa de UMA policy, de SELECT, para authenticated, por app.has_membership(tenant_id)', v_tabela;
    end if;
    if has_table_privilege('anon', v_tabela, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('anon', v_tabela, 'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: anon com privilégio em %', v_tabela;
    end if;
    if not has_table_privilege('authenticated', v_tabela, 'SELECT') then
      raise exception 'FALHOU: authenticated sem SELECT em % (a policy de leitura não serve para nada)', v_tabela;
    end if;
    if has_table_privilege('authenticated', v_tabela, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('authenticated', v_tabela, 'INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: authenticated com escrita em %', v_tabela;
    end if;
    if not (has_table_privilege('service_role', v_tabela, 'SELECT')
               and has_table_privilege('service_role', v_tabela, 'INSERT')
               and has_table_privilege('service_role', v_tabela, 'UPDATE')
               and has_table_privilege('service_role', v_tabela, 'DELETE')) then
      raise exception 'FALHOU: service_role sem SELECT/INSERT/UPDATE/DELETE em %', v_tabela;
    end if;
  end loop;

  -- site_captures: as três colunas novas, e a escrita continua só do servidor.
  if (select count(*) from information_schema.columns c
       where c.table_schema = 'public' and c.table_name = 'site_captures'
         and (c.column_name, c.data_type, c.is_nullable, coalesce(c.column_default, '')) in (
           ('source', 'text', 'NO', '''site''::text'),
           ('chat_session_id', 'uuid', 'YES', ''),
           ('email_hash', 'text', 'YES', ''))) <> 3 then
    raise exception 'FALHOU: site_captures sem source (text not null default site), chat_session_id (uuid) e email_hash (text)';
  end if;
  if has_table_privilege('authenticated', 'public.site_captures', 'INSERT,UPDATE,DELETE,TRUNCATE')
     or has_any_column_privilege('authenticated', 'public.site_captures', 'INSERT,UPDATE')
     or has_table_privilege('anon', 'public.site_captures', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
     or has_any_column_privilege('anon', 'public.site_captures', 'SELECT,INSERT,UPDATE') then
    raise exception 'FALHOU: anon/authenticated com escrita em site_captures';
  end if;

  -- Constraints pelo nome (as stores leem o nome no 23505; a conferência do bloco 2 lê no 23514/23503).
  select string_agg(x.nome, ', ') into v_ruins
    from (values
      ('public.chat_flows', 'chat_flows_public_id_key', 'u'),
      ('public.chat_flows', 'chat_flows_tenant_id_id_key', 'u'),
      ('public.chat_flows', 'chat_flows_public_id_formato', 'c'),
      ('public.chat_flows', 'chat_flows_nome_tamanho', 'c'),
      ('public.chat_flows', 'chat_flows_status_valido', 'c'),
      ('public.chat_flows', 'chat_flows_publicado_tem_versao', 'c'),
      ('public.chat_flows', 'chat_flows_versao_positiva', 'c'),
      ('public.chat_flows', 'chat_flows_draft_objeto', 'c'),
      ('public.chat_flows', 'chat_flows_appearance_objeto', 'c'),
      ('public.chat_flows', 'chat_flows_settings_objeto', 'c'),
      ('public.chat_flows', 'chat_flows_dominios_limite', 'c'),
      ('public.chat_flows', 'chat_flows_rev_positivo', 'c'),
      ('public.chat_flow_versions', 'chat_flow_versions_pkey', 'p'),
      ('public.chat_flow_versions', 'chat_flow_versions_flow_fk', 'f'),
      ('public.chat_flow_versions', 'chat_flow_versions_versao_positiva', 'c'),
      ('public.chat_flow_versions', 'chat_flow_versions_flow_objeto', 'c'),
      ('public.chat_sessions', 'chat_sessions_tenant_event_unique', 'u'),
      ('public.chat_sessions', 'chat_sessions_flow_fk', 'f'),
      ('public.chat_sessions', 'chat_sessions_capture_fk', 'f'),
      ('public.chat_sessions', 'chat_sessions_status_valido', 'c'),
      ('public.chat_sessions', 'chat_sessions_fields_so_qualificado', 'c'),
      ('public.chat_sessions', 'chat_sessions_capture_so_qualificado', 'c'),
      ('public.chat_sessions', 'chat_sessions_versao_positiva', 'c'),
      ('public.chat_sessions', 'chat_sessions_answers_objeto', 'c'),
      ('public.chat_sessions', 'chat_sessions_fields_objeto', 'c'),
      ('public.chat_sessions', 'chat_sessions_context_tamanho', 'c'),
      ('public.site_captures', 'site_captures_source_valido', 'c'),
      ('public.site_captures', 'site_captures_email_hash_formato', 'c'),
      ('public.site_captures', 'site_captures_chat_session_fk', 'f')
    ) as x(tabela, nome, tipo)
   where not exists (
     select 1 from pg_constraint c
      where c.conrelid = to_regclass(x.tabela) and c.conname = x.nome and c.contype::text = x.tipo);
  if v_ruins is not null then
    raise exception 'FALHOU: constraints ausentes ou de outro tipo: %', v_ruins;
  end if;

  -- FKs: para onde apontam, quantas colunas e o que fazem no delete (c = cascade, n = set null).
  select string_agg(x.nome, ', ') into v_ruins
    from (values
      ('public.chat_flow_versions', 'chat_flow_versions_flow_fk', 'public.chat_flows', 2, 'c'),
      ('public.chat_sessions', 'chat_sessions_flow_fk', 'public.chat_flows', 2, 'c'),
      ('public.chat_sessions', 'chat_sessions_capture_fk', 'public.site_captures', 1, 'n'),
      ('public.site_captures', 'site_captures_chat_session_fk', 'public.chat_sessions', 1, 'n'),
      ('public.chat_flows', 'chat_flows_campaign_id_fkey', 'public.campaign_groups', 1, 'n'),
      ('public.chat_flows', 'chat_flows_tenant_id_fkey', 'public.organizations', 1, 'c'),
      ('public.chat_flow_versions', 'chat_flow_versions_tenant_id_fkey', 'public.organizations', 1, 'c'),
      ('public.chat_sessions', 'chat_sessions_tenant_id_fkey', 'public.organizations', 1, 'c')
    ) as x(tabela, nome, alvo, colunas, no_delete)
   where not exists (
     select 1 from pg_constraint c
      where c.conrelid = to_regclass(x.tabela) and c.conname = x.nome and c.contype = 'f'
        and c.confrelid = to_regclass(x.alvo) and array_length(c.conkey, 1) = x.colunas
        and c.confdeltype::text = x.no_delete);
  if v_ruins is not null then
    raise exception 'FALHOU: FKs fora do contrato (alvo, colunas ou on delete): %', v_ruins;
  end if;

  select string_agg(i.nome, ', ') into v_ruins
    from unnest(array['chat_flows_tenant_created_idx', 'chat_flows_campaign_idx', 'chat_sessions_flow_created_idx',
                      'chat_sessions_flow_status_idx', 'chat_sessions_capture_idx',
                      'site_captures_chat_session_idx']) as i(nome)
   where to_regclass('public.' || i.nome) is null;
  if v_ruins is not null then
    raise exception 'FALHOU: índices ausentes: %', v_ruins;
  end if;
end $$;

-- 2) CHECKs, uniques e FKs pelo insert direto. Cada caso roda num begin … exception e compara o SQLSTATE e o
--    nome da constraint que recusou: recusa por outro motivo também é falha. Nos comandos, %1$L = TA,
--    %2$L = TB, %3$L = F1 e %4$L = S0 (format).
do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  tb constant uuid := 'c4a70000-0000-4000-8000-00000000000b';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  fb constant uuid := 'c4a70000-0000-4000-8000-0000000000f2';
  s0 constant uuid := 'c4a70000-0000-4000-8000-0000000000e0';
  v_f public.chat_flows;
  v_s public.chat_sessions;
  v_c public.site_captures;
  v_caso record;
  v_estado text;
  v_constraint text;
  v_msg text;
begin
  -- O que tem de passar, com os padrões do contrato.
  insert into public.chat_flows (id, tenant_id, public_id, name, draft)
  values (f1, ta, 'gw_c4a7000000000ta1', 'Check chat', '{"v": 1, "start": "a", "nodes": [], "edges": []}'),
         (fb, tb, 'gw_c4a7000000000tb1', 'Check chat TB', '{"v": 1, "start": "a", "nodes": [], "edges": []}');
  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  if v_f.status <> 'draft' or v_f.published_version is not null or v_f.appearance <> '{}'::jsonb
     or v_f.settings <> '{}'::jsonb or v_f.allowed_domains <> '{}'::text[] or v_f.campaign_id is not null
     or v_f.rev <> 1 or v_f.created_at is distinct from now() or v_f.updated_at is distinct from now() then
    raise exception 'FALHOU: chat novo com padrão errado: %', row_to_json(v_f);
  end if;

  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version) values (s0, ta, f1, 1);
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s0;
  if v_s.status <> 'aberta' or v_s.answers <> '{}'::jsonb or v_s.filled <> '{}'::text[]
     or v_s.event_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or v_s.fields is not null or v_s.capture_id is not null or v_s.ended_at is not null then
    raise exception 'FALHOU: sessão nova com padrão errado: %', row_to_json(v_s);
  end if;

  insert into public.site_captures (tenant_id, whatsapp, event_id) values (ta, '+5511900000001', 'check-chat-site-1');
  select * into v_c from public.site_captures where tenant_id = ta and event_id = 'check-chat-site-1';
  if v_c.source <> 'site' or v_c.chat_session_id is not null or v_c.email_hash is not null then
    raise exception 'FALHOU: cadastro do site com padrão errado: %', row_to_json(v_c);
  end if;

  -- O que tem de ser recusado.
  for v_caso in
    select * from (values
      ('chat: public_id fora do formato',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%1$L, 'gw_ABC', 'x', '{}')$q$,
       '23514', 'chat_flows_public_id_formato'),
      ('chat: public_id de TA repetido em TB',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%2$L, 'gw_c4a7000000000ta1', 'x', '{}')$q$,
       '23505', 'chat_flows_public_id_key'),
      ('chat: nome vazio',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%1$L, 'gw_c4a70000000000x1', '', '{}')$q$,
       '23514', 'chat_flows_nome_tamanho'),
      ('chat: nome com 81 caracteres',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%1$L, 'gw_c4a70000000000x2', repeat('n', 81), '{}')$q$,
       '23514', 'chat_flows_nome_tamanho'),
      ('chat: status desconhecido',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, status, published_version) values (%1$L, 'gw_c4a70000000000x3', 'x', '{}', 'xyz', 1)$q$,
       '23514', 'chat_flows_status_valido'),
      ('chat: publicado sem versão',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, status) values (%1$L, 'gw_c4a70000000000x4', 'x', '{}', 'published')$q$,
       '23514', 'chat_flows_publicado_tem_versao'),
      ('chat: pausado sem versão',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, status) values (%1$L, 'gw_c4a70000000000x5', 'x', '{}', 'paused')$q$,
       '23514', 'chat_flows_publicado_tem_versao'),
      ('chat: versão zero',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, published_version) values (%1$L, 'gw_c4a70000000000x6', 'x', '{}', 0)$q$,
       '23514', 'chat_flows_versao_positiva'),
      ('chat: draft que não é objeto',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%1$L, 'gw_c4a70000000000x7', 'x', '[]')$q$,
       '23514', 'chat_flows_draft_objeto'),
      ('chat: appearance que não é objeto',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, appearance) values (%1$L, 'gw_c4a70000000000x8', 'x', '{}', '[]')$q$,
       '23514', 'chat_flows_appearance_objeto'),
      ('chat: settings que não é objeto',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, settings) values (%1$L, 'gw_c4a70000000000x9', 'x', '{}', '"x"')$q$,
       '23514', 'chat_flows_settings_objeto'),
      ('chat: 11 sites autorizados',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, allowed_domains) values (%1$L, 'gw_c4a7000000000x10', 'x', '{}', (select array_agg('loja' || n || '.exemplo.com.br') from generate_series(1, 11) as g(n)))$q$,
       '23514', 'chat_flows_dominios_limite'),
      ('chat: rev zero',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, rev) values (%1$L, 'gw_c4a7000000000x11', 'x', '{}', 0)$q$,
       '23514', 'chat_flows_rev_positivo'),
      ('chat: campanha que não existe',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft, campaign_id) values (%1$L, 'gw_c4a7000000000x12', 'x', '{}', 'c4a70000-0000-4000-8000-0000000000c9')$q$,
       '23503', 'chat_flows_campaign_id_fkey'),
      ('versão: chat de TA gravado como de TB',
       $q$insert into public.chat_flow_versions (flow_id, version, tenant_id, flow) values (%3$L, 1, %2$L, '{}')$q$,
       '23503', 'chat_flow_versions_flow_fk'),
      ('versão: número zero',
       $q$insert into public.chat_flow_versions (flow_id, version, tenant_id, flow) values (%3$L, 0, %1$L, '{}')$q$,
       '23514', 'chat_flow_versions_versao_positiva'),
      ('versão: roteiro que não é objeto',
       $q$insert into public.chat_flow_versions (flow_id, version, tenant_id, flow) values (%3$L, 9, %1$L, '[]')$q$,
       '23514', 'chat_flow_versions_flow_objeto'),
      ('sessão: status desconhecido',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, status) values (%1$L, %3$L, 1, 'xyz')$q$,
       '23514', 'chat_sessions_status_valido'),
      ('sessão: aberta com nome',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, fields) values (%1$L, %3$L, 1, '{"nome": "Ana"}')$q$,
       '23514', 'chat_sessions_fields_so_qualificado'),
      ('sessão: desqualificada com nome',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, status, fields) values (%1$L, %3$L, 1, 'desqualificado', '{"nome": "Ana"}')$q$,
       '23514', 'chat_sessions_fields_so_qualificado'),
      ('sessão: aberta ganha nome por update',
       $q$update public.chat_sessions set fields = '{"nome": "Ana"}' where id = %4$L$q$,
       '23514', 'chat_sessions_fields_so_qualificado'),
      ('sessão: vira desqualificada levando nome',
       $q$update public.chat_sessions set status = 'desqualificado', fields = '{"nome": "Ana"}' where id = %4$L$q$,
       '23514', 'chat_sessions_fields_so_qualificado'),
      ('sessão: aberta com cadastro',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, capture_id) values (%1$L, %3$L, 1, (select id from public.site_captures where event_id = 'check-chat-site-1'))$q$,
       '23514', 'chat_sessions_capture_so_qualificado'),
      ('sessão: qualificada com fields que não é objeto',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, status, fields) values (%1$L, %3$L, 1, 'qualificado', '[]')$q$,
       '23514', 'chat_sessions_fields_objeto'),
      ('sessão: answers que não é objeto',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, answers) values (%1$L, %3$L, 1, '[]')$q$,
       '23514', 'chat_sessions_answers_objeto'),
      ('sessão: versão zero',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version) values (%1$L, %3$L, 0)$q$,
       '23514', 'chat_sessions_versao_positiva'),
      ('sessão: contexto com 121 caracteres',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, context) values (%1$L, %3$L, 1, repeat('k', 121))$q$,
       '23514', 'chat_sessions_context_tamanho'),
      ('sessão: chat de TA gravado como de TB',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version) values (%2$L, %3$L, 1)$q$,
       '23503', 'chat_sessions_flow_fk'),
      ('sessão: event_id repetido na loja',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version, event_id) select tenant_id, flow_id, 1, event_id from public.chat_sessions where id = %4$L$q$,
       '23505', 'chat_sessions_tenant_event_unique'),
      ('cadastro: source desconhecido',
       $q$insert into public.site_captures (tenant_id, whatsapp, event_id, source) values (%1$L, '+5511900000002', 'check-chat-site-2', 'xyz')$q$,
       '23514', 'site_captures_source_valido'),
      ('cadastro: email_hash curto',
       $q$insert into public.site_captures (tenant_id, whatsapp, event_id, email_hash) values (%1$L, '+5511900000002', 'check-chat-site-3', 'abc')$q$,
       '23514', 'site_captures_email_hash_formato'),
      ('cadastro: email_hash em maiúsculas',
       $q$insert into public.site_captures (tenant_id, whatsapp, event_id, email_hash) values (%1$L, '+5511900000002', 'check-chat-site-4', repeat('A', 64))$q$,
       '23514', 'site_captures_email_hash_formato'),
      ('cadastro: sessão que não existe',
       $q$insert into public.site_captures (tenant_id, whatsapp, event_id, source, chat_session_id) values (%1$L, '+5511900000002', 'check-chat-site-5', 'chat', 'c4a70000-0000-4000-8000-0000000000e9')$q$,
       '23503', 'site_captures_chat_session_fk')
    ) as t(nome, comando, estado, constraint_esperada)
  loop
    begin
      execute format(v_caso.comando, ta, tb, f1, s0);
      v_estado := 'aceito';
      v_constraint := null;
      v_msg := null;
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate, v_constraint = constraint_name, v_msg = message_text;
    end;
    if v_estado is distinct from v_caso.estado or v_constraint is distinct from v_caso.constraint_esperada then
      raise exception 'FALHOU: % → % / % (%); esperado % / %',
        v_caso.nome, v_estado, v_constraint, v_msg, v_caso.estado, v_caso.constraint_esperada;
    end if;
  end loop;

  -- Nada do que foi recusado ficou.
  if (select count(*) from public.chat_flows where tenant_id in (ta, tb)) <> 2
     or (select count(*) from public.chat_sessions where tenant_id in (ta, tb)) <> 1
     or (select count(*) from public.chat_flow_versions where tenant_id in (ta, tb)) <> 0
     or (select count(*) from public.site_captures where tenant_id in (ta, tb)) <> 1 then
    raise exception 'FALHOU: um caso recusado deixou linha';
  end if;
  select * into v_s from public.chat_sessions where id = s0;
  if v_s.status <> 'aberta' or v_s.fields is not null then
    raise exception 'FALHOU: a sessão S0 mudou num caso recusado: %', row_to_json(v_s);
  end if;
end $$;

-- Assinaturas para a baseline (dentro da transação, para aparecer também no dry-run).
select json_object_agg(kind || '|' || nome, sig order by kind || '|' || nome collate "C") as r
  from public.schema_signature()
 where nome like 'chat\_%' or nome in ('site_captures', 'tenant_settings', 'tenant_settings_guard_chat_flag()');
rollback;
```

- [ ] **Step 2: Rodar e ver falhar.** De `apps\web`:

```powershell
supabase db query --linked -o json -f ..\..\infra\tests\chat-do-site-check.sql
```

Expected: erro com `FALHOU: tabela public.chat_flows ausente`. Nada fica gravado (o erro aborta a transação aberta pelo `begin;` do arquivo).

- [ ] **Step 3: Migração, cabeçalho e seções 1 a 5.** Criar `apps/web/supabase/migrations/20261207120000_chat_do_site.sql`:

```sql
-- 2026-12-07 — Chat do site, PR 1: banco (spec docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md;
-- nomes no "Contrato entre os PRs" de docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md; plano
-- docs/superpowers/plans/2026-12-06-chat-do-site-pr1-banco.md).
--
-- O chat que o lojista cola no site dele: o roteiro em edição e a configuração (chat_flows), cada versão
-- publicada, imutável (chat_flow_versions), e uma linha por conversa iniciada (chat_sessions). Só o
-- qualificado vira cadastro: public.chat_concluir grava em site_captures (source = 'chat') sob trava de linha
-- da sessão, e o funil de anúncios, a origem da venda do Bling e o Purchase passam a valer sem mexer em
-- relatório. Desqualificado e conversa largada ficam em chat_sessions sem nome e sem número (CHECK).
--
-- Quem grava é o servidor (service_role), com o tenant_id explícito. As três tabelas têm RLS ligado e uma
-- policy só de leitura para membro da loja (segunda linha: o filtro .eq('tenant_id') das stores é a primeira).
-- As duas RPCs são security definer com search_path vazio e executam só como service_role.
--
-- Idempotente (if not exists, or replace, constraint com guarda): o job pode morrer entre aplicar e registrar,
-- e o próximo run reaplica o arquivo. Muda a baseline (t|chat_flows, t|chat_flow_versions, t|chat_sessions,
-- f|chat_publicar, f|chat_concluir, f|tenant_settings_guard_chat_flag; t|site_captures e t|tenant_settings
-- mudam de hash). O gate de drift não vê RLS, policy, ACL, CHECK, índice, trigger nem corpo de função:
-- conferir com infra/tests/chat-do-site-check.sql nos dois bancos.

-- 1) O chat. public_id (gw_ + 16) é o que vai na linha de instalação; não é segredo. draft é o roteiro em
--    edição (ChatFlow); published_version aponta a versão que a visita vê. appearance, settings e
--    allowed_domains valem ao salvar. campaign_id é a campanha (campaign_groups, como
--    bling_connections.meta_campaign_id) que empresta pixel e token ao CAPI. rev é a trava otimista do painel.
create table if not exists public.chat_flows (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.organizations(id) on delete cascade,
  public_id         text not null,
  name              text not null,
  status            text not null default 'draft',
  draft             jsonb not null,
  published_version integer,
  appearance        jsonb not null default '{}'::jsonb,
  settings          jsonb not null default '{}'::jsonb,
  allowed_domains   text[] not null default '{}',
  campaign_id       uuid references public.campaign_groups(id) on delete set null,
  rev               integer not null default 1,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint chat_flows_public_id_key unique (public_id),
  -- Alvo das FKs compostas de chat_flow_versions e chat_sessions.
  constraint chat_flows_tenant_id_id_key unique (tenant_id, id),
  constraint chat_flows_public_id_formato check (public_id ~ '^gw_[a-z0-9]{16}$'),
  constraint chat_flows_nome_tamanho check (char_length(name) between 1 and 80),
  constraint chat_flows_status_valido check (status in ('draft', 'published', 'paused')),
  constraint chat_flows_publicado_tem_versao check (status = 'draft' or published_version is not null),
  constraint chat_flows_versao_positiva check (published_version is null or published_version >= 1),
  constraint chat_flows_draft_objeto check (jsonb_typeof(draft) = 'object'),
  constraint chat_flows_appearance_objeto check (jsonb_typeof(appearance) = 'object'),
  constraint chat_flows_settings_objeto check (jsonb_typeof(settings) = 'object'),
  constraint chat_flows_dominios_limite check (cardinality(allowed_domains) <= 10),
  constraint chat_flows_rev_positivo check (rev >= 1)
);

comment on table public.chat_flows is
  'Chat do site: roteiro em edição (draft), aparência, ajustes e sites autorizados de um chat embutível. public_id (gw_…) é o id da linha de instalação. Escrita só do servidor.';

create index if not exists chat_flows_tenant_created_idx on public.chat_flows (tenant_id, created_at desc);
-- Lado filho da FK: apagar campanha não varre a tabela.
create index if not exists chat_flows_campaign_idx on public.chat_flows (campaign_id) where campaign_id is not null;

-- 2) Versões publicadas. Uma linha por "Publicar alterações"; a sessão guarda o número e o servidor refaz o
--    caminho na versão que a visita viu. A FK composta garante que a versão é da mesma loja do chat.
create table if not exists public.chat_flow_versions (
  flow_id      uuid not null,
  version      integer not null,
  tenant_id    uuid not null references public.organizations(id) on delete cascade,
  flow         jsonb not null,
  published_by uuid,
  published_at timestamptz not null default now(),
  constraint chat_flow_versions_pkey primary key (flow_id, version),
  constraint chat_flow_versions_flow_fk foreign key (tenant_id, flow_id)
    references public.chat_flows (tenant_id, id) on delete cascade,
  constraint chat_flow_versions_versao_positiva check (version >= 1),
  constraint chat_flow_versions_flow_objeto check (jsonb_typeof(flow) = 'object')
);

comment on table public.chat_flow_versions is
  'Chat do site: roteiro publicado, uma linha por versão. Gravada por public.chat_publicar; ninguém altera depois.';

-- 3) Conversas. Nasce na primeira resposta. answers = { id da pergunta: id da opção }; filled = ids dos
--    campos preenchidos, sem valor. Não existe coluna de telefone: o número só entra em site_captures, pelo
--    chat_concluir. fields (nome e textos livres) e capture_id só existem em sessão qualificada.
create table if not exists public.chat_sessions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.organizations(id) on delete cascade,
  flow_id             uuid not null,
  flow_version        integer not null,
  status              text not null default 'aberta',
  answers             jsonb not null default '{}'::jsonb,
  filled              text[] not null default '{}',
  last_node           text,
  end_node            text,
  label               text,
  code                text,
  reason              text,
  context             text,
  page_url            text,
  entry_url           text,
  referrer            text,
  utm_source          text,
  utm_medium          text,
  utm_campaign        text,
  utm_content         text,
  utm_term            text,
  fbclid              text,
  gclid               text,
  fbc                 text,
  fbp                 text,
  embed_origin        text,
  -- O mesmo id vai no Lead do pixel e no do CAPI, e vira o event_id do cadastro.
  event_id            text not null default (gen_random_uuid())::text,
  capture_id          uuid,
  fields              jsonb,
  whatsapp_clicked_at timestamptz,
  pixel_fired_at      timestamptz,
  lead_capi_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  ended_at            timestamptz,
  constraint chat_sessions_tenant_event_unique unique (tenant_id, event_id),
  constraint chat_sessions_flow_fk foreign key (tenant_id, flow_id)
    references public.chat_flows (tenant_id, id) on delete cascade,
  constraint chat_sessions_capture_fk foreign key (capture_id)
    references public.site_captures (id) on delete set null,
  constraint chat_sessions_status_valido check (status in ('aberta', 'qualificado', 'desqualificado')),
  -- Dado pessoal de quem não passou não tem onde ficar.
  constraint chat_sessions_fields_so_qualificado check (fields is null or status = 'qualificado'),
  constraint chat_sessions_capture_so_qualificado check (capture_id is null or status = 'qualificado'),
  constraint chat_sessions_versao_positiva check (flow_version >= 1),
  constraint chat_sessions_answers_objeto check (jsonb_typeof(answers) = 'object'),
  constraint chat_sessions_fields_objeto check (fields is null or jsonb_typeof(fields) = 'object'),
  constraint chat_sessions_context_tamanho check (context is null or char_length(context) <= 120)
);

comment on table public.chat_sessions is
  'Chat do site: uma linha por conversa iniciada (respostas de toque, origem do anúncio, resultado). Sem telefone; nome e texto livre (fields) só em sessão qualificada. Nunca guarda IP nem user-agent. Escrita só do servidor.';

create index if not exists chat_sessions_flow_created_idx
  on public.chat_sessions (tenant_id, flow_id, created_at desc);
create index if not exists chat_sessions_flow_status_idx
  on public.chat_sessions (tenant_id, flow_id, status, created_at desc);
-- Lado filho da FK: apagar um cadastro não varre as conversas.
create index if not exists chat_sessions_capture_idx
  on public.chat_sessions (capture_id) where capture_id is not null;

-- 4) O cadastro sabe de onde veio. source = 'chat' só pelo chat_concluir; o resto continua 'site'.
--    email_hash = sha256 do e-mail em minúsculas (formato do `em` do Meta); o texto do e-mail não é guardado.
alter table public.site_captures
  add column if not exists source text not null default 'site',
  add column if not exists chat_session_id uuid,
  add column if not exists email_hash text;

-- add constraint não tem "if not exists": guarda por nome.
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.site_captures'::regclass and conname = 'site_captures_source_valido') then
    alter table public.site_captures
      add constraint site_captures_source_valido check (source in ('site', 'chat'));
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.site_captures'::regclass and conname = 'site_captures_email_hash_formato') then
    alter table public.site_captures
      add constraint site_captures_email_hash_formato check (email_hash ~ '^[0-9a-f]{64}$');
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.site_captures'::regclass and conname = 'site_captures_chat_session_fk') then
    alter table public.site_captures
      add constraint site_captures_chat_session_fk foreign key (chat_session_id)
        references public.chat_sessions (id) on delete set null;
  end if;
end
$$;

comment on column public.site_captures.source is
  'De onde veio o cadastro: site (POST /api/integracoes/cadastro) ou chat (public.chat_concluir).';
comment on column public.site_captures.email_hash is
  'sha256 do e-mail em minúsculas, quando o roteiro do chat pede e-mail. O texto do e-mail não é guardado.';

-- Lado filho da FK: apagar um chat (e as conversas dele) não varre os cadastros.
create index if not exists site_captures_chat_session_idx
  on public.site_captures (chat_session_id) where chat_session_id is not null;

-- 5) RLS e privilégios. Leitura para membro da loja; escrita só do servidor. O event trigger
--    ensure_anon_revoked já tira anon e a escrita de authenticated em tabela nova; explícito para não
--    depender dele estar aplicado no banco.
alter table public.chat_flows enable row level security;
alter table public.chat_flow_versions enable row level security;
alter table public.chat_sessions enable row level security;

drop policy if exists "chat_flows_tenant_read" on public.chat_flows;
create policy "chat_flows_tenant_read" on public.chat_flows
  for select to authenticated using (app.has_membership(tenant_id));

drop policy if exists "chat_flow_versions_tenant_read" on public.chat_flow_versions;
create policy "chat_flow_versions_tenant_read" on public.chat_flow_versions
  for select to authenticated using (app.has_membership(tenant_id));

drop policy if exists "chat_sessions_tenant_read" on public.chat_sessions;
create policy "chat_sessions_tenant_read" on public.chat_sessions
  for select to authenticated using (app.has_membership(tenant_id));

revoke all on public.chat_flows, public.chat_flow_versions, public.chat_sessions
  from public, anon, authenticated;
grant select on public.chat_flows, public.chat_flow_versions, public.chat_sessions to authenticated;
grant select, insert, update, delete on public.chat_flows, public.chat_flow_versions, public.chat_sessions
  to service_role;
```

- [ ] **Step 4: Ordem de aplicação.** Acrescentar no fim de `deploy/supabase/apply-order.txt`, logo depois da linha de `20261205120000_notifications_rastreio_problema_unico.sql`, sem linha em branco no meio e com quebra de linha no fim:

```text
# 07/12: chat do site, PR 1. Tabelas chat_flows, chat_flow_versions e chat_sessions; origem do cadastro em
# site_captures (source, chat_session_id, email_hash); tenant_settings.chat_enabled com guarda; RPCs chat_publicar
# e chat_concluir (só service_role). Muda a baseline. O drift não vê RLS, policy, ACL, CHECK, índice, trigger nem
# corpo de função: conferir com infra/tests/chat-do-site-check.sql nos dois bancos.
apps/web/supabase/migrations/20261207120000_chat_do_site.sql
```

- [ ] **Step 5: Dry-run passa.** Rodar o dry-run (seção "Dry-run" acima). Expected: sem erro, e a última linha traz `r` com cinco chaves. `t|tenant_settings` ainda com o valor antigo, porque a coluna entra na Task 2:

```json
{
  "t|chat_flow_versions": "be9824b9df25c4c59b3a9083771d5767",
  "t|chat_flows": "d7b3ebc4eb4499529e23d7d56ee5cc14",
  "t|chat_sessions": "c25c3abe529472e975bb202303f0f0d4",
  "t|site_captures": "670d40b79346a819818e449d8d76a99d",
  "t|tenant_settings": "f8dd15dcffb88d6a3e9df991d7337f85"
}
```

- [ ] **Step 6: Commit.** Só local, sem push.

```powershell
git add infra/tests/chat-do-site-check.sql apps/web/supabase/migrations/20261207120000_chat_do_site.sql deploy/supabase/apply-order.txt
git commit -m "feat(db): site chat tables, capture source columns and read-only RLS"
```

### Task 2: Liberação por loja (`chat_enabled`) e a trava

**Files:** Modify `infra/tests/chat-do-site-check.sql` (bloco 3), `apps/web/supabase/migrations/20261207120000_chat_do_site.sql` (seção 6).

**Interfaces:**
- Consumes: `public.tenant_settings` (pk `tenant_id`). O molde é o das travas que existem: `tenant_settings_guard_instagram_flag` (`20261003120000`) e `tenant_settings_guard_recuperar_rastreio_flags` (`20261030120000`). Cada liberação tem a própria função e o próprio trigger; não se edita a função de outra feature.
- Produces: `tenant_settings.chat_enabled boolean not null default false`; função e trigger `tenant_settings_guard_chat_flag`. Quem liga é `POST /api/admin/tenants/[id]/chat` (PR 7), pelo service-role. `chatPublicado` (PR 3) lê a coluna.

- [ ] **Step 1: Conferência que falha.** Em `infra/tests/chat-do-site-check.sql`, inserir o bloco 3 antes do comentário `-- Assinaturas para a baseline`, com uma linha em branco antes e outra depois:

```sql
-- 3) A liberação por loja: coluna, trigger e a trava na prática. O servidor liga e desliga; authenticated,
--    mesmo com grant por coluna (o cenário que a trava existe para segurar), não liga.
do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
begin
  if not exists (
    select 1 from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = 'tenant_settings' and c.column_name = 'chat_enabled'
       and c.data_type = 'boolean' and c.is_nullable = 'NO' and c.column_default = 'false'
  ) then
    raise exception 'FALHOU: tenant_settings.chat_enabled não é boolean not null default false';
  end if;
  -- tgtype: 1 = por linha, 2 = before, 4 = insert, 16 = update.
  if not exists (
    select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
     where t.tgrelid = 'public.tenant_settings'::regclass and not t.tgisinternal
       and t.tgname = 'tenant_settings_guard_chat_flag' and t.tgenabled = 'O'
       and (t.tgtype & 23) = 23
       and p.oid = to_regprocedure('public.tenant_settings_guard_chat_flag()')
       and p.prosrc like '%chat_enabled%' and not p.prosecdef
       and exists (select 1 from unnest(p.proconfig) as c(cfg) where c.cfg like 'search_path=%')
  ) then
    raise exception 'FALHOU: tenant_settings sem o trigger tenant_settings_guard_chat_flag (before insert or update, por linha, ligado, search_path fixo)';
  end if;
  if has_function_privilege('anon', 'public.tenant_settings_guard_chat_flag()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.tenant_settings_guard_chat_flag()', 'EXECUTE') then
    raise exception 'FALHOU: anon/authenticated com EXECUTE em tenant_settings_guard_chat_flag';
  end if;

  insert into public.tenant_settings (tenant_id, chat_enabled) values (ta, true);
  update public.tenant_settings set chat_enabled = false where tenant_id = ta;
  if not found then
    raise exception 'FALHOU: o servidor não desligou chat_enabled';
  end if;
  update public.tenant_settings set chat_enabled = true where tenant_id = ta;
end $$;

grant insert (tenant_id, chat_enabled) on public.tenant_settings to authenticated;
set local role authenticated;

do $$
begin
  begin
    insert into public.tenant_settings (tenant_id, chat_enabled)
    values ('c4a70000-0000-4000-8000-00000000000b', true);
    raise exception 'FALHOU: authenticated ligou chat_enabled';
  exception when insufficient_privilege then
    if sqlerrm not like '%chat_enabled so pode ser alterado pelo servidor%' then
      raise exception 'FALHOU: recusado por outro motivo, não pela trava: %', sqlerrm;
    end if;
  end;
end $$;

reset role;
revoke insert (tenant_id, chat_enabled) on public.tenant_settings from authenticated;
```

- [ ] **Step 2: Rodar e ver falhar.** Rodar o dry-run. Expected: `FALHOU: tenant_settings.chat_enabled não é boolean not null default false`.

- [ ] **Step 3: Seção 6 da migração.** Acrescentar no fim de `apps/web/supabase/migrations/20261207120000_chat_do_site.sql`, depois de uma linha em branco:

```sql
-- 6) Liberação por loja, como instagram_enabled e rastreio_enabled. Quem liga é o admin.
alter table public.tenant_settings
  add column if not exists chat_enabled boolean not null default false;

comment on column public.tenant_settings.chat_enabled is
  'Chat do site liberado para a loja (admin na fase 1). Só o servidor muda (tenant_settings_guard_chat_flag).';

-- Trava com a forma das de instagram_enabled (20261003120000) e recuperar/rastreio (20261030120000): cada
-- liberação tem a própria função e o próprio trigger. authenticated já não escreve em tenant_settings
-- (20261004120000), mas um grant por coluna no futuro destravaria a liberação pelo PATCH do PostgREST.
create or replace function public.tenant_settings_guard_chat_flag()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.chat_enabled is true then
        raise exception 'chat_enabled so pode ser alterado pelo servidor' using errcode = '42501';
      end if;
    elsif new.chat_enabled is distinct from old.chat_enabled then
      raise exception 'chat_enabled so pode ser alterado pelo servidor' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.tenant_settings_guard_chat_flag() from public, anon, authenticated;

drop trigger if exists tenant_settings_guard_chat_flag on public.tenant_settings;
create trigger tenant_settings_guard_chat_flag
  before insert or update on public.tenant_settings
  for each row execute function public.tenant_settings_guard_chat_flag();
```

- [ ] **Step 4: Dry-run passa.** Expected: sem erro; `r` ganha `"f|tenant_settings_guard_chat_flag()": "e8c9208442517f72c1f64ecc6b5cfb2d"` e `t|tenant_settings` passa a `441c3a63447b3ed384af983dcd7e019b`.

- [ ] **Step 5: Commit.**

```powershell
git add infra/tests/chat-do-site-check.sql apps/web/supabase/migrations/20261207120000_chat_do_site.sql
git commit -m "feat(db): chat_enabled flag guarded against authenticated writes"
```

### Task 3: `chat_publicar`

**Files:** Modify `infra/tests/chat-do-site-check.sql` (bloco 4), `apps/web/supabase/migrations/20261207120000_chat_do_site.sql` (seção 7).

**Interfaces:**
- Consumes: `chat_flows` e `chat_flow_versions` (Task 1).
- Produces: `public.chat_publicar(p_tenant uuid, p_flow uuid, p_roteiro jsonb, p_por uuid) returns integer`. Devolve o número da versão gravada. Deixa o chat com `draft = p_roteiro`, `published_version` = a versão, `status = 'published'`, `rev = rev + 1`, `updated_at = now()`. Não confere `rev` (a trava otimista do painel é da store do PR 7, antes de chamar). Erro: `chat_nao_encontrado`.

- [ ] **Step 1: Conferência que falha.** Inserir o bloco 4 antes do comentário `-- Assinaturas para a baseline`, com uma linha em branco antes e outra depois:

```sql
-- 4) public.chat_publicar: contrato, numeração das versões e a loja errada.
do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  tb constant uuid := 'c4a70000-0000-4000-8000-00000000000b';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  v_r1 constant jsonb := '{"v": 1, "start": "p1", "nodes": [], "edges": []}';
  v_r2 constant jsonb := '{"v": 1, "start": "p2", "nodes": [], "edges": []}';
  v_r3 constant jsonb := '{"v": 1, "start": "p3", "nodes": [], "edges": []}';
  v_por constant uuid := 'c4a70000-0000-4000-8000-0000000000d1';
  v_ruins text;
  v_src text;
  v_n integer;
  v_f public.chat_flows;
  v_v public.chat_flow_versions;
  v_msg text;
begin
  select string_agg(f.sig, ', ') into v_ruins
    from (values ('public.chat_publicar(uuid,uuid,jsonb,uuid)')) as f(sig)
    left join pg_proc p on p.oid = to_regprocedure(f.sig)
   where p.oid is null
      or not p.prosecdef
      or not exists (select 1 from unnest(p.proconfig) as c(cfg) where c.cfg = 'search_path=""')
      or pg_get_function_result(p.oid) <> 'integer'
      or has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('authenticated', p.oid, 'EXECUTE')
      or not has_function_privilege('service_role', p.oid, 'EXECUTE');
  if v_ruins is not null then
    raise exception 'FALHOU: fora do contrato (existe, security definer, search_path vazio, devolve integer, EXECUTE só do service_role): %', v_ruins;
  end if;

  -- A trava vem antes de gravar a versão: duas publicações ao mesmo tempo não pegam o mesmo número.
  select regexp_replace(lower(p.prosrc), '--[^\n]*', '', 'g') into v_src
    from pg_proc p where p.oid = 'public.chat_publicar(uuid,uuid,jsonb,uuid)'::regprocedure;
  if not (0 < position('for update' in v_src)
          and position('for update' in v_src) < position('insert into public.chat_flow_versions' in v_src)
          and position('f.tenant_id = p_tenant' in v_src) > 0) then
    raise exception 'FALHOU: chat_publicar precisa travar o chat (com a loja) antes de gravar a versão';
  end if;

  -- Primeira publicação
  v_n := public.chat_publicar(ta, f1, v_r1, v_por);
  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  select * into v_v from public.chat_flow_versions where flow_id = f1 and version = 1;
  if v_n is distinct from 1 or v_f.status <> 'published' or v_f.published_version is distinct from 1
     or v_f.rev <> 2 or v_f.draft is distinct from v_r1
     or v_v.tenant_id is distinct from ta or v_v.flow is distinct from v_r1
     or v_v.published_by is distinct from v_por or v_v.published_at is distinct from now() then
    raise exception 'FALHOU: primeira publicação devolveu %, chat % e versão %', v_n, row_to_json(v_f), row_to_json(v_v);
  end if;

  -- Segunda: versão 2, a 1 fica como estava
  v_n := public.chat_publicar(ta, f1, v_r2, null);
  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  select * into v_v from public.chat_flow_versions where flow_id = f1 and version = 1;
  if v_n is distinct from 2 or v_f.published_version is distinct from 2 or v_f.rev <> 3
     or v_f.draft is distinct from v_r2 or v_v.flow is distinct from v_r1 then
    raise exception 'FALHOU: segunda publicação devolveu %, chat % e versão 1 %', v_n, row_to_json(v_f), row_to_json(v_v);
  end if;

  -- Chat pausado volta a publicado
  update public.chat_flows set status = 'paused' where tenant_id = ta and id = f1;
  v_n := public.chat_publicar(ta, f1, v_r3, null);
  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  if v_n is distinct from 3 or v_f.status <> 'published' or v_f.published_version is distinct from 3 or v_f.rev <> 4 then
    raise exception 'FALHOU: publicar o chat pausado devolveu % e deixou %', v_n, row_to_json(v_f);
  end if;

  -- Outra loja não acha o chat; chat que não existe também não
  begin
    perform public.chat_publicar(tb, f1, v_r1, null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'chat_nao_encontrado' then
    raise exception 'FALHOU: TB publicou o chat de TA, ou foi recusada com outra mensagem: %', v_msg;
  end if;
  begin
    perform public.chat_publicar(ta, 'c4a70000-0000-4000-8000-0000000000f9', v_r1, null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'chat_nao_encontrado' then
    raise exception 'FALHOU: chat inexistente publicado, ou recusado com outra mensagem: %', v_msg;
  end if;

  select * into v_f from public.chat_flows where tenant_id = ta and id = f1;
  if (select count(*) from public.chat_flow_versions where flow_id = f1) <> 3
     or (select count(*) from public.chat_flow_versions where tenant_id = tb) <> 0
     or v_f.published_version is distinct from 3 or v_f.rev <> 4 or v_f.draft is distinct from v_r3 then
    raise exception 'FALHOU: a publicação recusada mexeu no chat de TA: %', row_to_json(v_f);
  end if;
end $$;
```

- [ ] **Step 2: Rodar e ver falhar.** Rodar o dry-run. Expected: `FALHOU: fora do contrato (existe, security definer, search_path vazio, devolve integer, EXECUTE só do service_role): public.chat_publicar(uuid,uuid,jsonb,uuid)`.

- [ ] **Step 3: Seção 7 da migração.** Acrescentar no fim do arquivo, depois de uma linha em branco:

```sql
-- 7) Publicar. Trava a linha do chat (com a loja), grava a versão seguinte e aponta o chat para ela. Duas
--    publicações ao mesmo tempo viram duas versões em sequência: a segunda espera a trava e lê o número novo.
--    Chat inexistente ou de outra loja: 'chat_nao_encontrado'.
create or replace function public.chat_publicar(p_tenant uuid, p_flow uuid, p_roteiro jsonb, p_por uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_versao integer;
begin
  select coalesce(f.published_version, 0) + 1 into v_versao
    from public.chat_flows f
   where f.tenant_id = p_tenant and f.id = p_flow
     for update;
  if not found then
    raise exception 'chat_nao_encontrado';
  end if;

  insert into public.chat_flow_versions (flow_id, version, tenant_id, flow, published_by)
  values (p_flow, v_versao, p_tenant, p_roteiro, p_por);

  update public.chat_flows f
     set draft = p_roteiro,
         published_version = v_versao,
         status = 'published',
         rev = f.rev + 1,
         updated_at = now()
   where f.tenant_id = p_tenant and f.id = p_flow;

  return v_versao;
end;
$$;

comment on function public.chat_publicar(uuid, uuid, jsonb, uuid) is
  'Chat do site: grava a próxima versão do roteiro e publica o chat, sob trava de linha. Só service_role; a rota passa o tenant da sessão do painel.';

revoke all on function public.chat_publicar(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.chat_publicar(uuid, uuid, jsonb, uuid) to service_role;
```

- [ ] **Step 4: Dry-run passa.** Expected: sem erro; `r` ganha `"f|chat_publicar(p_tenant uuid, p_flow uuid, p_roteiro jsonb, p_por uuid)": "230eb6b5304a2bb1f0668777e23a16b0"`.

- [ ] **Step 5: Commit.**

```powershell
git add infra/tests/chat-do-site-check.sql apps/web/supabase/migrations/20261207120000_chat_do_site.sql
git commit -m "feat(db): publish a chat version under a row lock"
```

### Task 4: `chat_concluir`, os privilégios na prática e o funil

**Files:** Modify `infra/tests/chat-do-site-check.sql` (blocos 5, 6 e 7), `apps/web/supabase/migrations/20261207120000_chat_do_site.sql` (seção 8).

**Interfaces:**
- Consumes: `chat_sessions` e as colunas novas de `site_captures` (Task 1); `public.phone_key(text)`; `public.tracked_links (id, tenant_id)`. Só na conferência: `public.orders` e `public.attribution_report(uuid, date, date)`.
- Produces: `public.chat_concluir(p_tenant uuid, p_sessao uuid, p_whatsapp text, p_email_hash text, p_campos jsonb, p_respostas jsonb, p_preenchidos text[], p_fim text, p_etiqueta text, p_codigo text, p_tracked_link uuid) returns table (capture_id uuid, novo boolean)`. Uma linha por chamada.
  - Sessão `aberta`: grava o cadastro (`source = 'chat'`, `event_id`, `page_url`, UTMs, `fbclid`, `fbc` e `fbp` copiados da sessão), marca a sessão (`status`, `capture_id`, `fields`, `answers`, `filled`, `last_node`, `end_node`, `label`, `code`, `ended_at`, `updated_at`) e devolve `novo = true`.
  - Sessão já `qualificado`: devolve o `capture_id` gravado e `novo = false`. Não muda nada, mesmo com dados diferentes.
  - Erros: `sessao_nao_encontrada`, `sessao_desqualificada`, `whatsapp_invalido`. `p_email_hash` fora do formato sobe como `23514` em `site_captures_email_hash_formato`.
  - `p_respostas` e `p_preenchidos` nulos mantêm o que a sessão tinha. `p_tracked_link` nulo ou de outra loja grava `tracked_link_id` nulo.

- [ ] **Step 1: Conferência que falha.** Inserir os blocos 5, 6 e 7 antes do comentário `-- Assinaturas para a baseline`, com uma linha em branco antes e outra depois:

```sql
-- 5) public.chat_concluir: contrato, loja errada, sessão desqualificada, número ruim, o cadastro gravado,
--    a segunda chamada (idempotência), event_id que já era de um cadastro, link de outra loja e os dois
--    on delete set null.
do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  tb constant uuid := 'c4a70000-0000-4000-8000-00000000000b';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  s1 constant uuid := 'c4a70000-0000-4000-8000-0000000000e1';
  s2 constant uuid := 'c4a70000-0000-4000-8000-0000000000e2';
  s3 constant uuid := 'c4a70000-0000-4000-8000-0000000000e3';
  s4 constant uuid := 'c4a70000-0000-4000-8000-0000000000e4';
  v_sig constant text := 'public.chat_concluir(uuid,uuid,text,text,jsonb,jsonb,text[],text,text,text,uuid)';
  v_hash constant text := repeat('ab', 32);
  v_campos constant jsonb := '{"nome": "Ana", "textos": {"n9": "Loja de bairro"}, "email": true}';
  v_respostas constant jsonb := '{"p1": "loja", "p2": "semana"}';
  v_ruins text;
  v_src text;
  v_la uuid;
  v_lb uuid;
  v_r record;
  v_r2 record;
  v_s public.chat_sessions;
  v_c public.site_captures;
  v_previo uuid;
  v_msg text;
  v_estado text;
begin
  select string_agg(f.sig, ', ') into v_ruins
    from (values (v_sig)) as f(sig)
    left join pg_proc p on p.oid = to_regprocedure(f.sig)
   where p.oid is null
      or not p.prosecdef
      or not exists (select 1 from unnest(p.proconfig) as c(cfg) where c.cfg = 'search_path=""')
      or pg_get_function_result(p.oid) <> 'TABLE(capture_id uuid, novo boolean)'
      or has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('authenticated', p.oid, 'EXECUTE')
      or not has_function_privilege('service_role', p.oid, 'EXECUTE');
  if v_ruins is not null then
    raise exception 'FALHOU: fora do contrato (existe, security definer, search_path vazio, devolve (capture_id, novo), EXECUTE só do service_role): %', v_ruins;
  end if;

  -- Prova do toque duplo (a conferência é uma sessão só; a prova é a ordem no corpo mais a semântica do
  -- Postgres: em READ COMMITTED o segundo for update espera o primeiro commit e relê a linha já qualificada).
  select regexp_replace(lower(p.prosrc), '--[^\n]*', '', 'g') into v_src
    from pg_proc p where p.oid = to_regprocedure(v_sig);
  if not (0 < position('for update' in v_src)
          and position('for update' in v_src) < position('v_sessao.status = ''qualificado''' in v_src)
          and position('v_sessao.status = ''qualificado''' in v_src) < position('insert into public.site_captures' in v_src)
          and position('insert into public.site_captures' in v_src) < position('update public.chat_sessions' in v_src)
          and position('s.tenant_id = p_tenant' in v_src) > 0
          and position('do nothing' in v_src) > 0) then
    raise exception 'FALHOU: chat_concluir precisa travar a sessão (com a loja) antes de olhar o status e de gravar o cadastro';
  end if;

  insert into public.tracked_links (tenant_id, slug, target_url)
  values (ta, 'check-chat-c4a7-la', 'https://chat.whatsapp.com/check-chat-ta') returning id into v_la;
  insert into public.tracked_links (tenant_id, slug, target_url)
  values (tb, 'check-chat-c4a7-lb', 'https://chat.whatsapp.com/check-chat-tb') returning id into v_lb;

  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version, answers, filled, last_node, context,
    page_url, entry_url, referrer, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
    fbclid, gclid, fbc, fbp, embed_origin)
  values (s1, ta, f1, 1, '{"p1": "loja"}', array['n1'], 'p2', 'Kit Verão',
    'https://loja-exemplo.com.br/atendimento', 'https://loja-exemplo.com.br/?utm_source=ig', 'https://l.instagram.com/',
    'ig', 'paid', 'check-chat-camp', 'check-chat-anuncio', 'check-chat-conj',
    'check-fbclid', 'check-gclid', 'fb.1.1700000000000.check-fbclid', 'fb.1.1700000000000.1234567890',
    'https://loja-exemplo.com.br');
  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version, status, end_node, reason, ended_at)
  values (s2, ta, f1, 1, 'desqualificado', 'fim_familia', 'Só pra família', now());
  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version, event_id)
  values (s3, ta, f1, 1, 'check-chat-evento-repetido');
  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version) values (s4, ta, f1, 1);

  -- Loja errada e sessão que não existe: não acha, não grava
  begin
    perform * from public.chat_concluir(tb, s1, '+5511900000011', null, v_campos, v_respostas, array['n1', 'n7'],
              'fim_q', 'quente', 'AT-Q', null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'sessao_nao_encontrada' then
    raise exception 'FALHOU: TB concluiu a sessão de TA, ou foi recusada com outra mensagem: %', v_msg;
  end if;
  begin
    perform * from public.chat_concluir(ta, 'c4a70000-0000-4000-8000-0000000000e9', '+5511900000011', null, v_campos,
              v_respostas, array['n1', 'n7'], 'fim_q', 'quente', 'AT-Q', null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'sessao_nao_encontrada' then
    raise exception 'FALHOU: sessão inexistente concluída, ou recusada com outra mensagem: %', v_msg;
  end if;

  -- Sessão desqualificada nunca vira cadastro
  begin
    perform * from public.chat_concluir(ta, s2, '+5511900000012', null, v_campos, v_respostas, array['n1', 'n7'],
              'fim_q', 'quente', 'AT-Q', null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'sessao_desqualificada' then
    raise exception 'FALHOU: sessão desqualificada concluída, ou recusada com outra mensagem: %', v_msg;
  end if;

  -- Número que não dá chave de telefone, número nulo e hash de e-mail fora do formato
  begin
    perform * from public.chat_concluir(ta, s1, '12345', null, v_campos, v_respostas, array['n1', 'n7'],
              'fim_q', 'quente', 'AT-Q', null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'whatsapp_invalido' then
    raise exception 'FALHOU: número sem chave de telefone aceito, ou recusado com outra mensagem: %', v_msg;
  end if;
  begin
    perform * from public.chat_concluir(ta, s1, null, null, v_campos, v_respostas, array['n1', 'n7'],
              'fim_q', 'quente', 'AT-Q', null);
    v_msg := 'aceito';
  exception when raise_exception then
    get stacked diagnostics v_msg = message_text;
  end;
  if v_msg is distinct from 'whatsapp_invalido' then
    raise exception 'FALHOU: número nulo aceito, ou recusado com outra mensagem: %', v_msg;
  end if;
  begin
    perform * from public.chat_concluir(ta, s1, '+5511900000011', 'abc', v_campos, v_respostas, array['n1', 'n7'],
              'fim_q', 'quente', 'AT-Q', null);
    v_estado := 'aceito';
  exception when check_violation then
    get stacked diagnostics v_estado = constraint_name;
  end;
  if v_estado is distinct from 'site_captures_email_hash_formato' then
    raise exception 'FALHOU: hash de e-mail fora do formato aceito, ou recusado por outra constraint: %', v_estado;
  end if;

  -- Nenhuma das recusas gravou nada
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s1;
  select * into v_r from public.chat_sessions where tenant_id = ta and id = s2;
  if v_s.status <> 'aberta' or v_s.fields is not null or v_s.capture_id is not null
     or v_r.status <> 'desqualificado' or v_r.fields is not null or v_r.capture_id is not null
     or exists (select 1 from public.site_captures c where c.tenant_id in (ta, tb) and c.source = 'chat') then
    raise exception 'FALHOU: uma conclusão recusada gravou cadastro ou mudou a sessão';
  end if;

  -- S1 conclui: um cadastro, com a origem da sessão
  select * into v_r from public.chat_concluir(ta, s1, '+5511900000011', v_hash, v_campos, v_respostas,
            array['n1', 'n7'], 'fim_q', 'quente', 'AT-Q', v_la);
  if v_r.novo is not true or v_r.capture_id is null then
    raise exception 'FALHOU: a primeira conclusão devolveu %', row_to_json(v_r);
  end if;
  select * into v_c from public.site_captures where tenant_id = ta and id = v_r.capture_id;
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s1;
  if v_c.id is null or v_c.whatsapp <> '+5511900000011' or v_c.phone_key is distinct from '1100000011'
     or v_c.event_id is distinct from v_s.event_id or v_c.source <> 'chat'
     or v_c.chat_session_id is distinct from s1 or v_c.email_hash is distinct from v_hash
     or v_c.tracked_link_id is distinct from v_la
     or v_c.page_url is distinct from 'https://loja-exemplo.com.br/atendimento'
     or v_c.utm_source is distinct from 'ig' or v_c.utm_medium is distinct from 'paid'
     or v_c.utm_campaign is distinct from 'check-chat-camp' or v_c.utm_content is distinct from 'check-chat-anuncio'
     or v_c.utm_term is distinct from 'check-chat-conj' or v_c.fbclid is distinct from 'check-fbclid'
     or v_c.fbc is distinct from 'fb.1.1700000000000.check-fbclid'
     or v_c.fbp is distinct from 'fb.1.1700000000000.1234567890' then
    raise exception 'FALHOU: cadastro do chat gravado errado: %', row_to_json(v_c);
  end if;
  if v_s.status <> 'qualificado' or v_s.capture_id is distinct from v_r.capture_id
     or v_s.fields is distinct from v_campos or v_s.answers is distinct from v_respostas
     or v_s.filled is distinct from array['n1', 'n7'] or v_s.end_node is distinct from 'fim_q'
     or v_s.last_node is distinct from 'fim_q' or v_s.label is distinct from 'quente'
     or v_s.code is distinct from 'AT-Q' or v_s.ended_at is distinct from now()
     or v_s.context is distinct from 'Kit Verão' then
    raise exception 'FALHOU: sessão concluída gravada errada: %', row_to_json(v_s);
  end if;

  -- Segunda chamada (toque duplo), até com dados diferentes: o mesmo cadastro, novo = false, nada muda
  select * into v_r2 from public.chat_concluir(ta, s1, '+5511900000099', null, '{"nome": "Outra"}', '{}',
            array[]::text[], 'fim_outro', 'morna', 'AT-M', null);
  if v_r2.novo is not false or v_r2.capture_id is distinct from v_r.capture_id then
    raise exception 'FALHOU: a segunda conclusão devolveu % (a primeira foi %)', row_to_json(v_r2), row_to_json(v_r);
  end if;
  select * into v_c from public.site_captures where tenant_id = ta and id = v_r.capture_id;
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s1;
  if (select count(*) from public.site_captures c where c.tenant_id = ta and c.source = 'chat') <> 1
     or v_c.whatsapp <> '+5511900000011' or v_c.email_hash is distinct from v_hash
     or v_s.label is distinct from 'quente' or v_s.code is distinct from 'AT-Q'
     or v_s.fields is distinct from v_campos or v_s.end_node is distinct from 'fim_q' then
    raise exception 'FALHOU: a segunda conclusão gravou outro cadastro ou mexeu no primeiro';
  end if;

  -- S3: o event_id já era de um cadastro da loja (o site mandou o mesmo id). Sem segundo cadastro.
  insert into public.site_captures (tenant_id, whatsapp, event_id)
  values (ta, '+5511900000013', 'check-chat-evento-repetido') returning id into v_previo;
  select * into v_r from public.chat_concluir(ta, s3, '+5511900000013', null, null, null, null,
            'fim_q', null, null, null);
  select * into v_c from public.site_captures where tenant_id = ta and id = v_previo;
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s3;
  if v_r.novo is not true or v_r.capture_id is distinct from v_previo or v_c.source <> 'site'
     or (select count(*) from public.site_captures c where c.tenant_id = ta and c.event_id = 'check-chat-evento-repetido') <> 1
     or v_s.status <> 'qualificado' or v_s.capture_id is distinct from v_previo
     or v_s.fields is not null or v_s.answers <> '{}'::jsonb or v_s.filled <> '{}'::text[] then
    raise exception 'FALHOU: event_id repetido devolveu %, cadastro % e sessão %', row_to_json(v_r), row_to_json(v_c), row_to_json(v_s);
  end if;

  -- S4: link de campanha de OUTRA loja não entra no cadastro (o cadastro não se perde)
  select * into v_r from public.chat_concluir(ta, s4, '+5511900000014', null, '{"nome": "Bia"}', '{"p1": "loja"}',
            array['n1', 'n7'], 'fim_q', 'morna', 'AT-M', v_lb);
  select * into v_c from public.site_captures where tenant_id = ta and id = v_r.capture_id;
  if v_r.novo is not true or v_c.id is null or v_c.tracked_link_id is not null or v_c.source <> 'chat' then
    raise exception 'FALHOU: link de TB entrou no cadastro de TA: %', row_to_json(v_c);
  end if;

  -- on delete set null dos dois lados: apagar o cadastro não apaga a conversa, e vice-versa
  delete from public.site_captures where tenant_id = ta and id = v_r.capture_id;
  select * into v_s from public.chat_sessions where tenant_id = ta and id = s4;
  if v_s.id is null or v_s.status <> 'qualificado' or v_s.capture_id is not null then
    raise exception 'FALHOU: apagar o cadastro mexeu errado na sessão S4: %', row_to_json(v_s);
  end if;
  select * into v_r2 from public.chat_concluir(ta, s4, '+5511900000014', null, null, null, null, 'fim_q', null, null, null);
  if v_r2.novo is not false or v_r2.capture_id is not null
     or exists (select 1 from public.site_captures c where c.tenant_id = ta and c.chat_session_id = s4) then
    raise exception 'FALHOU: concluir de novo a sessão cujo cadastro foi apagado devolveu % ou recriou o cadastro', row_to_json(v_r2);
  end if;
  select c.id into v_previo from public.site_captures c where c.tenant_id = ta and c.chat_session_id = s1;
  delete from public.chat_sessions where tenant_id = ta and id = s1;
  select * into v_c from public.site_captures where tenant_id = ta and id = v_previo;
  if v_c.id is null or v_c.chat_session_id is not null or v_c.source <> 'chat' then
    raise exception 'FALHOU: apagar a sessão mexeu errado no cadastro: %', row_to_json(v_c);
  end if;
end $$;

-- 6) Os privilégios na prática. authenticated sem loja (sem JWT, app.has_membership é falso) não lê linha
--    nenhuma, não escreve e não executa as RPCs; anon nem lê. Nos comandos, %1$L = TA, %2$L = F1, %3$L = S4.
set local role authenticated;

do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  s4 constant uuid := 'c4a70000-0000-4000-8000-0000000000e4';
  v_caso record;
  v_estado text;
  v_n bigint;
begin
  select (select count(*) from public.chat_flows) + (select count(*) from public.chat_flow_versions)
       + (select count(*) from public.chat_sessions) into v_n;
  if v_n <> 0 then
    raise exception 'FALHOU: authenticated sem loja leu % linha(s) do chat', v_n;
  end if;
  for v_caso in
    select * from (values
      ('insert em chat_flows',
       $q$insert into public.chat_flows (tenant_id, public_id, name, draft) values (%1$L, 'gw_c4a7000000000au1', 'x', '{}')$q$),
      ('update em chat_flows', $q$update public.chat_flows set status = 'paused'$q$),
      ('delete em chat_flow_versions', $q$delete from public.chat_flow_versions$q$),
      ('insert em chat_sessions',
       $q$insert into public.chat_sessions (tenant_id, flow_id, flow_version) values (%1$L, %2$L, 1)$q$),
      ('update em chat_sessions', $q$update public.chat_sessions set status = 'qualificado'$q$),
      ('chat_publicar',
       $q$select public.chat_publicar(%1$L, %2$L, '{}', null)$q$),
      ('chat_concluir',
       $q$select * from public.chat_concluir(%1$L, %3$L, '+5511900000015', null, null, null, null, 'fim_q', null, null, null)$q$)
    ) as t(nome, comando)
  loop
    begin
      execute format(v_caso.comando, ta, f1, s4);
      v_estado := 'aceito';
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate;
    end;
    if v_estado is distinct from '42501' then
      raise exception 'FALHOU: authenticated, % → % (esperado 42501)', v_caso.nome, v_estado;
    end if;
  end loop;
end $$;

reset role;
set local role anon;

do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  s4 constant uuid := 'c4a70000-0000-4000-8000-0000000000e4';
  v_caso record;
  v_estado text;
begin
  for v_caso in
    select * from (values
      ('select em chat_flows', $q$select count(*) from public.chat_flows$q$),
      ('select em chat_flow_versions', $q$select count(*) from public.chat_flow_versions$q$),
      ('select em chat_sessions', $q$select count(*) from public.chat_sessions$q$),
      ('chat_publicar',
       $q$select public.chat_publicar(%1$L, %2$L, '{}', null)$q$),
      ('chat_concluir',
       $q$select * from public.chat_concluir(%1$L, %3$L, '+5511900000015', null, null, null, null, 'fim_q', null, null, null)$q$)
    ) as t(nome, comando)
  loop
    begin
      execute format(v_caso.comando, ta, f1, s4);
      v_estado := 'aceito';
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate;
    end;
    if v_estado is distinct from '42501' then
      raise exception 'FALHOU: anon, % → % (esperado 42501)', v_caso.nome, v_estado;
    end if;
  end loop;
end $$;

reset role;

-- 7) A premissa do spec: o cadastro do chat (source = 'chat', sem link de campanha) entra no funil de
--    anúncios como cadastro e casa com o pedido pela chave de telefone, sem mexer em relatório nenhum.
--    O pedido vem sem o 55 e sem o nono dígito, como o Bling costuma mandar.
do $$
declare
  ta constant uuid := 'c4a70000-0000-4000-8000-00000000000a';
  f1 constant uuid := 'c4a70000-0000-4000-8000-0000000000f1';
  s5 constant uuid := 'c4a70000-0000-4000-8000-0000000000e5';
  v_hoje constant date := (now() at time zone 'America/Sao_Paulo')::date;
  v_r record;
  v_c public.site_captures;
  v_rel jsonb;
  v_linha jsonb;
begin
  insert into public.chat_sessions (id, tenant_id, flow_id, flow_version, utm_source, utm_campaign, utm_term, utm_content)
  values (s5, ta, f1, 1, 'ig', 'check-funil-camp', 'check-funil-conj', 'check-funil-anuncio');
  select * into v_r from public.chat_concluir(ta, s5, '+5511911112222', null, '{"nome": "Cris"}', '{}', array['n7'],
            'fim_q', 'quente', 'AT-Q', null);
  select * into v_c from public.site_captures where tenant_id = ta and id = v_r.capture_id;
  if v_c.tracked_link_id is not null or v_c.source <> 'chat' or v_c.phone_key is distinct from '1111112222' then
    raise exception 'FALHOU: cadastro do funil gravado errado: %', row_to_json(v_c);
  end if;

  insert into public.orders (tenant_id, phone, value, created_at) values (ta, '(11) 1111-2222', 150.00, now());

  v_rel := public.attribution_report(ta, v_hoje, v_hoje);
  select l into v_linha from jsonb_array_elements(v_rel -> 'linhas') as l
   where l ->> 'nivel' = 'anuncio' and l ->> 'campanha' = 'check-funil-camp'
     and l ->> 'conjunto' = 'check-funil-conj' and l ->> 'anuncio' = 'check-funil-anuncio';
  if v_linha is null or (v_linha ->> 'cadastros')::int <> 1 or (v_linha ->> 'pedidos')::int <> 1
     or (v_linha ->> 'compradores')::int <> 1 or (v_linha ->> 'vendido')::numeric <> 150.00 then
    raise exception 'FALHOU: o cadastro do chat não entrou no funil com o pedido: linha % (relatório %)', v_linha, v_rel;
  end if;
  if (v_rel -> 'total' ->> 'cadastros')::int
       <> (select count(*) from public.site_captures c where c.tenant_id = ta and c.phone_key is not null)
     or (v_rel -> 'fora' ->> 'pedidos_sem_origem')::int <> 0 then
    raise exception 'FALHOU: total do funil não bate com os cadastros da loja: %', v_rel;
  end if;
end $$;
```

- [ ] **Step 2: Rodar e ver falhar.** Rodar o dry-run. Expected: `FALHOU: fora do contrato (existe, security definer, search_path vazio, devolve (capture_id, novo), EXECUTE só do service_role): public.chat_concluir(uuid,uuid,text,text,jsonb,jsonb,text[],text,text,text,uuid)`.

- [ ] **Step 3: Seção 8 da migração.** Acrescentar no fim do arquivo, depois de uma linha em branco:

```sql
-- 8) Concluir: a sessão aberta vira qualificada e ganha o cadastro. A trava da sessão vem ANTES de tudo:
--    o segundo pedido (toque duplo, rede lenta) espera aqui, lê 'qualificado' e devolve o mesmo cadastro com
--    novo = false. Sessão desqualificada nunca vira cadastro. Sessão de outra loja não é achada.
--    O número só é aceito se dá chave de telefone (é ela que casa o cadastro com o pedido).
--    O link de campanha só é gravado se for da mesma loja.
create or replace function public.chat_concluir(
  p_tenant       uuid,
  p_sessao       uuid,
  p_whatsapp     text,
  p_email_hash   text,
  p_campos       jsonb,
  p_respostas    jsonb,
  p_preenchidos  text[],
  p_fim          text,
  p_etiqueta     text,
  p_codigo       text,
  p_tracked_link uuid
)
returns table (capture_id uuid, novo boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sessao  public.chat_sessions;
  v_cadastro uuid;
begin
  select s.* into v_sessao
    from public.chat_sessions s
   where s.tenant_id = p_tenant and s.id = p_sessao
     for update;
  if not found then
    raise exception 'sessao_nao_encontrada';
  end if;
  if v_sessao.status = 'desqualificado' then
    raise exception 'sessao_desqualificada';
  end if;
  if v_sessao.status = 'qualificado' then
    capture_id := v_sessao.capture_id;
    novo := false;
    return next;
    return;
  end if;

  if public.phone_key(p_whatsapp) is null then
    raise exception 'whatsapp_invalido';
  end if;

  insert into public.site_captures as c (
    tenant_id, whatsapp, event_id, tracked_link_id, page_url,
    utm_source, utm_medium, utm_campaign, utm_content, utm_term,
    fbclid, fbc, fbp, source, chat_session_id, email_hash)
  values (
    p_tenant, p_whatsapp, v_sessao.event_id,
    (select t.id from public.tracked_links t where t.id = p_tracked_link and t.tenant_id = p_tenant),
    v_sessao.page_url,
    v_sessao.utm_source, v_sessao.utm_medium, v_sessao.utm_campaign, v_sessao.utm_content, v_sessao.utm_term,
    v_sessao.fbclid, v_sessao.fbc, v_sessao.fbp, 'chat', v_sessao.id, p_email_hash)
  on conflict (tenant_id, event_id) do nothing
  returning c.id into v_cadastro;

  -- O event_id já era de um cadastro desta loja (o site mandou o mesmo id pela integração): a sessão aponta
  -- para o que existe, sem segundo cadastro.
  if v_cadastro is null then
    select c.id into v_cadastro
      from public.site_captures c
     where c.tenant_id = p_tenant and c.event_id = v_sessao.event_id;
  end if;

  update public.chat_sessions s
     set status = 'qualificado',
         capture_id = v_cadastro,
         fields = p_campos,
         answers = coalesce(p_respostas, s.answers),
         filled = coalesce(p_preenchidos, s.filled),
         last_node = coalesce(p_fim, s.last_node),
         end_node = p_fim,
         label = p_etiqueta,
         code = p_codigo,
         ended_at = now(),
         updated_at = now()
   where s.id = v_sessao.id;

  capture_id := v_cadastro;
  novo := true;
  return next;
end;
$$;

comment on function public.chat_concluir(uuid, uuid, text, text, jsonb, jsonb, text[], text, text, text, uuid) is
  'Chat do site: conclui a sessão qualificada e grava o cadastro em site_captures (source = chat), uma vez só, sob trava de linha. Só service_role; a rota passa o tenant da sessão.';

revoke all on function public.chat_concluir(uuid, uuid, text, text, jsonb, jsonb, text[], text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.chat_concluir(uuid, uuid, text, text, jsonb, jsonb, text[], text, text, text, uuid)
  to service_role;
```

- [ ] **Step 4: Dry-run passa.** Expected: sem erro; `r` com as 8 chaves e os valores de "Constantes". Depois, a consulta de leitura do "Antes de começar" continua em `0, 0, 0` nas três primeiras colunas.

  Os blocos 5 e 7 inserem em `tracked_links (tenant_id, slug, target_url)` e `orders (tenant_id, phone, value, created_at)`, e o preâmbulo em `organizations (id, tenant_id, name, slug)`: as colunas que os testes de integração do repo usam. Se dev recusar um desses inserts com `23502` (coluna obrigatória que não está na lista), completar a coluna no insert da conferência e rodar de novo. A migração não muda por isso.

- [ ] **Step 5: Commit.**

```powershell
git add infra/tests/chat-do-site-check.sql apps/web/supabase/migrations/20261207120000_chat_do_site.sql
git commit -m "feat(db): conclude a qualified chat session into one capture"
```

### Task 5: Gate, PR, baseline, merge e card

**Files:** Modify `deploy/supabase/schema-baseline.json`.

**Interfaces:**
- Consumes: os jobs `migrate-dev`, `drift`, `advisors` e `migrate-prod` de `.github/workflows/verify.yml`; `public.move_card` (prod).
- Produces: a migração em `main`, aplicada nos dois bancos; a baseline com as 8 chaves; o card `chat-do-site` em `em_construcao`.

- [ ] **Step 1: Os dois testes de repositório que leem a migração.** Da raiz do worktree:

```powershell
Push-Location apps/web
npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/supabase/privilegio-definer.test.ts"
Pop-Location
npx tsx --test infra/scripts/apply-migrations.test.ts
```

Expected: os dois sem falha (em 06/12: 2 e 14 testes). O primeiro cobra `revoke all on function … from public, anon, authenticated` nas duas RPCs; o segundo cobra que a linha nova do `apply-order` é válida e que o arquivo existe.

- [ ] **Step 2: Verificação do índice.** Da raiz do worktree:

```powershell
npm --workspace apps/web test
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.e2e.json
npm --workspace apps/web run lint
powershell -ExecutionPolicy Bypass -File infra/scripts/verify-local.ps1
```

Expected: tudo verde. O PR não tem TypeScript; os comandos só provam que nada em volta quebrou.

- [ ] **Step 3: Push e PR.** Só com as Tasks 1 a 4 verdes no dry-run.

```powershell
git push -u origin feat/chat-pr1-banco
$corpo = @'
## O que é

PR 1 da fase 1 do Chat do site: só banco.

- Tabelas `chat_flows`, `chat_flow_versions` e `chat_sessions` (RLS ligado, leitura para membro da loja, escrita só do servidor).
- `site_captures` ganha `source`, `chat_session_id` e `email_hash`.
- `tenant_settings.chat_enabled`, com trigger de guarda própria (authenticated não muda).
- RPCs `chat_publicar` e `chat_concluir`: security definer, search_path vazio, só service_role, trava de linha com o tenant.

Spec: `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md`
Plano: `docs/superpowers/plans/2026-12-06-chat-do-site-pr1-banco.md`

## Como foi testado

- Dry-run em dev: `begin` + migração duas vezes + `infra/tests/chat-do-site-check.sql` (7 blocos), desfeito no `rollback`.
- `privilegio-definer.test.ts` e `apply-migrations.test.ts`.

## Depois do merge

- [ ] Conferência em dev com o arquivo, depois do `migrate-dev`
- [ ] Baseline (`drift` verde)
- [ ] Revisão de segurança
- [ ] Conferência em prod, depois do `migrate-prod`
- [ ] `advisors` verde em `main`

Nenhuma loja fica com `chat_enabled` ligado por este PR.
'@
gh pr create --base main --title "feat(db): site chat tables, enable flag and publish/conclude RPCs (chat PR 1)" --body $corpo
```

Anotar o número do PR (`<N>` nos passos seguintes).

- [ ] **Step 4: Card.** Em prod (`nidoatbxaylrkcgbszns`), com o número do PR:

```sql
select public.move_card('chat-do-site', 'em_construcao', 'PR 1 da fase 1 aberto', 'PR #<N>');
```

Se o classificador recusar, vai para a lista do Igor no fim.

- [ ] **Step 5: Conferência em dev com o arquivo.** Esperar o `migrate-dev` ficar verde (`gh pr checks <N> --watch`). Depois, de `apps\web`:

```powershell
supabase db query --linked -o json -f ..\..\infra\tests\chat-do-site-check.sql
```

Expected: sem erro; `r` com as 8 chaves de "Constantes". A consulta de leitura do "Antes de começar" agora devolve `3, 3, 1` nas três primeiras colunas. Se a conferência falhar aqui, o conserto é uma migração nova (carimbo novo, linha nova no `apply-order`), nunca editar a que já foi aplicada.

- [ ] **Step 6: Baseline.** O `drift` fica vermelho até este passo. Com `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` de **dev** no ambiente, da raiz do worktree:

```powershell
npm run schema:baseline
git diff --stat deploy/supabase/schema-baseline.json
```

Sem as credenciais na máquina (índice, "Ambiente do worktree"): editar `deploy/supabase/schema-baseline.json` à mão, dentro de `objetos`. Acrescentar as 6 chaves novas na posição alfabética e trocar o valor de `t|site_captures` e `t|tenant_settings`, com os valores que o Step 5 imprimiu em `r`.

Expected nos dois caminhos: o diff tem só as 6 chaves novas, os 2 valores trocados e, no primeiro caminho, `gerado_em`. Apareceu outra chave: dev tem objeto que não é deste PR, parar e ver de quem é.

```powershell
git add deploy/supabase/schema-baseline.json
git commit -m "chore(schema): baseline with chat tables (dev = prod + this PR)"
git push
```

Expected: `drift` verde. Se outro PR com migração mergear antes: `gh pr update-branch <N>` e refazer este passo.

- [ ] **Step 7: Revisão de segurança.** Agente `Security Engineer` sobre `git diff origin/main...HEAD`. Pontos para ele olhar: ACL das três tabelas e das três funções; `security definer` com `search_path` vazio e nomes qualificados; o filtro `tenant_id = p_tenant` na linha travada das duas RPCs; a FK composta de loja; os dois CHECKs de dado pessoal em `chat_sessions`; a policy de leitura (membro da loja lê `chat_sessions.fields` e `chat_flows.settings` pelo PostgREST, como já lê `site_captures`). Achado que pede mudança de SQL depois do push vira migração nova.

- [ ] **Step 8: Merge.** CI verde (`gh pr checks <N>`), depois:

```powershell
gh pr merge <N> --squash --delete-branch
git worktree remove .claude/worktrees/chat-pr1-banco
```

O `migrate-prod` aplica em prod no push em `main` e confere a baseline.

- [ ] **Step 9: Prod.** Esperar `migrate-prod` e `advisors` verdes no run de `main` (`gh run list --branch main --limit 3`). A conferência em prod é do Igor (ou com o ok dele), de `apps\web`:

```powershell
supabase link --project-ref nidoatbxaylrkcgbszns --yes
supabase db query --linked -o json -f ..\..\infra\tests\chat-do-site-check.sql
supabase link --project-ref wfjuwogxaupyadwhvoxy --yes
```

Expected: sem erro; `r` com as mesmas 8 chaves. Card, em prod:

```sql
update public.board_features
   set blocker = 'PR 1 (banco) em main, aplicado nos dois bancos. Faltam os PRs 2 a 10 da fase 1. Nenhuma loja com chat_enabled.'
 where key = 'chat-do-site';
```

- [ ] **Step 10: Encerrar.** Reportar "PRs que deixei abertos: nenhum", ou o número e o motivo. Listar para o Igor o que o classificador recusou (card, conferência em prod). Sugerir o registro da decisão:

```powershell
rag insert "decisão: no chat do site o cadastro só nasce pela RPC chat_concluir (trava de linha da sessão, on conflict por event_id) e entra em site_captures com source = 'chat'. chat_sessions não tem telefone e só guarda fields em sessão qualificada (CHECK). A liberação tenant_settings.chat_enabled tem trigger de guarda própria." --source decisao-2026-12-07
```

**Se o PR for abandonado depois do push:** dev fica com os objetos e prod sem (CLAUDE.md). Não fechar e esquecer: abrir outro PR com a migração de reversão abaixo (carimbo novo, linha nova no `apply-order`) e a baseline de volta ao que era. Ela é idempotente e devolve `t|site_captures` e `t|tenant_settings` aos hashes de antes.

```sql
-- Reversão do PR 1 do Chat do site (20261207120000_chat_do_site.sql). Só se o PR for abandonado.
drop function if exists public.chat_concluir(uuid, uuid, text, text, jsonb, jsonb, text[], text, text, text, uuid);
drop function if exists public.chat_publicar(uuid, uuid, jsonb, uuid);
drop trigger if exists tenant_settings_guard_chat_flag on public.tenant_settings;
drop function if exists public.tenant_settings_guard_chat_flag();
alter table public.tenant_settings drop column if exists chat_enabled;
-- As colunas levam junto as constraints e o índice delas.
alter table public.site_captures
  drop column if exists chat_session_id,
  drop column if exists email_hash,
  drop column if exists source;
drop table if exists public.chat_sessions;
drop table if exists public.chat_flow_versions;
drop table if exists public.chat_flows;
```

## Interface com os outros PRs

**PR 3 (stores e API pública)**

- `abrirSessao` insere em `chat_sessions` sem `event_id`: o default gera um uuid em texto e a store lê de volta. É esse valor que vai no Lead do pixel, no do CAPI e no `event_id` do cadastro.
- O banco não tem trigger de `updated_at` nestas tabelas. A store grava `updated_at` em todo update (as duas RPCs já gravam).
- Desqualificar é um update da store (`status = 'desqualificado'`, `reason`, `end_node`, `ended_at`). Com `fields` ou `capture_id` nesse estado o banco recusa com `23514` (`chat_sessions_fields_so_qualificado`, `chat_sessions_capture_so_qualificado`).
- `concluirSessao` chama `rpc("chat_concluir", { p_tenant, p_sessao, p_whatsapp, p_email_hash, p_campos, p_respostas, p_preenchidos, p_fim, p_etiqueta, p_codigo, p_tracked_link })` e recebe `[{ capture_id, novo }]`.
  - `p_whatsapp` no formato que `public.phone_key` entende (o mesmo de `site_captures.whatsapp`, E.164 com `+`). Número que não dá chave: `whatsapp_invalido`. A rota valida antes de chamar, então na prática não chega.
  - CAPI só com `novo = true`.
  - `novo = true` também quando a loja já tinha um cadastro com o mesmo `event_id`: a sessão aponta para o que existe e não nasce segundo cadastro. O que conta é a sessão ter mudado de estado nesta chamada.
  - `capture_id` pode vir nulo com `novo = false` num caso só: o cadastro foi apagado depois da conclusão (a FK é `on delete set null`). A RPC não recria.

**PR 7 (painel)**

- Criar chat: a store gera o `public_id` (`gw_` + 16 de `[a-z0-9]`). `23505` em `chat_flows_public_id_key`: gerar outro e tentar de novo. `draft` é obrigatório e tem de ser objeto JSON.
- `publicarChat` chama `rpc("chat_publicar", { p_tenant, p_flow, p_roteiro, p_por })` e recebe o inteiro da versão. Depois da chamada, `rev` é o anterior mais 1. A RPC não recebe `rev`: a conferência de `rev` (409) é da store, antes de chamar.
- Pausar (`status = 'paused'`) só com `published_version` não nulo (CHECK `chat_flows_publicado_tem_versao`).
- `campaign_id` aponta para `campaign_groups`. A FK não confere a loja: a store valida que a campanha é do tenant antes de gravar.
- `allowed_domains` tem teto de 10 no banco (CHECK `chat_flows_dominios_limite`); a normalização é do núcleo (PR 2).
- Apagar um chat leva as versões e as conversas (cascade). Os cadastros ficam, com `chat_session_id` nulo e `source = 'chat'`.
- `POST /api/admin/tenants/[id]/chat` grava `tenant_settings.chat_enabled` pelo service-role. A linha de `tenant_settings` pode não existir: usar upsert por `tenant_id`.

**PR 10 (Conversas e prova)**

- Listagem por chat e por estado: índices `chat_sessions_flow_created_idx` e `chat_sessions_flow_status_idx`, sempre com `tenant_id` e `flow_id`.
- O telefone de uma conversa qualificada vem de `site_captures.whatsapp` pelo `capture_id`. `chat_sessions` não tem telefone em estado nenhum.

**Qualquer PR com migração que entre antes deste:** refazer a baseline (Task 5, Step 6).

### Desvios do índice

1. **`chat_flows.campaign_id` referencia `public.campaign_groups(id)`**, não `campaigns`. O pixel e o token do CAPI moram em `campaign_groups.metadata` (lidos por `lib/stores/campaign-groups.ts`), e o precedente é `bling_connections.meta_campaign_id`. O plano do PR 3 já lê por `getCampaignGroupById`.
2. **Erro novo `whatsapp_invalido` em `chat_concluir`.** O índice lista só `sessao_desqualificada` e `sessao_nao_encontrada`. Sem chave de telefone o cadastro ficaria fora do `attribution_report` e nunca casaria com pedido. A store do PR 3 não trata esse nome (a rota valida o número antes); se chegar, vira erro genérico.
3. **Acréscimos que não renomeiam nada do contrato:**
   - FK composta `(tenant_id, flow_id) → chat_flows (tenant_id, id)` em `chat_flow_versions` e `chat_sessions`, com `unique (tenant_id, id)` em `chat_flows`. O índice pede FK simples por `flow_id`; a composta garante a mesma loja (molde do Rastreio).
   - Default de `chat_sessions.event_id`: `(gen_random_uuid())::text`.
   - CHECKs a mais: `jsonb_typeof = 'object'` em `draft`, `appearance`, `settings`, `flow`, `answers` e `fields`; versão e `rev` maiores ou iguais a 1; `cardinality(allowed_domains) <= 10`; `context` até 120.
   - Índices parciais do lado filho das FKs: `chat_flows_campaign_idx`, `chat_sessions_capture_idx`, `site_captures_chat_session_idx`.
   - `chat_concluir` grava também `last_node` (`coalesce(p_fim, last_node)`) e `updated_at`; `chat_publicar` grava também `updated_at`.
   - `chat_concluir` anula `p_tracked_link` de outra loja em vez de gravar.
   - Função e trigger de guarda com nome próprio, `tenant_settings_guard_chat_flag` (o índice diz "a mesma guarda das outras liberações"; em `main` cada liberação tem a sua).
4. **Privilégios escritos de forma mais estrita, com o mesmo efeito:** `revoke all … from public, anon, authenticated` e depois `grant select … to authenticated`, com a policy `for select to authenticated`. O índice descreve `revoke insert, update, delete, truncate … from authenticated` e `revoke all … from anon`.

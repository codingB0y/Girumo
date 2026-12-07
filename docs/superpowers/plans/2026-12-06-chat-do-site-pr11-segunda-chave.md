# Chat do site — PR 11: E-mail como segunda chave do pedido (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O pedido do Bling passa a casar com o cadastro pelo telefone **ou** pelo e-mail. Quem dá no chat um telefone e compra com outro, mas com o mesmo e-mail, deixa de virar "pedido sem origem": a venda vai para o anúncio do cadastro, o Purchase leva o `fbc`/`fbp` dele e a aba Anúncios diz que aquela venda casou pelo e-mail.

**Architecture:** Uma migração recria `attribution_report` e `attribution_people` com a mesma assinatura. O crédito do pedido deixa de ser um join só por `phone_key` e vira uma união de dois braços por igualdade (`pedido_candidato`): telefone, e e-mail em hash do cadastro (`site_captures.email_hash`, do PR 1) contra `bling_contacts.meta_hashes->'em'` do contato daquele pedido, sempre com a loja. O `distinct on (pedido)` continua escolhendo um cadastro só, o mais novo, e no empate de data fica o do telefone. As duas funções devolvem por qual chave a venda casou. Um índice parcial em `site_captures (tenant_id, email_hash)` serve a store nova `ultimoCadastroDaPessoa`, que troca `ultimoCadastroDaChave` na origem da venda do Bling e no cadastro do InitiateCheckout/Purchase. A tela ganha só a etiqueta "casou pelo e-mail" na linha do comprador da gaveta "Ver quem".

**Tech Stack:** Postgres/Supabase (plpgsql; migração aplicada pelo CI, `infra/scripts/apply-migrations.ts`), `supabase db query --linked` para a conferência e o dry-run, `tsx --test` (node:test) com o PostgREST de mentira de `site-captures.test.ts` e o Bling falso de `src/test/bling-falso.ts`, zod 4.

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (dados e funil de anúncios).
**Índice:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`. Contrato, Global Constraints e Review Focus do índice valem aqui. A regra está na decisão 17 e em "E-mail e segunda chave (PRs 2, 3, 5, 8 e 11)", bloco "No funil (PR 11)"; este plano não repete a explicação.
**Revisão de segurança:** agente `Security Engineer` sobre `git diff origin/main...HEAD` antes do merge (índice, "Fechamento de cada PR").

Sem mockup: a única mudança de tela é um texto a mais numa linha que já existe.

## Constantes deste PR (exatas)

- **Branch e worktree:** `feat/chat-pr11-segunda-chave` em `.claude/worktrees/chat-pr11-segunda-chave`. Depende só do PR 1 (`site_captures.email_hash`).
- **Migração:** `apps/web/supabase/migrations/20261208120000_funil_segunda_chave.sql`. A mesma string é a última linha nova de `deploy/supabase/apply-order.txt`. O carimbo tem de ser maior que o do PR 1 (`20261207120000`) e que o da última linha do `apply-order` de `main` (ver "Antes de começar").
- **Conferência:** `infra/tests/funil-segunda-chave-check.sql`.
- **Índice novo:** `site_captures_tenant_email_idx` em `public.site_captures (tenant_id, email_hash) where email_hash is not null`.
- **CTE novo nas duas funções:** `pedido_candidato` (um braço `telefone`, um braço `email`). `pedidos` ganha a coluna `emails` (`text[]` com o `meta_hashes->'em'` do contato; nulo quando não há contato ou `em` não é lista) e o braço do e-mail abre a lista com `unnest`. Com `jsonb_array_elements_text` no lugar do `unnest` o planejador estima 100 linhas por pedido e o hash do braço vai para o disco: no protótipo, 200 ms contra 70 ms com `unnest`. `cadastros` ganha `email_hash` (nulo nas páginas `/p/`).
- **Valores de "por qual chave":** `telefone` e `email`. No empate de data o `telefone` vence.
- **JSON novo:**
  - `attribution_report`: `total.pedidos_por_email` e `linhas[].pedidos_por_email` (inteiros; vendas creditadas cujo cadastro casou só pelo e-mail).
  - `attribution_people`: `compradores[].casou_por` (`telefone` quando algum pedido da pessoa por aquele anúncio casou pelo telefone; senão `email`).
- **Pessoa sem telefone no pedido:** em `vendas`, a chave da pessoa é `coalesce(chave do pedido, chave do cadastro)`. Sem isso o comprador que só casou pelo e-mail sumiria de `compradores` (o `count(distinct)` ignora nulo).
- **TypeScript:** `PessoaDoCadastro = { phoneKey: string | null; emailHashes: readonly string[] }`, `TETO_DE_EMAILS = 5`, `pessoaDoContato(contato)` e `ultimoCadastroDaPessoa(tenantId, pessoa, ate)` em `apps/web/src/lib/stores/site-captures.ts`. Em `DepsBling`, `cadastros.ultimoDaChave` vira `cadastros.ultimoDaPessoa`. `ultimoCadastroDaChave` sai do repositório.
- **Etiqueta na gaveta:** `casou pelo e-mail` (no `detalhe` da linha do comprador, `linhaDoComprador`).
- **Baseline:** não muda. A assinatura do drift (`public.schema_signature`) guarda de função só `pg_get_function_result`, `prosecdef` e `provolatile`, e as duas funções mantêm `returns jsonb`, `security definer` e `stable`; índice e corpo ficam fora. As chaves `f|attribution_people(...)` e `f|attribution_report(...)` continuam `e0a7baae3ff3514f0ccc15b9858746c7`.
- **Lojas falsas da conferência:** TA `5e9c0000-0000-4000-8000-00000000000a` e TB `5e9c0000-0000-4000-8000-00000000000b` ("Loja Exemplo TA/TB"). Telefones `+5511900000xxx`, e-mails `@loja-exemplo.com.br`. Tudo dentro de `begin … rollback`.

## Review Focus deste PR

O índice não tem item próprio para o funil; estes são os do briefing do PR 11, mais o item 5 do índice (outra loja).

1. **Casamento errado e outra loja (item 5).** O e-mail de um cadastro nunca credita venda de outra loja: as junções com `bling_orders` e `bling_contacts` levam `tenant_id = p_tenant`, e a conferência tem um contato de outra loja com o mesmo `bling_contact_id` e o e-mail certo. Hash comparado inteiro (igualdade de texto, sem `like` nem prefixo). `meta_hashes->'em'` que não é lista não quebra a função. Task 1 (bloco 3); na store, `.eq("tenant_id", …)` nas duas consultas (Task 2).
2. **Não dobrar venda.** Um pedido credita no máximo um cadastro, mesmo casando pelos dois braços ou com e-mail repetido na lista. Task 1 (bloco 3, casos "dois braços" e "e-mail repetido").
3. **Sem e-mail é como antes.** Pedido sem contato do Bling, contato sem e-mail e cadastro sem `email_hash` casam só por telefone, e o resultado é o da versão anterior (bloco 2 compara com os números da versão anterior, medidos no protótipo; Task 1). Na store, sem e-mail válido só a consulta do telefone roda (Task 2). Pedido sem e-mail no Bling também (Task 3).
4. **Desempenho.** Nada de `OR` no join: dois braços por igualdade e `union all`. Prova com `explain` no protótipo (Task 1, "Desempenho") e, na store, o índice parcial novo.
5. **LGPD.** Nenhum e-mail em texto em tabela, log ou resposta: só o hash que já existe. A rota da gaveta não devolve hash nenhum, só `casou_por`. Task 4.
6. **Filtro do PostgREST.** A store não monta `.or(...)` com texto de fora: duas consultas, `.eq` para o telefone e `.in` para os e-mails, e só entra hash que casa com `^[0-9a-f]{64}$`, no máximo `TETO_DE_EMAILS`. Task 2.
7. **Os dois bancos.** Migração só pelo CI; a reversão para PR abandonado está na Task 5.

**Antes de começar** (raiz do checkout principal, PowerShell):

```powershell
git fetch origin main
git ls-tree --name-only origin/main apps/web/supabase/migrations/20261207120000_chat_do_site.sql apps/web/supabase/migrations/20261010130100_funil_anuncios_relatorio.sql apps/web/supabase/migrations/20261011120000_funil_anuncios_pessoas.sql apps/web/supabase/migrations/20261013120000_integracao_bling.sql apps/web/src/lib/stores/site-captures.ts apps/web/src/test/bling-falso-stores.ts
git grep -l "attribution_report\|attribution_people" origin/main -- apps/web/supabase/migrations
git show origin/main:deploy/supabase/apply-order.txt | Select-String '\.sql\s*$' | Select-Object -Last 1
git grep -c "funil_segunda_chave" origin/main -- deploy/supabase/apply-order.txt
gh pr list --state open --search "attribution in:title,body" --json number,title,headRefName
git worktree add .claude/worktrees/chat-pr11-segunda-chave -b feat/chat-pr11-segunda-chave origin/main
```

Expected:

- O `ls-tree` lista os 6 caminhos. Faltou o `20261207120000_chat_do_site.sql`: o PR 1 ainda não está em `main`, parar.
- O `git grep -l` lista só `20261010130100_funil_anuncios_relatorio.sql` e `20261011120000_funil_anuncios_pessoas.sql`. Apareceu outra migração: alguém recriou uma das funções depois; a base deste plano passa a ser a definição dela, e o SQL da Task 1 tem de ser refeito em cima dela. Parar e avisar.
- A última migração do `apply-order` tem carimbo menor que `20261208120000` (com o PR 1 em `main`, é `20261207120000_chat_do_site.sql`). Se já existe carimbo igual ou maior, trocar `20261208120000` pelo `AAAAMMDDHHMMSS` do dia em todo lugar deste plano antes de criar qualquer arquivo.
- O `git grep -c` não devolve nada. Devolveu contagem: o trabalho já foi entregue, parar.
- O `gh pr list` não mostra PR aberto mexendo nas duas funções. Mostrou: ler o diff dele antes (CLAUDE.md, "conferir também as branches abertas").
- `node_modules` por junction (índice, "Ambiente do worktree").

Depois, uma consulta só de leitura em **dev** (`wfjuwogxaupyadwhvoxy`), para confirmar que as dependências existem e que o índice novo não:

```sql
select
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'site_captures' and column_name = 'email_hash') as email_hash,
  to_regclass('public.site_captures_tenant_email_idx') is null as indice_ainda_nao_existe,
  to_regclass('public.bling_orders') is not null as bling_orders,
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'bling_contacts' and column_name = 'meta_hashes') as meta_hashes,
  to_regprocedure('public.attribution_report(uuid,date,date)') is not null as relatorio,
  to_regprocedure('public.attribution_people(uuid,date,date,text,text,text)') is not null as pessoas,
  position('pedido_candidato' in pg_get_functiondef('public.attribution_report(uuid,date,date)'::regprocedure)) = 0 as relatorio_antigo;
```

Expected: sete `true`. Um `false`: parar e avisar.

| Arquivo | Responsabilidade |
|---|---|
| `apps/web/supabase/migrations/20261208120000_funil_segunda_chave.sql` | índice parcial do e-mail; `attribution_report` e `attribution_people` com a segunda chave |
| `deploy/supabase/apply-order.txt` | a migração no fim da ordem |
| `infra/tests/funil-segunda-chave-check.sql` | conferência nos dois bancos (contrato, regressão, regra nova, outra loja), `rollback` no fim |
| `apps/web/src/lib/resultados/relatorio-anuncios.integration.test.ts` | o teste "espelho da regra" passa a ler as duas funções da migração nova |
| `apps/web/src/lib/stores/site-captures.ts` | `ultimoCadastroDaPessoa`, `pessoaDoContato`, `TETO_DE_EMAILS`; sai `ultimoCadastroDaChave` |
| `apps/web/src/lib/stores/site-captures.test.ts` | testes da store nova contra o PostgREST de mentira |
| `apps/web/src/lib/bling/deps.ts` | `cadastros.ultimoDaPessoa` |
| `apps/web/src/lib/bling/processar-pedido.ts` | origem da venda pela pessoa (telefone e e-mails do contato) |
| `apps/web/src/lib/bling/processar-meta.ts` | cadastro do InitiateCheckout pela pessoa |
| `apps/web/src/test/bling-falso.ts`, `apps/web/src/test/bling-falso-stores.ts`, `apps/web/src/test/bling-falso-base.ts` | o Bling falso com a regra nova (cadastro com `emailHash`) |
| `apps/web/src/lib/bling/processar-pedido.test.ts` | venda que casa pelo e-mail; empate fica com o telefone |
| `apps/web/src/lib/resultados/relatorio-anuncios.ts`, `apps/web/src/lib/resultados/pessoas-do-anuncio.ts` | contrato zod com `pedidos_por_email` e `casou_por` (com padrão, para o deploy fora de ordem) |
| `apps/web/src/lib/resultados/anuncios-linhas.ts` | etiqueta `casou pelo e-mail` em `linhaDoComprador` |
| `apps/web/src/lib/resultados/relatorio-anuncios.test.ts`, `apps/web/src/lib/resultados/pessoas-do-anuncio.test.ts`, `apps/web/src/lib/resultados/anuncios-linhas.test.ts` | contrato e etiqueta |
| `apps/web/system/API_CONTRACTS.md`, `apps/web/system/NEXT.md` | campos novos das duas rotas da aba Anúncios e o handoff |

São 20 arquivos, acima do teto de ~10 do CLAUDE.md. Ficam num PR só porque a troca de `ultimoCadastroDaChave` e a do contrato zod quebram a compilação se forem separadas da migração, e o índice manda um PR por plano. Seis deles são testes e dois são documentação.

**Não dar push antes da Task 1 verde no dry-run.** O `migrate-dev` grava o nome do arquivo em `ops.applied_migrations` e não reaplica arquivo editado. Erro achado depois do push se conserta com outra migração.

**Conferência:** de `apps\web`, com `supabase\.temp\project-ref` = `wfjuwogxaupyadwhvoxy` (senão `supabase link --project-ref wfjuwogxaupyadwhvoxy --yes`):

```powershell
supabase db query --linked -o json -f ..\..\infra\tests\funil-segunda-chave-check.sql
```

**Dry-run** = `begin;` + migração + migração (idempotência) + conferência. O `rollback;` do fim da conferência desfaz tudo. Da raiz do worktree:

```powershell
$raiz = (git rev-parse --show-toplevel)
$mig = [System.IO.File]::ReadAllText("$raiz/apps/web/supabase/migrations/20261208120000_funil_segunda_chave.sql")
$chk = [System.IO.File]::ReadAllText("$raiz/infra/tests/funil-segunda-chave-check.sql")
$dry = Join-Path $env:TEMP "funil-segunda-chave-dry-run.sql"
[System.IO.File]::WriteAllText($dry, "begin;`n$mig`n$mig`n$chk", (New-Object System.Text.UTF8Encoding $false))
Push-Location "$raiz/apps/web"
supabase db query --linked -o json -f $dry
Pop-Location
```

Passou quando não há erro e a última linha traz `ok` = `true`. Falhou quando a saída traz `FALHOU: …`. Depois de cada dry-run, a consulta de leitura do "Antes de começar" tem de continuar com `indice_ainda_nao_existe` e `relatorio_antigo` em `true` (nada ficou no banco). Se o classificador recusar DDL mesmo em transação desfeita, registrar e seguir: a prova passa a ser a conferência em dev depois do `migrate-dev` (Task 5, Step 5), e aí qualquer erro custa uma migração de conserto.

### Task 1: Migração, conferência e o teste "espelho da regra"

**Files:** Create `infra/tests/funil-segunda-chave-check.sql`, `apps/web/supabase/migrations/20261208120000_funil_segunda_chave.sql` · Modify `deploy/supabase/apply-order.txt`, `apps/web/src/lib/resultados/relatorio-anuncios.integration.test.ts`.

**Interfaces:**
- Consumes: `public.site_captures.email_hash` (PR 1), `public.bling_orders (tenant_id, order_id, bling_contact_id)`, `public.bling_contacts (tenant_id, bling_contact_id, meta_hashes)`, `public.phone_key(text)`, a última definição de `attribution_report` (`20261010130100`) e de `attribution_people` (`20261011120000`).
- Produces: `public.attribution_report(p_tenant uuid, p_de date, p_ate date) returns jsonb` com `total.pedidos_por_email` e `linhas[].pedidos_por_email`; `public.attribution_people(p_tenant uuid, p_de date, p_ate date, p_campanha text, p_conjunto text, p_anuncio text) returns jsonb` com `compradores[].casou_por`; índice `site_captures_tenant_email_idx`.

- [ ] **Step 1: Conferência que falha.** Criar `infra/tests/funil-segunda-chave-check.sql`:

```sql
-- Conferência do PR 11 do Chat do site (migração 20261208120000_funil_segunda_chave.sql), nos DOIS bancos,
-- depois de aplicar. Rodar de apps\web (dev pode ser pelo executor; prod é do Igor, depois do migrate-prod):
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\funil-segunda-chave-check.sql
--
-- Existe porque o gate de drift não vê corpo de função nem índice. Tudo o que escreve fica entre begin e
-- rollback: duas lojas falsas (TA, TB, ids 5e9c0000-…), cadastros, entradas, pedidos e contatos do Bling.
-- Cada bloco levanta 'FALHOU: …' e o script para ali. Leitura sempre num comando separado da escrita
-- (função stable lê o snapshot do começo do comando). Datas fixas de janeiro de 2026; nada usa now().
-- Antes da migração o bloco 1 falha com 'FALHOU: índice site_captures_tenant_email_idx ausente': é o RED.
--
-- Dado inventado: telefones +5511900000xxx, e-mails @loja-exemplo.com.br, nada de loja real.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('5e9c0000-0000-4000-8000-00000000000a', '5e9c0000-0000-4000-8000-00000000000a',
   'Loja Exemplo TA', 'check-segunda-chave-5e9c-ta'),
  ('5e9c0000-0000-4000-8000-00000000000b', '5e9c0000-0000-4000-8000-00000000000b',
   'Loja Exemplo TB', 'check-segunda-chave-5e9c-tb');

-- 1) Contrato: índice parcial, as duas funções com a regra nova, security definer, search_path vazio,
--    stable, devolvendo jsonb, e EXECUTE só do service_role.
do $$
declare
  v_funcao regprocedure;
begin
  if to_regclass('public.site_captures_tenant_email_idx') is null then
    raise exception 'FALHOU: índice site_captures_tenant_email_idx ausente';
  end if;
  if not exists (
    select 1 from pg_index i
     where i.indexrelid = 'public.site_captures_tenant_email_idx'::regclass
       and i.indrelid = 'public.site_captures'::regclass
       and pg_get_indexdef(i.indexrelid) like '%(tenant_id, email_hash)%'
       and pg_get_expr(i.indpred, i.indrelid) = '(email_hash IS NOT NULL)'
  ) then
    raise exception 'FALHOU: site_captures_tenant_email_idx precisa ser (tenant_id, email_hash) where email_hash is not null';
  end if;
  foreach v_funcao in array array[
    'public.attribution_report(uuid,date,date)'::regprocedure,
    'public.attribution_people(uuid,date,date,text,text,text)'::regprocedure
  ] loop
    if not exists (
      select 1 from pg_proc p
       where p.oid = v_funcao and p.prosecdef and p.provolatile = 's'
         and p.prorettype = 'jsonb'::regtype
         and p.proconfig @> array['search_path=""']
    ) then
      raise exception 'FALHOU: % fora do contrato (security definer, stable, jsonb, search_path vazio)', v_funcao;
    end if;
    if position('pedido_candidato' in pg_get_functiondef(v_funcao)) = 0
       or position('bc.tenant_id = p_tenant' in pg_get_functiondef(v_funcao)) = 0
       or position('bo.tenant_id = p_tenant' in pg_get_functiondef(v_funcao)) = 0 then
      raise exception 'FALHOU: % sem a segunda chave (pedido_candidato, bling_orders e bling_contacts com a loja)', v_funcao;
    end if;
    if has_function_privilege('anon', v_funcao, 'EXECUTE')
       or has_function_privilege('authenticated', v_funcao, 'EXECUTE')
       or not has_function_privilege('service_role', v_funcao, 'EXECUTE')
       or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = v_funcao and a.grantee = 0) then
      raise exception 'FALHOU: EXECUTE de % tem de ser só do service_role', v_funcao;
    end if;
  end loop;
end $$;

-- 2) Sem e-mail é como antes: cadastros sem email_hash (e um contato do Bling COM e-mail) dão os números
--    da versão anterior (medidos com 20261010130100 e 20261011120000 no protótipo do plano).
insert into public.site_captures (tenant_id, whatsapp, event_id, utm_source, utm_campaign, utm_term, utm_content, created_at) values
  ('5e9c0000-0000-4000-8000-00000000000a', '+5511900000101', 'chk2-c1', 'ig', 'C1', 'S1', 'A1', '2026-01-05 10:00-03'),
  ('5e9c0000-0000-4000-8000-00000000000a', '+5511900000101', 'chk2-c2', 'fb', 'C1', 'S1', 'A2', '2026-01-06 10:00-03'),
  ('5e9c0000-0000-4000-8000-00000000000a', '+5511900000102', 'chk2-c3', 'ig', 'C2', null, null, '2026-01-05 12:00-03'),
  ('5e9c0000-0000-4000-8000-00000000000a', '+5511900000103', 'chk2-c4', null, null, null, null, '2026-01-07 09:00-03');
insert into public.leads (tenant_id, phone, name, source_group_name, entered_at) values
  ('5e9c0000-0000-4000-8000-00000000000a', '5511900000101', 'Ana Exemplo', 'VIP 1', '2026-01-06 11:00-03');
insert into public.orders (id, tenant_id, phone, value, created_at) values
  ('5e9c0000-0000-4000-8000-0000000002a1', '5e9c0000-0000-4000-8000-00000000000a', '5511900000101', 100, '2026-01-06 15:00-03'),
  ('5e9c0000-0000-4000-8000-0000000002a2', '5e9c0000-0000-4000-8000-00000000000a', '5511900000102', 50, '2026-01-08 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000002a3', '5e9c0000-0000-4000-8000-00000000000a', null, 70, '2026-01-06 16:00-03');
insert into public.bling_contacts (tenant_id, bling_contact_id, meta_hashes) values
  ('5e9c0000-0000-4000-8000-00000000000a', 990000201,
   jsonb_build_object('em', jsonb_build_array(encode(sha256(convert_to('sem-cadastro@loja-exemplo.com.br', 'UTF8')), 'hex'))));
insert into public.bling_orders (tenant_id, bling_order_id, bling_contact_id, order_id) values
  ('5e9c0000-0000-4000-8000-00000000000a', 990000203, 990000201, '5e9c0000-0000-4000-8000-0000000002a3');

do $$
declare
  r jsonb := public.attribution_report('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07');
  g jsonb := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'C1', 'S1', 'A2');
begin
  if r->'total' <> '{"cadastros": 4, "foram": 0, "entraram": 1, "ja_membros": 0, "compradores": 2, "pedidos": 2,
                    "pedidos_por_email": 0, "vendido": 150, "gasto": 0}'::jsonb then
    raise exception 'FALHOU: total sem e-mail mudou: %', r->'total';
  end if;
  if r->'fora' <> '{"entradas_sem_cadastro": 0, "pedidos_sem_origem": 1, "vendido_sem_origem": 70}'::jsonb then
    raise exception 'FALHOU: fora sem e-mail mudou: %', r->'fora';
  end if;
  if (select jsonb_agg(jsonb_build_array(l->>'nivel', l->>'campanha', l->>'anuncio', (l->>'pedidos')::int, (l->>'pedidos_por_email')::int)
                       order by o)
        from jsonb_array_elements(r->'linhas') with ordinality x(l, o))
     <> '[["campanha","C1",null,1,0],["conjunto","C1",null,1,0],["anuncio","C1","A1",0,0],["anuncio","C1","A2",1,0],
          ["campanha","C2",null,1,0],["conjunto","C2",null,1,0],["anuncio","C2",null,1,0],
          ["campanha",null,null,0,0],["conjunto",null,null,0,0],["anuncio",null,null,0,0]]'::jsonb then
    raise exception 'FALHOU: linhas sem e-mail mudaram: %', r->'linhas';
  end if;
  if jsonb_array_length(g->'compradores') <> 1
     or g->'compradores'->0->>'telefone' <> '5511900000101'
     or g->'compradores'->0->>'nome' <> 'Ana Exemplo'
     or g->'compradores'->0->>'casou_por' <> 'telefone'
     or (g->'compradores'->0->>'vendido')::numeric <> 100
     or g->'sem_compra' <> '[]'::jsonb then
    raise exception 'FALHOU: gaveta sem e-mail mudou: %', g;
  end if;
end $$;

-- 3) A regra nova, na campanha E de TA. Hash de e-mail = sha256 do e-mail já aparado e em minúsculas.
create temp table chk_email (nome text primary key, hash text not null) on commit drop;
insert into chk_email
select n, encode(sha256(convert_to(n || '@loja-exemplo.com.br', 'UTF8')), 'hex')
  from unnest(array['ana', 'bia', 'cris', 'dani', 'eva', 'fabi', 'gabi', 'hel', 'iris']) n;

insert into public.site_captures (tenant_id, whatsapp, event_id, utm_campaign, utm_term, utm_content, created_at, email_hash)
select '5e9c0000-0000-4000-8000-00000000000a', x.whatsapp, x.evento, 'E', 'S', x.anuncio, x.quando::timestamptz,
       (select e.hash from chk_email e where e.nome = x.email)
  from (values
    -- E1: outro telefone no pedido, mesmo e-mail -> casa pelo e-mail.
    ('+5511900000201', 'chk3-e1', 'A1', '2026-01-05 10:00-03', 'ana'),
    -- E2: casa pelos dois braços (e o e-mail vem repetido na lista): um crédito só, pelo telefone.
    ('+5511900000202', 'chk3-e2', 'A2', '2026-01-05 11:00-03', 'bia'),
    -- E3: empate de data; o de telefone (A3) vence o de e-mail (A4).
    ('+5511900000203', 'chk3-e3a', 'A3', '2026-01-05 12:00-03', null),
    ('+5511900000204', 'chk3-e3b', 'A4', '2026-01-05 12:00-03', 'cris'),
    -- E4: o cadastro do e-mail é mais novo que o do telefone: vence o mais novo (A6).
    ('+5511900000205', 'chk3-e4a', 'A5', '2026-01-05 13:00-03', null),
    ('+5511900000206', 'chk3-e4b', 'A6', '2026-01-06 09:00-03', 'dani'),
    -- E5: o contato tem o hash em maiúsculas e um prefixo: não casa.
    ('+5511900000207', 'chk3-e5', 'A7', '2026-01-05 14:00-03', 'eva'),
    -- E7: o e-mail está no contato de OUTRA loja com o mesmo bling_contact_id: não casa.
    ('+5511900000208', 'chk3-e7', 'A9', '2026-01-05 15:00-03', 'fabi'),
    -- E8: pedido sem telefone casa pelo e-mail; a pessoa é a chave do cadastro.
    ('+5511900000209', 'chk3-e8', 'A8', '2026-01-05 16:00-03', 'gabi'),
    -- E9: pedido 95 dias depois: fora da janela.
    ('+5511900000211', 'chk3-e9', 'A11', '2026-01-05 17:00-03', 'hel'),
    -- E10: entrou no grupo e comprou com outro telefone e o mesmo e-mail: sai de "sem compra".
    ('+5511900000210', 'chk3-e10', 'A12', '2026-01-06 08:00-03', 'iris')
  ) as x(whatsapp, evento, anuncio, quando, email);

insert into public.leads (tenant_id, phone, entered_at) values
  ('5e9c0000-0000-4000-8000-00000000000a', '5511900000210', '2026-01-06 09:00-03');

insert into public.orders (id, tenant_id, phone, value, created_at) values
  ('5e9c0000-0000-4000-8000-0000000003e1', '5e9c0000-0000-4000-8000-00000000000a', '5511900000901', 10, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e2', '5e9c0000-0000-4000-8000-00000000000a', '5511900000202', 20, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e3', '5e9c0000-0000-4000-8000-00000000000a', '5511900000203', 30, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e4', '5e9c0000-0000-4000-8000-00000000000a', '5511900000205', 40, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e5', '5e9c0000-0000-4000-8000-00000000000a', '5511900000902', 50, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e6', '5e9c0000-0000-4000-8000-00000000000a', '5511900000903', 60, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e7', '5e9c0000-0000-4000-8000-00000000000a', '5511900000904', 70, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e8', '5e9c0000-0000-4000-8000-00000000000a', null, 80, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003e9', '5e9c0000-0000-4000-8000-00000000000a', '5511900000905', 90, '2026-04-10 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003ea', '5e9c0000-0000-4000-8000-00000000000a', '5511900000906', 100, '2026-01-06 12:00-03'),
  ('5e9c0000-0000-4000-8000-0000000003b1', '5e9c0000-0000-4000-8000-00000000000b', null, 110, '2026-01-06 12:00-03');

insert into public.bling_contacts (tenant_id, bling_contact_id, meta_hashes)
select x.loja::uuid, x.contato, x.hashes
  from (values
    ('5e9c0000-0000-4000-8000-00000000000a', 990000301, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'ana')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000302, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'bia'), (select hash from chk_email where nome = 'bia')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000303, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'cris')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000304, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'dani')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000305, jsonb_build_object('em', jsonb_build_array(upper((select hash from chk_email where nome = 'eva')), left((select hash from chk_email where nome = 'eva'), 63)))),
    -- "em" que não é lista: a função não quebra e o pedido não casa.
    ('5e9c0000-0000-4000-8000-00000000000a', 990000306, jsonb_build_object('em', (select hash from chk_email where nome = 'ana'))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000307, '{}'::jsonb),
    ('5e9c0000-0000-4000-8000-00000000000b', 990000307, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'fabi')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000308, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'gabi')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000309, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'hel')))),
    ('5e9c0000-0000-4000-8000-00000000000a', 990000310, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'iris')))),
    ('5e9c0000-0000-4000-8000-00000000000b', 990000311, jsonb_build_object('em', jsonb_build_array((select hash from chk_email where nome = 'ana'))))
  ) as x(loja, contato, hashes);

insert into public.bling_orders (tenant_id, bling_order_id, bling_contact_id, order_id) values
  ('5e9c0000-0000-4000-8000-00000000000a', 990000401, 990000301, '5e9c0000-0000-4000-8000-0000000003e1'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000402, 990000302, '5e9c0000-0000-4000-8000-0000000003e2'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000403, 990000303, '5e9c0000-0000-4000-8000-0000000003e3'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000404, 990000304, '5e9c0000-0000-4000-8000-0000000003e4'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000405, 990000305, '5e9c0000-0000-4000-8000-0000000003e5'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000406, 990000306, '5e9c0000-0000-4000-8000-0000000003e6'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000407, 990000307, '5e9c0000-0000-4000-8000-0000000003e7'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000408, 990000308, '5e9c0000-0000-4000-8000-0000000003e8'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000409, 990000309, '5e9c0000-0000-4000-8000-0000000003e9'),
  ('5e9c0000-0000-4000-8000-00000000000a', 990000410, 990000310, '5e9c0000-0000-4000-8000-0000000003ea'),
  ('5e9c0000-0000-4000-8000-00000000000b', 990000411, 990000311, '5e9c0000-0000-4000-8000-0000000003b1');

do $$
declare
  r jsonb := public.attribution_report('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07');
  rb jsonb := public.attribution_report('5e9c0000-0000-4000-8000-00000000000b', '2026-01-05', '2026-01-07');
  v_linhas jsonb;
  g jsonb;
begin
  select jsonb_object_agg(l->>'anuncio', jsonb_build_array((l->>'pedidos')::int, (l->>'pedidos_por_email')::int, (l->>'compradores')::int))
    into v_linhas
    from jsonb_array_elements(r->'linhas') l
   where l->>'nivel' = 'anuncio' and l->>'campanha' = 'E';
  if v_linhas <> '{"A1": [1, 1, 1], "A2": [1, 0, 1], "A3": [1, 0, 1], "A4": [0, 0, 0], "A5": [0, 0, 0], "A6": [1, 1, 1],
                   "A7": [0, 0, 0], "A8": [1, 1, 1], "A9": [0, 0, 0], "A11": [0, 0, 0], "A12": [1, 1, 1]}'::jsonb then
    raise exception 'FALHOU: crédito por anúncio da campanha E (pedidos, por e-mail, compradores): %', v_linhas;
  end if;
  if (select jsonb_build_array((l->>'pedidos')::int, (l->>'pedidos_por_email')::int, (l->>'vendido')::numeric)
        from jsonb_array_elements(r->'linhas') l where l->>'nivel' = 'campanha' and l->>'campanha' = 'E')
     <> '[6, 4, 280]'::jsonb then
    raise exception 'FALHOU: campanha E deveria ter 6 pedidos, 4 só pelo e-mail, 280 vendidos';
  end if;
  if (r->'total'->>'pedidos')::int <> 8 or (r->'total'->>'pedidos_por_email')::int <> 4 then
    raise exception 'FALHOU: total de TA deveria ter 8 pedidos e 4 pelo e-mail: %', r->'total';
  end if;
  -- e5 (hash diferente), e6 ("em" não é lista), e7 (outra loja) e o pedido sem origem do bloco 2.
  if r->'fora' <> '{"entradas_sem_cadastro": 0, "pedidos_sem_origem": 4, "vendido_sem_origem": 250}'::jsonb then
    raise exception 'FALHOU: fora de TA: %', r->'fora';
  end if;
  if (rb->'total'->>'pedidos')::int <> 0 or (rb->'fora'->>'pedidos_sem_origem')::int <> 1 then
    raise exception 'FALHOU: TB não tem cadastro e não pode receber crédito: %', rb;
  end if;

  g := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'E', 'S', 'A1');
  if jsonb_array_length(g->'compradores') <> 1 or g->'compradores'->0->>'casou_por' <> 'email'
     or g->'compradores'->0->>'telefone' <> '5511900000901' then
    raise exception 'FALHOU: gaveta de A1 (casou pelo e-mail): %', g;
  end if;
  g := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'E', 'S', 'A2');
  if jsonb_array_length(g->'compradores') <> 1 or g->'compradores'->0->>'casou_por' <> 'telefone'
     or (g->'compradores'->0->>'pedidos')::int <> 1 then
    raise exception 'FALHOU: gaveta de A2 (dois braços, um pedido, pelo telefone): %', g;
  end if;
  g := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'E', 'S', 'A8');
  if jsonb_array_length(g->'compradores') <> 1 or g->'compradores'->0->'telefone' <> 'null'::jsonb
     or g->'compradores'->0->>'casou_por' <> 'email' then
    raise exception 'FALHOU: gaveta de A8 (pedido sem telefone, pelo e-mail): %', g;
  end if;
  g := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'E', 'S', 'A12');
  if jsonb_array_length(g->'compradores') <> 1 or g->'sem_compra' <> '[]'::jsonb then
    raise exception 'FALHOU: gaveta de A12 (entrou e comprou com outro telefone): %', g;
  end if;
  g := public.attribution_people('5e9c0000-0000-4000-8000-00000000000a', '2026-01-05', '2026-01-07', 'E', 'S', 'A9');
  if g->'compradores' <> '[]'::jsonb then
    raise exception 'FALHOU: gaveta de A9 recebeu venda pelo contato de outra loja: %', g;
  end if;
end $$;

select true as ok;

rollback;
```

- [ ] **Step 2: Rodar e ver falhar.** Rodar a **conferência** (sem a migração). Expected: `FALHOU: índice site_captures_tenant_email_idx ausente`. Nada fica no banco (o erro aborta a transação).

- [ ] **Step 3: Migração.** Criar `apps/web/supabase/migrations/20261208120000_funil_segunda_chave.sql`. Os CTEs de `cadastros` a `pedido_credito` têm de ficar iguais nas duas funções, letra por letra, tirando as duas colunas a mais de `pedidos` em `attribution_people` (`o.lead_id` e `telefone`): o Step 7 confere.

```sql
-- Funil de anúncios, segunda chave: o pedido casa com o cadastro pelo telefone OU pelo e-mail
-- (Chat do site, PR 11; índice da série, decisão 17 e "E-mail e segunda chave").
--
-- Idempotente. Vai nos DOIS bancos. Depende de 20261207120000_chat_do_site.sql (site_captures.email_hash)
-- e de 20261013120000_integracao_bling.sql (bling_orders, bling_contacts.meta_hashes).
-- Não muda deploy/supabase/schema-baseline.json: as duas funções mantêm argumentos, retorno, security
-- definer e volatilidade, e a assinatura do drift não vê corpo nem índice. Conferir com
-- infra/tests/funil-segunda-chave-check.sql nos dois bancos.
--
-- Regra: vale o último cadastro da pessoa antes do evento (pedido até 90 dias antes, bordas inclusivas).
-- "Da pessoa" = mesma phone_key, OU email_hash do cadastro entre os e-mails em hash (meta_hashes->'em') do
-- contato do Bling daquele pedido (orders.id -> bling_orders.order_id -> bling_contacts), sempre com a loja.
-- Empate de data: vale o que casou por telefone. Um pedido credita no máximo um cadastro (distinct on).
-- Entrada em grupo continua só por telefone (leads não tem e-mail).
-- Pedido sem contato do Bling, contato sem e-mail e cadastro sem email_hash casam só por telefone, e o
-- resultado é o mesmo da versão anterior (20261010130100 e 20261011120000).
--
-- Duas junções e uma união em vez de OR no join: cada braço é uma junção por igualdade.
-- Os CTEs de `cadastros` a `pedido_credito` são CÓPIA entre as duas funções, na mesma ordem e sem
-- comentário dentro: o teste "espelho da regra" (relatorio-anuncios.integration.test.ts) compara o texto.

-- 1) O e-mail do cadastro como chave de busca (ultimoCadastroDaPessoa, lib/stores/site-captures.ts).
create index if not exists site_captures_tenant_email_idx
  on public.site_captures (tenant_id, email_hash)
  where email_hash is not null;

-- 2) attribution_report com a segunda chave. JSON: + total.pedidos_por_email e linhas[].pedidos_por_email
--    (vendas que só casaram pelo e-mail).
create or replace function public.attribution_report(p_tenant uuid, p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  janela_entrada constant interval := interval '7 days';
  janela_venda constant interval := interval '90 days';
  fuso constant text := 'America/Sao_Paulo';
  v_ini timestamptz;
  v_fim timestamptz;
  v_resultado jsonb;
begin
  if p_tenant is null or p_de is null or p_ate is null or p_de > p_ate then
    raise exception 'periodo invalido' using errcode = '22023';
  end if;
  if p_ate - p_de > 400 then
    raise exception 'periodo invalido: mais de 400 dias' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_tenant) then
    raise exception 'loja inexistente' using errcode = '22023';
  end if;

  v_ini := p_de::timestamp at time zone fuso;
  v_fim := (p_ate + 1)::timestamp at time zone fuso;

  with
  -- Todos os cadastros da loja (o crédito olha para trás, então não só os do período).
  cadastros as (
    select s.id, s.phone_key as chave, s.created_at,
           nullif(btrim(s.utm_source), '') as origem,
           nullif(btrim(s.utm_campaign), '') as campanha,
           nullif(btrim(s.utm_term), '') as conjunto,
           nullif(btrim(s.utm_content), '') as anuncio,
           s.email_hash
      from public.site_captures s
     where s.tenant_id = p_tenant and s.phone_key is not null
    union all
    select c.id, public.phone_key(k.whatsapp), c.created_at,
           nullif(btrim(c.utm_source), ''), nullif(btrim(c.utm_campaign), ''),
           nullif(btrim(c.utm_term), ''), nullif(btrim(c.utm_content), ''),
           null::text
      from public.lp_captures c
      join public.lp_contacts k on k.id = c.contact_id and k.tenant_id = p_tenant
     where c.tenant_id = p_tenant and public.phone_key(k.whatsapp) is not null
  ),
  coorte as (
    select * from cadastros where created_at >= v_ini and created_at < v_fim
  ),
  entradas as (
    select l.id, public.phone_key(l.phone) as chave, l.entered_at
      from public.leads l
     where l.tenant_id = p_tenant
  ),
  entrada_credito as (
    select distinct on (e.id) e.id as lead_id, e.entered_at, c.id as cadastro_id
      from entradas e
      join cadastros c
        on c.chave = e.chave
       and c.created_at <= e.entered_at
       and c.created_at >= e.entered_at - janela_entrada
     order by e.id, c.created_at desc, c.id desc
  ),
  pedidos as (
    select o.id, o.value, o.created_at,
           public.phone_key(coalesce(nullif(btrim(o.phone), ''), l.phone)) as chave,
           case when jsonb_typeof(bc.meta_hashes -> 'em') = 'array'
                then array(select jsonb_array_elements_text(bc.meta_hashes -> 'em')) end as emails
      from public.orders o
      left join public.leads l on l.id = o.lead_id and l.tenant_id = p_tenant
      left join public.bling_orders bo on bo.order_id = o.id and bo.tenant_id = p_tenant
      left join public.bling_contacts bc on bc.tenant_id = p_tenant and bc.bling_contact_id = bo.bling_contact_id
     where o.tenant_id = p_tenant
  ),
  pedido_candidato as (
    select p.id as pedido_id, c.id as cadastro_id, c.created_at, 'telefone'::text as casou_por
      from pedidos p
      join cadastros c
        on c.chave = p.chave
       and c.created_at <= p.created_at
       and c.created_at >= p.created_at - janela_venda
    union all
    select p.id, c.id, c.created_at, 'email'::text
      from pedidos p
      cross join lateral unnest(p.emails) as em(hash)
      join cadastros c
        on c.email_hash = em.hash
       and c.created_at <= p.created_at
       and c.created_at >= p.created_at - janela_venda
  ),
  pedido_credito as (
    select distinct on (pc.pedido_id) pc.pedido_id, pc.cadastro_id, pc.casou_por
      from pedido_candidato pc
     order by pc.pedido_id, pc.created_at desc, (pc.casou_por = 'telefone') desc, pc.cadastro_id desc
  ),
  cliques as (
    select distinct ev.capture_id
      from public.link_click_events ev
     where ev.tenant_id = p_tenant and ev.capture_id is not null
  ),
  entradas_por_cadastro as (
    select ec.cadastro_id, count(*) as n from entrada_credito ec group by ec.cadastro_id
  ),
  primeira_entrada as (
    select e.chave, min(e.entered_at) as entered_at
      from entradas e where e.chave is not null group by e.chave
  ),
  por_cadastro as (
    select k.id, k.chave, k.origem, k.campanha, k.conjunto, k.anuncio, k.created_at,
           (cl.capture_id is not null) as foi,
           coalesce(epc.n, 0) as entrou,
           (pe.entered_at is not null and pe.entered_at < k.created_at) as ja_membro
      from coorte k
      left join cliques cl on cl.capture_id = k.id
      left join entradas_por_cadastro epc on epc.cadastro_id = k.id
      left join primeira_entrada pe on pe.chave = k.chave
  ),
  -- Pedido sem telefone que casou pelo e-mail: a pessoa é a chave do cadastro.
  vendas as (
    select p.id, p.value, coalesce(p.chave, k.chave) as chave, pc.casou_por,
           k.origem, k.campanha, k.conjunto, k.anuncio
      from pedido_credito pc
      join pedidos p on p.id = pc.pedido_id
      join coorte k on k.id = pc.cadastro_id
  ),
  cad_niveis as (
    select 'campanha'::text as nivel, campanha, null::text as conjunto, null::text as anuncio,
           count(*) as cadastros, count(*) filter (where foi) as foram,
           coalesce(sum(entrou), 0) as entraram, count(*) filter (where ja_membro) as ja_membros
      from por_cadastro group by campanha
    union all
    select 'conjunto', campanha, conjunto, null,
           count(*), count(*) filter (where foi), coalesce(sum(entrou), 0), count(*) filter (where ja_membro)
      from por_cadastro group by campanha, conjunto
    union all
    select 'anuncio', campanha, conjunto, anuncio,
           count(*), count(*) filter (where foi), coalesce(sum(entrou), 0), count(*) filter (where ja_membro)
      from por_cadastro group by campanha, conjunto, anuncio
  ),
  venda_niveis as (
    select 'campanha'::text as nivel, campanha, null::text as conjunto, null::text as anuncio,
           count(distinct chave) as compradores, count(*) as pedidos,
           count(*) filter (where casou_por = 'email') as pedidos_por_email, coalesce(sum(value), 0) as vendido
      from vendas group by campanha
    union all
    select 'conjunto', campanha, conjunto, null, count(distinct chave), count(*),
           count(*) filter (where casou_por = 'email'), coalesce(sum(value), 0)
      from vendas group by campanha, conjunto
    union all
    select 'anuncio', campanha, conjunto, anuncio, count(distinct chave), count(*),
           count(*) filter (where casou_por = 'email'), coalesce(sum(value), 0)
      from vendas group by campanha, conjunto, anuncio
  ),
  -- Lançamento de 30 dias num período que pega 7 deles entra como valor × 7/30.
  gasto as (
    select g.utm_campaign as campanha,
           round(sum(g.amount
             * ((least(g.ends_on, p_ate) - greatest(g.starts_on, p_de) + 1)::numeric
                / (g.ends_on - g.starts_on + 1))), 2) as valor
      from public.ad_spend g
     where g.tenant_id = p_tenant and g.starts_on <= p_ate and g.ends_on >= p_de
     group by g.utm_campaign
  ),
  linhas as (
    select c.nivel, c.campanha, c.conjunto, c.anuncio,
           c.cadastros, c.foram, c.entraram, c.ja_membros,
           coalesce(v.compradores, 0) as compradores,
           coalesce(v.pedidos, 0) as pedidos,
           coalesce(v.pedidos_por_email, 0) as pedidos_por_email,
           coalesce(v.vendido, 0) as vendido,
           case when c.nivel = 'campanha' then g.valor end as gasto
      from cad_niveis c
      left join venda_niveis v
        on v.nivel = c.nivel
       and v.campanha is not distinct from c.campanha
       and v.conjunto is not distinct from c.conjunto
       and v.anuncio is not distinct from c.anuncio
      left join gasto g on c.nivel = 'campanha' and g.campanha = c.campanha
    union all
    -- Campanha com gasto e nenhum cadastro no período: aparece só com o gasto.
    select 'campanha', g.campanha, null, null, 0, 0, 0, 0, 0, 0, 0, 0, g.valor
      from gasto g
     where not exists (select 1 from coorte k where k.campanha = g.campanha)
  )
  select jsonb_build_object(
    'periodo', jsonb_build_object('de', p_de, 'ate', p_ate),
    'total', (
      select jsonb_build_object(
        'cadastros', count(*),
        'foram', count(*) filter (where pc.foi),
        'entraram', coalesce(sum(pc.entrou), 0),
        'ja_membros', count(*) filter (where pc.ja_membro),
        'compradores', (select count(distinct v.chave) from vendas v),
        'pedidos', (select count(*) from vendas v),
        'pedidos_por_email', (select count(*) from vendas v where v.casou_por = 'email'),
        'vendido', (select coalesce(sum(v.value), 0) from vendas v),
        'gasto', (select coalesce(sum(g.valor), 0) from gasto g)
      )
      from por_cadastro pc
    ),
    'linhas', coalesce((
      select jsonb_agg(to_jsonb(l) order by l.campanha nulls last, l.conjunto nulls first, l.anuncio nulls first,
                                            case l.nivel when 'campanha' then 0 when 'conjunto' then 1 else 2 end)
        from linhas l
    ), '[]'::jsonb),
    'por_origem', coalesce((
      select jsonb_agg(jsonb_build_object('origem', o.origem, 'cadastros', o.cadastros, 'vendido', o.vendido)
                       order by o.cadastros desc, o.origem nulls last)
        from (
          select pc.origem, count(*) as cadastros,
                 coalesce((select sum(v.value) from vendas v where v.origem is not distinct from pc.origem), 0) as vendido
            from por_cadastro pc group by pc.origem
        ) o
    ), '[]'::jsonb),
    'por_dia', coalesce((
      select jsonb_agg(jsonb_build_object('dia', g.dia::date, 'cadastros', coalesce(c.n, 0), 'entraram', coalesce(e.n, 0)) order by g.dia)
        from generate_series(p_de::timestamp, p_ate::timestamp, interval '1 day') as g(dia)
        left join (select (pc.created_at at time zone fuso)::date as dia, count(*) as n
                     from por_cadastro pc group by 1) c on c.dia = g.dia::date
        left join (select (ec.entered_at at time zone fuso)::date as dia, count(*) as n
                     from entrada_credito ec join coorte k on k.id = ec.cadastro_id group by 1) e on e.dia = g.dia::date
    ), '[]'::jsonb),
    'fora', jsonb_build_object(
      'entradas_sem_cadastro', (
        select count(*) from entradas e
         where e.entered_at >= v_ini and e.entered_at < v_fim
           and not exists (select 1 from entrada_credito ec where ec.lead_id = e.id)
      ),
      'pedidos_sem_origem', (
        select count(*) from pedidos p
         where p.created_at >= v_ini and p.created_at < v_fim
           and not exists (select 1 from pedido_credito pc where pc.pedido_id = p.id)
      ),
      'vendido_sem_origem', (
        select coalesce(sum(p.value), 0) from pedidos p
         where p.created_at >= v_ini and p.created_at < v_fim
           and not exists (select 1 from pedido_credito pc where pc.pedido_id = p.id)
      )
    )
  )
  into v_resultado;

  return v_resultado;
end;
$$;

comment on function public.attribution_report(uuid, date, date) is
  'Funil de anúncios (cadastro → grupo → entrada → pedido) por campanha/conjunto/anúncio. O pedido casa com o cadastro por telefone ou pelo e-mail do contato do Bling (pedidos_por_email). Só service_role; a rota passa o tenant do contexto.';

revoke all on function public.attribution_report(uuid, date, date) from public, anon, authenticated;
grant execute on function public.attribution_report(uuid, date, date) to service_role;

-- 3) attribution_people com a mesma regra. JSON: + compradores[].casou_por ('telefone' | 'email':
--    'email' quando nenhum pedido da pessoa por este anúncio casou pelo telefone).
create or replace function public.attribution_people(
  p_tenant uuid,
  p_de date,
  p_ate date,
  p_campanha text,
  p_conjunto text,
  p_anuncio text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  janela_entrada constant interval := interval '7 days';
  janela_venda constant interval := interval '90 days';
  fuso constant text := 'America/Sao_Paulo';
  v_campanha constant text := nullif(btrim(p_campanha), '');
  v_conjunto constant text := nullif(btrim(p_conjunto), '');
  v_anuncio constant text := nullif(btrim(p_anuncio), '');
  v_ini timestamptz;
  v_fim timestamptz;
  v_resultado jsonb;
begin
  if p_tenant is null or p_de is null or p_ate is null or p_de > p_ate then
    raise exception 'periodo invalido' using errcode = '22023';
  end if;
  if p_ate - p_de > 400 then
    raise exception 'periodo invalido: mais de 400 dias' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_tenant) then
    raise exception 'loja inexistente' using errcode = '22023';
  end if;

  v_ini := p_de::timestamp at time zone fuso;
  v_fim := (p_ate + 1)::timestamp at time zone fuso;

  -- Todos os cadastros da loja (o crédito olha para trás, então não só os do período).
  with
  cadastros as (
    select s.id, s.phone_key as chave, s.created_at,
           nullif(btrim(s.utm_source), '') as origem,
           nullif(btrim(s.utm_campaign), '') as campanha,
           nullif(btrim(s.utm_term), '') as conjunto,
           nullif(btrim(s.utm_content), '') as anuncio,
           s.email_hash
      from public.site_captures s
     where s.tenant_id = p_tenant and s.phone_key is not null
    union all
    select c.id, public.phone_key(k.whatsapp), c.created_at,
           nullif(btrim(c.utm_source), ''), nullif(btrim(c.utm_campaign), ''),
           nullif(btrim(c.utm_term), ''), nullif(btrim(c.utm_content), ''),
           null::text
      from public.lp_captures c
      join public.lp_contacts k on k.id = c.contact_id and k.tenant_id = p_tenant
     where c.tenant_id = p_tenant and public.phone_key(k.whatsapp) is not null
  ),
  coorte as (
    select * from cadastros where created_at >= v_ini and created_at < v_fim
  ),
  entradas as (
    select l.id, public.phone_key(l.phone) as chave, l.entered_at
      from public.leads l
     where l.tenant_id = p_tenant
  ),
  entrada_credito as (
    select distinct on (e.id) e.id as lead_id, e.entered_at, c.id as cadastro_id
      from entradas e
      join cadastros c
        on c.chave = e.chave
       and c.created_at <= e.entered_at
       and c.created_at >= e.entered_at - janela_entrada
     order by e.id, c.created_at desc, c.id desc
  ),
  pedidos as (
    select o.id, o.value, o.created_at, o.lead_id,
           coalesce(nullif(btrim(o.phone), ''), l.phone) as telefone,
           public.phone_key(coalesce(nullif(btrim(o.phone), ''), l.phone)) as chave,
           case when jsonb_typeof(bc.meta_hashes -> 'em') = 'array'
                then array(select jsonb_array_elements_text(bc.meta_hashes -> 'em')) end as emails
      from public.orders o
      left join public.leads l on l.id = o.lead_id and l.tenant_id = p_tenant
      left join public.bling_orders bo on bo.order_id = o.id and bo.tenant_id = p_tenant
      left join public.bling_contacts bc on bc.tenant_id = p_tenant and bc.bling_contact_id = bo.bling_contact_id
     where o.tenant_id = p_tenant
  ),
  pedido_candidato as (
    select p.id as pedido_id, c.id as cadastro_id, c.created_at, 'telefone'::text as casou_por
      from pedidos p
      join cadastros c
        on c.chave = p.chave
       and c.created_at <= p.created_at
       and c.created_at >= p.created_at - janela_venda
    union all
    select p.id, c.id, c.created_at, 'email'::text
      from pedidos p
      cross join lateral unnest(p.emails) as em(hash)
      join cadastros c
        on c.email_hash = em.hash
       and c.created_at <= p.created_at
       and c.created_at >= p.created_at - janela_venda
  ),
  pedido_credito as (
    select distinct on (pc.pedido_id) pc.pedido_id, pc.cadastro_id, pc.casou_por
      from pedido_candidato pc
     order by pc.pedido_id, pc.created_at desc, (pc.casou_por = 'telefone') desc, pc.cadastro_id desc
  ),
  -- Daqui para baixo é só da gaveta: os cadastros do anúncio pedido.
  do_anuncio as (
    select * from coorte k
     where k.campanha is not distinct from v_campanha
       and k.conjunto is not distinct from v_conjunto
       and k.anuncio is not distinct from v_anuncio
  ),
  -- Pedido sem telefone que casou pelo e-mail: a pessoa é a chave do cadastro.
  vendas as (
    select p.id, p.value, p.created_at, coalesce(p.chave, k.chave) as chave, p.telefone, p.lead_id,
           pc.casou_por, k.origem, k.created_at as cadastro_em
      from pedido_credito pc
      join pedidos p on p.id = pc.pedido_id
      join do_anuncio k on k.id = pc.cadastro_id
  ),
  -- Uma linha por pessoa (chave): soma do que ela comprou por ESTE anúncio.
  compradores as (
    select v.chave,
           sum(v.value) as vendido,
           count(*) as pedidos,
           min(v.cadastro_em) as cadastro_em,
           min(v.created_at) as primeira_compra,
           (array_agg(v.telefone order by v.created_at desc))[1] as telefone,
           (array_agg(v.lead_id order by v.created_at desc) filter (where v.lead_id is not null))[1] as lead_do_pedido,
           case when bool_or(v.casou_por = 'telefone') then 'telefone' else 'email' end as casou_por
      from vendas v
     group by v.chave
  ),
  -- Pedido sem lead_id (só telefone): o contato é o da primeira entrada com a mesma chave.
  lead_da_chave as (
    select distinct on (e.chave) e.chave, e.id
      from entradas e
     where e.chave in (select c.chave from compradores c)
     order by e.chave, e.entered_at, e.id
  ),
  -- Entraram pelo anúncio e não compraram NADA depois de entrar, nem por outro
  -- anúncio: é a lista de remarketing, não pode ter quem já comprou.
  sem_compra as (
    select distinct ec.lead_id
      from entrada_credito ec
      join do_anuncio k on k.id = ec.cadastro_id
      join entradas e on e.id = ec.lead_id
     where not exists (
       select 1 from pedidos p where p.chave = e.chave and p.created_at >= e.entered_at
     )
       -- Pedido ligado ao contato por lead_id, mesmo com outro telefone.
       and not exists (
         select 1 from pedidos p where p.lead_id = e.id and p.created_at >= e.entered_at
       )
       -- Pedido com outro telefone que casou pelo e-mail com um cadastro desta chave.
       and not exists (
         select 1
           from pedido_credito pc
           join pedidos p on p.id = pc.pedido_id
           join cadastros c on c.id = pc.cadastro_id
          where pc.casou_por = 'email' and c.chave = e.chave and p.created_at >= e.entered_at
       )
  )
  select jsonb_build_object(
    'por_origem', coalesce((
      select jsonb_agg(jsonb_build_object('origem', o.origem, 'cadastros', o.cadastros, 'vendido', o.vendido)
                       order by o.cadastros desc, o.origem nulls last)
        from (
          select k.origem, count(*) as cadastros,
                 coalesce((select sum(v.value) from vendas v where v.origem is not distinct from k.origem), 0) as vendido
            from do_anuncio k group by k.origem
        ) o
    ), '[]'::jsonb),
    'compradores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'lead_id', coalesce(l1.id, l2.id),
               'nome', nullif(btrim(case when l1.id is not null then l1.name else l2.name end), ''),
               'telefone', c.telefone,
               'grupo', nullif(btrim(case when l1.id is not null then l1.source_group_name else l2.source_group_name end), ''),
               'cadastro_em', c.cadastro_em,
               'primeira_compra', c.primeira_compra,
               'pedidos', c.pedidos,
               'vendido', c.vendido,
               'casou_por', c.casou_por)
             order by c.vendido desc, c.primeira_compra, c.chave)
        from compradores c
        left join lead_da_chave lc on lc.chave = c.chave
        left join public.leads l1 on l1.id = c.lead_do_pedido and l1.tenant_id = p_tenant
        left join public.leads l2 on l2.id = lc.id and l2.tenant_id = p_tenant
    ), '[]'::jsonb),
    'sem_compra', coalesce((select jsonb_agg(s.lead_id order by s.lead_id) from sem_compra s), '[]'::jsonb)
  )
  into v_resultado;

  return v_resultado;
end;
$$;

comment on function public.attribution_people(uuid, date, date, text, text, text) is
  'Quem veio por um anúncio (compradores, com casou_por, e quem entrou sem comprar nada depois), pela mesma regra de attribution_report. Só service_role; a rota passa o tenant do contexto e mascara o telefone.';

revoke all on function public.attribution_people(uuid, date, date, text, text, text) from public, anon, authenticated;
grant execute on function public.attribution_people(uuid, date, date, text, text, text) to service_role;
```

- [ ] **Step 4: Ordem de aplicação.** Acrescentar no fim de `deploy/supabase/apply-order.txt`, logo depois da linha de `20261207120000_chat_do_site.sql` (ou da última linha que estiver lá), sem linha em branco no meio e com quebra de linha no fim:

```text
# 08/12: chat do site, PR 11. O pedido casa com o cadastro pelo telefone OU pelo e-mail em hash do contato do
# Bling (attribution_report e attribution_people recriadas, mesma assinatura; índice parcial do email_hash).
# NÃO muda a baseline (assinatura, retorno, security definer e volatilidade iguais). O drift não vê corpo nem
# índice: conferir com infra/tests/funil-segunda-chave-check.sql nos dois bancos.
apps/web/supabase/migrations/20261208120000_funil_segunda_chave.sql
```

- [ ] **Step 5: Dry-run passa.** Rodar o **dry-run**. Expected: sem erro, a migração aplica duas vezes (a segunda só avisa `relation "site_captures_tenant_email_idx" already exists, skipping`) e a última linha traz `ok` = `true`. Depois, a consulta de leitura do "Antes de começar" continua com `indice_ainda_nao_existe` e `relatorio_antigo` em `true`.

Se algum bloco falhar, a mensagem diz o caso. Os números dos blocos 2 e 3 foram conferidos no protótipo (Postgres 16 com as migrações reais do funil e do Bling): o bloco 2 contra as duas funções antigas, e o bloco 3 foi também rodado com o desempate invertido de propósito, quando falha em `crédito por anúncio da campanha E` com A3 e A4 trocados.

- [ ] **Step 6: Teste "espelho da regra" lendo a migração nova.** Em `apps/web/src/lib/resultados/relatorio-anuncios.integration.test.ts`, trocar o comentário, as duas constantes e a função `regraDe` (do `/**` antes de `const MIGRACOES` até o `}` que fecha `regraDe`) por:

```ts
/**
 * A regra copiada em attribution_people, lida da última migração que recria as duas funções
 * (20261208120000_funil_segunda_chave.sql): de `v_ini :=` (limites da coorte) ao fim de
 * `pedido_credito`, sem comentário e com o espaço normalizado. As duas colunas a mais de
 * `pedidos` na gaveta são descontadas; nada mais pode diferir.
 */
const MIGRACOES = path.join(process.cwd(), "supabase", "migrations");
const MIGRACAO_DA_REGRA = "20261208120000_funil_segunda_chave.sql";
const FIM_DA_REGRA = "order by pc.pedido_id, pc.created_at desc, (pc.casou_por = 'telefone') desc, pc.cadastro_id desc";

function regraDe(sqlBruto: string, nome: string): { regra: string; constantes: string[] } {
  const sql = sqlBruto.replace(/--[^\n]*/g, "");
  const inicio = sql.indexOf("v_ini :=");
  const fim = sql.indexOf(FIM_DA_REGRA, inicio);
  assert.ok(inicio >= 0 && fim > inicio, `${nome}: não achei o bloco da regra`);
  const regra = sql
    .slice(inicio, fim + FIM_DA_REGRA.length)
    .replace(" o.lead_id,", "")
    .replace("coalesce(nullif(btrim(o.phone), ''), l.phone) as telefone,", "")
    .replace(/\s+/g, " ")
    .trim();
  const constantes = ["janela_entrada", "janela_venda", "fuso"].map((c) => {
    const achada = sql.match(new RegExp(`${c} constant [^;]+;`));
    assert.ok(achada, `${nome}: constante ${c} sumiu`);
    return achada[0].replace(/\s+/g, " ");
  });
  return { regra, constantes };
}
```

E trocar o teste `espelho da regra (sem banco)` inteiro por:

```ts
test("espelho da regra (sem banco): attribution_people copia attribution_report sem desvio", () => {
  const sql = readFileSync(path.join(MIGRACOES, MIGRACAO_DA_REGRA), "utf8");
  const corte = sql.indexOf("create or replace function public.attribution_people");
  assert.ok(corte > 0, "attribution_people sumiu da migração da segunda chave");
  const relatorio = regraDe(sql.slice(0, corte), "attribution_report");
  const gaveta = regraDe(sql.slice(corte), "attribution_people");
  assert.deepEqual(gaveta.constantes, relatorio.constantes);
  assert.equal(gaveta.regra, relatorio.regra);
  // A segunda chave está nas duas: o braço do e-mail e o desempate pelo telefone.
  assert.match(relatorio.regra, /pedido_candidato/);
});
```

- [ ] **Step 7: Rodar o teste.** De `apps\web`:

```powershell
npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/resultados/relatorio-anuncios.integration.test.ts"
```

Expected: `espelho da regra (sem banco)` passa; os outros testes do arquivo saem `skipped` (sem `.env.local` de dev na máquina, índice, "Ambiente do worktree"). Se o espelho falhar, as duas cópias dos CTEs divergiram no Step 3: igualar, não mexer no teste.

- [ ] **Step 8: Commit.** Só local, sem push.

```powershell
git add infra/tests/funil-segunda-chave-check.sql apps/web/supabase/migrations/20261208120000_funil_segunda_chave.sql deploy/supabase/apply-order.txt apps/web/src/lib/resultados/relatorio-anuncios.integration.test.ts
git commit -m "feat(db): match orders to signups by phone or email hash in the ads funnel (chat PR 11)"
```

**Desempenho (medido no protótipo, não é passo):** Postgres 16 local, uma loja com 3.300 cadastros (30% com `email_hash`), 1.500 entradas, 2.000 pedidos e metade deles com contato do Bling. `attribution_report` antiga: 60 a 70 ms; nova: 70 a 95 ms; `attribution_people`: 55 ms. No plano, o braço do e-mail é um `Hash Join` por `c.email_hash = em.hash` (2 a 3 ms) e o do telefone continua um `Merge Join` por chave; nada de `OR` nem laço aninhado sobre os cadastros. A consulta da store por e-mail usa `Index Scan using site_captures_tenant_email_idx`.

### Task 2: Store `ultimoCadastroDaPessoa`

**Files:** Modify `apps/web/src/lib/stores/site-captures.ts` · Test `apps/web/src/lib/stores/site-captures.test.ts`.

**Interfaces:**
- Consumes: `getSupabaseAdmin()` (`lib/supabase/server.ts`), `JANELA_VENDA_MS` (`lib/integracoes/situacao-do-cadastro.ts`), `ContatoGuardado` (`lib/stores/bling-contatos.ts`: `phoneKey`, `metaHashes.em`), a coluna `site_captures.email_hash` (PR 1) e o índice `site_captures_tenant_email_idx` (Task 1).
- Produces:
  - `export type PessoaDoCadastro = { phoneKey: string | null; emailHashes: readonly string[] }`
  - `export const TETO_DE_EMAILS = 5`
  - `export function pessoaDoContato(contato: Pick<ContatoGuardado, "phoneKey" | "metaHashes"> | null): PessoaDoCadastro | null`
  - `export async function ultimoCadastroDaPessoa(tenantId: string, pessoa: PessoaDoCadastro, ate: Date): Promise<CadastroDaVenda | null>`
  - `CadastroDaVenda` não muda. `ultimoCadastroDaChave` sai (os dois usos mudam na Task 3).

- [ ] **Step 1: Testes que falham.** Em `apps/web/src/lib/stores/site-captures.test.ts`, trocar a linha

```ts
import { cadastroDaLoja, gravarCadastro, ultimoCadastroDaChave } from "./site-captures";
```

por

```ts
import { cadastroDaLoja, gravarCadastro, pessoaDoContato, TETO_DE_EMAILS, ultimoCadastroDaPessoa } from "./site-captures";
```

e trocar os dois testes `último cadastro da chave: na loja, nos 90 dias até a data, o mais novo, só UTM e fbc/fbp` e `último cadastro da chave: nenhum na janela é null; erro do banco sobe` (inteiros, até a linha antes de `test("integração pela chave lê só pelo hash`) por:

```ts
const H1 = "a".repeat(64);
const H2 = "b".repeat(64);
const linhaDoCadastro = (id: string, quando: string, campanha: string) => ({
  id,
  created_at: quando,
  utm_campaign: campanha,
  utm_content: "A1",
  fbc: `fb.1.1.${id}`,
  fbp: null,
});

test("último cadastro da pessoa só com telefone: uma consulta, na loja, nos 90 dias até a data, o mais novo", async () => {
  pedidos.length = 0;
  respostas = [{ status: 200, body: [linhaDoCadastro("cad-1", "2026-10-10T12:00:00+00:00", "C1")] }];

  const ate = new Date("2026-10-13T15:00:00.000Z");
  assert.deepEqual(await ultimoCadastroDaPessoa("loja-a", { phoneKey: "6299998888", emailHashes: [] }, ate), {
    utmCampaign: "C1",
    utmContent: "A1",
    fbc: "fb.1.1.cad-1",
    fbp: null,
  });

  assert.equal(pedidos.length, 1);
  const { url } = pedidos[0];
  assert.equal(url.pathname, "/rest/v1/site_captures");
  assert.equal(url.searchParams.get("select"), "id,created_at,utm_campaign,utm_content,fbc,fbp");
  assert.equal(url.searchParams.get("tenant_id"), "eq.loja-a");
  assert.equal(url.searchParams.get("phone_key"), "eq.6299998888");
  assert.equal(url.searchParams.get("email_hash"), null);
  // Bordas inclusivas, como a regra do funil (attribution_report): cadastro até 90 dias antes.
  assert.deepEqual(url.searchParams.getAll("created_at"), ["gte.2026-07-15T15:00:00.000Z", "lte.2026-10-13T15:00:00.000Z"]);
  assert.equal(url.searchParams.get("order"), "created_at.desc,id.desc");
  assert.equal(url.searchParams.get("limit"), "1");
});

test("último cadastro da pessoa com telefone e e-mail: o mais novo vence; empate fica com o do telefone", async () => {
  const ate = new Date("2026-10-13T15:00:00.000Z");
  const pessoa = { phoneKey: "6299998888", emailHashes: [H1, H2] };

  pedidos.length = 0;
  respostas = [
    { status: 200, body: [linhaDoCadastro("cad-tel", "2026-10-10T12:00:00+00:00", "PELO_TELEFONE")] },
    { status: 200, body: [linhaDoCadastro("cad-mail", "2026-10-11T12:00:00+00:00", "PELO_EMAIL")] },
  ];
  assert.equal((await ultimoCadastroDaPessoa("loja-a", pessoa, ate))?.utmCampaign, "PELO_EMAIL");
  assert.equal(pedidos.length, 2);
  assert.deepEqual(filtros(pedidos[1].url), {
    tenant_id: "eq.loja-a",
    created_at: "lte.2026-10-13T15:00:00.000Z",
    email_hash: `in.(${H1},${H2})`,
    order: "created_at.desc,id.desc",
    limit: "1",
  });
  assert.equal(pedidos[1].url.searchParams.get("phone_key"), null);

  // Mesmo instante escrito de outro jeito: empate, fica o do telefone.
  respostas = [
    { status: 200, body: [linhaDoCadastro("cad-tel", "2026-10-11T12:00:00+00:00", "PELO_TELEFONE")] },
    { status: 200, body: [linhaDoCadastro("cad-mail", "2026-10-11T09:00:00-03:00", "PELO_EMAIL")] },
  ];
  assert.equal((await ultimoCadastroDaPessoa("loja-a", pessoa, ate))?.utmCampaign, "PELO_TELEFONE");

  // Só o do e-mail na janela.
  respostas = [{ status: 200, body: [] }, { status: 200, body: [linhaDoCadastro("cad-mail", "2026-10-01T12:00:00+00:00", "PELO_EMAIL")] }];
  assert.equal((await ultimoCadastroDaPessoa("loja-a", pessoa, ate))?.utmCampaign, "PELO_EMAIL");
});

test("último cadastro da pessoa: só hash inteiro entra no filtro, sem repetição e até o teto", async () => {
  pedidos.length = 0;
  respostas = [{ status: 200, body: [] }];
  const validos = ["1", "2", "3", "4", "5", "6"].map((d) => d.repeat(64));
  const lixo = [H1.toUpperCase(), H1.slice(1), `${H1.slice(2)},x)`, `x),phone_key.neq.0,email_hash.in.(${H1}`];
  const ate = new Date("2026-10-13T15:00:00.000Z");

  assert.equal(await ultimoCadastroDaPessoa("loja-a", { phoneKey: null, emailHashes: [...lixo, validos[0], ...validos] }, ate), null);
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].url.searchParams.get("email_hash"), `in.(${validos.slice(0, TETO_DE_EMAILS).join(",")})`);
  assert.equal(pedidos[0].url.searchParams.get("phone_key"), null);
  assert.equal(pedidos[0].url.searchParams.get("tenant_id"), "eq.loja-a");

  // Nada válido para procurar: nenhuma consulta.
  pedidos.length = 0;
  assert.equal(await ultimoCadastroDaPessoa("loja-a", { phoneKey: null, emailHashes: lixo }, ate), null);
  assert.equal(pedidos.length, 0);
});

test("último cadastro da pessoa: nenhum na janela é null; erro do banco sobe", async () => {
  respostas = [{ status: 200, body: [] }, { status: 200, body: [] }];
  assert.equal(await ultimoCadastroDaPessoa("loja-a", { phoneKey: "6299998888", emailHashes: [H1] }, new Date("2026-10-13T15:00:00.000Z")), null);

  respostas = [{ status: 500, body: { code: "XX000", message: "caiu", details: null, hint: null } }];
  await assert.rejects(ultimoCadastroDaPessoa("loja-a", { phoneKey: "6299998888", emailHashes: [] }, new Date()), /caiu/);
  respostas = [{ status: 500, body: { code: "XX000", message: "caiu no e-mail", details: null, hint: null } }];
  await assert.rejects(ultimoCadastroDaPessoa("loja-a", { phoneKey: null, emailHashes: [H1] }, new Date()), /caiu no e-mail/);
});

test("pessoa do contato do Bling: telefone e e-mails; sem nenhum dos dois não há o que procurar", () => {
  assert.deepEqual(pessoaDoContato({ phoneKey: "6299998888", metaHashes: { em: [H1] } }), { phoneKey: "6299998888", emailHashes: [H1] });
  assert.deepEqual(pessoaDoContato({ phoneKey: null, metaHashes: { em: [H1] } }), { phoneKey: null, emailHashes: [H1] });
  assert.deepEqual(pessoaDoContato({ phoneKey: "6299998888", metaHashes: {} }), { phoneKey: "6299998888", emailHashes: [] });
  assert.equal(pessoaDoContato({ phoneKey: null, metaHashes: { em: [] } }), null);
  assert.equal(pessoaDoContato(null), null);
});
```

- [ ] **Step 2: Rodar e ver falhar.** De `apps\web`:

```powershell
npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/stores/site-captures.test.ts"
```

Expected: falha ao carregar, `pessoaDoContato`, `TETO_DE_EMAILS` e `ultimoCadastroDaPessoa` não existem em `./site-captures`.

- [ ] **Step 3: Implementação.** Em `apps/web/src/lib/stores/site-captures.ts`, acrescentar depois de `import type { CadastroDoSite } from "@/lib/integracoes/cadastro-do-site";`:

```ts
import type { ContatoGuardado } from "@/lib/stores/bling-contatos";
```

e trocar tudo de `export type CadastroDaVenda` até a linha antes de `/** O cadastro existe E é desta loja` (o tipo, `LinhaDoCadastro` e `ultimoCadastroDaChave` inteira) por:

```ts
export type CadastroDaVenda = { utmCampaign: string | null; utmContent: string | null; fbc: string | null; fbp: string | null };
type LinhaDoCadastro = {
  id: string;
  created_at: string;
  utm_campaign: string | null;
  utm_content: string | null;
  fbc: string | null;
  fbp: string | null;
};

/**
 * A pessoa do pedido para o funil: a chave do telefone e os e-mails em hash do
 * contato do Bling (`meta_hashes.em`). Basta um dos dois.
 */
export type PessoaDoCadastro = { phoneKey: string | null; emailHashes: readonly string[] };

/** Quantos e-mails de um contato entram na busca. O Bling guarda 2 por contato (e-mail e o da nota). */
export const TETO_DE_EMAILS = 5;
const HASH_DE_EMAIL = /^[0-9a-f]{64}$/;
const COLUNAS_DO_CADASTRO = "id, created_at, utm_campaign, utm_content, fbc, fbp";

/** A pessoa do contato guardado do Bling; `null` quando não há telefone nem e-mail para procurar. */
export function pessoaDoContato(contato: Pick<ContatoGuardado, "phoneKey" | "metaHashes"> | null): PessoaDoCadastro | null {
  if (!contato) return null;
  const emailHashes = contato.metaHashes.em ?? [];
  return contato.phoneKey || emailHashes.length > 0 ? { phoneKey: contato.phoneKey, emailHashes } : null;
}

/** Só hash inteiro (64 hex minúsculos), sem repetição, no máximo `TETO_DE_EMAILS`: nada de fora vira filtro. */
function hashesDaBusca(hashes: readonly string[]): string[] {
  return [...new Set(hashes.filter((h) => HASH_DE_EMAIL.test(h)))].slice(0, TETO_DE_EMAILS);
}

function paraVenda(linha: LinhaDoCadastro): CadastroDaVenda {
  return { utmCampaign: linha.utm_campaign, utmContent: linha.utm_content, fbc: linha.fbc, fbp: linha.fbp };
}

/**
 * Cadastro mais recente da pessoa até `ate`, nos 90 dias antes (bordas inclusivas, a
 * janela de venda do funil): mesma chave de telefone OU `email_hash` entre os e-mails
 * da pessoa. Empate de data fica com o do telefone, como em `attribution_report`.
 * Duas consultas por igualdade (cada uma no seu índice) em vez de um `.or()` montado
 * com texto. Dá o fbc/fbp do Purchase e a origem "anúncio" da venda do Bling.
 */
export async function ultimoCadastroDaPessoa(
  tenantId: string,
  pessoa: PessoaDoCadastro,
  ate: Date,
): Promise<CadastroDaVenda | null> {
  const de = new Date(ate.getTime() - JANELA_VENDA_MS).toISOString();
  const hashes = hashesDaBusca(pessoa.emailHashes);
  const base = () =>
    getSupabaseAdmin()
      .from(TABLE)
      .select(COLUNAS_DO_CADASTRO)
      .eq("tenant_id", tenantId)
      .gte("created_at", de)
      .lte("created_at", ate.toISOString());
  let telefone: LinhaDoCadastro | null = null;
  if (pessoa.phoneKey) {
    const { data, error } = await base()
      .eq("phone_key", pessoa.phoneKey)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    telefone = (data as LinhaDoCadastro[] | null)?.[0] ?? null;
  }
  let email: LinhaDoCadastro | null = null;
  if (hashes.length > 0) {
    const { data, error } = await base()
      .in("email_hash", hashes)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    email = (data as LinhaDoCadastro[] | null)?.[0] ?? null;
  }
  if (telefone && (!email || Date.parse(telefone.created_at) >= Date.parse(email.created_at))) return paraVenda(telefone);
  return email ? paraVenda(email) : null;
}
```

As consultas são em sequência e não em `Promise.all`: o teste conta e confere os pedidos ao PostgREST de mentira na ordem, e o segundo só existe quando a pessoa tem e-mail.

- [ ] **Step 4: Rodar e ver passar.** O mesmo comando do Step 2. Expected: 12 testes, 0 falhas.

- [ ] **Step 5: Commit.** Ainda sem push (a Task 3 tira o último uso de `ultimoCadastroDaChave`; até lá `tsc` acusa `deps.ts`).

```powershell
git add apps/web/src/lib/stores/site-captures.ts apps/web/src/lib/stores/site-captures.test.ts
git commit -m "feat(funnel): latest signup by phone key or email hash (chat PR 11)"
```

### Task 3: Origem da venda e cadastro do Purchase pela pessoa

**Files:** Modify `apps/web/src/lib/bling/deps.ts`, `apps/web/src/lib/bling/processar-pedido.ts`, `apps/web/src/lib/bling/processar-meta.ts`, `apps/web/src/test/bling-falso.ts`, `apps/web/src/test/bling-falso-base.ts`, `apps/web/src/test/bling-falso-stores.ts` · Test `apps/web/src/lib/bling/processar-pedido.test.ts`.

**Interfaces:**
- Consumes: `pessoaDoContato`, `ultimoCadastroDaPessoa`, `PessoaDoCadastro` (Task 2); `ContatoGuardado.metaHashes.em` (gravado por `hashesDoCliente` com `emailsNormalizados`: aparado e minúsculo, o mesmo do chat); `sha256Hex` (`lib/meta/dados-do-cliente.ts`) no teste.
- Produces: `DepsBling["cadastros"] = { ultimoDaPessoa: typeof ultimoCadastroDaPessoa }` (era `ultimoDaChave`); `CadastroFalso.emailHash?: string`; `ultimoCadastro(e: Estado, pessoa: PessoaDoCadastro, ate: number)` no Bling falso.

- [ ] **Step 1: Testes que falham.** Em `apps/web/src/lib/bling/processar-pedido.test.ts`, acrescentar antes de `import { ErroBling } from "./cliente";` (com uma linha em branco depois):

```ts
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
```

e, logo antes de `test("pedido em aberto: só o InitiateCheckout, nada em orders e a pessoa vira lead"`, os três testes:

```ts
/** O e-mail da Maria no Bling ("Maria@Exemplo.com") como o chat grava: aparado, minúsculo, em sha256. */
const EMAIL_DA_MARIA = sha256Hex("maria@exemplo.com");

test("cadastro do chat com outro telefone e o mesmo e-mail: origem anúncio pelo e-mail, e o fbc dele vai no Purchase", async () => {
  const f = criarBlingFalso();
  f.cadastros.push({ phoneKey: "1190000000", emailHash: EMAIL_DA_MARIA, criadoEm: AGORA - 2 * DIA, utmCampaign: "verao", utmContent: "chat-1", fbc: "fb.1.1.chat", fbp: null });
  comPedido(f, 1001, { total: 800 });
  await processar(f, 1001);

  const linha = f.pedidos.get(1001);
  assert.deepEqual([linha?.origem, linha?.origemDetalhe], ["anuncio", "verao · chat-1"]);
  const [, purchase] = f.meta.enviados[0].payload.data;
  assert.equal(purchase.user_data.fbc, "fb.1.1.chat");
});

test("cliente sem telefone no Bling, com e-mail: a venda casa com o cadastro pelo e-mail", async () => {
  const f = criarBlingFalso();
  f.bling.contatos.set(78, { ...MARIA, id: 78, celular: null, telefone: null });
  f.cadastros.push({ phoneKey: "1190000000", emailHash: EMAIL_DA_MARIA, criadoEm: AGORA - 2 * DIA, utmCampaign: "verao", utmContent: null, fbc: null, fbp: null });
  comPedido(f, 1001, { contatoId: 78 });
  await processar(f, 1001);

  assert.deepEqual([f.pedidos.get(1001)?.origem, f.pedidos.get(1001)?.origemDetalhe], ["anuncio", "verao"]);
});

test("cadastro do telefone e do e-mail no mesmo instante: vale o do telefone; o mais novo vence o empate", async () => {
  const f = criarBlingFalso();
  f.cadastros.push(
    { phoneKey: "1190000000", emailHash: EMAIL_DA_MARIA, criadoEm: AGORA - 2 * DIA, utmCampaign: "pelo-email", utmContent: null, fbc: null, fbp: null },
    { phoneKey: CHAVE_DA_MARIA, criadoEm: AGORA - 2 * DIA, utmCampaign: "pelo-telefone", utmContent: null, fbc: null, fbp: null },
  );
  comPedido(f, 1001);
  await processar(f, 1001);
  assert.equal(f.pedidos.get(1001)?.origemDetalhe, "pelo-telefone");

  const g = criarBlingFalso();
  g.cadastros.push(
    { phoneKey: CHAVE_DA_MARIA, criadoEm: AGORA - 3 * DIA, utmCampaign: "pelo-telefone", utmContent: null, fbc: null, fbp: null },
    { phoneKey: "1190000000", emailHash: EMAIL_DA_MARIA, criadoEm: AGORA - 2 * DIA, utmCampaign: "pelo-email", utmContent: null, fbc: null, fbp: null },
  );
  comPedido(g, 1001);
  await processar(g, 1001);
  assert.equal(g.pedidos.get(1001)?.origemDetalhe, "pelo-email");
});
```

A Maria do Bling falso (`src/test/bling-falso-base.ts`) tem `email: "Maria@Exemplo.com"` e celular `(62) 99999-8888`; o cadastro do chat tem outro telefone (`1190000000`) e o hash de `maria@exemplo.com`.

- [ ] **Step 2: Rodar e ver falhar.** De `apps\web`:

```powershell
npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/bling/processar-pedido.test.ts"
```

Expected: os três testes novos falham, porque o falso e a store ainda casam só pelo telefone: nos dois primeiros a origem não sai `anuncio`; no terceiro, a metade do empate passa (o do telefone já vencia) e a segunda sai `pelo-telefone` em vez de `pelo-email`. Os outros testes do arquivo passam.

- [ ] **Step 3: Dependências do Bling.** Em `apps/web/src/lib/bling/deps.ts`, três trocas:

```ts
import { ultimoCadastroDaChave } from "@/lib/stores/site-captures";
```
vira
```ts
import { ultimoCadastroDaPessoa } from "@/lib/stores/site-captures";
```

```ts
  cadastros: { ultimoDaChave: typeof ultimoCadastroDaChave };
```
vira
```ts
  cadastros: { ultimoDaPessoa: typeof ultimoCadastroDaPessoa };
```

```ts
    cadastros: { ultimoDaChave: ultimoCadastroDaChave },
```
vira
```ts
    cadastros: { ultimoDaPessoa: ultimoCadastroDaPessoa },
```

- [ ] **Step 4: Origem da venda.** Em `apps/web/src/lib/bling/processar-pedido.ts`, o import

```ts
import type { CadastroDaVenda } from "@/lib/stores/site-captures";
```
vira
```ts
import { pessoaDoContato, type CadastroDaVenda } from "@/lib/stores/site-captures";
```

e o começo de `origemDaVenda`

```ts
/** Spec §4: anúncio (cadastro com utm_campaign nos 90 dias), grupo (lead com a chave), ou sem origem. Só venda. */
async function origemDaVenda(ctx: ContextoLoja, tipo: TipoPedido, contato: ContatoGuardado | null, p: Projecao): Promise<Origem> {
  if (tipo !== "venda" || !p.saleAt) return { origem: null, detalhe: null, cadastro: null };
  const cadastro = contato?.phoneKey ? await ctx.deps.cadastros.ultimoDaChave(ctx.tenantId, contato.phoneKey, p.saleAt) : null;
```
vira
```ts
/**
 * Spec §4: anúncio (cadastro com utm_campaign nos 90 dias, da mesma pessoa: telefone ou e-mail do contato),
 * grupo (lead com a chave), ou sem origem. Só venda.
 */
async function origemDaVenda(ctx: ContextoLoja, tipo: TipoPedido, contato: ContatoGuardado | null, p: Projecao): Promise<Origem> {
  if (tipo !== "venda" || !p.saleAt) return { origem: null, detalhe: null, cadastro: null };
  const pessoa = pessoaDoContato(contato);
  const cadastro = pessoa ? await ctx.deps.cadastros.ultimoDaPessoa(ctx.tenantId, pessoa, p.saleAt) : null;
```

O resto de `origemDaVenda` fica igual. O `cadastro` devolvido é o que dá `fbc`/`fbp` ao Purchase (`processar-meta.ts`, `cadastroDoEvento` com `tipo === "venda"`).

- [ ] **Step 5: Cadastro do InitiateCheckout.** Em `apps/web/src/lib/bling/processar-meta.ts`, o import

```ts
import type { CadastroDaVenda } from "@/lib/stores/site-captures";
```
vira
```ts
import { pessoaDoContato, type CadastroDaVenda } from "@/lib/stores/site-captures";
```

e o fim de `cadastroDoEvento`

```ts
  const chave = e.contato?.phoneKey;
  return chave ? e.ctx.deps.cadastros.ultimoDaChave(e.ctx.tenantId, chave, quando) : null;
```
vira
```ts
  const pessoa = pessoaDoContato(e.contato);
  return pessoa ? e.ctx.deps.cadastros.ultimoDaPessoa(e.ctx.tenantId, pessoa, quando) : null;
```

O descadastro (`statusDoEvento`, `chave && (await e.ctx.optouts()).has(chave)`) continua pelo telefone: `optouts` não tem e-mail.

- [ ] **Step 6: Bling falso.** Em `apps/web/src/test/bling-falso-base.ts`:

```ts
export type CadastroFalso = CadastroDaVenda & { phoneKey: string; criadoEm: number };
```
vira
```ts
/** `emailHash`: o sha256 do e-mail do cadastro (o chat grava; o formulário do site não). */
export type CadastroFalso = CadastroDaVenda & { phoneKey: string; criadoEm: number; emailHash?: string };
```

Em `apps/web/src/test/bling-falso-stores.ts`, os dois imports

```ts
import type { CadastroDaVenda } from "@/lib/stores/site-captures";

import { daLoja, DIA, iso, linhaPendente, novaVersao, registrar, type Estado, type LinhaFalsa } from "./bling-falso-base";
```
viram
```ts
import type { CadastroDaVenda, PessoaDoCadastro } from "@/lib/stores/site-captures";

import { daLoja, DIA, iso, linhaPendente, novaVersao, registrar, type CadastroFalso, type Estado, type LinhaFalsa } from "./bling-falso-base";
```

e o começo de `ultimoCadastro`

```ts
/** O cadastro do site mais recente da chave até `ate`, nos 90 dias antes. */
export function ultimoCadastro(e: Estado, chave: string, ate: number): CadastroDaVenda | null {
  const achados = e.cadastros
    .filter((c) => c.phoneKey === chave && c.criadoEm <= ate && c.criadoEm >= ate - 90 * DIA)
    .sort((a, b) => b.criadoEm - a.criadoEm);
```
vira
```ts
/**
 * O cadastro mais recente da pessoa até `ate`, nos 90 dias antes: mesma chave de telefone ou
 * `emailHash` entre os e-mails dela. Empate de data fica com o do telefone (a regra da store).
 */
export function ultimoCadastro(e: Estado, pessoa: PessoaDoCadastro, ate: number): CadastroDaVenda | null {
  const peloTelefone = (c: CadastroFalso) => pessoa.phoneKey !== null && c.phoneKey === pessoa.phoneKey;
  const peloEmail = (c: CadastroFalso) => c.emailHash !== undefined && pessoa.emailHashes.includes(c.emailHash);
  const achados = e.cadastros
    .filter((c) => (peloTelefone(c) || peloEmail(c)) && c.criadoEm <= ate && c.criadoEm >= ate - 90 * DIA)
    .sort((a, b) => b.criadoEm - a.criadoEm || Number(peloTelefone(b)) - Number(peloTelefone(a)));
```

Em `apps/web/src/test/bling-falso.ts`, dentro de `funilFalso`:

```ts
      ultimoDaChave: async (t, chave, ate) => {
        daLoja(t);
        registrar(e, `cadastros.ultimoDaChave ${iso(ate.getTime())}`);
        return ultimoCadastro(e, chave, ate.getTime());
```
vira
```ts
      ultimoDaPessoa: async (t, pessoa, ate) => {
        daLoja(t);
        registrar(e, `cadastros.ultimoDaPessoa ${iso(ate.getTime())}`);
        return ultimoCadastro(e, pessoa, ate.getTime());
```

Nenhum teste confere o texto `cadastros.ultimoDaChave` do registro (conferido com `git grep` em 07/12); se o `git grep "ultimoDaChave"` do Step 7 achar algum, trocar pelo nome novo.

- [ ] **Step 7: Rodar e ver passar.** De `apps\web`:

```powershell
git grep -n "ultimoDaChave\|ultimoCadastroDaChave" -- src
npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/bling/*.test.ts" "src/lib/stores/site-captures.test.ts"
```

Expected: o `git grep` não acha nada. Testes: 0 falhas (no protótipo de 07/12, os 29 arquivos de `lib/bling` deram 337 testes, 324 passando e 13 `skipped`, os de integração; mais os 12 da store).

- [ ] **Step 8: Commit.**

```powershell
git add apps/web/src/lib/bling/deps.ts apps/web/src/lib/bling/processar-pedido.ts apps/web/src/lib/bling/processar-meta.ts apps/web/src/lib/bling/processar-pedido.test.ts apps/web/src/test/bling-falso.ts apps/web/src/test/bling-falso-base.ts apps/web/src/test/bling-falso-stores.ts
git commit -m "feat(bling): sale origin and Purchase signup match by phone or email (chat PR 11)"
```

### Task 4: Contrato da aba Anúncios e a etiqueta "casou pelo e-mail"

**Files:** Modify `apps/web/src/lib/resultados/relatorio-anuncios.ts`, `apps/web/src/lib/resultados/pessoas-do-anuncio.ts`, `apps/web/src/lib/resultados/anuncios-linhas.ts`, `apps/web/system/API_CONTRACTS.md`, `apps/web/system/NEXT.md` · Test `apps/web/src/lib/resultados/relatorio-anuncios.test.ts`, `apps/web/src/lib/resultados/pessoas-do-anuncio.test.ts`, `apps/web/src/lib/resultados/anuncios-linhas.test.ts`.

**Interfaces:**
- Consumes: o JSON das duas funções (Task 1). As rotas `GET /api/resultados/anuncios` (devolve o relatório lido por `lerRelatorioAnuncios`) e `GET /api/resultados/anuncios/pessoas` (devolve `paraAGaveta(...)`) não mudam de código: o campo novo passa porque está no schema.
- Produces: `pedidos_por_email?: number` em `LinhaRelatorio` e em `RelatorioAnuncios["total"]`; `export type CasouPor = "telefone" | "email"`; `casou_por?: CasouPor` no comprador lido e em `CompradorDaGaveta` (a gaveta sempre manda, com `telefone` quando a função antiga não mandou); `linhaDoComprador` com `casou pelo e-mail` no `detalhe`.

Os campos novos são opcionais no zod de propósito. O deploy da Vercel e o `migrate-prod` correm em paralelo no merge: campo obrigatório derrubaria a aba Anúncios enquanto a função antiga responde. Opcional também deixa como estão os testes que montam `LinhaRelatorio` e `CompradorDaGaveta` à mão (`anuncios-tela.test.ts`, `aba-anuncios.test.ts`, `por-campanha.test.ts` e outros).

- [ ] **Step 1: Testes que falham.** Em `apps/web/src/lib/resultados/relatorio-anuncios.test.ts`, antes de `test("recusa nível desconhecido em vez de desenhar linha errada"`:

```ts
test("segunda chave: pedidos_por_email vem no total e na linha; ausente (função de antes) continua valendo", () => {
  const novo = {
    ...VALIDO,
    total: { ...VALIDO.total, pedidos_por_email: 1 },
    linhas: VALIDO.linhas.map((l) => ({ ...l, pedidos_por_email: 0 })),
  };
  const r = lerRelatorioAnuncios(novo);
  assert.equal(r.total.pedidos_por_email, 1);
  assert.equal(r.linhas[0].pedidos_por_email, 0);
  assert.equal(lerRelatorioAnuncios(VALIDO).total.pedidos_por_email, undefined);
  assert.throws(
    () => lerRelatorioAnuncios({ ...novo, total: { ...novo.total, pedidos_por_email: -1 } }),
    /relatorio invalido: total\.pedidos_por_email/,
  );
});
```

Em `apps/web/src/lib/resultados/pessoas-do-anuncio.test.ts`, antes de `test("duas chaves de telefone no mesmo contato: 'Ver os N em Contatos' conta o contato uma vez"`:

```ts
test("segunda chave: casou_por chega à gaveta; ausente (função de antes) é telefone; valor desconhecido é erro", () => {
  const g = paraAGaveta(
    lerPessoasDoAnuncio({
      ...BRUTO,
      compradores: [{ ...BRUTO.compradores[0], casou_por: "telefone" }, { ...BRUTO.compradores[1], casou_por: "email" }],
    }),
  );
  assert.deepEqual(g.compradores.map((c) => c.casou_por), ["telefone", "email"]);
  assert.deepEqual(paraAGaveta(lerPessoasDoAnuncio(BRUTO)).compradores.map((c) => c.casou_por), ["telefone", "telefone"]);
  assert.throws(
    () => lerPessoasDoAnuncio({ ...BRUTO, compradores: [{ ...BRUTO.compradores[0], casou_por: "cpf" }] }),
    /pessoas invalidas: compradores\.0\.casou_por/,
  );
  // Só a palavra: nenhum hash de e-mail sai para o navegador.
  assert.doesNotMatch(JSON.stringify(g), /[0-9a-f]{64}/);
});
```

Em `apps/web/src/lib/resultados/anuncios-linhas.test.ts`, no fim do teste `comprador: nome do WhatsApp quando há; sem nome, o telefone mascarado vira o título`, depois do segundo `assert.deepEqual(...)` e antes do `});` que fecha o teste:

```ts
  // Segunda chave: a venda casou pelo e-mail do contato do Bling, não pelo telefone.
  const porTelefone = String(linhaDoComprador({ ...base, casou_por: "telefone" }).detalhe);
  assert.doesNotMatch(porTelefone, /casou pelo/);
  assert.equal(linhaDoComprador({ ...base, casou_por: "email" }).detalhe, `${porTelefone} · casou pelo e-mail`);
```

- [ ] **Step 2: Rodar e ver falhar.** De `apps\web`:

```powershell
npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/resultados/relatorio-anuncios.test.ts" "src/lib/resultados/pessoas-do-anuncio.test.ts" "src/lib/resultados/anuncios-linhas.test.ts"
```

Expected: três falhas. `pedidos_por_email` sai `undefined` (o zod de hoje descarta a chave), `casou_por` sai `undefined` na gaveta e o `detalhe` vem sem `casou pelo e-mail`.

- [ ] **Step 3: Contrato do relatório.** Em `apps/web/src/lib/resultados/relatorio-anuncios.ts`, depois de `const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);`:

```ts
/**
 * Pedidos que só casaram pelo e-mail do contato do Bling (migração
 * 20261208120000_funil_segunda_chave.sql). Opcional: o app pode ir ao ar antes do
 * `migrate-prod`, e a função antiga não manda o campo.
 */
const pedidosPorEmail = contagem.optional();
```

e, em `linhaSchema` e no `total` de `relatorioSchema`, uma linha nova logo depois de `pedidos: contagem,` (com a indentação de cada bloco):

```ts
  pedidos_por_email: pedidosPorEmail,
```

- [ ] **Step 4: Contrato da gaveta.** Em `apps/web/src/lib/resultados/pessoas-do-anuncio.ts`, depois de `const vendido = z.number();`:

```ts
/** Por qual chave a venda casou com o cadastro (segunda chave, PR 11 do chat). */
const casouPor = z.enum(["telefone", "email"]);
export type CasouPor = z.infer<typeof casouPor>;
```

Em `compradorSchema`, depois de `vendido,`:

```ts
  /** Ausente na função de antes da migração 20261208120000 (o app pode chegar antes do `migrate-prod`). */
  casou_por: casouPor.optional(),
```

Em `CompradorDaGaveta`, depois de `em_contatos: boolean;`:

```ts
  /** `email`: nenhum pedido dela por este anúncio casou pelo telefone. Ausente = telefone. */
  casou_por?: CasouPor;
```

Em `paraAGaveta`, depois de `em_contatos: c.lead_id !== null,`:

```ts
      casou_por: c.casou_por ?? "telefone",
```

- [ ] **Step 5: Etiqueta.** Em `apps/web/src/lib/resultados/anuncios-linhas.ts`, em `linhaDoComprador`:

```ts
    detalhe: [nome ? c.telefone : null, c.grupo, c.em_contatos ? null : "não está em Contatos"]
```
vira
```ts
    detalhe: [
      nome ? c.telefone : null,
      c.grupo,
      c.em_contatos ? null : "não está em Contatos",
      c.casou_por === "email" ? "casou pelo e-mail" : null,
    ]
```

A gaveta (`components/painel/resultados/anuncios/gaveta-do-anuncio.tsx`) já desenha `l.detalhe` na linha do comprador: nenhuma mudança de JSX. Comprador que só casou pelo e-mail e comprou sem telefone no pedido aparece com o título `•••` (`telefoneMascarado(null)`), como hoje aparece quem não tem número de 10 ou 11 dígitos.

- [ ] **Step 6: Rodar e ver passar.** O comando do Step 2. Expected: 0 falhas. Depois, os testes das duas rotas e da tela, que montam esses tipos:

```powershell
npx tsx --import ./src/test/server-only-shim.mjs --test "src/app/api/resultados/anuncios/route.test.ts" "src/app/api/resultados/anuncios/pessoas/route.test.ts" "src/components/painel/resultados/anuncios/*.test.ts" "src/lib/resultados/anuncios-tela.test.ts"
```

Expected: 0 falhas.

- [ ] **Step 7: Contrato e handoff.** No fim de `apps/web/system/API_CONTRACTS.md`, com uma linha em branco antes:

```md
## Aba Anúncios: segunda chave do pedido (chat do site, PR 11) — 08/12/2026

O pedido do Bling casa com o cadastro pelo telefone ou pelo e-mail em hash do contato do Bling
(`attribution_report` e `attribution_people`, migração `20261208120000_funil_segunda_chave.sql`). Campos novos,
opcionais no zod (somem enquanto a função antiga responde):

- `GET /api/resultados/anuncios` → `relatorio.total.pedidos_por_email` e `relatorio.linhas[].pedidos_por_email`:
  quantos dos `pedidos` só casaram pelo e-mail. Contam também em `pedidos`, `compradores` e `vendido`.
- `GET /api/resultados/anuncios/pessoas` (sem `lista`) → `compradores[].casou_por`: `"telefone"` | `"email"`
  (`email` quando nenhum pedido da pessoa por aquele anúncio casou pelo telefone). Nenhum hash nem e-mail sai.
```

Em `apps/web/system/NEXT.md`, logo antes da linha `## ✅ Feito`, com uma linha em branco depois:

```md
## HANDOFF → Frontend+UI: venda que casou pelo e-mail (PR 11 do chat do site)

Banco/API entregou o casamento do pedido com o cadastro também pelo e-mail (hash do chat contra o `em` do
contato do Bling). Na tela só entrou a etiqueta `casou pelo e-mail` na linha do comprador da gaveta. O total
`pedidos_por_email` (aba e linhas) já vem na resposta e ninguém mostra: se o Igor quiser uma linha "N vendas
casaram pelo e-mail" no funil, é só ler o campo. A tela de integração do site (`situacao-do-cadastro.ts`,
"Comprou") continua só pelo telefone.
```

- [ ] **Step 8: Commit.**

```powershell
git add apps/web/src/lib/resultados/relatorio-anuncios.ts apps/web/src/lib/resultados/pessoas-do-anuncio.ts apps/web/src/lib/resultados/anuncios-linhas.ts apps/web/src/lib/resultados/relatorio-anuncios.test.ts apps/web/src/lib/resultados/pessoas-do-anuncio.test.ts apps/web/src/lib/resultados/anuncios-linhas.test.ts apps/web/system/API_CONTRACTS.md apps/web/system/NEXT.md
git commit -m "feat(ads): show sales matched by email in the ads tab contract (chat PR 11)"
```

### Task 5: Gate, PR, revisão de segurança, merge e card

**Files:** nenhum novo. `deploy/supabase/schema-baseline.json` **não** muda (ver "Constantes").

**Interfaces:**
- Consumes: os jobs `migrate-dev`, `drift`, `advisors` e `migrate-prod` de `.github/workflows/verify.yml`; o card `chat-do-site` (prod).
- Produces: a migração em `main`, aplicada nos dois bancos; o `blocker` do card reescrito.

- [ ] **Step 1: Testes de repositório que leem a migração.** Da raiz do worktree:

```powershell
Push-Location apps/web
npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/supabase/privilegio-definer.test.ts"
Pop-Location
npx tsx --test infra/scripts/apply-migrations.test.ts
```

Expected: os dois sem falha. O primeiro cobra `revoke all on function … from public, anon, authenticated` nas duas funções recriadas; o segundo, que a linha nova do `apply-order` é válida e o arquivo existe.

- [ ] **Step 2: Verificação do índice.** Da raiz do worktree:

```powershell
npm --workspace apps/web test
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.e2e.json
npm --workspace apps/web run lint
powershell -ExecutionPolicy Bypass -File infra/scripts/verify-local.ps1
```

Expected: tudo verde. O `tsc` é a prova de que nenhum uso de `ultimoDaChave`/`ultimoCadastroDaChave` sobrou e de que os testes que montam `LinhaRelatorio` e `CompradorDaGaveta` à mão continuam compilando. `chat:check` só existe do PR 4 em diante: se o PR 4 já estiver em `main`, rodar também `npm --workspace apps/web run chat:check` (este PR não mexe no widget).

- [ ] **Step 3: Push e PR.** Só com a Task 1 verde no dry-run.

```powershell
git push -u origin feat/chat-pr11-segunda-chave
$corpo = @'
## O que é

PR 11 da fase 1 do Chat do site: o e-mail como segunda chave do pedido.

- `attribution_report` e `attribution_people` recriadas, mesma assinatura: o pedido casa com o último cadastro da pessoa por telefone OU pelo e-mail em hash (`site_captures.email_hash` contra `bling_contacts.meta_hashes->'em'` do contato do pedido, sempre com a loja). Empate de data fica com o telefone; um pedido credita um cadastro só.
- JSON novo: `pedidos_por_email` (total e linhas) e `compradores[].casou_por`.
- Índice parcial `site_captures (tenant_id, email_hash) where email_hash is not null`.
- `ultimoCadastroDaPessoa` troca `ultimoCadastroDaChave` na origem da venda do Bling e no cadastro do InitiateCheckout/Purchase.
- Gaveta "Ver quem": etiqueta `casou pelo e-mail`.

Sem e-mail (nenhum cadastro tem `email_hash` antes do chat ir ao ar) os números são os de hoje: o bloco 2 da conferência prova.
A baseline não muda (assinatura, retorno, security definer e volatilidade iguais).

Spec: `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md`
Plano: `docs/superpowers/plans/2026-12-06-chat-do-site-pr11-segunda-chave.md`

## Como foi testado

- Dry-run em dev: `begin` + migração duas vezes + `infra/tests/funil-segunda-chave-check.sql`, desfeito no `rollback`.
- `site-captures.test.ts`, `processar-pedido.test.ts` (venda pelo e-mail, empate), testes do contrato da aba Anúncios, espelho da regra.

## Depois do merge

- [ ] Conferência em dev com o arquivo, depois do `migrate-dev`
- [ ] Revisão de segurança
- [ ] Conferência em prod, depois do `migrate-prod`
- [ ] `advisors` verde em `main`
'@
gh pr create --base main --title "feat(funnel): match orders by phone or email hash (chat PR 11)" --body $corpo
```

Anotar o número do PR (`<N>` nos passos seguintes).

- [ ] **Step 4: Conferência em dev com o arquivo.** Esperar o `migrate-dev` ficar verde (`gh pr checks <N> --watch`). Depois, de `apps\web`:

```powershell
supabase db query --linked -o json -f ..\..\infra\tests\funil-segunda-chave-check.sql
```

Expected: sem erro; última linha `ok` = `true`. A consulta de leitura do "Antes de começar" agora devolve `indice_ainda_nao_existe` e `relatorio_antigo` em `false`. Se a conferência falhar aqui, o conserto é uma migração nova (carimbo novo, linha nova no `apply-order`), nunca editar a que já foi aplicada.

- [ ] **Step 5: Drift.** `gh pr checks <N>`: o `drift` tem de estar verde **sem** mexer na baseline. Vermelho com `f|attribution_report` ou `f|attribution_people`: alguém mudou retorno, `security definer` ou volatilidade na Task 1, o que este plano não faz; voltar à Task 1. Vermelho com outra chave: outro PR com migração entrou em `main`; `gh pr update-branch <N>` e ver de novo.

- [ ] **Step 6: Revisão de segurança.** Agente `Security Engineer` sobre `git diff origin/main...HEAD`. Pontos para ele olhar: `tenant_id = p_tenant` nas junções com `bling_orders` e `bling_contacts` das duas funções; comparação do hash por igualdade inteira; `security definer` com `search_path` vazio e nomes qualificados; o `revoke`/`grant` das duas funções; os filtros `.eq("tenant_id", …)`, `.eq("phone_key", …)` e `.in("email_hash", …)` da store, com o regex e o teto antes do `.in`; que nenhuma resposta de rota leva hash ou e-mail (só `casou_por`). Achado que pede mudança de SQL depois do push vira migração nova.

- [ ] **Step 7: Merge.** CI verde (`gh pr checks <N>`), depois:

```powershell
gh pr merge <N> --squash --delete-branch
git worktree remove .claude/worktrees/chat-pr11-segunda-chave
```

O `migrate-prod` aplica em prod no push em `main`.

- [ ] **Step 8: Prod.** Esperar `migrate-prod` e `advisors` verdes no run de `main` (`gh run list --branch main --limit 3`). A conferência em prod é do Igor (ou com o ok dele), de `apps\web`:

```powershell
supabase link --project-ref nidoatbxaylrkcgbszns --yes
supabase db query --linked -o json -f ..\..\infra\tests\funil-segunda-chave-check.sql
supabase link --project-ref wfjuwogxaupyadwhvoxy --yes
```

Expected: sem erro; `ok` = `true`.

- [ ] **Step 9: Card.** Este PR não muda o status do `chat-do-site`. Em prod, ler o `blocker` atual e reescrever com o PR 11 dentro, sem apagar o que os outros PRs escreveram:

```sql
select status, blocker from public.board_features where key = 'chat-do-site';

update public.board_features
   set blocker = concat_ws(' ', nullif(btrim(blocker), ''),
                           'PR 11 (e-mail como segunda chave do pedido) em main, nos dois bancos.')
 where key = 'chat-do-site';
```

Se o classificador recusar a escrita em prod, vai para a lista do Igor no fim.

- [ ] **Step 10: Encerrar.** Reportar "PRs que deixei abertos: nenhum", ou o número e o motivo. Listar para o Igor o que o classificador recusou (card, conferência em prod). Sugerir o registro da decisão:

```powershell
rag insert "decisão: no funil de anúncios o pedido casa com o último cadastro da pessoa por phone_key OU pelo email_hash do cadastro contido em bling_contacts.meta_hashes->'em' do contato do pedido (com tenant_id em bling_orders e bling_contacts). Empate de data fica com o telefone; um pedido credita um cadastro só. Vale em attribution_report, attribution_people e ultimoCadastroDaPessoa (origem da venda do Bling e fbc/fbp do Purchase). Entrada em grupo e descadastro continuam só por telefone." --source decisao-2026-12-08
```

**Se o PR for abandonado depois do push:** dev fica com o índice e as funções novas, prod com as antigas (CLAUDE.md). Não fechar e esquecer: abrir outro PR com a reversão. A migração de reversão (carimbo novo, linha nova no `apply-order`) é o `drop` do índice seguido do texto inteiro das duas migrações antigas, que são `create or replace` e reaplicam sem erro. Da raiz de um worktree novo a partir de `origin/main`:

```powershell
$m = "apps/web/supabase/migrations"
$rev = "-- Reversão do PR 11 do Chat do site (20261208120000_funil_segunda_chave.sql). Só se o PR for abandonado.`n" +
       "drop index if exists public.site_captures_tenant_email_idx;`n`n" +
       [System.IO.File]::ReadAllText("$m/20261010130100_funil_anuncios_relatorio.sql") + "`n" +
       [System.IO.File]::ReadAllText("$m/20261011120000_funil_anuncios_pessoas.sql")
[System.IO.File]::WriteAllText("$m/<AAAAMMDDHHMMSS>_funil_segunda_chave_reversao.sql", $rev, (New-Object System.Text.UTF8Encoding $false))
```

O PR de reversão leva só esse arquivo e a linha nova do `apply-order`: o código de `main` nunca teve as mudanças das Tasks 1 a 4 (o PR não foi mergeado), então teste, store e Bling já estão como antes. A baseline não muda. Depois do `migrate-dev` dele, a conferência deste plano tem de falhar no bloco 1 (`índice … ausente`).

## Interface com os outros PRs

**Este PR entrega**

- `public.attribution_report(p_tenant uuid, p_de date, p_ate date) returns jsonb`, mesma assinatura, com `total.pedidos_por_email` e `linhas[].pedidos_por_email`.
- `public.attribution_people(p_tenant uuid, p_de date, p_ate date, p_campanha text, p_conjunto text, p_anuncio text) returns jsonb`, mesma assinatura, com `compradores[].casou_por` (`telefone` | `email`).
- Índice `site_captures_tenant_email_idx`.
- `lib/stores/site-captures.ts`: `PessoaDoCadastro`, `TETO_DE_EMAILS`, `pessoaDoContato`, `ultimoCadastroDaPessoa`. `ultimoCadastroDaChave` deixa de existir.
- `DepsBling["cadastros"].ultimoDaPessoa` (era `ultimoDaChave`); no Bling falso, `CadastroFalso.emailHash?` e `ultimoCadastro(e, pessoa, ate)`.
- `lib/resultados/pessoas-do-anuncio.ts`: `CasouPor`; `CompradorDaGaveta.casou_por?`. `lib/resultados/relatorio-anuncios.ts`: `pedidos_por_email?` em `LinhaRelatorio` e no total.

**Consome**

- **PR 1:** `site_captures.email_hash` (`text`, CHECK de 64 hex minúsculos, nulo quando a pessoa pulou o e-mail ou o cadastro veio do formulário do site). Este PR só lê a coluna.
- **PR 3:** nada de código. Quem grava `email_hash` é o `concluir` (`sha256Hex` do e-mail já aparado e em minúsculas). Se o PR 3 normalizar diferente de `emailsNormalizados` (`lib/meta/dados-do-cliente.ts`), o casamento por e-mail não acontece e nada dá erro: a revisão do PR 3 confere.

**Para quem vier depois**

- **PR 10 (prova):** a prova do chat pode incluir um pedido com outro telefone e o mesmo e-mail e ver a venda creditada com `casou pelo e-mail` na gaveta.
- **PR 16 (`chat_report`) e PR 18 (fonte na aba Anúncios):** a regra de crédito do pedido é a de `pedido_candidato` + `pedido_credito` desta migração; quem recriar `attribution_report`/`attribution_people` parte desta definição, e o teste "espelho da regra" passa a ler a migração nova (trocar `MIGRACAO_DA_REGRA`).
- **Qualquer PR que crie outra função de crédito do pedido:** copiar os CTEs de `cadastros` a `pedido_credito` daqui.

### Desvios do índice

1. **A baseline não muda.** O índice diz que este é "o segundo PR com migração e baseline", e o briefing cita `f|attribution_report` e `f|attribution_people`. A assinatura do drift guarda de função só retorno, `security definer` e volatilidade, e índice nenhum; com a mesma assinatura e `returns jsonb`, `security definer`, `stable`, as duas chaves ficam em `e0a7baae3ff3514f0ccc15b9858746c7`. A Task 5 confere o `drift` verde sem tocar o arquivo.
2. **`sem_compra` de `attribution_people` também olha o e-mail.** O índice diz que "o resto não muda". Quem entrou no grupo pelo anúncio e depois comprou com outro telefone, casando pelo e-mail com um cadastro da mesma chave, sai da lista de remarketing "Entraram e ainda não compraram": a lista existe para não ter quem já comprou. Sem `email_hash` a cláusula nova nunca é verdadeira (o bloco 2 e o protótipo mostram o mesmo resultado de antes). Entrada em grupo, `ja_membro`, a janela de 7 dias e o descadastro não mudam.
3. **Nomes a mais, que não renomeiam nada do contrato:** `PessoaDoCadastro`, `TETO_DE_EMAILS`, `pessoaDoContato`, `CasouPor`, `cadastros.ultimoDaPessoa` em `DepsBling`, o CTE `pedido_candidato`, a coluna `emails` de `pedidos`, os campos `pedidos_por_email` e `casou_por`, o índice `site_captures_tenant_email_idx` e a conferência `infra/tests/funil-segunda-chave-check.sql`.
4. **Pessoa sem telefone no pedido.** Em `vendas`, a chave da pessoa vira `coalesce(chave do pedido, chave do cadastro)`. O índice não fala disso; sem isso, a venda casada só pelo e-mail com pedido sem telefone some de `compradores` e de `count(distinct chave)`.
5. **A tela de integração do site fica igual.** `lib/integracoes/situacao-do-cadastro.ts` aplica a mesma regra em TypeScript ("Comprou" nos últimos cadastros) e continua só pelo telefone. O índice lista três lugares (as duas funções e a origem da venda do Bling); este é um quarto, e fica para o Igor decidir (abaixo).

### Decisões para conferir (Igor)

1. **Tela de integração do site.** A situação "Comprou" dos últimos cadastros (`situacao-do-cadastro.ts`) continua só pelo telefone. Levar o e-mail para lá pede ler `bling_orders`/`bling_contacts` naquela rota. Vale um PR à parte?
2. **Linha no funil.** Só a gaveta mostra "casou pelo e-mail". O total `pedidos_por_email` já vem na resposta: quer uma linha "N vendas casaram pelo e-mail" na aba?
3. **Lista de remarketing** (Desvio 2): tirar da lista "sem compra" quem comprou com outro telefone e o mesmo e-mail. Se preferir a lista como era, é apagar a terceira cláusula `not exists` de `sem_compra`.

/**
 * Apaga do Storage (bucket `uploads`) as midias de disparo que ja foram postadas
 * e nao vao ser usadas de novo — e as linhas de `uploads` correspondentes, para a
 * cota de upload do plano da loja voltar junto.
 *
 * Por que existe: em 12/2026 o projeto de prod caiu para o plano Free do Supabase
 * (1 GB de Storage) com ~840 MB ocupados, quase tudo video de disparo ja enviado.
 * O app nao tem rota de apagar midia, e `storage.objects` recusa DELETE por SQL
 * (trigger `protect_objects_delete`) — tem que ir pela Storage API.
 *
 * Criterio (todos juntos), conservador de proposito:
 *  - kind `media` (LP e logo de landing page nunca entram);
 *  - arquivo com mais de 14 dias;
 *  - usado em pelo menos um disparo da propria loja, e TODOS os disparos que usam
 *    a midia estao `sent`/`failed`, o ultimo ha mais de 14 dias;
 *  - nenhum agendamento vivo (pending/running ou recorrente) apontando para ela;
 *  - nenhum modelo da Biblioteca com ela: o modelo existe para ser postado de
 *    novo (em 07/12/2026 esta condicao faltava, e a limpeza levou o arquivo de
 *    modelos em uso; os posts feitos com eles falharam semanas depois);
 *  - nenhuma referencia em group_bulk_jobs, landing_pages, grow_template de
 *    campaign_groups ou engine_commands abertos.
 *
 * Seguranca:
 *  - Sem `--executar` so lista (contagem e tamanho por loja, sem id nenhum: o log
 *    do Actions e publico).
 *  - Com `--executar` exige `--esperado N` igual ao numero de candidatos achados
 *    agora — se algo mudou entre a conferencia e a execucao, recusa.
 *  - So apaga caminho no formato exato de midia (`<tenant>/media/<uuid>.<ext>`) e
 *    so apaga linha de `uploads` cujo arquivo a Storage API confirmou que apagou,
 *    sempre filtrando por tenant_id.
 */

import { promises as fs } from "node:fs";
import { pathToFileURL } from "node:url";

import { clienteManagementApi, mensagemDeErro, sqlLiteral } from "./apply-migrations.ts";
import { lerProjetos } from "./check-advisors.ts";

type Consulta = (sql: string) => Promise<Array<Record<string, unknown>>>;

export type Candidata = { name: string; uploadId: string; tenantId: string; tamanho: number };

/** Mesmo formato que `decodeMediaId` em apps/web/src/lib/media-store.ts aceita. */
const CAMINHO_MIDIA = /^([0-9a-f-]{36})\/media\/[0-9a-f-]+\.[a-z0-9]{2,5}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const DIAS_MINIMOS = 14;

export const SQL_CANDIDATAS = `
with o as (
  select o.name, u.id as upload_id, u.tenant_id, coalesce((o.metadata->>'size')::bigint, u.size, 0) as tamanho,
    rtrim(translate(replace(encode(convert_to(o.name, 'utf8'), 'base64'), E'\\n', ''), '+/', '-_'), '=') as mid,
    split_part(o.name, '/', 3) as arquivo
  from storage.objects o
  join public.uploads u on u.metadata->>'storage_path' = o.name and u.tenant_id::text = split_part(o.name, '/', 1)
  where o.bucket_id = 'uploads' and u.kind::text = 'media' and o.created_at < now() - interval '${DIAS_MINIMOS} days'
)
select o.name, o.upload_id, o.tenant_id, o.tamanho
from o
where exists (select 1 from public.broadcasts b where b.media_id = o.mid and b.tenant_id = o.tenant_id)
  and not exists (select 1 from public.broadcasts b where b.media_id = o.mid and b.status::text not in ('sent', 'failed'))
  and (select max(coalesce(b.dispatched_at, b.updated_at)) from public.broadcasts b where b.media_id = o.mid)
      < now() - interval '${DIAS_MINIMOS} days'
  and not exists (select 1 from public.schedules s join public.broadcasts b on b.id = s.broadcast_id
                  where b.media_id = o.mid and (s.status::text in ('pending', 'running') or s.recurrence::text <> 'none'))
  and not exists (select 1 from public.templates t where t.media_id = o.mid)
  and not exists (select 1 from public.group_bulk_jobs g where g.media_id = o.mid)
  and not exists (select 1 from public.landing_pages l
                  where strpos(l.content::text, o.mid) > 0 or strpos(l.content::text, o.arquivo) > 0)
  and not exists (select 1 from public.campaign_groups c where strpos(c.grow_template::text, o.mid) > 0)
  and not exists (select 1 from public.engine_commands e where e.status::text in ('queued', 'processing')
                  and (strpos(e.payload::text, o.mid) > 0 or strpos(e.payload::text, o.arquivo) > 0))
order by o.name;
`;

/** Converte as linhas do banco e recusa qualquer coisa fora do formato de midia. */
export function lerCandidatas(linhas: Array<Record<string, unknown>>): Candidata[] {
  return linhas.map((l) => {
    const name = String(l.name);
    const uploadId = String(l.upload_id);
    const tenantId = String(l.tenant_id);
    const tamanho = Number(l.tamanho);
    const m = CAMINHO_MIDIA.exec(name);
    if (!m || m[1] !== tenantId || !UUID.test(tenantId) || !UUID.test(uploadId) || !Number.isFinite(tamanho)) {
      throw new Error("Candidata fora do formato esperado de midia: recuso seguir.");
    }
    return { name, uploadId, tenantId, tamanho };
  });
}

export function emLotes<T>(itens: T[], tamanho: number): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho));
  return lotes;
}

export function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Resumo sem identificador nenhum: o log do Actions e publico. */
export function resumir(cands: Candidata[]): string[] {
  const porLoja = new Map<string, { n: number; bytes: number }>();
  for (const c of cands) {
    const atual = porLoja.get(c.tenantId) ?? { n: 0, bytes: 0 };
    porLoja.set(c.tenantId, { n: atual.n + 1, bytes: atual.bytes + c.tamanho });
  }
  const linhas = [...porLoja.values()]
    .sort((a, b) => b.bytes - a.bytes)
    .map((v, i) => `- loja ${i + 1}: ${v.n} arquivo(s), ${mb(v.bytes)}`);
  const total = cands.reduce((s, c) => s + c.tamanho, 0);
  return [...linhas, `- total: ${cands.length} arquivo(s), ${mb(total)}`];
}

/** DELETE das linhas de `uploads` de UMA loja — sempre com tenant_id. */
export function sqlApagarUploads(tenantId: string, cands: Candidata[]): string {
  if (!UUID.test(tenantId)) throw new Error("tenant_id invalido");
  const daLoja = cands.filter((c) => c.tenantId === tenantId);
  if (daLoja.length === 0) throw new Error("nenhuma candidata desta loja");
  const ids = daLoja.map((c) => `${sqlLiteral(c.uploadId)}::uuid`).join(", ");
  const caminhos = daLoja.map((c) => sqlLiteral(c.name)).join(", ");
  return (
    `delete from public.uploads where tenant_id = ${sqlLiteral(tenantId)}::uuid ` +
    `and kind::text = 'media' and id in (${ids}) and metadata->>'storage_path' in (${caminhos});`
  );
}

/** Prefere a service_role legada (JWT); senao a chave secreta nova. */
export function escolherChave(chaves: Array<Record<string, unknown>>): string {
  const legada = chaves.find((k) => k.name === "service_role" && typeof k.api_key === "string");
  const secreta = chaves.find((k) => k.type === "secret" && typeof k.api_key === "string");
  const chave = (legada ?? secreta)?.api_key;
  if (typeof chave !== "string" || chave.length < 20) {
    throw new Error("Management API nao devolveu chave service_role/secret do projeto.");
  }
  return chave;
}

export async function buscarChave(ref: string, token: string): Promise<string> {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys?reveal=true`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const corpo = await r.text();
  if (!r.ok) throw new Error(`api-keys respondeu ${r.status}: ${mensagemDeErro(corpo)}`);
  return escolherChave(JSON.parse(corpo) as Array<Record<string, unknown>>);
}

type ApagarStorage = (caminhos: string[]) => Promise<string[]>;

function clienteStorage(ref: string, chave: string): ApagarStorage {
  return async (caminhos) => {
    const r = await fetch(`https://${ref}.supabase.co/storage/v1/object/uploads`, {
      method: "DELETE",
      headers: { apikey: chave, Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: caminhos }),
    });
    const corpo = await r.text();
    if (!r.ok) throw new Error(`Storage DELETE respondeu ${r.status}: ${mensagemDeErro(corpo)}`);
    const apagados = JSON.parse(corpo) as Array<{ name?: unknown }>;
    return apagados.map((a) => String(a.name));
  };
}

export type Execucao = {
  consultar: Consulta;
  apagarStorage: ApagarStorage;
  cands: Candidata[];
  log: (linha: string) => void;
};

/** Apaga no Storage em lotes e depois as linhas de `uploads` do que de fato saiu. */
export async function executar(e: Execucao): Promise<Candidata[]> {
  const pedidos = new Set(e.cands.map((c) => c.name));
  const apagados = new Set<string>();
  for (const lote of emLotes(e.cands, 50)) {
    for (const nome of await e.apagarStorage(lote.map((c) => c.name))) {
      if (pedidos.has(nome)) apagados.add(nome);
    }
  }
  const saiu = e.cands.filter((c) => apagados.has(c.name));
  for (const tenantId of new Set(saiu.map((c) => c.tenantId))) {
    await e.consultar(sqlApagarUploads(tenantId, saiu));
  }
  e.log(`Storage confirmou ${saiu.length} de ${e.cands.length} arquivo(s) apagados (${mb(saiu.reduce((s, c) => s + c.tamanho, 0))}).`);
  return saiu;
}

function argumento(nome: string): string | undefined {
  const i = process.argv.indexOf(nome);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function principal(): Promise<number> {
  const alvo = argumento("--alvo");
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const ref = lerProjetos(process.env.ADVISOR_PROJECT_REFS).find((p) => p.rotulo === alvo)?.ref;
  if (!alvo || !token || !ref) {
    console.error(
      "Uso: limpar-midias-postadas.ts --alvo <dev|prod> [--executar --esperado N]\n" +
        "Precisa de SUPABASE_ACCESS_TOKEN e de ADVISOR_PROJECT_REFS com o rotulo do alvo.",
    );
    return 1;
  }

  const consultar = clienteManagementApi(ref, token);
  const cands = lerCandidatas(await consultar(SQL_CANDIDATAS));
  const resumo = [`### Midias ja postadas (mais de ${DIAS_MINIMOS} dias, fora de uso) em ${alvo}`, ...resumir(cands)];
  console.log(resumo.join("\n"));

  const linhasSumario = [...resumo];
  if (!process.argv.includes("--executar")) {
    linhasSumario.push("", `Simulacao: nada apagado. Para apagar, rodar de novo com executar=true e esperado=${cands.length}.`);
  } else {
    const esperado = Number(argumento("--esperado"));
    if (!Number.isInteger(esperado) || esperado !== cands.length) {
      console.error(`--esperado (${argumento("--esperado")}) diferente das ${cands.length} candidatas de agora: recuso apagar.`);
      return 1;
    }
    if (cands.length > 0) {
      const chave = await buscarChave(ref, token);
      console.log(`::add-mask::${chave}`);
      const saiu = await executar({ consultar, apagarStorage: clienteStorage(ref, chave), cands, log: console.log });
      linhasSumario.push("", `Apagados: ${saiu.length} de ${cands.length} (${mb(saiu.reduce((s, c) => s + c.tamanho, 0))}).`);
      if (saiu.length !== cands.length) {
        console.error("Nem todos os arquivos sairam do Storage; as linhas de uploads deles ficaram. Rodar de novo.");
        return 1;
      }
    }
  }

  const arquivoResumo = process.env.GITHUB_STEP_SUMMARY;
  if (arquivoResumo) await fs.appendFile(arquivoResumo, `${linhasSumario.join("\n")}\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().then(
    (codigo) => process.exit(codigo),
    (erro: unknown) => {
      console.error(erro instanceof Error ? erro.message : erro);
      process.exit(1);
    },
  );
}

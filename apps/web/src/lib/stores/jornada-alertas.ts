import "server-only";

import {
  avaliarEtiqueta, avaliarVendas, avisoDaFonte, HREF_DA_FONTE, SEM_SINAL_MS, type Avaliacao, type FonteComAviso,
} from "@/lib/jornada/fonte-parada";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Os avisos de fonte parada no sino, chamados só para loja com a Jornada ligada. Service-role passa por cima do RLS: o
 * `tenant_id` de cada consulta é a proteção real. O aviso aberto é a própria linha de `notifications`, reconhecida pelo
 * `href`: existe = já foi dito (lido ou não); a fonte voltou = a linha sai, e uma queda nova avisa de novo.
 */

const DIA = 86_400_000;
/** Até onde se procura a última visita. Queda mais velha que isso mantém o aviso como está. */
const HISTORICO_MS = 9 * DIA;
const PERIODO_DA_VENDA_MS = 30 * DIA;
const TIPO = "warning";

type Resposta<T> = { data: T[] | null; error: { code?: string } | null };

async function linhas<T>(consulta: PromiseLike<unknown>): Promise<T[]> {
  const { data, error } = (await consulta) as Resposta<T>;
  if (error) throw new Error(error.code || "sem código");
  return data ?? [];
}

const em = (ms: number) => new Date(ms).toISOString();

/** Visitas da etiqueta no site da loja, pelo índice `(tenant_id, started_at desc)`. */
const visitas = (tenantId: string) =>
  getSupabaseAdmin()
    .from("journey_visits")
    .select("last_at")
    .eq("tenant_id", tenantId)
    .eq("surface", "site")
    .eq("origin", "etiqueta");

const houveVisita = async (tenantId: string, depois: number, ate: number) =>
  (await linhas(visitas(tenantId).gt("started_at", em(depois)).lte("started_at", em(ate)).limit(1))).length > 0;

async function etiqueta(tenantId: string, agora: Date): Promise<Avaliacao> {
  const [mais] = await linhas<{ last_at: string }>(
    visitas(tenantId).gte("started_at", em(agora.getTime() - HISTORICO_MS)).order("started_at", { ascending: false }).limit(1),
  );
  const ultima = mais?.last_at ?? null;
  const quieta = !!ultima && agora.getTime() - Date.parse(ultima) >= SEM_SINAL_MS;
  if (!quieta) return avaliarEtiqueta({ ultima, diasComVisita: [], mesmoDia: false }, agora);
  const fim = Date.parse(ultima);
  const [mesmoDia, ...diasComVisita] = await Promise.all([
    houveVisita(tenantId, agora.getTime() - 8 * DIA, agora.getTime() - 7 * DIA),
    ...Array.from({ length: 7 }, (_, i) => houveVisita(tenantId, fim - (i + 1) * DIA, fim - i * DIA)),
  ]);
  return avaliarEtiqueta({ ultima, diasComVisita, mesmoDia }, agora);
}

async function vendas(tenantId: string, fonte: "bling" | "yampi", agora: Date): Promise<Avaliacao> {
  const banco = getSupabaseAdmin();
  const [conexao] = await linhas<{ status: string }>(
    banco.from(`${fonte}_connections`).select("status").eq("tenant_id", tenantId).limit(1),
  );
  if (!conexao) return avaliarVendas({ conexao: null, lidoEm: null, temVenda: false }, agora);
  const [tarefa] = await linhas<{ last_ok_at: string | null }>(
    banco.from("journey_sources").select("last_ok_at").eq("tenant_id", tenantId).eq("source", fonte).limit(1),
  );
  const fatos = { conexao: conexao.status, lidoEm: tarefa?.last_ok_at ?? null, temVenda: false };
  if (fatos.lidoEm && agora.getTime() - Date.parse(fatos.lidoEm) >= SEM_SINAL_MS) {
    const venda = await linhas(
      banco
        .from("journey_sales")
        .select("sold_at")
        .eq("tenant_id", tenantId)
        .gte("sold_at", em(Date.parse(fatos.lidoEm) - PERIODO_DA_VENDA_MS))
        .not(`${fonte}_order_id`, "is", null)
        .limit(1),
    );
    fatos.temVenda = venda.length > 0;
  }
  return avaliarVendas(fatos, agora);
}

/** Cria os avisos novos e tira os que se resolveram. Devolve quantos criou. Uma fonte que falha não leva as outras. */
export async function avisarFontesParadas(tenantId: string, agora: Date = new Date()): Promise<number> {
  const banco = getSupabaseAdmin();
  const log = (fonte: string, e: unknown) => console.error(`[jornada/alertas] ${fonte} loja ${tenantId}: ${(e as Error).message}`);
  let abertos: Set<string>;
  try {
    const lidos = await linhas<{ href: string }>(
      banco.from("notifications").select("href").eq("tenant_id", tenantId).eq("type", TIPO).in("href", Object.values(HREF_DA_FONTE)),
    );
    abertos = new Set(lidos.map((n) => n.href));
  } catch (e) {
    log("avisos", e);
    return 0;
  }

  const criados = await Promise.all(
    (["site", "bling", "yampi"] as FonteComAviso[]).map(async (fonte) => {
      try {
        const a = fonte === "site" ? await etiqueta(tenantId, agora) : await vendas(tenantId, fonte, agora);
        const href = HREF_DA_FONTE[fonte];
        if (a.estado === "parou" && !abertos.has(href)) {
          const { error } = await banco
            .from("notifications")
            .insert({ tenant_id: tenantId, type: TIPO, ...avisoDaFonte(fonte, a.desde) });
          if (error) throw new Error(error.code || "sem código");
          return 1;
        }
        if (a.estado === "voltou" && abertos.has(href)) {
          const { error } = await banco.from("notifications").delete().eq("tenant_id", tenantId).eq("type", TIPO).eq("href", href);
          if (error) throw new Error(error.code || "sem código");
        }
      } catch (e) {
        log(fonte, e);
      }
      return 0;
    }),
  );
  return criados.reduce<number>((s, n) => s + n, 0);
}

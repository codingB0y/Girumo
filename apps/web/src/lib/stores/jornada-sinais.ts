import "server-only";

import type { FatosDasFontes, Lido } from "@/lib/jornada/fontes";
import type { Superficie } from "@/lib/jornada/tipos";
import { lerBusca } from "@/lib/stores/jornada-busca";
import { contasDeAnuncio } from "@/lib/stores/jornada-gasto";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Os fatos de cada fonte da Jornada, para `situacaoDasFontes`. Service-role passa por cima do RLS: o `tenant_id` é a
 * proteção real. Cada leitura é isolada: a que falha vira `"falhou"` e o resto da tela continua.
 */

/** Visitas lidas por vez. Filtrar por superfície, sem índice dela, varreria a tabela da loja inteira. */
export const AMOSTRA_DE_VISITAS = 1000;
const MAX_CHATS = 10;

type Linhas<T> = { data: T[] | null; error: { code?: string } | null };

async function linhas<T>(consulta: PromiseLike<unknown>): Promise<T[]> {
  const { data, error } = (await consulta) as Linhas<T>;
  if (error) throw new Error(error.code || "sem código");
  return data ?? [];
}

async function isolada<T>(fonte: string, tenantId: string, ler: () => Promise<T>): Promise<Lido<T>> {
  try {
    return await ler();
  } catch (e) {
    console.error(`[jornada/fontes] ${fonte} loja ${tenantId}: ${(e as Error).message}`);
    return "falhou";
  }
}

const banco = () => getSupabaseAdmin();

async function visitas(tenantId: string) {
  // `retroativo` é visita montada depois: ninguém mediu aquela página.
  const lidas = await linhas<{ surface: Superficie; origin: string; last_at: string }>(
    banco()
      .from("journey_visits")
      .select("surface, origin, last_at")
      .eq("tenant_id", tenantId)
      .in("origin", ["etiqueta", "servidor"])
      .order("started_at", { ascending: false })
      .limit(AMOSTRA_DE_VISITAS),
  );
  const ultimas: Partial<Record<Superficie, string>> = {};
  let maisAntiga: string | null = null;
  for (const v of lidas) {
    maisAntiga = v.last_at;
    // O pedido da Yampi grava uma visita de site pelo servidor: não diz que a etiqueta está no ar.
    if (v.surface === "site" && v.origin !== "etiqueta") continue;
    const atual = ultimas[v.surface];
    if (!atual || Date.parse(v.last_at) > Date.parse(atual)) ultimas[v.surface] = v.last_at;
  }
  return { ultimas, maisAntiga, cheia: lidas.length === AMOSTRA_DE_VISITAS };
}

/** A conversa mais nova: um pedido por chat, no índice `(tenant_id, flow_id, created_at desc)`. */
async function chat(tenantId: string) {
  const chats = await linhas<{ id: string }>(
    banco().from("chat_flows").select("id").eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(MAX_CHATS),
  );
  const ultimas = await Promise.all(
    chats.map((c) =>
      linhas<{ created_at: string }>(
        banco()
          .from("chat_sessions")
          .select("created_at")
          .eq("tenant_id", tenantId)
          .eq("flow_id", c.id)
          .order("created_at", { ascending: false })
          .limit(1),
      ),
    ),
  );
  const datas = ultimas.flatMap((l) => (l[0] ? [l[0].created_at] : [])).sort((a, b) => Date.parse(b) - Date.parse(a));
  return { temChat: chats.length > 0, ultimaConversa: datas[0] ?? null };
}

async function numeros(tenantId: string) {
  const lidos = await linhas<{ purpose: "privado" | "grupos"; status: string; connected_at: string | null; disconnected_at: string | null }>(
    banco().from("instances").select("purpose, status, connected_at, disconnected_at").eq("tenant_id", tenantId),
  );
  return lidos.map((n) => ({ uso: n.purpose, status: n.status, conectadoEm: n.connected_at, caiuEm: n.disconnected_at }));
}

async function tarefas(tenantId: string) {
  const lidas = await linhas<{ source: string; last_ok_at: string | null; last_signal_at: string | null; last_error: string | null }>(
    banco().from("journey_sources").select("source, last_ok_at, last_signal_at, last_error").eq("tenant_id", tenantId),
  );
  return lidas.map((t) => ({ fonte: t.source, lidoEm: t.last_ok_at, novidadeEm: t.last_signal_at, erro: t.last_error }));
}

/** A conexão da loja, ou `null`. Só as colunas de situação: token e `last_error` do provedor não saem daqui. */
async function conexao<T>(tabela: string, colunas: string, tenantId: string): Promise<T | null> {
  return (await linhas<T>(banco().from(tabela).select(colunas).eq("tenant_id", tenantId).limit(1)))[0] ?? null;
}

export async function fatosDasFontes(tenantId: string, { veGasto }: { veGasto: boolean }): Promise<FatosDasFontes> {
  const ler = <T>(fonte: string, f: () => Promise<T>) => isolada(fonte, tenantId, f);
  const [v, c, n, t, yampi, bling, instagram, google, busca] = await Promise.all([
    ler("visitas", () => visitas(tenantId)),
    ler("chat", () => chat(tenantId)),
    ler("numeros", () => numeros(tenantId)),
    ler("tarefas", () => tarefas(tenantId)),
    ler("yampi", async () => {
      const l = await conexao<{ status: string; last_event_at: string | null }>("yampi_connections", "status, last_event_at", tenantId);
      return l && { status: l.status, avisoEm: l.last_event_at };
    }),
    ler("bling", async () => {
      const l = await conexao<{ status: string; last_scan_at: string | null }>("bling_connections", "status, last_scan_at", tenantId);
      return l && { status: l.status, varridoEm: l.last_scan_at };
    }),
    ler("instagram", () => conexao<{ status: string }>("ig_accounts", "status", tenantId)),
    ler("google", async () => {
      const l = await conexao<{ status: string; customer_id: string | null }>("googleads_connections", "status, customer_id", tenantId);
      if (!l) return null;
      const contas = veGasto ? (await contasDeAnuncio(tenantId)).filter((c) => c.plataforma === "google") : [];
      return {
        status: l.status,
        temConta: !!l.customer_id,
        contas: contas.map(({ status, ultimaLeitura, incluida, aviso }) => ({ status, ultimaLeitura, incluida, aviso })),
      };
    }),
    ler("busca", async () => {
      const b = await lerBusca(tenantId);
      return b && { status: b.status, lidaEm: b.lidaEm, aviso: b.aviso };
    }),
  ]);
  return { visitas: v, chat: c, numeros: n, tarefas: t, yampi, bling, instagram, google, busca };
}

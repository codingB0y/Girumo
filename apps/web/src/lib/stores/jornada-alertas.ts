import "server-only";

import { HREF_DA_BUSCA } from "@/lib/jornada/busca/aviso";
import {
  avaliarBling, avaliarEtiqueta, avaliarYampi, avisoDaFonte, HREF_DA_FONTE, SEM_SINAL_MS, SINAIS_NO_MESMO_DIA,
  type Avaliacao, type FonteComAviso,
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

/** Avisos da Yampi, pelo índice `(tenant_id, received_at)`. */
const avisosDaYampi = (tenantId: string) =>
  getSupabaseAdmin().from("yampi_events").select("received_at").eq("tenant_id", tenantId);

/** Há pelo menos `minimo` sinais no intervalo? */
type Houve = (depois: number, ate: number, minimo: number) => Promise<boolean>;

const houveVisita = (tenantId: string): Houve => async (depois, ate, minimo) =>
  (await linhas(visitas(tenantId).gt("started_at", em(depois)).lte("started_at", em(ate)).limit(minimo))).length >= minimo;

const houveAviso = (tenantId: string): Houve => async (depois, ate, minimo) =>
  (await linhas(avisosDaYampi(tenantId).gt("received_at", em(depois)).lte("received_at", em(ate)).limit(minimo))).length >= minimo;

/** Os sete dias antes do último sinal e as mesmas 24h da semana passada. */
async function movimento(houve: Houve, ultima: string, agora: Date) {
  const fim = Date.parse(ultima);
  const [mesmoDia, ...dias] = await Promise.all([
    houve(agora.getTime() - 8 * DIA, agora.getTime() - 7 * DIA, SINAIS_NO_MESMO_DIA),
    ...Array.from({ length: 7 }, (_, i) => houve(fim - (i + 1) * DIA, fim - i * DIA, 1)),
  ]);
  return { mesmoDia, dias };
}

const quieta = (desde: string | null, agora: Date): desde is string =>
  !!desde && agora.getTime() - Date.parse(desde) >= SEM_SINAL_MS;

async function etiqueta(tenantId: string, agora: Date): Promise<Avaliacao> {
  const [mais] = await linhas<{ last_at: string }>(
    visitas(tenantId).gte("started_at", em(agora.getTime() - HISTORICO_MS)).order("started_at", { ascending: false }).limit(1),
  );
  const ultima = mais?.last_at ?? null;
  if (!quieta(ultima, agora)) return avaliarEtiqueta({ ultima, diasComVisita: [], mesmoDia: false }, agora);
  const { mesmoDia, dias } = await movimento(houveVisita(tenantId), ultima, agora);
  return avaliarEtiqueta({ ultima, diasComVisita: dias, mesmoDia }, agora);
}

/** Houve venda dessa fonte nos 30 dias antes de ela calar? */
async function teveVenda(tenantId: string, coluna: "bling_order_id" | "yampi_order_id", desde: string): Promise<boolean> {
  const lidas = await linhas(
    getSupabaseAdmin()
      .from("journey_sales")
      .select("sold_at")
      .eq("tenant_id", tenantId)
      .gte("sold_at", em(Date.parse(desde) - PERIODO_DA_VENDA_MS))
      .not(coluna, "is", null)
      .limit(1),
  );
  return lidas.length > 0;
}

async function bling(tenantId: string, agora: Date): Promise<Avaliacao> {
  const [c] = await linhas<{ status: string; last_scan_at: string | null }>(
    getSupabaseAdmin().from("bling_connections").select("status, last_scan_at").eq("tenant_id", tenantId).limit(1),
  );
  const lidoEm = c?.last_scan_at ?? null;
  const temVenda = quieta(lidoEm, agora) && (await teveVenda(tenantId, "bling_order_id", lidoEm));
  return avaliarBling({ conexao: c?.status ?? null, lidoEm, temVenda }, agora);
}

async function yampi(tenantId: string, agora: Date): Promise<Avaliacao> {
  const [c] = await linhas<{ status: string; last_event_at: string | null }>(
    getSupabaseAdmin().from("yampi_connections").select("status, last_event_at").eq("tenant_id", tenantId).limit(1),
  );
  const ultima = c?.last_event_at ?? null;
  const fatos = { conexao: c?.status ?? null, ultima, diasComAviso: [] as boolean[], mesmoDia: false, temVenda: false };
  if (fatos.conexao && quieta(ultima, agora)) {
    fatos.temVenda = await teveVenda(tenantId, "yampi_order_id", ultima);
    if (fatos.temVenda && fatos.conexao === "ativa") {
      const { mesmoDia, dias } = await movimento(houveAviso(tenantId), ultima, agora);
      Object.assign(fatos, { mesmoDia, diasComAviso: dias });
    }
  }
  return avaliarYampi(fatos, agora);
}

const AVALIAR: Record<FonteComAviso, (tenantId: string, agora: Date) => Promise<Avaliacao>> = { site: etiqueta, bling, yampi };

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
        const a = await AVALIAR[fonte](tenantId, agora);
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

/** Loja com a Jornada desligada não é mais avaliada: o aviso aberto (fonte parada ou prejuízo) sairia só à mão. */
export async function apagarAvisosDeFonte(tenantId: string): Promise<void> {
  const avisos = () => getSupabaseAdmin().from("notifications").delete().eq("tenant_id", tenantId).eq("type", TIPO);
  const feitos = await Promise.all([
    avisos().in("href", [...Object.values(HREF_DA_FONTE), HREF_DA_BUSCA]),
    // Só os avisos de prejuízo (`jornada-prejuizo.ts`) levam `aviso=` no endereço.
    avisos().like("href", "%aviso=%"),
  ]);
  for (const { error } of feitos) {
    if (error) console.error(`[jornada/alertas] limpar loja ${tenantId}: ${error.code || "sem código"}`);
  }
}

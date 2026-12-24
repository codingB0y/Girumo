import { textoAte } from "@/lib/chat/api-publica";
import { invalidarSiteDaLoja } from "@/lib/modelos/cache";
import { planejarEnderecos } from "@/lib/modelos/enderecos-antigos";
import { assertPermission } from "@/lib/permissions";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { gravarRedirecionamentos, listarPaginas, listarRedirecionamentos } from "@/lib/stores/site-paginas";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";
import { getTenantContext } from "@/lib/supabase/tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 500 linhas de até 300 + 120 caracteres. */
const BYTES_MAX = 250_000;

const MOTIVO = {
  limite: "São até 500 endereços antigos por loja.",
  circulo: "A lista dá a volta com um endereço que a loja já tem.",
  caminho_invalido: "Um dos endereços tem um caractere que não dá para usar.",
  caminho_reservado: "Um dos endereços novos é usado pelo sistema.",
} as const;

const recusa = (error: string, status: number, linha: number | null = null) => Response.json({ error, linha }, { status });

function erroInterno(acao: string, e: unknown): Response {
  if (e instanceof Response) return e;
  console.error(`[api/dominio/enderecos-antigos] ${acao}:`, e instanceof Error ? e.message : "erro");
  return recusa("Não deu para mexer nos endereços antigos. Tente de novo.", 500);
}

/** GET /api/dominio/enderecos-antigos — os que a loja já tem. */
export async function GET(req: Request): Promise<Response> {
  try {
    const { tenantId } = await getTenantContext(req);
    if (!USE_SUPABASE || !(await getSiteEnabled(tenantId))) return recusa("Não encontrado.", 404);
    const enderecos = await listarRedirecionamentos(tenantId);
    return Response.json({ enderecos: Object.entries(enderecos).map(([de, para]) => ({ de, para })) });
  } catch (e) {
    return erroInterno("GET", e);
  }
}

/** POST /api/dominio/enderecos-antigos { lista } — uma linha por endereço, "antigo, novo". Entra inteira ou nada. */
export async function POST(req: Request): Promise<Response> {
  try {
    const { tenantId, role } = await getTenantContext(req);
    assertPermission(role, "settings:connection");
    if (!USE_SUPABASE || !(await getSiteEnabled(tenantId))) return recusa("Não encontrado.", 404);
    const dominio = await getCustomDomain(tenantId, "site");
    if (!dominio) return recusa("Conecte o domínio do site primeiro.", 409);

    const texto = await textoAte(req, BYTES_MAX);
    if (texto === null) return recusa("Lista grande demais.", 413);
    let lista: unknown;
    try {
      lista = (JSON.parse(texto) as { lista?: unknown } | null)?.lista;
    } catch {
      return recusa("JSON inválido.", 400);
    }
    if (typeof lista !== "string") return recusa("Cole pelo menos um endereço.", 400);

    const [existentes, paginas] = await Promise.all([listarRedirecionamentos(tenantId), listarPaginas(tenantId)]);
    const noAr = new Set(paginas.flatMap((p) => (p.situacao === "no_ar" ? [p.caminho] : [])));
    const plano = planejarEnderecos(lista, { hostname: dominio.hostname, existentes, noAr });
    if (!plano.ok) return recusa(plano.motivo, 422, plano.linha);
    const gravou = await gravarRedirecionamentos(tenantId, plano.gravar);
    if (!gravou.ok) return recusa(MOTIVO[gravou.motivo], 422);
    try {
      invalidarSiteDaLoja(tenantId);
    } catch (e) {
      // Já está gravado: o cache alcança em 5 min.
      console.error("[api/dominio/enderecos-antigos] cache:", e instanceof Error ? e.message : "erro");
    }
    return Response.json({ gravados: plano.gravar.length });
  } catch (e) {
    return erroInterno("POST", e);
  }
}

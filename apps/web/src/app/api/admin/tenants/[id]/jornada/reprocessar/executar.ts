import type { AdminContext } from "@/lib/admin-guard";
import type { reprocessar } from "@/lib/jornada/vendas/reprocessar";
import { motivoSemDado } from "@/lib/jornada/vendas/rodada";

/** O corpo da rota, fora do `route.ts` porque rota do Next só exporta handler e config: aqui o teste troca o resto. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIAS_MAX = 90;
/** 60 s abaixo do `maxDuration`: a linha do meio termina, e a rota responde. */
const PRAZO_MS = 240_000;

export type DepsDaRota = {
  admin: () => Promise<AdminContext | null>;
  existe: (tenantId: string) => Promise<boolean>;
  ligada: (tenantId: string) => Promise<boolean>;
  agora: () => number;
  reprocessar: (...a: Parameters<typeof reprocessar>) => ReturnType<typeof reprocessar>;
  /** `logs` é lido pela dona da loja: o admin entra só pelo id. */
  registrar: (l: { tenantId: string; adminId: string; dias: number; terminou: boolean; visitas: number | null }) => Promise<void>;
};

const erro = (texto: string, status: number) => Response.json({ error: texto }, { status });

function lerDias(corpo: unknown): number | null {
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo) || Object.keys(corpo).length !== 1) return null;
  const { dias } = corpo as { dias?: unknown };
  return typeof dias === "number" && Number.isInteger(dias) && dias >= 1 && dias <= DIAS_MAX ? dias : null;
}

export async function responder(req: Request, tenantId: string, deps: DepsDaRota): Promise<Response> {
  const inicio = deps.agora();
  const admin = await deps.admin();
  if (!admin) return erro("Unauthorized", 401);
  if (!UUID.test(tenantId)) return erro("Tenant não encontrado.", 404);
  const dias = lerDias(await req.json().catch(() => null));
  if (dias === null) return erro("Corpo inválido.", 400);
  const registrar = (terminou: boolean, visitas: number | null) =>
    deps.registrar({ tenantId, adminId: admin.authUserId, dias, terminou, visitas })
      .catch(() => console.error(`[admin/tenants/jornada/reprocessar] loja ${tenantId}: o registro falhou`));
  let comecou = false;
  try {
    if (!(await deps.existe(tenantId))) return erro("Tenant não encontrado.", 404);
    if (!(await deps.ligada(tenantId))) return erro("A Jornada está desligada nesta loja.", 409);
    comecou = true;
    const r = await deps.reprocessar(tenantId, dias, { agora: deps.agora, acabou: () => deps.agora() - inicio >= PRAZO_MS });
    if ("ocupado" in r) return erro("O reprocessamento desta loja já está rodando.", 409);
    // Já rodou: falhar a resposta faria o admin repetir.
    await registrar(r.terminou, r.visitas);
    return Response.json(r);
  } catch (e) {
    console.error(`[admin/tenants/jornada/reprocessar] loja ${tenantId}: ${motivoSemDado(e)}`);
    // Pode ter gravado antes de cair: quantas, não se sabe.
    if (comecou) await registrar(false, null);
    return erro("Não deu para terminar. Chame de novo: continua de onde parou.", 500);
  }
}

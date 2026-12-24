import "server-only";

import { hasPermission, type Action, type TenantRole } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";

import { respostaYampi } from "./rota";

/**
 * O que as rotas de `/api/site/produtos` têm em comum: a loja é a da sessão (nunca a do corpo), a engine não entra,
 * e a loja precisa das páginas prontas liberadas. Devolve a recusa pronta quando não pode.
 */
export async function lojaDosProdutos(
  req: Request,
  acao: Action | null,
): Promise<{ tenantId: string; role: TenantRole } | Response> {
  try {
    const ctx = await getRouteTenantContext(req, { allowEngine: false });
    if (!ctx.role || ctx.role === "seller" || (acao && !hasPermission(ctx.role, acao))) {
      return respostaYampi({ error: "Sem permissão para esta ação." }, 403);
    }
    if (!(await getSiteEnabled(ctx.tenantId))) return respostaYampi({ error: "Páginas prontas não liberadas para a loja." }, 403);
    return { tenantId: ctx.tenantId, role: ctx.role };
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[site/produtos] contexto: ${e instanceof Error ? e.name : "erro"}`);
    return respostaYampi({ error: "erro" }, 500);
  }
}

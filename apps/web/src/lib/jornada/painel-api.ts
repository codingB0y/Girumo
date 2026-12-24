// apps/web/src/lib/jornada/painel-api.ts
import "server-only";

import { falhou, limiteDaLoja, resposta } from "@/lib/bio/painel-api";
import { veContato } from "@/lib/jornada/quem-ve-contato";
import { assertPermission, hasPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { ConsultaDemorada, PedidoRecusado } from "@/lib/stores/jornada-relatorio";
import { getJourneyEnabled } from "@/lib/stores/tenant-settings";

/** O que as rotas `app/api/jornada/*` do painel repartem. */
export { limiteDaLoja, resposta };

export const JORNADA_DESLIGADA = {
  error: "A Jornada não está liberada para esta loja.",
  code: "jornada_desligada",
} as const;

/** Por loja, somando todas as rotas: cada leitura custa até 1 s de um banco que é de todas as lojas. */
const POR_MINUTO = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Fora disso a rota responde 404 sem consultar. */
export const ehId = (id: unknown): id is string => typeof id === "string" && UUID.test(id);

export const recusa = (error: string, status = 400): Response => resposta({ error }, status);
export const pessoaNaoEncontrada = (): Response => recusa("Pessoa não encontrada.", 404);

/**
 * Sessão, loja, liberação e teto de uso. A vendedora para antes, no guard de módulo do `getTenantContext`: `/api/jornada` não está em
 * `lib/auth/modulos.ts`. Ler é de dono, administração e operação; unir e esquecer pedem `settings:connection`.
 * `veGasto`: gasto e retorno só saem do servidor para quem tem `ads:manage`.
 * `veContato`: nome e telefone só saem para quem `quem-ve-contato.ts` diz.
 */
export async function lojaDaJornada(
  req: Request,
  acao: "ler" | "mudar" = "ler",
): Promise<{ tenantId: string; veGasto: boolean; veContato: boolean } | Response> {
  try {
    const ctx = await getRouteTenantContext(req, { allowEngine: false });
    // `role` só é nulo para a engine, que `allowEngine: false` já recusou.
    if (!ctx.role) return recusa("Sem permissão para esta ação.", 403);
    if (acao === "mudar") assertPermission(ctx.role, "settings:connection");
    if (!(await getJourneyEnabled(ctx.tenantId))) return resposta(JORNADA_DESLIGADA, 403);
    const limitado = await limiteDaLoja("jornada", ctx.tenantId, POR_MINUTO);
    if (limitado) return limitado;
    return {
      tenantId: ctx.tenantId,
      veGasto: hasPermission(ctx.role, "ads:manage"),
      veContato: veContato({ role: ctx.role, modules: ctx.modules }),
    };
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[api/jornada] sessão: ${(e as Error).message}`);
    return recusa("Não deu para abrir a Jornada.", 500);
  }
}

/** Funil que a loja apagou: 400. Tempo esgotado no banco: 503. O resto: 500 com a nossa mensagem, e no log só o código do banco. */
export function erroDaJornada(onde: string, tenantId: string, e: unknown, mensagem: string): Response {
  if (e instanceof PedidoRecusado) return recusa("Esse funil não existe mais. Escolha outro.");
  if (e instanceof ConsultaDemorada) {
    console.error(`[api/jornada/${onde}] ${tenantId}: tempo esgotado em ${e.message}`);
    return recusa("A consulta demorou demais. Tente um período menor.", 503);
  }
  return falhou(`api/jornada/${onde}`, tenantId, e, mensagem);
}

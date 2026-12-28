import { z } from "zod";

import { darOk, OkRecusado, verOk } from "@/lib/billing/setup-ok";
import { getStripe } from "@/lib/billing/stripe";
import { listaDaMontagem } from "@/lib/montagem/lista";
import { assertPermission } from "@/lib/permissions";
import { openSetupOrder } from "@/lib/stores/setup-orders";
import { getTenantContext } from "@/lib/supabase/tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const corpoSchema = z.discriminatedUnion("etapa", [
  z.strictObject({ etapa: z.literal("ver") }),
  z.strictObject({ etapa: z.literal("ok"), hojeCents: z.number().int().min(0), vistoEm: z.number().int().positive() }),
]);

/**
 * POST — o ok da dona, em dois passos: "ver" devolve quanto sai hoje e por mês; "ok" cobra esse valor, ou recusa se ele mudou.
 * Devolve `{ url }` (página de pagamento do Stripe) ou `{ paga: true }`. A regra mora em `lib/billing/setup-ok.ts`.
 */
export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await getTenantContext(req);
    // Só a dona: o ok cobra, e `assertBillingRole` deixaria passar o admin da loja.
    assertPermission(ctx.role, "billing:manage");
    const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
    if (!corpo.success) return Response.json({ error: "Corpo inválido." }, { status: 400 });
    const quem = { tenantId: ctx.tenantId, authUserId: ctx.authUserId, actorUserId: ctx.actorUserId, email: ctx.email };
    if (corpo.data.etapa === "ver") return Response.json(await verOk(getStripe(), quem));
    return Response.json(await darOk(getStripe(), quem, corpo.data));
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof OkRecusado) return Response.json({ error: error.message }, { status: error.status });
    console.error("[billing/montagem ok]", error instanceof Error ? error.message : error);
    return Response.json({ error: "Não deu para registrar o seu ok agora. Espere uns minutos e tente de novo." }, { status: 500 });
  }
}

/**
 * GET /api/billing/montagem — a montagem do G aberta nesta loja, ou `null`. Com `?lista=1`, o que já está pronto, lido na hora.
 * Só o prazo sai daqui: quem abriu e como a loja estava antes ficam no servidor.
 */
export async function GET(req: Request): Promise<Response> {
  try {
    const ctx = await getTenantContext(req);
    assertPermission(ctx.role, "billing:view");
    const ordem = await openSetupOrder(ctx.tenantId);
    if (!ordem) return Response.json({ montagem: null });
    const itens = new URL(req.url).searchParams.get("lista") === "1" ? await listaDaMontagem(ctx.tenantId) : undefined;
    return Response.json({ montagem: { venceEm: ordem.expires_at, itens } });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("[billing/montagem]", error instanceof Error ? error.message : error);
    return Response.json({ error: "Não deu para ler a montagem." }, { status: 500 });
  }
}

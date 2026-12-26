import { normalizePlanCode } from "@/lib/billing/plans";
import { preverTroca, trocarPlano } from "@/lib/billing/trocar-plano-loja";
import { assertBillingRole, getTenantContext } from "@/lib/supabase/tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SEM_CACHE = { headers: { "cache-control": "no-store" } };

/** `GET ?plano=GROWTH`: quanto custa e o que muda. Não troca nada. */
export async function GET(req: Request): Promise<Response> {
  try {
    const ctx = await getTenantContext(req);
    assertBillingRole(ctx);
    const r = await preverTroca(ctx.tenantId, normalizePlanCode(new URL(req.url).searchParams.get("plano")));
    return r.ok ? Response.json(r.corpo, SEM_CACHE) : Response.json(r.recusa, { status: 409, ...SEM_CACHE });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("[billing/trocar] prévia:", error);
    return Response.json({ error: "Não deu para calcular a troca agora. Tente de novo." }, { status: 500 });
  }
}

/** `{ plano, prorationDate, totalCents }`, os dois últimos como vieram na prévia. O plano gravado muda pelo webhook. */
export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await getTenantContext(req);
    assertBillingRole(ctx);
    const corpo = ((await req.json().catch(() => null)) ?? {}) as { plano?: unknown; prorationDate?: unknown; totalCents?: unknown };
    const pedido = { alvo: normalizePlanCode(corpo.plano), prorationDate: corpo.prorationDate, totalCents: corpo.totalCents };
    const r = await trocarPlano(ctx.tenantId, pedido, ctx.authUserId ?? null);
    return r.ok ? Response.json(r.corpo, SEM_CACHE) : Response.json(r.recusa, { status: 409, ...SEM_CACHE });
  } catch (error) {
    if (error instanceof Response) return error;
    // O Stripe pode ter trocado e a resposta ter se perdido: a frase não diz que nada mudou.
    console.error("[billing/trocar] troca:", error);
    return Response.json({ error: "Não deu para confirmar a troca. Atualize a página e veja qual é o seu plano antes de tentar de novo." }, { status: 500 });
  }
}

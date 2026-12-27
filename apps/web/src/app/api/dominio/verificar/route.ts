import { recusaForaDoPlano } from "@/lib/billing/fora-do-plano";
import { vercelConfigured } from "@/lib/custom-domains/vercel";
import { usoDoPedido } from "@/lib/custom-domains/uso-do-pedido";
import { verifyCustomDomain, verifySiteDomain } from "@/lib/custom-domains/verify";
import { toDominioView } from "@/lib/custom-domains/view";
import { registrarSiteNoFunil } from "@/lib/modelos/site-no-funil";
import { assertPermission } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getCustomDomain, saveVerification } from "@/lib/stores/custom-domains";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";
import { getTenantContext } from "@/lib/supabase/tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Pior caso: várias chamadas encadeadas de até 10s à Vercel, mais o DNS.
export const maxDuration = 60;

/** Cada verificação faz várias chamadas à Vercel, com um token só para todas as lojas. */
const VERIFICACOES_POR_MINUTO = 10;
const NAO_ENCONTRADO = "Nenhum domínio cadastrado.";

// POST /api/dominio/verificar[?uso=site] — TXT de posse → Vercel → DNS. Só promove:
// domínio ativo não é reverificado (TXT apagado depois não derruba links no ar).
export async function POST(req: Request) {
  try {
    const ctx = await getTenantContext(req);
    assertPermission(ctx.role, "settings:connection");
    const uso = usoDoPedido(req);
    if (!USE_SUPABASE || !vercelConfigured() || (uso === "site" && !(await getSiteEnabled(ctx.tenantId)))) {
      return Response.json({ error: "Domínio próprio ainda não está disponível." }, { status: 503 });
    }

    const domain = await getCustomDomain(ctx.tenantId, uso);
    if (!domain) return Response.json({ error: NAO_ENCONTRADO }, { status: 404 });
    if (domain.status === "active") return Response.json({ dominio: toDominioView(domain), desafios: [] });
    // Depois do ativo, que só é lido: verificar o que falta é o que põe o site no ar.
    if (uso === "site") {
      const fora = await recusaForaDoPlano(ctx.tenantId, "full_site");
      if (fora) return fora;
    }

    if (await checkRateLimit(`dominio-verificar:${ctx.tenantId}`, VERIFICACOES_POR_MINUTO, 60_000)) {
      return Response.json({ error: "Muitas verificações seguidas. Espere um minuto e tente de novo." }, { status: 429 });
    }

    const outcome = uso === "site"
      ? await verifySiteDomain(domain)
      : await verifyCustomDomain(domain.hostname, domain.verificationToken);
    let saved = await saveVerification(
      domain,
      outcome.active ? { status: "active", lastError: null } : { status: "pending", lastError: outcome.problem },
    );
    // Outra conta já ativou este host (posse provada lá também): fica pendente.
    if (!saved.ok && saved.reason === "taken") {
      saved = await saveVerification(domain, { status: "pending", lastError: "em-uso" });
    }
    if (!saved.ok) {
      // `gone`: a linha sumiu ou já não está pendente (outra verificação ativou
      // antes). Devolve o estado atual em vez de erro.
      const atual = await getCustomDomain(ctx.tenantId, uso);
      if (!atual) return Response.json({ error: NAO_ENCONTRADO }, { status: 404 });
      return Response.json({ dominio: toDominioView(atual), desafios: [] });
    }

    if (uso === "site" && saved.domain.status === "active") {
      await registrarSiteNoFunil(ctx.tenantId, saved.domain.hostname, saved.domain.frontPaths);
    }

    return Response.json({
      dominio: toDominioView(saved.domain),
      desafios: outcome.active ? [] : outcome.challenges,
    });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("[api/dominio/verificar]", error);
    return Response.json({ error: "Erro ao verificar o domínio." }, { status: 500 });
  }
}

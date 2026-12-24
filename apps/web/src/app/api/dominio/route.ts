import { randomBytes } from "node:crypto";
import { normalizeHostname, normalizeSiteHostname } from "@/lib/custom-domains/hostname";
import { hostsToRemoveFromVercel } from "@/lib/custom-domains/removal";
import { usoDoPedido } from "@/lib/custom-domains/uso-do-pedido";
import { removeProjectDomain, vercelConfigured } from "@/lib/custom-domains/vercel";
import { toDominioView } from "@/lib/custom-domains/view";
import { assertPermission } from "@/lib/permissions";
import {
  activeDomainsAt,
  claimCustomDomain,
  deleteCustomDomain,
  getCustomDomain,
} from "@/lib/stores/custom-domains";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";
import { getTenantContext } from "@/lib/supabase/tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function indisponivel(): Response {
  return Response.json({ error: "Domínio próprio ainda não está disponível." }, { status: 503 });
}

function erroInterno(acao: string, error: unknown): Response {
  if (error instanceof Response) return error;
  console.error(`[api/dominio] ${acao}`, error);
  return Response.json({ error: "Erro ao processar o domínio." }, { status: 500 });
}

// As três aceitam `?uso=links` (o padrão: o domínio dos links de campanha) ou `?uso=site` (o domínio principal,
// só com `site_enabled` ligado). Um uso nunca lê nem mexe no domínio do outro.

// GET /api/dominio — estado do domínio da conta. `habilitado: false` esconde o cartão.
export async function GET(req: Request) {
  try {
    const ctx = await getTenantContext(req);
    const uso = usoDoPedido(req);
    if (!USE_SUPABASE || !vercelConfigured() || (uso === "site" && !(await getSiteEnabled(ctx.tenantId)))) {
      return Response.json({ habilitado: false, dominio: null });
    }
    const domain = await getCustomDomain(ctx.tenantId, uso);
    return Response.json({ habilitado: true, dominio: domain ? toDominioView(domain) : null });
  } catch (error) {
    return erroInterno("GET", error);
  }
}

// POST /api/dominio { hostname } — cadastra pendente, com token de posse novo.
export async function POST(req: Request) {
  try {
    const ctx = await getTenantContext(req);
    assertPermission(ctx.role, "settings:connection");
    const uso = usoDoPedido(req);
    if (!USE_SUPABASE || !vercelConfigured()) return indisponivel();
    if (uso === "site" && !(await getSiteEnabled(ctx.tenantId))) return indisponivel();

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: "JSON inválido." }, { status: 400 });
    }
    const raw = (body as { hostname?: unknown } | null)?.hostname;
    const digitado = typeof raw === "string" ? raw : "";
    const check =
      uso === "site" ? normalizeSiteHostname(digitado) : { aliasHostname: null, ...normalizeHostname(digitado) };
    if (!check.ok) return Response.json({ error: check.error }, { status: 400 });

    const claim = await claimCustomDomain(
      ctx.tenantId,
      { purpose: uso, hostname: check.hostname, aliasHostname: check.aliasHostname },
      randomBytes(16).toString("hex"),
    );
    if (!claim.ok) {
      const qual = uso === "site" ? "um domínio do site" : "um domínio";
      return Response.json({ error: `Sua conta já tem ${qual}. Remova o atual para trocar.` }, { status: 409 });
    }
    return Response.json({ dominio: toDominioView(claim.domain) }, { status: 201 });
  } catch (error) {
    return erroInterno("POST", error);
  }
}

// DELETE /api/dominio — tira do projeto Vercel e apaga a linha. Vale também com o site desligado: é a saída.
export async function DELETE(req: Request) {
  try {
    const ctx = await getTenantContext(req);
    assertPermission(ctx.role, "settings:connection");
    const uso = usoDoPedido(req);
    if (!USE_SUPABASE) return indisponivel();

    const domain = await getCustomDomain(ctx.tenantId, uso);
    if (!domain) return new Response(null, { status: 204 });
    if (vercelConfigured()) {
      for (const host of hostsToRemoveFromVercel(domain, await activeDomainsAt(domain.hostname))) {
        // Falha aqui não segura a remoção: host no projeto sem linha no banco
        // responde 404 em tudo, e um novo cadastro ainda precisa provar posse.
        await removeProjectDomain(host).catch((err) =>
          console.error(`[api/dominio] remover ${host} da Vercel`, err),
        );
      }
    }
    await deleteCustomDomain(ctx.tenantId, uso);
    return new Response(null, { status: 204 });
  } catch (error) {
    return erroInterno("DELETE", error);
  }
}

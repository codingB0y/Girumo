import { getTenantContext } from "@/lib/supabase/tenant-context";
import { createLandingPage, getLpTemplateById, listLandingPages } from "@/lib/pages/store";
import { contentDimensions, parseContentInput, validateTargetGroupUrl } from "@/lib/pages/schema";
import { parseLpTrackingIds } from "@/lib/pages/tracking-input";
import { isRetiredTemplate } from "@/lib/pages/templates-v3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ctx = await getTenantContext(req);
    return Response.json(await listLandingPages(ctx.tenantId));
  } catch (e) {
    if (e instanceof Response) return e;
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await getTenantContext(req);
  } catch (e) {
    if (e instanceof Response) return e;
    return Response.json({ error: "Não autenticado." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "JSON inválido." }, { status: 400 });
  }

  const templateId = typeof body.template_id === "string" ? body.template_id : null;
  if (!templateId) {
    return Response.json({ error: "template_id é obrigatório." }, { status: 400 });
  }

  const parsed = parseContentInput(body.content);
  if (!parsed.ok) {
    return Response.json({ error: "Conteúdo inválido.", details: parsed.errors }, { status: 400 });
  }

  const campaignSlug =
    typeof body.campaign_slug === "string" && body.campaign_slug.trim()
      ? body.campaign_slug.trim()
      : null;
  const targetGroupUrl =
    typeof body.target_group_url === "string" && body.target_group_url.trim()
      ? body.target_group_url.trim()
      : null;

  if (targetGroupUrl && !validateTargetGroupUrl(targetGroupUrl)) {
    return Response.json(
      { error: "target_group_url precisa ser um link https de chat.whatsapp.com ou wa.me." },
      { status: 400 },
    );
  }

  const tracking = parseLpTrackingIds(body);
  if (!tracking.ok) {
    return Response.json({ error: tracking.details.join(" "), details: tracking.details }, { status: 400 });
  }

  try {
    const template = await getLpTemplateById(templateId);
    if (!template) {
      return Response.json({ error: "Template não encontrado." }, { status: 404 });
    }
    // Página nova não nasce de modelo aposentado; as que já existem seguem editáveis (PATCH).
    const chaveV3 = parsed.schema_version === 3 ? parsed.content.template : null;
    if (isRetiredTemplate(template.slug) || isRetiredTemplate(chaveV3)) {
      return Response.json({ error: "Este modelo saiu do Girumo. Escolha outro." }, { status: 400 });
    }

    // v3 grava as dimensões do modelo (o que a pessoa vai ver); v2/legado ficam nos defaults.
    const dims = parsed.schema_version === 3 ? contentDimensions(parsed.content) : null;
    const page = await createLandingPage(ctx.tenantId, {
      template_id: template.id,
      content: parsed.content,
      content_schema_version: parsed.schema_version,
      ...(dims
        ? { structure: dims.structure, visual_direction: dims.visualDirection, model_version: dims.modelVersion }
        : {}),
      campaign_slug: campaignSlug,
      target_group_url: targetGroupUrl,
      meta_pixel_id: tracking.patch.meta_pixel_id ?? null,
      ga4_id: tracking.patch.ga4_id ?? null,
    });
    return Response.json(page, { status: 201 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}

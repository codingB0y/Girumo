// apps/web/src/lib/stores/chat-instalacao.ts
import "server-only";

import { opcoesDePixel } from "@/lib/bling/eventos-meta";
import { readIntegracoes } from "@/lib/campaigns/settings";
import { ancestraisDoChat } from "@/lib/chat/dominios";
import type { LinkDeCampanha, RespostaDaInstalacao, SiteDaInstalacao } from "@/lib/chat/instalar";
import { contaDeServico } from "@/lib/google/conta-de-servico";
import { listCampaignGroups, type CampaignGroup } from "@/lib/stores/campaign-groups";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { MAX_DOMINIOS } from "@/lib/chat/painel";

/**
 * O que a aba Instalar do chat lê (PR 9). Só leitura, tudo com `tenant_id`. "Instalado" vem das
 * conversas (decisão 15 do índice): nada é gravado quando o carregador abre na página do cliente.
 */

/** Link mestre de campanha: o `tracked_links` cujo slug é o da própria campanha (o `/r/<slug>`). */
export type LinkMestre = { id: string; slug: string; campaign_group_id: string | null };

/**
 * Por site autorizado, a data da última conversa que veio dali. A sessão guarda a origem de quem
 * embutiu (`embed_origin`, `https://<host>`), e o site vale com e sem `www.` (`ancestraisDoChat`).
 * Um pedido por site, no máximo 10 (`MAX_DOMINIOS`), em paralelo, no índice
 * `(tenant_id, flow_id, created_at desc)`.
 */
export async function ultimasConversasPorSite(
  tenantId: string,
  flowId: string,
  dominios: readonly string[],
): Promise<SiteDaInstalacao[]> {
  return Promise.all(
    dominios.slice(0, MAX_DOMINIOS).map(async (dominio) => {
      const origens = ancestraisDoChat([dominio]);
      if (origens.length === 0) return { dominio, ultimaConversa: null };
      const { data, error } = await getSupabaseAdmin()
        .from("chat_sessions")
        .select("created_at")
        .eq("tenant_id", tenantId)
        .eq("flow_id", flowId)
        .in("embed_origin", origens)
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw new Error(error.message);
      const ultima = (data?.[0] as { created_at?: unknown } | undefined)?.created_at;
      return { dominio, ultimaConversa: typeof ultima === "string" ? ultima : null };
    }),
  );
}

/** Os links mestres das campanhas da loja (a mesma regra do `linksMestresDasCampanhas` da bio, com o `id`). */
export async function linksMestres(tenantId: string, campanhas: readonly Pick<CampaignGroup, "id" | "slug">[]): Promise<LinkMestre[]> {
  if (campanhas.length === 0) return [];
  const { data, error } = await getSupabaseAdmin()
    .from("tracked_links")
    .select("id, slug, campaign_group_id")
    .eq("tenant_id", tenantId)
    .in(
      "slug",
      campanhas.map((c) => c.slug),
    );
  if (error) throw new Error(error.message);
  const mestres = new Set(campanhas.map((c) => `${c.id}/${c.slug}`));
  return ((data ?? []) as LinkMestre[]).filter((l) => mestres.has(`${l.campaign_group_id}/${l.slug}`));
}

/**
 * Monta a resposta. Campanha com pixel = pixel e token (`opcoesDePixel`, a mesma regra das vendas do
 * Bling). `mandaLeadNoLink` = o clique do `/r/` já dispara o Lead (pixel, `enviar_no_link` e evento
 * "Lead"): é o que acende o aviso de Lead em dobro.
 */
export function montarInstalacao(
  campanhas: readonly Pick<CampaignGroup, "id" | "name" | "metadata">[],
  mestres: readonly LinkMestre[],
  sites: SiteDaInstalacao[],
  emailDaContaDeServico: string | null = null,
): RespostaDaInstalacao {
  const nomes = new Map(campanhas.map((c) => [c.id, c.name]));
  const campanhasComPixel = opcoesDePixel(campanhas.map((c) => ({ id: c.id, name: c.name, metadata: c.metadata }))).map((o) => ({
    id: o.campaignId,
    nome: nomes.get(o.campaignId) ?? "",
  }));
  const links = mestres.flatMap((l): LinkDeCampanha[] => {
    const campanha = campanhas.find((c) => c.id === l.campaign_group_id);
    if (!campanha) return [];
    const meta = readIntegracoes(campanha.metadata).meta;
    return [{ id: l.id, campanhaId: campanha.id, nome: campanha.name, mandaLeadNoLink: meta.pixel_id !== "" && meta.enviar_no_link && meta.evento === "Lead" }];
  });
  return { sites, campanhasComPixel, links, googleAds: { contaDeServico: emailDaContaDeServico } };
}

/** Tudo o que a aba Instalar lê de um chat da loja (o chat já foi conferido na loja pela rota). */
export async function dadosDaInstalacao(tenantId: string, chat: { id: string; dominios: readonly string[] }): Promise<RespostaDaInstalacao> {
  const [campanhas, sites] = await Promise.all([listCampaignGroups(tenantId), ultimasConversasPorSite(tenantId, chat.id, chat.dominios)]);
  // Só o e-mail da conta de serviço: a chave nunca sai do servidor.
  return montarInstalacao(campanhas, await linksMestres(tenantId, campanhas), sites, contaDeServico()?.email ?? null);
}

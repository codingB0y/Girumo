import "server-only";

import { z } from "zod";

import { opcoesDePixel } from "@/lib/bling/eventos-meta";
import { ErroGoogleAds, pesquisar } from "@/lib/google-ads/api";
import { tokenDaLoja } from "@/lib/google-ads/token";
import { listCampaignGroups } from "@/lib/stores/campaign-groups";

import type { Conversoes } from "./config";

/** O pixel e a conta que a loja escolheu são dela? Id que ela não conectou não entra. */

const DEPS = {
  campanhas: async (tenantId: string) => (await listCampaignGroups(tenantId)).map(({ id, name, metadata }) => ({ id, name, metadata })),
  token: (tenantId: string) => tokenDaLoja(tenantId),
  pesquisar,
};
export type DepsDaConferencia = typeof DEPS;

const linhaDaAcao = z.object({ conversionAction: z.object({ id: z.coerce.string(), type: z.string(), status: z.string() }) });

/** `null` = tudo certo; senão, a frase para a loja, sem repetir o id. Só lança por erro de banco. */
export async function conferirConversoes(tenantId: string, c: Conversoes, deps: DepsDaConferencia = DEPS): Promise<string | null> {
  if (c.meta_campaign_id !== null) {
    const opcoes = opcoesDePixel(await deps.campanhas(tenantId));
    if (!opcoes.some((o) => o.campaignId === c.meta_campaign_id)) return "Essa campanha não tem pixel com código de acesso. Escolha outra.";
  }
  const g = c.google;
  if (!g) return null;
  const t = await deps.token(tenantId);
  if (!t.ok) return "O Google Ads não está conectado. Conecte em Chat do site e tente de novo.";
  if (t.conexao.customerId !== g.account_id) return "Essa conta não é a que a loja conectou no Google Ads.";
  const ids = [g.contato_bom, g.venda].filter((id): id is string => id !== null);
  if (ids.length === 0) return null;
  try {
    // Só dígitos chegam aqui (`config.ts`).
    const linhas = await deps.pesquisar(t.token, {
      conta: g.account_id, loginConta: t.conexao.loginCustomerId,
      query: `SELECT conversion_action.id, conversion_action.type, conversion_action.status FROM conversion_action WHERE conversion_action.id IN (${ids.join(", ")})`,
    });
    const servem = new Set(linhas.flatMap((l) => {
      const lida = linhaDaAcao.safeParse(l);
      return lida.success && lida.data.conversionAction.type === "UPLOAD_CLICKS" && lida.data.conversionAction.status === "ENABLED" ? [lida.data.conversionAction.id] : [];
    }));
    return ids.every((id) => servem.has(id)) ? null : "Essa ação de conversão não serve: ela precisa estar ativa e ser de importação de cliques.";
  } catch (e) {
    if (e instanceof ErroGoogleAds) return "O Google não respondeu. Tente de novo em alguns minutos.";
    throw e;
  }
}

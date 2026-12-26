import "server-only";

import { idsDeEstrutura } from "@/lib/communities/estrutura";
import { readEntrada } from "@/lib/campaigns/settings";
import { destinoDoLink } from "@/lib/painel/destino-do-link";
import { listCampaignGroupStates } from "@/lib/stores/campaign-group-states";
import { listCampaignGroups } from "@/lib/stores/campaign-groups";
import { conexaoDaLoja } from "@/lib/stores/googleads-conexoes";
import { listGroups } from "@/lib/stores/groups";
import { getAccount } from "@/lib/stores/ig-accounts";
import { listLiveFlows } from "@/lib/stores/ig-flows";
import { listGroupInstances } from "@/lib/stores/instances";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { ITENS_DA_MONTAGEM, type IdDoItem, type ItemDaMontagem } from "./itens";

/** A lista da montagem do G: cada linha sai do banco na hora. Ninguém marca nada à mão. */

type Conferir = (tenantId: string) => Promise<boolean>;

/** Existe ao menos uma linha da loja nesta tabela, com estes valores? */
async function existe(tabela: string, tenantId: string, valores: Record<string, unknown> = {}): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from(tabela).select("tenant_id").eq("tenant_id", tenantId).match(valores).limit(1);
  if (error) throw new Error(`${tabela}: ${error.message}`);
  return data.length > 0;
}

export const CONFERENCIAS: Record<IdDoItem, Conferir> = {
  numero: async (t) => (await listGroupInstances(t)).some((i) => i.status === "connected"),
  grupos: async (t) => {
    const grupos = await listGroups(t);
    return grupos.length > idsDeEstrutura(grupos).size;
  },
  link: async (t) => {
    const agora = new Date();
    for (const c of await listCampaignGroups(t)) {
      if (!c.group_ids.length) continue;
      const estados = await listCampaignGroupStates(t, c.id);
      if (destinoDoLink({ estados, groupIds: c.group_ids, gruposNaTela: 1, entrada: readEntrada(c.metadata as Record<string, unknown>), agora }).grupo) return true;
    }
    return false;
  },
  pagina: async (t) => (await existe("site_pages", t, { status: "no_ar" })) || (await existe("landing_pages", t, { status: "published" })),
  post: async (t) => {
    const { data, error } = await getSupabaseAdmin().from("broadcasts").select("id").eq("tenant_id", t).gt("sent", 0).limit(1);
    if (error) throw new Error(`broadcasts: ${error.message}`);
    return data.length > 0;
  },
  instagram: async (t) => (await getAccount(t))?.status === "active" && (await listLiveFlows(t)).length > 0,
  bling: async (t) => (await existe("bling_connections", t, { status: "ativa" })) && (await existe("bling_orders", t)),
  google: async (t) => {
    const c = await conexaoDaLoja(t);
    return c?.status === "ativa" && c.customerId !== null;
  },
  equipe: async (t) => {
    const { data, error } = await getSupabaseAdmin().from("memberships").select("user_id").eq("tenant_id", t).not("accepted_at", "is", null).limit(2);
    if (error) throw new Error(`memberships: ${error.message}`);
    return data.length > 1;
  },
};

/** Leitura que falhou não é "falta": a linha diz que não deu para conferir. */
export async function listaDaMontagem(tenantId: string, conferencias: Record<IdDoItem, Conferir> = CONFERENCIAS): Promise<ItemDaMontagem[]> {
  return Promise.all(
    ITENS_DA_MONTAGEM.map(async ({ id }) => {
      try {
        return { id, estado: (await conferencias[id](tenantId)) ? "pronto" : "falta" };
      } catch (e) {
        console.error(`[montagem] ${tenantId}: ${id} não foi conferido: ${e instanceof Error ? e.message : String(e)}`);
        return { id, estado: "sem_leitura" };
      }
    }),
  );
}

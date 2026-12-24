import "server-only";

import { linksMestresDasCampanhas } from "@/lib/bio/conferir";
import { listCampaignGroups } from "@/lib/stores/campaign-groups";
import { ajustesDoSite, ajustesPorEndereco } from "@/lib/stores/site-ajustes";
import { listarPaginas, listarRedirecionamentos, paginaNoAr, paginasParaABusca } from "@/lib/stores/site-paginas";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * O que o motor lê do banco, sempre com a loja explícita. Service-role passa por cima do RLS: o filtro `tenant_id` das
 * stores é a proteção real.
 */
export type AjustesDaLoja = {
  /** O `<loja>` de `/s/<loja>/…`. */
  endereco: string;
  /** Como está no banco: quem desenha passa por `lerMarca`. */
  marca: unknown;
  rastreio: { pixel: string | null; ga4: string | null };
};
export type PaginaLida = {
  id: string;
  modelo: string;
  publicada: { conteudo: Record<string, unknown>; escondidas: string[]; versaoDoModelo: number };
  busca: Record<string, unknown>;
  /** Campanha → slug do link dela agora. */
  grupos: Record<string, string>;
};

/** Os endereços que a loja tem: página no ar ou pausada (rascunho não entra) e, no máximo 500, os antigos. */
export type MapaDoSite = {
  paginas: Record<string, "no_ar" | "pausada">;
  redirecionamentos: Record<string, string>;
  /** Caminho → modelo da página. Diz se `/produto` abre produto e quais são a Loja e o Catálogo. */
  modelos: Record<string, string>;
};

export type FonteDoSite = {
  /** Loja dona do endereço, ligada ou não. */
  lojaDoEndereco(endereco: string): Promise<string | null>;
  /** null = páginas prontas desligadas (`site_enabled`) ou loja sem os dados do site. */
  ajustes(tenantId: string): Promise<AjustesDaLoja | null>;
  /** Só página no ar. */
  pagina(tenantId: string, caminho: string): Promise<Omit<PaginaLida, "grupos"> | null>;
  mapa(tenantId: string): Promise<MapaDoSite>;
  /** Para o `sitemap.xml` do domínio do site. */
  paraABusca(tenantId: string): Promise<{ caminho: string; publicadaEm: string | null }[]>;
  slugsDosGrupos(tenantId: string, campanhas: readonly string[]): Promise<Record<string, string>>;
  /** null = Jornada desligada. */
  medidor(tenantId: string): Promise<{ chave: string } | null>;
};

async function medidor(tenantId: string): Promise<{ chave: string } | null> {
  const ligada = await getSupabaseAdmin().from("tenant_settings").select("journey_enabled").eq("tenant_id", tenantId).maybeSingle();
  if (ligada.error) throw new Error(ligada.error.message);
  if ((ligada.data as { journey_enabled?: boolean } | null)?.journey_enabled !== true) return null;
  const site = await getSupabaseAdmin().from("journey_sites").select("site_key").eq("tenant_id", tenantId).maybeSingle();
  if (site.error) throw new Error(site.error.message);
  const chave = (site.data as { site_key: string } | null)?.site_key;
  return chave ? { chave } : null;
}

export const fonteDoSite: FonteDoSite = {
  lojaDoEndereco: async (endereco) => (await ajustesPorEndereco(endereco))?.tenantId ?? null,
  async ajustes(tenantId) {
    // As stores do site não olham a liberação: quem confere é aqui.
    const [ligado, a] = await Promise.all([getSiteEnabled(tenantId), ajustesDoSite(tenantId)]);
    return ligado && a ? { endereco: a.endereco, marca: a.marca, rastreio: a.rastreio } : null;
  },
  async pagina(tenantId, caminho) {
    const p = await paginaNoAr(tenantId, caminho);
    return p && { id: p.id, modelo: p.modelo, publicada: p.publicada, busca: p.busca };
  },
  async mapa(tenantId) {
    const [todas, redirecionamentos] = await Promise.all([listarPaginas(tenantId), listarRedirecionamentos(tenantId)]);
    const paginas = todas.flatMap((p) => (p.situacao === "rascunho" ? [] : [{ ...p, situacao: p.situacao }]));
    return {
      paginas: Object.fromEntries(paginas.map((p) => [p.caminho, p.situacao])),
      redirecionamentos,
      modelos: Object.fromEntries(paginas.map((p) => [p.caminho, p.modelo])),
    };
  },
  paraABusca: paginasParaABusca,
  async slugsDosGrupos(tenantId, campanhas) {
    const daLoja = await listCampaignGroups(tenantId);
    return linksMestresDasCampanhas(tenantId, daLoja.filter((c) => campanhas.includes(c.id)));
  },
  medidor,
};

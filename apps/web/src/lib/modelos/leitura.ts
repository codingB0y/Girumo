import "server-only";

import { linksMestresDasCampanhas } from "@/lib/bio/conferir";
import { listCampaignGroups } from "@/lib/stores/campaign-groups";
import type { TesteNoAr } from "@/lib/stores/site-testes";
import { ajustesDoSite, ajustesPorEndereco } from "@/lib/stores/site-ajustes";
import {
  artigosNoAr, blogNoAr, listarEnderecosAntigos, listarPaginas, lojaNoAr, paginaNoAr, paginasParaABusca,
} from "@/lib/stores/site-paginas";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";
import { lerSite } from "@/lib/stores/jornada-sites";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { resumirArtigos } from "./blog/artigos";
import { conteudoNaVersao, modeloPronto } from "./registro";
import type { ArtigoNaLista, LojaNoAr } from "./tipos";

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
  /** Quando a versão no ar foi publicada. */
  publicadaEm?: string | null;
  busca: Record<string, unknown>;
  /** Campanha → slug do link dela agora. */
  grupos: Record<string, string>;
  /** O teste A/B rodando; ausente (cache antigo) ou null = nenhum. */
  teste?: TesteNoAr | null;
};

/** O que a lista do blog e cada artigo leem além da própria página. */
export type BlogDaLoja = {
  /** Os artigos no ar, do mais novo para o mais velho. */
  artigos: ArtigoNaLista[];
  /** A página do blog no ar, já na versão de hoje; null = não há. */
  moldura: { conteudo: Record<string, unknown>; escondidas: string[] } | null;
};

/** Os endereços que a loja tem: página no ar ou pausada (rascunho não entra) e os antigos, no máximo 500 com os mantidos. */
export type MapaDoSite = {
  paginas: Record<string, "no_ar" | "pausada">;
  redirecionamentos: Record<string, string>;
  /** Endereço antigo que continua abrindo → o caminho de dentro. Quem lê é `enderecosMantidos`. Ausente = nenhum. */
  mantidos?: Record<string, string>;
  /** Caminho → modelo da página. Diz se `/produto` abre produto e quais são a Loja e o Catálogo. */
  modelos: Record<string, string>;
  /** Quando uma destas páginas mudou pela última vez. Ausente no que o cache guardou antes de ela existir. */
  mudouEm?: string;
};

export type FonteDoSite = {
  /** Loja dona do endereço, ligada ou não. */
  lojaDoEndereco(endereco: string): Promise<string | null>;
  /** null = páginas prontas desligadas (`site_enabled`) ou loja sem os dados do site. */
  ajustes(tenantId: string): Promise<AjustesDaLoja | null>;
  /** Só página no ar. */
  pagina(tenantId: string, caminho: string): Promise<Omit<PaginaLida, "grupos"> | null>;
  mapa(tenantId: string): Promise<MapaDoSite>;
  blog(tenantId: string): Promise<BlogDaLoja>;
  /** A Loja publicada, já na versão de hoje; null = não há. */
  loja(tenantId: string): Promise<LojaNoAr | null>;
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
  // Cria a linha na primeira visita: a loja nova nasce com o aviso ligado, e um "sem chave" guardado no cache deixaria a
  // página sem a etiqueta que o mostra. Só com a Jornada ligada.
  return { chave: (await lerSite(tenantId)).chave };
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
    return p && { id: p.id, modelo: p.modelo, publicada: p.publicada, publicadaEm: p.publicadaEm, busca: p.busca, teste: p.teste };
  },
  async mapa(tenantId) {
    const [todas, antigos] = await Promise.all([listarPaginas(tenantId), listarEnderecosAntigos(tenantId)]);
    const paginas = todas.flatMap((p) => (p.situacao === "rascunho" ? [] : [{ ...p, situacao: p.situacao }]));
    return {
      paginas: Object.fromEntries(paginas.map((p) => [p.caminho, p.situacao])),
      ...antigos,
      modelos: Object.fromEntries(paginas.map((p) => [p.caminho, p.modelo])),
      mudouEm: paginas.map((p) => p.atualizadaEm).sort().at(-1),
    };
  },
  async blog(tenantId) {
    const [lidos, pagina] = await Promise.all([artigosNoAr(tenantId), blogNoAr(tenantId)]);
    const naVersao = (modelo: "blog" | "artigo", p: { conteudo: Record<string, unknown>; versaoDoModelo: number }) => {
      const pronto = modeloPronto(modelo);
      return pronto && conteudoNaVersao(pronto, p.conteudo, p.versaoDoModelo);
    };
    const artigos = lidos.flatMap((a) => {
      const campos = naVersao("artigo", { conteudo: a.campos, versaoDoModelo: a.versaoDoModelo });
      return campos ? [{ ...a, campos }] : [];
    });
    const conteudo = pagina && naVersao("blog", pagina);
    return { artigos: resumirArtigos(artigos), moldura: conteudo ? { conteudo, escondidas: pagina.escondidas } : null };
  },
  async loja(tenantId) {
    const lida = await lojaNoAr(tenantId);
    const pronto = lida && modeloPronto("loja");
    const conteudo = pronto && conteudoNaVersao(pronto, lida.conteudo, lida.versaoDoModelo);
    return conteudo ? { caminho: lida.caminho, conteudo, escondidas: lida.escondidas } : null;
  },
  paraABusca: paginasParaABusca,
  async slugsDosGrupos(tenantId, campanhas) {
    const daLoja = await listCampaignGroups(tenantId);
    return linksMestresDasCampanhas(tenantId, daLoja.filter((c) => campanhas.includes(c.id)));
  },
  medidor,
};

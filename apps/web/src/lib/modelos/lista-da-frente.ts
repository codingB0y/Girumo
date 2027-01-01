import "server-only";

import { createHash } from "node:crypto";

import { naFrente } from "@/lib/custom-domains/frente";
import { avisoDaLoja } from "@/lib/jornada/servidor";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { integracaoPelaChave } from "@/lib/stores/site-integrations";
import { lerBrindeDaLoja } from "@/lib/stores/store-product-sync";
import { lerProdutosParaAVersao } from "@/lib/stores/store-products";

import { ajustesDaLoja, mapaDaLoja, medidorDaLoja } from "./cache";
import { mesDeAgora } from "./contexto";
import { enderecosMantidos } from "./endereco-mantido";
import { lojaDaChave, recusa } from "./frente";
import type { MapaDoSite } from "./leitura";
import { modeloPronto } from "./registro";
import { FILHOS } from "./rota-publica";

/**
 * `GET /api/p/site/frente`: quais endereços o site da loja, que está na frente (`frente.ts`), busca aqui. Quem escolhe é
 * `custom_domains.front_paths`, e só sai o que existe agora: o site não pergunta pelo que a Girumo não tem.
 */
const DEPS = {
  integracao: integracaoPelaChave, dominio: getCustomDomain, ajustes: ajustesDaLoja, mapa: mapaDaLoja, modelo: modeloPronto,
  produtos: lerProdutosParaAVersao, brinde: lerBrindeDaLoja, aviso: avisoDaLoja, medidor: medidorDaLoja,
};

export type ListaDaFrente = {
  /** Os endereços em que a Girumo responde no lugar do site da loja: a página, ou o caminho até ela se mudou de endereço. */
  paginas: string[];
  /** Começos de endereço em que a Girumo também responde pelo que o site da loja não tem: `/catalogo/`, ou `/` para tudo. */
  outras: string[];
};

export async function responderLista(req: Request, deps = DEPS): Promise<Response> {
  try {
    const tenantId = await lojaDaChave(req, deps.integracao);
    if (!tenantId) return recusa(401, "chave");
    const site = await deps.dominio(tenantId, "site");
    if (site?.status !== "active") return recusa(409, "dominio");
    const lista = await listaDaFrente(tenantId, site.frontPaths ?? [], deps);
    const versao = lista.paginas.length || lista.outras.length ? await versaoDasPaginas(tenantId, deps) : undefined;
    return Response.json({ ...lista, versao }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.error("[frente] lista não lida");
    return recusa(503, "erro");
  }
}

/**
 * Outra a cada mudança no que as páginas mostram: é por ela que o site da loja sabe se a cópia que guardou ainda vale. O
 * que não está aqui (chat desligado, link de campanha trocado, teste A/B que começou) chega quando a cópia é renovada.
 */
async function versaoDasPaginas(tenantId: string, deps: typeof DEPS): Promise<string> {
  const lido = await Promise.all([
    deps.ajustes(tenantId), deps.mapa(tenantId), deps.produtos(tenantId), deps.brinde(tenantId), deps.aviso(tenantId), deps.medidor(tenantId),
  ]);
  // `{mes}` muda o texto sem nada mudar no banco.
  return createHash("sha256").update(JSON.stringify([...lido, mesDeAgora()])).digest("base64url").slice(0, 16);
}

/** O que a lista lê da loja. */
export type LeiturasDaLista = Pick<typeof DEPS, "ajustes" | "mapa" | "modelo">;

/** A lista de uma loja para os `frontPaths` dela. O painel pergunta aqui de quem é cada endereço (`jornada-paginas.ts`). */
export async function listaDaFrente(tenantId: string, padroes: readonly string[], deps: LeiturasDaLista = DEPS): Promise<ListaDaFrente> {
  // Com as páginas prontas desligadas nada abre aqui: o domínio volta a ser só do site da loja.
  const mapa = padroes.length && (await deps.ajustes(tenantId)) ? await deps.mapa(tenantId) : null;
  return mapa ? listar(padroes, mapa, deps.modelo) : { paginas: [], outras: [] };
}

function listar(padroes: readonly string[], mapa: MapaDoSite, modelo: typeof modeloPronto): ListaDaFrente {
  const outras = padroes.filter((p) => p.endsWith("/*")).map((p) => p.slice(0, -1));
  const escolhido = (c: string) => naFrente(padroes, c);
  const noAr = Object.keys(mapa.paginas).filter((caminho) => {
    const pronto = mapa.paginas[caminho] === "no_ar" ? modelo(mapa.modelos[caminho] ?? "") : null;
    // `/produto` sozinho não é página: leva à vitrine.
    return pronto && !(pronto.modelo.filhos && FILHOS[pronto.modelo.filhos].soDeBaixo);
  });
  const mantidos = enderecosMantidos(mapa, modelo);
  const abertos = new Set([...noAr, ...mantidos.visto.values()].filter(escolhido));
  // O endereço de onde a página saiu: fora da lista, o site da loja voltaria a mostrar a página dele ali.
  const antigos = Object.keys(mapa.redirecionamentos).filter((c) => escolhido(c) && abertos.has(mantidos.destino(mapa.redirecionamentos[c])));
  return { paginas: [...new Set([...abertos, ...antigos])].sort(), outras };
}

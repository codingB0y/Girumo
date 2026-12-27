import "server-only";

import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { podeIndexar, type PaginaDoEditor } from "@/lib/stores/site-paginas";

import { HUB_DO_FEED } from "./blog/feed";
import { fonteDoSite } from "./leitura";
import { dominioDoSiteEm, type DominiosAtivos } from "./publicar";
import { modeloPronto } from "./registro";
import { feedDaLoja, FILHOS } from "./rota-publica";

/**
 * Os buscadores sabem na hora que uma página do domínio da loja mudou, sem esperar a próxima visita deles: IndexNow (Bing,
 * Yandex, Naver e outros; o Google não usa) e, no blog, o hub do feed, por onde o Google lê o artigo novo. Daqui só sai o
 * endereço, e só de página que a loja deixa ou deixava a busca mostrar.
 */
const INDEXNOW = "https://api.indexnow.org/indexnow";
const PRAZO_MS = 8_000;
/** O hub lê o feed assim que é avisado: o tempo de a publicação derrubar o cache em todo lugar. */
const FOLGA_DO_CACHE_MS = 3_000;

/**
 * A chave dos avisos da loja, servida em `/<chave>.txt` no domínio dela: é ali que o buscador confere que quem avisou cuida do
 * site. Pública por desenho, e não diz de que loja é.
 */
export const chaveDosAvisos = (tenantId: string): string => sha256Hex(`indexnow:${tenantId}`).slice(0, 32);

/** A resposta só interessa quando recusa. 202 = recebido, com a chave ainda por conferir. */
async function enviar(para: string, tipo: string, corpo: string): Promise<void> {
  const r = await fetch(para, { method: "POST", headers: { "content-type": tipo }, body: corpo, signal: AbortSignal.timeout(PRAZO_MS) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}

const DEPS = {
  paraABusca: fonteDoSite.paraABusca,
  mapa: fonteDoSite.mapa,
  enviar,
  esperar: (ms: number): Promise<void> => new Promise((pronto) => void setTimeout(pronto, ms)),
};
export type DepsDosAvisos = typeof DEPS;

/** `antes` = a página como estava; `caminho` = onde ela está agora. Lê o que vale agora direto do banco, e não do cache. */
export async function avisarBuscadores(
  tenantId: string, dominios: DominiosAtivos, antes: Pick<PaginaDoEditor, "modelo" | "caminho" | "situacao" | "busca">, caminho: string, deps: DepsDosAvisos = DEPS,
): Promise<void> {
  const modelo = modeloPronto(antes.modelo)?.modelo;
  // Quem vai para a busca são as páginas de baixo dela, e não o caminho dela.
  if (!dominios.site || !modelo || (modelo.filhos && FILHOS[modelo.filhos].soDeBaixo)) return;

  const naBusca = new Set((await deps.paraABusca(tenantId)).map((p) => p.caminho));
  const mudaram = new Set<string>();
  if (antes.situacao === "no_ar" && podeIndexar(antes.busca)) mudaram.add(antes.caminho);
  if (naBusca.has(caminho)) mudaram.add(caminho);
  if (!mudaram.size) return;

  // Artigo que entra, sai ou muda de título muda a lista e o feed.
  const feed = modelo.blog === "lista" || modelo.blog === "artigo" ? feedDaLoja(await deps.mapa(tenantId), modeloPronto) : null;
  const lista = feed && (feed.slice(0, feed.lastIndexOf("/")) || "/");
  if (lista && naBusca.has(lista)) mudaram.add(lista);

  const site = `https://${dominios.site}`;
  const urlList = [...mudaram].filter((c) => dominioDoSiteEm(dominios, c)).map((c) => site + c);
  const avisos: [nome: string, enviado: Promise<void>][] = [];
  if (urlList.length) {
    avisos.push(["IndexNow", deps.enviar(INDEXNOW, "application/json; charset=utf-8", JSON.stringify({ host: dominios.site, key: chaveDosAvisos(tenantId), urlList }))]);
  }
  if (lista && dominioDoSiteEm(dominios, lista)) {
    const doFeed = new URLSearchParams({ "hub.mode": "publish", "hub.url": site + feed }).toString();
    avisos.push(["feed", deps.esperar(FOLGA_DO_CACHE_MS).then(() => deps.enviar(HUB_DO_FEED, "application/x-www-form-urlencoded", doFeed))]);
  }
  await Promise.all(avisos.map(([nome, enviado]) => enviado.catch((e: Error) => console.error(`[site] aviso ${nome} ${tenantId}: ${e.message}`))));
}

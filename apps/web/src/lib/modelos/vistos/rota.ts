import "server-only";

import { hostnameFromHostHeader } from "@/lib/custom-domains/host";
import { textoLimpo } from "@/lib/jornada/medidor/links";
import { hashIp } from "@/lib/pages/analytics";
import { nomeComum } from "@/lib/produtos/tela";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getActiveDomainTenant } from "@/lib/stores/custom-domains";
import { jornadaLigada } from "@/lib/stores/jornada-sites";
import { contarQuemViu, type Vistos } from "@/lib/stores/jornada-vistos";
import { lerProdutoPorSlug } from "@/lib/stores/store-products";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";

import { ajustesDaLoja, lojaDoEndereco, mapaDaLoja, paginaPublicada } from "../cache";
import { paginaDoPedido, pedacos } from "../cadastro-rota";
import { caminhoValido } from "../caminho";
import { MINUTO } from "../porta-da-venda";
import { modeloPronto } from "../registro";
import { acharLoja, paginaDeCima } from "../rota-publica";

/**
 * `GET /api/p/site/vistos?pagina=<endereço>` → `{ agora, hoje }`: quantas pessoas viram o produto daquela página. A loja
 * e o produto saem do endereço publicado, nunca de um id mandado. Só sai o número da frase que a loja escreveu. Abaixo
 * do piso ele sai como 0, para quem só olha não ler o movimento de uma loja pequena (quem inventa visitantes na porta de
 * coleta passa do piso: isso se fecha lá, não aqui). Toda recusa ou falha responde os mesmos zeros.
 */

const PISO_AGORA = 3;
const PISO_HOJE = 10;
const VALIDADE_MS = MINUTO;
const GUARDADAS_MAX = 1000;
/** O mesmo corte da coluna (`journey_events.product`). */
const PRODUTO_MAX = 80;
const ENDERECO_MAX = 500;
const ZEROS: Vistos = { agora: 0, hoje: 0 };

// ponytail: vale por instância; com várias, o mesmo produto pode ser contado uma vez em cada. O Upstash segura os tetos.
export const criarMemoriaDosVistos = () => new Map<string, { vistos: Vistos; ate: number }>();

const DEPS = {
  comBanco: () => USE_SUPABASE,
  lojaDoEndereco,
  donoDoHost: getActiveDomainTenant,
  ajustes: ajustesDaLoja,
  pagina: paginaPublicada,
  mapa: mapaDaLoja,
  modelo: modeloPronto,
  limitar: checkRateLimit,
  ligada: jornadaLigada,
  produtoPorSlug: lerProdutoPorSlug,
  contar: contarQuemViu,
  memoria: criarMemoriaDosVistos(),
  agora: () => Date.now(),
};
export type DepsDosVistos = typeof DEPS;

// `private`: a recusa ou o limite de um visitante não pode virar a resposta dos outros numa CDN.
const responder = (vistos: Vistos, guardar: boolean) =>
  Response.json(vistos, { headers: { "cache-control": guardar ? "private, max-age=60" : "no-store", "x-robots-tag": "noindex" } });

/** null = recusado: os zeros, sem guardar no navegador. */
async function ler(req: Request, deps: DepsDosVistos): Promise<Vistos | null> {
  if (!deps.comBanco() || req.headers.get("sec-fetch-site") === "cross-site") return null;
  const ip = hashIp(req) ?? "sem-ip";
  if (await deps.limitar(`vistos-ip:${hostnameFromHostHeader(req.headers.get("host"))}:${ip}`, 60, MINUTO)) return null;

  const endereco = new URL(req.url).searchParams.get("pagina") ?? "";
  const url = endereco.length <= ENDERECO_MAX ? paginaDoPedido(endereco, req.headers.get("host") ?? "") : null;
  const partes = url && pedacos(url);
  if (!partes || !caminhoValido(partes.caminho)) return null;
  const loja = await acharLoja(req, partes.primeiro, partes.caminho, deps);
  // Endereço que é página por si não é produto.
  if (!loja || Object.hasOwn(loja.mapa.paginas, partes.caminho)) return null;
  const deCima = await paginaDeCima(loja, partes.caminho, deps);
  if (!deCima || deCima === "pausada" || deCima.pagina.modelo !== "produto") return null;

  const { conteudo } = deCima.pagina.publicada;
  const escrita = (campo: string) => String(conteudo[campo] ?? "").trim() !== "";
  const agora = escrita("status_agora");
  const hoje = escrita("status_hoje");
  if (!agora && !hoje) return null;
  // O corte é na saída, não no que fica guardado: a mudança da loja vale na hora.
  const soAsEscritas = (v: Vistos): Vistos => ({ agora: agora ? v.agora : 0, hoje: hoje ? v.hoje : 0 });

  const { tenantId } = loja;
  const chave = `${tenantId}\n${deCima.filho}`;
  const guardado = deps.memoria.get(chave);
  if (guardado && guardado.ate > deps.agora()) return soAsEscritas(guardado.vistos);
  // Só quem vai ao banco gasta o teto da loja.
  if (await deps.limitar(`vistos:${tenantId}`, 600, MINUTO)) return null;

  let vistos = ZEROS;
  if (await deps.ligada(tenantId)) {
    const produto = await deps.produtoPorSlug(tenantId, deCima.filho);
    if (produto && !produto.saiuDoCatalogo) {
      // Com mais de um tamanho a página não tem um SKU só, e a etiqueta grava o nome do dado estruturado.
      const nome = textoLimpo(nomeComum(produto.skus.map((s) => s.nome)), PRODUTO_MAX);
      const lidos = await deps.contar(tenantId, [...new Set([...produto.skus.map((s) => s.sku), nome])].filter(Boolean), new Date(deps.agora()));
      vistos = { agora: lidos.agora >= PISO_AGORA ? lidos.agora : 0, hoje: lidos.hoje >= PISO_HOJE ? lidos.hoje : 0 };
    }
  }
  // Guarda também o zero: slug inventado não vira consulta a cada pedido.
  if (deps.memoria.size >= GUARDADAS_MAX) deps.memoria.delete(deps.memoria.keys().next().value as string);
  deps.memoria.set(chave, { vistos, ate: deps.agora() + VALIDADE_MS });
  return soAsEscritas(vistos);
}

export async function verQuemViu(req: Request, deps: DepsDosVistos = DEPS): Promise<Response> {
  try {
    const vistos = await ler(req, deps);
    return responder(vistos ?? ZEROS, vistos !== null);
  } catch {
    // Sem a mensagem: o erro do banco pode trazer a linha inteira.
    console.error("[vistos] não contou");
    return responder(ZEROS, false);
  }
}

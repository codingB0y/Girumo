import "server-only";

import { textoAte } from "@/lib/chat/api-publica";
import { hashIp } from "@/lib/pages/analytics";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getActiveDomainTenant } from "@/lib/stores/custom-domains";
import { listarItensDoCarrinho } from "@/lib/stores/store-products";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";

import { ajustesDaLoja, lojaDoEndereco, mapaDaLoja, paginaPublicada } from "../cache";
import { outraOrigem, paginaDoPedido, pedacos } from "../cadastro-rota";
import { caminhoValido } from "../caminho";
import { modeloVende } from "../campos";
import { modeloPronto } from "../registro";
import { acharLoja, paginaDeCima, urlDaPagina } from "../rota-publica";
import { conferirSacola, esquemaDoPedido } from "./conferir";

/**
 * `POST /api/p/site/sacola`: o que os SKUs da sacola valem agora. A loja sai do endereço da página publicada, nunca do
 * corpo; preço, estoque e link, da tabela. Não grava nada.
 */
const DEPS = {
  comBanco: () => USE_SUPABASE,
  lojaDoEndereco,
  donoDoHost: getActiveDomainTenant,
  ajustes: ajustesDaLoja,
  pagina: paginaPublicada,
  mapa: mapaDaLoja,
  modelo: modeloPronto,
  limitar: checkRateLimit,
  itens: listarItensDoCarrinho,
};
export type DepsDaSacola = typeof DEPS;

const BYTES_MAX = 4096;
const MINUTO = 60_000;

function json(corpo: unknown, status = 200): Response {
  return Response.json(corpo, { status, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
const erro = (nome: string, status: number) => json({ error: nome }, status);

export async function receberSacola(req: Request, deps: DepsDaSacola = DEPS): Promise<Response> {
  if (!deps.comBanco()) return erro("indisponivel", 503);
  const host = req.headers.get("host") ?? "";
  if (outraOrigem(req.headers.get("origin"), host)) return erro("origem", 403);
  if (Number(req.headers.get("content-length") ?? "0") > BYTES_MAX) return erro("corpo", 413);
  const texto = await textoAte(req, BYTES_MAX).catch(() => null);
  if (texto === null) return erro("corpo", 413);
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return erro("corpo", 400);
  }
  const lido = esquemaDoPedido.safeParse(bruto);
  if (!lido.success) return erro("corpo", 400);

  const url = paginaDoPedido(lido.data.pagina, host);
  const partes = url && pedacos(url);
  if (!partes || !caminhoValido(partes.caminho)) return erro("pagina", 404);
  const { primeiro, caminho } = partes;

  let tenantId = "";
  try {
    const ip = hashIp(req) ?? "sem-ip";
    // Folgado: muita gente divide o IP da operadora, e cada toque no "+" é um pedido.
    if (await deps.limitar(`sacola-ip-geral:${ip}`, 240, MINUTO)) return erro("limite", 429);
    const loja = await acharLoja(req, primeiro, caminho, deps);
    if (!loja) return erro("pagina", 404);
    tenantId = loja.tenantId;
    if (await deps.limitar(`sacola-ip:${tenantId}:${ip}`, 120, MINUTO)) return erro("limite", 429);

    const { paginas } = loja.mapa;
    const naLista = Object.hasOwn(paginas, caminho) ? paginas[caminho] : null;
    const deCima = naLista ? null : await paginaDeCima(loja, caminho, deps);
    const pagina = naLista === "no_ar" ? await deps.pagina(tenantId, caminho) : deCima && deCima !== "pausada" ? deCima.pagina : null;
    const modelo = pagina && deps.modelo(pagina.modelo)?.modelo;
    // Loja que só pôs no ar uma página sem produto não abre o catálogo por aqui.
    if (!modelo || !modeloVende(modelo)) return erro("pagina", 404);

    // O último: endereço inventado não gasta o teto da loja. Bem acima do que um dia de pico pede.
    if (await deps.limitar(`sacola:${tenantId}`, 6000, MINUTO)) return erro("limite", 429);
    const { itens } = lido.data;
    const lidos = await deps.itens(tenantId, itens.map((i) => i.sku));
    return json(conferirSacola(itens, lidos, urlDaPagina(loja.lugar, host, caminho)));
  } catch {
    // Só a loja: o erro do banco pode trazer a linha inteira.
    console.error(`[sacola] ${tenantId}: não conferiu`);
    return erro("indisponivel", 503);
  }
}

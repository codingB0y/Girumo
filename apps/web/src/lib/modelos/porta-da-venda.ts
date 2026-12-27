import "server-only";

import type { z } from "zod";

import { textoAte } from "@/lib/chat/api-publica";
import { hostnameFromHostHeader } from "@/lib/custom-domains/host";
import { hashIp } from "@/lib/pages/analytics";
import type { checkRateLimit } from "@/lib/security/rate-limit";
import type { getActiveDomainTenant } from "@/lib/stores/custom-domains";

import type { ajustesDaLoja, lojaDoEndereco, mapaDaLoja, paginaPublicada } from "./cache";
import { outraOrigem, paginaDoPedido, pedacos } from "./cadastro-rota";
import { caminhoValido } from "./caminho";
import { modeloVende } from "./campos";
import type { modeloPronto } from "./registro";
import { acharLoja, paginaDeCima, urlDaPagina } from "./rota-publica";
import type { Marca } from "./tipos";

/**
 * O começo comum das portas públicas de quem vende numa página-modelo (sacola e frete): mesma origem, corpo estrito e
 * pequeno, teto por IP e a loja pelo endereço da página, nunca pelo corpo.
 */
export type DepsDaPorta = {
  comBanco: () => boolean;
  lojaDoEndereco: typeof lojaDoEndereco;
  donoDoHost: typeof getActiveDomainTenant;
  ajustes: typeof ajustesDaLoja;
  pagina: typeof paginaPublicada;
  mapa: typeof mapaDaLoja;
  modelo: typeof modeloPronto;
  limitar: typeof checkRateLimit;
};

const BYTES_MAX = 4096;
export const MINUTO = 60_000;

export function json(corpo: unknown, status = 200): Response {
  return Response.json(corpo, { status, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
export const erro = (nome: string, status: number) => json({ error: nome }, status);

export type PedidoDaPorta<T> = { dados: T; host: string; primeiro: string; caminho: string };

/** Tudo o que se recusa sem ler nada. `Response` = a recusa pronta. */
export async function lerPedidoDaPorta<T extends { pagina: string }>(
  req: Request, comBanco: () => boolean, esquema: z.ZodType<T>,
): Promise<PedidoDaPorta<T> | Response> {
  if (!comBanco()) return erro("indisponivel", 503);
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
  const lido = esquema.safeParse(bruto);
  if (!lido.success) return erro("corpo", 400);

  const url = paginaDoPedido(lido.data.pagina, host);
  const partes = url && pedacos(url);
  if (!partes || !caminhoValido(partes.caminho)) return erro("pagina", 404);
  return { dados: lido.data, host, ...partes };
}

/**
 * A loja da página, se ela está no ar e vende. `quem.tenantId` é preenchido assim que se sabe a loja, para o log de
 * quem chamou. Lança o que o banco lançar.
 */
export async function lojaQueVende(
  req: Request, p: PedidoDaPorta<unknown>, nome: string, deps: DepsDaPorta, quem: { tenantId: string },
): Promise<{ tenantId: string; ip: string; url: string; marca: Marca } | Response> {
  const { host, primeiro, caminho } = p;
  const ip = hashIp(req) ?? "sem-ip";
  // Folgado: muita gente divide o IP da operadora, e cada toque no "+" é um pedido.
  if (await deps.limitar(`${nome}-ip-geral:${hostnameFromHostHeader(host)}:${ip}`, 240, MINUTO)) return erro("limite", 429);
  const loja = await acharLoja(req, primeiro, caminho, deps);
  if (!loja) return erro("pagina", 404);
  const { tenantId } = loja;
  quem.tenantId = tenantId;
  if (await deps.limitar(`${nome}-ip:${tenantId}:${ip}`, 120, MINUTO)) return erro("limite", 429);

  const { paginas } = loja.mapa;
  const naLista = Object.hasOwn(paginas, caminho) ? paginas[caminho] : null;
  // No endereço mantido também: `paginaDeCima` acha o filho, e a `url` continua a que a visita vê.
  const deCima = naLista ? null : await paginaDeCima(loja, caminho, deps);
  const pagina = naLista === "no_ar" ? await deps.pagina(tenantId, caminho) : deCima && deCima !== "pausada" ? deCima.pagina : null;
  const modelo = pagina && deps.modelo(pagina.modelo)?.modelo;
  // Loja que só pôs no ar uma página sem produto não abre o catálogo por aqui.
  if (!modelo || !modeloVende(modelo)) return erro("pagina", 404);
  return { tenantId, ip, url: urlDaPagina(loja.lugar, host, caminho), marca: loja.marca };
}

import "server-only";

import { createHmac, randomBytes } from "node:crypto";

import { z } from "zod";

import { checkRateLimit } from "@/lib/security/rate-limit";
import { getActiveDomainTenant } from "@/lib/stores/custom-domains";
import { listarItensDoCarrinho } from "@/lib/stores/store-products";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";
import { lerPedidoDeFrete } from "@/lib/stores/yampi-conexoes";
import { YampiErro } from "@/lib/yampi/api";
import { conexaoYampiAtiva } from "@/lib/yampi/conexao";
import { cotarFreteYampi, type OpcaoDeFrete, type PedidoDeFrete } from "@/lib/yampi/frete";

import { ajustesDaLoja, lojaDoEndereco, mapaDaLoja, paginaPublicada } from "../cache";
import { erro, json, lerPedidoDaPorta, lojaQueVende, MINUTO, type DepsDaPorta } from "../porta-da-venda";
import { modeloPronto } from "../registro";
import { conferirSacola, esquemaDoPedido } from "../sacola/conferir";

/**
 * `POST /api/p/site/frete`: CEP e itens → `{ opcoes: [{ nome, preco, prazo }] }`. Lista vazia = "o frete aparece no
 * pagamento". É uma porta pública que usa a credencial da loja e gasta o limite dela na Yampi: a resposta fica 30
 * minutos guardada, a chamada de verdade tem teto próprio e a recusa pausa.
 *
 * O CEP só existe no corpo do pedido e na chamada à Yampi: a chave do que fica guardado é um HMAC, e o log leva só
 * loja, resultado, quantas opções e o tempo (é a linha da prova P10).
 */

const VALIDADE_MS = 30 * MINUTO;
const PAUSA_DA_RECUSA_MS = 30 * MINUTO;
const PAUSA_MAXIMA_MS = 15 * MINUTO;
const GUARDADAS_MAX = 1000;
/** A chave de `pausas` que vale para todas as lojas: o 429 é do IP de saída. */
const TODAS = "*";

// ponytail: vale por instância; com várias, a mesma cotação pode sair uma vez em cada. O Upstash segura os tetos.
export function criarMemoria() {
  return { segredo: randomBytes(32), cache: new Map<string, { opcoes: OpcaoDeFrete[]; ate: number }>(), pausas: new Map<string, number>() };
}
export type MemoriaDoFrete = ReturnType<typeof criarMemoria>;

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
  conexao: conexaoYampiAtiva,
  pedidoDeReferencia: lerPedidoDeFrete,
  cotar: cotarFreteYampi,
  memoria: criarMemoria(),
  agora: () => Date.now(),
};
export type DepsDoFrete = typeof DEPS & DepsDaPorta;

const esquema = z.strictObject({ ...esquemaDoPedido.shape, cep: z.string().regex(/^\d{8}$/) });

const vazio = () => json({ opcoes: [] });

/** O teto das chamadas de verdade, só quando não há nada guardado. A ordem poupa o balde de todas. */
async function semVaga(deps: DepsDoFrete, tenantId: string, ip: string): Promise<boolean> {
  return (
    (await deps.limitar(`frete-chamada-ip:${ip}`, 6, MINUTO)) ||
    (await deps.limitar(`frete-chamada:${tenantId}`, 10, MINUTO)) ||
    // A Yampi conta ~60/min por IP de saída, dividido com os crons. Com o Upstash fora o balde é por instância.
    (await deps.limitar("frete-chamada:todas", 20, MINUTO, { maxSeFalhar: 3 }))
  );
}

async function cotarUmaVez(deps: DepsDoFrete, tenantId: string, chave: string, conexao: Parameters<DepsDoFrete["cotar"]>[0], p: PedidoDeFrete): Promise<OpcaoDeFrete[]> {
  const { memoria } = deps;
  const inicio = deps.agora();
  const registrar = (resultado: string, opcoes: number) =>
    console.log(`[frete] loja=${tenantId} resultado=${resultado} opcoes=${opcoes} ms=${deps.agora() - inicio}`);
  try {
    const opcoes = await deps.cotar(conexao, p);
    registrar(opcoes.length ? "ok" : "sem_opcao", opcoes.length);
    if (memoria.cache.size >= GUARDADAS_MAX) memoria.cache.delete(memoria.cache.keys().next().value as string);
    memoria.cache.set(chave, { opcoes, ate: deps.agora() + VALIDADE_MS });
    return opcoes;
  } catch (e) {
    // Só o status: a mensagem de um erro pode trazer o CEP ou o pedido.
    const status = e instanceof YampiErro ? e.status : null;
    if (status === 429) {
      const espera = (e as YampiErro).retryAfterMs ?? MINUTO;
      memoria.pausas.set(TODAS, deps.agora() + Math.min(espera, PAUSA_MAXIMA_MS));
      registrar("limite", 0);
    } else if (status !== null && status >= 400 && status < 500) {
      memoria.pausas.set(tenantId, deps.agora() + PAUSA_DA_RECUSA_MS);
      registrar(`recusou_${status}`, 0);
    } else {
      registrar(status === 0 ? "demora" : "erro", 0);
    }
    return [];
  }
}

export async function receberFrete(req: Request, deps: DepsDoFrete = DEPS): Promise<Response> {
  const pedido = await lerPedidoDaPorta(req, deps.comBanco, esquema);
  if (pedido instanceof Response) return pedido;

  const quem = { tenantId: "" };
  try {
    const loja = await lojaQueVende(req, pedido, "frete", deps, quem);
    if (loja instanceof Response) return loja;
    const { tenantId, ip, url } = loja;
    if (await deps.limitar(`frete:${tenantId}`, 3000, MINUTO)) return erro("limite", 429);

    const [conexao, pedidoId] = await Promise.all([deps.conexao(tenantId), deps.pedidoDeReferencia(tenantId)]);
    if (!conexao || pedidoId === null) return vazio();

    const { itens, cep } = pedido.dados;
    const lidos = await deps.itens(tenantId, itens.map((i) => i.sku));
    const conferida = conferirSacola(itens, lidos, url);
    // Só o que dá para comprar inteiro, num pagamento só: não existe frete de meia sacola.
    const vendidos = conferida.itens.flatMap((i) => (i.situacao === "ok" || i.situacao === "menos" ? [{ sku: i.sku, quantidade: i.quantidade, preco: i.preco }] : []));
    if (vendidos.length !== itens.length || conferida.pagamentos.length !== 1) return vazio();
    vendidos.sort((a, b) => a.sku.localeCompare(b.sku));

    const { memoria } = deps;
    const chave = createHmac("sha256", memoria.segredo)
      .update(JSON.stringify([tenantId, conexao.alias, pedidoId, cep, vendidos]))
      .digest("base64url");
    const guardada = memoria.cache.get(chave);
    if (guardada && guardada.ate > deps.agora()) return json({ opcoes: guardada.opcoes });
    memoria.cache.delete(chave);

    const pausada = [TODAS, tenantId].some((quemPausou) => (memoria.pausas.get(quemPausou) ?? 0) > deps.agora());
    if (pausada || (await semVaga(deps, tenantId, ip))) return vazio();
    return json({ opcoes: await cotarUmaVez(deps, tenantId, chave, conexao, { pedidoId, cep, itens: vendidos }) });
  } catch {
    console.error(`[frete] ${quem.tenantId}: não consultou`);
    return erro("indisponivel", 503);
  }
}

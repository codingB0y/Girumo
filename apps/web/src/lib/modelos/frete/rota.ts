import "server-only";

import { createHmac, randomBytes } from "node:crypto";

import { after } from "next/server";
import { z } from "zod";

import { checkRateLimit } from "@/lib/security/rate-limit";
import { getActiveDomainTenant } from "@/lib/stores/custom-domains";
import { listarItensDoCarrinho } from "@/lib/stores/store-products";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";
import { guardarMotivoDoFrete, lerPedidoDeFrete } from "@/lib/stores/yampi-conexoes";
import { YampiErro } from "@/lib/yampi/api";
import { conexaoYampiAtiva } from "@/lib/yampi/conexao";
import { cotarFreteYampi, NAO_ENTENDIDA, type OpcaoDeFrete, type PedidoDeFrete } from "@/lib/yampi/frete";

import { ajustesDaLoja, lojaDoEndereco, mapaDaLoja, paginaPublicada } from "../cache";
import { erro, json, lerPedidoDaPorta, lojaQueVende, MINUTO, type DepsDaPorta } from "../porta-da-venda";
import { modeloPronto } from "../registro";
import type { Marca } from "../tipos";
import { conferirSacola, esquemaDoPedido } from "../sacola/conferir";

/**
 * `POST /api/p/site/frete`: CEP e itens → `{ opcoes: [{ nome, preco, prazo, retirada? }] }`. Lista vazia = "o frete
 * aparece no pagamento". A retirada dos Dados da loja entra no fim de toda sacola válida, com ou sem cotação; ela é posta
 * na saída e nunca fica no que se guarda. É uma porta pública que usa a credencial da loja e gasta o limite dela na Yampi: a resposta fica 30
 * minutos guardada, a chamada de verdade tem teto próprio e a recusa pausa.
 *
 * O CEP só existe no corpo do pedido e na chamada à Yampi: a chave do que fica guardado é um HMAC, e o log leva só
 * loja, resultado, quantas opções e o tempo (é a linha da prova P10).
 *
 * Quem pede é anônimo, e o CEP é dele: uma recusa que pode ser do CEP guarda só aquela consulta. A loja para na
 * recusa da credencial (401, 403) ou depois de três consultas diferentes recusadas sem um acerto no meio.
 *
 * Por que a última consulta não saiu fica na conexão da loja (`quote_error`), nas palavras da Yampi já limpas; a que sai
 * apaga. É gravado depois da resposta.
 *
 * **Hoje nenhuma loja tem pedido salvo**, e a resposta é só a retirada: a Yampi recusou o pedido cancelado, o único que a
 * loja podia informar (`system/jornada/F33-frete-no-pagamento.md`).
 */

const VALIDADE_MS = 30 * MINUTO;
const PAUSA_DA_CREDENCIAL_MS = 30 * MINUTO;
/** Recusas de consultas diferentes, sem acerto no meio, que fazem a loja parar um pouco (pedido que a Yampi não aceita). */
const RECUSAS_PARA_PAUSAR = 3;
const PAUSA_DAS_RECUSAS_MS = 5 * MINUTO;
const PAUSA_MAXIMA_MS = 15 * MINUTO;
const GUARDADAS_MAX = 1000;
/** A chave de `pausas` que vale para todas as lojas: o 429 é do IP de saída. */
const TODAS = "*";

// ponytail: vale por instância; com várias, a mesma cotação pode sair uma vez em cada. O Upstash segura os tetos.
export function criarMemoria() {
  return {
    segredo: randomBytes(32),
    cache: new Map<string, { opcoes: OpcaoDeFrete[]; ate: number }>(),
    pausas: new Map<string, number>(),
    recusas: new Map<string, Set<string>>(),
    /** loja → até quando não repetir a linha do teto. */
    tetoAvisado: new Map<string, number>(),
  };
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
  guardarMotivo: guardarMotivoDoFrete,
  depois: (tarefa: () => Promise<unknown>): void => after(tarefa),
  memoria: criarMemoria(),
  agora: () => Date.now(),
};
export type DepsDoFrete = typeof DEPS & DepsDaPorta;

const esquema = z.strictObject({ ...esquemaDoPedido.shape, cep: z.string().regex(/^(?!00)\d{8}$/) });

/** A retirada que o pagamento da loja oferece. A escrita nos Dados da loja toma o lugar dela: é uma só, com o texto da loja. */
const daYampi = (o: OpcaoDeFrete) => o.preco === 0 && /retir/i.test(o.nome);

function comRetirada(opcoes: OpcaoDeFrete[], retirada: Marca["retirada"]) {
  const retiradas = retirada ? [{ nome: retirada.nome, preco: 0, prazo: retirada.prazo || null }] : opcoes.filter(daYampi);
  return [...opcoes.filter((o) => !daYampi(o)), ...retiradas.map((o) => ({ ...o, retirada: true as const }))];
}

const responder = (opcoes: OpcaoDeFrete[], retirada: Marca["retirada"]) => json({ opcoes: comRetirada(opcoes, retirada) });

function registrar(tenantId: string, resultado: string, opcoes: number, ms: number): void {
  console.log(`[frete] loja=${tenantId} resultado=${resultado} opcoes=${opcoes} ms=${ms}`);
}

/** O teto das chamadas de verdade, só quando não há nada guardado. A ordem poupa o balde de todas. */
async function semVaga(deps: DepsDoFrete, tenantId: string, ip: string): Promise<boolean> {
  if (await deps.limitar(`frete-chamada-ip:${ip}`, 6, MINUTO)) return true;
  const cheio =
    (await deps.limitar(`frete-chamada:${tenantId}`, 6, MINUTO)) ||
    // A Yampi conta ~60/min por IP de saída, dividido com os crons. Com o Upstash fora o balde é por instância.
    (await deps.limitar("frete-chamada:todas", 20, MINUTO, { maxSeFalhar: 3 }));
  // Uma linha por minuto e por loja: quem enche o teto não enche o log.
  if (cheio && (deps.memoria.tetoAvisado.get(tenantId) ?? 0) <= deps.agora()) {
    deps.memoria.tetoAvisado.set(tenantId, deps.agora() + MINUTO);
    registrar(tenantId, "teto", 0, 0);
  }
  return cheio;
}

function guardar(deps: DepsDoFrete, chave: string, opcoes: OpcaoDeFrete[]): void {
  const { cache } = deps.memoria;
  if (cache.size >= GUARDADAS_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(chave, { opcoes, ate: deps.agora() + VALIDADE_MS });
}

/** Corre depois da resposta e nunca muda ela. A linha é fixa: o erro do banco pode trazer o que se ia gravar. */
function contarMotivo(deps: DepsDoFrete, tenantId: string, pedidoId: number, motivo: string | null): void {
  const naoGuardou = () => console.warn(`[frete] loja=${tenantId} não guardou o motivo`);
  try {
    deps.depois(() => deps.guardarMotivo(tenantId, pedidoId, motivo).catch(naoGuardou));
  } catch {
    naoGuardou();
  }
}

type Consulta = {
  tenantId: string;
  chave: string;
  /** Loja, pedido e credencial: outro pedido ou reconectar levanta a pausa. */
  alvo: string;
  conexao: Parameters<DepsDoFrete["cotar"]>[0];
  pedido: PedidoDeFrete;
};

async function cotarUmaVez(deps: DepsDoFrete, { tenantId, chave, alvo, conexao, pedido }: Consulta): Promise<OpcaoDeFrete[]> {
  const { memoria } = deps;
  const inicio = deps.agora();
  const anotar = (resultado: string, opcoes: number) => registrar(tenantId, resultado, opcoes, deps.agora() - inicio);
  const contar = (motivo: string | null) => contarMotivo(deps, tenantId, pedido.pedidoId, motivo);
  try {
    const opcoes = await deps.cotar(conexao, pedido);
    anotar(opcoes.length ? "ok" : "sem_opcao", opcoes.length);
    memoria.recusas.delete(alvo);
    guardar(deps, chave, opcoes);
    contar(null);
    return opcoes;
  } catch (e) {
    // Só o status e o motivo já limpo: a mensagem de um erro pode trazer o CEP ou o pedido.
    const status = e instanceof YampiErro ? e.status : null;
    const motivo = e instanceof YampiErro ? e.motivo : null;
    // O 401 já está dito na própria conexão.
    if (status !== null && status !== 401) contar(status === 0 ? "sem resposta" : `HTTP ${status}${motivo ? `: ${motivo}` : ""}`);
    if (status === 429) {
      const espera = (e as YampiErro).retryAfterMs ?? MINUTO;
      memoria.pausas.set(TODAS, deps.agora() + Math.min(espera, PAUSA_MAXIMA_MS));
      anotar("limite", 0);
    } else if (status === NAO_ENTENDIDA || (status !== null && status >= 400 && status < 500)) {
      if (status === 401 || status === 403) memoria.pausas.set(alvo, deps.agora() + PAUSA_DA_CREDENCIAL_MS);
      else {
        guardar(deps, chave, []);
        const recusadas = (memoria.recusas.get(alvo) ?? new Set<string>()).add(chave);
        memoria.recusas.set(alvo, recusadas);
        if (recusadas.size >= RECUSAS_PARA_PAUSAR) {
          memoria.pausas.set(alvo, deps.agora() + PAUSA_DAS_RECUSAS_MS);
          memoria.recusas.delete(alvo);
        }
      }
      anotar(status === NAO_ENTENDIDA ? "outro_formato" : `recusou_${status}`, 0);
    } else {
      anotar(status === 0 ? "demora" : "erro", 0);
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
    const { retirada } = loja.marca;
    if (await deps.limitar(`frete:${tenantId}`, 3000, MINUTO)) return erro("limite", 429);

    const [conexao, pedidoId] = await Promise.all([deps.conexao(tenantId), deps.pedidoDeReferencia(tenantId)]);
    // Sem retirada e sem como cotar, nem os itens são lidos.
    const cota = conexao && pedidoId !== null ? { conexao, pedidoId } : null;
    if (!cota && !retirada) return responder([], retirada);

    const { itens, cep } = pedido.dados;
    const lidos = await deps.itens(tenantId, itens.map((i) => i.sku));
    const conferida = conferirSacola(itens, lidos, url);
    // Só o que dá para comprar inteiro, num pagamento só: não existe frete de meia sacola.
    const vendidos = conferida.itens.flatMap((i) => (i.situacao === "ok" ? [{ sku: i.sku, quantidade: i.quantidade, preco: i.preco }] : []));
    if (vendidos.length !== itens.length || conferida.pagamentos.length !== 1) return json({ opcoes: [] });
    if (!cota) return responder([], retirada);
    vendidos.sort((a, b) => a.sku.localeCompare(b.sku));

    const { memoria } = deps;
    const resumo = (partes: unknown[]) => createHmac("sha256", memoria.segredo).update(JSON.stringify(partes)).digest("base64url");
    const chave = resumo([tenantId, cota.conexao.alias, cota.pedidoId, cep, vendidos]);
    const guardada = memoria.cache.get(chave);
    if (guardada && guardada.ate > deps.agora()) return responder(guardada.opcoes, retirada);
    memoria.cache.delete(chave);

    const alvo = resumo([tenantId, cota.pedidoId, cota.conexao.userTokenSelado]);
    const pausada = [TODAS, alvo].some((qual) => (memoria.pausas.get(qual) ?? 0) > deps.agora());
    if (pausada || (await semVaga(deps, tenantId, ip))) return responder([], retirada);
    const pedida = { pedidoId: cota.pedidoId, cep, itens: vendidos };
    return responder(await cotarUmaVez(deps, { tenantId, chave, alvo, conexao: cota.conexao, pedido: pedida }), retirada);
  } catch {
    console.error(`[frete] ${quem.tenantId}: não consultou`);
    return erro("indisponivel", 503);
  }
}

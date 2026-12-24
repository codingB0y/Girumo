import "server-only";

import { situacoesOuPadrao } from "@/lib/bling/classificar";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { pedidosDoBlingPorId, type PedidoDoBling } from "@/lib/stores/jornada-pedidos";
import { vendasSemLinha, type VendaSemLinha } from "@/lib/stores/jornada-vendas";

import { abrirLote, dadoRecusado, DEPS_DO_BLING, gravarPedidoDoBling, type DepsDoBling, type LoteDoBling } from "./bling";
import type { Tarefa } from "./rodada";

/**
 * Tarefa `vendas`: toda venda de `orders` dos últimos 90 dias que a Jornada ainda não tem. Sem cursor de propósito: a
 * venda lançada hoje com data da semana passada ficaria para trás de um. Pega também a do Bling que a outra tarefa
 * ainda não viu, e vai com o id do Bling, para cair na mesma linha.
 */

const DIA_MS = 24 * 3_600_000;
const JANELA_DIAS = 90;
const LOTE = 200;

export type DepsDasVendas = DepsDoBling & {
  semLinha: typeof vendasSemLinha;
  pedidosPorId: typeof pedidosDoBlingPorId;
};

async function gravarManual(deps: DepsDasVendas, tenantId: string, v: VendaSemLinha, telefonesDaLoja: ReadonlySet<string>): Promise<void> {
  const chave = chaveDoTelefone(v.telefone);
  // A vendedora digitou o telefone: é porta de digitação, que não junta nem toma.
  const pessoaId = !chave || telefonesDaLoja.has(chave) ? null : await deps.identificar(tenantId, {
    visitante: null, visita: null, chaves: [{ tipo: "telefone", valor: chave }], via: "cadastro", leadId: v.leadId, quando: v.em,
  });
  await deps.gravarVenda(tenantId, { fonte: { orderId: v.orderId }, situacao: "paga", em: v.em, valor: v.valor, telefone: v.telefone, pessoaId });
}

export function criarTarefaVendas(deps: DepsDasVendas = { ...DEPS_DO_BLING, semLinha: vendasSemLinha, pedidosPorId: pedidosDoBlingPorId }): Tarefa {
  return {
    fonte: "vendas",
    prazoMs: 60_000,
    async rodar(c) {
      let desde = new Date(c.agora.getTime() - JANELA_DIAS * DIA_MS);
      const vistas = new Set<string>();
      let comum: Pick<LoteDoBling, "agora" | "situacoes" | "telefonesDaLoja"> | null = null;
      let feitas = 0;
      let recusadas = 0;
      while (!c.acabou()) {
        const pagina = await deps.semLinha(c.tenantId, desde, LOTE);
        // As recusadas continuam faltando e voltam na página seguinte.
        const novas = pagina.filter((v) => !vistas.has(v.orderId));
        if (novas.length === 0) break;
        comum ??= {
          agora: c.agora,
          situacoes: situacoesOuPadrao((await deps.conexao(c.tenantId))?.situations ?? []),
          telefonesDaLoja: new Set(await deps.telefonesDaLoja(c.tenantId)),
        };
        const doBling = await deps.pedidosPorId(c.tenantId, novas.flatMap((v) => (v.blingOrderId === null ? [] : [v.blingOrderId])));
        const pedidos = new Map<number, PedidoDoBling>(doBling.map((p) => [p.id, p]));
        const lote = await abrirLote(deps, c.tenantId, doBling, comum);
        for (const v of novas) {
          if (c.acabou()) break;
          vistas.add(v.orderId);
          const pedido = v.blingOrderId === null ? undefined : pedidos.get(v.blingOrderId);
          try {
            if (pedido) await gravarPedidoDoBling(deps, c.tenantId, pedido, lote);
            else await gravarManual(deps, c.tenantId, v, comum.telefonesDaLoja);
            feitas += 1;
          } catch (e) {
            if (!dadoRecusado(e)) throw e;
            recusadas += 1;
            console.warn(`[jornada/cron] vendas loja ${c.tenantId}: venda ${v.orderId} recusada`);
          }
        }
        if (pagina.length < LOTE) break;
        desde = pagina[pagina.length - 1].em;
      }
      const aviso = recusadas === 0 ? null : recusadas === 1 ? "1 venda não pôde ser lida." : `${recusadas} vendas não puderam ser lidas.`;
      return { feitas, aviso };
    },
  };
}

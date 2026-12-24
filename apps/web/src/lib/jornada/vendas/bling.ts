import "server-only";

import { baseDaSituacao, horaDoPedido, situacoesOuPadrao } from "@/lib/bling/classificar";
import type { SituacaoBling } from "@/lib/bling/tipos";
import { situacaoDoBling } from "@/lib/jornada/situacao";
import type { ChaveDePessoa } from "@/lib/jornada/tipos";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { lerConexao, type StatusConexao } from "@/lib/stores/bling-conexoes";
import { lerContatosPorIds, type ContatoGuardado } from "@/lib/stores/bling-contatos";
import { vendasConhecidas } from "@/lib/stores/jornada-detalhe";
import * as pedidos from "@/lib/stores/jornada-pedidos";
import type { Esquecimentos, PedidoDoBling, PontoDaLeitura, VendaEmOrders } from "@/lib/stores/jornada-pedidos";
import { lerSite } from "@/lib/stores/jornada-sites";
import { gravarVenda } from "@/lib/stores/jornada-vendas";
import { identificar } from "@/lib/stores/jornada-visitas";

import { precisaDoDetalhe } from "./detalhe-regras";
import type { Tarefa } from "./rodada";

/**
 * Tarefa `bling`: o que mudou em `bling_orders` vira venda da Jornada. Só lê o que a sincronização já guardou; nunca
 * chama a API do Bling. Cursor: `<updated_at>|<id do pedido>`, no texto exato do banco (microssegundos).
 */

const LOTE = 100;
/** `updated_at` sai do relógio de quem grava, antes de gravar: a linha mais nova que isto ainda pode ter vizinha a caminho. */
const ASSENTAR_MS = 2 * 60_000;
const HASH_RE = /^[0-9a-f]{64}$/;

export type DepsDoBling = {
  conexao: (tenantId: string) => Promise<{ status: StatusConexao; situations: SituacaoBling[] } | null>;
  telefonesDaLoja: (tenantId: string) => Promise<string[]>;
  pedidosDepois: typeof pedidos.pedidosDoBlingDepois;
  contatos: (tenantId: string, ids: readonly number[]) => Promise<ContatoGuardado[]>;
  orders: typeof pedidos.vendasEmOrders;
  conhecidas: typeof vendasConhecidas;
  esquecimentos: typeof pedidos.lerEsquecimentos;
  identificar: typeof identificar;
  gravarVenda: typeof gravarVenda;
};

export const DEPS_DO_BLING: DepsDoBling = {
  conexao: lerConexao,
  telefonesDaLoja: async (tenantId) => (await lerSite(tenantId)).telefonesDaLoja,
  pedidosDepois: pedidos.pedidosDoBlingDepois,
  contatos: lerContatosPorIds,
  orders: pedidos.vendasEmOrders,
  conhecidas: vendasConhecidas,
  esquecimentos: pedidos.lerEsquecimentos,
  identificar,
  gravarVenda,
};

/** O que os pedidos de um lote precisam, lido de uma vez. */
export type LoteDoBling = {
  agora: Date;
  situacoes: readonly SituacaoBling[];
  telefonesDaLoja: ReadonlySet<string>;
  contatos: ReadonlyMap<number, ContatoGuardado>;
  orders: ReadonlyMap<string, VendaEmOrders>;
  /** As que a Jornada já tem. */
  conhecidas: Awaited<ReturnType<typeof vendasConhecidas>>;
  esquecimentos: Esquecimentos;
};

export async function abrirLote(
  deps: DepsDoBling,
  tenantId: string,
  lidos: PedidoDoBling[],
  comum: Pick<LoteDoBling, "agora" | "situacoes" | "telefonesDaLoja">,
): Promise<LoteDoBling> {
  const semNulos = <T>(v: (T | null)[]) => [...new Set(v.filter((x): x is T => x !== null))];
  const [contatos, orders, conhecidas, esquecimentos] = await Promise.all([
    deps.contatos(tenantId, semNulos(lidos.map((p) => p.contatoId))),
    deps.orders(tenantId, semNulos(lidos.map((p) => p.orderId))),
    deps.conhecidas(tenantId, lidos.map((p) => p.id)),
    deps.esquecimentos(tenantId),
  ]);
  return { ...comum, contatos: new Map(contatos.map((c) => [c.blingContactId, c])), orders, conhecidas, esquecimentos };
}

/** O telefone que diz quem é a pessoa. O de enfeite (oito dígitos iguais) é de todo mundo, e o da loja é o do balcão. */
export function telefoneDePessoa(telefone: string | null | undefined, telefonesDaLoja: ReadonlySet<string>): string | null {
  const chave = chaveDoTelefone(telefone);
  return chave && !/(\d)\1{7}$/.test(chave) && !telefonesDaLoja.has(chave) ? chave : null;
}

function foiEsquecida(p: PedidoDoBling, em: Date, e: Esquecimentos): boolean {
  const contato = p.contatoId === null ? undefined : e.contatos.get(p.contatoId);
  // Pedido antigo do mesmo contato, que só chegou agora: é da história que ela mandou apagar. Compra nova é outra.
  return e.pedidos.has(p.id) || (p.orderId !== null && e.orders.has(p.orderId)) || (contato !== undefined && em.getTime() <= Date.parse(contato));
}

/**
 * Sem telefone nem e-mail ("Consumidor final") não há pessoa. Com o telefone da própria loja também não: é o cadastro
 * de balcão, e o id dele no Bling juntaria todo mundo que comprou sem se identificar.
 */
function chavesDoContato(c: ContatoGuardado | undefined, telefonesDaLoja: ReadonlySet<string>): ChaveDePessoa[] {
  if (!c) return [];
  const daLoja = chaveDoTelefone(c.phone);
  if (daLoja && telefonesDaLoja.has(daLoja)) return [];
  const telefone = telefoneDePessoa(c.phone, telefonesDaLoja);
  const chaves: ChaveDePessoa[] = [];
  if (telefone) chaves.push({ tipo: "telefone", valor: telefone });
  for (const em of c.metaHashes.em ?? []) if (HASH_RE.test(em)) chaves.push({ tipo: "email", valor: em });
  return chaves.length > 0 ? [...chaves, { tipo: "bling", valor: String(c.blingContactId) }] : [];
}

export async function gravarPedidoDoBling(deps: DepsDoBling, tenantId: string, p: PedidoDoBling, lote: LoteDoBling): Promise<void> {
  // Está em `orders`: é venda, diga o que disser `kind`. O Bling grava a ligação antes de `kind`, e a volta que cai no
  // meio reagenda o pedido com o `kind` antigo.
  const venda = p.orderId ? lote.orders.get(p.orderId) : undefined;
  const tipo = venda ? "venda" : p.tipo;
  if (tipo === null) return;
  const { situacao, cria } = situacaoDoBling(tipo, p.situacaoId === null ? null : baseDaSituacao(p.situacaoId, lote.situacoes));
  // Valor e data de uma venda saem de `orders`; sem a linha lá (a loja apagou), vale o pedido.
  const valor = venda?.valor ?? p.total;
  if (!cria || valor === null || !(valor > 0)) {
    await deps.gravarVenda(tenantId, { fonte: { blingOrderId: p.id }, situacao });
    return;
  }
  const em = venda?.em ?? (p.vendaEm ? new Date(p.vendaEm) : horaDoPedido(p.dia, new Date(p.vistoEm), lote.agora));
  const contato = p.contatoId === null ? undefined : lote.contatos.get(p.contatoId);
  const esquecida = foiEsquecida(p, em, lote.esquecimentos);
  const telefone = contato?.phone ?? venda?.telefone;
  // Quem pediu para ser esquecida não volta porque o pedido mudou.
  const chaves = esquecida ? [] : chavesDoContato(contato, lote.telefonesDaLoja);
  const pessoaId = chaves.length === 0 ? null : await deps.identificar(tenantId, {
    visitante: null, visita: null, chaves, via: "bling", leadId: venda?.leadId ?? null, quando: em,
  });
  // Só com o contato lido se sabe que a venda não é de ninguém: o pedido pode ter passado de uma cliente para o balcão.
  const semPessoa = !esquecida && contato !== undefined && chaves.length === 0;
  const serve = !esquecida && !semPessoa && telefoneDePessoa(telefone, lote.telefonesDaLoja) !== null;
  await deps.gravarVenda(tenantId, {
    fonte: venda && p.orderId ? { blingOrderId: p.id, orderId: p.orderId } : { blingOrderId: p.id },
    situacao, em, valor, telefone: serve ? telefone : null, pessoaId, ...(semPessoa ? { semPessoa } : {}),
    // O passo do fim da sincronização do Bling (`detalhe.ts`) lê os itens e o código.
    ...(!esquecida && tipo !== "excluido" && precisaDoDetalhe(lote.conhecidas.get(p.id), em, lote.agora) ? { detalhePendente: true } : {}),
  });
}

/** O banco recusou o dado, e recusaria sempre: pular, senão a fila inteira para nele. */
export function dadoRecusado(e: unknown): boolean {
  return e instanceof Error && /^(?:venda_invalida|journey_identify: P0001)$/.test(e.message);
}

const paraCursor = (p: PedidoDoBling): string => `${p.mudouEm}|${p.id}`;
function lerCursor(cursor: string | null): PontoDaLeitura | null {
  const m = /^(\d{4}-\d{2}-\d{2}T[\d:.+Z-]+)\|(\d+)$/.exec(cursor ?? "");
  return m ? { em: m[1], id: Number(m[2]) } : null;
}

export function criarTarefaBling(deps: DepsDoBling = DEPS_DO_BLING): Tarefa {
  return {
    fonte: "bling",
    prazoMs: 80_000,
    async rodar(c) {
      const conexao = await deps.conexao(c.tenantId);
      if (!conexao) return { feitas: 0, aviso: null };
      const comum = {
        agora: c.agora,
        situacoes: situacoesOuPadrao(conexao.situations),
        telefonesDaLoja: new Set(await deps.telefonesDaLoja(c.tenantId)),
      };
      const ate = new Date(c.agora.getTime() - ASSENTAR_MS);
      let ponto = lerCursor(c.cursor);
      let feitas = 0;
      let recusados = 0;
      while (!c.acabou()) {
        const lidos = await deps.pedidosDepois(c.tenantId, ponto, ate, LOTE);
        if (lidos.length === 0) break;
        const lote = await abrirLote(deps, c.tenantId, lidos, comum);
        let ultimo: PedidoDoBling | null = null;
        try {
          for (const p of lidos) {
            if (c.acabou()) break;
            try {
              await gravarPedidoDoBling(deps, c.tenantId, p, lote);
              feitas += 1;
            } catch (e) {
              if (!dadoRecusado(e)) throw e;
              recusados += 1;
              console.warn(`[jornada/cron] bling loja ${c.tenantId}: pedido ${p.id} recusado`);
            }
            ultimo = p;
          }
        } finally {
          if (ultimo) await c.avancar(paraCursor(ultimo));
        }
        if (ultimo) ponto = { em: ultimo.mudouEm, id: ultimo.id };
        if (lidos.length < LOTE) break;
      }
      const avisos = [
        conexao.status === "reconectar" ? "O Bling precisa ser conectado de novo." : null,
        recusados > 0 ? (recusados === 1 ? "1 pedido do Bling não pôde ser lido." : `${recusados} pedidos do Bling não puderam ser lidos.`) : null,
      ].filter(Boolean);
      return { feitas, aviso: avisos.length > 0 ? avisos.join(" ") : null };
    },
  };
}

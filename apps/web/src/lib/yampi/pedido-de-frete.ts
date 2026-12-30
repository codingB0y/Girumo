import "server-only";

import { precoDeVenda } from "@/lib/modelos/sacola/conferir";
import { listarCatalogo } from "@/lib/stores/store-products";
import { salvarPedidoDeFrete } from "@/lib/stores/yampi-conexoes";

import { yampiGet, YampiErro } from "./api";
import { conexaoYampiAtiva } from "./conexao";
import { cotarFreteYampi, NAO_ENTENDIDA } from "./frete";
import type { ConexaoYampi } from "./tipos";

/**
 * O pedido de teste do frete (M9b): a loja informa um pedido dela, já cancelado, e ele só é gravado depois de uma
 * consulta de frete de verdade. O pedido é lido antes e depois: a linha de log diz se a consulta mexe nele.
 *
 * A leitura traz dado de quem comprou (no teste, da própria loja): fica na memória só para comparar. Nada dela vai
 * para log, resposta ou banco, e o erro do provedor também não (a mensagem traz o caminho, com o id).
 */

export type FalhaDoPedido =
  | "numero_invalido" | "sem_conexao" | "sem_produto" | "nao_achado" | "nao_cancelado"
  | "sem_opcao" | "recusou" | "yampi_fora" | "credencial" | "conexao_mudou";
export type ResultadoDoPedido = { ok: true; salvo: boolean; opcoes?: number } | { ok: false; falha: FalhaDoPedido };

/** CEPs públicos (praça e avenida centrais): o segundo entra se o pedido já for do primeiro. */
const CEPS = ["01001000", "20040002"] as const;
const CANCELADO = new Set(["cancelled", "canceled"]);
const INCLUIR = "status,items,shipping_address";
/** O código interno cabe aqui; o número que o painel mostra é maior e só se acha na lista. */
const ID_MAX_DIGITOS = 12;

type Objeto = Record<string, unknown>;
const objeto = (v: unknown): Objeto => (v && typeof v === "object" ? (v as Objeto) : {});
/** A Yampi embrulha relação em `{ data }`. */
const desembrulha = (v: unknown): unknown => ("data" in objeto(v) ? objeto(v).data : v);

const situacao = (p: Objeto) => String(objeto(desembrulha(p.status)).alias ?? "");
const endereco = (p: Objeto) => objeto(desembrulha(p.shipping_address));
const itens = (p: Objeto) => {
  const lista = desembrulha(p.items);
  return (Array.isArray(lista) ? lista : []).map((i) => `${String(objeto(i).sku_id)}x${String(objeto(i).quantity)}`).sort().join();
};

const CAMPOS: [nome: string, ler: (p: Objeto) => unknown][] = [
  ["total", (p) => p.value_total],
  ["frete", (p) => [p.value_shipment, p.shipment_service]],
  ["endereco", endereco],
  ["itens", itens],
  ["situacao", situacao],
  ["atualizado_em", (p) => p.updated_at],
];
const oQueMudou = (antes: Objeto, depois: Objeto) =>
  CAMPOS.filter(([, ler]) => JSON.stringify(ler(antes)) !== JSON.stringify(ler(depois))).map(([nome]) => nome);

async function lerPorId(conexao: ConexaoYampi, id: number): Promise<Objeto | null> {
  const r = await yampiGet<{ data?: unknown }>(conexao, `/orders/${id}`, { include: INCLUIR });
  const p = objeto(r?.data);
  return Number(p.id) === id ? p : null;
}

/** Pelo número que o painel mostra (procurado na lista) ou pelo código interno. */
async function acharPedido(conexao: ConexaoYampi, digitado: string): Promise<number | null> {
  // `q` pode ser ignorado pela Yampi: só vale o item cujo número ou id bate.
  const r = await yampiGet<{ data?: unknown }>(conexao, "/orders", { q: digitado, limit: 50 });
  const lista = (Array.isArray(r?.data) ? r.data : []).map(objeto);
  // O número é o que a loja vê: ele vale mais que um código interno igual.
  const achado = lista.find((p) => String(p.number) === digitado) ?? lista.find((p) => String(p.id) === digitado);
  if (achado) return Number(achado.id) || null;
  return digitado.length <= ID_MAX_DIGITOS ? Number(digitado) : null;
}

function falhaDaYampi(e: unknown): FalhaDoPedido {
  if (!(e instanceof YampiErro)) throw e;
  if (e.status === 401) return "credencial";
  if (e.status === NAO_ENTENDIDA) return "sem_opcao";
  return e.status === 0 || e.status === 429 || e.status >= 500 ? "yampi_fora" : "recusou";
}

export async function informarPedidoDeFrete(tenantId: string, entrada: string): Promise<ResultadoDoPedido> {
  const digitado = entrada.replace(/[\s#]/g, "");
  if (digitado && !/^[1-9]\d{0,19}$/.test(digitado)) return { ok: false, falha: "numero_invalido" };
  const conexao = await conexaoYampiAtiva(tenantId);
  if (!conexao) return { ok: false, falha: "sem_conexao" };
  if (!digitado) {
    const limpou = await salvarPedidoDeFrete(tenantId, conexao.userTokenSelado, null);
    return limpou ? { ok: true, salvo: false } : { ok: false, falha: "conexao_mudou" };
  }

  const inicio = Date.now();
  let opcoes = 0;
  let mudou = "-";
  const fim = <T extends ResultadoDoPedido>(r: T): T => {
    console.log(`[frete/pedido] loja=${tenantId} resultado=${r.ok ? "ok" : r.falha} opcoes=${opcoes} mudou=${mudou} ms=${Date.now() - inicio}`);
    return r;
  };
  const falhou = (falha: FalhaDoPedido) => fim({ ok: false as const, falha });

  const produto = (await listarCatalogo(tenantId)).produtos.find((p) => p.temEstoque);
  if (!produto) return falhou("sem_produto");

  let id: number | null;
  let antes: Objeto | null;
  try {
    id = await acharPedido(conexao, digitado);
    antes = id === null ? null : await lerPorId(conexao, id);
  } catch (e) {
    if (e instanceof YampiErro && e.status === 404) return falhou("nao_achado");
    return falhou(falhaDaYampi(e));
  }
  if (id === null || !antes) return falhou("nao_achado");
  if (!CANCELADO.has(situacao(antes))) return falhou("nao_cancelado");

  const doPedido = String(endereco(antes).zipcode ?? endereco(antes).zip_code ?? "").replace(/\D/g, "");
  try {
    const cotadas = await cotarFreteYampi(conexao, {
      pedidoId: id,
      cep: doPedido === CEPS[0] ? CEPS[1] : CEPS[0],
      itens: [{ sku: produto.sku, quantidade: 1, preco: precoDeVenda(produto) }],
    });
    opcoes = cotadas.length;
  } catch (e) {
    return falhou(falhaDaYampi(e));
  }

  // A segunda leitura que falha não desfaz a cotação que deu certo.
  const depois = await lerPorId(conexao, id).catch(() => null);
  mudou = depois ? oQueMudou(antes, depois).join() || "nada" : "nao_lido";
  if (opcoes === 0) return falhou("sem_opcao");
  if (!(await salvarPedidoDeFrete(tenantId, conexao.userTokenSelado, id))) return falhou("conexao_mudou");
  return fim({ ok: true, salvo: true, opcoes });
}

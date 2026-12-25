// apps/web/src/lib/jornada/pessoas.ts
import { z } from "zod";

import { BUSCA_MAXIMA } from "@/lib/painel/busca-de-contato";
import type { Periodo } from "@/lib/resultados/periodo-anuncios";

import { conferir, contagem, lerPedidoDoRelatorio, numero, type PedidoLido } from "./relatorio";
import { certezaDaVia, type Certeza, type ChaveDoFunil, type ViaDaLigacao } from "./tipos";

/**
 * As pessoas da Jornada: a lista (`journey_people_page`) e a ficha (`journey_person`). Puro: a tela importa daqui.
 *
 * Pessoa `anonima` é um navegador que ainda não disse quem é. O `id` dela é o do visitante, e a ficha abre com ele; unir
 * e esquecer são só de quem tem `anonima: false`.
 */

export const FILTROS = [
  "todos", "sem_origem", "comprou", "voltou", "parou_1", "parou_2", "parou_3", "parou_4", "parou_5",
] as const;
/**
 * `parou_N`: chegou na faixa N do funil e não na seguinte. `voltou`: tem visita medida em mais de um dia, a última no
 * período. `sem_origem`: tem pedido do período sem origem nenhuma (o `sem` de `tipos`). A lista vem da data mais nova
 * para a mais antiga; em `sem_origem`, do maior `vendido` para o menor.
 */
export type FiltroDePessoas = (typeof FILTROS)[number];

const tipo = z.enum(["pago", "organico", "grupo", "direto", "indefinido"]).nullable();
const certeza = z.enum(["confirmada", "telefone", "declarada", "nenhuma"]);
const texto = z.string().nullable();
const quando = z.string().min(10);
const via = z
  .enum(["cadastro", "chat", "formulario", "codigo", "conversa", "yampi", "instagram", "bling", "retroativo"])
  .nullable();

const pessoaSchema = z.object({
  id: z.string(),
  anonima: z.boolean(),
  nome: texto,
  telefone: texto,
  codigo: texto, // o do navegador mais recente
  // De onde veio a visita medida mais nova que não é direta, até o fim do período, em qualquer funil.
  tipo, canal: texto, campanha: texto,
  via, // como essa visita foi ligada à pessoa; a `certeza` sai daqui
  faixa: z.number().int().positive().nullable(), // até onde chegou no funil, contando de 1; null = sem visita medida
  visitas: contagem, // no período
  primeira: quando.nullable(),
  ultima: quando, // a última visita ou o último pedido
  pedidos: contagem, // no período: abertos e pagos
  vendido: numero, // no período: só os pagos
});

const paginaSchema = z.object({ pessoas: z.array(pessoaSchema), proxima: texto });

const creditoSchema = z.object({
  via: z.enum(["visita", "recompra", "grupo", "declarada", "nenhuma", "anuncio"]),
  certeza, visitaId: texto, tipo, canal: texto, campanha: texto, conjunto: texto, anuncio: texto, palavra: texto, pagina: texto,
});

const fichaSchema = z.object({
  id: z.string(),
  anonima: z.boolean(),
  nome: texto,
  telefone: texto,
  temEmail: z.boolean(),
  codigos: z.array(z.string()),
  aparelhos: z.array(z.string()),
  desde: quando,
  // As 200 mais novas, da mais nova para a mais velha.
  visitas: z.array(
    z.object({
      id: z.string(), em: quando, ate: quando,
      medida: z.boolean(), // false: montada depois, de um cadastro ou aviso; dá crédito e não conta como visita
      superficie: z.string(), entrada: texto,
      tipo, canal: texto, campanha: texto, conjunto: texto, anuncio: texto, palavra: texto,
      via,
      fez: z.array(z.string()), paginas: z.array(z.string()), produtos: z.array(z.string()),
      contato: quando.nullable(), whatsapp: quando.nullable(), sacola: quando.nullable(), pagamento: quando.nullable(),
      cidade: texto, estado: texto,
    }),
  ),
  // WhatsApp do atendimento, as 200 mais novas. Nunca o texto. Ausente enquanto a migração não chegou.
  conversas: z
    .array(z.object({ em: quando, numero: z.string(), resposta: contagem.nullable(), semResposta: z.boolean() }))
    .default([]),
  grupos: z.array(z.object({ em: quando, grupo: texto })),
  // Os 200 mais novos, do mais novo para o mais velho.
  pedidos: z.array(
    z.object({
      id: z.string(), // a venda na Jornada
      pedidoId: texto, // `orders.id`, que `POST /api/vendas/[id]/origem` (V3) recebe; null enquanto não é venda na Girumo
      em: quando, valor: numero,
      situacao: z.enum(["aberta", "paga", "cancelada"]),
      origem: z.enum(["bling", "yampi", "manual"]),
      primeira: z.boolean().nullable(),
      contada: texto, // o que a cliente respondeu em "Como conheceu a loja?"
      itens: z
        .array(z.object({ nome: texto, sku: texto, quantidade: numero.nullable(), preco: numero.nullable() }))
        .nullable(),
      ultimo: creditoSchema.nullable(), primeiro: creditoSchema.nullable(),
    }),
  ),
});

type ComCerteza<T extends { via: ViaDaLigacao | null }> = T & { certeza: Certeza };
/** A regra é uma só, a de `certezaDaVia`: o banco manda a via. */
const comCerteza = <T extends { via: ViaDaLigacao | null }>(x: T): ComCerteza<T> => ({ ...x, certeza: certezaDaVia(x.via) });

export type PessoaNaLista = ComCerteza<z.infer<typeof pessoaSchema>>;
/** `proxima` volta em `depois`; null na última página. */
export type PaginaDePessoas = { pessoas: PessoaNaLista[]; proxima: string | null };
type FichaCrua = z.infer<typeof fichaSchema>;
export type FichaDaPessoa = Omit<FichaCrua, "visitas"> & { visitas: ComCerteza<FichaCrua["visitas"][number]>[] };
/** Corpo de `GET` e de `POST /api/jornada/pessoas`. */
export type RespostaDePessoas = PaginaDePessoas & { periodo: Periodo };
/** Corpo de `GET /api/jornada/pessoas/[id]`. O `id` pode ser outro: a pessoa que foi unida abre a que ficou. */
export type RespostaDaFicha = { pessoa: FichaDaPessoa };

export function lerPaginaDePessoas(bruto: unknown): PaginaDePessoas {
  const p = conferir(paginaSchema, bruto, "pessoas");
  return { ...p, pessoas: p.pessoas.map(comCerteza) };
}

export function lerFicha(bruto: unknown): FichaDaPessoa | null {
  if (bruto === null) return null;
  const f = conferir(fichaSchema, bruto, "pessoa");
  return { ...f, visitas: f.visitas.map(comCerteza) };
}

export type PedidoDePessoas = {
  periodo: Periodo; funil: ChaveDoFunil; filtro: FiltroDePessoas; busca: string | null; depois: string | null; limite: number;
};
const LIMITE_PADRAO = 50;
const LIMITE_MAXIMO = 100;
const CURSOR = /^\d{1,17}_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * `?de=&ate=&funil=&filtro=&depois=&limite=`. O que se busca (nome, telefone inteiro ou código) é dado pessoal e não
 * anda em URL: vem à parte, do corpo do `POST` (`lerBuscaDePessoas`).
 */
export function lerPedidoDePessoas(busca: URLSearchParams, agora: Date, q = ""): PedidoLido<PedidoDePessoas> {
  if (busca.has("q")) return { ok: false, erro: "A busca vai no corpo do pedido, não no endereço." };
  const lido = lerPedidoDoRelatorio(busca, agora);
  if (!lido.ok) return lido;
  const filtro = FILTROS.find((f) => f === (busca.get("filtro") ?? "todos"));
  if (!filtro) return { ok: false, erro: "Filtro inválido." };
  const termo = q.trim();
  if (termo.length > BUSCA_MAXIMA) return { ok: false, erro: `Busca longa demais: até ${BUSCA_MAXIMA} caracteres.` };
  const depois = busca.get("depois");
  if (depois !== null && !CURSOR.test(depois)) return { ok: false, erro: "Página inválida." };
  const limite = Number(busca.get("limite") ?? LIMITE_PADRAO);
  if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_MAXIMO) {
    return { ok: false, erro: `Limite inválido: de 1 a ${LIMITE_MAXIMO}.` };
  }
  const { periodo, funil } = lido.pedido;
  return { ok: true, pedido: { periodo, funil, filtro, busca: termo || null, depois, limite } };
}

const corpoSchema = z.strictObject({
  de: z.string().optional(), ate: z.string().optional(), funil: z.string().optional(), filtro: z.string().optional(),
  depois: z.string().nullish(), limite: z.number().optional(), q: z.string(),
});
/** Corpo de `POST /api/jornada/pessoas`: os mesmos campos do `GET`, mais `q`. */
export type BuscaDePessoas = z.infer<typeof corpoSchema>;

export function lerBuscaDePessoas(corpo: unknown, agora: Date): PedidoLido<PedidoDePessoas> {
  const lido = corpoSchema.safeParse(corpo);
  if (!lido.success) return { ok: false, erro: "Busca inválida." };
  const { q, ...campos } = lido.data;
  const busca = new URLSearchParams();
  for (const [nome, valor] of Object.entries(campos)) if (valor != null) busca.set(nome, String(valor));
  return lerPedidoDePessoas(busca, agora, q);
}

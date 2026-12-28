// apps/web/src/lib/jornada/relatorio.ts
import { z } from "zod";

import { periodoDaBusca, type Periodo } from "@/lib/resultados/periodo-anuncios";

import { FUNIS_PRONTOS, type Funil } from "./funis";
import type { ChaveDoFunil, TipoDaEntrada } from "./tipos";

/**
 * O relatório da Jornada como a tela recebe, e a leitura do JSON de `journey_report` e `journey_breakdown` (migração
 * `*_jornada_relatorio.sql`; docs/superpowers/plans/2026-12-23-jornada-00-indice.md, "Relatório (T1)"). Puro: a tela
 * importa daqui.
 */

export type TipoNoRelatorio = TipoDaEntrada | "sem";

export type RelatorioDaJornada = {
  // da loja toda: não mudam com o funil escolhido
  vendido: number; pagos: number; abertos: number; gasto: number | null; // gasto null sem `ads:manage`
  anterior: { vendido: number; pagos: number };
  certeza: { confirmada: number; telefone: number; declarada: number; nenhuma: number }; // em R$; somam o vendido. `nenhuma` não é "sem origem": isso é o `sem` de `tipos`
  tipos: { tipo: TipoNoRelatorio; valor: number; pedidos: number }[]; // `valor` soma o vendido; `pedidos` = abertos e pagos
  dias: { dia: string; tipo: TipoNoRelatorio; valor: number }[]; // só dia e tipo com venda
  funis: { chave: ChaveDoFunil; nome: string; vendido: number }[]; // a escolha do funil
  anuncios: Record<RedeDeAnuncio, NumerosDaRede> | null; // null sem `ads:manage`
  // do funil escolhido
  doFunil: { vendido: number; pedidos: number; gasto: number | null }; // `pedidos` = abertos e pagos
  faixas: { nome: string; pessoas: number }[]; // cumulativas: cada uma ≥ a seguinte
  fora: { pedidos: number; valor: number } | null; // só em `todos`: pedido sem visita medida antes
  conversas: ConversasNoPeriodo | null; // null em loja que nunca ligou o WhatsApp do atendimento
};

/** `outra` junta as que não têm conta para conectar: TikTok, fonte escrita pela loja. */
export type RedeDeAnuncio = "google" | "meta" | "outra";
export type NumerosDaRede = {
  conta: boolean | null; // null = nenhuma conectada; false = falta gasto dela no período
  gasto: number; // só o lido da conta: o lançado à mão não diz de que rede é
  vendido: number; // só o pago
  pedidos: number; // abertos e pagos
  visitas: number; // as medidas que vieram de anúncio
};

/** O WhatsApp do atendimento no período (`journey_rel_talks`). */
export type ConversasNoPeriodo = {
  dias: number; // do período, até hoje
  pelaConversa: number; // desses, em quantos "chamaram no WhatsApp" conta quem mandou mensagem, e não quem tocou no botão
  numeros: number; ligados: number; // agora
  conversas: number;
  // Só conversa que a cliente começou de segunda a sábado, das 8h às 18h.
  respondidas: number; semResposta: number; // sem resposta = nada em 24 horas
  mediana: number | null; // segundos
};

export type LinhaDoCorte = {
  chave: string; nome: string; detalhe: string | null; tipo: TipoNoRelatorio | null; estimado: boolean;
  visitas: number; contatos: number; pedidos: number; vendido: number;
  viram: number | null; naSacola: number | null; // só no corte `produto`
  gasto: number | null; retorno: number | null; // null para quem não tem `ads:manage`
};

export const CORTES = ["origem", "campanha", "pagina", "funil", "palavra", "produto"] as const;
export type Corte = (typeof CORTES)[number];
export const CREDITOS = ["ultimo", "primeiro"] as const;
export type ModeloDeCredito = (typeof CREDITOS)[number];
export const COMPRAS = ["todas", "primeira", "recompra"] as const;
export type Compras = (typeof COMPRAS)[number];

/** Corpo de `GET /api/jornada/relatorio`. `medidaDesde` = dia da primeira visita medida da loja; `null` sem nenhuma. */
export type RespostaDoRelatorio = { periodo: Periodo; relatorio: RelatorioDaJornada; medidaDesde: string | null };
/** Corpo de `GET /api/jornada/cortes`. `total` = quantas linhas existem; vêm no máximo 500, as que mais venderam. */
export type CortesDaJornada = { linhas: LinhaDoCorte[]; total: number };
export type RespostaDosCortes = CortesDaJornada & { periodo: Periodo; por: Corte };

/** `numeric` chega como texto em alguns caminhos do PostgREST. Só texto que é número passa. */
export const numero = z.union([
  z.number(),
  z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number),
]);
export const contagem = z.number().int().nonnegative();
export const tipoNoRelatorio = z.enum(["pago", "organico", "grupo", "direto", "indefinido", "sem"]);
const chaveDoFunil = z.custom<ChaveDoFunil>((v) => typeof v === "string" && ehChaveDoFunil(v));
const daRede = z.object({ conta: z.boolean().nullable(), gasto: numero, vendido: numero, pedidos: contagem, visitas: contagem });

const relatorioSchema = z.object({
  vendido: numero,
  pagos: contagem,
  abertos: contagem,
  gasto: numero,
  anterior: z.object({ vendido: numero, pagos: contagem }),
  certeza: z.object({ confirmada: numero, telefone: numero, declarada: numero, nenhuma: numero }),
  tipos: z.array(z.object({ tipo: tipoNoRelatorio, valor: numero, pedidos: contagem })),
  dias: z.array(z.object({ dia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), tipo: tipoNoRelatorio, valor: numero })),
  funis: z.array(z.object({ chave: chaveDoFunil, nome: z.string().nullable(), vendido: numero })),
  // Ausente enquanto o banco não tem a função nova.
  anuncios: z.object({ google: daRede, meta: daRede, outra: daRede }).nullish().transform((v) => v ?? null),
  doFunil: z.object({ vendido: numero, pedidos: contagem, gasto: numero }),
  faixas: z.array(contagem),
  fora: z.object({ pedidos: contagem, valor: numero }).nullable(),
  conversas: z
    .object({
      dias: contagem, pelaConversa: contagem, numeros: contagem, ligados: contagem, conversas: contagem,
      respondidas: contagem, semResposta: contagem, mediana: numero.nullish().transform((v) => v ?? null),
    })
    .nullish().transform((v) => v ?? null),
});

const cortesSchema = z.object({
  linhas: z.array(
    z.object({
      chave: z.string(),
      nome: z.string(),
      detalhe: z.string().nullable(),
      tipo: tipoNoRelatorio.nullable(),
      estimado: z.boolean(),
      visitas: contagem,
      contatos: contagem,
      pedidos: contagem,
      vendido: numero,
      viram: contagem.nullable(),
      naSacola: contagem.nullable(),
      gasto: numero.nullable(),
      retorno: numero.nullable(),
    }),
  ),
  total: contagem,
});

/** Formato que mudar no SQL quebra aqui, com o nome do campo e sem o conteúdo, em vez de virar zero na tela. */
export function conferir<T>(schema: z.ZodType<T>, bruto: unknown, oque: string): T {
  const lido = schema.safeParse(bruto);
  if (lido.success) return lido.data;
  throw new Error(`${oque} invalido: ${lido.error.issues[0]?.path.join(".") || "?"}`);
}

export const nomeDoFunil = (chave: string): string | null => FUNIS_PRONTOS.find((f) => f.chave === chave)?.nome ?? null;

export function lerRelatorio(bruto: unknown, funil: Pick<Funil, "faixas">): RelatorioDaJornada {
  const r = conferir(relatorioSchema, bruto, "relatorio");
  if (r.faixas.length !== funil.faixas.length) throw new Error("relatorio invalido: faixas");
  return {
    ...r,
    funis: r.funis.map((f) => ({ ...f, nome: nomeDoFunil(f.chave) ?? f.nome ?? f.chave })),
    faixas: funil.faixas.map((f, i) => ({ nome: f.nome, pessoas: r.faixas[i] })),
  };
}

/** Funil e página trazem a chave do funil; o nome dele entra aqui. O do funil próprio da loja já vem do banco. */
export function lerCortes(bruto: unknown, por: Corte): CortesDaJornada {
  const c = conferir(cortesSchema, bruto, "corte");
  if (por === "funil") return { ...c, linhas: c.linhas.map((l) => ({ ...l, nome: nomeDoFunil(l.chave) ?? l.nome })) };
  if (por !== "pagina") return c;
  return { ...c, linhas: c.linhas.map((l) => ({ ...l, detalhe: l.detalhe && (nomeDoFunil(l.detalhe) ?? l.detalhe) })) };
}

/** Para quem não tem `ads:manage`: gasto é dado de caixa. */
export function relatorioSemGasto(r: RelatorioDaJornada): RelatorioDaJornada {
  return { ...r, gasto: null, anuncios: null, doFunil: { ...r.doFunil, gasto: null } };
}

/**
 * Sai também a campanha que só está na lista porque alguém lançou gasto nela. Lista cortada nas 500: o total vira o que
 * veio, porque o resto diria quantas campanhas só têm gasto.
 */
export function cortesSemGasto(c: CortesDaJornada): CortesDaJornada {
  const linhas = c.linhas
    .filter((l) => l.gasto === null || l.visitas > 0 || l.pedidos > 0)
    .map((l) => ({ ...l, gasto: null, retorno: null }));
  return { linhas, total: c.total > c.linhas.length ? linhas.length : c.total - (c.linhas.length - linhas.length) };
}

function ehChaveDoFunil(v: string): v is ChaveDoFunil {
  return nomeDoFunil(v) !== null || /^f_[a-z0-9_-]{1,40}$/.test(v);
}

/** As faixas do funil. O da loja (`f_…`) usa as da Loja toda. */
export function faixasDoFunil(chave: ChaveDoFunil): Funil {
  const pronto = FUNIS_PRONTOS.find((f) => f.chave === chave);
  return pronto ?? { ...FUNIS_PRONTOS[0], chave };
}

export type PedidoDoRelatorio = { periodo: Periodo; funil: ChaveDoFunil; credito: ModeloDeCredito; compras: Compras };
export type PedidoLido<T> = { ok: true; pedido: T } | { ok: false; erro: string };

/** `?de=&ate=&funil=&credito=&compras=`. Ausente: 30 dias, loja toda, último clique, todas as compras. */
export function lerPedidoDoRelatorio(busca: URLSearchParams, agora: Date): PedidoLido<PedidoDoRelatorio> {
  const lido = periodoDaBusca(busca, agora);
  if (!lido.ok) return lido;
  const funil = busca.get("funil") ?? "todos";
  if (!ehChaveDoFunil(funil)) return { ok: false, erro: "Funil inválido." };
  const credito = CREDITOS.find((c) => c === (busca.get("credito") ?? "ultimo"));
  if (!credito) return { ok: false, erro: "Crédito inválido: ultimo ou primeiro." };
  const compras = COMPRAS.find((c) => c === (busca.get("compras") ?? "todas"));
  if (!compras) return { ok: false, erro: "Compras inválido: todas, primeira ou recompra." };
  return { ok: true, pedido: { periodo: lido.periodo, funil, credito, compras } };
}

/** Os parâmetros do relatório mais `?por=`, que é obrigatório. */
export function lerPedidoDeCortes(busca: URLSearchParams, agora: Date): PedidoLido<PedidoDoRelatorio & { por: Corte }> {
  const por = CORTES.find((c) => c === busca.get("por"));
  if (!por) return { ok: false, erro: `Corte inválido: ${CORTES.join(", ")}.` };
  const lido = lerPedidoDoRelatorio(busca, agora);
  return lido.ok ? { ok: true, pedido: { ...lido.pedido, por } } : lido;
}

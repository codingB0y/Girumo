import "server-only";

import { z } from "zod";

import { dayBR } from "@/lib/date-br";
import { ErroGoogleAds, pesquisar, type TipoErroGoogleAds } from "@/lib/google-ads/api";
import { tokenDaLoja, type TokenDaLoja } from "@/lib/google-ads/token";
import type { ContextoDaTarefa, ResultadoDaTarefa, Tarefa } from "@/lib/jornada/vendas/rodada";
import { dataValida } from "@/lib/resultados/periodo-anuncios";
import { marcarReautorizar } from "@/lib/stores/googleads-conexoes";
import { gravarGasto, marcarConta, marcarLeitura, salvarConta } from "@/lib/stores/jornada-gasto";

import { linhasDoGasto, type Entidade } from "./casar";
import { fatias, lerEstado } from "./ritmo";

/**
 * Tarefa `google_ads`: o gasto diário da conta que a loja escolheu, em fatias de até 7 dias (`ritmo.ts`). Erro nunca
 * apaga gasto guardado. Linha que não dá para ler derruba a rodada: pulada, o gasto sumiria em silêncio. Nada do Google
 * (mensagem, id de conta) vai para log ou tela.
 */

export const RECONECTAR = "O Google pediu para conectar de novo.";
const SEM_PERDIDOS = "O Google não informou as buscas perdidas por falta de verba.";
const TEXTO_DO_ERRO: Record<Exclude<TipoErroGoogleAds, "nao_autenticado">, string> = {
  sem_permissao: "O Google não deixou ler esta conta de anúncios.",
  acesso_pendente: "O acesso do Girumo ao Google Ads ainda não foi liberado.",
  limite: "O Google pediu para esperar. A leitura tenta de novo sozinha.",
  transitorio: "O Google não respondeu. A leitura tenta de novo sozinha.",
  outro: "O Google devolveu uma resposta que não deu para ler.",
};
/** Uma página tem até 10.000 linhas. */
const OPCOES = { timeoutMs: 20_000, tetoBytes: 32 * 1024 * 1024 };
const MAXIMO_DE_PAGINAS = 50;

/** O formato que `motivoSemDado` deixa passar para a tela. */
const semCodigo = () => new Error("google_ads: sem código");

export const DEPS = { token: tokenDaLoja as (tenantId: string) => Promise<TokenDaLoja>, pesquisar, marcarReautorizar, salvarConta, marcarConta, marcarLeitura, gravarGasto };
export type DepsDoGoogle = typeof DEPS;
export type Aberta = Extract<TokenDaLoja, { ok: true }>;

const NUMEROS = "metrics.cost_micros, metrics.impressions, metrics.clicks";
const CAMPANHA = "segments.date, campaign.id, campaign.name, campaign.status";
const CONSULTAS = {
  conta: "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer LIMIT 1",
  anuncios:
    `SELECT ${CAMPANHA}, ad_group.id, ad_group.name, ad_group.status, ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.status, ` +
    `${NUMEROS} FROM ad_group_ad`,
  totais: `SELECT ${CAMPANHA}, ${NUMEROS} FROM campaign`,
  perdidos: `SELECT ${CAMPANHA}, metrics.search_budget_lost_impression_share FROM campaign`,
};

/** O JSON do Google manda int64 como texto e omite o que é zero ou vazio. */
export const id = z.string().regex(/^\d{1,20}$/);
export const inteiro = z.string().regex(/^\d{1,15}$/).transform(Number).optional();
const entidade = z.object({ id, name: z.string().optional(), status: z.string().optional() });
const linhaDaConta = z.object({
  customer: z.object({ id, descriptiveName: z.string().optional(), currencyCode: z.string().min(1), timeZone: z.string().min(1) }),
});
const base = z.object({ segments: z.object({ date: z.string().refine(dataValida) }), campaign: entidade });
const linhaDoTotal = base.extend({ metrics: z.object({ costMicros: inteiro, impressions: inteiro, clicks: inteiro }).optional() });
const linhaDoAnuncio = linhaDoTotal.extend({
  adGroup: entidade,
  adGroupAd: z.object({ ad: z.object({ id, name: z.string().optional() }), status: z.string().optional() }),
});
const linhaDoPerdido = base.extend({ metrics: z.object({ searchBudgetLostImpressionShare: z.number().optional() }).optional() });

const paraEntidade = (e: { id: string; name?: string; status?: string }): Entidade => ({ id: e.id, nome: e.name ?? null, situacao: e.status ?? null });
const paraTotal = (l: z.output<typeof linhaDoTotal>) => ({
  dia: l.segments.date,
  campanha: paraEntidade(l.campaign),
  custoMicros: l.metrics?.costMicros ?? 0,
  impressoes: l.metrics?.impressions ?? 0,
  cliques: l.metrics?.clicks ?? 0,
});

export async function consultar<S extends z.ZodType>(deps: Pick<DepsDoGoogle, "pesquisar">, a: Aberta, conta: string, schema: S, query: string): Promise<z.output<S>[]> {
  const linhas = await deps.pesquisar(
    a.token,
    { conta, loginConta: a.conexao.loginCustomerId, query, maximoDePaginas: MAXIMO_DE_PAGINAS },
    OPCOES,
  );
  return linhas.map((linha) => {
    const lida = schema.safeParse(linha);
    if (!lida.success) throw new ErroGoogleAds("outro", 200, null);
    return lida.data;
  });
}

async function lerConta(deps: DepsDoGoogle, a: Aberta, conta: string) {
  const [linha] = await consultar(deps, a, conta, linhaDaConta, CONSULTAS.conta);
  if (linha?.customer.id !== conta) throw new ErroGoogleAds("outro", 200, null);
  const c = linha.customer;
  return { id: conta, nome: c.descriptiveName ?? null, moeda: c.currencyCode, fuso: c.timeZone };
}

export const registrar = (tenantId: string, e: ErroGoogleAds) => console.error(`[jornada/gasto] ${tenantId}: ${e.tipo} ${e.codigo ?? ""}`.trimEnd());

async function lerFatia(deps: DepsDoGoogle, a: Aberta, conta: string, de: string, ate: string) {
  if (!dataValida(de) || !dataValida(ate)) throw semCodigo();
  const nosDias = ` WHERE segments.date BETWEEN '${de}' AND '${ate}'`;
  // Os anúncios antes: o gasto que cair entre uma consulta e outra fica na linha da campanha, e não negativo nela.
  const anuncios = await consultar(deps, a, conta, linhaDoAnuncio, CONSULTAS.anuncios + nosDias);
  const totais = await consultar(deps, a, conta, linhaDoTotal, CONSULTAS.totais + nosDias);
  let perdidos: z.output<typeof linhaDoPerdido>[] | null = null;
  try {
    perdidos = await consultar(deps, a, conta, linhaDoPerdido, CONSULTAS.perdidos + nosDias);
  } catch (e) {
    // Só esta pode faltar: não é gasto.
    if (!(e instanceof ErroGoogleAds) || e.tipo !== "outro") throw e;
    registrar(a.conexao.tenantId, e);
  }
  const linhas = linhasDoGasto(
    anuncios.map((l) => ({
      ...paraTotal(l),
      conjunto: paraEntidade(l.adGroup),
      anuncio: paraEntidade({ ...l.adGroupAd.ad, status: l.adGroupAd.status }),
    })),
    totais.map(paraTotal),
    (perdidos ?? []).flatMap((l) => {
      const parte = l.metrics?.searchBudgetLostImpressionShare;
      return parte === undefined ? [] : [{ dia: l.segments.date, campanha: paraEntidade(l.campaign), parte }];
    }),
  );
  return { linhas, semPerdidos: perdidos === null };
}

/** O token e a conexão de agora, ou o aviso com que a rodada para. */
export async function abrir(
  deps: Pick<DepsDoGoogle, "token" | "marcarConta">,
  tenantId: string,
  falhou: () => Error = semCodigo,
): Promise<Aberta | { ok: false; aviso: string | null }> {
  const t = await deps.token(tenantId);
  if (t.ok) return t;
  if (t.motivo === "sem_conexao") return { ok: false, aviso: null };
  if (t.motivo !== "reautorizar") throw falhou();
  await deps.marcarConta(tenantId, "google", null, { status: "reautorizar", erro: RECONECTAR });
  return { ok: false, aviso: RECONECTAR };
}

async function rodar(deps: DepsDoGoogle, c: ContextoDaTarefa): Promise<ResultadoDaTarefa> {
  const { tenantId } = c;
  let a = await abrir(deps, tenantId);
  if (!a.ok) return { feitas: 0, aviso: a.aviso };
  const conta = a.conexao.customerId;
  if (!conta) return { feitas: 0, aviso: "Escolha a conta de anúncios." };

  let usada = a;
  let feitas = 0;
  let aviso: string | null = null;
  try {
    const dados = await lerConta(deps, a, conta);
    // O login voltou a valer: a conta que a loja usava antes também sai do `reautorizar`.
    await deps.marcarConta(tenantId, "google", null, { status: "ativa", erro: null });
    await deps.salvarConta(tenantId, "google", dados);
    const hoje = dayBR(c.agora);
    for (const f of fatias(lerEstado(c.estado, conta), hoje)) {
      if (c.acabou()) break;
      a = await abrir(deps, tenantId);
      if (!a.ok) return { feitas, aviso: a.aviso };
      // Escolheram outra conta no meio: a próxima rodada começa nela.
      if (a.conexao.customerId !== conta) break;
      usada = a;
      const { linhas, semPerdidos } = await lerFatia(deps, a, conta, f.de, f.ate);
      if (semPerdidos) aviso = SEM_PERDIDOS;
      await deps.gravarGasto(tenantId, "google", linhas, { contaId: conta, de: f.de, ate: f.ate });
      await c.avancar(f.depois.ultimo, f.depois);
      // `journey_spend` toma como lidos todos os dias até aqui: enquanto faltar dia (parada longa, histórico), não marca.
      const { ultimo, historico, alvo } = f.depois;
      if (ultimo === hoje && historico !== null && alvo !== null && historico <= alvo) {
        await deps.marcarLeitura(tenantId, "google", conta, c.agora);
      }
      feitas += linhas.length;
    }
    return { feitas, aviso };
  } catch (e) {
    if (!(e instanceof ErroGoogleAds)) throw e;
    registrar(tenantId, e);
    if (e.tipo === "nao_autenticado") {
      await deps.marcarReautorizar(tenantId, "api_401", usada.conexao.refreshTokenEnc);
      await deps.marcarConta(tenantId, "google", conta, { status: "reautorizar", erro: RECONECTAR });
      return { feitas, aviso: RECONECTAR };
    }
    await deps.marcarConta(tenantId, "google", conta, { status: "erro", erro: TEXTO_DO_ERRO[e.tipo] });
    throw semCodigo();
  }
}

export function criarTarefaGoogle(deps: DepsDoGoogle = DEPS): Tarefa {
  return { fonte: "google_ads", prazoMs: 140_000, rodar: (c) => rodar(deps, c) };
}

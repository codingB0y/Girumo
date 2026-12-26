import "server-only";

/**
 * A lógica das rotas de `/api/anuncios/meta`. A rota resolve a loja e a permissão (`contextoDoGasto`, `ads:manage`) e
 * passa para cá. Conectar exige a liberação do admin; desconectar não, para a loja sempre poder parar o custo. Nenhuma
 * resposta leva id de conexão, e a mensagem do provedor nunca vai para a tela.
 */
import { z } from "zod";

import { respostaForaDoPlano, tamanhoQueFalta } from "@/lib/billing/fora-do-plano";
import { dayBR } from "@/lib/date-br";
import { getAppUrl } from "@/lib/environment";
import { limiteDaLoja } from "@/lib/bio/painel-api";
import { connectStateSecret, zernioApiKey } from "@/lib/ig/segredos";
import { ZernioError } from "@/lib/ig/transport/types";
import { contextoDoGasto, resposta } from "@/lib/resultados/contexto-do-gasto";
import { listarPublicos } from "@/lib/stores/jornada-publicos";
import { clienteDePublicos, type ClienteDePublicos } from "@/lib/jornada/publicos/meta-zernio";
import { contasDeAnuncio, salvarConta } from "@/lib/stores/jornada-gasto";
import { apagarConexaoDaMeta, campanhasDaMeta, conexaoDaMeta, marcarEscrita, mudarContaDaMeta, salvarConexaoDaMeta, salvarConexaoPendente, trocadosDaMeta } from "@/lib/stores/jornada-gasto-meta";
import { getJourneyEnabled, getMetaAdsEnabled, setMetaAdsEnabled } from "@/lib/stores/tenant-settings";

import { IMPOSTO_SUGERIDO, type EstadoDaMetaNaTela, type RetornoDaMeta } from "./meta-contrato";
import { emitirEstadoDaMeta, lerEstadoDaMeta } from "./meta-estado";
import { clienteDeAnuncios, type ClienteDeAnuncios } from "./meta-zernio";

export const DEPS = {
  limite: limiteDaLoja,
  liberada: async (tenantId: string) => (await getMetaAdsEnabled(tenantId)) && (await getJourneyEnabled(tenantId)),
  /** O plano da loja dá Anúncios? Devolve o tamanho que falta. */
  foraDoPlano: (tenantId: string) => tamanhoQueFalta(tenantId, "ads"),
  /** O plano dá a lista de compradoras? Só para quem pede a conexão que escreve. */
  semListas: (tenantId: string) => tamanhoQueFalta(tenantId, "audiences"),
  /** Alguma lista já nasceu na Meta? Quem tem precisa reconectar para quem sai poder sair. */
  temListaNaMeta: async (tenantId: string) =>
    (await listarPublicos(tenantId)).some((p) => p.envios.some((e) => e.plataforma === "meta" && e.lista !== null)),
  conexao: conexaoDaMeta,
  salvarConexao: salvarConexaoDaMeta,
  salvarPendente: salvarConexaoPendente,
  contexto: (req: Request) => contextoDoGasto(req, "api/anuncios/meta/volta"),
  apagarConexao: apagarConexaoDaMeta,
  cliente: (): Pick<ClienteDeAnuncios, "perfil" | "urlDeConexao" | "conexoes" | "desconectar"> | null => {
    const apiKey = zernioApiKey();
    return apiKey ? clienteDeAnuncios({ apiKey }) : null;
  },
  /** Só para a loja que quer públicos: a conexão que escreve. */
  publicos: (): Pick<ClienteDePublicos, "urlDeConexao" | "contas"> => clienteDePublicos({ apiKey: zernioApiKey() }),
  marcarEscrita,
  salvarConta,
  contas: contasDeAnuncio,
  campanhas: campanhasDaMeta,
  trocados: trocadosDaMeta,
  mudarConta: mudarContaDaMeta,
  segredo: connectStateSecret,
  urlDoApp: getAppUrl,
  agora: () => Date.now(),
};
export type DepsDasRotas = typeof DEPS;
export type ContextoDaRota = { tenantId: string; autor: string | null };

const CONEXOES_POR_MINUTO = 5;
const SEM_LIBERACAO = "A conexão com a Meta não está liberada para esta loja.";
const INDISPONIVEL = "A conexão com a Meta não está disponível agora.";
const FALHOU_FORA = "Não deu para falar com o serviço de anúncios. Tente de novo.";

/** Erro da Zernio vira 502 com texto fixo; o resto, 500. O log leva só status e código. */
function falhou(rota: string, tenantId: string, e: unknown): Response {
  const motivo = e instanceof ZernioError ? `${e.status} ${e.code}` : e instanceof Error ? e.message : "erro";
  console.error(`[anuncios/meta/${rota}] ${tenantId}: ${motivo}`);
  return e instanceof ZernioError ? resposta({ error: FALHOU_FORA }, 502) : resposta({ error: "Não deu certo. Tente de novo." }, 500);
}

/** `pendente`: começou a conectar e não se sabe se terminou. Não conta como conectada. */
const deVerdade = (c: Awaited<ReturnType<DepsDasRotas["conexao"]>>) => c !== null && c.status !== "pendente";

export async function estado(ctx: ContextoDaRota, deps: DepsDasRotas = DEPS): Promise<Response> {
  const { tenantId } = ctx;
  try {
    const [liberada, conexao, falta] = await Promise.all([deps.liberada(tenantId), deps.conexao(tenantId), deps.foraDoPlano(tenantId)]);
    const conectada = deVerdade(conexao);
    if (falta) {
      if (!conectada) return respostaForaDoPlano("ads", falta);
      // Fora do plano com a conexão viva: a tela só precisa saber dela, para reconectar ou desconectar.
      const corpo: EstadoDaMetaNaTela = {
        liberada,
        conectada,
        reautorizar: conexao?.status === "reautorizar",
        contas: [],
        impostoSugerido: IMPOSTO_SUGERIDO,
        campanhas: [],
        trocados: [],
        foraDoPlano: falta,
      };
      return resposta(corpo, 200);
    }
    if (!liberada && !conectada) return resposta({ liberada: false, conectada: false } satisfies EstadoDaMetaNaTela, 200);
    const [todas, campanhas, trocados] = await Promise.all([
      deps.contas(tenantId),
      deps.campanhas(tenantId, dayBR(new Date(deps.agora()))),
      deps.trocados(tenantId),
    ]);
    const contas = todas
      .filter((c) => c.plataforma === "meta")
      .map((c) => ({
        id: c.id, nome: c.nome, impostoPct: c.impostoPct, status: c.status, ultimaLeitura: c.ultimaLeitura, erro: c.erro,
        incluida: c.incluida, somaNoTotal: c.somaNoTotal, aviso: c.aviso,
      }));
    const corpo: EstadoDaMetaNaTela = {
      liberada,
      conectada,
      reautorizar: conexao?.status === "reautorizar",
      contas,
      impostoSugerido: IMPOSTO_SUGERIDO,
      campanhas,
      trocados,
    };
    return resposta(corpo, 200);
  } catch (e) {
    return falhou("estado", tenantId, e);
  }
}

/** `publicos`: a loja quer mandar públicos, e a conexão passa a poder escrever. Sem isso, só leitura. */
export async function conectar(ctx: ContextoDaRota, deps: DepsDasRotas = DEPS, publicos = false): Promise<Response> {
  const { tenantId, autor } = ctx;
  try {
    if (!(await deps.liberada(tenantId))) return resposta({ error: SEM_LIBERACAO }, 403);
    // Fora do plano só reconecta quem já tem conexão. Antes de qualquer coisa na Zernio.
    const falta = await deps.foraDoPlano(tenantId);
    if (falta && !deVerdade(await deps.conexao(tenantId))) return respostaForaDoPlano("ads", falta);
    if (publicos) {
      const semListas = await deps.semListas(tenantId);
      const nova = semListas && (await deps.conexao(tenantId))?.escreve !== true && !(await deps.temListaNaMeta(tenantId));
      if (nova) return respostaForaDoPlano("audiences", semListas);
    }
    const api = deps.cliente();
    if (!api || !autor) return resposta({ error: INDISPONIVEL }, 503);
    // Cada tentativa cria coisa na Zernio: teto por loja.
    const limitado = await deps.limite("meta-conectar", tenantId, CONEXOES_POR_MINUTO);
    if (limitado) return limitado;
    const atual = await deps.conexao(tenantId);
    const perfil = await api.perfil(tenantId);
    // Antes de sair o endereço: a conexão pode nascer na Zernio sem a volta chegar, e é por esta linha que ela é achada
    // (e apagada) depois.
    await deps.salvarPendente(tenantId, perfil);
    const volta = `${deps.urlDoApp()}/api/anuncios/meta/volta?state=${encodeURIComponent(emitirEstadoDaMeta(tenantId, autor, deps.segredo(), deps.agora(), publicos))}`;
    // Quem já deu a escrita e caiu volta com ela: a Zernio recusa refazer só com leitura o acesso que já faz mais.
    const comEscrita = publicos || (atual?.escreve === true && atual.status === "reautorizar");
    const r = comEscrita ? await deps.publicos().urlDeConexao(perfil, volta) : await api.urlDeConexao(perfil, volta, atual?.status === "reautorizar");
    if ("authUrl" in r) return resposta({ authUrl: r.authUrl }, 200);
    const conexoes = (await api.conexoes(perfil)).filter((c) => c.sadia);
    if (!conexoes.length) return resposta({ error: FALHOU_FORA }, 502);
    await deps.salvarConexao(tenantId, perfil);
    if (publicos) await escreve(tenantId, conexoes, deps);
    return resposta({ conectada: true }, 200);
  } catch (e) {
    return falhou("conectar", tenantId, e);
  }
}

/** A conexão passa a valer para os públicos, e as contas aparecem já para a loja escolher, sem esperar a leitura do gasto. */
async function escreve(tenantId: string, conexoes: readonly { id: string }[], deps: DepsDasRotas): Promise<void> {
  await deps.marcarEscrita(tenantId, true);
  try {
    for (const c of conexoes) for (const conta of await deps.publicos().contas(c.id)) await deps.salvarConta(tenantId, "meta", conta);
  } catch (e) {
    falhou("contas", tenantId, e);
  }
}

/**
 * A volta da Zernio é navegação do navegador: sempre 303 para a tela, nunca JSON. A loja é a do `state` assinado, e a
 * sessão é conferida NELA (quem tem duas lojas cai na outra por padrão): vaga aceita e `ads:manage`, pela mesma porta
 * das rotas de gasto, e a mesma pessoa que começou.
 */
export async function volta(req: Request, deps: DepsDasRotas = DEPS): Promise<Response> {
  let publicos = false;
  const ir = (r: RetornoDaMeta) =>
    Response.redirect(`${deps.urlDoApp()}/painel/resultados/${publicos ? `publicos?meta=${r}#publicos-meta` : `anuncios?meta=${r}`}`, 303);
  let tenantId = "";
  try {
    const query = new URL(req.url).searchParams;
    const e = lerEstadoDaMeta(query.get("state"), deps.segredo(), deps.agora());
    if (!e) return ir("erro_estado");
    tenantId = e.tenantId;
    publicos = e.publicos === true;
    const cabecalhos = new Headers(req.headers);
    cabecalhos.set("x-tenant-id", tenantId);
    const ctx = await deps.contexto(new Request(req.url, { headers: cabecalhos }));
    if (ctx instanceof Response) return ctx.status === 401 ? Response.redirect(`${deps.urlDoApp()}/login`, 303) : ir("erro_sessao");
    if (ctx.tenantId !== tenantId || ctx.autor !== e.userId) return ir("erro_estado");
    if (query.get("error")) return ir("erro_cancelado");
    if (!(await deps.liberada(tenantId)) || ((await deps.foraDoPlano(tenantId)) && !deVerdade(await deps.conexao(tenantId)))) {
      // A liberação (ou o plano) saiu no meio: o que a volta acabou de criar seria cobrado sem ninguém ver.
      await desconectar({ tenantId, autor: ctx.autor }, deps);
      return ir("erro_liberacao");
    }
    const api = deps.cliente();
    if (!api) return ir("erro_zernio");
    // Os ids da query são ignorados: quem vale é o que a Zernio lista no perfil DESTA loja.
    const perfil = await api.perfil(tenantId);
    const conexoes = (await api.conexoes(perfil)).filter((c) => c.sadia);
    if (!conexoes.length) return ir("erro_conta");
    await deps.salvarConexao(tenantId, perfil);
    if (publicos) await escreve(tenantId, conexoes, deps);
    return ir("conectado");
  } catch (e) {
    falhou("volta", tenantId, e);
    return ir("erro_zernio");
  }
}

const MUDANCA = z
  .strictObject({
    contaId: z.string().regex(/^[\w-]{1,64}$/),
    incluida: z.boolean().optional(),
    impostoPct: z.number().min(0).max(100).multipleOf(0.01).nullable().optional(),
  })
  .refine((m) => m.incluida !== undefined || m.impostoPct !== undefined);

export async function mudar(ctx: ContextoDaRota, req: Request, deps: DepsDasRotas = DEPS): Promise<Response> {
  const lido = MUDANCA.safeParse(await req.json().catch(() => null));
  if (!lido.success) return resposta({ error: "Corpo inválido." }, 400);
  const { contaId, incluida, impostoPct } = lido.data;
  try {
    const falta = await deps.foraDoPlano(ctx.tenantId);
    if (falta) return respostaForaDoPlano("ads", falta);
    const mudou = await deps.mudarConta(ctx.tenantId, contaId, {
      ...(incluida === undefined ? {} : { included: incluida }),
      ...(impostoPct === undefined ? {} : { tax_pct: impostoPct }),
    });
    return mudou ? resposta({ ok: true }, 200) : resposta({ error: "Conta não encontrada." }, 404);
  } catch (e) {
    return falhou("mudar", ctx.tenantId, e);
  }
}

export async function desconectar(ctx: ContextoDaRota, deps: DepsDasRotas = DEPS): Promise<Response> {
  const { tenantId } = ctx;
  try {
    const conexao = await deps.conexao(tenantId);
    if (!conexao) return resposta({ ok: true }, 200);
    const api = deps.cliente();
    if (!api) return resposta({ error: INDISPONIVEL }, 503);
    // Primeiro na Zernio: apagar só aqui deixaria a conexão sendo cobrada sem ninguém ver.
    await api.desconectar(conexao.perfil);
    await deps.apagarConexao(tenantId);
    return resposta({ ok: true }, 200);
  } catch (e) {
    return falhou("desconectar", tenantId, e);
  }
}

/** A liberação do admin. Tirar também desconecta: a conexão é cobrada enquanto existir na Zernio. */
export async function liberarMeta(
  tenantId: string,
  enabled: boolean,
  deps: DepsDasRotas = DEPS,
  gravar: (tenantId: string, enabled: boolean) => Promise<void> = setMetaAdsEnabled,
): Promise<{ enabled: boolean; desconectou: boolean }> {
  await gravar(tenantId, enabled);
  if (enabled) return { enabled, desconectou: true };
  const r = await desconectar({ tenantId, autor: null }, deps);
  return { enabled, desconectou: r.ok };
}

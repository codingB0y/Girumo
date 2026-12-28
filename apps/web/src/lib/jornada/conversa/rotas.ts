import "server-only";

/**
 * A lógica das rotas de `/api/jornada/whatsapp`. Ler é de quem lê a Jornada; conectar e desligar pedem
 * `settings:connection`. Conectar exige a liberação do admin; desligar não, para a loja sempre poder parar. Nenhuma
 * resposta leva id do provedor, e a mensagem dele nunca vai para a tela nem para o log.
 */
import { z } from "zod";

import { limiteDaLoja, resposta } from "@/lib/bio/painel-api";
import { getAppUrl } from "@/lib/environment";
import { connectStateSecret, zernioApiKey } from "@/lib/ig/segredos";
import { ZernioError } from "@/lib/ig/transport/types";
import { textoDaChave } from "@/lib/jornada/ajustes";
import { ehId, lojaDaJornada, recusa } from "@/lib/jornada/painel-api";
import { hasPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { lerSite } from "@/lib/stores/jornada-sites";
import {
  cancelarNumero, chavesDaLoja, conversasPorNumero, ligadoEmOutraLoja, ligarNumero, marcarHistoricoApagado, marcarQueda, nomeDaLoja,
  numeroPeloId, numerosDaLoja, salvarPendente, todosOsNumeros, type NumeroLigado,
} from "@/lib/stores/jornada-whatsapp";

import { apagarHistoricoSeVeio, CAMINHO_DO_AVISO, garantirEnderecoDeAviso, ligarPelaZernio, motivoDaSaude, motivoDoErro, type Ligou } from "./acertar";
import { lerRecusa, MOTIVO_NA_TELA, type EstadoDoWhatsappNaTela, type NumeroNaTela, type RetornoDoWhatsapp } from "./contrato";
import { desligarWhatsapp } from "./desligar";
import { emitirEstado, lerEstado, segredoDoAviso } from "./estado";
import { clienteDoWhatsapp, type ClienteDoWhatsapp } from "./zernio";

export type ContextoDaRota = { tenantId: string; autor: string | null };

export const DEPS = {
  limite: limiteDaLoja,
  chaves: chavesDaLoja,
  numeros: numerosDaLoja,
  numero: numeroPeloId,
  todos: todosOsNumeros,
  conversas: conversasPorNumero,
  daLoja: async (tenantId: string) => (await lerSite(tenantId)).telefonesDaLoja,
  deOutra: ligadoEmOutraLoja,
  salvarPendente,
  ligar: ligarNumero,
  cancelar: cancelarNumero,
  queda: marcarQueda,
  nome: nomeDaLoja,
  historicoApagado: marcarHistoricoApagado,
  contexto: contextoDeQuemConecta,
  cliente: (): ClienteDoWhatsapp | null => {
    const apiKey = zernioApiKey();
    return apiKey ? clienteDoWhatsapp({ apiKey }) : null;
  },
  segredo: connectStateSecret,
  urlDoApp: getAppUrl,
  agora: () => Date.now(),
};
export type DepsDasRotas = typeof DEPS;

const CONEXOES_POR_MINUTO = 5;
const SEM_LIBERACAO = "O WhatsApp do atendimento não está liberado para esta loja.";
const INDISPONIVEL = "A conexão com o WhatsApp não está disponível agora.";
const FALHOU_FORA = "Não deu para falar com o serviço do WhatsApp. Tente de novo.";

/** Sessão, loja, Jornada ligada e `settings:connection`, com quem está pedindo: o autor do que se grava e a mesma pessoa que a volta confere. */
export async function contextoDeQuemConecta(req: Request): Promise<ContextoDaRota | Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  return { tenantId: loja.tenantId, autor: (await getRouteTenantContext(req, { allowEngine: false })).actorUserId };
}

function falhou(rota: string, tenantId: string, e: unknown): Response {
  console.error(`[jornada/whatsapp/${rota}] ${tenantId}: ${motivoDoErro(e)}`);
  return e instanceof ZernioError ? recusa(FALHOU_FORA, 502) : recusa("Não deu certo. Tente de novo.", 500);
}

const SITUACAO = { pendente: "conectando", ativa: "ligado", caiu: "caiu" } as const;
/** A cancelada só existe para a limpeza: na tela, o número nunca foi ligado. */
const viva = (n: NumeroLigado): n is NumeroLigado & { situacao: keyof typeof SITUACAO } => n.situacao !== "cancelada";

function naTela(chave: string, n: (NumeroLigado & { situacao: keyof typeof SITUACAO }) | undefined, conta: { hoje: number; sete: number } | undefined): NumeroNaTela {
  return {
    chave,
    texto: textoDaChave(chave),
    id: n?.id ?? null,
    situacao: n ? SITUACAO[n.situacao] : "nao_ligado",
    desde: n?.ligadoEm ?? null,
    ultimoSinal: n?.ultimoSinal ?? null,
    motivo: n?.situacao === "caiu" ? MOTIVO_NA_TELA[n.motivo ?? "desconectou"] : null,
    hoje: conta?.hoje ?? 0,
    sete: conta?.sete ?? 0,
  };
}

/** GET: os números da loja e os que estão ligados. Loja sem a liberação: uma leitura e mais nada. */
export async function estado(req: Request, deps: DepsDasRotas = DEPS): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  try {
    if (!(await deps.chaves(tenantId)).whatsapp) return resposta({ liberada: false } satisfies EstadoDoWhatsappNaTela, 200);
    const [{ role }, daLoja, todas, conversas] = await Promise.all([
      getRouteTenantContext(req, { allowEngine: false }),
      deps.daLoja(tenantId),
      deps.numeros(tenantId),
      deps.conversas(tenantId),
    ]);
    const ligados = todas.filter(viva);
    const chaves = [...new Set([...ligados.map((n) => n.chave), ...daLoja])];
    const corpo: EstadoDoWhatsappNaTela = {
      liberada: true,
      podeMudar: !!role && hasPermission(role, "settings:connection"),
      numeros: chaves.map((c) => naTela(c, ligados.find((n) => n.chave === c), conversas.get(c))),
    };
    return resposta(corpo, 200);
  } catch (e) {
    return falhou("estado", tenantId, e);
  }
}

const PEDIDO = z.strictObject({
  chave: z.string().regex(/^[1-9][0-9]{9}$/),
  /** A caixa das listas de transmissão: sem ela marcada não conecta. */
  entendiAsListas: z.literal(true),
});

const DEPOIS_DE_LIGAR: Record<Ligou, RetornoDoWhatsapp> = {
  ligou: "conectado", sem_conta: "erro_conta", outro_numero: "erro_outro_numero", outra_loja: "erro_outra_loja",
  sumiu: "erro_estado",
};

/** Liga pela lista da Zernio. O que vem depois de ligar é melhor esforço: a conferência do cron repete. */
async function concluir(numero: NumeroLigado, api: ClienteDoWhatsapp, deps: DepsDasRotas, soEsta?: string | null): Promise<RetornoDoWhatsapp> {
  const { como, conta } = await ligarPelaZernio(numero, api, deps.ligar, soEsta);
  if (como === "outra_loja") await deps.cancelar(numero.tenantId, numero.id);
  if (conta) {
    try {
      await garantirAviso(numero, api, deps);
      const saude = await api.saude(conta);
      const motivo = motivoDaSaude(saude);
      if (motivo) await deps.queda(numero.tenantId, numero.id, motivo, new Date());
      await apagarHistoricoSeVeio({ ...numero, historicoApagadoEm: null, ligadoEm: null }, conta, saude.historicoVeio, api, deps.historicoApagado);
      if (motivo) return "erro_sem_mensagens";
    } catch (e) {
      console.warn(`[jornada/whatsapp/concluir] ${numero.tenantId}: ${motivoDoErro(e)}`);
    }
  }
  return DEPOIS_DE_LIGAR[como];
}

/** O que ficou pela metade não segue: para de contar aqui, e sai da Zernio. Se ela falhar, a conferência repete. */
async function largar(numero: NumeroLigado, deps: DepsDasRotas): Promise<void> {
  await deps.cancelar(numero.tenantId, numero.id);
  try {
    await deps.cliente()?.desligar(numero.perfil);
  } catch (e) {
    console.warn(`[jornada/whatsapp/largar] ${numero.tenantId}: ${motivoDoErro(e)}`);
  }
}

async function garantirAviso(numero: NumeroLigado, api: ClienteDoWhatsapp, deps: DepsDasRotas): Promise<void> {
  const perfis = [numero.perfil, ...(await deps.todos()).filter(viva).map((n) => n.perfil)];
  await garantirEnderecoDeAviso(perfis, { url: `${deps.urlDoApp()}${CAMINHO_DO_AVISO}`, segredo: segredoDoAviso(deps.segredo()) }, api);
}

export async function conectar(req: Request, deps: DepsDasRotas = DEPS): Promise<Response> {
  const ctx = await deps.contexto(req);
  if (ctx instanceof Response) return ctx;
  const { tenantId, autor } = ctx;
  try {
    if (!(await deps.chaves(tenantId)).whatsapp) return recusa(SEM_LIBERACAO, 403);
    const lido = PEDIDO.safeParse(await req.json().catch(() => null));
    if (!lido.success) return recusa("Escolha o número e marque que entendeu o que muda nas listas de transmissão.");
    const { chave } = lido.data;
    const api = deps.cliente();
    if (!api || !autor) return recusa(INDISPONIVEL, 503);
    // Cada tentativa cria coisa na Zernio: teto por loja.
    const limitado = await deps.limite("whatsapp-conectar", tenantId, CONEXOES_POR_MINUTO);
    if (limitado) return limitado;
    if (!(await deps.daLoja(tenantId)).includes(chave)) return recusa("Primeiro salve este telefone em Números da sua loja, nesta página.");
    const atual = (await deps.numeros(tenantId)).find((n) => n.chave === chave);
    if (atual?.situacao === "ativa") return recusa("Este número já está ligado.", 409);
    if (await deps.deOutra(tenantId, chave)) {
      // Qualquer loja escreve qualquer telefone nos seus números: a frase não diz de quem ele é.
      console.warn(`[jornada/whatsapp/conectar] ${tenantId}: número ligado em outra loja`);
      return recusa("Não deu para conectar este número. Fale com o suporte.", 409);
    }

    const numero = await deps.salvarPendente(tenantId, chave, await api.perfil(tenantId, chave), autor);
    // Conta que outra tentativa deixou no perfil sai antes: só vale a que esta pessoa vai terminar agora.
    if (numero.situacao === "pendente") await api.desligar(numero.perfil);
    // Antes de a loja sair: sem o endereço de pé, as primeiras conversas se perderiam.
    await garantirAviso(numero, api, deps);
    const estadoDaVolta = emitirEstado({ tenantId, userId: autor, numeroId: numero.id }, deps.segredo(), deps.agora());
    const r = await api.urlDeConexao(numero.perfil, `${deps.urlDoApp()}/api/jornada/whatsapp/volta?state=${encodeURIComponent(estadoDaVolta)}`, chave, await deps.nome(tenantId));
    if ("authUrl" in r) return resposta({ authUrl: r.authUrl }, 200);
    const como = await concluir(numero, api, deps);
    return como === "conectado" ? resposta({ ligado: true }, 200) : recusa(FALHOU_FORA, 502);
  } catch (e) {
    return falhou("conectar", tenantId, e);
  }
}

/**
 * A volta é navegação do navegador: sempre 303 para a tela, nunca JSON. A loja é a do `state` assinado; a sessão é
 * conferida NELA (quem tem duas lojas cai na outra por padrão), com `settings:connection` e a mesma pessoa que começou.
 * Quem diz qual conta entrou é a lista da Zernio no perfil deste número; o `accountId` da URL só confere que esta volta é a de
 * quem terminou o cadastro. Volta que não pode ligar larga a conexão, para a conta não ficar lá sem dono.
 */
export async function volta(req: Request, deps: DepsDasRotas = DEPS): Promise<Response> {
  const ir = (r: RetornoDoWhatsapp) => Response.redirect(`${deps.urlDoApp()}/painel/resultados/rastreamento?whatsapp=${r}#whatsapp-do-atendimento`, 303);
  let tenantId = "";
  try {
    const query = new URL(req.url).searchParams;
    const e = lerEstado(query.get("state"), deps.segredo(), deps.agora());
    if (!e) return ir("erro_estado");
    tenantId = e.tenantId;
    const headers = new Headers(req.headers);
    headers.set("x-tenant-id", tenantId);
    const numero = await deps.numero(tenantId, e.numeroId);
    if (!numero) return ir("erro_estado");
    const liberada = (await deps.chaves(tenantId)).whatsapp;
    // Só o que ainda não é ligação: a volta repetida não derruba número que está de pé.
    const noMeio = numero.situacao === "pendente" || numero.situacao === "cancelada";
    if (!liberada || numero.situacao === "cancelada") {
      await largar(numero, deps);
      return ir(liberada ? "erro_estado" : "erro_liberacao");
    }
    const ctx = await deps.contexto(new Request(req.url, { headers }));
    const outra = ctx instanceof Response || ctx.tenantId !== tenantId || ctx.autor !== e.userId;
    // Terminou em outra sessão: pode ser a dona do número, com um link que outra loja mandou.
    if (outra && noMeio) await largar(numero, deps);
    if (ctx instanceof Response) return ctx.status === 401 ? Response.redirect(`${deps.urlDoApp()}/login`, 303) : ir("erro_sessao");
    if (outra) return ir("erro_estado");
    const recusado = lerRecusa(query);
    if (recusado) {
      const nome = query.get("error") ?? "";
      console.warn(`[jornada/whatsapp/volta] ${tenantId}: ${recusado} (${/^[\w.-]{1,60}$/.test(nome) ? nome : "sem nome"})`);
      return ir(recusado);
    }
    const api = deps.cliente();
    if (!api) return ir("erro_servico");
    return ir(await concluir(numero, api, deps, noMeio ? query.get("accountId") : undefined));
  } catch (e) {
    falhou("volta", tenantId, e);
    return ir("erro_servico");
  }
}

/** DELETE { id }: desliga um número. Vale também para quem começou a conectar e desistiu. */
export async function desligar(req: Request, deps: DepsDasRotas = DEPS): Promise<Response> {
  const ctx = await deps.contexto(req);
  if (ctx instanceof Response) return ctx;
  const { tenantId } = ctx;
  const id = ((await req.json().catch(() => null)) as { id?: unknown } | null)?.id;
  if (!ehId(id)) return recusa("Número não encontrado.", 404);
  try {
    const numero = await deps.numero(tenantId, id);
    if (!numero) return recusa("Número não encontrado.", 404);
    await largar(numero, deps);
    return resposta({ ok: true }, 200);
  } catch (e) {
    return falhou("desligar", tenantId, e);
  }
}

/** A liberação do admin. Tirar também desliga os números: cada um é cobrado enquanto existir na Zernio. */
export async function liberarWhatsapp(
  tenantId: string,
  enabled: boolean,
  gravar: (tenantId: string, enabled: boolean) => Promise<void>,
  desligarTodos: (tenantId: string) => Promise<boolean> = desligarWhatsapp,
): Promise<{ enabled: boolean; desligou: boolean }> {
  await gravar(tenantId, enabled);
  return { enabled, desligou: enabled || (await desligarTodos(tenantId)) };
}

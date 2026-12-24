import "server-only";

import { randomUUID } from "node:crypto";

import { after } from "next/server";
import { z } from "zod";

import { firstForwardedIp } from "@/lib/campaigns/meta-capi";
import { validarCampo } from "@/lib/chat/campos";
import { origemAutorizada } from "@/lib/chat/dominios";
import { lerCookie } from "@/lib/chat/widget/origem";
import type { ConversaoDoChat } from "@/lib/chat/lead-google";
import type { LeadDoChat } from "@/lib/chat/lead-meta";
import { andar } from "@/lib/chat/motor";
import { siteDaPagina } from "@/lib/chat/pagina-do-chat";
import { montarResumo, TETO_DO_RESUMO } from "@/lib/chat/resumo";
import { ID_PUBLICO_RE } from "@/lib/chat/schema";
import type { Andamento, ChatFlow, NoFim, OrigemDaVisita, Resumo } from "@/lib/chat/tipos";
import { lerToken } from "@/lib/chat/token";
import { redirectDoCadastro } from "@/lib/integracoes/redirect-do-cadastro";
import { codigoCurto } from "@/lib/jornada/codigo";
import { conversaoDoChat, leadDoChat, type CadastroDoChat } from "@/lib/jornada/conversoes/chat";
import { jornadaChatAbriu, jornadaChatConcluiu, lerJornada, noPrazo, perguntarLigada, type PodeDoPedido } from "@/lib/jornada/contatos";
import { horaDaResposta, respostaDoAviso } from "@/lib/jornada/servidor";
import { whatsappSendLinks } from "@/lib/links/deep-link";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { hashIp } from "@/lib/pages/analytics";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { chatDaSessao, chatParaTeste, chatPublicado, roteiroDaVersao, type ChatPublicado } from "@/lib/stores/chat-flows";
import {
  abrirSessao,
  concluirSessao,
  ErroDeConclusao,
  lerSessao,
  marcarEvento,
  registrarPasso,
  type SessaoDoChat,
} from "@/lib/stores/chat-sessions";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { jornadaLigada, lerSite, marcaDaLoja } from "@/lib/stores/jornada-sites";
import { telefoneDoCadastro } from "@/lib/stores/site-captures";
import { telefoneEmOptout } from "@/lib/stores/optouts";
import { getTrackedLinkById } from "@/lib/stores/tracked-links";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";

/**
 * As três rotas públicas do chat do site (índice, "API pública"): `POST /api/chat/sessao`, `/passo` e
 * `/concluir`. Quem chama é a conversa, de dentro do iframe, na mesma origem: sem CORS e sem sessão.
 *
 * Regra central: o servidor REFAZ o caminho. O navegador manda as respostas; `andar()` roda de novo
 * sobre o roteiro da versão que a visita viu e decide o estado. Nada do que o navegador afirma é aceito.
 * `sessao` e `passo` não aceitam valor de campo (zod estrito): nome, número, e-mail e texto livre só
 * chegam no `concluir`, e só são gravados se o caminho refeito termina num fim qualificado.
 *
 * Banco, relógio, teto e `after()` entram por parâmetro para o teste trocá-los (molde de
 * `lib/bio/rota-publica.ts`).
 */

export const DEPS = {
  comBanco: (): boolean => USE_SUPABASE,
  agora: (): Date => new Date(),
  /** `true` = bloqueado. */
  limitar: (id: string, max: number, janelaMs: number): Promise<boolean> => checkRateLimit(id, max, janelaMs),
  lerToken,
  chatPublicado,
  chatParaTeste,
  chatDaSessao,
  roteiroDaVersao,
  abrirSessao,
  lerSessao,
  siteDaPagina,
  registrarPasso,
  marcarEvento,
  concluirSessao,
  /** O link de campanha do destino `grupo`, lido COM a loja do chat: link de outra loja volta `null`. */
  linkDoGrupo: async (tenantId: string, id: string): Promise<{ id: string; slug: string; dominioAtivo: string | null } | null> => {
    const [link, dominio] = await Promise.all([getTrackedLinkById(tenantId, id), getCustomDomain(tenantId, "links")]);
    if (!link) return null;
    return { id: link.id, slug: link.slug, dominioAtivo: dominio?.status === "active" ? dominio.hostname : null };
  },
  enviarLead: leadDoChat,
  /** A conversão do Google Ads pelo servidor, independente do Lead do Meta. */
  enviarConversaoGoogle: conversaoDoChat,
  /** Roda depois da resposta: a visita nunca espera o Meta. */
  depois: (tarefa: () => Promise<unknown>): void => after(tarefa),
  /** Jornada: nenhuma das três lança, e as duas portas gravam depois da resposta. */
  jornadaLigada,
  jornadaChatAbriu,
  jornadaChatConcluiu,
  /** Quem pediu para sair não vira evento nem no navegador. */
  naLista: telefoneEmOptout,
  telefoneDoCadastro,
  temAviso: async (tenantId: string): Promise<boolean> => (await jornadaLigada(tenantId)) && (await lerSite(tenantId)).aviso.modo === "aviso",
};
export type DepsDoChat = typeof DEPS;

const MAX_CORPO = 8 * 1024;
const MAX_RESPOSTAS = 60;
const MAX_URL = 2_048;
const MAX_UTM = 200;
const MAX_CONTEXTO = 120;
const SESSAO_DE_TESTE = "teste";
/** Id de nó e de opção: o formato de `LIMITES` (PR 2). */
const ID = /^[a-z0-9_]{1,24}$/;
/** O mesmo formato de `lib/integracoes/cadastro-do-site.ts`. */
const COOKIE_DO_META = /^fb\.\d\.\d+\.[A-Za-z0-9_.-]{1,200}$/;

// --- Corpos (zod estrito: chave a mais → 400) ---------------------------------------------------

const id = z.string().regex(ID);
const escolhasSchema = z.record(id, id).refine((e) => Object.keys(e).length <= MAX_RESPOSTAS);
const idsDeCampo = z.array(id).max(MAX_RESPOSTAS);
const textoOuNulo = z.string().nullable();

const corpoDaSessao = z.strictObject({
  chat: z.string().regex(ID_PUBLICO_RE),
  token: z.string().min(1).max(512),
  escolhas: escolhasSchema,
  /** Lista de IDS dos campos por onde a pessoa já passou, preenchendo ou pulando. Valor aqui é erro. */
  campos: idsDeCampo,
  origem: z.strictObject({
    pagina: textoOuNulo,
    entrada: textoOuNulo,
    referrer: textoOuNulo,
    utm: z.strictObject({ source: textoOuNulo, medium: textoOuNulo, campaign: textoOuNulo, content: textoOuNulo, term: textoOuNulo }),
    fbclid: textoOuNulo,
    gclid: textoOuNulo,
    fbc: textoOuNulo,
    fbp: textoOuNulo,
  }),
  contexto: z.string().nullable().optional(),
  site: z.string().max(300).nullable().optional(),
  /** Campo-isca: gente não vê, robô preenche. */
  hp: z.string().max(200).optional(),
  /** A visita da etiqueta (`{ g, s }`). Tolerante: torta vira "sem visita" (`lerJornada`), nunca 400. */
  jornada: z.unknown().optional(),
});

// --- Respostas e guardas comuns -----------------------------------------------------------------

function resposta(corpo: unknown, status = 200): Response {
  return Response.json(corpo, { status, headers: { "cache-control": "no-store" } });
}

function erro(codigo: string, status: number, extra: Record<string, string> = {}): Response {
  return resposta({ error: codigo, ...extra }, status);
}

/** Só a rota e o erro: o corpo (que no `concluir` tem nome e número) nunca vai para o log. */
function falha(rota: string, e: unknown): Response {
  console.error(`[chat] ${rota}: ${e instanceof Error ? e.message : String(e)}`);
  return erro("erro", 500);
}

/**
 * O pedido tem de vir da própria origem: é a conversa, servida pelo mesmo host, quem chama. `Origin` é
 * obrigatório (todo POST de navegador manda, inclusive `sendBeacon`) e o host dele tem de ser o `Host`
 * do pedido; `Sec-Fetch-Site`, se vier, só `same-origin`. Página de outro site não consegue forjar
 * nenhum dos dois. Mesma comparação de `deOutroSite` em `lib/rastreio/rota-publica.ts`, com a porta.
 */
function deOutraOrigem(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return true;
  const origem = req.headers.get("origin");
  if (!origem) return true;
  try {
    return new URL(origem).host !== (req.headers.get("host") ?? "").trim().toLowerCase();
  } catch {
    return true; // `null` (iframe em sandbox) e lixo
  }
}

/** O que as três rotas conferem antes de ler o corpo. */
function barrar(req: Request, deps: DepsDoChat): Response | null {
  if (!deps.comBanco()) return erro("indisponivel", 503);
  if (deOutraOrigem(req)) return erro("origem", 403);
  return null;
}

/** Lê o corpo até `max` bytes; passou disso, cancela a leitura e devolve `null`. */
export async function textoAte(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await leitor.cancel().catch(() => undefined);
      return null;
    }
    partes.push(value);
  }
  return Buffer.concat(partes).toString("utf8");
}

async function lerCorpo<T>(req: Request, schema: z.ZodType<T>): Promise<{ ok: true; corpo: T } | { ok: false; resposta: Response }> {
  // Corpo declarado grande nem é lido; sem `content-length` (corpo em partes) a leitura para em 8 KB.
  const declarado = Number(req.headers.get("content-length") ?? "0");
  if (!Number.isFinite(declarado) || declarado > MAX_CORPO) return { ok: false, resposta: erro("corpo", 413) };
  const texto = await textoAte(req, MAX_CORPO);
  if (texto === null) return { ok: false, resposta: erro("corpo", 413) };
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return { ok: false, resposta: erro("corpo", 400) };
  }
  const lido = schema.safeParse(bruto);
  return lido.success ? { ok: true, corpo: lido.data } : { ok: false, resposta: erro("corpo", 400) };
}

// --- O caminho refeito --------------------------------------------------------------------------

/**
 * Cópia sem protótipo: as chaves vêm do navegador e os ids do roteiro, e `{}["constructor"]` devolveria
 * uma função onde o motor espera "sem resposta".
 */
function semPrototipo<V>(o: Record<string, V>): Record<string, V> {
  return Object.assign(Object.create(null) as Record<string, V>, o);
}

type Caminho = {
  andamento: Andamento;
  /** Só as perguntas da trilha, com a opção escolhida (que existe). É o que vai para `answers`. */
  escolhas: Record<string, string>;
  /** Ids dos campos da trilha por onde a pessoa já passou (preencheu ou pulou), sem valor. Vai para `filled`. */
  preenchidos: string[];
};

function refazer(roteiro: ChatFlow, escolhas: Record<string, string>, campos: Record<string, string | true>): Caminho {
  const dadas = semPrototipo(escolhas);
  const andamento = andar(roteiro, { escolhas: dadas, campos: semPrototipo(campos) });
  const nos = new Map(roteiro.nodes.map((n) => [n.id, n]));
  const parado = andamento.tipo === "aguardando" ? andamento.no.id : null;
  const feitas: Record<string, string> = {};
  const preenchidos: string[] = [];
  for (const noId of andamento.trilha) {
    if (noId === parado) continue;
    const no = nos.get(noId);
    if (no?.type === "pergunta") feitas[noId] = dadas[noId];
    if (no?.type === "campo") preenchidos.push(noId);
  }
  return { andamento, escolhas: feitas, preenchidos };
}

/** Em `sessao` e `passo` os campos chegam como lista de ids: o motor recebe `true` no lugar do valor. */
function marcados(ids: string[]): Record<string, true> {
  const campos: Record<string, true> = {};
  for (const noId of ids) campos[noId] = true;
  return campos;
}

type Situacao = { estado: "aberta" | "desqualificado"; ultimoNo: string | null; fim: string | null; motivo: string | null };

/** `null` = roteiro quebrado (só acontece com rascunho, no teste). */
function situacao(c: Caminho): Situacao | null {
  const a = c.andamento;
  if (a.tipo === "quebrado") return null;
  if (a.tipo === "fim" && a.no.result === "desqualificado") {
    return { estado: "desqualificado", ultimoNo: a.no.id, fim: a.no.id, motivo: a.no.name };
  }
  // Chegar num fim qualificado aqui ainda é "aberta": quem qualifica é o `concluir`, com os valores.
  return { estado: "aberta", ultimoNo: a.no.id, fim: null, motivo: null };
}

// --- Origem da visita ---------------------------------------------------------------------------

function curto(v: string | null | undefined, max: number): string | null {
  const limpo = (v ?? "").trim();
  return limpo ? limpo.slice(0, max) : null;
}

/**
 * Só origem e caminho: a query e o fragmento podem trazer dado da pessoa (e-mail, telefone, busca), e o
 * banco não tem CHECK nessas colunas. Os UTMs e o `fbclid` já chegam em campos próprios.
 */
function urlOuNulo(v: string | null): string | null {
  if (!v || v.length > MAX_URL) return null;
  try {
    const url = new URL(v);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.search = "";
    url.hash = "";
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return null;
  }
}

function cookieDoMeta(v: string | null): string | null {
  return v && COOKIE_DO_META.test(v) ? v : null;
}

/** Tolerante: o que não serve vira `null` em vez de derrubar a conversa. É o que vai para o banco. */
function origemLimpa(o: OrigemDaVisita): OrigemDaVisita {
  return {
    pagina: urlOuNulo(o.pagina),
    entrada: urlOuNulo(o.entrada),
    referrer: urlOuNulo(o.referrer),
    utm: {
      source: curto(o.utm.source, MAX_UTM),
      medium: curto(o.utm.medium, MAX_UTM),
      campaign: curto(o.utm.campaign, MAX_UTM),
      content: curto(o.utm.content, MAX_UTM),
      term: curto(o.utm.term, MAX_UTM),
    },
    fbclid: curto(o.fbclid, 500),
    gclid: curto(o.gclid, 500),
    fbc: cookieDoMeta(o.fbc),
    fbp: cookieDoMeta(o.fbp),
  };
}

// --- POST /api/chat/sessao ----------------------------------------------------------------------

/** A primeira resposta da visita: confere token, chat e site, refaz o caminho e abre a sessão. */
export async function abrir(req: Request, deps: DepsDoChat = DEPS): Promise<Response> {
  const barrado = barrar(req, deps);
  if (barrado) return barrado;
  try {
    const lido = await lerCorpo(req, corpoDaSessao);
    if (!lido.ok) return lido.resposta;
    const c = lido.corpo;
    // Campo-isca preenchido: resposta com cara de certa, sessão que não existe, nada gravado.
    if (c.hp) return resposta({ sessao: randomUUID(), evento: randomUUID(), estado: "aberta" });

    const token = deps.lerToken(c.token, deps.agora());
    if (!token || token.chat !== c.chat) return erro("token", 401);
    const chat = token.teste ? await deps.chatParaTeste(c.chat) : await deps.chatPublicado(c.chat);
    if (!chat) return erro("chat", 404);

    const site = c.site ?? null;
    if (!token.teste) {
      // Aberto direto (sem iframe) vem `null`. No teste o iframe mora no painel: não confere nem grava.
      // Fora da lista, só a página pronta da própria loja, que mora na Girumo ou no domínio de links dela.
      const propria = req.headers.get("origin") ?? "";
      if (site !== null && !origemAutorizada(site, chat.dominios) && !(await deps.siteDaPagina({ tenantId: chat.tenantId, publicId: c.chat }, site, propria))) {
        return erro("site", 403);
      }
      // Por pessoa antes do teto do chat: um IP sozinho não esgota o chat para as outras visitas.
      if (await deps.limitar(`chat-sessao-ip:${hashIp(req) ?? "sem-ip"}:${chat.id}`, 20, 600_000)) return erro("limite", 429);
      if (await deps.limitar(`chat-sessao:${chat.id}`, 1_200, 3_600_000)) return erro("limite", 429);
    }

    // A visita termina no roteiro que ela viu: a versão é a do token, não a publicada agora.
    const roteiro =
      token.teste || token.versao === chat.versao
        ? chat.roteiro
        : await deps.roteiroDaVersao(chat.tenantId, chat.id, token.versao);
    if (!roteiro) return erro("chat", 404);

    const caminho = refazer(roteiro, c.escolhas, marcados(c.campos));
    const s = situacao(caminho);
    if (!s) return erro("incompleto", 409);
    // A sessão nasce na primeira resposta: abrir o balão não grava nada.
    if (Object.keys(caminho.escolhas).length + caminho.preenchidos.length === 0) return erro("corpo", 400);
    if (token.teste) return resposta({ sessao: SESSAO_DE_TESTE, evento: SESSAO_DE_TESTE, estado: s.estado });

    const origem = origemLimpa(c.origem);
    const aberta = await deps.abrirSessao({
      tenantId: chat.tenantId,
      flowId: chat.id,
      versao: token.versao,
      estado: s.estado,
      escolhas: caminho.escolhas,
      preenchidos: caminho.preenchidos,
      ultimoNo: s.ultimoNo,
      fim: s.fim,
      motivo: s.motivo,
      contexto: curto(c.contexto, MAX_CONTEXTO),
      origem,
      site,
    });
    const jornada = lerJornada(c.jornada);
    // Aberto direto (sem iframe) não há site da loja: nada a registrar.
    if (jornada && site !== null) {
      deps.jornadaChatAbriu({ tenantId: chat.tenantId, jornada, sessaoId: aberta.id, pagina: origem.pagina, site, dominios: chat.dominios });
    }
    return resposta({ sessao: aberta.id, evento: aberta.eventId, estado: s.estado });
  } catch (e) {
    return falha("sessao", e);
  }
}

// --- POST /api/chat/passo -----------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sessaoId = z.union([z.literal(SESSAO_DE_TESTE), z.string().regex(UUID)]);

const corpoDoPasso = z.strictObject({
  sessao: sessaoId,
  escolhas: escolhasSchema,
  /** Lista de IDS, como no `sessao`. Valor aqui é erro. */
  campos: idsDeCampo,
  evento: z.enum(["whatsapp", "pixel"]).optional(),
});

/** O chat e o roteiro da versão que a sessão guardou. Chat pausado, apagado ou loja desligada → `null`. */
async function chatERoteiro(s: SessaoDoChat, deps: DepsDoChat): Promise<{ chat: ChatPublicado; roteiro: ChatFlow } | null> {
  // A loja vem da SESSÃO (lida pelo id): é com ela que o chat é procurado e que tudo é gravado depois.
  const chat = await deps.chatDaSessao(s.tenantId, s.flowId);
  if (!chat) return null;
  const roteiro = s.versao === chat.versao ? chat.roteiro : await deps.roteiroDaVersao(s.tenantId, s.flowId, s.versao);
  return roteiro ? { chat, roteiro } : null;
}

/** As respostas seguintes e os avisos de clique e de pixel. Feita para `sendBeacon`: a resposta é curta. */
export async function passo(req: Request, deps: DepsDoChat = DEPS): Promise<Response> {
  const barrado = barrar(req, deps);
  if (barrado) return barrado;
  try {
    const lido = await lerCorpo(req, corpoDoPasso);
    if (!lido.ok) return lido.resposta;
    const c = lido.corpo;
    // Teste não tem linha: nada a ler, nada a gravar. A conversa de teste decide sozinha com `andar()`.
    if (c.sessao === SESSAO_DE_TESTE) return resposta({ estado: "aberta" });
    const s = await deps.lerSessao(c.sessao);
    if (!s) return erro("sessao", 404);
    // Depois de achar a sessão: uuid inventado não cria balde novo no teto.
    if (await deps.limitar(`chat-passo:${s.id}`, 80, 1_800_000)) return erro("limite", 429);
    if (s.estado !== "aberta") {
      // Sessão fechada não muda mais. O que ainda chega depois do fim é o aviso de clique e de pixel.
      if (s.estado === "qualificado" && c.evento) await deps.marcarEvento(s.tenantId, s.id, c.evento);
      return resposta({ estado: s.estado });
    }

    const achado = await chatERoteiro(s, deps);
    if (!achado) return erro("chat", 404);
    const caminho = refazer(achado.roteiro, c.escolhas, marcados(c.campos));
    const agora = situacao(caminho);
    if (!agora) return erro("incompleto", 409);
    const gravou = await deps.registrarPasso(s.tenantId, s.id, {
      estado: agora.estado,
      escolhas: caminho.escolhas,
      preenchidos: caminho.preenchidos,
      ultimoNo: agora.ultimoNo,
      fim: agora.fim,
      motivo: agora.motivo,
    });
    if (gravou) return resposta({ estado: agora.estado });
    // Fechou entre a leitura e a gravação (outra aba, pedido repetido): vale o que está gravado.
    const fechada = await deps.lerSessao(s.id);
    return resposta({ estado: fechada?.estado ?? agora.estado });
  } catch (e) {
    return falha("passo", e);
  }
}

// --- POST /api/chat/concluir --------------------------------------------------------------------

const corpoDoConcluir = z.strictObject({
  sessao: sessaoId,
  escolhas: escolhasSchema,
  /** O único lugar onde valor de campo é aceito. `""` quer dizer "pulou" e só vale em campo opcional. */
  campos: z.record(id, z.string().max(500)).refine((c) => Object.keys(c).length <= MAX_RESPOSTAS),
  /** Só no pedido de teste, que não tem sessão para dizer qual é o chat. */
  token: z.string().min(1).max(512).optional(),
  /** Como no `sessao`. O teste a ignora. */
  jornada: z.unknown().optional(),
});

type Qualificado = {
  tipo: "qualificado";
  caminho: Caminho;
  fim: NoFim;
  /** E.164, como `validarCampo` devolve. */
  whatsapp: string;
  /** O nó do campo de WhatsApp: é ele que vai no 422 se o banco recusar o número. */
  noDoWhatsapp: string;
  /** Só em memória (resumo e Meta). O banco recebe o hash. */
  email: string | null;
  /** Ids dos campos com valor. Campo opcional pulado fica fora: é o `p_preenchidos` da RPC. */
  preenchidos: string[];
  /** O que vai para `site_captures.fields`: nome e textos livres. Do e-mail, só a marca de que veio. */
  campos: { nome?: string; textos?: Record<string, string>; email?: true };
  resumo: Resumo;
  /** O texto do WhatsApp com o código do visitante da Jornada. */
  mensagemCom: (codigoDoVisitante: string) => string;
};

type Fechamento =
  | { tipo: "recusado"; resposta: Response }
  | { tipo: "desqualificado"; caminho: Caminho; fim: NoFim }
  | Qualificado;

/**
 * Refaz o caminho com os valores e decide. Os valores só são conferidos, e só saem daqui, quando o
 * caminho refeito chega num fim qualificado: quem desqualifica não deixa nome nem número em lugar nenhum.
 */
function fechar(roteiro: ChatFlow, escolhas: Record<string, string>, valores: Record<string, string>, contexto: string | null): Fechamento {
  const dados = semPrototipo(valores);
  const caminho = refazer(roteiro, escolhas, dados);
  const a = caminho.andamento;
  // Opção que não existe, campo obrigatório sem valor, roteiro quebrado: o caminho não chega num fim.
  if (a.tipo !== "fim") return { tipo: "recusado", resposta: erro("incompleto", 409) };
  if (a.no.result === "desqualificado") return { tipo: "desqualificado", caminho, fim: a.no };

  const nos = new Map(roteiro.nodes.map((n) => [n.id, n]));
  const validos: Record<string, string> = {};
  const preenchidos: string[] = [];
  const textos: Record<string, string> = {};
  let whatsapp: string | null = null;
  let noDoWhatsapp = "";
  let email: string | null = null;
  let nome: string | null = null;
  for (const noId of a.trilha) {
    const no = nos.get(noId);
    if (no?.type !== "campo") continue;
    const bruto = dados[noId] ?? "";
    if (bruto === "") {
      // Vazio é "pulou", e só vale em campo opcional (nunca no WhatsApp): nada é guardado.
      if (no.opcional === true && no.field !== "whatsapp") continue;
      return { tipo: "recusado", resposta: erro("incompleto", 409) };
    }
    const conferido = validarCampo(no.field, bruto);
    if (!conferido.ok) return { tipo: "recusado", resposta: erro("campo", 422, { no: noId, motivo: conferido.motivo }) };
    validos[noId] = conferido.valor;
    preenchidos.push(noId);
    if (no.field === "whatsapp") {
      whatsapp = conferido.valor;
      noDoWhatsapp = noId;
    } else if (no.field === "email") email = conferido.valor;
    else if (no.field === "nome") nome = conferido.valor;
    else textos[noId] = conferido.valor;
  }
  // Fim qualificado sem campo de WhatsApp no caminho: a publicação barra, mas quem decide é o servidor.
  if (!whatsapp) return { tipo: "recusado", resposta: erro("incompleto", 409) };

  const fim = a.no;
  const resumir = (teto?: number): Resumo =>
    montarResumo(roteiro, a.trilha, { escolhas: caminho.escolhas, campos: validos }, fim, contexto, teto);
  // Só acrescenta: o texto acabou de ser montado e não tem código de visitante para trocar (o que a loja e a cliente
  // escreveram pode parecer um). Com código no fim, a última linha é "Código X". O resumo encolhe para o código caber.
  const mensagemCom = (codigo: string): string => {
    const sufixo = (fim.code ?? "").trim() ? `·${codigo}` : ` (${codigo})`;
    return resumir(TETO_DO_RESUMO - sufixo.length).texto + sufixo;
  };

  return {
    tipo: "qualificado",
    caminho,
    fim: a.no,
    whatsapp,
    noDoWhatsapp,
    email,
    preenchidos,
    campos: {
      ...(nome ? { nome } : {}),
      ...(Object.keys(textos).length > 0 ? { textos } : {}),
      ...(email ? { email: true as const } : {}),
    },
    resumo: resumir(),
    mensagemCom,
  };
}

type DestinoDaResposta =
  | { tipo: "whatsapp"; https: string; deep: string | null }
  | { tipo: "grupo"; https: string; deep: null }
  | { tipo: "mensagem" };

type LinkDoGrupo = Awaited<ReturnType<DepsDoChat["linkDoGrupo"]>>;

/**
 * O link do destino `grupo`, procurado com a loja DO CHAT. Destino que não é grupo → `null`. O rascunho
 * aceita `trackedLinkId` vazio (o lojista escolhe o tipo e preenche depois): sem uuid, nem consulta.
 */
async function linkDoDestino(chat: ChatPublicado, deps: DepsDoChat): Promise<LinkDoGrupo> {
  const d = chat.ajustes.destino;
  return d.tipo === "grupo" && UUID.test(d.trackedLinkId) ? deps.linkDoGrupo(chat.tenantId, d.trackedLinkId) : null;
}

/**
 * Para onde a pessoa vai. É a única função deste arquivo que lê o número da vendedora e o link do
 * grupo, e só é chamada com o caminho qualificado. Destino que não dá para montar cai em `mensagem`:
 * a pessoa já é cadastro e vê a mensagem do fim.
 */
function destinoDaResposta(chat: ChatPublicado, resumo: Resumo, link: LinkDoGrupo, captureId: string | null): DestinoDaResposta {
  const d = chat.ajustes.destino;
  if (d.tipo === "whatsapp") {
    const links = whatsappSendLinks(d.numero, resumo.texto);
    if (links) return { tipo: "whatsapp", https: links.https, deep: chat.ajustes.deepLink ? links.deep : null };
    console.warn(`[chat] ${chat.tenantId}: chat ${chat.id} com número de destino inválido`);
    return { tipo: "mensagem" };
  }
  if (d.tipo === "grupo") {
    if (link) {
      // O mesmo link que o cadastro do site devolve: domínio da loja se ativo, `cid` para o /r/ amarrar o clique.
      const url = new URL(redirectDoCadastro({ dominioAtivo: link.dominioAtivo, slug: link.slug, captureId: captureId ?? SESSAO_DE_TESTE }));
      // Sem cadastro para amarrar ao clique: teste, ou cadastro apagado depois da conclusão.
      if (!captureId) url.searchParams.delete("cid");
      return { tipo: "grupo", https: url.toString(), deep: null };
    }
    console.warn(`[chat] ${chat.tenantId}: chat ${chat.id} com link de grupo que não é desta loja`);
    return { tipo: "mensagem" };
  }
  return { tipo: "mensagem" };
}

/** O que a resposta espera por cada pergunta sobre o descadastro. */
const PRAZO_DA_LISTA_MS = 600;

/** `null` = não deu para saber no prazo. Nunca rejeita. */
function noTempo(pergunta: Promise<boolean>): Promise<boolean | null> {
  return new Promise((responder) => {
    const relogio = setTimeout(() => responder(null), PRAZO_DA_LISTA_MS);
    const acabar = (v: boolean | null): void => {
      clearTimeout(relogio);
      responder(v);
    };
    pergunta.then(acabar, () => acabar(null));
  });
}

/**
 * A pessoa saiu da lista, e a tela não avisa nada? No repetido vale o telefone gravado, e não o do corpo: senão, quem já terminou uma
 * conversa perguntaria por qualquer número. Sem saber da lista, só a loja com aviso cala; sem saber nem do aviso, cala.
 */
async function telaCalada(tenantId: string, whatsapp: string, gravado: { captureId: string | null; novo: boolean }, deps: DepsDoChat): Promise<boolean> {
  const perguntar = async (): Promise<boolean> => {
    const telefone = gravado.novo ? whatsapp : gravado.captureId && (await deps.telefoneDoCadastro(tenantId, gravado.captureId));
    return telefone ? deps.naLista(tenantId, telefone) : false;
  };
  return (await noTempo(perguntar())) ?? (await noTempo(deps.temAviso(tenantId))) ?? true;
}

type RespostaDoCookie = { soMedir: boolean; pode: (PodeDoPedido & { visitante: string | null }) | null };
/** A resposta ao aviso no cookie deste pedido, que só vem da conversa aberta numa página da Girumo. O "não me rastreie" vale sobre o "pode". */
function respostaNoCookie(req: Request, tenantId: string, agora: Date): RespostaDoCookie {
  const cookies = req.headers.get("cookie") ?? "";
  const sufixo = `_${marcaDaLoja(tenantId)}`;
  const dita = respostaDoAviso(cookies, sufixo);
  const [qual, versao] = dita?.split(".") ?? [];
  const pode = qual === "1" && req.headers.get("sec-gpc") !== "1";
  return { soMedir: qual === "2", pode: pode ? { versao: Number(versao), em: horaDaResposta(dita, agora), visitante: lerCookie(cookies, `_gj${sufixo}`) } : null };
}

/** O que vai no lugar do evento quando a tela não deve avisar nada. Texto, e não vazio: a página aberta antes do deploy mostraria erro. */
const SEM_EVENTO = "-";

function respostaQualificada(q: Qualificado, evento: string, destino: DestinoDaResposta): Response {
  return resposta({
    estado: "qualificado",
    evento,
    etiqueta: q.fim.tag ?? null,
    codigo: q.fim.code ?? null,
    resumo: q.resumo.linhas,
    destino,
  });
}

/** O Lead do servidor, depois da resposta. Falha aqui, do Meta ou do agendamento, nunca chega na visita. */
function agendarLead(lead: LeadDoChat, cadastro: CadastroDoChat, deps: DepsDoChat): void {
  try {
    deps.depois(async () => {
      try {
        await deps.enviarLead(lead, cadastro);
      } catch (e) {
        console.warn(`[chat/capi] ${lead.tenantId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    });
  } catch (e) {
    console.warn(`[chat/capi] ${lead.tenantId}: Lead não agendado: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** A conversão do Google Ads, depois da resposta. Falha aqui nunca chega na visita nem derruba o Lead do Meta. */
function agendarConversaoGoogle(conversao: ConversaoDoChat, cadastro: CadastroDoChat, deps: DepsDoChat): void {
  try {
    deps.depois(async () => {
      try {
        await deps.enviarConversaoGoogle(conversao, cadastro);
      } catch (e) {
        console.warn(`[chat/gads] ${conversao.tenantId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    });
  } catch (e) {
    console.warn(`[chat/gads] ${conversao.tenantId}: conversão não agendada: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** `concluir` de teste: anda no RASCUNHO, devolve destino e resumo, não grava e não chama o Meta. */
async function concluirTeste(c: z.infer<typeof corpoDoConcluir>, deps: DepsDoChat): Promise<Response> {
  const token = c.token ? deps.lerToken(c.token, deps.agora()) : null;
  if (!token?.teste) return erro("token", 401);
  const chat = await deps.chatParaTeste(token.chat);
  if (!chat) return erro("chat", 404);
  const f = fechar(chat.roteiro, c.escolhas, c.campos, null);
  if (f.tipo === "recusado") return f.resposta;
  if (f.tipo === "desqualificado") return resposta({ estado: "desqualificado" });
  return respostaQualificada(f, SESSAO_DE_TESTE, destinoDaResposta(chat, f.resumo, await linkDoDestino(chat, deps), null));
}

/**
 * O único pedido com dado pessoal. Refaz o caminho com os valores; só o fim qualificado vira cadastro
 * (RPC `chat_concluir`), devolve o destino e agenda o Lead. Repetir devolve a mesma resposta: a RPC
 * devolve o mesmo cadastro com `novo = false` (ou nulo, se ele foi apagado) e o Meta não é chamado de novo.
 */
export async function concluir(req: Request, deps: DepsDoChat = DEPS): Promise<Response> {
  const barrado = barrar(req, deps);
  if (barrado) return barrado;
  try {
    const lido = await lerCorpo(req, corpoDoConcluir);
    if (!lido.ok) return lido.resposta;
    const c = lido.corpo;
    if (c.sessao === SESSAO_DE_TESTE) return await concluirTeste(c, deps);
    if (c.token !== undefined) return erro("corpo", 400);

    const s = await deps.lerSessao(c.sessao);
    if (!s) return erro("sessao", 404);
    // O IP entra na chave em hash; o teto é por pessoa e por chat.
    if (await deps.limitar(`chat-concluir:${hashIp(req) ?? "sem-ip"}:${s.flowId}`, 5, 600_000)) return erro("limite", 429);
    // Fechou desqualificada: não reabre, e o corpo (com nome e número) é descartado.
    if (s.estado === "desqualificado") return resposta({ estado: "desqualificado" });

    const achado = await chatERoteiro(s, deps);
    if (!achado) return erro("chat", 404);
    const { chat, roteiro } = achado;
    const f = fechar(roteiro, c.escolhas, c.campos, s.contexto);
    if (f.tipo === "recusado") return f.resposta;
    if (f.tipo === "desqualificado") {
      // O caminho refeito desqualifica: fecha a sessão sem os valores. Nada de cadastro, Meta ou número.
      if (s.estado === "aberta") {
        await deps.registrarPasso(s.tenantId, s.id, {
          estado: "desqualificado",
          escolhas: f.caminho.escolhas,
          preenchidos: f.caminho.preenchidos,
          ultimoNo: f.fim.id,
          fim: f.fim.id,
          motivo: f.fim.name,
        });
      }
      return resposta({ estado: "desqualificado" });
    }

    // A liberação é perguntada já, junto das idas ao banco abaixo; o prazo só conta quando a resposta for esperar.
    const jornada = lerJornada(c.jornada);
    const comVisita = jornada && chat.ajustes.destino.tipo === "whatsapp" ? perguntarLigada(s.tenantId, deps.jornadaLigada) : null;

    const link = await linkDoDestino(chat, deps);
    let gravado: { captureId: string | null; novo: boolean };
    try {
      gravado = await deps.concluirSessao(s.tenantId, s.id, {
        whatsapp: f.whatsapp,
        emailHash: f.email ? sha256Hex(f.email) : null,
        campos: f.campos,
        escolhas: f.caminho.escolhas,
        preenchidos: f.preenchidos,
        fim: f.fim.id,
        etiqueta: f.fim.tag ?? null,
        codigo: f.fim.code ?? null,
        trackedLinkId: link?.id ?? null,
      });
    } catch (e) {
      if (!(e instanceof ErroDeConclusao)) throw e;
      // A sessão fechou desqualificada (ou sumiu) entre a leitura e a gravação.
      if (e.motivo === "sessao_desqualificada") return resposta({ estado: "desqualificado" });
      if (e.motivo === "sessao_nao_encontrada") return erro("sessao", 404);
      // `whatsapp_invalido`: o banco não tirou chave de telefone de um número que `validarCampo` aceitou.
      return erro("campo", 422, { no: f.noDoWhatsapp, motivo: "formato" });
    }

    // Só o primeiro concluir: o corpo de um repetido é revalidado, mas não é o que foi gravado.
    const calada = telaCalada(s.tenantId, f.whatsapp, gravado, deps);
    const { soMedir, pode } = respostaNoCookie(req, s.tenantId, deps.agora());
    const identificada = gravado.novo && jornada
      ? Promise.resolve(deps.jornadaChatConcluiu({ tenantId: s.tenantId, jornada, whatsapp: f.whatsapp, email: f.email, ...(pode && pode.visitante === jornada.g ? { pode: { versao: pode.versao, em: pode.em } } : {}) }))
      : Promise.resolve(false);
    const cadastro: CadastroDoChat = { cadastroId: gravado.captureId, whatsapp: f.whatsapp, identificada, soMedir: soMedir || jornada?.c === 2, podeNaVersao: pode?.versao ?? null };

    // Lead no Meta: só no primeiro concluir (quem diz é a RPC) e só depois da resposta. IP e user-agent
    // são os deste pedido, usados na hora e nunca gravados.
    if (gravado.novo && chat.ajustes.pixel.servidor) {
      agendarLead(
        {
          tenantId: s.tenantId,
          sessaoId: s.id,
          campaignId: chat.campaignId,
          eventId: s.eventId,
          quando: deps.agora(),
          whatsapp: f.whatsapp,
          email: f.email,
          fbc: s.origem.fbc,
          fbp: s.origem.fbp,
          pagina: s.origem.pagina,
          ip: firstForwardedIp(req.headers.get("x-forwarded-for")),
          userAgent: req.headers.get("user-agent") ?? "",
          etiqueta: f.fim.tag ?? null,
        },
        cadastro,
        deps,
      );
    }
    // Conversão do Google Ads: mesmo ponto, mas à parte do Meta (o `pixel.servidor` é só dele). Só agenda
    // quando a loja configurou conta e conversão; sem clique ou credencial o envio decide e não faz nada.
    if (gravado.novo && chat.ajustes.googleAds.conta && chat.ajustes.googleAds.conversao) {
      agendarConversaoGoogle(
        {
          tenantId: s.tenantId,
          sessaoId: s.id,
          eventId: s.eventId,
          quando: deps.agora(),
          conta: chat.ajustes.googleAds.conta,
          conversao: chat.ajustes.googleAds.conversao,
          gclid: s.origem.gclid,
        },
        cadastro,
        deps,
      );
    }

    // O código curto do visitante vai na mensagem do WhatsApp: é por ele que a conversa acha a visita.
    const resumo =
      jornada && comVisita && (await noPrazo(comVisita)) ? { ...f.resumo, texto: f.mensagemCom(codigoCurto(jornada.g)) } : f.resumo;
    return respostaQualificada(f, (await calada) ? SEM_EVENTO : s.eventId, destinoDaResposta(chat, resumo, link, gravado.captureId));
  } catch (e) {
    return falha("concluir", e);
  }
}

import "server-only";

import { randomUUID } from "node:crypto";

import { after } from "next/server";
import { z } from "zod";

import { origemAutorizada } from "@/lib/chat/dominios";
import { enviarLeadDoChat } from "@/lib/chat/lead-meta";
import { andar } from "@/lib/chat/motor";
import { ID_PUBLICO_RE } from "@/lib/chat/schema";
import type { Andamento, ChatFlow, OrigemDaVisita } from "@/lib/chat/tipos";
import { lerToken } from "@/lib/chat/token";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { chatDaSessao, chatParaTeste, chatPublicado, roteiroDaVersao, type ChatPublicado } from "@/lib/stores/chat-flows";
import { abrirSessao, concluirSessao, lerSessao, marcarEvento, registrarPasso, type SessaoDoChat } from "@/lib/stores/chat-sessions";
import { getCustomDomain } from "@/lib/stores/custom-domains";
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

const DEPS = {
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
  registrarPasso,
  marcarEvento,
  concluirSessao,
  /** O link de campanha do destino `grupo`, lido COM a loja do chat: link de outra loja volta `null`. */
  linkDoGrupo: async (tenantId: string, id: string): Promise<{ id: string; slug: string; dominioAtivo: string | null } | null> => {
    const [link, dominio] = await Promise.all([getTrackedLinkById(tenantId, id), getCustomDomain(tenantId)]);
    if (!link) return null;
    return { id: link.id, slug: link.slug, dominioAtivo: dominio?.status === "active" ? dominio.hostname : null };
  },
  enviarLead: enviarLeadDoChat,
  /** Roda depois da resposta: a visita nunca espera o Meta. */
  depois: (tarefa: () => Promise<unknown>): void => after(tarefa),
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

async function lerCorpo<T>(req: Request, schema: z.ZodType<T>): Promise<{ ok: true; corpo: T } | { ok: false; resposta: Response }> {
  // Corpo declarado grande nem é lido; o tamanho de verdade é conferido depois de ler.
  const declarado = Number(req.headers.get("content-length") ?? "0");
  if (!Number.isFinite(declarado) || declarado > MAX_CORPO) return { ok: false, resposta: erro("corpo", 413) };
  const texto = await req.text();
  if (Buffer.byteLength(texto, "utf8") > MAX_CORPO) return { ok: false, resposta: erro("corpo", 413) };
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
      if (site !== null && !origemAutorizada(site, chat.dominios)) return erro("site", 403);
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
      origem: origemLimpa(c.origem),
      site,
    });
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
    if (await deps.limitar(`chat-passo:${c.sessao}`, 80, 1_800_000)) return erro("limite", 429);

    const s = await deps.lerSessao(c.sessao);
    if (!s) return erro("sessao", 404);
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

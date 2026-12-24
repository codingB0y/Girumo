import "server-only";

import { after } from "next/server";

import { origemAutorizada } from "@/lib/chat/dominios";
import { lerCookie } from "@/lib/chat/widget/origem";
import { hostnameFromHostHeader, isFirstPartyHost } from "@/lib/custom-domains/host";
import { hostServesTenant } from "@/lib/custom-domains/serves-tenant";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { jornadaLigada, lerSite, marcaDaLoja } from "@/lib/stores/jornada-sites";
import { gravarPacote, identificar, juntarCadastroRepetido, respostaDoVisitante, visitantePeloFbp, type CorpoDaIngestao, type VisitanteAchado } from "@/lib/stores/jornada-visitas";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";

import { caminhoLimpo } from "./caminho";
import { CHAVE_RE } from "./codigo";
import { conversaoNaHora } from "./conversoes/na-hora";
import { podeIrAoMeta } from "./ir-ao-meta";
import type { ChaveDePessoa, Superficie, ViaDaLigacao } from "./tipos";

/**
 * As portas que ligam uma visita medida a uma pessoa: chat do site, cadastro do site do lojista e formulário da página
 * do Girumo. Porta nenhuma cai por causa da Jornada: tudo o que grava roda depois da resposta, com try/catch, e a
 * liberação da loja é conferida lá dentro (o banco não confere `journey_enabled`). No log vão a porta, a loja e o erro:
 * nunca telefone nem e-mail.
 */

const DEPS = {
  comBanco: (): boolean => USE_SUPABASE,
  agora: (): Date => new Date(),
  ligada: jornadaLigada,
  gravarPacote,
  identificar,
  visitantePeloFbp,
  lerSite,
  respostaDoVisitante,
  juntarCadastroRepetido,
  /** O contato bom, na hora. Nunca lança. */
  conversaoNaHora,
  depois: (tarefa: () => Promise<unknown>): void => after(tarefa),
  hostDaLoja: (hostname: string, tenantId: string): Promise<boolean> => hostServesTenant(hostname, tenantId),
};
export type DepsDosContatos = typeof DEPS;

/**
 * As chaves da visita que a etiqueta mede: `g` é o visitante, `s` a visita. `c: 2` é a única resposta ao aviso que o
 * navegador manda por aqui: a restrição ("só medir" ou GPC). "Pode" nunca viaja por estas portas.
 */
export type Jornada = { g: string; s: string; c?: 2 };

/**
 * `{ g, s, c? }` (chat) ou `"<visitante>.<visita>[.2]"` (cadastro do site). Sem as duas chaves é `null`, nunca erro;
 * um `c` (ou terceiro pedaço) que não seja o 2 é ignorado, e a visita vale.
 */
export function lerJornada(bruto: unknown): Jornada | null {
  let g: unknown;
  let s: unknown;
  let soMedir = false;
  if (typeof bruto === "string") {
    const partes = bruto.split(".");
    [g, s] = partes;
    soMedir = partes.length === 3 && partes[2] === "2";
  } else if (bruto && typeof bruto === "object") {
    const o = bruto as { g?: unknown; s?: unknown; c?: unknown };
    ({ g, s } = o);
    soMedir = o.c === 2;
  }
  if (typeof g !== "string" || typeof s !== "string" || !CHAVE_RE.test(g) || !CHAVE_RE.test(s)) return null;
  return soMedir ? { g, s, c: 2 } : { g, s };
}

/** A liberação para o caminho da resposta, pedida cedo: erro vale como desligada e nunca fica sem tratamento. */
export function perguntarLigada(tenantId: string, ligada: DepsDosContatos["ligada"] = jornadaLigada): Promise<boolean> {
  return new Promise<boolean>((pronto) => pronto(ligada(tenantId))).catch(() => false);
}

/** O prazo conta de quando a resposta passa a esperar, não de quando se perguntou. */
export async function noPrazo(pergunta: Promise<boolean>, ms = 150): Promise<boolean> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<boolean>((pronto) => {
    relogio = setTimeout(() => pronto(false), ms);
  });
  try {
    return await Promise.race([pergunta, prazo]);
  } finally {
    clearTimeout(relogio);
  }
}

/** Nunca lança, nem quando o `after()` não aceita a tarefa (fora de um pedido). */
function agendar(porta: string, tenantId: string, deps: DepsDosContatos, tarefa: () => Promise<void>, acabou: () => void = () => {}): void {
  const avisar = (e: unknown): void => console.warn(`[jornada] ${porta} ${tenantId}: ${e instanceof Error ? e.message : String(e)}`);
  try {
    deps.depois(async () => {
      try {
        if (!deps.comBanco() || !(await deps.ligada(tenantId))) return;
        await tarefa();
      } catch (e) {
        avisar(e);
      } finally {
        acabou();
      }
    });
  } catch (e) {
    avisar(e);
    acabou();
  }
}

/**
 * O pacote do servidor: não sabe aparelho nem origem, então o banco mantém o que a etiqueta mandou. Do aviso só sabe a
 * restrição, sem a versão do texto.
 */
function pacote(jornada: Jornada, surface: Superficie, quando: Date, events: CorpoDaIngestao["events"] = []): CorpoDaIngestao {
  return {
    visitor_key: jornada.g,
    visit_key: jornada.s,
    at: quando.toISOString(),
    device: null,
    consent: jornada.c === 2 ? "so_medir" : "sem_resposta",
    consent_version: null,
    origin: "servidor",
    surface,
    entry: null,
    city: null,
    region: null,
    pages: [],
    events,
  };
}

function chavesDoContato(whatsapp: string, email: string | null = null): ChaveDePessoa[] {
  const chaves: ChaveDePessoa[] = [];
  const telefone = chaveDoTelefone(whatsapp);
  if (telefone) chaves.push({ tipo: "telefone", valor: telefone });
  if (email) chaves.push({ tipo: "email", valor: sha256Hex(email) });
  return chaves;
}

/** O "pode" que o servidor leu no cookie deste pedido, do mesmo visitante: nunca o que o corpo afirma. */
export type PodeDoPedido = { versao: number; em: Date };

/** Só interessa à loja com aviso, e na versão atual do texto. Sem saber, fica sem resposta. */
async function podeQueVale(tenantId: string, jornada: Jornada, pode: PodeDoPedido | null, deps: DepsDosContatos): Promise<PodeDoPedido | null> {
  if (!pode || jornada.c === 2) return null;
  const site = await deps.lerSite(tenantId).catch(() => null);
  return site?.aviso.modo === "aviso" && site.aviso.versao === pode.versao ? pode : null;
}

/**
 * `journey_identify` não cria visitante: a visita é gravada antes. Sem `visitaId`, a visita é de outro visitante
 * (pedido forjado) e ninguém é ligado.
 */
async function gravarEIdentificar(
  tenantId: string,
  jornada: Jornada,
  chaves: ChaveDePessoa[],
  via: ViaDaLigacao,
  surface: Superficie,
  deps: DepsDosContatos,
  /** A pessoa já está ligada: quem espera a resposta dela ao aviso segue. */
  ligou: () => void = () => {},
  pode: PodeDoPedido | null = null,
): Promise<void> {
  const agora = deps.agora();
  const visita = await deps.gravarPacote(tenantId, {
    ...pacote(jornada, surface, agora), ...(pode ? { consent: "pode" as const, consent_version: pode.versao, consent_at: pode.em.toISOString() } : {}),
  });
  if (!visita.visitaId) return;
  const pessoaId = await deps.identificar(tenantId, { visitante: jornada.g, visita: jornada.s, chaves, via, leadId: null, quando: agora });
  ligou();
  await deps.conversaoNaHora(tenantId, pessoaId);
}

export type ChatAberto = {
  tenantId: string;
  jornada: Jornada;
  sessaoId: string;
  /** A página em que o chat abriu, já sem query. */
  pagina: string | null;
  /** O site que o navegador informou e o servidor já conferiu. */
  site: string;
  /** Os sites autorizados do chat. */
  dominios: string[];
};

/** A página só vale se for de um site do chat; senão fica a raiz do site. */
function enderecoDoChat(c: ChatAberto): { host: string; caminho: string } | null {
  const pagina = c.pagina ? caminhoLimpo(c.pagina) : null;
  const site = caminhoLimpo(c.site);
  // `site` já foi conferido: na página pronta, hospedada pela Girumo, ela mesma é o endereço.
  if (pagina && (pagina.host === site?.host || origemAutorizada(`https://${pagina.host}`, c.dominios))) return pagina;
  return site && { host: site.host, caminho: "/" };
}

/** A sessão do chat nasceu: um evento `chat` na visita. */
export function jornadaChatAbriu(c: ChatAberto, deps: DepsDosContatos = DEPS): void {
  agendar("chat-abriu", c.tenantId, deps, async () => {
    const endereco = enderecoDoChat(c);
    if (!endereco) return;
    const agora = deps.agora();
    const evento = {
      event_key: sha256Hex(`chat:${c.sessaoId}`).slice(0, 16),
      kind: "chat" as const,
      at: agora.toISOString(),
      host: endereco.host,
      path: endereco.caminho,
      label: null,
      product: null,
      value: null,
    };
    await deps.gravarPacote(c.tenantId, pacote(c.jornada, "site", agora, [evento]));
  });
}

/**
 * O chat terminou qualificado: a visita passa a ser da pessoa. A promessa diz `true` quando ela foi ligada, `false` quando se
 * sabe que não vai ser, e nunca rejeita: o Lead do servidor espera por ela para ler a resposta ao aviso.
 */
export function jornadaChatConcluiu(
  c: { tenantId: string; jornada: Jornada; whatsapp: string; email: string | null; pode?: PodeDoPedido | null },
  deps: DepsDosContatos = DEPS,
): Promise<boolean> {
  return new Promise((responder) => {
    const ligou = () => responder(true);
    agendar("chat-concluiu", c.tenantId, deps, async () => {
      const chaves = chavesDoContato(c.whatsapp, c.email);
      if (chaves.length === 0) return;
      await gravarEIdentificar(c.tenantId, c.jornada, chaves, "chat", "site", deps, ligou, await podeQueVale(c.tenantId, c.jornada, c.pode ?? null, deps));
    }, () => responder(false));
  });
}

/**
 * Cadastro do site do lojista. Quem manda é o servidor do site: a visita vem no corpo; sem ela, o `_fbp` acha o
 * visitante desta loja nas últimas 24 horas.
 */
export function jornadaCadastroDoSite(
  c: { tenantId: string; visita: Jornada | null; fbp: string | null; whatsapp: string },
  deps: DepsDosContatos = DEPS,
): void {
  agendar("cadastro", c.tenantId, deps, async () => {
    const chaves = chavesDoContato(c.whatsapp);
    if (chaves.length === 0) return;
    const agora = deps.agora();
    const peloFbp = !c.visita && c.fbp ? deps.visitantePeloFbp(c.tenantId, c.fbp, agora) : Promise.resolve(null);
    const tirarCliques = async (): Promise<boolean> => {
      try {
        const g = c.visita?.g ?? (await peloFbp)?.visitante;
        const { aviso } = await deps.lerSite(c.tenantId);
        const guardada = g ? await deps.respostaDoVisitante(c.tenantId, g, aviso.versao) : "sem_resposta";
        return !podeIrAoMeta(aviso.modo, { soMedir: c.visita?.c === 2 || guardada === "so_medir", pode: guardada === "pode" });
      } catch {
        // Sem saber, vale a recusa: nada do navegador vai à Meta.
        return true;
      }
    };
    // O formulário do site pode já ter gravado este telefone. Juntos: a falha de um não impede o outro.
    await Promise.all([ligarCadastro(c, chaves, peloFbp, agora, deps), deps.juntarCadastroRepetido(c.tenantId, c.whatsapp, tirarCliques)]);
  });
}

async function ligarCadastro(
  c: { tenantId: string; visita: Jornada | null },
  chaves: ChaveDePessoa[],
  peloFbp: Promise<VisitanteAchado | null>,
  agora: Date,
  deps: DepsDosContatos,
): Promise<void> {
  if (c.visita) return gravarEIdentificar(c.tenantId, c.visita, chaves, "cadastro", "site", deps);
  const achado = await peloFbp;
  if (!achado) return;
  await deps.identificar(c.tenantId, {
    visitante: achado.visitante,
    visita: achado.visita,
    chaves,
    via: "cadastro",
    leadId: null,
    quando: agora,
  });
}

/**
 * Os cookies da etiqueta. Com a marca da loja, sempre; sem marca, só no domínio próprio dela (o mesmo critério de
 * `/p/[slug]`): no host do Girumo, que é de todas as lojas, ou no domínio de outra, eles podem ser de qualquer uma.
 */
async function cookiesDaVisita(
  tenantId: string,
  cookie: string,
  host: string | null,
  deps: DepsDosContatos,
): Promise<{ g: string; s: string | null } | null> {
  const marca = marcaDaLoja(tenantId);
  const hostname = hostnameFromHostHeader(host);
  const dominioDaLoja = !isFirstPartyHost(hostname) && (await deps.hostDaLoja(hostname, tenantId));
  const sufixos = dominioDaLoja ? [`_${marca}`, ""] : [`_${marca}`];
  for (const sufixo of sufixos) {
    const g = lerCookie(cookie, `_gj${sufixo}`);
    if (!g || !CHAVE_RE.test(g)) continue;
    // `<visita>.<marca>`
    const s = lerCookie(cookie, `_gjv${sufixo}`)?.split(".", 1)[0];
    return { g, s: s && CHAVE_RE.test(s) ? s : null };
  }
  return null;
}

/** Formulário da página do Girumo: a visita vem nos cookies do próprio pedido. */
export function jornadaCadastroDaPagina(
  c: { tenantId: string; cookie: string | null; host: string | null; whatsapp: string },
  deps: DepsDosContatos = DEPS,
): void {
  agendar("formulario", c.tenantId, deps, async () => {
    const chaves = chavesDoContato(c.whatsapp);
    const visita = chaves.length > 0 && (await cookiesDaVisita(c.tenantId, c.cookie ?? "", c.host, deps));
    if (!visita) return;
    if (visita.s) return gravarEIdentificar(c.tenantId, { g: visita.g, s: visita.s }, chaves, "formulario", "pagina", deps);
    // Cookie da visita vencido: liga só o visitante, sem inventar visita.
    await deps.identificar(c.tenantId, { visitante: visita.g, visita: null, chaves, via: "formulario", leadId: null, quando: deps.agora() });
  });
}

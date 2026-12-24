import "server-only";

import { after } from "next/server";

import { origemAutorizada } from "@/lib/chat/dominios";
import { lerCookie } from "@/lib/chat/widget/origem";
import { hostnameFromHostHeader, isFirstPartyHost } from "@/lib/custom-domains/host";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { jornadaLigada, marcaDaLoja } from "@/lib/stores/jornada-sites";
import { gravarPacote, identificar, visitantePeloFbp, type CorpoDaIngestao } from "@/lib/stores/jornada-visitas";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";

import { caminhoLimpo } from "./caminho";
import { CHAVE_RE } from "./codigo";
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
  depois: (tarefa: () => Promise<unknown>): void => after(tarefa),
};
export type DepsDosContatos = typeof DEPS;

/** As chaves da visita que a etiqueta mede: `g` é o visitante, `s` a visita. */
export type Jornada = { g: string; s: string };

/** `{ g, s }` (chat) ou `"<visitante>.<visita>"` (cadastro do site). O que não for isso é `null`, nunca erro. */
export function lerJornada(bruto: unknown): Jornada | null {
  let g: unknown;
  let s: unknown;
  if (typeof bruto === "string") {
    const partes = bruto.split(".", 3);
    if (partes.length !== 2) return null;
    [g, s] = partes;
  } else if (bruto && typeof bruto === "object") {
    ({ g, s } = bruto as { g?: unknown; s?: unknown });
  }
  return typeof g === "string" && typeof s === "string" && CHAVE_RE.test(g) && CHAVE_RE.test(s) ? { g, s } : null;
}

/** Para o caminho da resposta (a mensagem do WhatsApp): a liberação atrasada ou com erro vale como desligada. */
export async function ligadaNoPrazo(tenantId: string, ligada: DepsDosContatos["ligada"] = jornadaLigada, ms = 150): Promise<boolean> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  try {
    const prazo = new Promise<boolean>((pronto) => {
      relogio = setTimeout(() => pronto(false), ms);
    });
    return await Promise.race([ligada(tenantId), prazo]);
  } catch {
    return false;
  } finally {
    clearTimeout(relogio);
  }
}

/** Nunca lança, nem quando o `after()` não aceita a tarefa (fora de um pedido). */
function agendar(porta: string, tenantId: string, deps: DepsDosContatos, tarefa: () => Promise<void>): void {
  const avisar = (e: unknown): void => console.warn(`[jornada] ${porta} ${tenantId}: ${e instanceof Error ? e.message : String(e)}`);
  try {
    deps.depois(async () => {
      try {
        if (!deps.comBanco() || !(await deps.ligada(tenantId))) return;
        await tarefa();
      } catch (e) {
        avisar(e);
      }
    });
  } catch (e) {
    avisar(e);
  }
}

/** O pacote do servidor: não sabe aparelho, aviso nem origem, então o banco mantém o que a etiqueta mandou. */
function pacote(jornada: Jornada, surface: Superficie, quando: Date, events: CorpoDaIngestao["events"] = []): CorpoDaIngestao {
  return {
    visitor_key: jornada.g,
    visit_key: jornada.s,
    at: quando.toISOString(),
    device: null,
    consent: "sem_resposta",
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
): Promise<void> {
  const agora = deps.agora();
  const visita = await deps.gravarPacote(tenantId, pacote(jornada, surface, agora));
  if (!visita.visitaId) return;
  await deps.identificar(tenantId, { visitante: jornada.g, visita: jornada.s, chaves, via, leadId: null, quando: agora });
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
  if (pagina && origemAutorizada(`https://${pagina.host}`, c.dominios)) return pagina;
  const site = caminhoLimpo(c.site);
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

/** O chat terminou qualificado: a visita passa a ser da pessoa. */
export function jornadaChatConcluiu(
  c: { tenantId: string; jornada: Jornada; whatsapp: string; email: string | null },
  deps: DepsDosContatos = DEPS,
): void {
  agendar("chat-concluiu", c.tenantId, deps, async () => {
    const chaves = chavesDoContato(c.whatsapp, c.email);
    if (chaves.length === 0) return;
    await gravarEIdentificar(c.tenantId, c.jornada, chaves, "chat", "site", deps);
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
    if (c.visita) return gravarEIdentificar(c.tenantId, c.visita, chaves, "cadastro", "site", deps);
    if (!c.fbp) return;
    const agora = deps.agora();
    const achado = await deps.visitantePeloFbp(c.tenantId, c.fbp, agora);
    if (!achado) return;
    await deps.identificar(c.tenantId, {
      visitante: achado.visitante,
      visita: achado.visita,
      chaves,
      via: "cadastro",
      leadId: null,
      quando: agora,
    });
  });
}

/**
 * Os cookies da etiqueta. No host do Girumo, que é de todas as lojas, só os com a marca da loja; no domínio próprio
 * valem também os sem marca.
 */
function cookiesDaVisita(tenantId: string, cookie: string, host: string | null): { g: string; s: string | null } | null {
  const marca = marcaDaLoja(tenantId);
  const sufixos = isFirstPartyHost(hostnameFromHostHeader(host)) ? [`_${marca}`] : [`_${marca}`, ""];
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
    const visita = chaves.length > 0 && cookiesDaVisita(c.tenantId, c.cookie ?? "", c.host);
    if (!visita) return;
    if (visita.s) return gravarEIdentificar(c.tenantId, { g: visita.g, s: visita.s }, chaves, "formulario", "pagina", deps);
    // Cookie da visita vencido: liga só o visitante, sem inventar visita.
    await deps.identificar(c.tenantId, { visitante: visita.g, visita: null, chaves, via: "formulario", leadId: null, quando: deps.agora() });
  });
}

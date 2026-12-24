import "server-only";

import { randomUUID } from "node:crypto";

import { chaveDoTelefone } from "@/lib/pages/phone";
import { checkRateLimit } from "@/lib/security/rate-limit";
import type { ContatoGuardado } from "@/lib/stores/bling-contatos";
import { conversoesDaLoja, enfileirar, vendaDoPedido, type LinhaDaFila, type ParaEnfileirar } from "@/lib/stores/jornada-conversoes";
import { lerDadosDaFila } from "@/lib/stores/jornada-conversoes-dados";
import { lerEsquecimentos, pedidoEsquecido } from "@/lib/stores/jornada-pedidos";
import { jornadaLigada, lerSite, situacaoDaLoja, type AvisoDaLoja, type SituacaoDaLoja } from "@/lib/stores/jornada-sites";
import { navegadorPelaChave } from "@/lib/stores/jornada-visitas";
import { chavesEmOptout } from "@/lib/stores/optouts";

import type { Conversoes } from "./config";
import { podeSair, type Evento, type Plataforma } from "./decidir";
import { esvaziarFila } from "./enviar";
import type { DaHora } from "./meta";
import { permissaoDe } from "./permissao";

/**
 * Por onde sai o que já saía antes da fila (Lead e conversão do chat, Lead da página pronta e do link, pedido e venda do
 * Bling). A chave é só `journey_sites.conversions`: preenchida, o emissor põe na fila; vazia, manda como sempre mandou, com a
 * Jornada ligada ou não. É lida sem cache a cada evento, e cada evento segue um caminho só.
 *
 * O caminho antigo sai quando todas as lojas trocarem: `chat/lead-meta.ts`, `chat/lead-google.ts`, `mandarLead` em
 * `modelos/cadastro.ts` e o envio de `bling/processar-meta.ts`.
 */

export type Caminho = {
  /** Preenchido = fila. */
  conversoes: Conversoes | null;
  /** `null` = Jornada desligada: só o descadastro é conferido, e o envio é o de sempre. */
  loja: { aviso: AvisoDaLoja; telefonesDaLoja: string[] } | null;
  /** Desligou a Jornada e tinha o aviso ligado: a recusa e o esquecimento já dados continuam valendo. O aviso vem sem valer, porque ninguém mais pode responder. */
  guardado?: { aviso: AvisoDaLoja; telefonesDaLoja: string[] };
  /** Suspensa ou cancelada: nada sai pelo servidor. Reativada, volta como estava. */
  encerrada?: true;
};

type DepsDoCaminho = {
  ligada: (tenantId: string) => Promise<boolean>;
  conversoes: (tenantId: string) => Promise<Conversoes | null>;
  site: (tenantId: string) => Promise<{ aviso: AvisoDaLoja; telefonesDaLoja: string[] }>;
  situacao: (tenantId: string) => Promise<SituacaoDaLoja>;
};
const DEPS_DO_CAMINHO: DepsDoCaminho = { ligada: jornadaLigada, conversoes: conversoesDaLoja, site: lerSite, situacao: situacaoDaLoja };

export async function caminhoDaLoja(tenantId: string, deps: DepsDoCaminho = DEPS_DO_CAMINHO): Promise<Caminho> {
  // Antes de tudo: `lerSite` cria a linha, e loja desligada não ganha uma. E sem a Jornada não há rodada que esvazie a fila.
  // O estado que não deu para ler não muda o que sempre saiu.
  const [ligada, situacao] = await Promise.all([deps.ligada(tenantId), insistir(() => deps.situacao(tenantId)).catch((e: unknown) => {
    console.warn(`[jornada/conversoes] loja ${tenantId}: estado da loja não lido: ${motivoSemDado(e)}`);
    return null;
  })]);
  if (situacao?.encerrada) return { conversoes: null, loja: null, encerrada: true };
  if (!ligada) {
    const site = situacao?.site;
    return { conversoes: null, loja: null, ...(site?.aviso.modo === "aviso" ? { guardado: { aviso: { ...site.aviso, modo: "sem_aviso" }, telefonesDaLoja: site.telefonesDaLoja } } : {}) };
  }
  const [conversoes, { aviso, telefonesDaLoja }] = await Promise.all([deps.conversoes(tenantId), deps.site(tenantId)]);
  return { conversoes, loja: { aviso, telefonesDaLoja } };
}

/** A resposta ao aviso manda: a loja o ligou (mesmo que tenha desligado a Jornada depois), ou já trocou para a fila. Fora disso, o que sai hoje continua saindo. */
export const obedeceAoAviso = (c: Caminho): boolean => c.conversoes !== null || c.loja?.aviso.modo === "aviso" || c.guardado !== undefined;

const pausa = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
/** Para o que roda uma vez só, depois da resposta: um soluço do banco não perde o evento. */
export async function insistir<T>(f: () => Promise<T>, esperas: readonly number[] = [200, 1000]): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await f();
    } catch (e) {
      if (i >= esperas.length) throw e;
      await pausa(esperas[i]);
    }
  }
}

const lembrados = new Map<string, Caminho>();
const MAX_LEMBRADOS = 1000;
/**
 * Para o que roda uma vez só: insiste e, com o banco fora, vale o último caminho que esta instância leu da loja. O que sai hoje
 * não se perde por causa desta leitura. Nunca lido: lança, e nada sai sem saber.
 */
export async function caminhoSeguro(tenantId: string, ler: (tenantId: string) => Promise<Caminho> = caminhoDaLoja): Promise<Caminho> {
  try {
    const lido = await insistir(() => ler(tenantId));
    if (!lembrados.has(tenantId) && lembrados.size >= MAX_LEMBRADOS) lembrados.delete(lembrados.keys().next().value as string);
    lembrados.set(tenantId, lido);
    return lido;
  } catch (e) {
    const lembrado = lembrados.get(tenantId);
    if (!lembrado) throw e;
    return lembrado;
  }
}

/** As stores da Jornada só lançam `lugar: código`. Outra mensagem pode trazer dado de pessoa. */
export const motivoSemDado = (e: unknown): string => (e instanceof Error && /^[a-z_]{1,60}: [\w ç]{1,20}$/.test(e.message) ? e.message : "erro inesperado");

// --- Quem ainda manda direto pergunta antes -----------------------------------------------------

export type QuemSeria = {
  evento: Evento;
  plataforma: Plataforma;
  em: Date;
  /** E.164 de quem deixou o contato. */
  telefone?: string;
  cadastroId?: string | null;
  bling?: { pedidoId: number; orderId: string | null; contato: ContatoGuardado | null };
  /** O "pode" que veio no cookie deste pedido, com a versão do texto: a etiqueta pode ainda não tê-lo mandado ao banco. */
  podeNaVersao?: number | null;
  /** O clique no link: a chave do navegador (`null` = sem chave). Com aviso, quem chama já conferiu o "pode" no cookie dele. */
  navegador?: string | null;
};
const DEPS_DA_PERMISSAO = { dados: lerDadosDaFila, optouts: chavesEmOptout, esquecimentos: lerEsquecimentos, navegador: navegadorPelaChave, venda: vendaDoPedido, limitar: checkRateLimit };
export type DepsDaPermissao = typeof DEPS_DA_PERMISSAO;

const repetidas = new Map<string, { ate: number; pode: Promise<boolean> }>();
const REPETE_MS = 60_000;
const MAX_REPETIDAS = 1000;
const PRAZO_DA_PERGUNTA_MS = 8_000;
/** A mesma pergunta em menos de um minuto tem a mesma resposta, sem voltar ao banco. A que falhou não fica guardada. */
function repetir(pergunta: string, responder: () => Promise<boolean>): Promise<boolean> {
  const guardada = repetidas.get(pergunta);
  if (guardada && guardada.ate > Date.now()) return guardada.pode;
  // Com prazo: uma leitura que nunca volta não prende os cliques de um minuto inteiro.
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<never>((_, falhar) => {
    relogio = setTimeout(() => falhar(new Error("permissao: sem resposta")), PRAZO_DA_PERGUNTA_MS);
  });
  const pode = Promise.race([responder(), prazo]).finally(() => clearTimeout(relogio));
  repetidas.delete(pergunta);
  if (repetidas.size >= MAX_REPETIDAS) repetidas.delete(repetidas.keys().next().value as string);
  repetidas.set(pergunta, { ate: Date.now() + REPETE_MS, pode });
  pode.catch(() => {
    if (repetidas.get(pergunta)?.pode === pode) repetidas.delete(pergunta);
  });
  return pode;
}

/** `podeSair` para quem não passa pela fila. Lança se não der para saber. */
export async function podeMandar(tenantId: string, caminho: Caminho, q: QuemSeria, deps: DepsDaPermissao = DEPS_DA_PERMISSAO): Promise<boolean> {
  if (caminho.encerrada) return false;
  const loja = caminho.loja ?? caminho.guardado ?? null;
  const obedece = obedeceAoAviso(caminho);
  if (q.bling) {
    if (!loja) return true;
    const { pedidoId, orderId, contato } = q.bling;
    if (pedidoEsquecido({ id: pedidoId, orderId, contatoId: contato?.blingContactId ?? null }, q.em, await deps.esquecimentos(tenantId))) return false;
    // O descadastro do contato o motor do Bling já olhou.
    if (!obedece) return true;
    // Venda de balcão, com o telefone da própria loja: o e-mail que houver no contato não diz quem comprou, e não vai.
    if (contato?.phoneKey && loja.telefonesDaLoja.includes(contato.phoneKey)) return false;
  }
  if (!obedece && q.telefone) {
    const chave = chaveDoTelefone(q.telefone);
    return !chave || !(await deps.optouts(tenantId)).has(chave);
  }
  const navegador = loja && q.navegador ? await deps.navegador(tenantId, q.navegador) : null;
  if (obedece && navegador?.resposta === "so_medir") return false;
  // Clique de quem não se sabe quem é: vale o que o cookie disse.
  if (q.navegador !== undefined && !navegador?.pessoaId && !q.cadastroId) return true;
  const pessoaId = navegador?.pessoaId ?? null;
  if (q.navegador === undefined) return perguntar(tenantId, caminho, q, null, deps);
  // Endereço público, e daqui em diante são muitas leituras: a mesma pessoa clicando sem parar não as repete. O teto é o das instâncias juntas.
  const quem = `${tenantId}:${q.cadastroId ?? ""}:${pessoaId ?? ""}:${caminho.guardado ? "guardado" : obedece ? (loja?.aviso.versao ?? 0) : "sem aviso"}`;
  return repetir(quem, async () => !(await deps.limitar(`jornada-link:${quem}`, 20, 60_000)) && perguntar(tenantId, caminho, q, pessoaId, deps));
}

/** O que só o banco sabe da pessoa. */
async function perguntar(tenantId: string, caminho: Caminho, q: QuemSeria, pessoaId: string | null, deps: DepsDaPermissao): Promise<boolean> {
  const loja = caminho.loja ?? caminho.guardado ?? null;
  const id = randomUUID();
  const linha: LinhaDaFila = {
    id, evento: q.evento, plataforma: q.plataforma, chave: "direto", destino: null, pessoaId,
    vendaId: q.bling ? await deps.venda(tenantId, q.bling.pedidoId) : null,
    cadastroId: q.cadastroId ?? null, em: q.em, criadaEm: q.em, valor: null, motivo: null, tentativas: 0, enviadaEm: null, posse: "",
  };
  const contatos = q.bling?.contato ? new Map([[id, q.bling.contato]]) : undefined;
  const [dados, optouts] = await Promise.all([deps.dados(tenantId, [linha], loja?.telefonesDaLoja ?? [], contatos), deps.optouts(tenantId)]);
  const d = dados.get(id);
  if (!d || d.esquecida) return false;
  if (!loja || !obedeceAoAviso(caminho)) return !d.telefones.some((t) => optouts.has(t));
  const versao = q.podeNaVersao ?? (q.navegador !== undefined ? loja.aviso.versao : null);
  const doCookie = versao !== null && loja.aviso.modo === "aviso" ? [{ resposta: "pode" as const, versao }] : [];
  return podeSair({ uso: "conversao", ...permissaoDe({ ...d, navegadores: [...d.navegadores, ...doCookie] }, loja.aviso, optouts) }).envia;
}

// --- Pela fila, na hora -------------------------------------------------------------------------

const PRAZO_MS = 15_000;
const DEPS_DA_HORA = { enfileirar, esvaziar: esvaziarFila };

/** Põe na fila e já tenta mandar. Só dentro de um `after()`. O que não sair aqui é do cron. */
export async function mandarPelaFila(
  tenantId: string, conversoes: Conversoes, linhas: readonly ParaEnfileirar[], daHora: DaHora, deps: typeof DEPS_DA_HORA = DEPS_DA_HORA,
): Promise<void> {
  // Repetir não duplica: a chave é única.
  const ids = await insistir(() => deps.enfileirar(tenantId, linhas));
  if (ids.length === 0) return;
  const fim = Date.now() + PRAZO_MS;
  try {
    await deps.esvaziar(tenantId, { conversoes, plataformas: ["meta", "google"], ids, daHora, acabou: () => Date.now() >= fim });
  } catch (e) {
    console.warn(`[jornada/conversoes] loja ${tenantId}: não saiu na hora: ${motivoSemDado(e)}`);
  }
}

import "server-only";

import { randomUUID } from "node:crypto";

import { chaveDoTelefone } from "@/lib/pages/phone";
import { checkRateLimit } from "@/lib/security/rate-limit";
import type { ContatoGuardado } from "@/lib/stores/bling-contatos";
import { conversoesDaLoja, enfileirar, vendaDoPedido, type LinhaDaFila, type ParaEnfileirar } from "@/lib/stores/jornada-conversoes";
import { lerDadosDaFila } from "@/lib/stores/jornada-conversoes-dados";
import { lerEsquecimentos, pedidoEsquecido } from "@/lib/stores/jornada-pedidos";
import { jornadaLigada, lerSite, type AvisoDaLoja } from "@/lib/stores/jornada-sites";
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
  /** `null` = Jornada desligada: nada é conferido, e o envio é o de sempre. */
  loja: { aviso: AvisoDaLoja; telefonesDaLoja: string[] } | null;
};

const DEPS_DO_CAMINHO = { ligada: jornadaLigada, conversoes: conversoesDaLoja, site: lerSite };

export async function caminhoDaLoja(tenantId: string, deps: typeof DEPS_DO_CAMINHO = DEPS_DO_CAMINHO): Promise<Caminho> {
  // Antes de tudo: `lerSite` cria a linha, e loja desligada não ganha uma. E sem a Jornada não há rodada que esvazie a fila.
  if (!(await deps.ligada(tenantId))) return { conversoes: null, loja: null };
  const [conversoes, { aviso, telefonesDaLoja }] = await Promise.all([deps.conversoes(tenantId), deps.site(tenantId)]);
  return { conversoes, loja: { aviso, telefonesDaLoja } };
}

/** A resposta ao aviso manda: a loja o ligou, ou já trocou para a fila. Fora disso, o que sai hoje continua saindo. */
export const obedeceAoAviso = (c: Caminho): boolean => c.conversoes !== null || c.loja?.aviso.modo === "aviso";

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
  /** O clique no link: a chave do navegador (`null` = sem chave). Com aviso, quem chama já conferiu o "pode" no cookie dele. */
  navegador?: string | null;
};
const DEPS_DA_PERMISSAO = { dados: lerDadosDaFila, optouts: chavesEmOptout, esquecimentos: lerEsquecimentos, navegador: navegadorPelaChave, venda: vendaDoPedido, limitar: checkRateLimit };
export type DepsDaPermissao = typeof DEPS_DA_PERMISSAO;

/** `podeSair` para quem não passa pela fila. Lança se não der para saber. */
export async function podeMandar(tenantId: string, caminho: Caminho, q: QuemSeria, deps: DepsDaPermissao = DEPS_DA_PERMISSAO): Promise<boolean> {
  const { loja } = caminho;
  if (!loja) return true;
  const obedece = obedeceAoAviso(caminho);
  if (q.bling) {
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
  const navegador = q.navegador ? await deps.navegador(tenantId, q.navegador) : null;
  if (obedece && navegador?.resposta === "so_medir") return false;
  // Clique de quem não se sabe quem é: vale o que o cookie disse.
  if (q.navegador !== undefined && !navegador?.pessoaId && !q.cadastroId) return true;
  // Endereço público, e daqui em diante são muitas leituras: a mesma pessoa clicando sem parar não as repete.
  if (q.navegador !== undefined && (await deps.limitar(`jornada-link:${tenantId}:${q.cadastroId ?? navegador?.pessoaId}`, 20, 60_000))) return false;

  const id = randomUUID();
  const linha: LinhaDaFila = {
    id, evento: q.evento, plataforma: q.plataforma, chave: "direto", destino: null, pessoaId: navegador?.pessoaId ?? null,
    vendaId: q.bling ? await deps.venda(tenantId, q.bling.pedidoId) : null,
    cadastroId: q.cadastroId ?? null, em: q.em, criadaEm: q.em, valor: null, motivo: null, tentativas: 0, enviadaEm: null, posse: "",
  };
  const contatos = q.bling?.contato ? new Map([[id, q.bling.contato]]) : undefined;
  const [dados, optouts] = await Promise.all([deps.dados(tenantId, [linha], loja.telefonesDaLoja, contatos), deps.optouts(tenantId)]);
  const d = dados.get(id);
  if (!d || d.esquecida) return false;
  if (!obedece) return !d.telefones.some((t) => optouts.has(t));
  const doCookie = q.navegador !== undefined && loja.aviso.modo === "aviso" ? [{ resposta: "pode" as const, versao: loja.aviso.versao }] : [];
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

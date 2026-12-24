import "server-only";

import { escolherPixel, opcoesDePixel, type CampanhaComMetadata, type PixelEscolhido } from "@/lib/bling/eventos-meta";
import { sendCapiEvent, type CapiEvent } from "@/lib/campaigns/meta-capi";
import { readIntegracoes } from "@/lib/campaigns/settings";
import { credencialDoGoogle, type CredencialDoGoogle } from "@/lib/chat/google-credencial";
import { depsComToken, enviarCorpo, lerResultado } from "@/lib/google/data-manager";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { listCampaignGroups } from "@/lib/stores/campaign-groups";
import { marcarReautorizar } from "@/lib/stores/googleads-conexoes";
import * as fila from "@/lib/stores/jornada-conversoes";
import type { LinhaDaFila, ResultadoDaLinha } from "@/lib/stores/jornada-conversoes";
import { lerDadosDaFila, type DadosDaLinha } from "@/lib/stores/jornada-conversoes-dados";
import { lerSite, type AvisoDaLoja } from "@/lib/stores/jornada-sites";
import { chavesEmOptout } from "@/lib/stores/optouts";

import { destinoDoGoogle, lerDestinoDoGoogle, type Conversoes } from "./config";
import { decidirLinha, MAX_RECUSAS, MAX_TENTATIVAS, proximaTentativa, proximoOlhar, respostaDaPessoa, type Plataforma } from "./decidir";
import { corpoDoLote, eventoDoGoogle, idsDoLote, JA_ESTAVA_LA, lerResultadoDoPedido, type DestinoDoGoogle, type EventoDoGoogle } from "./google";
import { corpoDaMeta, lerFalhaDaMeta, type DaHora, type Falha } from "./meta";

/**
 * Esvazia a fila de uma loja: pega um lote, decide linha a linha (`decidirLinha`), manda o que pode e grava. O dado da
 * pessoa e o hash dela só existem aqui, em memória. No log e em `last_error` só vai código.
 */

const LOTE = 50;
/** O mesmo do emissor do Bling: encurtar faria a Meta concluir um envio que nós demos por perdido. */
const TIMEOUT_DA_META_MS = 10_000;
const MINUTO_MS = 60_000;

export const DEPS_DO_ENVIO = {
  agora: (): Date => new Date(),
  aviso: async (tenantId: string): Promise<{ aviso: AvisoDaLoja; telefonesDaLoja: string[] }> => {
    const { aviso, telefonesDaLoja } = await lerSite(tenantId);
    return { aviso, telefonesDaLoja };
  },
  optouts: chavesEmOptout,
  campanhas: async (tenantId: string): Promise<CampanhaComMetadata[]> =>
    (await listCampaignGroups(tenantId)).map(({ id, name, metadata }) => ({ id, name, metadata })),
  credencial: (tenantId: string, conta: string): Promise<CredencialDoGoogle> => credencialDoGoogle(tenantId, conta),
  marcarReautorizar,
  dados: lerDadosDaFila,
  pegar: fila.pegar,
  gravar: fila.gravarResultados,
  paraConferir: fila.paraConferir,
  gravarConferencia: fila.gravarConferencia,
  meta: sendCapiEvent,
  /** Sem `token`, a conta de serviço da Girumo. */
  google: (corpo: object, ids: readonly string[], token?: string) => enviarCorpo(corpo, ids, token ? depsComToken(token) : undefined),
  resultado: (pedido: string, token?: string) => lerResultado(pedido, token ? depsComToken(token) : undefined),
};
export type DepsDoEnvio = typeof DEPS_DO_ENVIO;

/** Uma plataforma que parou nesta rodada: nada mais vai a ela. `selo` diz qual código foi recusado. */
export type Parada = { tipo: "credencial"; selo: string } | { tipo: "espera" };
export type Resumo = { enviadas: number; pulados: number; falhas: number; paradas: Partial<Record<Plataforma, Parada>>; usadas: Set<Plataforma> };

const seloDe = (segredo: string): string => sha256Hex(segredo).slice(0, 12);

/** O pixel da vez e um selo do código dele; `null` = a loja não tem, ou tem vários e não escolheu. */
export function pixelDaLoja(campanhas: readonly CampanhaComMetadata[], c: Conversoes | null, destino: string | null): (PixelEscolhido & { nome: string; evento: string }) | null {
  let pixel: PixelEscolhido | null = null;
  if (destino) {
    const iguais = opcoesDePixel(campanhas).filter((o) => o.pixelId === destino);
    const escolhida = iguais.find((o) => o.campaignId === c?.meta_campaign_id);
    // Como em `escolherPixel`: só a campanha escolhida leva o código de teste.
    pixel = escolhida ?? (iguais.length > 0 ? { ...iguais.reduce((a, b) => (b.campaignId < a.campaignId ? b : a)), testCode: null } : null);
  } else {
    const escolha = escolherPixel(campanhas, c?.meta_campaign_id ?? null);
    // Escolhida que perdeu o pixel não cai para outra: a loja disse qual queria.
    pixel = escolha.ok && (!c?.meta_campaign_id || escolha.pixel.campaignId === c.meta_campaign_id) ? escolha.pixel : null;
  }
  const campanha = campanhas.find((x) => x.id === pixel?.campaignId);
  return pixel && campanha ? { ...pixel, nome: campanha.name ?? "", evento: readIntegracoes(campanha.metadata).meta.evento } : null;
}

/** O selo do que a loja usa hoje em cada plataforma: mudou, a loja trocou o código ou reconectou. */
export async function selosDaLoja(tenantId: string, c: Conversoes, deps: DepsDoEnvio = DEPS_DO_ENVIO): Promise<Record<Plataforma, string | null>> {
  const pixel = pixelDaLoja(await deps.campanhas(tenantId), c, null);
  const credencial = c.google ? await deps.credencial(tenantId, c.google.account_id) : null;
  return { meta: pixel ? seloDe(pixel.token) : null, google: credencial?.tipo === "loja" ? seloDe(credencial.selo) : (credencial?.tipo ?? null) };
}

type DoEnvio = { ok: true; pedido: string | null } | { ok: false; tipo: Falha; codigo: string };
type DoItem = { ok: true; pedido: string | null; indice: number } | { ok: false; tipo: Falha; codigo: string } | { ok: false; tipo: "sem_tempo" };

/** Um evento torto derruba o pedido inteiro: recusado, o lote se divide até sobrar só ele. */
export async function enviarDividindo<T>(itens: readonly T[], enviar: (lote: readonly T[]) => Promise<DoEnvio>, acabou: () => boolean): Promise<DoItem[]> {
  let parou: DoItem | null = null;
  const mandar = async (lote: readonly T[]): Promise<DoItem[]> => {
    if (parou) return lote.map(() => parou as DoItem);
    if (acabou()) return lote.map(() => ({ ok: false, tipo: "sem_tempo" }));
    const r = await enviar(lote);
    if (r.ok) return lote.map((_, indice) => ({ ok: true, pedido: r.pedido, indice }));
    if (r.tipo !== "recusa") {
      parou = r;
      return lote.map(() => r);
    }
    if (lote.length === 1) return [r];
    const meio = Math.ceil(lote.length / 2);
    return [...(await mandar(lote.slice(0, meio))), ...(await mandar(lote.slice(meio)))];
  };
  return itens.length === 0 ? [] : mandar(itens);
}

type Pronta<T> = { linha: LinhaDaFila; corpo: T };
type Destino<T> = { ref: string; itens: Pronta<T>[]; enviar: (lote: readonly Pronta<T>[]) => Promise<DoEnvio>; selo: string };

/** Uma rodada na loja. `ids`: só estas linhas (a primeira tentativa, logo depois de a pessoa agir). */
export async function esvaziarFila(
  tenantId: string,
  p: { conversoes: Conversoes; plataformas: readonly Plataforma[]; acabou: () => boolean; ids?: readonly string[]; daHora?: DaHora },
  deps: DepsDoEnvio = DEPS_DO_ENVIO,
): Promise<Resumo> {
  const resumo: Resumo = { enviadas: 0, pulados: 0, falhas: 0, paradas: {}, usadas: new Set() };
  const vez = criarVez(tenantId, p.conversoes, deps);
  while (!p.acabou()) {
    const abertas = p.plataformas.filter((x) => !resumo.paradas[x]);
    if (abertas.length === 0) break;
    const linhas = await deps.pegar(tenantId, abertas, LOTE, p.ids ?? null);
    if (linhas.length === 0) break;
    const resultados = await vez(linhas, p.acabou, p.daHora ?? null, resumo);
    await gravar(tenantId, linhas[0].posse, resultados, deps);
    for (const r of resultados) {
      if (r.status === "pulado") resumo.pulados += 1;
      else if (r.last_error) resumo.falhas += 1;
      else if (r.sent_at) resumo.enviadas += 1;
    }
    if (linhas.length < LOTE) break;
  }
  return resumo;
}

/** O que já saiu tem de ficar escrito: insiste. Se nem assim, a linha volta em 10 minutos com a mesma chave. */
async function gravar(tenantId: string, posse: string, linhas: ResultadoDaLinha[], deps: DepsDoEnvio): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      await deps.gravar(tenantId, posse, linhas);
      return;
    } catch (e) {
      if (i >= 2) throw e;
    }
  }
}

function criarVez(tenantId: string, c: Conversoes, deps: DepsDoEnvio) {
  // Uma leitura por rodada, e só se houver linha.
  let lidos: Promise<{ loja: Awaited<ReturnType<DepsDoEnvio["aviso"]>>; optouts: Set<string>; campanhas: CampanhaComMetadata[] }> | null = null;
  const daLoja = () => (lidos ??= (async () => {
    const [loja, optouts, campanhas] = await Promise.all([deps.aviso(tenantId), deps.optouts(tenantId), deps.campanhas(tenantId)]);
    return { loja, optouts, campanhas };
  })());
  const credenciais = new Map<string, Promise<CredencialDoGoogle>>();
  const credencial = (conta: string) => {
    const guardada = credenciais.get(conta) ?? deps.credencial(tenantId, conta);
    credenciais.set(conta, guardada);
    return guardada;
  };

  return async (linhas: LinhaDaFila[], acabou: () => boolean, daHora: DaHora | null, resumo: Resumo): Promise<ResultadoDaLinha[]> => {
    const { loja, optouts, campanhas } = await daLoja();
    const dados = await deps.dados(tenantId, linhas, loja.telefonesDaLoja);
    const agora = deps.agora();
    const resultados: ResultadoDaLinha[] = [];
    const daMeta = new Map<string, Destino<CapiEvent>>();
    const doGoogle = new Map<string, Destino<EventoDoGoogle>>();

    for (const linha of linhas) {
      const d = dados.get(linha.id);
      if (!d) continue;
      const fatos = decisaoDe(linha, d, c, loja.aviso, optouts);
      let destino: { por: "meta"; pixel: NonNullable<ReturnType<typeof pixelDaLoja>>; corpo: CapiEvent | null }
        | { por: "google"; ref: string; alvo: DestinoDoGoogle; credencial: CredencialDoGoogle; corpo: EventoDoGoogle | null } | null = null;
      // A conta e o corpo só depois da permissão: sem ela, nem o hash nasce.
      if (decidirLinha({ ...fatos, temConta: true, temDado: true }, agora).envia) {
        destino = linha.plataforma === "meta" ? prepararMeta(linha, d, c, campanhas, daHora) : await prepararGoogle(linha, d, c, credencial, fatos.consentiu);
      }
      const decisao = decidirLinha({ ...fatos, temConta: destino !== null, temDado: !!destino?.corpo }, agora);
      if (!decisao.envia) {
        resultados.push(pulada(linha, decisao.motivo, agora));
      } else if (destino?.por === "meta" && destino.corpo) {
        const { pixel, corpo } = destino;
        const grupo = daMeta.get(pixel.pixelId) ?? { ref: pixel.pixelId, itens: [], selo: seloDe(pixel.token), enviar: paraMeta(tenantId, pixel, deps) };
        grupo.itens.push({ linha, corpo });
        daMeta.set(pixel.pixelId, grupo);
      } else if (destino?.por === "google" && destino.corpo) {
        const { ref, alvo, corpo } = destino;
        const grupo = doGoogle.get(ref) ?? { ref, itens: [], selo: seloDoGoogle(destino.credencial), enviar: paraGoogle(tenantId, alvo, destino.credencial, deps) };
        grupo.itens.push({ linha, corpo });
        doGoogle.set(ref, grupo);
      }
    }
    resultados.push(...(await mandarDestinos("meta", [...daMeta.values()], acabou, agora, resumo)));
    resultados.push(...(await mandarDestinos("google", [...doGoogle.values()], acabou, agora, resumo)));
    return resultados;
  };
}

function decisaoDe(linha: LinhaDaFila, d: DadosDaLinha, c: Conversoes, aviso: AvisoDaLoja, optouts: ReadonlySet<string>) {
  const resposta = respostaDaPessoa(d.navegadores, aviso.versao);
  return {
    em: linha.em, correcao: linha.enviadaEm !== null, esquecida: d.esquecida, venda: d.venda, yampiJaAvisa: c.yampi_ja_avisa,
    ligada: linha.plataforma === "meta" || linha.evento === "contato" || c.google !== null,
    permissao: {
      aviso: aviso.modo === "aviso" ? ("aviso" as const) : ("sem_aviso" as const), resposta, visitou: d.navegadores.length > 0,
      semVisita: aviso.sem_visita === true, declarado: !!aviso.declarado_em, descadastrada: d.telefones.some((t) => optouts.has(t)),
    },
    consentiu: resposta === "pode",
  };
}

function prepararMeta(linha: LinhaDaFila, d: DadosDaLinha, c: Conversoes, campanhas: CampanhaComMetadata[], daHora: DaHora | null) {
  const pixel = pixelDaLoja(campanhas, c, linha.destino);
  if (!pixel) return null;
  const corpo = corpoDaMeta(linha.evento, { chave: linha.chave, em: linha.em, ...d.meta, campanha: { nome: pixel.nome, evento: pixel.evento }, daHora });
  return { por: "meta" as const, pixel, corpo };
}

async function prepararGoogle(linha: LinhaDaFila, d: DadosDaLinha, c: Conversoes, credencial: (conta: string) => Promise<CredencialDoGoogle>, consentiu: boolean) {
  const acao = linha.evento === "venda" ? c.google?.venda : linha.evento === "contato_bom" ? c.google?.contato_bom : null;
  const ref = linha.destino ?? (c.google && acao ? destinoDoGoogle(c.google.account_id, acao) : null);
  const alvo = lerDestinoDoGoogle(ref);
  if (!ref || !alvo) return null;
  const da = await credencial(alvo.conta);
  // A conta deixou de ser a que a loja conectou. A de serviço da Girumo só vale para o chat, que a loja já configurava com ela.
  if (da.tipo === "girumo" && linha.evento !== "contato") return null;
  const contato = linha.evento === "contato";
  // Cancelada: o mesmo evento, com a mesma chave, valendo zero.
  const valor = linha.evento === "venda" ? (linha.motivo === "cancelada" ? 0 : linha.valor) : null;
  const corpo = eventoDoGoogle({
    chave: linha.chave, em: linha.em, clique: d.clique, valor,
    // O do chat leva só o clique, como hoje.
    telefones: contato ? [] : d.telefones, emails: contato ? [] : d.emails, consentiu: consentiu && !contato,
  });
  return { por: "google" as const, ref, alvo: { ...alvo, loginConta: da.tipo === "loja" ? da.loginConta : null }, credencial: da, corpo };
}

const seloDoGoogle = (c: CredencialDoGoogle): string => (c.tipo === "loja" ? seloDe(c.selo) : c.tipo);

function paraMeta(tenantId: string, pixel: PixelEscolhido, deps: DepsDoEnvio) {
  return async (lote: readonly Pronta<CapiEvent>[]): Promise<DoEnvio> => {
    const r = await deps.meta({
      pixelId: pixel.pixelId, token: pixel.token, timeoutMs: TIMEOUT_DA_META_MS,
      payload: { data: lote.map((i) => i.corpo), ...(pixel.testCode ? { test_event_code: pixel.testCode } : {}) },
    });
    if (r.ok) return { ok: true, pedido: null };
    const falha = lerFalhaDaMeta(r.raw);
    console.warn(`[jornada/conversoes] loja ${tenantId}: ${falha.codigo}, lote de ${lote.length}`);
    return { ok: false, ...falha };
  };
}

function lerFalhaDoGoogle(status: number): { tipo: Falha; codigo: string } {
  const tipo = status === 401 || status === 403 ? "credencial" : status === 0 || status === 408 || status === 429 || status >= 500 ? "espera" : "recusa";
  return { tipo, codigo: status === 0 ? "google sem resposta" : `google ${status}` };
}

function paraGoogle(tenantId: string, alvo: DestinoDoGoogle, credencial: CredencialDoGoogle, deps: DepsDoEnvio) {
  return async (lote: readonly Pronta<EventoDoGoogle>[]): Promise<DoEnvio> => {
    if (credencial.tipo === "reautorizar") return { ok: false, tipo: "credencial", codigo: "google sem conexao" };
    if (credencial.tipo === "sem_entrada") return { ok: false, tipo: "espera", codigo: "google sem token" };
    const corpos = lote.map((i) => i.corpo);
    const r = await deps.google(corpoDoLote(alvo, corpos, false), idsDoLote(alvo, corpos), credencial.tipo === "loja" ? credencial.token : undefined);
    if (r.ok) return { ok: true, pedido: r.requestId };
    // Sem a chave da Girumo nenhum pedido saiu: é problema nosso, e a loja não é avisada.
    const falha = r.semToken ? { tipo: "espera" as const, codigo: "google sem token" } : lerFalhaDoGoogle(r.status);
    console.warn(`[jornada/conversoes] loja ${tenantId}: ${falha.codigo}, lote de ${lote.length}: ${r.status === 0 ? "" : r.erro}`);
    if (r.status === 401 && credencial.tipo === "loja") {
      await deps.marcarReautorizar(tenantId, "api_401", credencial.selo).catch(() => console.warn(`[jornada/conversoes] loja ${tenantId}: não marcou reautorizar`));
    }
    return { ok: false, ...falha };
  };
}

async function mandarDestinos<T>(por: Plataforma, destinos: Destino<T>[], acabou: () => boolean, agora: Date, resumo: Resumo): Promise<ResultadoDaLinha[]> {
  const resultados: ResultadoDaLinha[] = [];
  for (const d of destinos) {
    const parada = resumo.paradas[por];
    // Um destino parado não prende o outro só quando o código é outro (o pixel do chat e o da loja).
    if (parada?.tipo === "espera" || (parada?.tipo === "credencial" && parada.selo === d.selo)) {
      resultados.push(...d.itens.map(({ linha }) => devolvida(linha, agora)));
      continue;
    }
    const itens = await enviarDividindo(d.itens, d.enviar, acabou);
    itens.forEach((r, i) => {
      const { linha } = d.itens[i];
      if (r.ok) resumo.usadas.add(por);
      else if (r.tipo === "credencial") resumo.paradas[por] = { tipo: "credencial", selo: d.selo };
      else if (r.tipo === "espera") resumo.paradas[por] = { tipo: "espera" };
      resultados.push(r.ok ? enviada(linha, d.ref, r, agora) : r.tipo === "sem_tempo" || r.tipo === "credencial" ? devolvida(linha, agora, r.tipo === "credencial" ? r.codigo : null) : tentada(linha, d.ref, r, agora));
    });
  }
  return resultados;
}

const motivoGuardado = (linha: LinhaDaFila): "cancelada" | null => (linha.motivo === "cancelada" ? "cancelada" : null);

function enviada(linha: LinhaDaFila, ref: string, r: { pedido: string | null; indice: number }, agora: Date): ResultadoDaLinha {
  const cancelada = motivoGuardado(linha);
  return {
    id: linha.id, status: "enviado", reason: cancelada, attempts: linha.tentativas, next_at: null, sent_at: agora.toISOString(), dest_ref: ref,
    ...(cancelada && linha.enviadaEm ? { value: 0 } : {}), last_error: null, request_id: r.pedido, request_index: r.pedido === null ? null : r.indice,
  };
}

function tentada(linha: LinhaDaFila, ref: string, r: { tipo: Falha; codigo: string }, agora: Date): ResultadoDaLinha {
  const attempts = linha.tentativas + 1;
  const desiste = attempts >= (r.tipo === "recusa" ? MAX_RECUSAS : MAX_TENTATIVAS);
  return {
    id: linha.id, status: desiste ? "falhou" : "pendente", reason: motivoGuardado(linha), attempts,
    next_at: desiste ? null : proximaTentativa(attempts, agora).toISOString(), last_error: r.codigo,
    // Sem resposta, pode ter chegado: a nova tentativa vai ao mesmo lugar, que junta as duas pela chave.
    ...(r.tipo === "espera" ? { dest_ref: ref } : {}),
  };
}

/** Não foi tentada, ou o código da loja não vale: não gasta tentativa. */
function devolvida(linha: LinhaDaFila, agora: Date, erro: string | null = null): ResultadoDaLinha {
  return { id: linha.id, status: "pendente", reason: motivoGuardado(linha), attempts: linha.tentativas, next_at: new Date(agora.getTime() + 5 * MINUTO_MS).toISOString(), last_error: erro };
}

function pulada(linha: LinhaDaFila, motivo: NonNullable<ResultadoDaLinha["reason"]>, agora: Date): ResultadoDaLinha {
  // O que já saiu continua "enviado": só a correção do valor não vai.
  if (linha.enviadaEm) return { id: linha.id, status: "enviado", reason: motivoGuardado(linha), attempts: linha.tentativas, next_at: null };
  return { id: linha.id, status: "pulado", reason: motivo, attempts: linha.tentativas, next_at: proximoOlhar(motivo, linha.em, agora)?.toISOString() ?? null };
}

// --- O resultado que o Google dá depois ---------------------------------------------------------

/** O Google termina de processar uns 30 min depois de aceitar. */
const ESPERA_DO_RESULTADO_MS = 30 * MINUTO_MS;
/** Passado isto sem resposta, deixa de perguntar: a linha fica como enviada. */
const DESISTE_DO_RESULTADO_MS = 48 * 60 * MINUTO_MS;
const MAX_A_CONFERIR = 200;
/** A ação que a loja acabou de criar, ou um erro do Google: a mesma conversão vale mais tarde. */
const PASSAGEIRAS = new Set(["DESTINATION_TOO_RECENTLY_CREATED", "INTERNAL_ERROR"]);

/** "Aceito" não é "contado": pergunta o resultado e marca o que o Google recusou. Devolve quantas recusou. */
export async function conferirGoogle(tenantId: string, acabou: () => boolean, deps: DepsDoEnvio = DEPS_DO_ENVIO): Promise<number> {
  const agora = deps.agora();
  const linhas = await deps.paraConferir(tenantId, new Date(agora.getTime() - ESPERA_DO_RESULTADO_MS), MAX_A_CONFERIR);
  let recusadas = 0;
  for (const [pedido, dele] of Map.groupBy(linhas, (l) => l.pedido)) {
    if (acabou()) break;
    const alvo = lerDestinoDoGoogle(dele[0].destino);
    const credencial = alvo && (await deps.credencial(tenantId, alvo.conta));
    const temToken = credencial?.tipo === "loja" || credencial?.tipo === "girumo";
    const r = temToken ? await deps.resultado(pedido, credencial.tipo === "loja" ? credencial.token : undefined) : null;
    const lido = r?.ok ? lerResultadoDoPedido(r.json) : ({ pronto: false } as const);
    if (!lido.pronto) {
      if (agora.getTime() - Date.parse(dele[0].enviadaEm) > DESISTE_DO_RESULTADO_MS) await deps.gravarConferencia(tenantId, pedido, dele.map((l) => l.id), null);
      continue;
    }
    const certas: string[] = [];
    for (const l of dele) {
      const razao = lido.todos ?? (l.indice === null ? undefined : lido.recusados.get(l.indice));
      if (!razao || (razao === JA_ESTAVA_LA && l.motivo !== "cancelada")) {
        certas.push(l.id);
        continue;
      }
      recusadas += 1;
      const tentativas = l.tentativas + 1;
      const volta = PASSAGEIRAS.has(razao) && tentativas < MAX_TENTATIVAS;
      await deps.gravarConferencia(tenantId, pedido, [l.id], {
        status: volta ? "pendente" : "falhou", erro: `google ${razao}`, tentativas, ...(volta ? { proxima: new Date(agora.getTime() + 6 * 60 * MINUTO_MS) } : {}),
      });
    }
    await deps.gravarConferencia(tenantId, pedido, certas, null);
  }
  return recusadas;
}

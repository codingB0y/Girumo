import { createHash } from "node:crypto";
import { levaLinkDoGrupo, linkDoWhatsApp, urlValida } from "@/lib/ig/flow/buttons";
import { matchFieldValue } from "@/lib/ig/flow/choices";
import { botaoDoLembrete, choiceOut, type ButtonAction, type FlowDef, type FlowNode, type FlowOut, type MediaNode, type MessageNode } from "@/lib/ig/flow/types";
import { ZernioError, type ConversationMessageInput, type MessageButton, type QuickReply, type Transport } from "@/lib/ig/transport/types";
import type { Contato } from "./ficha";

export type RunState = {
  id: string;
  flowId: string;
  ref: string;
  sourceKind: "comment" | "dm" | "story";
  providerAccountId: string;
  /** A pessoa, pelo id que veio no evento: é por ele que "Segue a loja?" pergunta. */
  igUserId: string;
  /** O direct que retomou o atendimento (ausente no começo): entra na chave de cada envio. */
  respostaId?: string;
  /** Só quem veio por comentário: onde vão a resposta pública e a privada. */
  comment: { platformPostId: string; commentId: string } | null;
  /** A conversa do direct. Depois de um comentário, só existe quando a pessoa responde (retomada). */
  conversationId: string | null;
  windowExpiresAt: string;
  /** Directs já enviados neste run: o primeiro depois de comentário é a resposta privada. */
  directsSent: number;
};

/**
 * Erro passageiro no direct que espera resposta. Ele pode ter saído mesmo assim
 * (a Zernio segue enviando depois do nosso timeout de 4 s) e a pessoa pode
 * responder antes do reenvio do evento: quem chama deixa o run ouvindo a resposta.
 */
export class EsperaIncerta extends Error {
  constructor(
    readonly causa: ZernioError,
    readonly nodeId: string,
    readonly wakeAt: string,
  ) {
    super(causa.message);
  }
}

export type Resultado = {
  status: "done" | "active" | "failed";
  nodeId: string | null;
  waiting: "reply" | "click" | null;
  /** Até quando a resposta vale. Depois disso, quem responde não avança o run. */
  wakeAt: string | null;
  /** Quando o lembrete deste bloco vence; `null` = o bloco não tem lembrete. */
  remindAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  directsSent: number;
  /** O caminho terminou num bloco Passar pra loja: quem chama põe a conversa em Aguardando você e pausa o robô. */
  handoff?: true;
};

export type Deps = {
  transport: Transport;
  link: (slug: string, ref: string) => Promise<string>;
  step: (nodeId: string, out: FlowOut) => Promise<void>;
  now: () => Date;
  /** A ficha da pessoa: o Se… lê, a Etiqueta e o Guardar em gravam. */
  contato: Contato;
  /**
   * Reenvio de um run que já andou: a saída que cada Se… tomou na 1ª tentativa. O Se… reusa essa saída
   * (a etiqueta de agora poderia levar a outro ramo e mandar outra mensagem).
   */
  saidasGravadas?: ReadonlyMap<string, FlowOut>;
  /** Cada mensagem que o robô mandou (id da plataforma; `null` = saiu, mas a Zernio não devolveu id). Só o tipo do bloco, nunca o texto. */
  enviado?: (nodeId: string, messageId: string | null, tipo: string) => void;
  /** O link assinado do arquivo da loja; `null` = não existe mais ou passou do limite do Instagram. */
  midia?: (mediaId: string) => Promise<{ url: string; tipo: "image" | "video" } | null>;
  /**
   * Foto, vídeo e "Segue a loja?" não cabem nos 5 s que a Zernio espera: o webhook responde já e o run continua. Sem isso ela
   * reenviaria o evento no meio, e uma resposta digitada valeria também para a pergunta seguinte.
   */
  soltarAck?: () => void;
  /** O webhook já respondeu antes deste run andar: ninguém reenvia o evento, então o envio insiste desde o primeiro direct. */
  ackSolto?: boolean;
  esperar?: (ms: number) => Promise<void>;
};

/**
 * De onde o run continua quando a pessoa responde: o bloco que esperava e a saída que ela escolheu.
 * `guardar` = o que a Pergunta grava na ficha (`saveTo`), antes de seguir.
 */
export type Retomada = { nodeId: string; out: FlowOut; guardar?: { campo: string; valor: string } };

const MAX_VISITAS = 2;
const MAX_ERRO = 200;
/** Depois do ack a Zernio não reenvia o evento: quem insiste no direct seguinte somos nós (a Idempotency-Key segura). */
const TENTATIVAS_DEPOIS_DO_ACK = 3;
const PAUSA_ENTRE_TENTATIVAS_MS = 2_000;

/** O que volta em `metadata.postbackPayload` quando a pessoa toca o botão de um direct que espera. */
export const payloadDoBotao = (runId: string, nodeId: string) => `${runId}:${nodeId}`;
/** O do botão próprio do lembrete. */
export const payloadDoLembrete = (runId: string, nodeId: string) => `${runId}:${nodeId}:lembrete`;

type Envio = { ok: true; messageId: string | null } | { ok: false; code: string; message: string | null };
type Direct = { texto: string; botao: MessageButton | null; respostas?: QuickReply[]; botoes?: MessageButton[] };

/** O link que o botão abre; `null` para o botão que volta ao robô. Campanha passa pelo link rastreado (conta o clique). */
async function urlDoBotao(a: ButtonAction, run: Pick<RunState, "ref">, deps: Pick<Deps, "link">): Promise<string | null> {
  if (a.kind === "group") return a.campaignSlug ? deps.link(a.campaignSlug, run.ref) : null;
  if (a.kind === "whatsapp") return linkDoWhatsApp(a.phone, a.text);
  if (a.kind === "url") return urlValida(a.url);
  return null;
}

/** Texto e botão do bloco. Na resposta privada não vai botão: o link volta pro fim do texto. */
async function montarDirect(no: FlowNode, run: Pick<RunState, "id" | "ref">, viaPrivada: boolean, deps: Pick<Deps, "link">): Promise<Direct> {
  if (no.type === "invite") {
    if (!no.campaignSlug) return { texto: no.text, botao: null };
    const url = await deps.link(no.campaignSlug, run.ref);
    if (no.button && !viaPrivada) return { texto: no.text, botao: { type: "url", title: no.button, url } };
    return { texto: `${no.text}\n${url}`, botao: null };
  }
  // Mensagem com botões: ir vira postback (`<run>:<bloco>:b<i>`), o resto vira link. Na privada (o publicar já
  // recusa) os links voltam pro fim do texto e os botões de ir valem digitando o rótulo.
  if (no.type === "message" && no.buttons?.length) {
    const botoes: MessageButton[] = [];
    const links: string[] = [];
    for (const [i, b] of no.buttons.entries()) {
      const url = await urlDoBotao(b.action, run, deps);
      if (url && viaPrivada) links.push(url);
      else if (url) botoes.push({ type: "url", title: b.label, url });
      else if (b.action.kind === "goto" && !viaPrivada) botoes.push({ type: "postback", title: b.label, payload: `${run.id}:${no.id}:b${i}` });
    }
    if (viaPrivada || botoes.length === 0) return { texto: [no.text, ...links].join("\n"), botao: null };
    return { texto: no.text, botao: null, botoes };
  }
  // Escolhas viram respostas rápidas; no 1º direct depois de comentário (privada) valem só digitando.
  if (no.type === "message" && no.choices?.length && !viaPrivada) {
    return { texto: no.text, botao: null, respostas: no.choices.map((title, i) => ({ title, payload: `${run.id}:${no.id}:${i}` })) };
  }
  // O toque só vale onde há quem espere por ele; o payload leva o run pra um botão velho de outro fluxo não liberar este.
  if (no.type === "message" && no.button && no.wait && !viaPrivada) return { texto: no.text, botao: { type: "postback", title: no.button, payload: payloadDoBotao(run.id, no.id) } };
  return { texto: no.type === "message" ? no.text : no.type === "handoff" ? (no.text ?? "") : "", botao: null };
}

/**
 * A Zernio guarda a chave por 24 h: repetida, devolve a resposta antiga e não manda nada. O mesmo bloco pode sair mais de
 * uma vez no atendimento ("não entendi", "segue a loja e me responde"), então a chave muda a cada resposta da pessoa e a
 * cada passagem, e só se repete no reenvio do mesmo evento. O id vira hash: o da Meta é comprido e a chave tem teto de 255.
 */
function chaveDoEnvio(run: Pick<RunState, "id" | "respostaId">, nodeId: string, vez = 1): string {
  const resposta = run.respostaId ? `:${createHash("sha256").update(run.respostaId).digest("hex").slice(0, 16)}` : "";
  return `${run.id}:${nodeId}${resposta}${vez > 1 ? `:${vez}` : ""}`;
}

async function enviar(run: Pick<RunState, "providerAccountId" | "comment" | "conversationId">, idempotencyKey: string, direct: Direct, viaPrivada: boolean, transport: Transport): Promise<Envio> {
  try {
    if (viaPrivada) {
      if (!run.comment) return { ok: false, code: "no_comment", message: null };
      const feito = await transport.privateReply({ accountId: run.providerAccountId, platformPostId: run.comment.platformPostId, commentId: run.comment.commentId, message: direct.texto, idempotencyKey });
      return { ok: true, messageId: feito.messageId };
    }
    if (!run.conversationId) return { ok: false, code: "no_conversation", message: null };
    const conversationId = run.conversationId;
    const mandar = (extra: Partial<ConversationMessageInput>, chave: string) => transport.sendMessage({ accountId: run.providerAccountId, conversationId, message: direct.texto, ...extra, idempotencyKey: chave });
    try {
      return { ok: true, messageId: (await mandar(direct.respostas ? { quickReplies: direct.respostas } : direct.botoes ? { buttons: direct.botoes } : direct.botao ? { buttons: [direct.botao] } : {}, idempotencyKey)).messageId };
    } catch (e) {
      // A Zernio recusou o formato das respostas rápidas (não documentado): manda só o texto; a escolha também vale digitando.
      if (!direct.respostas || !(e instanceof ZernioError) || (e.status !== 400 && e.status !== 422)) throw e;
      return { ok: true, messageId: (await mandar({}, `${idempotencyKey}:texto`)).messageId };
    }
  } catch (e) {
    if (!(e instanceof ZernioError)) throw e;
    // Reenvio da Zernio depois de a privada já ter saído: está enviado.
    if (e.privateReplyConsumed) return { ok: true, messageId: null };
    // Rede, 429, 5xx: quem chama devolve 500 e a Zernio tenta de novo (Idempotency-Key segura).
    if (e.transient) throw e;
    return { ok: false, code: e.code, message: e.message.slice(0, MAX_ERRO) };
  }
}

/**
 * O lembrete de uma pergunta que ainda espera: outro texto, com o botão próprio ou, sem ele, os mesmos botões ou escolhas (o toque vale igual).
 * Uma tentativa só: insistir daria tempo de ela responder, e o lembrete chegaria depois da resposta.
 */
export async function enviarLembrete(no: MessageNode, texto: string, run: Pick<RunState, "id" | "ref" | "providerAccountId" | "conversationId">, deps: Pick<Deps, "transport" | "link">): Promise<Envio> {
  const proprio = botaoDoLembrete(no);
  const direct: Direct = proprio ? { texto, botao: { type: "postback", title: proprio, payload: payloadDoLembrete(run.id, no.id) } } : await montarDirect({ ...no, text: texto }, run, false, deps);
  return enviar({ ...run, comment: null }, chaveDoEnvio(run, `${no.id}:lembrete`), direct, false, deps.transport);
}

/** Foto ou vídeo é reforço: qualquer falha só fica no log (o código, nunca o link) e o fluxo segue. `true` = saiu. */
async function mandarMidia(no: MediaNode, run: RunState, vez: number, deps: Deps): Promise<boolean> {
  if (!no.mediaId || !run.conversationId || deps.now().getTime() > Date.parse(run.windowExpiresAt)) return false;
  try {
    const arquivo = await deps.midia?.(no.mediaId);
    if (!arquivo) {
      console.error("[ig/motor] foto ou vídeo não saiu: arquivo_indisponivel");
      return false;
    }
    const { messageId } = await deps.transport.sendMedia({ accountId: run.providerAccountId, conversationId: run.conversationId, attachmentUrl: arquivo.url, attachmentType: arquivo.tipo, idempotencyKey: chaveDoEnvio(run, no.id, vez) });
    deps.enviado?.(no.id, messageId, no.type);
    return true;
  } catch (e) {
    console.error("[ig/motor] foto ou vídeo não saiu:", e instanceof ZernioError ? e.code : e instanceof Error ? e.name : typeof e);
    return false;
  }
}

/** Etiqueta aplica e segue; Se… confere a ficha ou se a pessoa segue a loja. `null` = o motor ainda não executa essa conferência (`clicked`). */
async function semEnvio(no: Extract<FlowNode, { type: "tag" | "condition" }>, contato: Contato, segueALoja: () => Promise<boolean>): Promise<FlowOut | null> {
  if (no.type === "tag") {
    await contato.aplicar({ add: no.add, remove: no.remove });
    return "next";
  }
  if (no.check === "follows") return (await segueALoja()) ? "yes" : "no";
  if (no.check !== "field" && no.check !== "tag") return null;
  const ficha = await contato.ler();
  if (no.check === "tag") return ficha.tags.includes(no.tag ?? "") ? "yes" : "no";
  const i = matchFieldValue(String(ficha.fields[no.field ?? ""] ?? ""), no.values ?? []);
  return i === null ? "other" : choiceOut(i);
}

/**
 * Executa o run até parar: terminou, ficou esperando ou falhou. Sem `retomar`
 * começa no gatilho; com `retomar` continua da saída escolhida pela pessoa
 * (a resposta ao direct que esperava). Cada transição grava um passo. Lança o
 * `ZernioError` passageiro em vez de gravar falha.
 */
export async function advance(def: FlowDef, run: RunState, deps: Deps, retomar?: Retomada): Promise<Resultado> {
  const nos = new Map(def.nodes.map((n) => [n.id, n]));
  const proximo = (de: string, out: FlowOut) => def.edges.find((e) => e.from === de && e.out === out)?.to ?? null;
  const visitas = new Map<string, number>();
  let directsSent = run.directsSent;
  let ackSolto = deps.ackSolto ?? false;
  const enviarInsistindo = async (chave: string, direct: Direct, viaPrivada: boolean): Promise<Envio> => {
    for (let vez = 1; ; vez++) {
      try {
        return await enviar(run, chave, direct, viaPrivada, deps.transport);
      } catch (e) {
        if (!ackSolto || vez >= TENTATIVAS_DEPOIS_DO_ACK || !(e instanceof ZernioError)) throw e;
        await deps.esperar?.(vez * PAUSA_ENTRE_TENTATIVAS_MS);
      }
    }
  };
  /**
   * Só o sim confirmado é sim: sem resposta ou com erro, a pessoa sai por "Não segue", nunca fica sem direct.
   * A consulta mais o direct seguinte passam dos 5 s do webhook, então ele responde antes e quem insiste somos nós.
   */
  const segueALoja = async (): Promise<boolean> => {
    deps.soltarAck?.();
    ackSolto = true;
    for (let vez = 1; ; vez++) {
      try {
        const segue = await deps.transport.followStatus(run.providerAccountId, run.igUserId);
        if (segue === null) console.error("[ig/motor] segue a loja: o Instagram não informou");
        return segue === true;
      } catch (e) {
        if (!(e instanceof ZernioError)) throw e;
        if (!e.transient || vez >= TENTATIVAS_DEPOIS_DO_ACK) {
          console.error("[ig/motor] segue a loja sem resposta:", e.code);
          return false;
        }
        await deps.esperar?.(vez * PAUSA_ENTRE_TENTATIVAS_MS);
      }
    }
  };
  const resultado = (status: Resultado["status"], nodeId: string | null, extra: Partial<Resultado> = {}): Resultado => ({ status, nodeId, waiting: null, wakeAt: null, remindAt: null, errorCode: null, errorMessage: null, directsSent, ...extra });
  const falha = (nodeId: string | null, code: string, message: string | null) => resultado("failed", nodeId, { errorCode: code, errorMessage: message });
  const fim = (nodeId: string | null) => resultado("done", nodeId);
  const daqui = (minutos: number) => new Date(deps.now().getTime() + minutos * 60_000).toISOString();

  let atualId: string | null;
  if (retomar) {
    // Gravar a resposta é idempotente e não pode perder a resposta se o banco da ficha falhar.
    if (retomar.guardar) await deps.contato.guardar({ set: { [retomar.guardar.campo]: retomar.guardar.valor } });
    await deps.step(retomar.nodeId, retomar.out);
    atualId = proximo(retomar.nodeId, retomar.out);
    if (!atualId) return fim(retomar.nodeId);
  } else {
    const gatilho = def.nodes.find((n) => n.type === "trigger");
    if (!gatilho || gatilho.type !== "trigger") return falha(null, "no_trigger", null);

    // Resposta pública: ação do gatilho, só para quem comentou. A privada é o que importa; a pública falhar não para o run.
    if (run.sourceKind === "comment" && run.comment && gatilho.publicReply) {
      try {
        await deps.transport.publicReply({ accountId: run.providerAccountId, platformPostId: run.comment.platformPostId, commentId: run.comment.commentId, message: gatilho.publicReply, idempotencyKey: `${run.id}:${gatilho.id}:public` });
      } catch (e) {
        if (!(e instanceof ZernioError)) throw e;
      }
    }
    await deps.step(gatilho.id, "next");
    atualId = proximo(gatilho.id, "next");
    if (!atualId) return fim(gatilho.id);
  }

  while (atualId) {
    const no = nos.get(atualId);
    if (!no) return falha(atualId, "missing_node", null);
    const vez = (visitas.get(no.id) ?? 0) + 1;
    visitas.set(no.id, vez);
    if (vez > MAX_VISITAS) return falha(no.id, "cycle", null);
    if (no.type === "trigger") return falha(no.id, "trigger_in_middle", null);
    // Etiqueta e Se… não mandam nada: não gastam direct nem dependem da janela da Meta.
    if (no.type === "tag" || no.type === "condition") {
      const reuso = no.type === "condition" && vez === 1 ? deps.saidasGravadas?.get(no.id) : undefined;
      const out = reuso ?? (await semEnvio(no, deps.contato, segueALoja));
      if (out === null) return falha(no.id, "unsupported_node", null);
      if (!reuso) await deps.step(no.id, out);
      const seguinte = proximo(no.id, out);
      if (!seguinte) return fim(no.id);
      atualId = seguinte;
      continue;
    }
    if (no.type === "media") {
      // O passo é gravado ANTES do envio: o link muda a cada tentativa e a Idempotency-Key não seguraria um repetido.
      if (vez > 1 || !deps.saidasGravadas?.has(no.id)) {
        await deps.step(no.id, "next");
        deps.soltarAck?.();
        ackSolto = true;
        if (await mandarMidia(no, run, vez, deps)) directsSent += 1;
      }
      const seguinte = proximo(no.id, "next");
      if (!seguinte) return fim(no.id);
      atualId = seguinte;
      continue;
    }
    const viaPrivada = run.sourceKind === "comment" && directsSent === 0;
    if (no.type === "handoff") {
      // Fim de caminho. O texto é cortesia: fora da janela ou recusado não impede a loja de assumir a conversa.
      const janelaAberta = deps.now().getTime() <= Date.parse(run.windowExpiresAt);
      if (no.text && janelaAberta) {
        const envio = await enviarInsistindo(chaveDoEnvio(run, no.id, vez), await montarDirect(no, run, viaPrivada, deps), viaPrivada);
        if (envio.ok) {
          directsSent += 1;
          deps.enviado?.(no.id, envio.messageId, no.type);
        } else {
          // Só o código: a loja assume do mesmo jeito, mas fica o rastro de que o texto não saiu.
          console.error("[ig/motor] texto do Passar pra loja recusado:", envio.code);
        }
      }
      await deps.step(no.id, "next");
      return resultado("done", no.id, { handoff: true });
    }
    if (deps.now().getTime() > Date.parse(run.windowExpiresAt)) return falha(no.id, "window_expired", null);

    let envio: Envio;
    try {
      envio = await enviarInsistindo(chaveDoEnvio(run, no.id, vez), await montarDirect(no, run, viaPrivada, deps), viaPrivada);
    } catch (e) {
      if (e instanceof ZernioError && e.transient && no.type === "message" && no.wait) throw new EsperaIncerta(e, no.id, new Date(deps.now().getTime() + no.wait.minutes * 60_000).toISOString());
      throw e;
    }
    if (!envio.ok) return falha(no.id, envio.code, envio.message);
    directsSent += 1;
    deps.enviado?.(no.id, envio.messageId, no.type);

    if (no.type === "message" && no.wait) {
      return resultado("active", no.id, { waiting: "reply", wakeAt: daqui(no.wait.minutes), remindAt: no.reminder && !viaPrivada ? daqui(no.reminder.minutes) : null });
    }
    if (no.type === "invite") {
      const temDesvio = proximo(no.id, "clicked") !== null || proximo(no.id, "not_clicked") !== null || no.remindAfterMinutes !== null;
      return temDesvio ? resultado("active", no.id, { waiting: "click" }) : fim(no.id);
    }
    await deps.step(no.id, "next");
    const seguinte = proximo(no.id, "next");
    // Quem recebeu o link do grupo no fim do caminho: o atendimento acaba, mas o lembrete de quem não clicar fica marcado.
    if (!seguinte) return no.type === "message" && no.reminder && levaLinkDoGrupo(no) && !viaPrivada ? resultado("done", no.id, { remindAt: daqui(no.reminder.minutes) }) : fim(no.id);
    atualId = seguinte;
  }
  return fim(null);
}

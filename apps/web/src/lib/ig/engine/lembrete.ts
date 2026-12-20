import { gravarEnvios, robotPausado } from "@/lib/ig/conversas/indice";
import type { MessageNode } from "@/lib/ig/flow/types";
import { levaLinkDoGrupo } from "@/lib/ig/flow/buttons";
import { ZernioError } from "@/lib/ig/transport/types";
import type { IgAccount } from "@/lib/stores/ig-accounts";
import type { DestinoDoLembrete, RunComLembrete } from "@/lib/stores/ig-runs";
import { enviarLembrete } from "./advance";
import type { Ambiente } from "./handle-event";
import { lojaFalou, textosDosFluxos, type MensagemDaConversa } from "./loja-falou";

/** O que o lembrete toca, injetado: o cron liga nas stores; o teste, em memória. */
export type AmbienteDoLembrete = Pick<Ambiente, "transport" | "now" | "lojaLiberada" | "fluxosNoAr" | "link" | "conversas"> & {
  conta: (tenantId: string) => Promise<Pick<IgAccount, "id" | "status" | "provider_account_id"> | null>;
  mensagens: (providerAccountId: string, conversationId: string) => Promise<Array<MensagemDaConversa & { id: string }>>;
  /** Ids das mensagens que o robô mandou nesta conversa: o vídeo do fluxo não é a loja falando. */
  mensagensDoRobo: (tenantId: string, conversationId: string) => Promise<ReadonlySet<string>>;
  /** Já abriu o link do grupo alguma vez? Não se cobra o grupo de quem pode já estar nele. */
  jaClicou: (tenantId: string, igUserId: string) => Promise<boolean>;
  /** Tira o lembrete da fila (ou o empurra) só se ele ainda vale. `false` = ela respondeu ou clicou, ou outra execução já levou. */
  reivindicar: (run: RunComLembrete, destino: DestinoDoLembrete) => Promise<boolean>;
};

/** `adiado`: a Zernio ou o banco não responderam; volta para a fila mais tarde. */
export type DesfechoDoLembrete = "enviado" | "desistiu" | "adiado" | "falhou";

const FUSO = "America/Sao_Paulo";
const ABRE = 8;
const FECHA = 21;
/** A janela do Instagram é de 24 h depois da última mensagem dela; a folga cobre a conferência e o envio. */
const JANELA_MS = (24 * 60 - 10) * 60_000;
/** Perto demais do fim da espera, o toque dela no lembrete chegaria tarde e seria ignorado. */
const SOBRA_DE_ESPERA_MS = 30 * 60_000;
/** Quem foi adiado vai para trás na fila: a loja com problema não segura a vez das outras. */
const ADIAR_MS = 15 * 60_000;

/** Lembrete não acorda ninguém: fora das 8h às 21h ele espera a manhã. */
export function horaDeLembrar(agora: Date): boolean {
  const hora = Number(new Intl.DateTimeFormat("en-GB", { timeZone: FUSO, hour: "2-digit", hourCycle: "h23" }).format(agora));
  return hora >= ABRE && hora < FECHA;
}

/** Terminou no bloco do link do grupo: o lembrete é de quem não clicou. Senão, de quem não respondeu à pergunta. */
const esperaClique = (run: RunComLembrete) => run.status === "done";

type Alvo = { no: MessageNode; texto: string; providerAccountId: string; conversa: { id: string; zernioId: string }; textosDoRobo: Set<string> };

/** O bloco ainda pede o lembrete, e a loja e a conversa permitem? `null` = não há o que mandar. */
async function acharAlvo(run: RunComLembrete, amb: AmbienteDoLembrete): Promise<Alvo | null> {
  const [fluxos, conta, liberada, conversa] = await Promise.all([amb.fluxosNoAr(run.tenant_id), amb.conta(run.tenant_id), amb.lojaLiberada(run.tenant_id), amb.conversas.ler(run.tenant_id, run.ig_user_id)]);
  const no = fluxos.find((f) => f.id === run.flow_id)?.published?.nodes.find((n) => n.id === run.node_id);
  if (no?.type !== "message" || !no.reminder?.text.trim()) return null;
  // O bloco mudou de papel desde que ela passou por ele: o texto do lembrete não serve mais.
  if (esperaClique(run) ? no.wait !== null || !levaLinkDoGrupo(no) : no.wait === null) return null;
  if (!liberada || conta?.status !== "active" || conta.id !== run.ig_account_id || !conta.provider_account_id) return null;
  // Aguardando você: ela escreveu algo que o robô não entendeu, ou a loja assumiu.
  if (!conversa || conversa.status === "waiting" || robotPausado(conversa, amb.now())) return null;
  return { no, texto: no.reminder.text, providerAccountId: conta.provider_account_id, conversa: { id: conversa.id, zernioId: conversa.zernio_conversation_id }, textosDoRobo: textosDosFluxos(fluxos) };
}

const maisNova = (mensagens: readonly MensagemDaConversa[]) => Math.max(...mensagens.map((m) => Date.parse(m.createdAt)).filter(Number.isFinite));

/** Ela está quieta desde a pergunta (ou o link), dentro da janela, e ninguém da loja está falando com ela? */
function podeLembrar(run: RunComLembrete, mensagens: ReadonlyArray<MensagemDaConversa & { id: string }>, doRobo: ReadonlySet<string>, textosDoRobo: ReadonlySet<string>, agora: Date): boolean {
  const ultimaDela = maisNova(mensagens.filter((m) => m.direction === "incoming"));
  // Sem mensagem dela (-Infinity) não há janela aberta.
  if (!(agora.getTime() - ultimaDela <= JANELA_MS)) return false;
  // A hora da própria pergunta, não a do run: com a Zernio lenta o run é gravado depois de ela já ter respondido.
  const perguntou = maisNova(mensagens.filter((m) => m.direction === "outgoing" && (doRobo.has(m.id) || textosDoRobo.has(m.message?.trim() ?? ""))));
  if (!(perguntou > ultimaDela)) return false;
  // Voltou a escrever depois do link: a conversa é outra, mesmo que o robô já tenha respondido.
  if (esperaClique(run) && !(ultimaDela <= Date.parse(run.finished_at ?? ""))) return false;
  return !lojaFalou(mensagens.filter((m) => !doRobo.has(m.id)), { escreveuMs: ultimaDela, textosDoRobo });
}

/**
 * Manda o lembrete de um run que espera resposta, ou o clique no link do grupo, há tempo demais. Reivindica no banco ANTES de enviar: dois crons
 * juntos, ou a resposta dela chegando agora, nunca mandam duas vezes (na pior hipótese o lembrete não sai).
 */
export async function lembrar(run: RunComLembrete, amb: AmbienteDoLembrete): Promise<DesfechoDoLembrete> {
  if (!esperaClique(run) && Date.parse(run.wake_at ?? "") - amb.now().getTime() < SOBRA_DE_ESPERA_MS) return desistir(run, amb);
  const alvo = await acharAlvo(run, amb);
  if (!alvo || (esperaClique(run) && (await amb.jaClicou(run.tenant_id, run.ig_user_id)))) return desistir(run, amb);
  let mensagens: Awaited<ReturnType<AmbienteDoLembrete["mensagens"]>>;
  try {
    mensagens = await amb.mensagens(alvo.providerAccountId, alvo.conversa.zernioId);
  } catch (e) {
    console.error("[ig/lembrete] leitura da conversa falhou:", codigo(e));
    // Recusa que se repete (conta, permissão) não volta para a fila.
    return e instanceof ZernioError && !e.transient ? desistir(run, amb) : adiar(run, amb);
  }
  const doRobo = await amb.mensagensDoRobo(run.tenant_id, alvo.conversa.id);
  if (!podeLembrar(run, mensagens, doRobo, alvo.textosDoRobo, amb.now())) return desistir(run, amb);
  if (!(await amb.reivindicar(run, { enviar: true }))) return "desistiu";
  try {
    const envio = await enviarLembrete(alvo.no, alvo.texto, { id: run.id, ref: run.ref, providerAccountId: alvo.providerAccountId, conversationId: alvo.conversa.zernioId }, { transport: amb.transport, link: (slug, ref) => amb.link(run.tenant_id, slug, ref) });
    if (!envio.ok) {
      console.error("[ig/lembrete] recusado:", envio.code);
      return "falhou";
    }
    await gravarEnvios(amb.conversas, run.tenant_id, alvo.conversa.id, [{ nodeId: alvo.no.id, messageId: envio.messageId, tipo: "reminder" }], run.id, amb.now());
    return "enviado";
  } catch (e) {
    console.error("[ig/lembrete] não saiu:", codigo(e));
    return "falhou";
  }
}

async function desistir(run: RunComLembrete, amb: AmbienteDoLembrete): Promise<"desistiu"> {
  await amb.reivindicar(run, { enviar: false, voltaEm: null });
  return "desistiu";
}

async function adiar(run: RunComLembrete, amb: AmbienteDoLembrete): Promise<"adiado"> {
  await amb.reivindicar(run, { enviar: false, voltaEm: new Date(amb.now().getTime() + ADIAR_MS).toISOString() });
  return "adiado";
}

/** Só o código ou o tipo: a mensagem do erro pode trazer dado da pessoa. */
const codigo = (e: unknown) => (e instanceof ZernioError ? e.code : e instanceof Error ? e.name : typeof e);

const EM_PARALELO = 5;

/** Os lembretes vencidos, em lotes pequenos; para de começar lote novo em `limiteMs` ou às 21h (o resto fica para a próxima execução). */
export async function lembrarVencidos(runs: readonly RunComLembrete[], amb: AmbienteDoLembrete, limiteMs: number, relogio: () => number = Date.now): Promise<Record<DesfechoDoLembrete, number>> {
  const total: Record<DesfechoDoLembrete, number> = { enviado: 0, desistiu: 0, adiado: 0, falhou: 0 };
  const ate = relogio() + limiteMs;
  for (let de = 0; de < runs.length && relogio() < ate && horaDeLembrar(amb.now()); de += EM_PARALELO) {
    const feitos = await Promise.all(runs.slice(de, de + EM_PARALELO).map((r) => lembrar(r, amb).catch((e) => {
      // O erro de uma loja (banco, configuração) não pode parar as outras.
      console.error("[ig/lembrete] falhou:", codigo(e));
      return adiar(r, amb).catch((): DesfechoDoLembrete => "adiado");
    })));
    for (const f of feitos) total[f]++;
  }
  return total;
}

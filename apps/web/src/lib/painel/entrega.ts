import type { DispatchView } from "@/lib/campaigns/dispatch-view";
import { dayBR, dayBROf } from "@/lib/date-br";
import { quandoDoPost, type ItemDoDia } from "@/lib/painel/campanha-visao";
import type { EntregaBruta } from "@/lib/stores/broadcast-deliveries";

/**
 * Entrega do post grupo a grupo (painel direção D, PR E; spec 2026-09-24).
 *
 * Sem posição na fila, de propósito: o fan-out insere todos os grupos com o
 * mesmo `created_at` e o worker pega por `priority, created_at, id`, então a
 * ordem entre grupos é aleatória. "12º na fila" seria um número inventado.
 */
export type EstadoDaEntrega = "entregue" | "postando" | "na_fila" | "falhou" | "sem_confirmacao" | "cancelado" | "fora_do_teto";

export type EntregaNoGrupo = {
  /** `whatsapp_group_id` do grupo, o mesmo id de `campaign_groups.group_ids`. */
  grupo: string;
  estado: EstadoDaEntrega;
  /** Quando chegou ou falhou; null enquanto não terminou. */
  quando: string | null;
  /** O anti-ban tirou o @todos deste comando (`payload.mentionAllCortado`); ausente quando não tirou. */
  semTodos?: true;
};

export type EntregaDoPost = {
  postId: string;
  /** Quando esta rodada do post começou a sair. */
  desde: string | null;
  grupos: EntregaNoGrupo[];
};

export type ResumoDaEntrega = {
  entregues: number;
  postando: number;
  naFila: number;
  falharam: number;
  /** Grupos em que o WhatsApp não disse se o post chegou: pode ter chegado, então não é falha. */
  semConfirmacao: number;
  cancelados: number;
  /** Grupos que o banco deixou de fora por já terem chegado ao limite de posts do dia. */
  foraDoTeto: number;
  total: number;
};

const DO_COMANDO: Record<string, EstadoDaEntrega> = {
  done: "entregue",
  processing: "postando",
  queued: "na_fila",
  failed: "falhou",
  canceled: "cancelado",
};

/**
 * O status de `engine_commands` como a tela fala; status desconhecido fica de fora.
 * Duas marcas do payload viram estado à parte, cada uma só no status em que o banco a
 * grava: `foraDoTeto` no cancelado (o grupo já tinha chegado ao limite do dia) e
 * `semConfirmacao` no que falhou (ninguém sabe se chegou).
 */
export function estadoDaEntrega(status: string, marcas: { foraDoTeto?: boolean; semConfirmacao?: boolean } = {}): EstadoDaEntrega | null {
  if (status === "canceled" && marcas.foraDoTeto) return "fora_do_teto";
  if (status === "failed" && marcas.semConfirmacao) return "sem_confirmacao";
  return DO_COMANDO[status] ?? null;
}

/**
 * A linha de `engine_commands` como a tabela mostra: null quando o status é
 * desconhecido ou o comando não diz o grupo. As marcas do payload chegam como
 * texto ("true"), do jeito que o PostgREST devolve `payload->>`.
 */
export function entregaDoComando(linha: EntregaBruta): EntregaNoGrupo | null {
  const estado = estadoDaEntrega(linha.status, { foraDoTeto: linha.fora === "true", semConfirmacao: linha.sem === "true" });
  if (!estado || !linha.jid) return null;
  const entrega: EntregaNoGrupo = { grupo: linha.jid, estado, quando: linha.completed_at ?? linha.failed_at };
  return linha.todos === "true" ? { ...entrega, semTodos: true } : entrega;
}

/**
 * Por que o post saiu sem marcar ninguém. O claim (`app.claim_send_commands`) tira o
 * @todos acima de `app.mention_all_daily_budget()` posts com @todos por número em 24 h,
 * e esse teto é zero desde 03/11/2026: todo post que pede @todos sai sem a marcação.
 * A marca só entra no claim, então grupo ainda na fila não a tem; e o corte é do post
 * inteiro (post cortado segue cortado), por isso basta um grupo marcado para avisar.
 *
 * ponytail: o texto assume o teto zero; se `mention_all_daily_budget` voltar a ser > 0,
 * trocar "nenhum post" pelo teto lido do banco.
 */
export const MOTIVO_SEM_TODOS =
  "Para proteger o número, o anti-ban não deixa nenhum post marcar todos: a marcação avisa cada pessoa, até quem silenciou o grupo, e é o que mais faz gente sair e denunciar o número.";

/** O post saiu sem o @todos em algum grupo. */
export function saiuSemTodos(grupos: EntregaNoGrupo[]): boolean {
  return grupos.some((g) => g.semTodos);
}

/** Em qual contador do resumo cada estado cai; o `Record` obriga o estado novo a escolher o seu. */
const CONTADOR: Record<EstadoDaEntrega, Exclude<keyof ResumoDaEntrega, "total">> = {
  entregue: "entregues",
  postando: "postando",
  na_fila: "naFila",
  falhou: "falharam",
  sem_confirmacao: "semConfirmacao",
  cancelado: "cancelados",
  fora_do_teto: "foraDoTeto",
};

export function resumoDaEntrega(grupos: EntregaNoGrupo[]): ResumoDaEntrega {
  const resumo: ResumoDaEntrega = { entregues: 0, postando: 0, naFila: 0, falharam: 0, semConfirmacao: 0, cancelados: 0, foraDoTeto: 0, total: grupos.length };
  for (const g of grupos) resumo[CONTADOR[g.estado]] += 1;
  return resumo;
}

/** Ainda tem grupo esperando: vale ler de novo daqui a pouco. */
export function aindaSaindo(resumo: ResumoDaEntrega): boolean {
  return resumo.postando + resumo.naFila > 0;
}

/** Item do dia com a contagem lida ao vivo; `restantes` é quantos grupos ainda esperam. */
export type ItemAoVivo = ItemDoDia & { restantes?: number };

/**
 * O post em curso de "Hoje na campanha" com a entrega lida agora: a lista de
 * posts foi lida uma vez, a entrega é relida enquanto ele sai.
 *
 * O estado sai da entrega, não da carga da página: um post que estava na fila
 * quando a página abriu passa a "postando" assim que um grupo recebe. Rodada
 * toda cancelada antes de sair não é falha: o item fica como estava.
 */
export function itemAoVivo(item: ItemDoDia, resumo: ResumoDaEntrega): ItemAoVivo {
  if (resumo.total === 0) return item;
  const saindo = aindaSaindo(resumo);
  if (!saindo && resumo.entregues + resumo.falharam + resumo.semConfirmacao === 0) return item;
  const estado = saindo
    ? resumo.entregues + resumo.postando > 0 ? "postando" : "na_fila"
    : resumo.entregues > 0 ? "postado" : resumo.semConfirmacao > 0 ? "sem_confirmacao" : "falhou";
  return { ...item, estado, enviados: resumo.entregues, total: resumo.total, restantes: resumo.postando + resumo.naFila };
}

/**
 * O post que a tabela de grupos acompanha: o que está saindo agora ou, se nada
 * está saindo, o último que saiu hoje. Null quando não houve post hoje.
 */
export function postDaTabela(posts: DispatchView[], agora: Date): DispatchView | null {
  const emCurso = posts.find((p) => p.status === "running" || p.status === "queued");
  if (emCurso) return emCurso;
  const hoje = dayBR(agora);
  return (
    posts
      .filter((p) => (p.status === "sent" || p.status === "failed") && dayBROf(quandoDoPost(p)) === hoje)
      .sort((a, b) => Date.parse(quandoDoPost(b)) - Date.parse(quandoDoPost(a)))[0] ?? null
  );
}

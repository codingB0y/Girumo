/**
 * Decisões de texto do aviso de envio falho, separadas do template porque
 * `templates.ts` importa `server-only` e não pode ser carregado sob `tsx --test`.
 * Aqui mora o que tem regra (plural, corte da lista, primeiro nome); lá mora só
 * o HTML.
 *
 * Vocabulário: internamente a entidade é `broadcast` e a rota é /painel/disparos,
 * mas o texto que o lojista lê fala em MENSAGEM — "disparo" é termo aposentado da
 * comunicação pública (ver o teste "removes stale public email language").
 */

import { SEM_CONFIRMACAO } from "@/lib/campaigns/dispatch-view";

/** Nomes listados por extenso antes de virar "e mais N". */
const MAX_NOMES = 3;

type PostFalho = { tenant_id: string; name: string | null; error: string | null; updated_at: string };

export function falhasPorLoja(posts: readonly PostFalho[]): Map<string, PostFalho[]> {
  const porLoja = new Map<string, PostFalho[]>();
  for (const post of posts) porLoja.set(post.tenant_id, [...(porLoja.get(post.tenant_id) ?? []), post]);
  return porLoja;
}

/** Os nomes dos posts `failed` de uma loja. O que ficou sem confirmação pode ter chegado, então vai à parte. */
export type FalhasDaLoja = { falharam: string[]; semConfirmacao: string[] };

/** O que o aviso de agora conta: só o que falhou depois do último aviso da loja, que já contou o resto. */
export function falhasParaAvisar(posts: readonly PostFalho[], ultimoAviso?: string): FalhasDaLoja {
  const falhas: FalhasDaLoja = { falharam: [], semConfirmacao: [] };
  for (const post of posts) {
    if (ultimoAviso && Date.parse(post.updated_at) <= Date.parse(ultimoAviso)) continue;
    (post.error === SEM_CONFIRMACAO ? falhas.semConfirmacao : falhas.falharam).push(post.name || "mensagem sem nome");
  }
  return falhas;
}

export type BroadcastFailedCopy = {
  subject: string;
  headline: string;
  /** Nomes já cortados e formatados, ex.: "A, B, C e mais 2"; vazio quando nenhuma falhou. */
  lista: string;
  /** Idem, das que o WhatsApp não confirmou. */
  listaSemConfirmacao: string;
  firstName: string;
};

/** Sem o corte, um tenant com 40 disparos falhos geraria um parágrafo ilegível. */
function listar(nomes: string[]): string {
  const resto = nomes.length > MAX_NOMES ? ` e mais ${nomes.length - MAX_NOMES}` : "";
  return `${nomes.slice(0, MAX_NOMES).join(", ")}${resto}`;
}

export function broadcastFailedCopy(name: string, falharam: string[], semConfirmacao: string[] = []): BroadcastFailedCopy {
  const total = falharam.length || semConfirmacao.length;
  const plural = total > 1;
  const subject = falharam.length
    ? plural ? `${total} mensagens não chegaram nos seus grupos` : "Sua mensagem não chegou nos grupos"
    : plural ? `Não deu para confirmar ${total} mensagens nos seus grupos` : "Não deu para confirmar sua mensagem nos grupos";

  return {
    subject,
    headline: broadcastFailedNotice(falharam.length, semConfirmacao.length).title,
    lista: listar(falharam),
    listaSemConfirmacao: listar(semConfirmacao),
    firstName: name.split(" ")[0] || "lojista",
  };
}

/** A notificação no feed in-app; o título é também a manchete do e-mail. */
export function broadcastFailedNotice(falharam: number, semConfirmacao: number): { title: string; body: string } {
  if (falharam === 0) {
    const varias = semConfirmacao > 1;
    return {
      title: varias ? `${semConfirmacao} mensagens sem confirmação` : "Uma mensagem sem confirmação",
      body: `O WhatsApp não confirmou se ${varias ? "chegaram" : "chegou"}. Olhe no grupo antes de enviar de novo.`,
    };
  }
  const outras = semConfirmacao > 1 ? `Outras ${semConfirmacao} ficaram` : "Outra ficou";
  return {
    title: falharam > 1 ? `${falharam} mensagens não saíram` : "Uma mensagem não saiu",
    body: `Ninguém nos seus grupos recebeu. Abra a tela pra ver o motivo e reenviar.${
      semConfirmacao > 0 ? ` ${outras} sem confirmação: olhe no grupo antes de enviar de novo.` : ""
    }`,
  };
}

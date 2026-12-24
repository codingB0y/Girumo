import type { Consentimento } from "../tipos";

/**
 * O que sai para a Meta e para o Google, e por quê (contrato em "Emissor de conversões"). Puro.
 *
 * `podeSair` é a ÚNICA regra de permissão do produto, para conversão e para público. `podeAnuncio` e `podeIrAoMeta` são
 * casos dela. Caminho novo para fora passa por aqui: `decidir.test.ts` confere quem chama os remetentes.
 */

export type MotivoDePular =
  | "sem_permissao" | "sem_dado" | "sem_conta" | "ja_avisado_pela_yampi" | "velho" | "descadastro" | "desligado";
export type Decisao = { envia: true } | { envia: false; motivo: MotivoDePular };

export type PedidoDePermissao = {
  uso: "conversao" | "publico";
  aviso: "sem_aviso" | "aviso";
  /** De todos os navegadores da pessoa: `respostaDaPessoa`. */
  resposta: Consentimento;
  visitou: boolean;
  /** `consent.sem_visita` da loja. */
  semVisita: boolean;
  /** `consent.declarado_em` preenchido. */
  declarado: boolean;
  descadastrada: boolean;
};

const nao = (motivo: MotivoDePular): Decisao => ({ envia: false, motivo });

export function podeSair(p: PedidoDePermissao): Decisao {
  if (p.descadastrada) return nao("descadastro");
  if (p.resposta === "so_medir") return nao("sem_permissao");
  const publico = p.uso === "publico";
  let pode: boolean;
  if (p.aviso === "sem_aviso") pode = !publico || p.declarado;
  else if (p.resposta === "pode") pode = true;
  else if (p.visitou) pode = false;
  else pode = p.semVisita && (!publico || p.declarado);
  return pode ? { envia: true } : nao("sem_permissao");
}

/** "Só medir" em qualquer navegador vale para a pessoa inteira. "Pode" só vale na versão atual do texto. */
export function respostaDaPessoa(navegadores: readonly { resposta: Consentimento; versao: number | null }[], versaoAtual: number): Consentimento {
  if (navegadores.some((n) => n.resposta === "so_medir")) return "so_medir";
  return navegadores.some((n) => n.resposta === "pode" && n.versao === versaoAtual) ? "pode" : "sem_resposta";
}

const DIA_MS = 24 * 3_600_000;
export const VELHO_MS = 7 * DIA_MS;
/** Até quando o Google toma o reenvio como correção do valor, e não como conversão nova. */
export const CORRECAO_MS = 28 * DIA_MS;

export type Evento = "contato" | "contato_bom" | "pedido" | "venda";
export type Plataforma = "meta" | "google";

/** O que saía antes da fila: o Lead e a conversão do cadastro, o InitiateCheckout e o Purchase do Bling. */
export const eraDoEmissorAntigo = (l: { evento: Evento; plataforma: Plataforma; chave: string }): boolean =>
  l.evento === "contato" || (l.plataforma === "meta" && (l.evento === "pedido" || l.chave.startsWith("bling-")));

export type FatosDaLinha = {
  em: Date;
  /** Já saiu, e volta só para corrigir o valor. */
  correcao: boolean;
  /** A loja tem `conversions` preenchido, com esta plataforma. */
  ligada: boolean;
  /** A pessoa pediu para ser esquecida: nada dela sai. */
  esquecida: boolean;
  /** A venda, quando a linha é de uma. */
  venda: { cancelada: boolean; daYampi: boolean } | null;
  yampiJaAvisa: boolean;
  permissao: Omit<PedidoDePermissao, "uso">;
  temConta: boolean;
  temDado: boolean;
};
/** `cancelada` não é motivo da regra: é o pedido que caiu antes de sair. Volta sozinho se a venda voltar a valer. */
export type DecisaoDaLinha = Decisao | { envia: false; motivo: "cancelada" };

export function decidirLinha(f: FatosDaLinha, agora: Date): DecisaoDaLinha {
  if (f.esquecida) return nao("descadastro");
  if (agora.getTime() - f.em.getTime() > (f.correcao ? CORRECAO_MS : VELHO_MS)) return nao("velho");
  if (f.venda?.cancelada && !f.correcao) return { envia: false, motivo: "cancelada" };
  if (!f.ligada) return nao("desligado");
  if (f.venda?.daYampi && f.yampiJaAvisa) return nao("ja_avisado_pela_yampi");
  const permissao = podeSair({ uso: "conversao", ...f.permissao });
  if (!permissao.envia) return permissao;
  if (!f.temConta) return nao("sem_conta");
  if (!f.temDado) return nao("sem_dado");
  return { envia: true };
}

const VOLTAM: ReadonlySet<string> = new Set<MotivoDePular>(["sem_permissao", "desligado", "sem_dado", "sem_conta"]);
/** De quanto em quanto tempo se olha de novo o que pode voltar: a loja liga, a pessoa responde "pode". */
export const OLHAR_DE_NOVO_MS = 3_600_000;

/** Quando a fila olha de novo uma linha pulada; `null` = nunca. */
export function proximoOlhar(motivo: string, em: Date, agora: Date): Date | null {
  if (!VOLTAM.has(motivo)) return null;
  const quando = agora.getTime() + OLHAR_DE_NOVO_MS;
  return quando - em.getTime() > VELHO_MS ? null : new Date(quando);
}

/** 5 min, 10, 20… até 12 h. Doze tentativas dão uns quatro dias: a plataforma fora do ar por horas não perde nada. */
export const MAX_TENTATIVAS = 12;
/** O que a plataforma recusou sozinho, fora de lote: insistir pouco. */
export const MAX_RECUSAS = 3;
export function proximaTentativa(tentativas: number, agora: Date): Date {
  return new Date(agora.getTime() + Math.min(5 * 60_000 * 2 ** (tentativas - 1), 12 * 3_600_000));
}

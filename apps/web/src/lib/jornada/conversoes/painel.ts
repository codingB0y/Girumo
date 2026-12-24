import { z } from "zod";

import { conversoes } from "./config";
import type { Evento, MotivoDePular, Plataforma } from "./decidir";

/**
 * O que `/api/jornada/conversoes*` recebe e devolve, e as frases. Puro: a tela usa os tipos.
 * As frases seguem a tabela "O que a tela (C5) diz de cada linha" (system/jornada/C2a.md): pedido cancelado nunca é erro.
 */

export type Contagens = { aceitas: number; aguardando: number; fora: number };
export type AvisoDoEvento = { evento: Evento; meta: Contagens; google: Contagens };
/** `recusada` é a falha comum; os três `cancelada` e `valor_retirado`, `sem_desfazer`, `correcao_recusada` não são erro. */
export type MotivoDeNaoIr = MotivoDePular | "cancelada" | "valor_retirado" | "sem_desfazer" | "correcao_recusada" | "recusada";
export type NaoForam = { plataforma: Plataforma; motivo: MotivoDeNaoIr; quantas: number; frase: string; fazer: string | null; erro: boolean };
export type UltimaConversao = { quando: string; evento: Evento; plataforma: Plataforma; valor: number | null; frase: string };
export type ResumoDasConversoes = {
  google: { conexao: "ativa" | "reautorizar" | "sem_conexao"; temConta: boolean };
  ligado: boolean;
  /** O começo dos 7 dias contados (ISO). */
  desde: string;
  /** Os quatro eventos, sempre. */
  avisos: AvisoDoEvento[];
  naoForam: NaoForam[];
  ultimas: UltimaConversao[];
  /** Há mais linhas do que as lidas: os números são um piso. */
  parcial: boolean;
  problema: string | null;
  /** 0 a 10, do Lead do site. `null` = não sabemos. */
  notaDaMeta: number | null;
};

export type OpcoesDasConversoes = {
  pixels: { campanhaId: string; nome: string; pixelId: string; temCodigoDeTeste: boolean }[];
  google: { situacao: "ok" | "sem_conexao" | "sem_conta" | "sem_resposta"; conta: string | null; acoes: { id: string; nome: string }[] };
};

export const CODIGO_DE_TESTE = /^TEST[A-Z0-9]{1,30}$/i;
export const pedidoDeTeste = z.strictObject({ conversoes, codigoDeTeste: z.string().regex(CODIGO_DE_TESTE).optional() });
export type PedidoDeTeste = z.infer<typeof pedidoDeTeste>;
export type RespostaDeUmTeste = { ok: boolean; frase: string };
export type ResultadoDoTeste = { meta: RespostaDeUmTeste; google: RespostaDeUmTeste };

/** O que a tarefa `conversoes` grava em `journey_sources.last_error`. */
export const AVISOS_DO_ENVIO = {
  meta: "A Meta recusou o código de acesso do pixel.",
  google: "O Google precisa ser conectado de novo.",
  conta: "O Google ou a Meta recusou a conta escolhida para as conversões: confira a conta, os termos e a ação de conversão.",
} as const;

/** Só as nossas frases saem; o resto é código do banco ou de um serviço. */
export function fraseDoProblema(erro: string | null): string | null {
  if (!erro) return null;
  const nossas = Object.values(AVISOS_DO_ENVIO).filter((a) => erro.includes(a));
  return nossas.length > 0 ? nossas.join(" ") : "O último envio falhou. A Girumo tenta de novo sozinha.";
}

/** As colunas lidas de `conversion_outbox`: nenhuma diz quem é a pessoa. */
export type LinhaDaTela = {
  event: Evento; platform: Plataforma; status: "pendente" | "enviado" | "pulado" | "falhou"; reason: string | null;
  value: number | string | null; last_error: string | null; occurred_at: string;
};

type Explicacao = Pick<NaoForam, "motivo" | "frase" | "fazer" | "erro">;
const explica = (motivo: MotivoDeNaoIr, frase: string, fazer: string | null = null, erro = false): Explicacao => ({ motivo, frase, fazer, erro });

const PULADAS: Record<MotivoDePular, Explicacao> = {
  sem_permissao: explica("sem_permissao", "A pessoa não permitiu.", "Nada a fazer. Se ela tocar em \"Pode\" em até 7 dias, o aviso vai."),
  sem_dado: explica("sem_dado", "Sem telefone nem e-mail da pessoa.", "Peça o contato no formulário ou no chat."),
  sem_conta: explica(
    "sem_conta",
    "Falta a conta, o pixel ou a ação de conversão, ou o código de acesso foi recusado.",
    "Confira em \"Escolher para onde vai\". Depois de corrigir, vai sozinho em até 7 dias.",
    true,
  ),
  ja_avisado_pela_yampi: explica("ja_avisado_pela_yampi", "A Yampi já avisa essa venda: mandar de novo contaria em dobro."),
  velho: explica("velho", "Aconteceu há tempo demais para a plataforma aceitar."),
  descadastro: explica("descadastro", "A pessoa pediu para não receber."),
  desligado: explica("desligado", "O envio estava desligado.", "Se religar em até 7 dias, vai sozinho."),
};

const QUEM: Record<Plataforma, string> = { meta: "A Meta", google: "O Google" };
const CODIGO = /^(meta|google) [A-Za-z0-9_/ ]{1,60}$/;
const O_QUE_FAZER: Record<Plataforma, string> = {
  meta: "Confira o pixel e o código de acesso em \"Escolher para onde vai\". Se continuar, mande este código ao suporte.",
  google: "Confira no Google Ads se a ação de conversão está ativa. Se continuar, mande este código ao suporte.",
};

function recusada(l: LinhaDaTela): Explicacao {
  const codigo = l.last_error && CODIGO.test(l.last_error) ? l.last_error : null;
  if (codigo?.endsWith("sem resposta") || codigo?.endsWith("sem token")) {
    return explica("recusada", `${QUEM[l.platform]} não respondeu, e paramos de tentar.`, "Se acontecer de novo, fale com o suporte.", true);
  }
  return explica("recusada", `${QUEM[l.platform]} recusou${codigo ? ` (${codigo})` : ""}.`, O_QUE_FAZER[l.platform], true);
}

/** `null` = foi, ou ainda vai, sem nada a explicar. */
function explicacao(l: LinhaDaTela): Explicacao | null {
  const cancelada = l.reason === "cancelada";
  if (l.status === "pendente") return null;
  if (l.status === "pulado") {
    if (cancelada) return explica("cancelada", "Pedido cancelado antes de sair: nada foi mandado.");
    return PULADAS[l.reason as MotivoDePular] ?? null;
  }
  if (l.status === "falhou") {
    return cancelada ? explica("correcao_recusada", `${QUEM[l.platform]} recusou a correção: o valor continua lá.`) : recusada(l);
  }
  if (!cancelada) return null;
  if (l.platform === "meta") return explica("sem_desfazer", "Pedido cancelado depois de enviado. A Meta não deixa desfazer.");
  return l.value !== null && Number(l.value) === 0
    ? explica("valor_retirado", "Pedido cancelado: o valor saiu do Google. A contagem continua.")
    : explica("sem_desfazer", "Pedido cancelado depois de enviado. A pessoa não permite mandar mais nada, e o valor continua no Google.");
}

const EVENTOS: readonly Evento[] = ["contato", "contato_bom", "pedido", "venda"];
const ULTIMAS = 20;

/** `linhas` da mais nova para a mais velha. */
export function resumirLinhas(linhas: readonly LinhaDaTela[]): Pick<ResumoDasConversoes, "avisos" | "naoForam" | "ultimas"> {
  const zero = (): Contagens => ({ aceitas: 0, aguardando: 0, fora: 0 });
  const avisos = EVENTOS.map((evento) => ({ evento, meta: zero(), google: zero() }));
  const grupos = new Map<string, NaoForam>();
  const ultimas: UltimaConversao[] = [];
  for (const l of linhas) {
    const e = explicacao(l);
    const contagens = avisos.find((a) => a.evento === l.event)?.[l.platform];
    if (!contagens) continue;
    // Correção recusada: a conversão está lá.
    if (l.status === "enviado" || (l.status === "falhou" && l.reason === "cancelada")) contagens.aceitas += 1;
    else if (l.status === "pendente") contagens.aguardando += 1;
    else contagens.fora += 1;
    if (e) {
      const chave = `${l.platform} ${e.motivo} ${e.frase}`;
      const grupo = grupos.get(chave) ?? { plataforma: l.platform, ...e, quantas: 0 };
      grupo.quantas += 1;
      grupos.set(chave, grupo);
    }
    if (ultimas.length < ULTIMAS) {
      const semExplicacao = l.status === "pendente" ? "Aguardando envio." : l.platform === "meta" ? "A Meta recebeu." : "O Google aceitou.";
      ultimas.push({ quando: l.occurred_at, evento: l.event, plataforma: l.platform, valor: l.value === null ? null : Number(l.value), frase: e?.frase ?? semExplicacao });
    }
  }
  const naoForam = [...grupos.values()].sort((a, b) => Number(b.erro) - Number(a.erro) || b.quantas - a.quantas);
  return { avisos, naoForam, ultimas };
}

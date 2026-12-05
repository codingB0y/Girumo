// apps/web/src/components/painel/configuracoes/melhor-envio-painel-texto.ts
import type { CartaoMelhorEnvio } from "@/lib/melhor-envio/cartao";
import type { MotivoDoRetorno } from "@/lib/melhor-envio/conexao";
import type { Tom } from "./bling-painel-texto";

type ConexaoMe = NonNullable<CartaoMelhorEnvio["conexao"]>;

const PROXIMA = "A próxima consulta sai sozinha em até 30 min.";
const RECONECTE = "Reconecte para os avisos de entrega voltarem.";
const GENERICO = `algo deu errado do nosso lado. ${PROXIMA} Se continuar, desconecte e conecte de novo.`;

/**
 * `last_error` em frase (vai depois de "A última consulta falhou: "). Os códigos são os que a passada do cron grava
 * (`lib/rastreio/melhor-envio.ts`, `codigoDoErro` e os motivos de `reautorizar`). Código fora da lista vira o texto
 * genérico: o código cru nunca chega à tela.
 */
const ERROS: Record<string, string> = {
  chave_recusada: "o Melhor Envio recusou o acesso da Girumo. Vamos pedir um acesso novo, e a próxima consulta sai sozinha em até 30 min. Se o aviso continuar, desconecte e conecte de novo.",
  renovacao_vencida: `o acesso ao Melhor Envio venceu antes de ser renovado. ${RECONECTE}`,
  renovacao_recusada: `o Melhor Envio recusou a renovação do acesso. ${RECONECTE}`,
  renovacao_concessao_invalida: `o Melhor Envio recusou a renovação do acesso. ${RECONECTE}`,
  renovacao_limite: `o Melhor Envio pediu uma pausa nas consultas. ${PROXIMA}`,
  renovacao_transitorio: `o Melhor Envio está instável ou fora do ar. ${PROXIMA}`,
  renovacao_cliente_invalido: "um problema do lado da Girumo, não da sua conta. Não precisa reconectar: a próxima consulta tenta de novo em até 30 min.",
  renovacao_outro: "o Melhor Envio não aceitou renovar o acesso. A próxima consulta tenta de novo em até 30 min. Se o aviso continuar, desconecte e conecte de novo.",
  sem_resposta: `o Melhor Envio não respondeu. ${PROXIMA}`,
  erro: GENERICO,
};

function textoDoHttp(status: number): string {
  if (status === 429) return ERROS.renovacao_limite;
  if (status >= 500 && status <= 599) return ERROS.renovacao_transitorio;
  // O 401 da lista vira `chave_recusada`; o 403 pode ser escopo ou conta suspensa: a tela não adivinha a causa.
  if (status === 401 || status === 403) return "o Melhor Envio negou acesso às etiquetas. Desconecte e conecte de novo.";
  if (status >= 400 && status <= 499) return `o Melhor Envio devolveu um erro. ${PROXIMA} Se continuar por mais de um dia, desconecte e conecte de novo.`;
  // 2xx com corpo que não é o esperado (página de manutenção, por exemplo): a culpa é da resposta, não da Girumo.
  if (status >= 200 && status <= 299) return `o Melhor Envio devolveu uma resposta inesperada. ${PROXIMA}`;
  return GENERICO;
}

export function textoDoErro(codigo: string): string {
  if (Object.hasOwn(ERROS, codigo)) return ERROS[codigo];
  const http = /^http_(\d{3})$/.exec(codigo);
  return http ? textoDoHttp(Number(http[1])) : GENERICO;
}

/** O recado de `reautorizar`: a renovação vencida não foi recusada por ninguém. */
export function recadoDeReautorizar(ultimoErro: string | null): string {
  const causa =
    ultimoErro === "renovacao_vencida" ? "O acesso ao Melhor Envio venceu antes de ser renovado." : "O Melhor Envio recusou a renovação do acesso.";
  return `${causa} Os avisos de entrega voltaram a depender da Yampi.`;
}

/** O chip ao lado do título. */
export function chipDoMelhorEnvio(c: ConexaoMe): { texto: string; tom: Tom } {
  if (c.status === "reautorizar") return { texto: "Precisa reconectar", tom: "erro" };
  return c.ultimoErro ? { texto: "Consulta falhou", tom: "alerta" } : { texto: "Conectado", tom: "ok" };
}

export function linhaDaConta(c: Pick<ConexaoMe, "contaNome" | "contaEmail">, prefixo: string): string | null {
  const partes = [c.contaNome, c.contaEmail].filter((p): p is string => Boolean(p));
  return partes.length > 0 ? `${prefixo}${partes.join(" · ")}` : null;
}

/**
 * Antes da primeira passada que leu etiquetas. A passada sem pedido a caminho grava a consulta mas não conta como a
 * primeira (a importação da Yampi ainda pode trazer pedido já entregue): aí "em até 30 min" ficaria falso por dias.
 */
export function textoAntesDaPrimeira(ultimaConsultaEm: string | null): string {
  return ultimaConsultaEm === null
    ? "Primeira consulta em até 30 min. Ela só grava: entrega antiga não vira aviso."
    : "Ainda não há pedido enviado com código de rastreio para conferir. A primeira leitura das etiquetas só grava: entrega antiga não vira aviso.";
}

export function entregasEm7Dias(n: number): string {
  return n === 1 ? "1 entrega confirmada pelo Melhor Envio em 7 dias" : `${n} entregas confirmadas pelo Melhor Envio em 7 dias`;
}

const HORA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const DIA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

/** "Última consulta às 14:30"; de outro dia (cron parado) leva a data, para não parecer recente. */
export function ultimaConsulta(iso: string, agora: Date): string | null {
  const em = new Date(iso);
  if (Number.isNaN(em.getTime())) return null;
  const dia = DIA.format(em);
  const hora = HORA.format(em);
  return dia === DIA.format(agora) ? `Última consulta às ${hora}` : `Última consulta em ${dia.slice(0, 5)} às ${hora}`;
}

const RETORNOS: Record<MotivoDoRetorno, { texto: string; tom: Tom }> = {
  conectado: { texto: "Melhor Envio conectado.", tom: "ok" },
  conta_vazia: { texto: "Conectado, mas esta conta não tem nenhuma etiqueta.", tom: "alerta" },
  recusado: { texto: "A autorização foi recusada no Melhor Envio.", tom: "neutro" },
  sessao: { texto: "A conexão expirou ou começou em outra sessão. Tente de novo.", tom: "erro" },
  erro: { texto: "Não foi possível conectar o Melhor Envio. Tente de novo.", tom: "erro" },
  indisponivel: { texto: "Integração indisponível no momento", tom: "neutro" },
};

/** O `?melhorenvio=` da volta do OAuth (rota `retorno`). Valor desconhecido não vira mensagem. */
export function mensagemDoRetornoMe(motivo: string | null): { texto: string; tom: Tom } | null {
  return motivo !== null && Object.hasOwn(RETORNOS, motivo) ? RETORNOS[motivo as MotivoDoRetorno] : null;
}

/**
 * A faixa da volta do OAuth. "Conectado" só com a conexão de fato no cartão: um link com `?melhorenvio=conectado`
 * não mostra sucesso para uma loja sem conexão (e, até o cartão chegar, a faixa espera).
 */
export function faixaDoRetorno(motivo: string | null, cartao: CartaoMelhorEnvio | null): { texto: string; tom: Tom } | null {
  const m = mensagemDoRetornoMe(motivo);
  if (!m || cartao?.liberado === false) return null;
  const pedeConexao = motivo === "conectado" || motivo === "conta_vazia";
  return pedeConexao && !cartao?.conexao ? null : m;
}

/** A linha "conecte o Melhor Envio" na tela do Rastreio: só quando dá para conectar e ainda não conectou. */
export function convidarAConectar(c: CartaoMelhorEnvio): boolean {
  return c.liberado && c.disponivel && c.conexao === null;
}

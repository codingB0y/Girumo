/**
 * Estado da conversa (`/chat/c.js`). PURO: nada de DOM, rede, relógio ou armazenamento.
 *
 * As respostas guardam o que a visita digitou (com `trim`), não o valor normalizado: é o que aparece
 * no balão dela e o que vai no `concluir`, onde o servidor passa de novo por `validarCampo`. O campo
 * só entra nas respostas depois de passar por `validarCampo` aqui, para o `concluir` não gastar o teto
 * de tentativas com número torto (PR 3).
 *
 * Quem decide o resultado é o servidor: chegar num `fim` qualificado põe a conversa em `enviando`, e só
 * a resposta do `concluir` leva a `qualificado`.
 */
import { TEXTO_DO_ERRO, validarCampo } from "../campos";
import { andar, comNome } from "../motor";
import type { Andamento, ChatFlow, ChatNode, LinhaDoResumo, Opcao, Respostas, TipoDeCampo } from "../tipos";

export type Fase = "conversando" | "enviando" | "qualificado" | "desqualificado" | "erro";

export type DestinoFinal = { tipo: "whatsapp" | "grupo"; https: string; deep: string | null } | { tipo: "mensagem" };

/** O fim qualificado confirmado pelo servidor. É também o que fica lembrado neste aparelho. */
export type Final = {
  evento: string;
  etiqueta: string | null;
  codigo: string | null;
  resumo: LinhaDoResumo[];
  destino: DestinoFinal;
  /** Texto do fim, já com o primeiro nome. */
  texto: string;
};

/** O que o `concluir` respondeu, já lido (`lerConclusao`, em `api.ts`). */
export type Conclusao =
  | { tipo: "qualificado"; evento: string; etiqueta: string | null; codigo: string | null; resumo: LinhaDoResumo[]; destino: DestinoFinal }
  | { tipo: "desqualificado" }
  | { tipo: "campo"; no: string; motivo: string }
  /** Rede, 429 ou 5xx: vale tentar de novo. */
  | { tipo: "tentar" }
  /** O resto (404, 409, token): não adianta repetir agora. */
  | { tipo: "falhou" };

export type Estado = {
  respostas: Respostas;
  andamento: Andamento;
  fase: Fase;
  /** Frase do erro de validação do campo que está esperando. */
  erro: string | null;
  final: Final | null;
  /** Quem já passou neste aparelho: a conversa mostra só o fim e o botão. */
  retorno: boolean;
};

export type Item =
  | { tipo: "loja"; texto: string }
  | { tipo: "visita"; texto: string }
  | { tipo: "aviso"; texto: string; campo: "whatsapp" | "email" };

export type Esperando =
  | { tipo: "opcoes"; no: string; opcoes: Opcao[] }
  | { tipo: "campo"; no: string; field: TipoDeCampo; label: string; opcional: boolean }
  | { tipo: "nada" };

export const AVISO_DO_NUMERO = "Seu número vai só pra vendedora te chamar.";
export const AVISO_DO_EMAIL = "Seu e-mail é só pra achar o seu cadastro na hora do pedido.";
export const PULAR = "Pular";

function vazio(): Respostas {
  return { escolhas: {}, campos: {} };
}

function faseDe(a: Andamento): Fase {
  if (a.tipo === "aguardando") return "conversando";
  if (a.tipo === "quebrado") return "erro";
  return a.no.result === "qualificado" ? "enviando" : "desqualificado";
}

function porId(flow: ChatFlow): Map<string, ChatNode> {
  const nos = new Map<string, ChatNode>();
  for (const no of flow.nodes) if (!nos.has(no.id)) nos.set(no.id, no);
  return nos;
}

/** Começo, ou volta de outra página com as respostas guardadas. */
export function comecar(flow: ChatFlow, respostas: Respostas = vazio()): Estado {
  const andamento = andar(flow, respostas);
  return { respostas, andamento, fase: faseDe(andamento), erro: null, final: null, retorno: false };
}

/** Quem já passou neste aparelho (`reconhecerRetorno`): direto no fim, com o botão. */
export function lembrado(flow: ChatFlow, final: Final): Estado {
  return { ...comecar(flow), fase: "qualificado", final, retorno: true };
}

export function escolher(flow: ChatFlow, e: Estado, opcao: string): Estado {
  const a = e.andamento;
  if (e.fase !== "conversando" || a.tipo !== "aguardando" || a.no.type !== "pergunta") return e;
  if (!a.no.options.some((o) => o.id === opcao)) return e;
  return comecar(flow, { escolhas: { ...e.respostas.escolhas, [a.no.id]: opcao }, campos: e.respostas.campos });
}

export function preencher(flow: ChatFlow, e: Estado, bruto: string): Estado {
  const a = e.andamento;
  if (e.fase !== "conversando" || a.tipo !== "aguardando" || a.no.type !== "campo") return e;
  if (!validarCampo(a.no.field, bruto).ok) return { ...e, erro: TEXTO_DO_ERRO[a.no.field] };
  return comecar(flow, { escolhas: e.respostas.escolhas, campos: { ...e.respostas.campos, [a.no.id]: bruto.trim() } });
}

/** Só em campo `opcional` (nunca no WhatsApp): grava `""`, que o motor e o `concluir` leem como "pulou". */
export function pular(flow: ChatFlow, e: Estado): Estado {
  const a = e.andamento;
  if (e.fase !== "conversando" || a.tipo !== "aguardando" || a.no.type !== "campo") return e;
  if (a.no.opcional !== true || a.no.field === "whatsapp") return e;
  return comecar(flow, { escolhas: e.respostas.escolhas, campos: { ...e.respostas.campos, [a.no.id]: "" } });
}

/** O primeiro campo `nome` preenchido, para o `{nome}` dos textos. */
export function nomeDaVisita(flow: ChatFlow, r: Respostas): string | null {
  for (const no of flow.nodes) {
    const v = r.campos[no.id];
    if (no.type === "campo" && no.field === "nome" && typeof v === "string" && v !== "") return v;
  }
  return null;
}

export function concluido(flow: ChatFlow, e: Estado, c: Conclusao): Estado {
  if (e.fase !== "enviando" || e.andamento.tipo !== "fim") return e;
  if (c.tipo === "qualificado") {
    const final: Final = {
      evento: c.evento,
      etiqueta: c.etiqueta,
      codigo: c.codigo,
      resumo: c.resumo,
      destino: c.destino,
      texto: comNome(e.andamento.no.text, nomeDaVisita(flow, e.respostas)),
    };
    return { ...e, fase: "qualificado", final };
  }
  if (c.tipo === "campo") {
    const no = porId(flow).get(c.no);
    if (no && no.type === "campo" && typeof e.respostas.campos[c.no] === "string") {
      // O servidor recusou um campo que o navegador aceitou: volta a pedir só esse.
      const campos: Record<string, string | true> = {};
      for (const id of Object.keys(e.respostas.campos)) if (id !== c.no) campos[id] = e.respostas.campos[id];
      return { ...comecar(flow, { escolhas: e.respostas.escolhas, campos }), erro: TEXTO_DO_ERRO[no.field] };
    }
  }
  // `desqualificado` aqui só acontece com resposta forjada: nada de cadastro, e a conversa para.
  return { ...e, fase: "erro" };
}

/**
 * O id do fim quando a conversa ACABOU de chegar num final de quem para (`desqualificado`), senão `null`.
 * Compara o estado de antes com o de depois: conversa restaurada já no final não passa por aqui, e
 * visita de retorno nunca avisa.
 */
export function fimQueParou(antes: Estado, depois: Estado): string | null {
  const a = depois.andamento;
  if (depois.retorno || antes.fase === "desqualificado" || depois.fase !== "desqualificado") return null;
  return a.tipo === "fim" && a.no.result === "desqualificado" ? a.no.id : null;
}

/** "Tentar de novo" depois de um `concluir` que falhou. */
export function tentarDeNovo(e: Estado): Estado {
  const a = e.andamento;
  if (e.fase !== "erro" || a.tipo !== "fim" || a.no.result !== "qualificado") return e;
  return { ...e, fase: "enviando" };
}

/** O que desenhar, na ordem da conversa. O fim qualificado só aparece depois do `concluir`. */
export function itensDaConversa(flow: ChatFlow, e: Estado): Item[] {
  if (e.retorno) return e.final ? [{ tipo: "loja", texto: e.final.texto }] : [];
  const nos = porId(flow);
  const nome = nomeDaVisita(flow, e.respostas);
  const itens: Item[] = [];
  const loja = (texto: string): void => void itens.push({ tipo: "loja", texto: comNome(texto, nome) });
  for (const id of e.andamento.trilha) {
    const no = nos.get(id);
    if (!no) continue;
    if (no.type === "mensagem") loja(no.text);
    else if (no.type === "pergunta") {
      loja(no.text);
      const escolha = e.respostas.escolhas[no.id];
      const opcao = no.options.find((o) => o.id === escolha);
      if (opcao) itens.push({ tipo: "visita", texto: opcao.text });
    } else if (no.type === "campo") {
      loja(no.text);
      if (no.field === "whatsapp") itens.push({ tipo: "aviso", texto: AVISO_DO_NUMERO, campo: "whatsapp" });
      if (no.field === "email") itens.push({ tipo: "aviso", texto: AVISO_DO_EMAIL, campo: "email" });
      const v = e.respostas.campos[no.id];
      if (typeof v === "string" && v !== "") itens.push({ tipo: "visita", texto: v });
      else if (v === "" && no.opcional === true && no.field !== "whatsapp") itens.push({ tipo: "visita", texto: PULAR });
    } else if (no.type === "fim") {
      if (no.result === "desqualificado") loja(no.text);
      else if (e.fase === "qualificado" && e.final) itens.push({ tipo: "loja", texto: e.final.texto });
    }
  }
  return itens;
}

export function esperando(e: Estado): Esperando {
  const a = e.andamento;
  if (e.fase !== "conversando" || a.tipo !== "aguardando") return { tipo: "nada" };
  if (a.no.type === "pergunta") return { tipo: "opcoes", no: a.no.id, opcoes: a.no.options };
  return { tipo: "campo", no: a.no.id, field: a.no.field, label: a.no.label, opcional: a.no.opcional === true && a.no.field !== "whatsapp" };
}

const ehPergunta = (no: ChatNode | undefined): boolean => !!no && no.type === "pergunta";

/** Perguntas de toque no caminho mais longo a partir de `id`, contando ele. Ciclo conta zero (roteiro publicado não tem). */
function maisLongo(id: string, nos: Map<string, ChatNode>, saidas: Map<string, string[]>, memo: Map<string, number>, visitando: Set<string>): number {
  const pronto = memo.get(id);
  if (pronto !== undefined) return pronto;
  if (visitando.has(id)) return 0;
  visitando.add(id);
  let melhor = 0;
  for (const prox of saidas.get(id) || []) melhor = Math.max(melhor, maisLongo(prox, nos, saidas, memo, visitando));
  visitando.delete(id);
  const total = melhor + (ehPergunta(nos.get(id)) ? 1 : 0);
  memo.set(id, total);
  return total;
}

/** Perguntas de toque no caminho mais curto de `id` até um fim qualificado, contando ele. `Infinity` se nenhum fim qualificado se alcança. */
function maisCurto(id: string, nos: Map<string, ChatNode>, saidas: Map<string, string[]>, memo: Map<string, number>, visitando: Set<string>): number {
  const pronto = memo.get(id);
  if (pronto !== undefined) return pronto;
  if (visitando.has(id)) return Infinity;
  const no = nos.get(id);
  if (!no) return Infinity;
  if (no.type === "fim") return no.result === "qualificado" ? 0 : Infinity;
  visitando.add(id);
  let melhor = Infinity;
  for (const prox of saidas.get(id) || []) melhor = Math.min(melhor, maisCurto(prox, nos, saidas, memo, visitando));
  visitando.delete(id);
  const total = melhor + (ehPergunta(no) ? 1 : 0);
  memo.set(id, total);
  return total;
}

/**
 * O que a visita chama de pergunta: só nó `pergunta` (toque); campo não conta. `total` = respondidas + as que
 * faltam no caminho mais CURTO até um fim qualificado (se nenhum se alcança, o mais longo), então pode subir
 * quando a visita entra num desvio com pergunta a mais. `n` é `null` em campo (sem "pergunta n de total", a
 * barra segue). `null` fora da conversa, em roteiro sem pergunta de toque e na visita de retorno.
 */
export function progresso(flow: ChatFlow, e: Estado): { n: number | null; total: number; cheios: number } | null {
  if (e.retorno) return null;
  const nos = porId(flow);
  const a = e.andamento;
  const passadas = a.trilha.filter((id) => ehPergunta(nos.get(id))).length;
  if (a.tipo !== "aguardando") return passadas > 0 ? { n: passadas, total: passadas, cheios: passadas } : null;
  const saidas = new Map<string, string[]>();
  for (const aresta of flow.edges) saidas.set(aresta.from, (saidas.get(aresta.from) || []).concat(aresta.to));
  const naPergunta = a.no.type === "pergunta";
  const respondidas = naPergunta ? passadas - 1 : passadas;
  let falta = maisCurto(a.no.id, nos, saidas, new Map(), new Set());
  if (falta === Infinity) falta = maisLongo(a.no.id, nos, saidas, new Map(), new Set());
  const total = respondidas + falta;
  if (total === 0) return null;
  return { n: naPergunta ? respondidas + 1 : null, total, cheios: respondidas };
}

/** A segunda linha do topo: `{linha} · pergunta {n} de {total}` (só em pergunta de toque), `{linha} · tudo certo`, `{linha} · conversa encerrada`. */
export function textoDoTopo(linha: string, flow: ChatFlow, e: Estado): string {
  let fim = "";
  if (e.fase === "qualificado") fim = "tudo certo";
  else if (e.fase === "desqualificado") fim = "conversa encerrada";
  else if (e.fase === "conversando") {
    const p = progresso(flow, e);
    if (p && p.n !== null) fim = `pergunta ${p.n} de ${p.total}`;
  }
  return [linha.trim(), fim].filter((t) => t !== "").join(" · ");
}

function canal(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminancia(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}

export const TEXTO_CLARO = "#ffffff";
export const TEXTO_ESCURO = "#142a44";

/** Cor do texto sobre um fundo `#RRGGBB`: a que tem mais contraste entre branco e o azul-escuro do mockup. */
export function textoSobre(fundo: string): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(fundo)) return TEXTO_CLARO;
  const l = luminancia(fundo);
  const comBranco = 1.05 / (l + 0.05);
  const comEscuro = (l + 0.05) / (luminancia(TEXTO_ESCURO) + 0.05);
  return comEscuro > comBranco ? TEXTO_ESCURO : TEXTO_CLARO;
}

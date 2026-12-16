// apps/web/src/lib/chat/lista.ts
import { LIMITES } from "@/lib/chat/schema";
import type {
  Aresta,
  ChatFlow,
  ChatNode,
  NoCampo,
  NoFim,
  NoMensagem,
  NoPergunta,
  NoSe,
  SaidaDoFim,
  Teste,
  TipoDeCampo,
} from "@/lib/chat/tipos";

/**
 * O editor em lista do roteiro (PR 8). O roteiro é um grafo; a tela da fase 1 mostra e edita uma forma só
 * dele: blocos em fila (mensagem, campo, pergunta), em que cada opção de pergunta segue para o próximo bloco
 * ou para num final desqualificado, e uma cauda no fim da fila (regras `se` em cascata, só de leitura, e o
 * final para onde vai quem passa). Grafo que não cabe nessa forma (caminhos que se separam e voltam a se
 * juntar, por exemplo) dá `null` em `paraLista` e só abre no editor em árvore (fase 2).
 *
 * Toda edição é `(roteiro, …) => roteiro`: converte para a lista, muda a lista e gera o grafo de novo. Por
 * isso uma edição nunca deixa aresta faltando, sobrando ou em ciclo. Edição que não faz sentido (roteiro fora
 * da forma, limite, tirar a última opção que segue) devolve o mesmo objeto recebido: a tela compara por
 * identidade e desliga o controle antes, com os predicados daqui.
 *
 * Puro e sem React: a tela importa daqui. Importa `schema.ts` (zod) só pelos `LIMITES`: não entra no pacote
 * do navegador.
 */

/** Um bloco da fila. `para`: id da opção → id do final desqualificado em que ela para. Opção fora de `para` segue. */
export type BlocoDaLista = { no: NoMensagem | NoCampo | NoPergunta; para: Record<string, string> };
/** Uma regra da cauda: quem passa no `se` vai para o final `sim`; quem não passa vai para a próxima regra ou para `senao`. */
export type RegraDaLista = { no: NoSe; sim: string };
export type ListaDoRoteiro = {
  blocos: BlocoDaLista[];
  regras: RegraDaLista[];
  /** O final em que a fila termina depois das regras (ou direto, sem regra). */
  senao: string;
  /** Todos os finais, na ordem do roteiro. */
  finais: NoFim[];
};
export type TipoDeBloco = "mensagem" | "campo" | "pergunta";
export type MudancaDoBloco = { text?: string; label?: string; field?: TipoDeCampo; opcional?: boolean };
export type MudancaDoFim = { name?: string; text?: string; tag?: string; code?: string; exit?: SaidaDoFim | null };

/** Prefixo do id novo de cada coisa (`p4`, `c2`, `f3`, opção `o3`). */
export const PREFIXO_DO_ID = { mensagem: "m", campo: "c", pergunta: "p", fim: "f", opcao: "o" } as const;

/** O que um bloco novo traz. Passa nas pendências: a loja só troca o texto. */
export const TEXTO_DO_BLOCO_NOVO = {
  mensagem: "Escreva aqui a mensagem.",
  pergunta: "Escreva aqui a pergunta.",
  rotuloDaPergunta: "Pergunta",
  campo: "Escreva aqui o que o chat pede.",
  rotuloDoCampo: "Resposta",
  opcao: (n: number) => `Opção ${n}`,
  fim: "Novo final",
  textoDoFim: "Obrigado por conversar com a gente! Quando quiser, é só voltar aqui.",
} as const;

export const ROTULO_DO_CAMPO: Record<TipoDeCampo, string> = {
  nome: "nome",
  whatsapp: "WhatsApp",
  email: "e-mail",
  texto: "texto livre",
};

// Id não tem espaço, então o espaço separa sem colisão (o mesmo de `validar.ts`).
const chave = (de: string, saida: string): string => `${de} ${saida}`;

function copia<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function temChave(o: Record<string, string>, k: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, k);
}

/** Para onde a opção leva: id do final desqualificado, ou `null` = segue para o próximo bloco. */
export function destinoDaOpcao(b: BlocoDaLista, opcaoId: string): string | null {
  return temChave(b.para, opcaoId) ? b.para[opcaoId] : null;
}

/** Quantas opções da pergunta seguem. Mensagem e campo: 0. */
export function quantasSeguem(b: BlocoDaLista): number {
  if (b.no.type !== "pergunta") return 0;
  return b.no.options.filter((o) => !temChave(b.para, o.id)).length;
}

/** Id do que vem depois do bloco `i` na fila: o próximo bloco, a primeira regra ou o final. */
function depoisDe(l: ListaDoRoteiro, i: number): string {
  if (i + 1 < l.blocos.length) return l.blocos[i + 1].no.id;
  return l.regras.length > 0 ? l.regras[0].no.id : l.senao;
}

/** As arestas que a lista gera, na ordem dos blocos e das opções. */
export function arestasDaLista(l: ListaDoRoteiro): Aresta[] {
  const arestas: Aresta[] = [];
  l.blocos.forEach((b, i) => {
    const proximo = depoisDe(l, i);
    if (b.no.type === "pergunta") {
      for (const o of b.no.options) arestas.push({ from: b.no.id, out: o.id, to: destinoDaOpcao(b, o.id) ?? proximo });
    } else {
      arestas.push({ from: b.no.id, out: "next", to: proximo });
    }
  });
  l.regras.forEach((r, j) => {
    arestas.push({ from: r.no.id, out: "sim", to: r.sim });
    arestas.push({ from: r.no.id, out: "nao", to: j + 1 < l.regras.length ? l.regras[j + 1].no.id : l.senao });
  });
  return arestas;
}

/** O grafo da lista: blocos, regras e finais nessa ordem. */
export function paraRoteiro(l: ListaDoRoteiro): ChatFlow {
  const start = l.blocos.length > 0 ? l.blocos[0].no.id : l.regras.length > 0 ? l.regras[0].no.id : l.senao;
  return {
    v: 1,
    start,
    nodes: [...l.blocos.map((b) => b.no), ...l.regras.map((r) => r.no), ...l.finais],
    edges: arestasDaLista(l),
  };
}

/**
 * O roteiro em lista, ou `null` quando ele não cabe nela. Cabe quando, a partir do `start`: os blocos seguem
 * em fila; cada opção de pergunta vai para o próximo bloco (o mesmo para todas que seguem) ou para um final
 * desqualificado; a fila termina em regras `se` cujo `sim` é um final, ou direto num final; todo nó que não é
 * final está na fila; e as arestas são exatamente as que a lista gera.
 */
export function paraLista(flow: ChatFlow): ListaDoRoteiro | null {
  const nos = new Map<string, ChatNode>();
  for (const n of flow.nodes) {
    if (nos.has(n.id)) return null;
    nos.set(n.id, n);
  }
  const saidas = new Map<string, string>();
  for (const a of flow.edges) {
    const k = chave(a.from, a.out);
    if (saidas.has(k)) return null;
    saidas.set(k, a.to);
  }
  const ehParada = (id: string): boolean => {
    const n = nos.get(id);
    return n !== undefined && n.type === "fim" && n.result === "desqualificado";
  };

  const vistos = new Set<string>();
  const blocos: BlocoDaLista[] = [];
  let atual = flow.start;
  for (;;) {
    const n = nos.get(atual);
    if (!n || vistos.has(atual)) return null;
    if (n.type === "se" || n.type === "fim") break;
    vistos.add(atual);
    if (n.type === "pergunta") {
      const para: Record<string, string> = {};
      let proximo: string | null = null;
      for (const o of n.options) {
        const destino = saidas.get(chave(n.id, o.id));
        if (destino === undefined) return null;
        if (ehParada(destino)) para[o.id] = destino;
        else if (proximo === null) proximo = destino;
        else if (proximo !== destino) return null;
      }
      if (proximo === null) return null;
      blocos.push({ no: n, para });
      atual = proximo;
    } else {
      const proximo = saidas.get(chave(n.id, "next"));
      if (proximo === undefined) return null;
      blocos.push({ no: n, para: {} });
      atual = proximo;
    }
  }

  const regras: RegraDaLista[] = [];
  for (;;) {
    const n = nos.get(atual);
    if (!n || vistos.has(atual)) return null;
    if (n.type === "fim") break;
    if (n.type !== "se") return null;
    vistos.add(atual);
    const sim = saidas.get(chave(n.id, "sim"));
    const nao = saidas.get(chave(n.id, "nao"));
    if (sim === undefined || nao === undefined || nos.get(sim)?.type !== "fim") return null;
    regras.push({ no: n, sim });
    atual = nao;
  }

  const finais = flow.nodes.filter((n): n is NoFim => n.type === "fim");
  if (vistos.size + finais.length !== flow.nodes.length) return null;
  const lista: ListaDoRoteiro = { blocos, regras, senao: atual, finais };
  const geradas = arestasDaLista(lista);
  if (geradas.length !== flow.edges.length) return null;
  for (const a of geradas) if (saidas.get(chave(a.from, a.out)) !== a.to) return null;
  return lista;
}

// ---------------------------------------------------------------- ids

/**
 * Ids que um nó novo não pode usar: os dos nós e os que alguma regra cita. Assim uma pergunta apagada que a
 * regra ainda testa (`se-orfao`) nunca empresta o id para uma pergunta nova, que passaria a valer na regra.
 */
function idsDeNoEmUso(flow: ChatFlow): Set<string> {
  const usados = new Set(flow.nodes.map((n) => n.id));
  for (const t of testesDasRegras(flow)) usados.add(t.node);
  return usados;
}

/** O mesmo para opção: as da pergunta e as que alguma regra cita naquela pergunta. */
function idsDeOpcaoEmUso(flow: ChatFlow, pergunta: NoPergunta): Set<string> {
  const usados = new Set(pergunta.options.map((o) => o.id));
  for (const t of testesDasRegras(flow)) if (t.node === pergunta.id) for (const o of t.in) usados.add(o);
  return usados;
}

function testesDasRegras(flow: ChatFlow): Teste[] {
  const testes: Teste[] = [];
  for (const n of flow.nodes) if (n.type === "se") for (const g of n.when.all) testes.push(...g.any);
  return testes;
}

/** O primeiro `<prefixo><n>` (n ≥ 1) fora de `usados`. Determinístico e dentro de `^[a-z0-9_]{1,24}$`. */
export function idNovo(usados: ReadonlySet<string>, prefixo: string): string {
  for (let n = 1; ; n++) {
    const id = `${prefixo}${n}`;
    if (!usados.has(id)) return id;
  }
}

// ---------------------------------------------------------------- edições

/** Converte, muda uma cópia e gera de novo. `f` devolve `false` para recusar: volta o mesmo roteiro. */
function editar(flow: ChatFlow, f: (l: ListaDoRoteiro) => boolean | void): ChatFlow {
  const lista = paraLista(flow);
  if (!lista) return flow;
  const nova = copia(lista);
  return f(nova) === false ? flow : paraRoteiro(nova);
}

function indiceDoBloco(l: ListaDoRoteiro, id: string): number {
  return l.blocos.findIndex((b) => b.no.id === id);
}

function blocoNovo(flow: ChatFlow, tipo: TipoDeBloco, id: string): BlocoDaLista {
  const t = TEXTO_DO_BLOCO_NOVO;
  if (tipo === "mensagem") return { no: { id, type: "mensagem", text: t.mensagem }, para: {} };
  if (tipo === "campo") return { no: { id, type: "campo", field: "texto", text: t.campo, label: t.rotuloDoCampo }, para: {} };
  const pergunta: NoPergunta = { id, type: "pergunta", text: t.pergunta, label: t.rotuloDaPergunta, options: [] };
  for (let n = 1; n <= 2; n++) {
    pergunta.options.push({ id: idNovo(idsDeOpcaoEmUso(flow, pergunta), PREFIXO_DO_ID.opcao), text: t.opcao(n) });
  }
  return { no: pergunta, para: {} };
}

/**
 * Bloco novo depois do bloco `depoisDe` (`null` = no começo). Devolve o roteiro e o id do bloco novo, para a
 * tela abrir o cartão; `null` quando o roteiro não está em lista ou já tem `LIMITES.nos` blocos.
 */
export function inserirBloco(flow: ChatFlow, depoisDe: string | null, tipo: TipoDeBloco): { roteiro: ChatFlow; id: string } | null {
  const lista = paraLista(flow);
  if (!lista || flow.nodes.length >= LIMITES.nos) return null;
  const posicao = depoisDe === null ? 0 : indiceDoBloco(lista, depoisDe) + 1;
  if (depoisDe !== null && posicao === 0) return null;
  const id = idNovo(idsDeNoEmUso(flow), PREFIXO_DO_ID[tipo]);
  const nova = copia(lista);
  nova.blocos.splice(posicao, 0, blocoNovo(flow, tipo, id));
  return { roteiro: paraRoteiro(nova), id };
}

/**
 * Tira o bloco e liga quem vinha antes em quem vinha depois. Pergunta que uma regra testa também sai: a
 * regra fica órfã (`se-orfao`) e a tela oferece "Tirar a regra".
 */
export function removerBloco(flow: ChatFlow, id: string): ChatFlow {
  return editar(flow, (l) => {
    const i = indiceDoBloco(l, id);
    if (i < 0) return false;
    l.blocos.splice(i, 1);
  });
}

/** Troca o bloco de lugar com o vizinho de cima (`-1`) ou de baixo (`1`). Na ponta, nada muda. */
export function moverBloco(flow: ChatFlow, id: string, direcao: -1 | 1): ChatFlow {
  return editar(flow, (l) => {
    const i = indiceDoBloco(l, id);
    const j = i + direcao;
    if (i < 0 || j < 0 || j >= l.blocos.length) return false;
    [l.blocos[i], l.blocos[j]] = [l.blocos[j], l.blocos[i]];
  });
}

/**
 * Texto, rótulo, tipo de campo e "Pode pular". `label` só em pergunta e campo; `field` e `opcional` só em
 * campo. Campo `whatsapp` nunca dá para pular: virar `whatsapp` tira o `opcional`, e `opcional: true` num
 * campo `whatsapp` é ignorado. Desmarcar "Pode pular" tira a chave.
 */
export function editarBloco(flow: ChatFlow, id: string, m: MudancaDoBloco): ChatFlow {
  return editar(flow, (l) => {
    const b = l.blocos[indiceDoBloco(l, id)];
    if (!b) return false;
    const no = b.no;
    if (m.text !== undefined) no.text = m.text;
    if (m.label !== undefined && no.type !== "mensagem") no.label = m.label;
    if (no.type !== "campo") return;
    if (m.field !== undefined) no.field = m.field;
    if (no.field === "whatsapp") delete no.opcional;
    else if (m.opcional === true) no.opcional = true;
    else if (m.opcional === false) delete no.opcional;
  });
}

function perguntaDaLista(l: ListaDoRoteiro, id: string): (BlocoDaLista & { no: NoPergunta }) | null {
  const b = l.blocos[indiceDoBloco(l, id)];
  return b && b.no.type === "pergunta" ? (b as BlocoDaLista & { no: NoPergunta }) : null;
}

/** Opção nova no fim da pergunta, seguindo. Até `LIMITES.opcoes`. */
export function adicionarOpcao(flow: ChatFlow, perguntaId: string): ChatFlow {
  return editar(flow, (l) => {
    const b = perguntaDaLista(l, perguntaId);
    if (!b || b.no.options.length >= LIMITES.opcoes) return false;
    const id = idNovo(idsDeOpcaoEmUso(flow, b.no), PREFIXO_DO_ID.opcao);
    b.no.options.push({ id, text: TEXTO_DO_BLOCO_NOVO.opcao(b.no.options.length + 1) });
  });
}

/** Pode tirar a opção? Não se ela é a última que segue: a pergunta ficaria sem caminho para a frente. */
export function podeRemoverOpcao(b: BlocoDaLista, opcaoId: string): boolean {
  if (b.no.type !== "pergunta" || !b.no.options.some((o) => o.id === opcaoId)) return false;
  return destinoDaOpcao(b, opcaoId) !== null || quantasSeguem(b) > 1;
}

export function removerOpcao(flow: ChatFlow, perguntaId: string, opcaoId: string): ChatFlow {
  return editar(flow, (l) => {
    const b = perguntaDaLista(l, perguntaId);
    if (!b || !podeRemoverOpcao(b, opcaoId)) return false;
    b.no.options = b.no.options.filter((o) => o.id !== opcaoId);
    delete b.para[opcaoId];
  });
}

export function editarOpcao(flow: ChatFlow, perguntaId: string, opcaoId: string, texto: string): ChatFlow {
  return editar(flow, (l) => {
    const o = perguntaDaLista(l, perguntaId)?.no.options.find((x) => x.id === opcaoId);
    if (!o) return false;
    o.text = texto;
  });
}

/**
 * "Segue para a próxima" (`fim = null`) ou "Para aqui → <final>" (`fim` = id de um final desqualificado).
 * Recusa parar a última opção que segue.
 */
export function mudarDestino(flow: ChatFlow, perguntaId: string, opcaoId: string, fim: string | null): ChatFlow {
  return editar(flow, (l) => {
    const b = perguntaDaLista(l, perguntaId);
    if (!b || !b.no.options.some((o) => o.id === opcaoId)) return false;
    if (fim === null) {
      delete b.para[opcaoId];
      return;
    }
    if (!l.finais.some((f) => f.id === fim && f.result === "desqualificado")) return false;
    if (destinoDaOpcao(b, opcaoId) === null && quantasSeguem(b) <= 1) return false;
    b.para[opcaoId] = fim;
  });
}

/** Final novo, desqualificado (os qualificados são os da cauda). Até `LIMITES.fins`. */
export function novoFim(flow: ChatFlow): { roteiro: ChatFlow; id: string } | null {
  const lista = paraLista(flow);
  if (!lista || lista.finais.length >= LIMITES.fins || flow.nodes.length >= LIMITES.nos) return null;
  const id = idNovo(idsDeNoEmUso(flow), PREFIXO_DO_ID.fim);
  const nova = copia(lista);
  nova.finais.push({ id, type: "fim", result: "desqualificado", name: TEXTO_DO_BLOCO_NOVO.fim, text: TEXTO_DO_BLOCO_NOVO.textoDoFim });
  return { roteiro: paraRoteiro(nova), id };
}

/**
 * Nome, texto, etiqueta, código e botão de saída. Etiqueta e código só no qualificado; botão só no
 * desqualificado. Etiqueta ou código vazio tira a chave; `exit: null` tira o botão. O resultado não muda
 * aqui: na lista, qualificado é quem termina a fila e desqualificado é onde uma opção para.
 */
export function editarFim(flow: ChatFlow, id: string, m: MudancaDoFim): ChatFlow {
  return editar(flow, (l) => {
    const f = l.finais.find((x) => x.id === id);
    if (!f) return false;
    if (m.name !== undefined) f.name = m.name;
    if (m.text !== undefined) f.text = m.text;
    if (f.result === "qualificado") {
      if (m.tag !== undefined) {
        if (m.tag) f.tag = m.tag;
        else delete f.tag;
      }
      if (m.code !== undefined) {
        if (m.code) f.code = m.code;
        else delete f.code;
      }
    } else if (m.exit !== undefined) {
      if (m.exit) f.exit = { label: m.exit.label, url: m.exit.url };
      else delete f.exit;
    }
  });
}

/** O final está em uso: uma opção para nele, uma regra leva a ele, ou a fila termina nele. */
export function fimEmUso(l: ListaDoRoteiro, id: string): boolean {
  if (l.senao === id || l.regras.some((r) => r.sim === id)) return true;
  return l.blocos.some((b) => Object.keys(b.para).some((o) => b.para[o] === id));
}

/** Tira um final que nada usa. Em uso, nada muda (a tela não mostra o botão). */
export function removerFim(flow: ChatFlow, id: string): ChatFlow {
  return editar(flow, (l) => {
    if (fimEmUso(l, id) || !l.finais.some((f) => f.id === id)) return false;
    l.finais = l.finais.filter((f) => f.id !== id);
  });
}

/**
 * "Tirar a regra": a fila passa a terminar direto no primeiro final qualificado da cauda (o `sim` da
 * primeira regra, no modelo de atacado). Os outros finais ficam, sem uso, e a loja pode apagar.
 */
export function tirarRegra(flow: ChatFlow): ChatFlow {
  return editar(flow, (l) => {
    if (l.regras.length === 0) return false;
    const candidatos = [...l.regras.map((r) => r.sim), l.senao];
    const qualificado = candidatos.find((id) => l.finais.some((f) => f.id === id && f.result === "qualificado"));
    l.senao = qualificado ?? l.senao;
    l.regras = [];
  });
}

// ---------------------------------------------------------------- textos da tela

/** Título do cartão: "Mensagem", "Campo · WhatsApp", "Pergunta". */
export function rotuloDoBloco(no: BlocoDaLista["no"]): string {
  if (no.type === "mensagem") return "Mensagem";
  if (no.type === "campo") return `Campo · ${ROTULO_DO_CAMPO[no.field]}`;
  return "Pergunta";
}

const plural = (n: number, um: string, varios: string): string => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

/**
 * Linha de baixo do cartão fechado. Pergunta: "5 opções · 4 seguem · 1 para aqui" ou "4 opções · todas
 * seguem". Campo: "guarda em Nome" (+ " · dá para pular"); WhatsApp depois de toda resposta que para: "só
 * para quem passou". Mensagem: "só texto".
 */
export function resumoDoBloco(l: ListaDoRoteiro, id: string): string {
  const i = indiceDoBloco(l, id);
  const b = l.blocos[i];
  if (!b) return "";
  const no = b.no;
  if (no.type === "mensagem") return "só texto";
  if (no.type === "pergunta") {
    const total = no.options.length;
    const seguem = quantasSeguem(b);
    const opcoes = plural(total, "opção", "opções");
    if (total > 0 && seguem === total) return total === 1 ? `${opcoes} · segue` : `${opcoes} · todas seguem`;
    return `${opcoes} · ${plural(seguem, "segue", "seguem")} · ${total - seguem} para aqui`;
  }
  if (no.field === "whatsapp") {
    const ultimaQuePara = l.blocos.reduce((u, x, k) => (Object.keys(x.para).length > 0 ? k : u), -1);
    if (i > ultimaQuePara) return "só para quem passou";
  }
  const guarda = `guarda em ${no.label || ROTULO_DO_CAMPO[no.field]}`;
  return no.opcional ? `${guarda} · dá para pular` : guarda;
}

export type ResumoDaLista = {
  perguntas: number;
  /** Os campos na ordem da fila. */
  campos: TipoDeCampo[];
  /** Opções que param a conversa. */
  param: number;
  qualificados: number;
  desqualificados: number;
};

/** O quadro "Resumo do roteiro". */
export function resumoDaLista(l: ListaDoRoteiro): ResumoDaLista {
  let perguntas = 0;
  let param = 0;
  const campos: TipoDeCampo[] = [];
  for (const b of l.blocos) {
    if (b.no.type === "pergunta") perguntas++;
    if (b.no.type === "campo") campos.push(b.no.field);
    param += Object.keys(b.para).length;
  }
  const qualificados = l.finais.filter((f) => f.result === "qualificado").length;
  return { perguntas, campos, param, qualificados, desqualificados: l.finais.length - qualificados };
}

function textoDoTeste(t: Teste, perguntas: Map<string, NoPergunta>): string {
  const p = perguntas.get(t.node);
  if (!p) return "uma pergunta que não existe mais";
  const opcoes = t.in.map((id) => p.options.find((o) => o.id === id)?.text ?? "uma opção que não existe mais");
  return `“${p.label || p.text}” = ${opcoes.join(" ou ")}`;
}

function alvoDoFim(f: NoFim | undefined): string {
  if (!f) return "termina num final que não existe mais";
  return f.tag ? `etiqueta ${f.tag}` : `termina em “${f.name}”`;
}

/**
 * A cauda em português, só de leitura: "Etiqueta quente quando “Quando” = Essa semana e (“Primeiro pedido”
 * = De R$ 1.000 a R$ 2.000 ou Mais de R$ 2.000 ou “Pra quê” = Tenho loja física). Nos outros casos, morna."
 * `null` sem regra. Editar a regra é da fase 2.
 */
export function textoDasRegras(l: ListaDoRoteiro): string | null {
  if (l.regras.length === 0) return null;
  const perguntas = new Map<string, NoPergunta>();
  for (const b of l.blocos) if (b.no.type === "pergunta") perguntas.set(b.no.id, b.no);
  const fim = (id: string) => l.finais.find((f) => f.id === id);
  const frases = l.regras.map((r, i) => {
    const grupos = r.no.when.all.map((g) => {
      const testes = g.any.map((t) => textoDoTeste(t, perguntas));
      return testes.length > 1 && r.no.when.all.length > 1 ? `(${testes.join(" ou ")})` : testes.join(" ou ");
    });
    const alvo = alvoDoFim(fim(r.sim));
    const quando = grupos.length > 0 ? ` quando ${grupos.join(" e ")}` : " sempre";
    return `${i === 0 ? alvo.charAt(0).toUpperCase() + alvo.slice(1) : `Senão, ${alvo}`}${quando}.`;
  });
  const outro = fim(l.senao);
  frases.push(`Nos outros casos, ${outro?.tag ?? alvoDoFim(outro)}.`);
  return frases.join(" ");
}

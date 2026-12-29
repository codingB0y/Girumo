/**
 * A montagem de "Quem é essa pessoa?" e "Para chamar hoje": do que as stores leram para o que a tela recebe. Sem banco e
 * sem relógio próprio. Todo texto que veio do site, do Bling ou de quem vende passa por `semContato`.
 */
import { dayBROf } from "@/lib/date-br";
import { mancheteDaVisita } from "@/lib/painel/origem-da-venda";
import type { Conversa, Navegador, Prova, Toque, VendaLida, VersaoDoFluxo, VisitaLida } from "@/lib/stores/jornada-quem";
import type { MarcaDoLink, VisitaDoVisitante } from "@/lib/stores/jornada-origem";

import { notaDoCliente, type VisitaDaNota } from "./nota";
import { daVisita } from "./origem";
import type { FichaDaPessoa } from "./pessoas";
import type { CartaoDaPessoa, LinhaDeHoje } from "./quem";
import { contatoPara } from "./quem-ve-contato";
import { semContato } from "./sem-contato";

const TETO_DA_LISTA = 50;
const PRODUTOS_NO_CARTAO = 10;
const RESPOSTAS_NO_CARTAO = 12;
const COMPRAS_NO_CARTAO = 10;
const ITENS_DA_COMPRA = 10;
export const AVISO_DO_APARELHO =
  "Este aparelho é usado por mais de uma pessoa. Para ver as compras, busque pelo telefone.";

/**
 * `journey_forget` troca a chave do navegador por hexadecimal (`gen_random_uuid`) e deixa as visitas lá, sem pessoa. Elas
 * são de quem pediu para sumir: nem a lista nem a busca por código as mostram. Chave de verdade usa o alfabeto de
 * Crockford inteiro (`lib/jornada/codigo.ts`); sair só com hexadecimais nos 26 dígitos é uma chance em 67 milhões.
 */
const CHAVE_ESQUECIDA = /^[0-9a-f]{26}$/;
export const navegadorEsquecido = (chave: string): boolean => CHAVE_ESQUECIDA.test(chave);

/** Navegadores com prova de duas ou mais pessoas, e quem são. */
export function aparelhosDivididos(
  provas: readonly Prova[], navegadores: readonly Pick<Navegador, "id" | "person_id">[],
): Map<string, Set<string>> {
  const pessoas = new Map<string, Set<string>>();
  const donos = navegadores.flatMap((n) => (n.person_id ? [{ visitor_id: n.id, person_id: n.person_id }] : []));
  for (const p of [...provas, ...donos]) pessoas.set(p.visitor_id, (pessoas.get(p.visitor_id) ?? new Set()).add(p.person_id));
  return new Map([...pessoas].filter(([, quem]) => quem.size > 1));
}

/** A venda do Bling não tem hora de verdade (o 12:00 somos nós que pomos): vale pelo dia inteiro de São Paulo. */
const instanteDaCompra = (em: string, doBling: boolean): string => (doBling ? `${dayBROf(em)}T23:59:59.999-03:00` : em);

/** Cadastro de antes de a pessoa existir é de antes de um `journey_forget`: o telefone pode voltar, as respostas não. */
const FOLGA_DO_CADASTRO_MS = 3_600_000;
export const corteDoCadastro = (datas: readonly string[]): number =>
  datas.reduce((menor, d) => Math.min(menor, Date.parse(d) || Infinity), Infinity) - FOLGA_DO_CADASTRO_MS;

/** De quem é o telefone de um cadastro com quiz, sem contar o de antes de a pessoa existir. */
export function quemRespondeuOQuiz(
  telefones: readonly { person_id: string; value: string }[], cadastros: readonly { phone_key: string; created_at: string }[],
  sinais: readonly { pessoa: string; em: string }[],
): Set<string> {
  const datas = new Map<string, string[]>();
  for (const s of sinais) {
    const dela = datas.get(s.pessoa);
    if (dela) dela.push(s.em);
    else datas.set(s.pessoa, [s.em]);
  }
  return new Set(telefones.flatMap((t) => {
    const corte = corteDoCadastro(datas.get(t.person_id) ?? []);
    return cadastros.some((c) => c.phone_key === t.value && Date.parse(c.created_at) >= corte) ? [t.person_id] : [];
  }));
}

const distintos = (itens: string[], teto: number) => [...new Set(itens)].slice(0, teto);

type VisitaCrua = VisitaDoVisitante & VisitaDaNota;

const crua = (v: VisitaLida): VisitaCrua => ({
  ...v,
  em: v.started_at, medida: v.origin !== "retroativo", conversa: v.surface === "whatsapp", produtos: v.products ?? [], fez: v.did ?? [],
  sacola: v.cart_at, pagamento: v.checkout_at,
});

/** `medidas` vem da mais nova para a mais velha. */
function doQueFoiVisto(medidas: readonly VisitaDoVisitante[]): Pick<CartaoDaPessoa, "ultima" | "antes" | "olhou" | "fez"> {
  const visitas = medidas.map(daVisita);
  const [ultima, antes] = visitas;
  return {
    ultima: ultima ?? null,
    antes: antes ? { quando: antes.quando, canal: antes.canal, tipo: antes.tipo, deGrupo: antes.deGrupo } : null,
    olhou: distintos(visitas.flatMap((v) => v.produtos.filter((p): p is string => Boolean(p))), PRODUTOS_NO_CARTAO),
    fez: [...new Set(visitas.flatMap((v) => v.acoes))],
  };
}

/** Aparelho dividido: só o que não é de ninguém, sem nome, compra, resposta nem ficha. */
export function cartaoDoAparelho(anonimas: readonly VisitaLida[], agora: Date): CartaoDaPessoa {
  const medidas = anonimas.map(crua).filter((v) => v.medida);
  const { nota, motivos, texto } = notaDoCliente({ agora, visitas: medidas, compras: [], respondeuQuiz: false });
  return {
    nome: null, telefone: null, ficha: null, nota: { nota, motivos, texto }, ...doQueFoiVisto(medidas),
    respostas: [], compras: [], aviso: AVISO_DO_APARELHO,
  };
}

export function cartaoDaFicha(
  { ficha, marcas, respondeuQuiz, respostas, agora, ve }:
  { ficha: FichaDaPessoa; marcas: ReadonlyMap<string, MarcaDoLink>; respondeuQuiz: boolean; respostas: string[]; agora: Date; ve: boolean },
): CartaoDaPessoa {
  const medidas = ficha.visitas.filter((v) => v.medida);
  const pagas = ficha.pedidos.filter((p) => p.situacao === "paga").sort((a, b) => Date.parse(b.em) - Date.parse(a.em));
  const { nota, motivos, texto } = notaDoCliente({
    agora, respondeuQuiz, compras: pagas.map((p) => instanteDaCompra(p.em, p.origem === "bling")),
    visitas: medidas.map((v) => ({
      em: v.em, medida: v.medida, conversa: v.superficie === "whatsapp", produtos: v.produtos, fez: v.fez, sacola: v.sacola, pagamento: v.pagamento,
    })),
  });
  const { nome, telefone } = contatoPara({ nome: semContato(ficha.nome), telefone: ficha.telefone }, ve);
  return {
    nome, telefone,
    ficha: ve && !ficha.anonima ? ficha.id : null,
    nota: { nota, motivos, texto },
    // `entrada` já é host + caminho.
    ...doQueFoiVisto(medidas.map((v) => ({
      started_at: v.em, kind: v.tipo, channel: v.canal, ad: v.anuncio, landing_host: v.entrada, landing_path: "",
      products: v.produtos, did: v.fez, ...marcas.get(v.id),
    }))),
    respostas,
    compras: pagas.slice(0, COMPRAS_NO_CARTAO).map((p) => ({
      em: p.em,
      itens: (p.itens ?? []).flatMap((i) => (i.nome ? [semContato(i.nome)] : [])).slice(0, ITENS_DA_COMPRA),
    })),
    aviso: null,
  };
}

type No = { id?: unknown; type?: unknown; text?: unknown; label?: unknown; options?: unknown };
const frase = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** "<pergunta>: <opção>", só de opção que existe na versão que a pessoa respondeu. Nada é interpretado. */
export function respostasDasConversas(conversas: readonly Conversa[], versoes: readonly VersaoDoFluxo[]): string[] {
  const fluxos = new Map(versoes.map((v) => [`${v.flow_id}:${v.version}`, v.flow as { nodes?: unknown } | null]));
  const respostas = conversas.flatMap((c) => {
    const nos = fluxos.get(`${c.flow_id}:${c.flow_version}`)?.nodes;
    return (Array.isArray(nos) ? (nos as No[]) : []).flatMap((no) => {
      if (no?.type !== "pergunta" || typeof no.id !== "string" || !Array.isArray(no.options)) return [];
      const escolha = c.answers?.[no.id];
      const opcao = (no.options as { id?: unknown; text?: unknown }[]).find((o) => o?.id === escolha);
      const pergunta = frase(no.label) || frase(no.text);
      const resposta = frase(opcao?.text);
      return pergunta && resposta ? [`${semContato(pergunta)}: ${semContato(resposta)}`] : [];
    });
  });
  return distintos(respostas, RESPOSTAS_NO_CARTAO);
}

export const juntarRespostas = (doQuiz: readonly string[], doChat: readonly string[]): string[] =>
  distintos([...doQuiz.map((r) => semContato(r)), ...doChat], RESPOSTAS_NO_CARTAO);

// --- Para chamar hoje ----------------------------------------------------------------------------

/** Quem tocou: uma pessoa, ou um navegador sem pessoa (como em `journey_person`). */
export type Grupo = {
  pessoa: string | null;
  navegador: string;
  /** Aparelho de mais de uma pessoa: a linha é dele, sem nada de ninguém. */
  dividido: boolean;
  /** O código do navegador do toque mais novo; vazio se só tocou em navegador de chave trocada. */
  codigo: string;
  primeiro: string;
  ultimo: string;
};

const chaveDoGrupo = (v: { person_id: string | null; visitor_id: string }) => v.person_id ?? v.visitor_id;

export function agruparToques(
  toques: readonly Toque[], navegadores: readonly Navegador[], divididos: ReadonlyMap<string, Set<string>> = new Map(),
): Map<string, Grupo> {
  const porId = new Map(navegadores.map((n) => [n.id, n]));
  const grupos = new Map<string, Grupo>();
  // Do mais antigo para o mais novo: o último que passa fica com o código e o `ultimo`.
  for (const t of [...toques].sort((a, b) => Date.parse(a.whatsapp_at) - Date.parse(b.whatsapp_at))) {
    const n = porId.get(t.visitor_id);
    if (!n) continue;
    const dividido = divididos.has(t.visitor_id);
    // Chave trocada: o toque sem pessoa é de quem foi esquecida; o de quem sobrou vale, menos o código.
    const esquecido = navegadorEsquecido(n.visitor_key);
    if (esquecido && (dividido || t.person_id === null)) continue;
    const pessoa = dividido ? null : t.person_id;
    const chave = pessoa ?? t.visitor_id;
    const antes = grupos.get(chave);
    grupos.set(chave, {
      pessoa, dividido, navegador: t.visitor_id, codigo: esquecido ? (antes?.codigo ?? "") : n.code,
      primeiro: antes?.primeiro ?? t.whatsapp_at, ultimo: t.whatsapp_at,
    });
  }
  return grupos;
}

/** Quem só tocou em navegador de chave trocada ganha o código de outro dele; sem outro, sai da lista. */
export function completarCodigos(grupos: Map<string, Grupo>, donos: readonly Navegador[]): void {
  for (const [chave, grupo] of grupos) {
    if (grupo.codigo) continue;
    const outro = donos.find((n) => n.person_id === grupo.pessoa && !navegadorEsquecido(n.visitor_key));
    if (outro) grupo.codigo = outro.code;
    else grupos.delete(chave);
  }
}

/** Como `journey_person`: com pedido da Girumo é paga; sem ele, só a paga fora do Bling em loja sem Bling ativo. */
function vendaPaga(v: VendaLida, blingAtivo: boolean): boolean {
  if (v.status === "cancelada") return false;
  if (v.order_id !== null) return true;
  return v.status === "paga" && v.bling_order_id === null && v.yampi_order_id !== null && !blingAtivo;
}

/**
 * As datas das vendas pagas de cada grupo. `donos` diz de qual pessoa é cada navegador. A linha de um aparelho dividido
 * junta as compras de qualquer um dele, só para sair da lista: não entram na nota.
 */
export function comprasDosGrupos(
  grupos: ReadonlyMap<string, Grupo>, vendas: readonly VendaLida[], donos: readonly Navegador[], blingAtivo: boolean,
  divididos: ReadonlyMap<string, Set<string>>,
): Map<string, string[]> {
  const dono = new Map(donos.flatMap((n) => (n.person_id ? [[n.id, n.person_id] as const] : [])));
  const compras = new Map<string, string[]>();
  for (const v of vendas) {
    if (!vendaPaga(v, blingAtivo)) continue;
    const chave = v.person_id ?? (v.visitor_id ? (dono.get(v.visitor_id) ?? v.visitor_id) : null);
    // O navegador entra também: venda ligada a alguém num navegador que na lista ainda é sem pessoa.
    const chaves = new Set([chave, v.visitor_id].filter((c): c is string => c !== null && grupos.get(c)?.dividido === false));
    for (const [navegador, pessoas] of divididos) {
      const delas = v.visitor_id === navegador || (v.person_id !== null && pessoas.has(v.person_id));
      if (delas && grupos.has(navegador)) chaves.add(navegador);
    }
    const em = instanteDaCompra(v.sold_at, v.bling_order_id !== null);
    for (const c of chaves) compras.set(c, [...(compras.get(c) ?? []), em]);
  }
  return compras;
}

export const comprouDesdeOToque = (grupo: Grupo, compras: readonly string[] | undefined): boolean =>
  (compras ?? []).some((em) => Date.parse(em) >= Date.parse(grupo.primeiro));

/** As mais quentes primeiro (pontos, depois o toque mais novo). `visitas` vem da mais nova para a mais velha. */
export function linhasDeHoje(
  { grupos, visitas, compras, comQuiz, agora, ve }: {
    grupos: ReadonlyMap<string, Grupo>; visitas: readonly VisitaLida[]; compras: ReadonlyMap<string, string[]>;
    comQuiz: ReadonlySet<string>; agora: Date; ve: boolean;
  },
): LinhaDeHoje[] {
  const historias = new Map<string, VisitaCrua[]>();
  for (const v of visitas) {
    const chave = chaveDoGrupo(v);
    const historia = historias.get(chave);
    if (historia) historia.push(crua(v));
    else historias.set(chave, [crua(v)]);
  }
  return [...grupos]
    .map(([chave, grupo]) => {
      const medidas = (historias.get(chave) ?? []).filter((v) => v.medida);
      const nota = notaDoCliente({
        agora, visitas: medidas, compras: grupo.dividido ? [] : (compras.get(chave) ?? []), respondeuQuiz: comQuiz.has(chave),
      });
      const semVisita = grupo.dividido ? "Aparelho de mais de uma pessoa" : "Sem visita medida";
      const daManchete = medidas.find((v) => v.kind !== null && v.kind !== "direto") ?? medidas[0];
      return {
        pontos: nota.pontos,
        linha: {
          codigo: grupo.codigo, quando: grupo.ultimo,
          origem: daManchete ? mancheteDaVisita(daVisita(daManchete)) : semVisita,
          nota: nota.nota, motivo: nota.texto, ficha: ve ? grupo.pessoa : null,
        },
      };
    })
    .sort((a, b) => b.pontos - a.pontos || Date.parse(b.linha.quando) - Date.parse(a.linha.quando))
    .slice(0, TETO_DA_LISTA)
    .map((x) => x.linha);
}

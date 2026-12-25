/**
 * Regras puras da tela de Clientes (Jornada T3): o que vai na URL, os textos da lista, da linha do tempo e do resumo.
 * Sem React e sem o relógio do navegador. Nomes, campanhas e produtos saem como texto: nunca viram HTML nem link.
 */
import { ROTULOS_DE_ORIGEM, frasesDasAcoes } from "@/lib/painel/origem-da-venda";
import { formatPhoneBR } from "@/lib/phone";
// Dinheiro de uma pessoa vai com centavos: é o valor do pedido dela, não um total grande.
import { contagem, custo as reais } from "@/lib/resultados/anuncios-tela";
import { periodoDoAtalho, type AtalhoDoPeriodo } from "@/lib/resultados/periodo-anuncios";
import { ORIGENS_DECLARADAS, type OrigemDeclarada } from "@/lib/vendas/tipos";

import { textoDaChave } from "./ajustes";
import { FUNIS_PRONTOS } from "./funis";
import {
  FILTROS, lerFicha, lerPaginaDePessoas, type BuscaDePessoas, type FichaDaPessoa, type FiltroDePessoas,
  type PessoaNaLista, type RespostaDaFicha, type RespostaDePessoas,
} from "./pessoas";
import { faixasDoFunil } from "./relatorio";
import { duracao, FILTROS_PADRAO, lerFiltros, NOME_DO_TIPO } from "./tela-funil";
import type { Certeza, ChaveDoFunil, TipoDaEntrada, ViaDaLigacao } from "./tipos";

// ── URL ────────────────────────────────────────────────────────────────────

/** A busca não mora aqui: nome e telefone são dado pessoal e não andam em URL. */
export type FiltrosDeClientes = {
  atalho: AtalhoDoPeriodo; funil: ChaveDoFunil; filtro: FiltroDePessoas; pessoa: string | null;
};

const CAMINHO = "/painel/resultados/clientes";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function lerFiltrosDeClientes(busca: { get(nome: string): string | null }): FiltrosDeClientes {
  const { atalho, funil } = lerFiltros(busca); // período e funil valem o mesmo que na aba Funil
  const pessoa = busca.get("pessoa");
  return {
    atalho,
    funil,
    filtro: FILTROS.find((f) => f === busca.get("filtro")) ?? "todos",
    pessoa: pessoa && UUID.test(pessoa) ? pessoa : null,
  };
}

export function enderecoDeClientes(f: FiltrosDeClientes): string {
  const busca = new URLSearchParams();
  if (f.atalho !== FILTROS_PADRAO.atalho) busca.set("periodo", f.atalho);
  if (f.funil !== FILTROS_PADRAO.funil) busca.set("funil", f.funil);
  if (f.filtro !== "todos") busca.set("filtro", f.filtro);
  if (f.pessoa) busca.set("pessoa", f.pessoa);
  const q = busca.toString();
  return q ? `${CAMINHO}?${q}` : CAMINHO;
}

/** Corpo de `POST /api/jornada/pessoas`. */
export function corpoDaLista(f: FiltrosDeClientes, agora: Date, q: string, depois: string | null): BuscaDePessoas {
  const { de, ate } = periodoDoAtalho(f.atalho, agora);
  return { de, ate, funil: f.funil, filtro: f.filtro, depois, q };
}

const parou = (indiceDaFaixa: number) => `parou_${indiceDaFaixa + 1}` as FiltroDePessoas;

export const FILTRO_DA_SACOLA: FiltroDePessoas = parou(
  FUNIS_PRONTOS.find((f) => f.chave === "loja")!.faixas.findIndex((f) => f.quando === "sacola"),
);

/** O link do cone: quem parou na faixa (contando de 0). */
export const enderecoDeQuemParou = (atalho: AtalhoDoPeriodo, funil: ChaveDoFunil, indiceDaFaixa: number): string =>
  enderecoDeClientes({ atalho, funil, filtro: parou(indiceDaFaixa), pessoa: null });

/** O link de "Marcar a origem". Sempre a loja toda: quem comprou sem visita medida não está em funil nenhum. */
export const enderecoDosSemOrigem = (atalho: AtalhoDoPeriodo): string =>
  enderecoDeClientes({ atalho, funil: "todos", filtro: "sem_origem", pessoa: null });

export type ChipDeClientes = { rotulo: string; ativo: boolean; muda: { filtro: FiltroDePessoas; funil: ChaveDoFunil } };

export function chipsDeClientes(f: Pick<FiltrosDeClientes, "funil" | "filtro">): ChipDeClientes[] {
  const emParou = f.filtro.startsWith("parou_");
  const naSacola = f.funil === "loja" && f.filtro === FILTRO_DA_SACOLA;
  // Saindo de um "parou", o funil que veio junto com ele também sai.
  const funil = emParou ? FILTROS_PADRAO.funil : f.funil;
  const chip = (rotulo: string, filtro: FiltroDePessoas): ChipDeClientes => ({
    rotulo, ativo: f.filtro === filtro, muda: { funil, filtro },
  });
  const chips = [
    chip("Todos", "todos"),
    chip("Sem origem", "sem_origem"),
    chip("Compraram", "comprou"),
    chip("Voltaram", "voltou"),
    { rotulo: "Pararam na sacola", ativo: naSacola, muda: { funil: "loja" as const, filtro: FILTRO_DA_SACOLA } },
  ];
  if (emParou && !naSacola) {
    const faixa = faixasDoFunil(f.funil).faixas[Number(f.filtro.slice("parou_".length)) - 1];
    if (faixa) chips.push({ rotulo: `Pararam em “${faixa.nome}”`, ativo: true, muda: { funil: f.funil, filtro: f.filtro } });
  }
  return chips;
}

// ── Lista ──────────────────────────────────────────────────────────────────

export function nomeDaPessoa(p: { nome: string | null; telefone: string | null; codigo: string | null }): string {
  return (
    p.nome?.trim() || formatPhoneBR(p.telefone) || (p.codigo ? `Visitante sem nome · ${p.codigo}` : "Visitante sem nome")
  );
}

type DeOndeVeio = { canal: string | null; campanha: string | null; tipo: TipoDaEntrada | null; anuncio?: string | null; palavra?: string | null };

/**
 * "Instagram · Natal · anúncio “X” · Pago", sem repetir "Direto". `null` quando não há nada a dizer. Com canal,
 * "Outras origens" não acrescenta nada.
 */
function textoDaOrigem(o: DeOndeVeio): string | null {
  const partes = [
    o.canal,
    o.campanha,
    o.anuncio ? `anúncio “${o.anuncio}”` : null,
    o.palavra ? `buscou “${o.palavra}”` : null,
    o.tipo && !(o.tipo === "indefinido" && o.canal) ? NOME_DO_TIPO[o.tipo] : null,
  ].filter((p): p is string => Boolean(p));
  return [...new Set(partes)].join(" · ") || null;
}

export type LinhaDaLista = { nome: string; origem: string; valor: string; situacao: string };

/** `funil` é o da tela: é dele o nome da faixa em `p.faixa`. */
export function linhaDaLista(p: PessoaNaLista, funil: ChaveDoFunil): LinhaDaLista {
  const faixa = p.faixa === null ? undefined : faixasDoFunil(funil).faixas[p.faixa - 1];
  return {
    nome: nomeDaPessoa(p),
    // `tipo` nulo: só entrou direto, ou não tem visita.
    origem: textoDaOrigem(p) ?? (p.visitas > 0 ? "Direto" : "Sem visita medida"),
    valor: p.vendido > 0 ? reais(p.vendido) : "—",
    situacao:
      p.vendido > 0 ? "Comprou"
        : p.pedidos > 0 ? "Pedido em aberto"
          : faixa ? `Parou em “${faixa.nome}”` : "Sem visita no período",
  };
}

// ── Respostas ──────────────────────────────────────────────────────────────

const passa = (ler: () => unknown): boolean => {
  try {
    return ler() !== null;
  } catch {
    return false;
  }
};

export const ehRespostaDePessoas = (v: unknown): v is RespostaDePessoas => passa(() => lerPaginaDePessoas(v));

export const ehRespostaDaFicha = (v: unknown): v is RespostaDaFicha =>
  passa(() => lerFicha((v as { pessoa?: unknown } | null)?.pessoa));

/** A página seguinte pode repetir quem mudou de lugar entre um pedido e outro. */
export function juntarPessoas(antes: readonly PessoaNaLista[], novas: readonly PessoaNaLista[]): PessoaNaLista[] {
  const vistas = new Set(antes.map((p) => p.id));
  return [...antes, ...novas.filter((p) => !vistas.has(p.id))];
}

/** Do `content-disposition`. Só um nome simples de `.json`: nada de caminho. */
export const nomeDoArquivo = (disposicao: string | null): string =>
  disposicao?.match(/filename="([A-Za-z0-9][A-Za-z0-9._-]*\.json)"/)?.[1] ?? "dados-da-pessoa.json";

// ── Certeza ────────────────────────────────────────────────────────────────

/** As palavras da spec. */
export const PALAVRA_DA_CERTEZA: Record<Certeza, string> = {
  confirmada: "Confirmada", telefone: "Pelo telefone", declarada: "Contada pela cliente", nenhuma: "Sem origem",
};

const PELO_CONTATO = "pelo telefone ou e-mail";
const PORQUE: Record<ViaDaLigacao, string> = {
  codigo: "ligado pelo código da mensagem",
  conversa: "ligado pela conversa no WhatsApp",
  yampi: "ligado pelo código no link de pagamento da Yampi",
  instagram: "ligado pelo link único do Direct",
  cadastro: `${PELO_CONTATO} do cadastro`,
  chat: `${PELO_CONTATO} do chat`,
  formulario: `${PELO_CONTATO} do formulário`,
  bling: `${PELO_CONTATO} do pedido no Bling`,
  retroativo: `${PELO_CONTATO} de um registro antigo`,
};

export const porQueDaVia = (via: ViaDaLigacao | null): string | null => (via === null ? null : PORQUE[via]);

export function comoSabeQueEAMesma(ficha: FichaDaPessoa): { porQue: string; certeza: Certeza }[] {
  const vistas = new Map<string, Certeza>();
  for (const v of ficha.visitas) if (v.via !== null) vistas.set(PORQUE[v.via], v.certeza);
  return [...vistas].map(([porQue, certeza]) => ({ porQue, certeza }));
}

// ── Linha do tempo ─────────────────────────────────────────────────────────

export type EventoDaLinha = {
  chave: string;
  em: string;
  tipo: "visita" | "contato" | "pedido" | "pago"; // a cor
  titulo: string;
  linhas: string[];
  montado: boolean; // veio de um cadastro ou aviso, não de uma visita medida
  certeza: Certeza | null; // null: o momento não tem ligação para mostrar
  porQue: string | null;
  ligarAVenda: string | null; // `orders.id` do pedido sem origem, para `POST /api/vendas/[id]/origem`
};

type Visita = FichaDaPessoa["visitas"][number];
type Pedido = FichaDaPessoa["pedidos"][number];

const ENTRADA: Record<string, string> = {
  site: "Visitou o site",
  pagina: "Abriu uma página",
  bio: "Abriu o link da bio",
  link: "Tocou num link",
  chat: "Usou o chat do site",
  instagram: "Veio pelo Direct do Instagram",
  whatsapp: "Chegou pelo WhatsApp",
};

/** O que `frasesDasAcoes` (tela de Vendas) não diz. */
const OUTRAS_ACOES: Record<string, string> = {
  clique: "Tocou num botão",
  form_inicio: "Começou a preencher um formulário",
  conversa: "Conversou no WhatsApp",
};

/** O que já vira um momento próprio, com hora, não se repete dentro da visita. */
function acoesDaVisita(v: Visita): string[] {
  const fora = new Set<string>();
  if (v.sacola) fora.add("sacola");
  if (v.pagamento) fora.add("checkout");
  if (v.whatsapp) fora.add("whatsapp").add("conversa");
  // A visita é a própria conversa.
  if (v.superficie === "whatsapp") fora.add("conversa");
  if (v.fez.includes("form")) fora.add("form_inicio");
  return [...new Set(v.fez)]
    .filter((a) => !fora.has(a))
    .flatMap((a) => (OUTRAS_ACOES[a] ? [OUTRAS_ACOES[a]] : frasesDasAcoes([a])));
}

const semLigacao = { montado: false, certeza: null, porQue: null, ligarAVenda: null } as const;

function daVisita(v: Visita): EventoDaLinha[] {
  const ligacao = { certeza: v.via === null ? null : v.certeza, porQue: porQueDaVia(v.via) };
  const origem = textoDaOrigem(v);
  if (!v.medida) {
    return [{
      ...semLigacao, ...ligacao, chave: v.id, em: v.em, tipo: "contato", titulo: "Registro montado depois", montado: true,
      linhas: [
        "Criado a partir de um cadastro ou aviso. Não é uma visita medida no site.",
        ...(origem ? [`Origem informada: ${origem}`] : []),
      ],
    }];
  }
  const linhas = [
    origem ?? "Entrou direto",
    v.entrada ? `Entrou por ${v.entrada}` : null,
    v.paginas.length ? `Páginas: ${v.paginas.join(", ")}` : null,
    v.produtos.length ? `Produtos: ${v.produtos.join(", ")}` : null,
    ...acoesDaVisita(v),
  ].filter((l): l is string => l !== null);
  const momento = (nome: string, em: string | null, tipo: EventoDaLinha["tipo"], titulo: string): EventoDaLinha[] =>
    em ? [{ ...semLigacao, chave: `${v.id}:${nome}`, em, tipo, titulo, linhas: [] }] : [];
  return [
    { ...semLigacao, ...ligacao, chave: v.id, em: v.em, tipo: "visita", titulo: ENTRADA[v.superficie] ?? "Visitou", linhas },
    ...momento("contato", v.contato, "contato", "Deixou o contato"),
    // Tocar no botão não é conversar: só diz conversa quando houve.
    ...momento("whatsapp", v.whatsapp, "contato", v.fez.includes("conversa") ? "Conversou no WhatsApp" : "Tocou no WhatsApp"),
    ...momento("sacola", v.sacola, "pedido", "Pôs na sacola"),
    ...momento("pagamento", v.pagamento, "pedido", "Foi ao pagamento"),
  ];
}

const SITUACAO = { aberta: "Pedido em aberto", paga: "Pedido pago", cancelada: "Pedido cancelado" } as const;
const DE_ONDE_E = { bling: "pedido do Bling", yampi: "pedido da Yampi", manual: "lançado à mão" } as const;

/** De onde veio a venda, pelo crédito do último clique. `null` = sem origem. */
function origemDoPedido(p: Pedido): { texto: string; nota: string | null } | null {
  const c = p.ultimo;
  if (!c || c.via === "nenhuma") return null;
  if (c.via === "declarada") {
    const contada = ROTULOS_DE_ORIGEM[p.contada as OrigemDeclarada] ?? c.canal;
    return contada ? { texto: contada, nota: null } : null;
  }
  if (c.via === "grupo") return { texto: "entrou num grupo antes do pedido", nota: null };
  const texto = textoDaOrigem({ ...c, tipo: null }) ?? (c.tipo ? NOME_DO_TIPO[c.tipo] : null);
  const nota = c.via === "recompra" ? "origem da primeira compra" : c.via === "anuncio" ? "código do anúncio no pedido" : null;
  if (texto) return { texto, nota };
  return nota ? { texto: nota, nota: null } : null;
}

function doPedido(p: Pedido, visitas: readonly Visita[]): EventoDaLinha {
  const origem = origemDoPedido(p);
  const visita = p.ultimo?.via === "visita" ? visitas.find((v) => v.id === p.ultimo?.visitaId) : undefined;
  // Origem do navegador, sem saber de quem é: há origem, e nenhuma certeza sobre a pessoa.
  const semSaberQuem = origem !== null && p.ultimo?.certeza === "nenhuma";
  return {
    chave: p.id,
    em: p.em,
    tipo: p.situacao === "paga" ? "pago" : "pedido",
    titulo: SITUACAO[p.situacao],
    linhas: [
      [reais(p.valor), DE_ONDE_E[p.origem], p.primeira ? "primeira compra" : null].filter(Boolean).join(" · "),
      ...(p.itens ?? []).map((i) => `${i.quantidade === null ? "" : `${i.quantidade}× `}${i.nome ?? i.sku ?? "Item sem nome"}`),
      origem ? `Origem: ${origem.texto}${origem.nota ? ` (${origem.nota})` : ""}` : "Sem origem",
      ...(semSaberQuem ? ["Mesmo navegador, sem saber quem é."] : []),
    ],
    montado: false,
    certeza: semSaberQuem ? null : origem ? p.ultimo!.certeza : "nenhuma",
    porQue: semSaberQuem ? null : p.ultimo?.via === "anuncio" ? "ligado pelo código do anúncio no pedido" : porQueDaVia(visita?.via ?? null),
    ligarAVenda: !origem && p.situacao !== "cancelada" ? p.pedidoId : null,
  };
}

function textoDaResposta(c: FichaDaPessoa["conversas"][number]): string {
  if (c.resposta !== null) return `Primeira resposta em ${duracao(c.resposta)}`;
  return c.semResposta ? "Sem resposta em 24 horas" : "Ainda sem resposta";
}

/** Da mais antiga para a mais nova. */
export function linhaDoTempo(ficha: FichaDaPessoa): EventoDaLinha[] {
  const eventos: EventoDaLinha[] = [
    ...ficha.visitas.flatMap(daVisita),
    ...ficha.conversas.map((c, i): EventoDaLinha => ({
      ...semLigacao, chave: `conversa:${i}`, em: c.em, tipo: "contato", titulo: "Chamou no WhatsApp do atendimento",
      linhas: [`No ${textoDaChave(c.numero)} da loja`, textoDaResposta(c)],
    })),
    ...ficha.grupos.map((g, i): EventoDaLinha => ({
      ...semLigacao, chave: `grupo:${i}`, em: g.em, tipo: "contato", titulo: "Entrou no grupo", linhas: g.grupo ? [g.grupo] : [],
    })),
    ...ficha.pedidos.map((p) => doPedido(p, ficha.visitas)),
  ];
  return eventos.sort((a, b) => Date.parse(a.em) - Date.parse(b.em));
}

// ── Resumo ─────────────────────────────────────────────────────────────────

export type ResumoDaPessoa = {
  /** `contada`: foi a cliente que disse, numa venda sem visita medida antes. */
  conheceu: { valor: string; em: string | null; contada?: true };
  chegou: { valor: string; em: string | null };
  comprou: { valor: string; nota: string };
};

const NAO_SABEMOS = "Não sabemos";

export function resumoDaPessoa(ficha: FichaDaPessoa): ResumoDaPessoa {
  const maisAntiga = ficha.visitas
    .filter((v) => v.medida)
    .sort((a, b) => Date.parse(a.em) - Date.parse(b.em))[0];
  const contada = ficha.pedidos
    .filter((p) => ORIGENS_DECLARADAS.some((o) => o === p.contada))
    .sort((a, b) => Date.parse(a.em) - Date.parse(b.em))[0];
  const contouAntes = contada && (!maisAntiga || Date.parse(contada.em) < Date.parse(maisAntiga.em));
  const ultimoPedido = ficha.pedidos
    .filter((p) => p.situacao !== "cancelada")
    .sort((a, b) => Date.parse(b.em) - Date.parse(a.em))[0];
  const pagos = ficha.pedidos.filter((p) => p.situacao === "paga");
  const centavos = pagos.reduce((s, p) => s + Math.round(p.valor * 100), 0);
  return {
    conheceu: contouAntes
      ? { valor: ROTULOS_DE_ORIGEM[contada.contada as OrigemDeclarada], em: null, contada: true }
      : maisAntiga
        ? { valor: textoDaOrigem({ ...maisAntiga, anuncio: null, palavra: null, tipo: null }) ?? "Direto", em: maisAntiga.em }
        : { valor: NAO_SABEMOS, em: null },
    chegou: ultimoPedido
      ? { valor: origemDoPedido(ultimoPedido)?.texto ?? NAO_SABEMOS, em: ultimoPedido.em }
      : { valor: NAO_SABEMOS, em: null },
    comprou: pagos.length
      ? { valor: reais(centavos / 100), nota: contagem(pagos.length, "pedido pago", "pedidos pagos") }
      : { valor: "Ainda não", nota: "Nenhum pedido pago" },
  };
}

/** `journey_person` devolve só as 200 visitas e os 200 pedidos mais novos. */
const TETO_DA_FICHA = 200;

export const avisoDoTeto = (ficha: FichaDaPessoa): string | null =>
  ficha.visitas.length >= TETO_DA_FICHA || ficha.pedidos.length >= TETO_DA_FICHA
    ? `Esta pessoa tem um histórico grande: os totais aqui contam só as ${TETO_DA_FICHA} visitas e os ${TETO_DA_FICHA} pedidos mais novos.`
    : null;

// ── Esquecer e unir ────────────────────────────────────────────────────────

const REFINE = "Escreva mais do nome ou o telefone inteiro.";

/** Quem da busca dá para unir com `estaId`, e o que dizer. `proxima`: a rota tinha mais do que mandou. */
export function achadasParaUnir(
  vieram: readonly PessoaNaLista[],
  estaId: string,
  proxima: string | null,
): { pessoas: PessoaNaLista[]; texto: string } {
  const pessoas = vieram.filter((p) => !p.anonima && p.id !== estaId);
  if (pessoas.length > 0) {
    const texto = proxima
      ? `Mostrando as ${pessoas.length} primeiras. ${REFINE}`
      : contagem(pessoas.length, "pessoa encontrada", "pessoas encontradas");
    return { pessoas, texto };
  }
  if (vieram.length === 0) return { pessoas, texto: "Ninguém encontrado." };
  const motivos = [
    vieram.some((p) => p.id === estaId) ? "esta mesma pessoa" : null,
    vieram.some((p) => p.anonima && p.id !== estaId) ? "visitante sem nome, que não dá para unir" : null,
  ].filter(Boolean);
  return { pessoas, texto: `Só apareceu ${motivos.join(" ou ")}.${proxima ? ` ${REFINE}` : ""}` };
}

/** Confere com `journey_forget` (20261225040000_jornada_vendas_acertos.sql). */
export const AVISO_DE_ESQUECER = {
  apaga: [
    "A ligação na Girumo entre esta pessoa e as visitas e pedidos dela: a ficha some da lista.",
    "As chaves de telefone e de e-mail e os códigos de Instagram, Yampi, Bling e WhatsApp usados para reconhecer a pessoa.",
    "As conversas no WhatsApp do atendimento: as horas, o número da loja e o tempo de resposta.",
    "A cidade, o estado e os códigos de clique de anúncio guardados nas visitas.",
  ],
  naoApaga: [
    "As vendas continuam com o valor e a origem, e as visitas continuam nos números, sem dizer de quem foram.",
    "O pedido em Vendas e o contato no Bling, na Yampi, no grupo do WhatsApp e em Contatos continuam como estão.",
    "O cadastro que ela fez no site e a conversa no Chat do site continuam guardados, mas não entram mais no funil.",
  ],
} as const;

export const PALAVRA_DE_ESQUECER = "ESQUECER";
export const confirmouEsquecer = (digitado: string): boolean => digitado.trim().toUpperCase() === PALAVRA_DE_ESQUECER;

export const AVISO_DE_UNIR =
  "As duas viram uma só: visitas, pedidos e contatos ficam juntos nesta pessoa. Não dá para desfazer.";

/** Regras puras da tela Públicos (Jornada C5): a ordem, os textos e as contas. Sem React e sem relógio. */
import type { AjustesDaJornada } from "@/lib/jornada/ajustes";
import type { ResumoDasConversoes } from "@/lib/jornada/conversoes/painel";
import { FUNIS_PRONTOS } from "@/lib/jornada/funis";

import type { EnvioNaTela, PublicoNaTela } from "./painel";
import { BASES, PRONTOS, regra as esquemaDaRegra, type Regra } from "./regra";

export type Plataforma = "meta" | "google";
/** `meta` só vem depois do C4: sem a chave, a loja ainda não pode mandar a lista à Meta. */
export type PublicoDaTela = PublicoNaTela & { meta?: EnvioNaTela | null };

export const PLATAFORMA: Record<Plataforma, { nome: string; o: string }> = { meta: { nome: "Meta", o: "a Meta" }, google: { nome: "Google", o: "o Google" } };

export const NOME_DA_BASE: Record<Regra["base"], string> = {
  pagou: "Pagou",
  acima_de: "Fez um pedido a partir de um valor",
  contato_sem_compra: "Deixou contato e não comprou",
  sacola: "Largou a sacola",
  sumiu: "Comprou e sumiu",
  no_grupo: "Está no grupo",
  fora_do_perfil: "Fora do perfil",
  viu_produto: "Viu um produto",
  frete: "Calculou o frete",
};
export const NOME_DO_USO = { parecidas: "achar gente parecida", volta: "chamar de volta", fora: "tirar do anúncio" } as const;
export const FUNIS_DO_FILTRO = ["todos", "vip", "x1", "loja", "catalogo", "quiz", "bio"] as const;
export const nomeDoFunil = (chave: string): string =>
  chave === "todos" ? "Todos" : (FUNIS_PRONTOS.find((f) => f.chave === chave)?.nome ?? chave.replace(/^f_/, ""));

const numero = (n: number) => n.toLocaleString("pt-BR");
const diaDeSaoPaulo = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
export const dia = (iso: string): string => diaDeSaoPaulo.format(new Date(iso));

const periodo = (dias: number) => (dias === 1 ? "no último dia" : `nos últimos ${dias} dias`);

export function textoDaRegra(r: Regra): string {
  const base: Record<Regra["base"], string> = {
    pagou: `Pagou ${periodo(r.dias)}`,
    acima_de: `Pedido de R$ ${numero(r.valor ?? 0)} ou mais ${periodo(r.dias)}`,
    contato_sem_compra: `Deixou contato e não comprou ${periodo(r.dias)}`,
    sacola: `Largou a sacola ${periodo(r.dias)}`,
    sumiu: `Comprou há mais de ${r.dias} dias e não voltou`,
    no_grupo: "Quem está nos grupos hoje",
    fora_do_perfil: `Marcada como fora do perfil ${periodo(r.dias)}`,
    viu_produto: `Viu um produto ${periodo(r.dias)}`,
    frete: `Calculou o frete ${periodo(r.dias)}`,
  };
  const filtros = [
    r.produto && `produto “${r.produto}”`,
    r.funil && r.funil !== "todos" && `funil ${nomeDoFunil(r.funil)}`,
  ].filter(Boolean);
  return [base[r.base], ...filtros].join(" · ");
}

const VAZIA: Record<Regra["base"], string> = {
  pagou: "Ninguém pagou no período.",
  acima_de: "Nenhum pedido desse valor no período.",
  contato_sem_compra: "Ninguém deixou contato sem comprar no período.",
  sacola: "Ninguém largou a sacola no período.",
  sumiu: "Ninguém passou desse tempo sem comprar.",
  no_grupo: "Nenhum grupo administrado pela loja foi lido.",
  fora_do_perfil: "Ninguém foi marcado como fora do perfil.",
  viu_produto: "Ninguém viu o produto no período.",
  frete: "Ninguém calculou o frete no período.",
};
export const motivoDeVazia = (r: Regra): string => VAZIA[r.base];

const EXCLUSOES = ["no_grupo", "comprou_agora"];
const DAS_PRONTAS = PRONTOS.map((p) => p.chave);

function posto(p: PublicoDaTela): number {
  if (p.achadas === 0) return 1000;
  if (p.pronta === null) return 100;
  const exclusao = EXCLUSOES.indexOf(p.pronta);
  return exclusao >= 0 ? exclusao : 10 + DAS_PRONTAS.indexOf(p.pronta);
}

/** As exclusões primeiro, depois as prontas, as montadas e por último as vazias. "Fora do perfil" só com gente. */
export function ordenar(publicos: readonly PublicoDaTela[]): PublicoDaTela[] {
  return publicos.filter((p) => p.pronta !== "fora_do_perfil" || (p.achadas ?? 0) > 0).sort((a, b) => posto(a) - posto(b));
}

export function contagemDaLista(p: PublicoDaTela): string[] {
  if (p.achadas === null) return ["ainda não contada (sai na próxima hora)"];
  const linhas = [`${numero(p.achadas)} ${p.achadas === 1 ? "cumpre" : "cumprem"} a regra`];
  if (p.liberadas !== null) linhas.push(`${numero(p.liberadas)} ${p.liberadas === 1 ? "pode" : "podem"} ir`);
  if (p.google?.casadosAPartirDe != null) linhas.push(`o Google reconheceu pelo menos ${p.google.casadosAPartirDe}%`);
  if (p.contadaEm) linhas.push(`contada em ${dia(p.contadaEm)}`);
  return linhas;
}

type AvisoDaTela = Pick<AjustesDaJornada["aviso"], "ligado" | "vendaSemVisita" | "listaDeclaradaEm">;

/** Há quem cumpra a regra e ninguém possa ir: o motivo. `null` = não é o caso. */
export function ninguemPodeIr(p: PublicoDaTela, aviso: AvisoDaTela | null): string | null {
  if (p.liberadas !== 0 || !p.achadas) return null;
  if (aviso?.ligado && !aviso.vendaSemVisita) {
    return "Ninguém pode ir: com o aviso ligado e a venda de quem nunca abriu o site desligada, só entra quem tocou em Pode.";
  }
  if (aviso && !aviso.listaDeclaradaEm) return "Ninguém pode ir: falta a loja declarar que pode usar a lista em anúncios.";
  return "Ninguém pode ir: falta telefone ou e-mail, ou a permissão da pessoa.";
}

export function faixaDoConsentimento(aviso: Pick<AjustesDaJornada["aviso"], "ligado" | "respostas">): string {
  if (!aviso.ligado) {
    return "O aviso de cookies está desligado: entra nas listas quem a loja declarou que pode usar. Ligue o aviso para a pessoa escolher.";
  }
  const frase = "Só vai para a Meta e para o Google quem aceitou.";
  const r = aviso.respostas;
  const total = r ? r.pode + r.soMedir + r.semResposta : 0;
  return total ? `${frase} Dos visitantes dos últimos 30 dias, ${Math.round((r!.pode * 100) / total)}% tocaram em Pode.` : frase;
}

/** `null` = pode receber, ou não sabemos (o servidor confere ao ligar). Senão, o que falta. */
export function googlePronto(google: ResumoDasConversoes["google"] | null): string | null {
  if (!google) return null;
  if (google.conexao === "sem_conexao") return "falta conectar o Google Ads";
  if (google.conexao === "reautorizar") return "o Google precisa ser conectado de novo";
  return google.temConta ? null : "falta escolher a conta do Google Ads";
}
/** Onde a loja conecta o Google Ads e escolhe a conta. */
export const HREF_DO_GOOGLE_ADS = "/painel/chat-do-site";

const MINIMO = 100;

/** O que dizer de uma lista ligada numa plataforma. `null` = desligada. */
export function envioNaCelula(e: EnvioNaTela | null, liberadas: number | null, plataforma: Plataforma): string | null {
  if (!e?.ligado) return null;
  const { nome, o } = PLATAFORMA[plataforma];
  const reconheceu = e.casadosAPartirDe === null ? "" : `, reconheceu pelo menos ${e.casadosAPartirDe}%`;
  switch (e.situacao) {
    case "pequena":
      return `esperando crescer: faltam ${numero(Math.max(0, MINIMO - (liberadas ?? 0)))}`;
    case "enviando":
      return `mandada, ${o} ainda processa${reconheceu}`;
    case "pronta":
      return `${plataforma === "meta" ? "na" : "no"} ${nome}${reconheceu}`;
    case "erro":
      return e.erro ?? `não deu para mandar para ${o}`;
    default:
      return "vai na próxima rodada";
  }
}

export const soExcluir = (publicos: readonly PublicoDaTela[]): boolean => publicos.some((p) => p.google?.uso === "so_excluir" || p.meta?.uso === "so_excluir");

export type Recomendacao = { publico: PublicoDaTela; titulo: string; texto: string };
const RECOMENDADAS: Record<string, { titulo: string; frase: (n: string) => string }> = {
  no_grupo: { titulo: "Pare de pagar por quem já está no grupo", frase: (n) => `${n} já nos grupos da loja. Marque a lista como exclusão no anúncio.` },
  comprou_agora: { titulo: "Não pague por quem acabou de comprar", frase: (n) => `${n} nos últimos 30 dias. Marque a lista como exclusão no anúncio.` },
};

export function recomendacoes(publicos: readonly PublicoDaTela[]): Recomendacao[] {
  return ordenar(publicos).flatMap((p) => {
    const r = p.pronta ? RECOMENDADAS[p.pronta] : undefined;
    if (!r || !p.achadas || p.google?.ligado) return [];
    const quantas = `${numero(p.achadas)} ${p.achadas === 1 ? "pessoa" : "pessoas"}${p.pronta === "comprou_agora" ? (p.achadas === 1 ? " comprou" : " compraram") : ""}`;
    return [{ publico: p, titulo: r.titulo, texto: r.frase(quantas) }];
  });
}

// --- Montar um público ---------------------------------------------------------------------------

export type Formulario = { base: Regra["base"]; dias: string; valor: string; produto: string; funil: string };
export { BASES };
export const comProduto = (base: Regra["base"]): boolean => base === "viu_produto" || base === "sacola";

export function regraDoFormulario(f: Formulario): { regra: Regra } | { falta: string } {
  const noGrupo = f.base === "no_grupo";
  const dias = noGrupo ? 1 : Number(f.dias);
  if (!Number.isInteger(dias) || dias < 1 || dias > 365) return { falta: "O período vai de 1 a 365 dias." };
  // "1.250,50" → 1250.5
  const valor = Number(f.valor.trim().replace(/\./g, "").replace(",", "."));
  if (f.base === "acima_de" && !(valor > 0 && valor <= 10_000_000)) return { falta: "Diga o valor mínimo do pedido." };
  const produto = f.produto.trim();
  const lida = esquemaDaRegra.safeParse({
    base: f.base,
    dias,
    ...(f.base === "acima_de" ? { valor } : {}),
    ...(comProduto(f.base) && produto ? { produto } : {}),
    // Um filtro só: o produto, quando há, vale no lugar do funil.
    ...(!noGrupo && f.base !== "acima_de" && !(comProduto(f.base) && produto) && f.funil !== "todos" ? { funil: f.funil } : {}),
  });
  return lida.success ? { regra: lida.data } : { falta: "Confira os filtros do público." };
}

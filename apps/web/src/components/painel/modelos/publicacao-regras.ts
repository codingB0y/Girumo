/** O que a publicação decide na tela. Puro: sem React nem fetch. */
import type { Busca } from "./use-publicacao";
import type { ErroDoSite, RespostaDoEditor } from "@/lib/modelos/painel-api";
import { frasesDaPromessa, mesmaFoto, type Falta } from "@/lib/modelos/publicar";
import type { Conteudo } from "@/lib/modelos/tipos";
import type { FotoPublicada, PaginaDoEditor } from "@/lib/stores/site-paginas";

export function statusDaPagina(p: { versao: number | null; situacao: PaginaDoEditor["situacao"] }, mudou: boolean): string {
  if (p.versao === null) return "Rascunho";
  if (p.situacao === "pausada") return "Pausada";
  return mudou ? "No ar, com mudanças não publicadas" : "No ar";
}

export function temMudancas(
  publicada: FotoPublicada | null,
  conteudo: Conteudo,
  escondidas: readonly string[],
  versaoDoModelo: number,
): boolean {
  return publicada !== null && !mesmaFoto(publicada, { conteudo, escondidas, versaoDoModelo });
}

const INSTRUCOES: Record<Falta["motivo"], string> = {
  falta: "Preencha este campo.",
  poucos: "Faltam itens. Adicione mais.",
  invalido: "Confira este campo.",
  exemplo: "Troque a foto de exemplo por uma foto sua.",
  sem_descricao: "Escreva a descrição da foto.",
  promessa: "Confirme que é verdade antes de publicar.",
  sem_destino: "Escolha outro destino.",
};

/** No texto em blocos o campo acaba no número do bloco (`corpo.3`): o nome diz qual é. */
export function nomeDaFalta(f: Pick<Falta, "campo" | "nome">): string {
  const bloco = /\.(\d+)$/.exec(f.campo);
  return bloco ? `${f.nome}, bloco ${Number(bloco[1]) + 1}` : f.nome;
}

export const instrucaoDaFalta = (f: Falta): string => f.aviso ?? INSTRUCOES[f.motivo];

/** Só dá para publicar pela folha quando o que resta são promessas, todas marcadas. */
export const podePublicarDaFolha = (faltas: readonly Falta[], marcadas: ReadonlySet<string>): boolean =>
  faltas.every((f) => f.confirmar !== undefined && marcadas.has(f.confirmar));

export type GrupoDeFaltas = { id: "confirmar" | "fotos" | "preencher"; titulo: string; itens: Falta[] };

const grupoDaFalta = (f: Falta): GrupoDeFaltas["id"] =>
  f.confirmar !== undefined ? "confirmar" : f.motivo === "exemplo" ? "fotos" : "preencher";

/** Só os grupos que têm item. As confirmações vêm primeiro: resolvem ali mesmo. */
export function gruposDasFaltas(faltas: readonly Falta[]): GrupoDeFaltas[] {
  const grupos = [
    ["confirmar", "Confirme o que é verdade na sua loja"],
    ["fotos", "Fotos para trocar"],
    ["preencher", "Para preencher"],
  ] as const;
  return grupos.flatMap(([id, titulo]) => {
    const itens = faltas.filter((f) => grupoDaFalta(f) === id);
    return itens.length ? [{ id, titulo, itens }] : [];
  });
}

const contar = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

/** A frase do alto da folha: o que ainda falta, descontado o que já foi marcado. */
export function totalQueFalta(faltas: readonly Falta[], marcadas: ReadonlySet<string>): string {
  const restam = faltas.filter((f) => f.confirmar === undefined || !marcadas.has(f.confirmar));
  const quantos = (id: GrupoDeFaltas["id"]) => restam.filter((f) => grupoDaFalta(f) === id).length;
  const partes = [
    [quantos("fotos"), "foto", "fotos"],
    [quantos("confirmar"), "confirmação", "confirmações"],
    [quantos("preencher"), "campo", "campos"],
  ] as const;
  const ditas = partes.filter(([n]) => n > 0).map(([n, um, varios]) => contar(n, um, varios));
  if (!ditas.length) return "Tudo confirmado. Já dá para publicar.";
  const ultima = ditas.pop()!;
  return `${ditas.concat(ultima)[0].startsWith("1 ") ? "Falta" : "Faltam"} ${ditas.length ? `${ditas.join(", ")} e ` : ""}${ultima}.`;
}

/** `kits.1.produtos` é do item 2; numa lista dentro de outra, 2.1. */
function itemDaLista(campo: string): string {
  const posicoes = campo.split(".").filter((p) => /^\d+$/.test(p)).map((p) => Number(p) + 1);
  return posicoes.length ? `, item ${posicoes.join(".")}` : "";
}

/** Onde o campo está. A confirmação que vale para várias frases não é de um item só. */
export const ondeDaFalta = (f: Pick<Falta, "campo" | "frases">, parte: string): string =>
  // O último número é o do bloco do texto, que `nomeDaFalta` já diz.
  `em ${parte}${(f.frases?.length ?? 0) > 1 ? "" : itemDaLista(f.campo.replace(/\.\d+$/, ""))}`;

/** A marca `{…}` que só a página sabe preencher. */
export const temChaves = (frase: string): boolean => /\{[a-z0-9_]+\}/i.test(frase);

/** O que a pessoa leu ao marcar: o texto escrito no rascunho e as frases como a folha as mostra. */
export const assinaturaDaConfirmacao = (f: Falta, conteudo: Conteudo): string =>
  JSON.stringify([frasesDaPromessa(conteudo, f.confirmar ?? ""), f.frases ?? []]);

/** As confirmações marcadas antes e que ainda falam da mesma frase. */
export function confirmacoesQueValem(
  guardadas: ReadonlyMap<string, string>,
  faltas: readonly Falta[],
  conteudo: Conteudo,
): Set<string> {
  return new Set(faltas.flatMap((f) =>
    f.confirmar !== undefined && guardadas.get(f.confirmar) === assinaturaDaConfirmacao(f, conteudo) ? [f.confirmar] : []));
}

const DATA = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export type LinhaDaVersao = { versao: number; rotulo: string; atual: boolean; podeVoltar: boolean };

/** À versão atual só se volta quando há mudança por publicar: é o jeito de descartar o que mudou. */
export function linhasDasVersoes(
  versoes: readonly { versao: number; publicadaEm: string }[],
  atual: number | null,
  mudou: boolean,
): LinhaDaVersao[] {
  return versoes.map((v) => ({
    versao: v.versao,
    rotulo: `Versão ${v.versao} · ${DATA.format(new Date(v.publicadaEm))}`,
    atual: v.versao === atual,
    podeVoltar: v.versao !== atual || mudou,
  }));
}

const semEsquema = (url: string): string => url.replace(/^https?:\/\//, "");

/** O que vem antes do endereço da página, na ordem de `enderecoPublico`. A inicial não tem endereço no domínio de links. */
export function prefixoDoEndereco(
  o: { site: string; endereco: string | null; dominio: string | null; dominioDoSite: string | null; caminho: string },
): string {
  if (o.dominioDoSite) return o.dominioDoSite;
  return o.dominio && o.caminho !== "/" ? `${o.dominio}/s` : `${semEsquema(o.site)}/s/${o.endereco ?? "sua-loja"}`;
}

/** `site_pages.seo` depois do `PUT …/busca`: aparecer é a falta de `indexar`; só o `false` é escrito. */
export function buscaGravada(antes: Record<string, unknown>, { aparecer, ...textos }: Busca): Record<string, unknown> {
  const depois: Record<string, unknown> = { ...antes, ...textos, indexar: false };
  if (aparecer) delete depois.indexar;
  return depois;
}

export type RespostaLida =
  | { tipo: "ok"; corpo: { rev: number } }
  | { tipo: "conflito" }
  | { tipo: "recusa"; status: number; corpo: Partial<ErroDoSite> }
  /** Sem resposta, 5xx ou 2xx ilegível: pode ter gravado. */
  | { tipo: "sem_resposta" };

export function lerRespostaDaAcao(status: number | null, corpo: unknown): RespostaLida {
  const c = (typeof corpo === "object" && corpo !== null ? corpo : {}) as Partial<ErroDoSite> & { rev?: unknown };
  if (status === null || status >= 500) return { tipo: "sem_resposta" };
  if (status >= 200 && status < 300) {
    return typeof c.rev === "number" ? { tipo: "ok", corpo: c as { rev: number } } : { tipo: "sem_resposta" };
  }
  if (status === 409 && c.motivo === "rev") return { tipo: "conflito" };
  return { tipo: "recusa", status, corpo: c };
}

/** O que uma ação mudou na página, além do `rev`. */
export type Mudancas = {
  pagina?: Partial<Pick<PaginaDoEditor, "situacao" | "versao" | "caminho" | "busca" | "confirmadas">>;
  publicada?: FotoPublicada | null;
  endereco?: string | null;
};

export function aplicarNaPagina(r: RespostaDoEditor, rev: number, m: Mudancas): RespostaDoEditor {
  const caminho = m.pagina?.caminho;
  return {
    ...r,
    pagina: { ...r.pagina, ...m.pagina, rev },
    publicada: m.publicada === undefined ? r.publicada : m.publicada,
    endereco: m.endereco === undefined ? r.endereco : m.endereco,
    paginas: caminho ? r.paginas.map((p) => (p.caminho === r.pagina.caminho ? { ...p, caminho } : p)) : r.paginas,
  };
}

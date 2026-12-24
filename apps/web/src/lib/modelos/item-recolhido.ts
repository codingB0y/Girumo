/** A lista do editor com itens recolhidos: o que a linha fechada diz e qual item fica aberto. Puro. */
import type { CampoDaLista } from "./editor";
import type { Campo, ItemDeLista, ValorDeCampo } from "./tipos";

/** Item curto (até 3 campos) continua sempre aberto. */
export const recolhe = (campo: CampoDaLista): boolean => campo.item.length > 3;

const preenchido = (v: ValorDeCampo | undefined): v is string => typeof v === "string" && v.trim() !== "";

/** O texto principal do item: o do primeiro campo (ou o produto escolhido); sem ele, "resposta 2". */
export function tituloDoItem(campo: CampoDaLista, item: ItemDeLista, i: number, produtos: ReadonlyMap<string, string>): string {
  const [primeiro] = campo.item;
  const valor = primeiro && item[primeiro.id];
  if (primeiro?.tipo === "produtos") {
    const nomes = (Array.isArray(valor) ? (valor as string[]) : []).map((sku) => produtos.get(sku) ?? sku);
    if (nomes.length) return nomes.join(", ");
  } else {
    const texto = campo.item.find((c) => c.tipo === "texto");
    const v = texto && item[texto.id];
    if (preenchido(v)) return v;
  }
  return `${(primeiro?.nome ?? "item").toLowerCase()} ${i + 1}`;
}

function vazio(c: Campo, v: ValorDeCampo | undefined): boolean {
  if (c.tipo === "liga") return false;
  if (c.tipo === "lista") return (Array.isArray(v) ? v.length : 0) < c.min;
  if (c.tipo === "produtos") return (Array.isArray(v) ? v.length : 0) < c.min;
  if (Array.isArray(v)) return v.length === 0;
  return v === undefined || v === null || (typeof v === "string" && v.trim() === "");
}

/** Há campo obrigatório vazio neste item, também dentro das listas dele. */
export function faltaNoItem(campos: readonly Campo[], item: ItemDeLista): boolean {
  return campos.some((c) => {
    const v = item[c.id];
    if (!c.opcional && vazio(c, v)) return true;
    return c.tipo === "lista" && Array.isArray(v) && (v as ItemDeLista[]).some((i) => faltaNoItem(c.item, i));
  });
}

/** `caminho` = o item (`perguntas.1`): vale o erro dele e o de qualquer campo dentro. */
export function temErroNoItem(erros: ReadonlyMap<string, string>, caminho: string): boolean {
  return [...erros.keys()].some((k) => k === caminho || k.startsWith(`${caminho}.`));
}

/** A regra de pular do quiz vale: aponta para uma pergunta anterior e tem resposta escolhida. `i` é a posição do item. */
export function puladaPorRegra(item: ItemDeLista, i: number): boolean {
  const de = Number(item.pula_de);
  return de >= 1 && de <= i && Boolean(item.pula_r1 || item.pula_r2);
}

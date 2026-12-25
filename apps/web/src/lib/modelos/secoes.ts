/**
 * As partes de uma página para onde um link pode apontar (`{ tipo: "pagina", caminho, parte }`): o `id` que a parte tem
 * no HTML. Parte escondida ou que deixou de existir não é erro: o navegador abre a página no começo. Puro.
 */
import type { IdDoModelo } from "./tipos";

export const PARTE_RE = /^[a-z][a-z0-9-]{0,39}$/;

/** Outro nome de uma âncora: a parte "Perguntas" é `duvidas` na página. */
const OUTROS_NOMES: Readonly<Record<string, string>> = { perguntas: "duvidas" };

/** A âncora da parte; "" = o link abre a página no começo. */
export function ancoraDaParte(parte: unknown): string {
  if (typeof parte !== "string" || !PARTE_RE.test(parte)) return "";
  return Object.hasOwn(OUTROS_NOMES, parte) ? OUTROS_NOMES[parte]! : parte;
}

export const SECOES: Partial<Record<IdDoModelo, readonly { id: string; nome: string }[]>> = {
  inicio: [
    { id: "destaque", nome: "Os produtos" },
    { id: "videos", nome: "Vídeos" },
    { id: "clientes", nome: "Recados de clientes" },
    { id: "confere", nome: "Confiança no Pix" },
    { id: "atendimento", nome: "Atendimento" },
    { id: "loja", nome: "Onde fica" },
    { id: "duvidas", nome: "Perguntas" },
    { id: "blog", nome: "Do blog" },
  ],
  loja: [
    { id: "destaque", nome: "Prateleira principal" },
    { id: "p-1", nome: "Prateleira 1" },
    { id: "p-2", nome: "Prateleira 2" },
    { id: "p-3", nome: "Prateleira 3" },
    { id: "p-4", nome: "Prateleira 4" },
    { id: "loja", nome: "A loja" },
    { id: "duvidas", nome: "Perguntas" },
  ],
};

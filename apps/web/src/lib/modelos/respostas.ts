/**
 * O campo que aponta para uma resposta de um item anterior (`resposta: true`, o quiz). O caminho é
 * `lista.N.sublista.M.campo`: valem as respostas dos itens antes do N. O que se grava é a `chave` da resposta, que anda
 * com ela quando é movida; no select o valor é o caminho dela, porque nem toda resposta tem chave ainda.
 */
import { mudarCampo } from "./editor";
import type { Conteudo, ItemDeLista } from "./tipos";

export type RespostaAnterior = { caminho: string; chave: string; nome: string };

const itensDe = (v: unknown): ItemDeLista[] => (Array.isArray(v) ? (v as ItemDeLista[]) : []);

export function respostasAnteriores(conteudo: Conteudo, caminho: string): RespostaAnterior[] {
  const [lista, n, sublista] = caminho.split(".");
  return itensDe(conteudo[lista!])
    .slice(0, Number(n))
    .flatMap((item, i) =>
      itensDe(item[sublista!]).map((o, j) => ({
        caminho: `${lista}.${i}.${sublista}.${j}`,
        chave: typeof o.chave === "string" ? o.chave : "",
        nome: `Pergunta ${i + 1}: ${typeof o.rotulo === "string" && o.rotulo.trim() ? o.rotulo : `resposta ${j + 1}`}`,
      })));
}

const novaChave = (): string => Math.random().toString(36).slice(2, 10);

/** `valor` = o caminho de uma resposta anterior, ou "". Um valor que não é caminho (o que já estava) fica como está. */
export function apontarResposta(conteudo: Conteudo, caminho: string, valor: string, criar: () => string = novaChave): Conteudo {
  if (!valor) return mudarCampo(conteudo, caminho, "");
  const alvo = respostasAnteriores(conteudo, caminho).find((r) => r.caminho === valor);
  if (!alvo) return conteudo;
  const chave = alvo.chave || criar();
  return mudarCampo(mudarCampo(conteudo, `${alvo.caminho}.chave`, chave), caminho, chave);
}

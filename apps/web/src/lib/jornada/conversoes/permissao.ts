import type { DadosDaLinha } from "@/lib/stores/jornada-conversoes-dados";
import type { AvisoDaLoja } from "@/lib/stores/jornada-sites";

import { respostaDaPessoa, type PedidoDePermissao } from "./decidir";

/** O que `podeSair` pergunta, tirado do que a Jornada sabe da pessoa. Puro: a fila e quem ainda manda direto usam o mesmo. */
export function permissaoDe(
  d: Pick<DadosDaLinha, "navegadores" | "visitou" | "telefones" | "telefonesDeQuemRepete">, aviso: AvisoDaLoja, optouts: ReadonlySet<string>,
): Omit<PedidoDePermissao, "uso"> {
  return {
    aviso: aviso.modo === "aviso" ? "aviso" : "sem_aviso", resposta: respostaDaPessoa(d.navegadores, aviso.versao), visitou: d.visitou,
    semVisita: aviso.sem_visita === true, declarado: !!aviso.declarado_em, descadastrada: [...d.telefones, ...d.telefonesDeQuemRepete].some((t) => optouts.has(t)),
  };
}

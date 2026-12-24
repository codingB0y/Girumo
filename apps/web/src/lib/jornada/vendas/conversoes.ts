import "server-only";

import type { Plataforma } from "@/lib/jornada/conversoes/decidir";
import { conferirGoogle, esvaziarFila, selosDaLoja } from "@/lib/jornada/conversoes/enviar";
import { plataformasDe } from "@/lib/jornada/conversoes/na-hora";
import * as fila from "@/lib/stores/jornada-conversoes";

import type { Tarefa } from "./rodada";

/**
 * Tarefa `conversoes`: põe na fila o que falta, manda, confere o que o Google recusou e avisa a loja quando o código dela
 * não vale mais. Loja sem `conversions` custa uma leitura.
 *
 * `state` (a loja lê): `desde` = quando o envio começou em cada plataforma, e nada de antes sai (desligou, recomeça); `paradas` = plataforma → o selo do código
 * recusado e até quando não insistir. Selo diferente = a loja trocou o código: volta na hora.
 */

const DIA_MS = 24 * 3_600_000;
const COLHEITA = 200;
/** Com o mesmo código recusado, tenta de novo de vez em quando: a permissão pode ter voltado do lado da plataforma. */
const PARADA_MS = 6 * 3_600_000;

export const DEPS_DAS_CONVERSOES = {
  conversoes: fila.conversoesDaLoja,
  semBling: fila.lojaSemBling,
  colher: fila.colher,
  selos: (tenantId: string, c: Parameters<typeof selosDaLoja>[1]) => selosDaLoja(tenantId, c),
  esvaziar: (tenantId: string, p: Parameters<typeof esvaziarFila>[1]) => esvaziarFila(tenantId, p),
  conferir: (tenantId: string, acabou: () => boolean) => conferirGoogle(tenantId, acabou),
  avisar: fila.avisarCredencial,
  apagarAviso: fila.apagarAvisoDaCredencial,
};
export type DepsDasConversoes = typeof DEPS_DAS_CONVERSOES;

type Paradas = Partial<Record<Plataforma, { selo: string; ate: string }>>;
type Estado = { desde?: Partial<Record<Plataforma, string>>; paradas?: Paradas };

const AVISO: Record<Plataforma, string> = {
  meta: "A Meta recusou o código de acesso do pixel.",
  google: "O Google precisa ser conectado de novo.",
};

export function criarTarefaConversoes(deps: DepsDasConversoes = DEPS_DAS_CONVERSOES): Tarefa {
  return {
    fonte: "conversoes",
    prazoMs: 30_000,
    repartir: true,
    async rodar(c) {
      const conversoes = await deps.conversoes(c.tenantId);
      const estado = c.estado as Estado;
      if (!conversoes) {
        // Desligou: o aviso de código recusado não fica no sino, e religar começa de novo.
        for (const p of Object.keys(estado.paradas ?? {}) as Plataforma[]) await deps.apagarAviso(c.tenantId, p);
        if (Object.keys(estado).length > 0) await c.avancar(c.cursor, {});
        return { feitas: 0, aviso: null };
      }
      const plataformas = plataformasDe(conversoes);
      const desde = Object.fromEntries(plataformas.map((p) => [p, estado.desde?.[p] ?? c.agora.toISOString()])) as Record<Plataforma, string>;
      await c.avancar(c.cursor, { ...estado, desde });

      const semBling = await deps.semBling(c.tenantId);
      for (const p of plataformas) {
        const de = new Date(Math.max(Date.parse(desde[p]), c.agora.getTime() - 7 * DIA_MS));
        await deps.colher(c.tenantId, { desde: de, plataformas: [p], semBling, pessoaId: null, limite: COLHEITA });
      }

      const paradas: Paradas = { ...estado.paradas };
      // Só quem está parado precisa do selo de agora.
      const selos = Object.keys(paradas).length > 0 ? await deps.selos(c.tenantId, conversoes) : null;
      const abertas = plataformas.filter((p) => {
        const parada = paradas[p];
        return !parada || parada.selo !== selos?.[p] || Date.parse(parada.ate) <= c.agora.getTime();
      });
      const r = await deps.esvaziar(c.tenantId, { conversoes, plataformas: abertas, acabou: c.acabou });

      for (const p of ["meta", "google"] as const) {
        const parou = r.paradas[p];
        if (parou?.tipo === "credencial") {
          if (!paradas[p]) await deps.avisar(c.tenantId, p);
          paradas[p] = { selo: parou.selo, ate: new Date(c.agora.getTime() + PARADA_MS).toISOString() };
        } else if (paradas[p] && (r.usadas.has(p) || !plataformas.includes(p))) {
          await deps.apagarAviso(c.tenantId, p);
          delete paradas[p];
        }
      }
      await c.avancar(c.cursor, { desde, ...(Object.keys(paradas).length > 0 ? { paradas } : {}) });
      const conferido = c.acabou() ? null : await deps.conferir(c.tenantId, c.acabou);
      const textos = plataformas.filter((p) => paradas[p]).map((p) => AVISO[p]);
      if (conferido?.daConta || r.semDestino) textos.push("O Google ou a Meta recusou a conta escolhida para as conversões: confira a conta, os termos e a ação de conversão.");
      return { feitas: r.enviadas, aviso: textos.length > 0 ? textos.join(" ") : null };
    },
  };
}

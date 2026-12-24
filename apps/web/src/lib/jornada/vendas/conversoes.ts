import "server-only";

import { lerConversoes, type Conversoes } from "@/lib/jornada/conversoes/config";
import type { Plataforma } from "@/lib/jornada/conversoes/decidir";
import { conferirGoogle, esvaziarFila, selosDaLoja } from "@/lib/jornada/conversoes/enviar";
import { plataformasDe } from "@/lib/jornada/conversoes/na-hora";
import * as fila from "@/lib/stores/jornada-conversoes";

import type { Tarefa } from "./rodada";

/**
 * Tarefa `conversoes`: põe na fila o que falta, manda, confere o que o Google recusou e avisa a loja quando o código dela
 * não vale mais. Loja sem `conversions` custa duas leituras.
 *
 * Desligou com algo esperando: a fila termina o que é dela, porque o emissor antigo não manda o que já está aqui.
 *
 * `state` (a loja lê): `desde` = quando o envio começou em cada plataforma, e nada de antes sai (desligou, recomeça); `paradas` = plataforma → o selo do código
 * recusado e até quando não insistir. Selo diferente = a loja trocou o código: volta na hora. `ultima` = a última escolha
 * da loja, para terminar o que ficou.
 */

const DIA_MS = 24 * 3_600_000;
const COLHEITA = 200;
/** Com o mesmo código recusado, tenta de novo de vez em quando: a permissão pode ter voltado do lado da plataforma. */
const PARADA_MS = 6 * 3_600_000;

export const DEPS_DAS_CONVERSOES = {
  conversoes: fila.conversoesDaLoja,
  semBling: fila.lojaSemBling,
  resta: fila.restaNaFila,
  espelhar: fila.espelhar,
  colher: fila.colher,
  selos: (tenantId: string, c: Parameters<typeof selosDaLoja>[1]) => selosDaLoja(tenantId, c),
  esvaziar: (tenantId: string, p: Parameters<typeof esvaziarFila>[1]) => esvaziarFila(tenantId, p),
  conferir: (tenantId: string, acabou: () => boolean) => conferirGoogle(tenantId, acabou),
  avisar: fila.avisarCredencial,
  apagarAviso: fila.apagarAvisoDaCredencial,
};
export type DepsDasConversoes = typeof DEPS_DAS_CONVERSOES;

/** `outro`: o código recusado não é o do pixel escolhido, e sim o da campanha de um chat ou link. */
type Paradas = Partial<Record<Plataforma, { selo: string; ate: string; outro?: true }>>;
type Estado = { desde?: Partial<Record<Plataforma, string>>; paradas?: Paradas; ultima?: unknown; desligou?: string };
/** Quanto a loja que desligou ainda é acompanhada: o mesmo prazo de tudo o que está na fila. */
const ACOMPANHA_MS = 7 * DIA_MS;
/** O pixel escolhido continua enviando enquanto o do chat é recusado: o aviso só sai se a recusa não se repetir. */
const OUTRO_CALADO_MS = 15 * 60_000;
/** O Lead do chat e o do link levam a conta deles, e saem mesmo sem conta escolhida para as vendas. */
const TODAS: readonly Plataforma[] = ["meta", "google"];
/** Desligada antes da primeira rodada: na dúvida, a Yampi já avisou. */
const SEM_ESCOLHA: Conversoes = { yampi_ja_avisa: { meta: true, google: true }, meta_campaign_id: null, google: null };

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
        const resta = await deps.resta(c.tenantId);
        const desligou = estado.desligou ?? c.agora.toISOString();
        const segue = estado.ultima !== undefined && (resta || c.agora.getTime() - Date.parse(desligou) < ACOMPANHA_MS);
        const novo = segue ? { ultima: estado.ultima, desligou } : {};
        if (JSON.stringify(novo) !== JSON.stringify(estado)) await c.avancar(c.cursor, novo);
        if (!resta && !segue) return { feitas: 0, aviso: null };
        // Sem plataforma, nada novo entra: só liga cada linha à venda dela.
        await deps.colher(c.tenantId, { desde: c.agora, plataformas: [], semBling: false, pessoaId: null, limite: COLHEITA });
        const r = await deps.esvaziar(c.tenantId, { conversoes: lerConversoes(estado.ultima) ?? SEM_ESCOLHA, plataformas: TODAS, acabou: c.acabou, desligada: true });
        await deps.espelhar(c.tenantId);
        return { feitas: r.enviadas, aviso: null };
      }
      const plataformas = plataformasDe(conversoes);
      const desde = Object.fromEntries(plataformas.map((p) => [p, estado.desde?.[p] ?? c.agora.toISOString()])) as Record<Plataforma, string>;
      await c.avancar(c.cursor, { desde, ultima: conversoes, ...(estado.paradas ? { paradas: estado.paradas } : {}) });

      const semBling = await deps.semBling(c.tenantId);
      for (const p of plataformas) {
        const de = new Date(Math.max(Date.parse(desde[p]), c.agora.getTime() - 7 * DIA_MS));
        await deps.colher(c.tenantId, { desde: de, plataformas: [p], semBling, pessoaId: null, limite: COLHEITA });
      }

      const paradas: Paradas = { ...estado.paradas };
      // Só quem está parado precisa do selo de agora.
      let selos = Object.keys(paradas).length > 0 ? await deps.selos(c.tenantId, conversoes) : null;
      const abertas = TODAS.filter((p) => {
        const parada = paradas[p];
        return !parada || parada.selo !== selos?.[p] || Date.parse(parada.ate) <= c.agora.getTime();
      });
      const r = await deps.esvaziar(c.tenantId, { conversoes, plataformas: abertas, acabou: c.acabou });

      for (const p of ["meta", "google"] as const) {
        const parou = r.paradas[p];
        if (parou?.tipo === "credencial") {
          if (!paradas[p]) await deps.avisar(c.tenantId, p);
          selos ??= await deps.selos(c.tenantId, conversoes);
          paradas[p] = { selo: parou.selo, ate: new Date(c.agora.getTime() + PARADA_MS).toISOString(), ...(parou.selo === selos[p] ? {} : { outro: true as const }) };
        } else if (paradas[p] && r.usadas.has(p) && !(paradas[p].outro && c.agora.getTime() < Date.parse(paradas[p].ate) - PARADA_MS + OUTRO_CALADO_MS)) {
          await deps.apagarAviso(c.tenantId, p);
          delete paradas[p];
        }
      }
      await c.avancar(c.cursor, { desde, ultima: conversoes, ...(Object.keys(paradas).length > 0 ? { paradas } : {}) });
      await deps.espelhar(c.tenantId);
      const conferido = c.acabou() ? null : await deps.conferir(c.tenantId, c.acabou);
      const textos = TODAS.filter((p) => paradas[p]).map((p) => AVISO[p]);
      if (conferido?.daConta || r.semDestino) textos.push("O Google ou a Meta recusou a conta escolhida para as conversões: confira a conta, os termos e a ação de conversão.");
      return { feitas: r.enviadas, aviso: textos.length > 0 ? textos.join(" ") : null };
    },
  };
}

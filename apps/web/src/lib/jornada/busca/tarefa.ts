import "server-only";

import { dayBR } from "@/lib/date-br";
import { tokenDaBusca } from "@/lib/google/conta-de-servico";
import type { ContextoDaTarefa, ResultadoDaTarefa, Tarefa } from "@/lib/jornada/vendas/rodada";
import {
  apagarAvisoDaBusca, avisarPerdaDeAcesso, dominiosDaLoja, lerBusca, marcarBusca, salvarDia,
} from "@/lib/stores/jornada-busca";

import { consultar, ErroDaBusca, type TipoDeErroDaBusca } from "./api";
import { montarDia } from "./linhas";
import { diasDaBusca } from "./ritmo";

/**
 * Tarefa `busca_de_graca`: um dia por vez do Search Console da loja (`ritmo.ts`). Dia que falha não é gravado nem passa o
 * estado. Nada do Google (mensagem, busca, token) vai para log ou tela.
 */

const DIAS_POR_RODADA = 150;
const SAIU_DOS_SITES = "O endereço saiu da lista de sites da loja.";
const PERDEU_O_ACESSO = "A Girumo perdeu o acesso no Search Console. Adicione o e-mail de novo.";
const API_DESLIGADA = "A leitura da busca ainda não foi ligada pela Girumo.";
const NAO_LEU = "A última leitura não deu certo. A Girumo tenta de novo sozinha.";
const ESPERAR = "O Google pediu para esperar. A leitura tenta de novo sozinha.";
const TEXTO_DO_ERRO: Record<Extract<TipoDeErroDaBusca, "transitorio" | "outro">, string> = {
  transitorio: "O Google não respondeu. A leitura tenta de novo sozinha.",
  outro: "O Google devolveu uma resposta que não deu para ler.",
};

/** O formato que `motivoSemDado` deixa passar para a tela. */
const semCodigo = () => new Error("busca_de_graca: sem código");

export const DEPS = {
  lerBusca,
  dominiosDaLoja,
  token: () => tokenDaBusca(),
  consultar: (token: string, propriedade: string, dia: string, dimensoes: readonly ("page" | "query")[]) =>
    consultar(token, propriedade, dia, dimensoes),
  salvarDia,
  marcarBusca,
  avisarPerdaDeAcesso,
  apagarAvisoDaBusca,
};
export type DepsDaBusca = typeof DEPS;

async function rodar(deps: DepsDaBusca, c: ContextoDaTarefa): Promise<ResultadoDaTarefa> {
  const { tenantId } = c;
  const busca = await deps.lerBusca(tenantId);
  if (!busca) return { feitas: 0, aviso: null };
  const { propriedade, host } = busca;
  const marcar = (m: Parameters<DepsDaBusca["marcarBusca"]>[2]) => deps.marcarBusca(tenantId, propriedade, m);

  const dominios = await deps.dominiosDaLoja(tenantId);
  if (!dominios.some((d) => d.toLowerCase().replace(/^www\./, "") === host)) {
    await marcar({ status: "erro", erro: SAIU_DOS_SITES });
    return { feitas: 0, aviso: SAIU_DOS_SITES };
  }
  const token = await deps.token();
  if (!token) {
    await marcar({ status: "erro", erro: NAO_LEU });
    throw semCodigo();
  }

  let feitas = 0;
  let leu = false;
  try {
    for (const { dia, depois } of diasDaBusca(c.estado, propriedade, dayBR(c.agora)).slice(0, DIAS_POR_RODADA)) {
      if (c.acabou()) break;
      const paginas = await deps.consultar(token, propriedade, dia, ["page"]);
      const consultas = await deps.consultar(token, propriedade, dia, ["page", "query"]);
      const linhas = montarDia(paginas, consultas, host);
      await deps.salvarDia(tenantId, propriedade, dia, linhas);
      await c.avancar(dia, depois);
      feitas += linhas.length;
      if (!leu) {
        // É assim que a loja sai do `reautorizar` sozinha.
        await marcar({ status: "ativa", erro: null, lidaEm: c.agora });
        await deps.apagarAvisoDaBusca(tenantId);
        leu = true;
      }
    }
    return { feitas, aviso: null };
  } catch (e) {
    if (!(e instanceof ErroDaBusca)) {
      // Banco que não gravou: sem a marca, a tela seguiria dizendo que está tudo lido. 22023 é a propriedade trocada.
      if (!(e instanceof Error && e.message.endsWith(": 22023"))) await marcar({ status: "erro", erro: NAO_LEU }).catch(() => {});
      throw e;
    }
    if (e.tipo === "limite") return { feitas, aviso: ESPERAR };
    if (e.tipo === "sem_acesso") {
      await marcar({ status: "reautorizar", erro: PERDEU_O_ACESSO });
      await deps.avisarPerdaDeAcesso(tenantId);
      return { feitas, aviso: PERDEU_O_ACESSO };
    }
    if (e.tipo === "api_desligada") {
      await marcar({ status: "erro", erro: API_DESLIGADA });
      return { feitas, aviso: API_DESLIGADA };
    }
    console.error(`[jornada/busca] ${tenantId}: ${e.tipo}`);
    await marcar({ status: "erro", erro: TEXTO_DO_ERRO[e.tipo] });
    throw semCodigo();
  }
}

export function criarTarefaDaBusca(deps: DepsDaBusca = DEPS): Tarefa {
  return { fonte: "busca_de_graca", prazoMs: 200_000, rodar: (c) => rodar(deps, c) };
}

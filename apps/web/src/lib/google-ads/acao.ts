import "server-only";

import { z } from "zod";

import { criarAcaoDeConversao, ErroGoogleAds, pesquisar, type OpcoesApi } from "./api";

/** A ação de conversão do Girumo na conta da loja: reaproveita a que já existe, senão cria. */

export const NOME_DA_ACAO = "Girumo: conversa do chat";
/** Só nomes gerados aqui entram na GAQL (entre aspas simples): nunca texto de fora. */
const NOMES = [NOME_DA_ACAO, `${NOME_DA_ACAO} 2`, `${NOME_DA_ACAO} 3`];

const linhaDaAcao = z.object({
  conversionAction: z.object({ id: z.string().regex(/^\d{1,20}$/), type: z.string(), status: z.string() }),
});

export async function acharOuCriarAcao(
  token: string,
  p: { conta: string; loginConta: string | null },
  opcoes: OpcoesApi = {},
): Promise<{ id: string; nome: string; criada: boolean }> {
  for (const nome of NOMES) {
    const query =
      "SELECT conversion_action.id, conversion_action.name, conversion_action.type, conversion_action.status " +
      `FROM conversion_action WHERE conversion_action.name = '${nome}'`;
    const achadas = (await pesquisar(token, { ...p, query }, opcoes)).flatMap((l) => {
      const lida = linhaDaAcao.safeParse(l);
      return lida.success ? [lida.data.conversionAction] : [];
    });
    const serve = achadas.find((a) => a.type === "UPLOAD_CLICKS" && a.status === "ENABLED");
    if (serve) return { id: serve.id, nome, criada: false };
    try {
      return { id: await criarAcaoDeConversao(token, { ...p, nome }, opcoes), nome, criada: true };
    } catch (e) {
      if (!(e instanceof ErroGoogleAds) || e.codigo !== "DUPLICATE_NAME") throw e;
    }
  }
  throw new ErroGoogleAds("outro", 400, "DUPLICATE_NAME");
}

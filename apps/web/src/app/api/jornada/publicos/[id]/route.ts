import { isDeepStrictEqual } from "node:util";

import { ehId, erroDaJornada, limiteDaLoja, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { publicosDaLoja } from "@/lib/jornada/publicos/ler";
import { nomeSimples, pedidoDeMudanca } from "@/lib/jornada/publicos/montar";
import { PRONTOS } from "@/lib/jornada/publicos/regra";
import { apagarPublico, mudarPublico, nomesDasListas } from "@/lib/stores/jornada-publicos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MUDANCAS_POR_MINUTO = 10;

type Params = { params: Promise<{ id: string }> };

const naoEncontrado = () => recusa("Público não encontrado.", 404);

/** PATCH /api/jornada/publicos/[id] { nome?, regra?, uso?, ativa? }: só lista montada. `ativa: false` para de pôr gente. */
export async function PATCH(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const limitado = await limiteDaLoja("jornada-publicos-listas", loja.tenantId, MUDANCAS_POR_MINUTO);
  if (limitado) return limitado;
  const { id } = await params;
  if (!ehId(id)) return naoEncontrado();
  const lido = pedidoDeMudanca.safeParse(await req.json().catch(() => null));
  if (!lido.success) return recusa("Pedido inválido.");
  try {
    const listas = await nomesDasListas(loja.tenantId);
    const esta = listas.find((l) => l.id === id);
    if (!esta) return naoEncontrado();
    if (esta.pronta !== null) return recusa("Essa é uma lista pronta: lista pronta não muda.");
    if (lido.data.nome !== undefined) {
      const nome = nomeSimples(lido.data.nome);
      if ([...listas.filter((l) => l.id !== id), ...PRONTOS].some((l) => nomeSimples(l.nome) === nome)) {
        return recusa("Já existe um público com esse nome.", 409);
      }
    }
    // O banco devolve as chaves noutra ordem: compara o conteúdo.
    const regraMudou = lido.data.regra !== undefined && !isDeepStrictEqual(lido.data.regra, esta.regra);
    await mudarPublico(loja.tenantId, id, lido.data, regraMudou);
    return resposta(await publicosDaLoja(loja.tenantId, true, { planoOpcional: true }), 200);
  } catch (e) {
    return erroDaJornada("publicos/[id]", loja.tenantId, e, "Não deu para mudar o público.");
  }
}

/** DELETE /api/jornada/publicos/[id]: só lista montada que nunca foi a uma plataforma. */
export async function DELETE(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const limitado = await limiteDaLoja("jornada-publicos-listas", loja.tenantId, MUDANCAS_POR_MINUTO);
  if (limitado) return limitado;
  const { id } = await params;
  if (!ehId(id)) return naoEncontrado();
  try {
    const esta = (await nomesDasListas(loja.tenantId)).find((l) => l.id === id);
    if (!esta) return naoEncontrado();
    if (esta.pronta !== null) return recusa("Essa é uma lista pronta: ela não se apaga.");
    const resultado = await apagarPublico(loja.tenantId, id);
    if (resultado === "ligada") return recusa("Desligue a lista antes de apagar.", 409);
    if (resultado === "usada") {
      return recusa("Essa lista já foi usada numa plataforma: ela não se apaga. Pare a lista.", 409);
    }
    return resposta(await publicosDaLoja(loja.tenantId, true, { planoOpcional: true }), 200);
  } catch (e) {
    return erroDaJornada("publicos/[id]", loja.tenantId, e, "Não deu para apagar o público.");
  }
}

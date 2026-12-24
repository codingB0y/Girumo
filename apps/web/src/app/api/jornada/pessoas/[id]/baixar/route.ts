import { dayBR } from "@/lib/date-br";
import { ehId, erroDaJornada, limiteDaLoja, lojaDaJornada, pessoaNaoEncontrada, recusa } from "@/lib/jornada/painel-api";
import { DadosDemais, dadosParaBaixar } from "@/lib/stores/jornada-baixar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Lê o histórico inteiro: bem mais caro que uma tela, como a planilha. */
const POR_MINUTO = 6;

type Params = { params: Promise<{ id: string }> };

/** GET /api/jornada/pessoas/[id]/baixar — tudo o que a Girumo ligou à pessoa, num arquivo. Só quem tem settings:connection. */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!ehId(id)) return pessoaNaoEncontrada();
  const limitado = await limiteDaLoja("jornada-baixar", loja.tenantId, POR_MINUTO);
  if (limitado) return limitado;
  try {
    const dados = await dadosParaBaixar(loja.tenantId, id);
    if (!dados) return pessoaNaoEncontrada();
    const agora = new Date();
    return new Response(JSON.stringify({ geradoEm: agora.toISOString(), ...dados }, null, 2), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        // Sem nome nem id: o nome do arquivo fica no histórico do navegador.
        "content-disposition": `attachment; filename="dados-da-pessoa-${dayBR(agora)}.json"`,
      },
    });
  } catch (e) {
    if (e instanceof DadosDemais) return recusa(e.message, 422);
    return erroDaJornada("pessoas/[id]/baixar", loja.tenantId, e, "Não deu para baixar os dados desta pessoa.");
  }
}

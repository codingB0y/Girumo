import { desconectar, estado, mudar } from "@/lib/jornada/gasto/meta-rotas";
import { contextoDoGasto } from "@/lib/resultados/contexto-do-gasto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROTA = "api/anuncios/meta";

/** GET /api/anuncios/meta: a conexão, as contas e o gasto lido da loja. Só `ads:manage`. */
export async function GET(req: Request): Promise<Response> {
  const ctx = await contextoDoGasto(req, ROTA);
  return ctx instanceof Response ? ctx : estado(ctx);
}

/** PATCH { contaId, incluida?, impostoPct? }: a conta entra ou não na soma, e o imposto confirmado. */
export async function PATCH(req: Request): Promise<Response> {
  const ctx = await contextoDoGasto(req, ROTA);
  return ctx instanceof Response ? ctx : mudar(ctx, req);
}

/** DELETE: desconecta (apaga na Zernio). O gasto já lido fica. */
export async function DELETE(req: Request): Promise<Response> {
  const ctx = await contextoDoGasto(req, ROTA);
  return ctx instanceof Response ? ctx : desconectar(ctx);
}

// apps/web/src/lib/chat/painel-api.ts
import "server-only";

import { falhou, limiteDaLoja, resposta } from "@/lib/bio/painel-api";
import type { ErroDoChat } from "@/lib/chat/painel";
import { assertPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { getChatEnabled } from "@/lib/stores/tenant-settings";

/**
 * O que as rotas `app/api/chat-do-site/*` repartem (PRs 7 a 10). `resposta`, `falhou` e `limiteDaLoja`
 * são os do Link da bio: JSON `no-store`, 500 com a mensagem nossa e o erro só no log, 429 por loja.
 */
export { falhou, limiteDaLoja, resposta };

/** O 403 do módulo desligado (molde `RASTREIO_DISABLED`). */
export const CHAT_DISABLED = {
  error: "O Chat do site não está liberado para esta loja.",
  code: "chat_disabled",
} as const satisfies ErroDoChat;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Id de chat bem formado. Fora disso a rota responde 404 sem consultar (o Postgres daria 22P02). */
export function idDoChat(id: string): boolean {
  return UUID.test(id);
}

export function recusa(error: string, status: number, extra: Omit<ErroDoChat, "error"> = {}): Response {
  return resposta({ error, ...extra } satisfies ErroDoChat, status);
}

/**
 * Sessão (Bearer do painel ou cookie), loja e liberação. A vendedora para antes, no guard de módulo do
 * `getTenantContext`: `/api/chat-do-site` não está em `lib/auth/modulos.ts`, e o mapa é fechado por
 * padrão. Ler é de quem o guard deixa passar (dono, administração, operação); escrever pede
 * `campaign:edit`, como o Link da bio. Loja sem `chat_enabled`: 403 `chat_disabled` antes de qualquer
 * leitura de chat; só a rota `status` passa `exigirLigado: false`.
 * `actorUserId` é o autor do que se grava; `userId`, a pessoa da conexão do Google Ads.
 */
export async function lojaDoChatNoPainel(
  req: Request,
  acao: "ler" | "editar",
  opcoes: { exigirLigado?: boolean } = {},
): Promise<{ tenantId: string; userId: string | null; actorUserId: string | null } | Response> {
  try {
    const ctx = await getRouteTenantContext(req, { allowEngine: false });
    if (acao === "editar") {
      // `role` só é nulo para a engine, que `allowEngine: false` já recusou.
      if (!ctx.role) return new Response("Sem permissão para esta ação.", { status: 403 });
      assertPermission(ctx.role, "campaign:edit");
    }
    if ((opcoes.exigirLigado ?? true) && !(await getChatEnabled(ctx.tenantId))) return resposta(CHAT_DISABLED, 403);
    return { tenantId: ctx.tenantId, userId: ctx.authUserId, actorUserId: ctx.actorUserId };
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[api/chat-do-site] sessão: ${(e as Error).message}`);
    return resposta({ error: "Não deu pra abrir o Chat do site." } satisfies ErroDoChat, 500);
  }
}

import "server-only";

import { InboxError, type InboxClient, type InboxMessage } from "@/lib/ig/zernio-inbox";

/** As últimas mensagens, para o robô saber se a loja está falando. Conversa que a Zernio ainda não acha é nova: ninguém falou nela. */
export async function mensagensDaConversa(client: Pick<InboxClient, "listMessages">, accountId: string, conversationId: string): Promise<InboxMessage[]> {
  try {
    return (await client.listMessages({ accountId, conversationId })).items;
  } catch (e) {
    if (e instanceof InboxError && e.kind === "not_found") return [];
    throw e;
  }
}

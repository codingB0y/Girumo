/** Avisos da Zernio como o SDK oficial (@zernio/node 0.4.483) os descreve. Tudo inventado. */
export const CONTA = "aaaaaaaaaaaaaaaaaaaaaa01";
export const CLIENTE = "5511900000001";

type Extra = { mensagem?: object; conversa?: object; conta?: object; remetente?: object; metadata?: object; raiz?: object };

export function mensagem(evento: "message.received" | "message.sent", texto: string | null, em: string, x: Extra = {}) {
  const chegou = evento === "message.received";
  return {
    id: `ev_${em}`,
    event: evento,
    message: {
      id: "m1", conversationId: "cccccccccccccccccccccc01", platform: "whatsapp", platformMessageId: `wamid.${em}`,
      direction: chegou ? "incoming" : "outgoing", text: texto, attachments: [], sentAt: em, isRead: false,
      sender: chegou
        ? { id: CLIENTE, name: "Cliente Exemplo", phoneNumber: `+${CLIENTE}`, businessScopedUserId: "BR.1000000001", ...x.remetente }
        : { id: CONTA, name: "Loja Exemplo" },
      ...(chegou ? {} : { source: "whatsapp_business_app", sentVia: null }),
      ...x.mensagem,
    },
    conversation: { id: "cccccccccccccccccccccc01", platformConversationId: CLIENTE, participantId: CLIENTE, participantName: "Cliente Exemplo", status: "active", ...x.conversa },
    account: { id: CONTA, accountId: CONTA, profileId: "bbbbbbbbbbbbbbbbbbbbbb01", platform: "whatsapp", username: "+55 11 90000-0009", ...x.conta },
    ...(x.metadata ? { metadata: x.metadata } : {}),
    timestamp: em,
    ...x.raiz,
  };
}

export function conta(evento: "account.connected" | "account.disconnected", em: string, extra: object = {}) {
  return {
    id: `ev_${evento}_${em}`,
    event: evento,
    account: {
      accountId: CONTA, profileId: "bbbbbbbbbbbbbbbbbbbbbb01", platform: "whatsapp", username: "+55 11 90000-0009",
      ...(evento === "account.disconnected" ? { disconnectionType: "unintentional", reason: "Token expired" } : {}),
      ...extra,
    },
    timestamp: em,
  };
}

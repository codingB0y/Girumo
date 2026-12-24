/**
 * O que qualquer provedor de WhatsApp entrega à Jornada. Não existe função de enviar, de propósito.
 * PURO: sem "server-only", para o teste e o W2.
 */
export type AvisoDeConversa = {
  tenantId: string;
  direcao: "chegou" | "saiu";
  /** O id da conversa no provedor. Não é telefone. */
  contato: string;
  /** O da cliente, com `+`; `null` para quem usa nome de usuário no lugar do número. Só a chave dele vai ao banco, e só de quem é ou vira pessoa. */
  telefone: string | null;
  em: Date;
  /** Já extraídos: o texto da mensagem morre em `lerAviso`. */
  codigos: string[];
  anuncio: { adId: string | null; clique: string | null } | null;
};

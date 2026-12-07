import { normalizeWhatsappBR } from "@/lib/pages/phone";

import type { TipoDeCampo } from "./tipos";

/**
 * Validação do que a visita digita num `campo`. PURO: roda no navegador (ao enviar o campo) e
 * no servidor (`/api/chat/concluir`), com a mesma regra. `valor` é o que se guarda e o que
 * vai para o resumo: sempre sem espaço nas pontas.
 */

export type MotivoDoCampo = "vazio" | "curto" | "longo" | "formato";
export type CampoValidado = { ok: true; valor: string } | { ok: false; motivo: MotivoDoCampo };

const NOME_MIN = 2;
const NOME_MAX = 80;
const EMAIL_MAX = 254;
const TEXTO_MAX = 500;
// Simples de propósito (x@y.z): quem confirma um e-mail é a entrega, não a expressão.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const erro = (motivo: MotivoDoCampo): CampoValidado => ({ ok: false, motivo });

export function validarCampo(field: TipoDeCampo, bruto: string): CampoValidado {
  const texto = bruto.trim();
  if (!texto) return erro("vazio");

  if (field === "nome") {
    const nome = texto.replace(/\s+/g, " ");
    if (nome.length < NOME_MIN) return erro("curto");
    if (nome.length > NOME_MAX) return erro("longo");
    return { ok: true, valor: nome };
  }

  if (field === "whatsapp") {
    const numero = normalizeWhatsappBR(texto);
    if (numero) return { ok: true, valor: numero };
    const digitos = texto.replace(/\D/g, "").length;
    return erro(digitos < 10 ? "curto" : digitos > 13 ? "longo" : "formato");
  }

  if (field === "email") {
    const email = texto.toLowerCase();
    if (email.length > EMAIL_MAX) return erro("longo");
    return EMAIL_RE.test(email) ? { ok: true, valor: email } : erro("formato");
  }

  if (texto.length > TEXTO_MAX) return erro("longo");
  return { ok: true, valor: texto };
}

/** O que o chat responde quando o campo não passa. Uma frase por campo, na voz da conversa. */
export const TEXTO_DO_ERRO: Record<TipoDeCampo, string> = {
  nome: "Não peguei o seu nome. Escreve de novo?",
  whatsapp: "Confere o número e manda com o DDD, assim: (11) 90000-0000.",
  email: "Esse e-mail não parece certo. Confere e manda de novo?",
  texto: "Escreve em poucas palavras, até 500 letras.",
};

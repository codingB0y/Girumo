/**
 * Os nomes da Jornada, iguais no banco, no servidor e na etiqueta do site
 * (docs/superpowers/plans/2026-12-23-jornada-00-indice.md, "Tipos"). Puro e sem import.
 */

export const SUPERFICIES = ["site", "pagina", "bio", "link", "chat", "instagram", "whatsapp"] as const;
export type Superficie = (typeof SUPERFICIES)[number];

/** `TipoDeOrigem` de `lib/origem/classificar.ts` mais "grupo" (link postado em grupo ou mandado na conversa). */
export type TipoDaEntrada = "pago" | "organico" | "grupo" | "direto" | "indefinido";

/** O que o navegador pode mandar. form_inicio = começou a preencher; form = enviou (o que só pede o CEP é `frete`); grupo = saiu para o grupo. */
export const TIPOS_DE_EVENTO = [
  "pagina", "clique", "whatsapp", "produto", "sacola", "frete", "checkout", "video", "form_inicio", "form", "grupo",
] as const;
/** Só o servidor grava, e `lerPacote` recusa: chat = respondeu a primeira pergunta; conversa = falou de verdade. */
export const TIPOS_DO_SERVIDOR = ["chat", "conversa"] as const;
export type TipoDeEvento = (typeof TIPOS_DE_EVENTO)[number] | (typeof TIPOS_DO_SERVIDOR)[number];

export type Consentimento = "sem_resposta" | "pode" | "so_medir";
export type Aparelho = "celular" | "computador" | "tablet";

export type TipoDeChave = "telefone" | "email" | "whatsapp" | "instagram" | "yampi" | "bling";
/** telefone = `chaveDoTelefone` (DDD + 8 finais); email = sha256 do e-mail em minúsculas; o resto = id do provedor. */
export type ChaveDePessoa = { tipo: TipoDeChave; valor: string };

export type ViaDaLigacao =
  | "cadastro" | "chat" | "formulario" | "codigo" | "conversa" | "yampi" | "instagram" | "bling" | "retroativo";
export type Certeza = "confirmada" | "telefone" | "declarada" | "nenhuma";

/** "declarada" não sai daqui: é da venda sem visita, quando vale o que a cliente contou. */
export function certezaDaVia(via: ViaDaLigacao | null): Certeza {
  switch (via) {
    case "codigo":
    case "conversa":
    case "yampi":
    case "instagram":
      return "confirmada";
    case "cadastro":
    case "chat":
    case "formulario":
    case "bling":
    case "retroativo":
      return "telefone";
    case null:
      return "nenhuma";
  }
}

export type FunilPronto = "todos" | "vip" | "x1" | "loja" | "catalogo" | "quiz" | "bio";
export type ChaveDoFunil = FunilPronto | `f_${string}`;

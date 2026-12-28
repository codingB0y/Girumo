import { dayBR, dayBROf } from "@/lib/date-br";
import type { OrigemDeclarada, RastroDaVenda, VisitaAnterior, VisitaDoCodigo } from "@/lib/vendas/tipos";

/** Textos da origem da venda (Jornada), fora do componente para teste. */

/** Depois de "veio": "de um grupo do WhatsApp", "do WhatsApp", "de Instagram". */
export function deOndeVeio({ canal, deGrupo }: Pick<VisitaDoCodigo, "canal" | "deGrupo">): string {
  if (deGrupo) return `de um grupo do ${canal}`;
  return canal === "WhatsApp" ? "do WhatsApp" : `de ${canal}`;
}

export function mancheteDaVisita({ tipo, canal, anuncio, deGrupo }: Pick<VisitaDoCodigo, "tipo" | "canal" | "anuncio" | "deGrupo">): string {
  // A mesma ordem do rastro da lista (`lib/jornada/origem.ts`): a prévia e a linha não podem divergir.
  if (anuncio && tipo !== "grupo") return `Veio do anúncio “${anuncio}”`;
  return canal === "Direto" ? "Veio direto" : `Veio ${deOndeVeio({ canal, deGrupo })}`;
}

const FRASES_DAS_ACOES: Record<string, string> = {
  produto: "Abriu um produto",
  video: "Assistiu ao vídeo",
  sacola: "Pôs na sacola",
  frete: "Calculou o frete",
  checkout: "Foi ao pagamento",
  whatsapp: "Tocou no WhatsApp",
  chat: "Respondeu no chat do site",
  form: "Enviou um formulário",
  grupo: "Tocou para entrar no grupo",
};

export function frasesDasAcoes(acoes: readonly string[]): string[] {
  return [...new Set(acoes)].flatMap((acao) => FRASES_DAS_ACOES[acao] ?? []);
}

export function textoDeAntes(antes: VisitaAnterior, agora: Date): string {
  const passou = antes.canal === "Direto" ? "Já tinha entrado direto" : `Já tinha vindo ${deOndeVeio(antes)}`;
  const dia = dayBROf(antes.quando);
  if (!dia) return passou;
  // Dias de calendário: as duas datas em "AAAA-MM-DD" de Brasília.
  const dias = Math.round((Date.parse(dayBR(agora)) - Date.parse(dia)) / 86_400_000);
  if (dias <= 0) return `${passou} hoje`;
  return `${passou} há ${dias === 1 ? "1 dia" : `${dias} dias`}`;
}

export const ROTULOS_DE_ORIGEM: Record<OrigemDeclarada, string> = {
  instagram: "Instagram",
  google: "Google",
  grupo: "Grupo do WhatsApp",
  indicacao: "Indicação",
  loja_fisica: "Loja física",
  ja_era_cliente: "Já era cliente",
  outro: "Outro",
};

/** O que o cliente contou só vale sem rastro medido (ou para trocar o que ele mesmo contou). */
export function podeContarComoConheceu({ texto, declarada }: Pick<RastroDaVenda, "texto" | "declarada">): boolean {
  return texto === null || (declarada !== null && texto.startsWith("Contada pela cliente"));
}

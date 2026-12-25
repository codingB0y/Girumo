import { dayBR, dayBROf } from "@/lib/date-br";
import type { OrigemDeclarada, RastroDaVenda, VisitaDoCodigo } from "@/lib/vendas/tipos";

/** Textos da origem da venda (Jornada), fora do componente para teste. */

const GRUPO = "um grupo do WhatsApp";

export function mancheteDaVisita({ tipo, canal, anuncio }: Pick<VisitaDoCodigo, "tipo" | "canal" | "anuncio">): string {
  // A mesma ordem do rastro da lista (`lib/jornada/origem.ts`): a prévia e a linha não podem divergir.
  if (tipo === "grupo") return `Veio de ${GRUPO}`;
  if (anuncio) return `Veio do anúncio “${anuncio}”`;
  return canal === "Direto" ? "Veio direto" : `Veio de ${canal}`;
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

export function textoDeAntes(antes: Pick<VisitaDoCodigo, "quando" | "canal" | "tipo">, agora: Date): string {
  const passou =
    antes.tipo === "grupo"
      ? `Já tinha passado por ${GRUPO}`
      : antes.canal === "Direto"
        ? "Já tinha entrado direto"
        : `Já tinha passado por ${antes.canal}`;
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

/** Regras puras dos campos de foto e de vídeo do editor das páginas-modelo. */
import { lerVideo } from "@/lib/bio/video";
import { parseVideoUrl } from "@/lib/pages/video";

export type Dimensoes = { largura: number; altura: number };

/** A frase do aviso quando a foto é menor que o mínimo do campo; null se serve. Sem corte, só a largura conta. */
export function avisoDeFotoPequena(foto: Dimensoes, minimo: readonly [number, number], semCorte?: boolean): string | null {
  const [largura, altura] = minimo;
  if (foto.largura >= largura && (semCorte || foto.altura >= altura)) return null;
  const tamanhos = semCorte
    ? `A foto tem ${foto.largura} px de largura e este espaço pede pelo menos ${largura} px.`
    : `A foto tem ${foto.largura} × ${foto.altura} px e este espaço pede pelo menos ${largura} × ${altura} px.`;
  return `${tamanhos} Na página ela pode ficar borrada.`;
}

/** O que gravar para o que foi digitado: o endereço normalizado, "" para vazio, null para link recusado. */
export function linkDoVideo(texto: string): string | null {
  return texto.trim() ? (lerVideo(texto)?.href ?? null) : "";
}

export type CapaDoVideo = { tipo: "youtube"; src: string } | { tipo: "caixa"; nome: string };

export function capaDoVideo(url: string): CapaDoVideo | null {
  const lido = lerVideo(url);
  if (!lido) return null;
  const incorporado = parseVideoUrl(lido.href);
  if (!incorporado) return { tipo: "caixa", nome: "Arquivo de vídeo" };
  return incorporado.provider === "youtube"
    ? { tipo: "youtube", src: `https://i.ytimg.com/vi/${incorporado.id}/hqdefault.jpg` }
    : { tipo: "caixa", nome: "Vídeo do Vimeo" };
}

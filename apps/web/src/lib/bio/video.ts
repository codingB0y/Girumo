import { embedUrl, parseVideoUrl } from "@/lib/pages/video";

/**
 * Vídeo do link da bio: sempre por link, nunca upload. O arquivo sairia do Storage a cada play, e
 * foi vídeo saindo do Supabase que estourou a cota e derrubou o app em 17/10/2026. Aceita YouTube,
 * Vimeo e o arquivo .mp4/.webm já hospedado (o site da loja). Puro: painel, API e renderizador.
 */
export type VideoDaBio =
  | { tipo: "arquivo"; src: string }
  /** `emPe`: Shorts é 9:16; o resto do YouTube e o Vimeo são 16:9. */
  | { tipo: "player"; src: string; emPe: boolean };

export const MAX_URL_DO_VIDEO = 300;

/** O vídeo que o endereço abre, com o `href` normalizado para guardar; null se não é um vídeo que a página toca. */
export function lerVideo(bruto: unknown): { href: string; video: VideoDaBio } | null {
  if (typeof bruto !== "string") return null;
  const limpo = bruto.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+-]*:/i.test(limpo) ? limpo : `https://${limpo}`);
  } catch {
    return null;
  }
  // http: a página é https e o navegador bloquearia o arquivo (conteúdo misto).
  if (url.protocol === "http:") url.protocol = "https:";
  if (url.protocol !== "https:" || url.username || url.password || !/\.[a-z]{2,}$/i.test(url.hostname)) return null;
  if (url.href.length > MAX_URL_DO_VIDEO) return null;

  const incorporado = parseVideoUrl(url.href);
  if (incorporado) {
    const emPe = incorporado.provider === "youtube" && url.pathname.startsWith("/shorts/");
    return { href: url.href, video: { tipo: "player", src: embedUrl(incorporado.provider, incorporado.id), emPe } };
  }
  return /\.(mp4|webm)$/i.test(url.pathname) ? { href: url.href, video: { tipo: "arquivo", src: url.href } } : null;
}

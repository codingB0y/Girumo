import "server-only";

import type { ExtDeFoto } from "@/lib/fotos-do-site/conferir-foto";
import type { readPublicLpMedia } from "@/lib/media-store";

import type { Marca } from "./tipos";

const EXT: Record<string, ExtDeFoto | undefined> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/**
 * O ícone da loja no domínio dela, nos dois endereços em que ele é procurado: `/favicon.ico` (a aba e o Google) e
 * `/apple-touch-icon.png` (a tela de início do iPhone). Sai sempre quadrado, com a imagem inteira: o Google só aceita assim.
 *
 * null = não é um deles, ou a loja não tem imagem que preste: quem chamou segue, e o da Girumo não sai no lugar.
 */
export async function iconeDoSite(
  caminho: string, marca: Pick<Marca, "logo" | "icone">, ler: typeof readPublicLpMedia,
): Promise<Response | null> {
  const naAba = caminho === "/favicon.ico";
  if (!naAba && caminho !== "/apple-touch-icon.png") return null;
  const id = marca.icone ?? (naAba ? marca.logo : null);
  const imagem = id ? await ler(id) : null;
  const ext = imagem ? EXT[imagem.contentType] : undefined;
  if (!imagem || !ext) return null;

  // Só quem pede o ícone paga o carregamento: a rota é a mesma de todas as páginas da loja.
  const [{ default: sharp }, { conferirFoto }] = await Promise.all([import("sharp"), import("@/lib/fotos-do-site/conferir-foto")]);
  // O tipo é o que o navegador de quem enviou disse: aqui vale o que os bytes são, e o tamanho da imagem aberta.
  if (!(await conferirFoto(imagem.buffer, ext)).ok) return null;
  const lado = naAba ? 96 : 180;
  // O iPhone pinta de preto o que é transparente: para ele, tudo com fundo branco.
  const background = { r: 255, g: 255, b: 255, alpha: naAba ? 0 : 1 };
  const quadrado = sharp(imagem.buffer).rotate().resize(lado, lado, { fit: "contain", background });
  const png = await (naAba ? quadrado : quadrado.flatten({ background })).png().toBuffer();
  return new Response(new Uint8Array(png), {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=3600, s-maxage=3600" },
  });
}

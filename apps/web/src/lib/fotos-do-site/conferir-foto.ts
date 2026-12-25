import "server-only";
import sharp from "sharp";

import { EXT_MIME } from "@/lib/media-mime";

export type ExtDeFoto = "jpg" | "png" | "webp";

export type FotoConferida = { ok: true; mime: string } | { ok: false; erro: "formato" | "dimensoes" };

const LADO_MAXIMO = 8000;
const PIXELS_MAXIMOS = 40_000_000;

/** Os primeiros bytes decidem antes de qualquer leitor de imagem: SVG e HTML nunca chegam a um. */
const ASSINATURA: Record<ExtDeFoto, (b: Buffer) => boolean> = {
  jpg: (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  webp: (b) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP",
};

const FORMATO: Record<ExtDeFoto, string> = { jpg: "jpeg", png: "png", webp: "webp" };

export async function conferirFoto(bytes: Buffer, ext: ExtDeFoto): Promise<FotoConferida> {
  if (!ASSINATURA[ext](bytes)) return { ok: false, erro: "formato" };
  try {
    // O teto do leitor é o maior quadrado aceito, para o excesso até ali sair como `dimensoes`.
    const m = await sharp(bytes, { limitInputPixels: LADO_MAXIMO * LADO_MAXIMO }).metadata();
    if (m.format !== FORMATO[ext]) return { ok: false, erro: "formato" };
    const { width = 0, height = 0, pages = 1 } = m;
    if (width < 1 || height < 1 || width > LADO_MAXIMO || height > LADO_MAXIMO || width * height * pages > PIXELS_MAXIMOS) {
      return { ok: false, erro: "dimensoes" };
    }
    return { ok: true, mime: EXT_MIME[ext] };
  } catch {
    return { ok: false, erro: "formato" };
  }
}

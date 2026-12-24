// apps/web/src/lib/integracoes/cadastro-do-site.ts
import { z } from "zod";

import { lerJornada, type Jornada } from "@/lib/jornada/contatos";
import { fonteDaBusca } from "@/lib/origem/fonte";
import { normalizeWhatsappBR } from "@/lib/pages/phone";

/**
 * Corpo de POST /api/integracoes/cadastro (spec 2026-10-10-funil-anuncios §3).
 *
 * `.strictObject`: campo desconhecido é erro, não ignorado — um site que manda
 * `link` acha que escolhe o destino, e quem escolhe é a integração.
 * Os UTMs vêm da page_url, lidos aqui: o site não precisa saber quais são.
 */

const MAX_PARAMETRO = 200;
const MAX_REFERRER = 1000;
const MAX_REFERRER_BRUTO = 2048;
const COOKIE_DO_META = /^fb\.\d\.\d+\.[A-Za-z0-9_.-]{1,200}$/;

const corpoSchema = z.strictObject({
  whatsapp: z.string().max(40),
  page_url: z.string().max(2048),
  event_id: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/),
  fbc: z.string().regex(COOKIE_DO_META).optional(),
  fbp: z.string().regex(COOKIE_DO_META).optional(),
  // Conhecido mas tolerante: qualquer coisa fora do formato vira null em `referrerLimpo`, nunca 400.
  referrer: z.unknown().optional(),
  // "<visitante>.<visita>" da etiqueta da Jornada. Tolerante, como o `referrer`.
  visita: z.unknown().optional(),
});

export type Utms = {
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  term: string | null;
};

export type CadastroDoSite = {
  whatsapp: string;
  eventId: string;
  pageUrl: string;
  utm: Utms;
  fbclid: string | null;
  fbc: string | null;
  fbp: string | null;
  /** `origin + pathname` do site de onde a visita veio; sem query nem fragmento. */
  referrer: string | null;
  /** A visita medida pela etiqueta, para ligar à pessoa. Não vai para `site_captures`. */
  visita: Jornada | null;
};

export type LeituraDoCadastro = { ok: true; cadastro: CadastroDoSite } | { ok: false; erro: "corpo" | "numero" };

function parametro(url: URL, nome: string): string | null {
  const valor = url.searchParams.get(nome)?.trim() ?? "";
  return valor ? valor.slice(0, MAX_PARAMETRO) : null;
}

function urlDaPagina(texto: string): URL | null {
  try {
    const url = new URL(texto);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** Só `origin + pathname` de URL http(s) válida de até 2048 caracteres; o resto vira `null`. */
function referrerLimpo(bruto: unknown): string | null {
  if (typeof bruto !== "string" || bruto.length === 0 || bruto.length > MAX_REFERRER_BRUTO) return null;
  const url = urlDaPagina(bruto.trim());
  return url ? (url.origin + url.pathname).slice(0, MAX_REFERRER) : null;
}

export function lerCadastro(bruto: unknown): LeituraDoCadastro {
  const lido = corpoSchema.safeParse(bruto);
  if (!lido.success) return { ok: false, erro: "corpo" };
  const url = urlDaPagina(lido.data.page_url);
  if (!url) return { ok: false, erro: "corpo" };
  const whatsapp = normalizeWhatsappBR(lido.data.whatsapp);
  if (!whatsapp) return { ok: false, erro: "numero" };
  return {
    ok: true,
    cadastro: {
      whatsapp,
      eventId: lido.data.event_id,
      pageUrl: url.toString(),
      utm: {
        source: fonteDaBusca(url.searchParams, MAX_PARAMETRO),
        medium: parametro(url, "utm_medium"),
        campaign: parametro(url, "utm_campaign"),
        content: parametro(url, "utm_content"),
        term: parametro(url, "utm_term"),
      },
      fbclid: parametro(url, "fbclid"),
      fbc: lido.data.fbc ?? null,
      fbp: lido.data.fbp ?? null,
      referrer: referrerLimpo(lido.data.referrer),
      visita: lerJornada(lido.data.visita),
    },
  };
}

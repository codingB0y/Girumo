// apps/web/src/lib/origem/classificar.ts

/**
 * Origem única: junta `utm_source`, `utm_medium`, `fbclid`, `gclid` e `referrer` num rótulo só
 * ("Google (pago)", "Instagram (orgânico)", "Direto"). Puro e sem import, para valer no servidor e na tela.
 * A fonte e o meio são texto público (quem monta o link escolhe): saem só como texto, com teto de 60.
 */

export type TipoDeOrigem = "pago" | "organico" | "indefinido" | "direto";
export type SinaisDeOrigem = {
  /** `utm_source`. */
  fonte: string | null;
  /** `utm_medium`. */
  meio: string | null;
  /** A visita trouxe `fbclid` (não o cookie `fbc`, que pode ser de um clique antigo). */
  fbclid: boolean;
  gclid: boolean;
  /** URL de quem mandou a pessoa. */
  referrer: string | null;
  /** Página de entrada, para saber se o referrer é o próprio site. */
  pagina: string | null;
};
export type OrigemClassificada = { canal: string; tipo: TipoDeOrigem; rotulo: string; site: string | null };

const CANAL_MAX = 60;

const MEIOS_PAGOS = new Set([
  "paid", "cpc", "ppc", "cpm", "cpv", "cpa", "pago", "ads", "ad", "paid_social", "paid-social", "paidsocial",
  "paid_search", "display", "anuncio", "anúncio",
]);

/**
 * O que o `{{placement}}` da Meta escreve, com o nome da plataforma na frente, na grafia antiga (Facebook_Mobile_Feed) e na
 * atual (facebook_feed). "feed", "stories" e "reels" sozinhos ficam de fora: gente escreve à mão em post orgânico.
 */
const POSICIONAMENTOS_DA_META = new Set(
  Object.entries({
    facebook: [
      "mobile_feed", "desktop_feed", "feed", "right_column", "instant_article", "instream_video", "instream", "video_feeds",
      "marketplace", "stories", "reels", "mobile_reels", "desktop_reels", "reels_overlay", "search", "groups_feed",
      "profile_feed", "business_explore", "notification",
    ],
    instagram: [
      "feed", "stories", "reels", "explore", "explore_grid_home", "profile_feed", "profile_reels", "reels_overlay", "search", "shop",
    ],
    messenger: ["inbox", "stories", "home", "sponsored_messages"],
    threads: ["feed", "stream"],
    an: ["classic", "instream_video", "rewarded_video"],
  }).flatMap(([plataforma, lugares]) => lugares.map((lugar) => `${plataforma}_${lugar}`)),
);

const CANAL_DA_FONTE: Record<string, string> = {};
for (const [canal, fontes] of Object.entries({
  Google: ["google", "adwords", "googleads", "google_ads", "google-ads"],
  Instagram: ["ig", "instagram"],
  Facebook: ["fb", "facebook"],
  Meta: ["meta", "an", "msg", "messenger", "{{site_source_name}}"],
  Threads: ["th", "threads"],
  WhatsApp: ["wa", "whatsapp", "wpp", "zap"],
  TikTok: ["tiktok", "tt"],
  YouTube: ["youtube", "yt"],
  Bing: ["bing", "microsoft"],
  Pinterest: ["pinterest"],
  Kwai: ["kwai"],
  "E-mail": ["email", "e-mail", "newsletter"],
  ChatGPT: ["chatgpt.com", "chatgpt", "openai"],
  // O mesmo nome do que a pessoa responde em "Como conheceu a loja?" (`CANAL_DECLARADO`, na Jornada).
  Indicação: ["indicacao", "indicação"],
})) {
  for (const f of fontes) CANAL_DA_FONTE[f] = canal;
}

/** Canal conhecido da fonte (`utm_source`), ou `null` se vazia ou desconhecida. Mesmo aparo e minúsculas de `classificarOrigem`. */
export function canalDaFonte(fonte: string | null): string | null {
  const f = typeof fonte === "string" ? fonte.trim().toLowerCase() : "";
  return f && Object.hasOwn(CANAL_DA_FONTE, f) ? CANAL_DA_FONTE[f] : null;
}

const minusculas = (v: string | null): string | null => {
  const t = typeof v === "string" ? v.trim().toLowerCase() : "";
  return t || null;
};

/** Host sem `www.`, só para URL http(s) válida. */
function hostDe(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    return host || null;
  } catch {
    return null;
  }
}

/** `host` é `base` ou um subdomínio dela (por rótulo, nunca por `includes`). */
const ehOuSubdomino = (host: string, base: string) => host === base || host.endsWith(`.${base}`);

/** Referrer de fora: host diferente do da página, e nenhum é subdomínio do outro. */
function siteDeFora(referrer: string | null, pagina: string | null): string | null {
  const site = hostDe(referrer);
  if (!site) return null;
  const meu = hostDe(pagina);
  if (meu && (ehOuSubdomino(site, meu) || ehOuSubdomino(meu, site))) return null;
  return site;
}

/** `google.<tld>` com subdomínios; o tld pode ter dois rótulos (`com.br`, `co.uk`). */
const ehMarcaComTld = (host: string, marca: string) =>
  new RegExp(`^(?:[a-z0-9-]+\\.)*${marca}\\.(?:(?:com?|net|org|gov|edu)\\.[a-z]{2}|[a-z]{2,3})$`).test(host);

function canalDoHost(host: string): string | null {
  if (ehMarcaComTld(host, "google")) return "Google";
  if (ehOuSubdomino(host, "bing.com")) return "Bing";
  if (ehOuSubdomino(host, "duckduckgo.com")) return "DuckDuckGo";
  if (ehOuSubdomino(host, "yahoo.com")) return "Yahoo";
  if (ehOuSubdomino(host, "instagram.com")) return "Instagram";
  if (ehOuSubdomino(host, "facebook.com") || host === "fb.com" || host === "fb.me") return "Facebook";
  if (host === "threads.net" || host === "threads.com") return "Threads";
  if (ehOuSubdomino(host, "tiktok.com")) return "TikTok";
  if (ehOuSubdomino(host, "youtube.com") || host === "youtu.be") return "YouTube";
  if (host === "t.co" || host === "twitter.com" || host === "x.com") return "X";
  if (ehMarcaComTld(host, "pinterest")) return "Pinterest";
  // `l.wl.co` é a passagem dos links tocados no WhatsApp, como `l.instagram.com` é a do Instagram.
  if (ehOuSubdomino(host, "whatsapp.com") || host === "wa.me" || host === "l.wl.co") return "WhatsApp";
  if (host === "chatgpt.com" || host === "chat.openai.com") return "ChatGPT";
  if (host === "linktr.ee") return "Linktree";
  return null;
}

const REFINA_META = new Set(["Instagram", "Facebook", "Threads"]);
/** Os canais onde valem os sinais de anúncio que só a Meta manda. */
export const CANAIS_DA_META: ReadonlySet<string> = new Set(["Meta", ...REFINA_META]);

export function classificarOrigem(s: SinaisDeOrigem): OrigemClassificada {
  const fonteBruta = typeof s.fonte === "string" ? s.fonte.trim() : "";
  const fonte = fonteBruta ? fonteBruta.toLowerCase() : null;
  const meio = minusculas(s.meio);
  const site = siteDeFora(s.referrer, s.pagina);

  let canal: string;
  let veioDoMeta = false;
  if (fonte) {
    canal = canalDaFonte(fonteBruta) ?? fonteBruta.slice(0, CANAL_MAX);
    veioDoMeta = canal === "Meta";
  } else if (s.gclid) {
    canal = "Google";
  } else if (site) {
    canal = canalDoHost(site) ?? site;
  } else if (s.fbclid) {
    canal = "Meta";
    veioDoMeta = true;
  } else {
    canal = "Direto";
  }
  if (veioDoMeta && site) {
    const refinado = canalDoHost(site);
    if (refinado && REFINA_META.has(refinado)) canal = refinado;
  }

  // Depois do canal: o posicionamento só vale na família da Meta.
  const pago =
    s.gclid || (meio !== null && (MEIOS_PAGOS.has(meio) || (CANAIS_DA_META.has(canal) && POSICIONAMENTOS_DA_META.has(meio))));

  const tipo: TipoDeOrigem =
    canal === "Direto" ? "direto" : pago ? "pago" : s.fbclid && meio === null ? "indefinido" : "organico";
  const rotulo =
    tipo === "direto" ? "Direto" : tipo === "pago" ? `${canal} (pago)` : tipo === "organico" ? `${canal} (orgânico)` : canal;
  return { canal, tipo, rotulo, site };
}

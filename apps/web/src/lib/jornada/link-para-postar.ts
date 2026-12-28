/**
 * "Link para postar", na tela Rastreamento: o link da loja com a marca de onde ela vai pôr. Sem a marca, quem toca nele
 * entra no funil como "Direto". Puro.
 */
import { urlSemRef } from "@/lib/links/ig-ref";

export const ANCORA_DO_LINK = "link-para-postar";
export const HREF_DO_LINK = `/painel/resultados/rastreamento#${ANCORA_DO_LINK}`;

/**
 * O nome começa pelo canal que o funil mostra. No WhatsApp o link fica à vista na mensagem, e a marca é curta. Nas redes vai
 * também o `utm_medium`: com o `fbclid` que o aplicativo põe no link e sem ele, a visita viraria "Outras origens".
 */
export const LUGARES = [
  { nome: "WhatsApp: conversa ou status", marca: "src=wa" },
  { nome: "WhatsApp: grupo", marca: "src=grupo" },
  { nome: "Instagram: bio, story ou direct", marca: "utm_source=instagram&utm_medium=social" },
  { nome: "Facebook", marca: "utm_source=facebook&utm_medium=social" },
  { nome: "TikTok", marca: "utm_source=tiktok&utm_medium=social" },
] as const;

/** Tudo que `entradaDaUrl` lê como origem: o link copiado depois de um clique traz a de quem clicou, e ela venceria a nova. */
const DE_ORIGEM_RE = /^(?:utm_.*|src|source|origem|fbclid|gclid|gbraid|wbraid|ttclid|ad_id)$/i;
/** Quem cola a mensagem inteira quer o link que está nela, sem o ponto, o parêntese ou o asterisco que vem depois dele. */
const LINK_RE = /https?:\/\/\S*[^\s.,;:!?)*_~"'”’]/i;

const nomeDoParametro = (par: string) => [...new URLSearchParams(par).keys()][0] ?? "";

export type LinkPronto = { link: string } | { erro: string };

/** `medidos`: os hosts em que a visita é contada (`AjustesDaJornada`). O resto do endereço fica como a loja colou. */
export function linkParaPostar(colado: string, marca: string, medidos: readonly string[]): LinkPronto {
  const texto = LINK_RE.exec(colado)?.[0] ?? colado.trim();
  if (!texto) return { erro: "Cole primeiro o link de uma página da loja." };
  let url: URL;
  try {
    // Sempre https: em página http a visita não é aceita.
    url = new URL(urlSemRef(new URL(`https://${texto.replace(/^https?:\/\//i, "")}`)));
  } catch {
    return { erro: "Isto não é um endereço de site. Cole como ele aparece no navegador." };
  }
  if (!medidos.includes(url.host)) {
    return {
      erro: "Este endereço não está entre os sites da loja, e a visita não seria contada. Se ele é da loja, inclua em “Sites autorizados”, no fim da página.",
    };
  }
  const resto = url.search.slice(1).split("&").filter((par) => par && !DE_ORIGEM_RE.test(nomeDoParametro(par)));
  url.search = [...resto, marca].join("&");
  return { link: url.href };
}

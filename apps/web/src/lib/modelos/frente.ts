import "server-only";

import { isIP } from "node:net";

import { campaignLinkPath, hostnameFromHostHeader, isFirstPartyHost } from "@/lib/custom-domains/host";
import { PUBLIC_SITE_HOST } from "@/lib/domain-redirects";
import { chaveDoCabecalho, hashDaChave } from "@/lib/integracoes/chave-do-site";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { integracaoPelaChave } from "@/lib/stores/site-integrations";

/**
 * O site que a loja já tem, na frente das páginas da Girumo (Jornada, F15): o domínio continua nele, e os endereços que a
 * loja escolher ele busca aqui e entrega no lugar. Nada muda no DNS nem na URL.
 *
 * Quem fala por ele é a chave do site da loja, de servidor para servidor, e só nos endereços da Girumo: no domínio de uma
 * loja o cabeçalho não quer dizer nada. O domínio sai do cadastro da loja, nunca do pedido: a chave de uma loja não alcança
 * outra. Pedido sem `x-girumo-ip` é o de sempre, e passa sem ninguém olhar.
 */
const DEPS = { integracao: integracaoPelaChave, dominio: getCustomDomain };
export type DepsDaFrente = typeof DEPS;

/** O ip de quem visita: o do pedido é o do servidor do site. */
const IP_DA_VISITA = "x-girumo-ip";
/** `site`: quem avisa a Meta deste cadastro é o site da loja, com o `event_id` da resposta. */
const DE_QUEM_E_O_LEAD = "x-girumo-lead";
/** O que o site da frente diz do pedido. Só chega aqui com a chave dele. */
export type Frente = { leadDoSite: boolean };
/** Só da conversa entre os dois servidores. A cidade é a do servidor do site, não a de quem visita. */
const DO_CAMINHO = ["authorization", IP_DA_VISITA, DE_QUEM_E_O_LEAD, "x-real-ip", "x-vercel-ip-city", "x-vercel-ip-country-region"];

const GIRUMO = `https://${PUBLIC_SITE_HOST}`;
/** Começo de endereço, com ou sem o host: nem pedaço de um caminho maior nem trecho codificado. */
const DA_RAIZ = String.raw`(?<![\w%./-])(https:\/\/[\w.:-]+)?\/`;
/** O que a página cita e mora na Girumo. No endereço da loja quem responde é o site dela, que não tem estes arquivos. */
const ARQUIVO_RE = new RegExp(String.raw`${DA_RAIZ}(?=_next\/image\?|fonts\/|api\/p\/media\/)`, "g");
const LINK_RE = new RegExp(String.raw`${DA_RAIZ}r\/([a-z0-9]+(?:-[a-z0-9]+)*)(?![\w/-])`, "g");

export const recusa = (status: number, error: string): Response => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

/** A loja dona da chave do pedido; null = 401. Chave torta nem vai ao banco. */
export async function lojaDaChave(req: Request, integracao: DepsDaFrente["integracao"]): Promise<string | null> {
  const chave = chaveDoCabecalho(req.headers.get("authorization"));
  return chave ? ((await integracao(hashDaChave(chave)))?.tenantId ?? null) : null;
}

export async function pelaFrente(req: Request, responder: (req: Request, frente?: Frente) => Promise<Response>, deps: DepsDaFrente = DEPS): Promise<Response> {
  const ip = req.headers.get(IP_DA_VISITA);
  if (ip === null || !isFirstPartyHost(hostnameFromHostHeader(req.headers.get("host")))) return responder(req);

  let site: string;
  let links: string | null;
  try {
    const tenantId = await lojaDaChave(req, deps.integracao);
    if (!tenantId) return recusa(401, "chave");
    if (!isIP(ip)) return recusa(400, "ip");
    const [doSite, deLinks] = await Promise.all([deps.dominio(tenantId, "site"), deps.dominio(tenantId, "links")]);
    if (doSite?.status !== "active") return recusa(409, "dominio");
    site = doSite.hostname;
    links = deLinks?.status === "active" ? deLinks.hostname : null;
  } catch {
    // Sem a mensagem: o erro do banco pode trazer o que foi procurado.
    console.error("[frente] loja não lida");
    return recusa(503, "erro");
  }
  return comEnderecos(await responder(comoNoDominio(req, site, ip), { leadDoSite: req.headers.get(DE_QUEM_E_O_LEAD) === "site" }), site, links);
}

/** O pedido como ele chegaria se o domínio da loja apontasse para cá. */
function comoNoDominio(req: Request, site: string, ip: string): Request {
  const url = new URL(req.url);
  url.protocol = "https:";
  url.hostname = site;
  url.port = "";
  const headers = new Headers(req.headers);
  for (const nome of DO_CAMINHO) headers.delete(nome);
  headers.set("host", site);
  headers.set("x-forwarded-for", ip);
  return new Request(url, { method: req.method, headers, body: req.body, ...(req.body ? { duplex: "half" } : {}) } as RequestInit);
}

/**
 * A resposta com o endereço certo do que não é do site da loja. Aqui, e não em cada modelo: o que um modelo novo citar já
 * sai certo, e o teste desenha todos.
 */
async function comEnderecos(resposta: Response, site: string, links: string | null): Promise<Response> {
  const daLoja = (origem: string | undefined) => !origem || origem === `https://${site}`;
  const raizDosLinks = links ? `https://${links}` : GIRUMO;
  const trocar = (texto: string): string =>
    texto
      .replace(ARQUIVO_RE, (achado: string, origem?: string) => (daLoja(origem) ? `${GIRUMO}/` : achado))
      .replace(LINK_RE, (achado: string, origem: string | undefined, slug: string) => (daLoja(origem) ? raizDosLinks + campaignLinkPath(raizDosLinks, slug) : achado));

  // Cópia: os cabeçalhos de `Response.redirect` não se mudam. `Headers` guarda cada `set-cookie` separado.
  const headers = new Headers(resposta.headers);
  // No endereço da Girumo a URL é a mesma para todas as lojas: só a chave as separa, e nenhum cache no caminho a lê.
  const guarda = headers.get("cache-control");
  if (guarda) headers.set("cache-control", guarda.replace(/\bpublic\b/, "private").replace(/,\s*s-maxage=\d+/, ""));
  const destino = headers.get("location");
  if (destino) headers.set("location", trocar(destino));
  if (!resposta.body || !/^(?:text\/html|application\/json)\b/.test(headers.get("content-type") ?? "")) {
    return new Response(resposta.body, { status: resposta.status, headers });
  }
  headers.delete("content-length");
  return new Response(trocar(await resposta.text()), { status: resposta.status, headers });
}

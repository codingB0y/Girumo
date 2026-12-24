import "server-only";

import { normalizarDominio } from "@/lib/chat/dominios";
import { chatsDoModelo, conteudoSeguro } from "@/lib/modelos/campos";
import { modeloPronto } from "@/lib/modelos/registro";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { paginasNoArDaLoja } from "@/lib/stores/site-paginas";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";

/**
 * A página pronta da loja como lugar onde o chat dela pode abrir (Jornada, M6).
 *
 * O host da Girumo é o mesmo para todas as lojas, então não entra na lista de sites de chat nenhum
 * (`normalizarDominio` o recusa). Aqui ele passa só para o chat que uma página `no_ar` DA MESMA LOJA usa, conferido no
 * banco a cada vez: `frame-ancestors` do documento e o `site` que a conversa informa. O domínio de links da loja vale
 * pela mesma regra, sem virar item da lista.
 *
 * Banco e registro entram por parâmetro para o teste trocá-los.
 */
const DEPS = {
  ligado: getSiteEnabled,
  paginasNoAr: paginasNoArDaLoja,
  /** O domínio de links ativo da loja, sem esquema; null sem ele. */
  linksDaLoja: async (tenantId: string): Promise<string | null> => {
    const d = await getCustomDomain(tenantId, "links");
    return d?.status === "active" ? d.hostname : null;
  },
  modelo: modeloPronto,
};
export type DepsDaPagina = typeof DEPS;

type DonoDoChat = { tenantId: string; publicId: string };

export async function paginaNoArUsaOChat(tenantId: string, publicId: string, deps: DepsDaPagina = DEPS): Promise<boolean> {
  const paginas = await deps.paginasNoAr(tenantId, publicId);
  const usa = paginas.some((p) => {
    const modelo = deps.modelo(p.modelo)?.modelo;
    return !!modelo && chatsDoModelo(modelo, conteudoSeguro(modelo, p.conteudo), p.escondidas).includes(publicId);
  });
  // A liberação só é lida quando há página: a maioria dos chats mora só no site da loja e custa uma consulta.
  return usa && (await deps.ligado(tenantId));
}

async function linksDaLoja(tenantId: string, deps: DepsDaPagina): Promise<string | null> {
  const host = await deps.linksDaLoja(tenantId);
  const limpo = host ? normalizarDominio(host) : null;
  return limpo ? `https://${limpo}` : null;
}

/** O que o `frame-ancestors` do chat ganha além da lista dele: a própria origem e o domínio de links, ou nada. */
export async function origensDasPaginas(chat: DonoDoChat, deps: DepsDaPagina = DEPS): Promise<string[]> {
  if (!(await paginaNoArUsaOChat(chat.tenantId, chat.publicId, deps))) return [];
  const links = await linksDaLoja(chat.tenantId, deps);
  return links ? ["'self'", links] : ["'self'"];
}

/**
 * O `site` que a conversa informou é uma página da loja? `propria` é a origem do pedido (a conversa e a API são do mesmo
 * host). Endereço que não é nenhum dos dois nem chega a ler as páginas.
 */
export async function siteDaPagina(chat: DonoDoChat, site: string, propria: string, deps: DepsDaPagina = DEPS): Promise<boolean> {
  if (site !== propria && site !== (await linksDaLoja(chat.tenantId, deps))) return false;
  return paginaNoArUsaOChat(chat.tenantId, chat.publicId, deps);
}

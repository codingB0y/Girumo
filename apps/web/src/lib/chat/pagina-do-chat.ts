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
 * banco a cada vez: `frame-ancestors` do documento e o `site` que a conversa informa. Os domínios próprios da loja (links e
 * site) valem pela mesma regra, sem virarem item da lista.
 *
 * Banco e registro entram por parâmetro para o teste trocá-los.
 */
const DEPS = {
  ligado: getSiteEnabled,
  paginasNoAr: paginasNoArDaLoja,
  /** Os domínios próprios ativos da loja (o de links e o do site), sem esquema. */
  dominiosDaLoja: async (tenantId: string): Promise<string[]> => {
    const dominios = await Promise.all([getCustomDomain(tenantId, "links"), getCustomDomain(tenantId, "site")]);
    return dominios.flatMap((d) => (d?.status === "active" ? [d.hostname] : []));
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

async function dominiosDaLoja(tenantId: string, deps: DepsDaPagina): Promise<string[]> {
  return (await deps.dominiosDaLoja(tenantId)).flatMap((host) => {
    const limpo = normalizarDominio(host);
    return limpo ? [`https://${limpo}`] : [];
  });
}

/** O que o `frame-ancestors` do chat ganha além da lista dele: a própria origem e os domínios próprios, ou nada. */
export async function origensDasPaginas(chat: DonoDoChat, deps: DepsDaPagina = DEPS): Promise<string[]> {
  if (!(await paginaNoArUsaOChat(chat.tenantId, chat.publicId, deps))) return [];
  return ["'self'", ...(await dominiosDaLoja(chat.tenantId, deps))];
}

/**
 * O `site` que a conversa informou é uma página da loja? `propria` é a origem do pedido (a conversa e a API são do mesmo
 * host). Endereço que não é nenhum dos dois nem chega a ler as páginas.
 */
export async function siteDaPagina(chat: DonoDoChat, site: string, propria: string, deps: DepsDaPagina = DEPS): Promise<boolean> {
  if (site !== propria && !(await dominiosDaLoja(chat.tenantId, deps)).includes(site)) return false;
  return paginaNoArUsaOChat(chat.tenantId, chat.publicId, deps);
}

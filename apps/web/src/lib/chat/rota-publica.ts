import "server-only";

import { documentoDoChat } from "@/lib/chat/documento";
import { ancestraisDoChat } from "@/lib/chat/dominios";
import { origensDasPaginas } from "@/lib/chat/pagina-do-chat";
import { ID_PUBLICO_RE } from "@/lib/chat/schema";
import type { DadosDoChat } from "@/lib/chat/tipos";
import { VALIDADE_DO_TOKEN_MS, assinarToken, lerToken } from "@/lib/chat/token";
import { VERSAO_DO_WIDGET } from "@/lib/chat/widget/versao.gerada";
import { hostnameFromHostHeader, isFirstPartyHost } from "@/lib/custom-domains/host";
import { APP_HOST } from "@/lib/domain-redirects";
import { cspDoChat } from "@/lib/security/csp";
import { chatParaTeste, chatPublicado, type ChatPublicado } from "@/lib/stores/chat-flows";

/**
 * `GET|HEAD /chat/<id>` — o documento que o carregador põe num iframe no site do cliente (plano
 * chat-do-site PR 4). Também abre direto, em página inteira.
 *
 * A CSP sai DAQUI, não do middleware: o `frame-ancestors` são os sites que aquele chat autorizou. O
 * documento não tem nada inline, então é o mesmo para toda visita e fica 60 s na CDN. Os outros
 * headers de segurança (`X-Content-Type-Options`, `Referrer-Policy`, HSTS) vêm da regra `/chat/:path*`
 * do next.config: um dono por header, para nenhum sair em dobro.
 *
 * Store, token e relógio entram por parâmetro para o teste trocá-los sem rede (o desenho de
 * `lib/bio/rota-publica.ts`).
 */
const DEPS = {
  publicado: chatPublicado,
  paraTeste: chatParaTeste,
  origensDasPaginas,
  lerToken,
  assinarToken,
  agora: (): Date => new Date(),
};
export type DepsDoDocumento = typeof DEPS;

const CACHE_PUBLICO = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";
/** O documento de teste mostra o rascunho e depende do token da query: nunca em cache compartilhado. */
const CACHE_DO_TESTE = "private, no-store";
const NINGUEM: readonly string[] = [];
/** A conversa de teste abre direto e na prévia do painel (PR 9), que mora em `app.`. */
const QUEM_EMBUTE_O_TESTE: readonly string[] = ["'self'", `https://${APP_HOST}`];

function cabecalho(cache: string, ancestrais: readonly string[], tipo = "text/html; charset=utf-8"): Record<string, string> {
  return {
    "content-type": tipo,
    "x-robots-tag": "noindex",
    "cache-control": cache,
    "content-security-policy": cspDoChat({ ancestrais }),
  };
}

/** Corpo vazio e `frame-ancestors 'none'`: dentro de um iframe o navegador nem desenha, e o carregador nunca recebe `pronto`. */
function naoEncontrado(cache: string): Response {
  return new Response(null, { status: 404, headers: cabecalho(cache, NINGUEM) });
}

/** O bloco `gw-dados`. Do destino vai só o tipo: o número da vendedora e o link do grupo só saem no `concluir`. */
function dadosDoDocumento(chat: ChatPublicado, token: string, teste: boolean): DadosDoChat {
  return {
    chat: chat.publicId,
    versao: teste ? 0 : chat.versao,
    token,
    teste,
    roteiro: chat.roteiro,
    aparencia: chat.aparencia,
    loja: chat.nomeDaLoja,
    destino: chat.ajustes.destino.tipo,
    abrirWhatsappSozinho: chat.ajustes.abrirWhatsappSozinho,
    reconhecerRetorno: chat.ajustes.reconhecerRetorno,
    horario: chat.ajustes.horario,
    pixel: chat.ajustes.pixel.navegador,
    privacidadeUrl: chat.ajustes.privacidadeUrl,
  };
}

export async function responderDocumento(req: Request, id: string, deps: DepsDoDocumento = DEPS): Promise<Response> {
  const tokenDeTeste = new URL(req.url).searchParams.get("teste");
  const teste = tokenDeTeste !== null;
  const cache = teste ? CACHE_DO_TESTE : CACHE_PUBLICO;
  try {
    // Só nos hosts do Girumo (o middleware já responde 404 no domínio do lojista; aqui é a segunda trava).
    // Fora do formato nem consulta: id inventado não vira chave de cache da store.
    if (!isFirstPartyHost(hostnameFromHostHeader(req.headers.get("host"))) || !ID_PUBLICO_RE.test(id)) {
      return naoEncontrado(cache);
    }
    const agora = deps.agora();
    let chat: ChatPublicado | null;
    if (teste) {
      // Token ruim NUNCA cai no publicado: a pessoa acharia que está testando e gravaria conversa de verdade.
      const lido = deps.lerToken(tokenDeTeste, agora);
      if (!lido || !lido.teste || lido.chat !== id) return naoEncontrado(cache);
      chat = await deps.paraTeste(id);
    } else {
      chat = await deps.publicado(id);
    }
    if (!chat || chat.publicId !== id) return naoEncontrado(cache);

    // No teste o documento devolve o token que o painel assinou, sem renovar: um link de teste vazado (log, print,
    // Referer) vence na hora marcada pelo painel em vez de se renovar a cada GET.
    const token = teste
      ? tokenDeTeste
      : deps.assinarToken({ chat: id, versao: chat.versao, teste: false, validade: new Date(agora.getTime() + VALIDADE_DO_TOKEN_MS) });
    const html = documentoDoChat(dadosDoDocumento(chat, token, teste), VERSAO_DO_WIDGET);
    if (teste) return new Response(html, { status: 200, headers: cabecalho(cache, QUEM_EMBUTE_O_TESTE) });
    // A leitura das páginas não pode derrubar o chat de quem o embute no próprio site: falhou, vale só a lista, e a
    // resposta não fica na CDN.
    let paginas: string[] = [];
    let guardar = cache;
    try {
      paginas = await deps.origensDasPaginas({ tenantId: chat.tenantId, publicId: id });
    } catch (e) {
      console.error(`[chat] ${id}: páginas da loja não lidas`, e instanceof Error ? e.message : "erro");
      guardar = "no-store";
    }
    return new Response(html, { status: 200, headers: cabecalho(guardar, [...ancestraisDoChat(chat.dominios), ...paginas]) });
  } catch (e) {
    // O id é público; o que veio fora do formato não vai para o log.
    console.error(`[chat] ${ID_PUBLICO_RE.test(id) ? id : "id fora do formato"}: documento não abriu`, e);
    return new Response("Não conseguimos abrir agora. Tente de novo em instantes.", {
      status: 503,
      headers: cabecalho("no-store", NINGUEM, "text/plain; charset=utf-8"),
    });
  }
}

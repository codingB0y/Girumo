import "server-only";

import { escapeHtml } from "@/lib/campaigns/entry-page";
import { firstForwardedIp } from "@/lib/campaigns/meta-capi";
import { hostnameFromHostHeader, isFirstPartyHost, RAIZ_DOMINIO, SITE_DOMINIO } from "@/lib/custom-domains/host";
import { textoAte } from "@/lib/chat/api-publica";
import { hashIp } from "@/lib/pages/analytics";
import { normalizeWhatsappBR } from "@/lib/pages/phone";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getActiveDomain, getActiveDomainTenant } from "@/lib/stores/custom-domains";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";

import { cadastrar, eventIdValido, sha256, type Cadastrado, type DepsDoCadastro } from "./cadastro";
import { ajustesDaLoja, lojaDoEndereco, mapaDaLoja, paginaPublicada } from "./cache";
import { caminhoValido } from "./caminho";
import { conteudoSeguro, UUID_RE } from "./campos";
import { conteudoNaVersao, modeloPronto } from "./registro";
import { acharLoja, lerLoja, type Loja } from "./rota-publica";

/**
 * `POST /api/p/site/cadastro`: o formulário de uma página-modelo (grupo VIP e quiz). A loja sai do endereço da página
 * (Girumo) ou do host (domínio de lojista), nunca do corpo; a campanha, do conteúdo publicado.
 *
 * Com JavaScript o corpo é JSON e a resposta leva o link e o pixel. Sem, é um formulário comum e a resposta é uma
 * página curta com o botão: redirecionar para o WhatsApp bateria na `form-action` da CSP.
 *
 * Modelo com `cadastro` (quiz): a pessoa segue na página. A campanha é opcional e o link nunca vai na resposta.
 */
const DEPS = {
  comBanco: () => USE_SUPABASE,
  lojaDoEndereco,
  donoDoHost: getActiveDomainTenant,
  dominio: getActiveDomain,
  ajustes: ajustesDaLoja,
  pagina: paginaPublicada,
  mapa: mapaDaLoja,
  limitar: checkRateLimit,
  modelo: modeloPronto,
  nucleo: undefined as DepsDoCadastro | undefined,
};
export type DepsDaRota = typeof DEPS;

const BYTES_MAX = 4096;
const WHATSAPP_DE_CELULAR_RE = /^\+55[1-9]{2}9\d{8}$/;
const MINUTO = 60_000;

const SEM_CACHE = { "cache-control": "no-store", "x-robots-tag": "noindex" };

function json(corpo: unknown, status = 200): Response {
  return Response.json(corpo, { status, headers: SEM_CACHE });
}

function pagina(titulo: string, miolo: string, status: number): Response {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${titulo}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;font:17px/1.5 system-ui,sans-serif;background:#f4f4f2;color:#1a1a1a;text-align:center}a{display:inline-block;margin-top:16px;padding:15px 24px;border-radius:12px;background:#0f7131;color:#fff;font-weight:700;text-decoration:none}</style></head><body><main><h1>${titulo}</h1>${miolo}</main></body></html>`;
  return new Response(html, { status, headers: { ...SEM_CACHE, "content-type": "text/html; charset=utf-8" } });
}

type Volta = { numero: () => Response; falha: (erro: string, frase: string, status: number) => Response };

/** Os erros na língua de quem chamou. `voltar` é o caminho da página, para o envio sem JavaScript. */
function respostas(querJson: boolean, voltar: string | null): Volta {
  const link = voltar ? `<a href="${escapeHtml(voltar)}">Voltar</a>` : "";
  return {
    numero: () => (querJson ? json({ error: "numero" }, 422) : pagina("Confira o número", `<p>Digite o DDD e os 9 dígitos do celular.</p>${link}`, 422)),
    falha: (erro, frase, status) => (querJson ? json({ error: erro }, status) : pagina("Não deu certo", `<p>${frase}</p>${link}`, status)),
  };
}

function pronto(querJson: boolean, c: Cadastrado | null): Response {
  if (querJson) return json(c ? { redirect: c.redirect, pixel: c.pixel, evento: c.evento, event_id: c.eventId } : { redirect: null, pixel: null, evento: "", event_id: "" });
  return c?.redirect
    ? pagina("Quase lá", `<p>Toque no botão para entrar no grupo.</p><a href="${escapeHtml(c.redirect)}">Entrar no grupo do WhatsApp</a>`, 200)
    : pagina("Recebido", "", 200);
}

function outraOrigem(origin: string | null, host: string): boolean {
  if (!origin) return false;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

function campos(texto: string, querJson: boolean): Record<string, string> | null {
  let bruto: unknown;
  try {
    bruto = querJson ? JSON.parse(texto) : Object.fromEntries(new URLSearchParams(texto));
  } catch {
    return null;
  }
  if (typeof bruto !== "object" || bruto === null || Array.isArray(bruto)) return null;
  return Object.fromEntries(Object.entries(bruto).filter((e): e is [string, string] => typeof e[1] === "string"));
}

/** A página do formulário: a que o script mandou ou o `Referer`, e só do mesmo host do pedido. */
function paginaDoPedido(corpo: Record<string, string>, req: Request, host: string): URL | null {
  try {
    const url = new URL(corpo.page_url || req.headers.get("referer") || "");
    return (url.protocol === "https:" || url.protocol === "http:") && url.host === host ? url : null;
  } catch {
    return null;
  }
}

/** `/s/<loja>/<caminho>` na Girumo, `/s/<caminho>` no domínio de links, `/<caminho>` no domínio do site. */
function pedacos(url: URL): { primeiro: string; caminho: string } | null {
  const inteiro = url.pathname.replace(/\/+$/, "") || "/";
  const [vazio, s, ...resto] = inteiro.split("/");
  const naGirumo = isFirstPartyHost(hostnameFromHostHeader(url.host));
  if (vazio !== "" || s !== "s") return naGirumo ? null : { primeiro: RAIZ_DOMINIO, caminho: inteiro };
  if (!naGirumo) return { primeiro: SITE_DOMINIO, caminho: `/${resto.join("/")}` };
  const [loja, ...caminho] = resto;
  return loja ? { primeiro: loja, caminho: `/${caminho.join("/")}` } : null;
}

async function lojaDaPagina(req: Request, { primeiro, caminho }: { primeiro: string; caminho: string }, deps: DepsDaRota): Promise<Loja | null> {
  if (primeiro !== RAIZ_DOMINIO) return acharLoja(req, primeiro, caminho, deps);
  const host = hostnameFromHostHeader(req.headers.get("host"));
  const dominio = await deps.dominio(host);
  return dominio?.purpose === "site" ? lerLoja(dominio.tenantId, "principal", host, deps) : null;
}

export async function receberCadastro(req: Request, deps: DepsDaRota = DEPS): Promise<Response> {
  const querJson = (req.headers.get("content-type") ?? "").includes("application/json");
  const semPagina = respostas(querJson, null);
  if (!deps.comBanco()) return semPagina.falha("indisponivel", "Tente de novo em instantes.", 503);

  const host = req.headers.get("host") ?? "";
  if (outraOrigem(req.headers.get("origin"), host)) return semPagina.falha("origem", "Abra a página e envie de novo.", 403);
  if (Number(req.headers.get("content-length") ?? "0") > BYTES_MAX) return semPagina.falha("corpo", "Envio grande demais.", 413);
  const texto = await textoAte(req, BYTES_MAX).catch(() => null);
  if (texto === null) return semPagina.falha("corpo", "Envio grande demais.", 413);
  const corpo = campos(texto, querJson);
  if (!corpo) return semPagina.falha("corpo", "Envio incompleto.", 400);

  // Honeypot: campo invisível preenchido é robô. Finge sucesso, sem dica.
  if (corpo.site?.trim()) return pronto(querJson, null);

  const url = paginaDoPedido(corpo, req, host);
  const partes = url && pedacos(url);
  // O "voltar" só sai de um caminho conferido: `//outro.com` não passa por `pedacos`.
  const volta = respostas(querJson, url && partes && caminhoValido(partes.caminho) ? url.pathname : null);
  const whatsapp = normalizeWhatsappBR(corpo.whatsapp ?? "");
  if (!whatsapp || !WHATSAPP_DE_CELULAR_RE.test(whatsapp)) return volta.numero();
  const semPaginaAchada = () => volta.falha("pagina", "Abra a página e envie de novo.", 404);
  if (!url || !partes || !caminhoValido(partes.caminho)) return semPaginaAchada();

  let tenantId = "";
  try {
    const ip = hashIp(req) ?? "sem-ip";
    const muitos = () => volta.falha("limite", "Muitas tentativas. Aguarde um pouco.", 429);
    // Antes de qualquer leitura: endereço inventado não vira consulta sem teto.
    if (await deps.limitar(`cadastro-ip-geral:${ip}`, 30, MINUTO)) return muitos();
    const loja = await lojaDaPagina(req, partes, deps);
    if (!loja || (Object.hasOwn(loja.mapa.paginas, partes.caminho) && loja.mapa.paginas[partes.caminho] === "pausada")) return semPaginaAchada();
    tenantId = loja.tenantId;

    if (await deps.limitar(`cadastro-ip:${tenantId}:${ip}`, 10, MINUTO)) return muitos();
    if (await deps.limitar(`cadastro:${tenantId}`, 300, MINUTO)) return muitos();

    const lida = await deps.pagina(tenantId, partes.caminho);
    const modelo = lida && deps.modelo(lida.modelo);
    const conteudo = modelo && conteudoNaVersao(modelo, lida.publicada.conteudo, lida.publicada.versaoDoModelo);
    if (!lida || !conteudo) return semPaginaAchada();
    const campanhaId = conteudo.campanha;
    const semCampanha = () => volta.falha("campanha", "Esta página ainda não tem grupo.", 409);
    const campanha =
      typeof campanhaId === "string" && UUID_RE.test(campanhaId) && Object.hasOwn(lida.grupos, campanhaId)
        ? { id: campanhaId, grupoSlug: lida.grupos[campanhaId] }
        : null;
    const noMeio = modelo.modelo.cadastro;
    if (!campanha && !noMeio) return semCampanha();

    // O cadastro mais novo leva o crédito da venda: ninguém troca o de um telefone à vontade. Estourou o teto, a pessoa
    // ainda entra no grupo, sem cadastro: assim ninguém trava o número de outra fora dele.
    if (await deps.limitar(`cadastro-tel:${tenantId}:${sha256(whatsapp).slice(0, 32)}`, 5, 60 * MINUTO)) {
      return pronto(querJson, noMeio || !campanha ? null : { redirect: `/r/${campanha.grupoSlug}`, pixel: null, evento: "", eventId: "" });
    }

    // Sem JavaScript não há id da página: o mesmo número na mesma página e hora é o mesmo envio.
    const eventId = eventIdValido(corpo.event_id)
      ? corpo.event_id
      : sha256(`${tenantId}|${lida.id}|${whatsapp}|${new Date().toISOString().slice(0, 13)}`).slice(0, 32);
    const feito = await cadastrar(
      {
        tenantId,
        campanha,
        naPagina: noMeio
          ? {
              paginaId: lida.id,
              pixel: loja.ajustes.rastreio.pixel,
              etiquetas: noMeio.etiquetas(conteudoSeguro(modelo.modelo, conteudo), corpo.respostas ?? "", loja.marca),
            }
          : null,
        pagina: url,
        referrer: corpo.referrer || null,
        whatsapp,
        eventId,
        cookie: req.headers.get("cookie"),
        userAgent: req.headers.get("user-agent")?.slice(0, 500) ?? "",
        ip: firstForwardedIp(req.headers.get("x-forwarded-for")),
        host,
      },
      deps.nucleo,
    );
    return feito ? pronto(querJson, feito) : semCampanha();
  } catch {
    // Só a loja: o erro do banco pode trazer a linha inteira.
    console.error(`[cadastro da página] ${tenantId}: não gravou`);
    return volta.falha("erro", "Tente de novo em instantes.", 500);
  }
}

/**
 * O pedido que o navegador diz ter vindo de outro site: `Sec-Fetch-Site` presente e diferente de `same-origin`, ou `Origin`
 * presente com host (e porta) diferente do `Host` do pedido. Sem nenhum dos dois (curl, teste, servidor), passa.
 *
 * Usam: o login, o cadastro, o pedido e a troca de senha pelo link, a troca de e-mail, o convite da loja e as portas do chat, que também exigem o `Origin`. Quem precisa de outra regra tem a sua:
 * `lib/rastreio/rota-publica.ts` (sem `Origin` olha o `Referer`, e compara sem a porta), `lib/modelos/cadastro-rota.ts` (só o
 * `Origin`), `lib/bio/toque.ts` e `lib/bling/homologacao-resposta.ts` (só o `Sec-Fetch-Site`).
 */
export function motivoDeOutroSite(req: Request): "sec-fetch-site" | "origin" | null {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return "sec-fetch-site";
  const origem = req.headers.get("origin");
  if (!origem) return null;
  return hostDe(origem) === (req.headers.get("host") ?? "").trim().toLowerCase() ? null : "origin";
}

/** `null` (iframe em sandbox) e lixo não têm host. */
function hostDe(origem: string): string | null {
  try {
    return new URL(origem).host;
  } catch {
    return null;
  }
}

/**
 * O 403 de uma rota de entrada ou de senha, ou null se o pedido pode seguir. Chamar antes de ler o corpo. O `error` aparece na tela; o
 * aviso mostra um engano, se houver, e por isso não leva IP nem e-mail.
 */
export function recusarOutroSite(req: Request, rota: "login" | "cadastro" | "esqueci a senha" | "senha nova" | "troca de e-mail" | "convite da loja"): Response | null {
  const motivo = motivoDeOutroSite(req);
  if (!motivo) return null;
  const origem = req.headers.get("origin");
  console.warn(`[auth] ${rota} recusado: pedido de outro site (${motivo}), origem ${origem ? hostDe(origem) || "ilegível" : "ausente"}`);
  return Response.json({ error: "Este pedido veio de outro site. Abra a página da Girumo e tente de novo." }, { status: 403 });
}

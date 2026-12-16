/**
 * HTML do documento do chat do site (`GET /chat/<id>`). Puro, para o `tsx --test` cobrir.
 *
 * Nada de inline: a CSP do documento (`cspDoChat`) não tem nonce nem 'unsafe-inline'. Entram um
 * `<link rel="stylesheet">`, um `<script src defer>` e o bloco `application/json` com os dados (dado,
 * não executa). Cor e letra da loja chegam pelo bloco e a conversa aplica por CSSOM. Texto de fora só
 * entra por `escapeHtml` (título) ou por `jsonParaBloco` (dados).
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";
import type { DadosDoChat } from "@/lib/chat/tipos";

/** Os 10 caracteres hex de `VERSAO_DO_WIDGET`. Fora disso o endereço não é montado. */
const VERSAO_RE = /^[0-9a-f]{10}$/;

/** U+2028 e U+2029 escritos por código: como caractere cru quebrariam a linha deste arquivo. */
const SEPARADORES = String.fromCharCode(0x2028, 0x2029);
const PERIGOSOS = new RegExp(`[<>&${SEPARADORES}]`, "g");

/**
 * JSON para dentro de `<script type="application/json">`. Sem `<` o texto não fecha o bloco
 * (`</script>`) nem abre comentário (`<!--`); `>` e `&` vão juntos por garantia, e os dois separadores
 * de linha porque o bloco pode um dia ser lido como JavaScript. `JSON.parse` devolve o mesmo valor.
 */
export function jsonParaBloco(valor: unknown): string {
  return JSON.stringify(valor).replace(PERIGOSOS, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export function documentoDoChat(d: DadosDoChat, versaoDoWidget: string): string {
  if (!VERSAO_RE.test(versaoDoWidget)) throw new Error("Versão do widget fora do formato.");
  const titulo = escapeHtml(d.aparencia.nome || d.loja || "Chat");
  return [
    "<!doctype html>",
    '<html lang="pt-BR">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    '<meta name="robots" content="noindex">',
    `<title>${titulo}</title>`,
    '<link rel="icon" href="data:,">',
    `<link rel="stylesheet" href="/chat/c.css?v=${versaoDoWidget}">`,
    "</head>",
    "<body>",
    '<div id="gw-raiz"></div>',
    "<noscript>Este chat precisa de JavaScript para funcionar.</noscript>",
    `<script type="application/json" id="gw-dados">${jsonParaBloco(d)}</script>`,
    `<script src="/chat/c.js?v=${versaoDoWidget}" defer></script>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

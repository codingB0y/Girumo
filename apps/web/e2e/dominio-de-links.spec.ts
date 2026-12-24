import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { abrir, abrirBanco, COMPUTADOR, GENTE, LINKS_DA_A, ROBO, semearDominios, TEM_BANCO, type Resposta } from "./dominio-cenario";

/**
 * O domínio de LINKS está em anúncio no ar: nada nele muda sem querer (Jornada, M14b). `dominio-de-links.gravado.json` foi
 * gravado com o código de ANTES do domínio do site (commit d42568e) e é comparado letra por letra: status, cabeçalhos,
 * cookies e corpo. Sai da comparação só o que muda a cada pedido (nonce, id do evento, chave da visita, data).
 *
 * Mudou de propósito? `GRAVAR_DOMINIO=1` regrava, e o diff do arquivo é o que a revisão lê. O tempo não dá para comparar
 * aqui: ver `system/jornada/M14b.md`. O `next start` junta dois CSP num só; na Vercel, conferir com `curl -sI`.
 */

const GRAVADO = path.join(process.cwd(), "e2e", "dominio-de-links.gravado.json");
type Pedido = [caminho: string, o?: { metodo?: string; ua?: string; cabecalhos?: Record<string, string> }];

const PEDIDOS: Pedido[] = [
  ["/"], ["/", { ua: GENTE }], ["/", { metodo: "HEAD" }], ["/", { metodo: "POST" }], ["/", { metodo: "OPTIONS" }], ["/?utm_source=x", { ua: GENTE }],
  ["/e2e-dom-pixel?utm_source=x&fbclid=y", { ua: GENTE }], ["/e2e-dom-pixel", { ua: COMPUTADOR }], ["/e2e-dom-pixel"],
  ["/e2e-dom-pixel", { metodo: "HEAD" }], ["/e2e-dom-pixel", { metodo: "POST" }], ["/e2e-dom-pixel", { metodo: "OPTIONS" }],
  ["/e2e-dom-vip", { ua: GENTE }], ["/e2e-dom-vip"], ["/e2e-dom-direto", { ua: GENTE }], ["/e2e-dom-direto"], ["/e2e-dom-dobrado"],
  ["/e2e-dom-direto", { ua: GENTE, cabecalhos: { cookie: "_gj=torto" } }],
  ["/r/e2e-dom-pixel", { ua: GENTE }], ["/r/e2e-dom-direto", { ua: GENTE }], ["/c/e2e-dom-direto", { ua: GENTE }], ["/r/nao-existe"], ["/r/com.ponto"],
  ["/e2e-dom-da-b", { ua: GENTE }], ["/r/e2e-dom-da-b"],
  ["/p/nao-existe"], ["/p/girumo-qa-wholesale"], ["/p/e2e-dom-lp"],
  ["/s"], ["/s/vip"], ["/s/nao-existe"], ["/s/antiga?a=1"], ["/s/_dominio/vip"], ["/s/_raiz"], ["/s/_raiz/vip"], ["/s/index.php"],
  ["/nao-existe"], ["/vip"], ["/antiga"], ["/so/mais/fundo"], ["/Maiuscula"], ["/so/mais/fundo", { metodo: "POST" }], ["/vip/"], ["/com%20espaco"],
  ["/painel"], ["/painel/x"], ["/login"], ["/admin"], ["/editor-preview"], ["/demo"], ["/bio/e2e-dominio-a"], ["/chat"], ["/chat/x"],
  ["/api/links"], ["/api/health"], ["/api/p/health"], ["/api/p/nao-existe/x"], ["/rastreio"], ["/rastreio/nao-existe"], ["/rastreio/a/b/c"],
  ["/index.php"], ["/a/b.html"], ["/robots.txt"], ["/sitemap.xml"], ["/favicon.ico"], ["/icon.svg"], ["/chat/w.js"], ["/j/t.js"], ["/manifest.webmanifest"],
];

const nome = ([caminho, o]: Pedido) =>
  [o?.metodo ?? "GET", caminho, o?.ua === GENTE ? "celular" : o?.ua === COMPUTADOR ? "computador" : "robô", o?.cabecalhos ? "com cookie" : ""].filter(Boolean).join(" ");

/** O que muda a cada pedido, a cada banco ou a cada build. */
function estavel(t: string): string {
  return t
    .replace(/nonce-[A-Za-z0-9+/]{16,}={0,2}/g, "nonce-N")
    .replace(/nonce="[A-Za-z0-9+/]{16,}={0,2}"/g, 'nonce="N"')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "UUID")
    .replace(/\bgr_[0-9a-f]{32}/g, "gr_C")
    .replace(/gs_[a-z0-9]{16}/g, "gs_C")
    .replace(/\b(_gjv?)=[^;]+/g, "$1=V")
    .replace(/([?&](?:amp;)?gv=)[^&"'\\]+/g, "$1V")
    .replace(/(visita|visitante|gv)":"[^"]+"/g, '$1":"V"');
}

const PELO_CAMINHO = new Set(["date", "connection", "keep-alive", "transfer-encoding", "content-length", "etag", "last-modified"]);

/**
 * A CSP da bio, do link e da LP é comparada inteira: é o que está nos anúncios. A do painel (404, arquivos) e a das páginas
 * prontas mudam por conta de outras telas; delas, importa que sejam elas.
 */
function politica(v: string): string {
  if (v.startsWith("default-src 'self'; script-src 'self' 'unsafe-inline'")) return "(a do painel)";
  return v.includes("style-src 'nonce-N'; img-src") ? "(a das páginas prontas)" : v;
}

function valor(nome: string, v: string): string {
  if (nome === "link") return "(do build)";
  return nome === "content-security-policy" ? politica(estavel(v)) : estavel(v);
}

function gravavel(r: Resposta) {
  const tipo = r.headers.find(([n]) => n === "content-type")?.[1] ?? "";
  // Arquivo e página do Next levam o nome dos pedaços do build, e o HTML de um modelo (`data-parte`) muda quando o modelo
  // melhora: deles, o texto não se compara.
  const doBuild = r.corpo.includes("/_next/") || r.corpo.includes('data-parte="') || /javascript|image|manifest/.test(tipo);
  return {
    status: r.status,
    headers: r.headers.filter(([n]) => !PELO_CAMINHO.has(n)).map(([n, v]) => `${n}: ${valor(n, v)}`).sort(),
    corpo: doBuild ? `(do build) ${/<title>[^<]*<\/title>/.exec(r.corpo)?.[0] ?? tipo}` : estavel(r.corpo).replace(/<lastmod>[^<]+/g, "<lastmod>D"),
  };
}
type Gravado = Record<string, ReturnType<typeof gravavel>>;

/**
 * A única diferença pedida: o HSTS de host de lojista não obriga mais HTTPS nos subdomínios dela, que não são nossos.
 */
const comODeAgora = (g: Gravado[string]): Gravado[string] => ({
  ...g,
  headers: g.headers.map((h) => h.replace(/^(strict-transport-security: max-age=31536000); includeSubDomains$/, "$1")),
});

test.use({ storageState: { cookies: [], origins: [] } });
test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)");
test.beforeAll(async () => void (await semearDominios(abrirBanco())));

test("cada resposta do domínio de links é a gravada antes do domínio do site", async () => {
  // A Jornada só espera 150 ms na primeira leitura de cada instância: aquece antes de comparar cookie.
  for (let i = 0; i < 3; i++) await abrir(LINKS_DA_A, "/e2e-dom-direto", { ua: GENTE });
  const agora: Gravado = {};
  for (const p of PEDIDOS) agora[nome(p)] = gravavel(await abrir(LINKS_DA_A, p[0], { ua: ROBO, ...p[1] }));
  if (process.env.GRAVAR_DOMINIO) {
    writeFileSync(GRAVADO, `${JSON.stringify(agora, null, 1)}\n`);
    return;
  }
  const antes = JSON.parse(readFileSync(GRAVADO, "utf8")) as Gravado;
  expect(Object.keys(agora).sort()).toEqual(Object.keys(antes).sort());
  for (const [pedido, resposta] of Object.entries(agora)) expect.soft(resposta, pedido).toEqual(comODeAgora(antes[pedido]));
});

import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { abrir, cabecalho, LINKS_DA_A, SITE_DA_A } from "./dominio-cenario";

/**
 * UMA CSP por resposta (Jornada, A1). Duas fontes põem CSP: as regras de `headers()` do next.config e o app (middleware ou
 * rota). Na Vercel as duas vão para o navegador, que passa a exigir as duas; o `next start` junta num cabeçalho só, e um
 * pedido comum não mostra o erro. Então as fontes são contadas em separado:
 * - a da configuração sai do `.next/routes-manifest.json`, com as regras que a Vercel usa: sem diferenciar maiúscula, `has` e
 *   `missing` de host, e a regra de baixo vence. O redirect interno (barra no fim) sai antes dos headers;
 * - a do app é a que o servidor de verdade mandou quando não é a da configuração (a dele passa por cima).
 * Não precisa de banco: quem decide a CSP do domínio de links é o caminho.
 */

type Condicao = { type: string; value: string };
type Regra = { regex: string; has?: Condicao[]; missing?: Condicao[]; headers: { key: string; value: string }[] };
type Manifesto = { headers: Regra[]; redirects: { regex: string; internal?: boolean }[] };

const CSP = "content-security-policy";
const casa = (regex: string, caminho: string) => new RegExp(regex, "i").test(caminho);

/** O que o next.config manda neste (host, caminho). Chaves em minúsculas. */
function daConfig(m: Manifesto, host: string, caminho: string): Map<string, string> {
  const saida = new Map<string, string>();
  if (m.redirects.some((r) => r.internal && casa(r.regex, caminho))) return saida;
  const vale = (c: Condicao) => {
    expect(c.type, "só há condição de host; outra pede um `vale` novo").toBe("host");
    return new RegExp(`^${c.value}$`).test(host);
  };
  for (const r of m.headers) {
    if (!casa(r.regex, caminho) || !(r.has ?? []).every(vale) || (r.missing ?? []).some(vale)) continue;
    for (const h of r.headers) saida.set(h.key.toLowerCase(), h.value);
  }
  return saida;
}

type Tipo = "painel" | "previa" | "nonce" | "seca" | "nenhuma";

function tipo(csp: string | undefined): Tipo {
  if (!csp) return "nenhuma";
  if (csp.includes("'nonce-")) return "nonce";
  if (csp.startsWith("default-src 'none'")) return "seca";
  return csp.includes("frame-ancestors 'self'") ? "previa" : "painel";
}

async function olhar(host: string, caminho: string) {
  const manifesto = JSON.parse(readFileSync(path.join(process.cwd(), ".next", "routes-manifest.json"), "utf8")) as Manifesto;
  const config = daConfig(manifesto, host, caminho);
  const resposta = await abrir(host, caminho);
  const noFio = cabecalho(resposta, CSP);
  const estatica = config.get(CSP);
  const doApp = noFio.filter((v) => v !== estatica);
  const politicas = [...(estatica ? [estatica] : []), ...doApp];
  return { config, politicas };
}

/** [caminho, CSP que vale, X-Frame-Options da configuração] */
type Caso = [string, Tipo, ("DENY" | "SAMEORIGIN" | null)?];

const LINKS: Caso[] = [
  ["/", "nonce"],
  // Link na raiz: `/<slug>` e os nomes do app com o mesmo formato.
  ["/vip", "nonce"], ["/grade-do-dia", "nonce"], ["/chat", "nonce"], ["/login", "nonce"], ["/signup", "nonce"], ["/lp", "nonce"],
  ["/admin", "nonce"], ["/painel", "nonce"], ["/s", "nonce"], ["/bio", "nonce"], ["/editor-previewx", "nonce", null],
  ["/editor-preview", "nonce", "SAMEORIGIN"], ["/rastreios", "nonce"], ["/apis", "nonce"],
  // A configuração compara sem diferenciar maiúscula; o link na raiz, não. O 404 leva a própria CSP.
  ["/Maiuscula", "seca"], ["/Vip-X", "seca"], ["/CHAT", "seca"], ["/Login", "seca"], ["/Editor-Preview", "seca", "SAMEORIGIN"],
  // Superfícies, rastreio e páginas-modelo: CSP com nonce do middleware.
  ["/r/x", "nonce"], ["/c/x", "nonce"], ["/p/x", "nonce"], ["/rastreio", "nonce"], ["/rastreio/x", "nonce"], ["/s/x", "nonce"],
  // O middleware não põe CSP nestes: fica a da configuração.
  ["/api", "painel"], ["/API", "painel"], ["/api/p/x", "painel"], ["/api/links", "painel"], ["/demo", "painel"], ["/Demo", "painel"],
  ["/so/mais/fundo", "painel"], ["/com.ponto", "painel"], ["/com%20espaco", "painel"], ["/nao_existe", "painel"],
  // Sem CSP desde antes (404 em texto ou redirect de barra no fim): ver system/jornada/A1-csp-dos-links.md.
  ["/p", "nenhuma"], ["/r", "nenhuma"], ["/c", "nenhuma"], ["/R", "nenhuma"], ["/S", "nenhuma"], ["/Bio", "nenhuma"],
  ["/Rastreio", "nenhuma"], ["/rastreio/a/b/c", "nenhuma"], ["/bio/x", "nenhuma"], ["/chat/x", "nenhuma", null],
  ["/editor-preview/x", "nenhuma", null], ["/vip/", "nenhuma", null], ["/editor-preview/", "nenhuma", null], ["/s/", "nenhuma", null],
];

const GIRUMO: Caso[] = [
  ["/", "painel"], ["/vip", "painel"], ["/chat", "painel"], ["/login", "painel"], ["/painel", "painel"], ["/demo", "painel"],
  ["/Maiuscula", "painel"], ["/api/links", "painel"], ["/api/p/x", "painel"], ["/so/mais/fundo", "painel"],
  ["/editor-preview", "previa", "SAMEORIGIN"], ["/Editor-Preview", "previa", "SAMEORIGIN"],
  ["/s", "nonce"], ["/bio", "nonce"], ["/r/x", "nonce"], ["/c/x", "nonce"], ["/p/x", "nonce"], ["/rastreio", "nonce"],
  ["/s/x", "nonce"], ["/p", "nonce"], ["/r", "nonce"], ["/c", "nonce"], ["/vip/", "nenhuma", null],
];

for (const [nome, host, casos, hsts] of [
  ["de links", LINKS_DA_A, LINKS, "max-age=31536000"],
  ["do Girumo", "www.girumo.com.br", GIRUMO, "max-age=31536000; includeSubDomains"],
] as const) {
  test(`no domínio ${nome}, cada caminho tem a CSP esperada, e uma só`, async () => {
    for (const [caminho, esperada, moldura] of casos) {
      const { config, politicas } = await olhar(host, caminho);
      expect.soft(politicas.map(tipo), `${caminho}: CSP`).toEqual(esperada === "nenhuma" ? [] : [esperada]);
      // Os outros headers da configuração não mudam. Caminho sem moldura declarada: DENY, ou nada no redirect interno.
      if (moldura !== undefined) expect.soft(config.get("x-frame-options") ?? null, `${caminho}: X-Frame-Options`).toBe(moldura);
      else if (config.size && !/^\/chat\//i.test(caminho)) {
        expect.soft(config.get("x-frame-options"), `${caminho}: X-Frame-Options`).toBe("DENY");
        expect.soft(config.get("strict-transport-security"), `${caminho}: HSTS`).toBe(hsts);
      }
    }
  });
}

test("no domínio do site, a configuração não põe CSP: só a rota ou o middleware", async () => {
  for (const [caminho] of LINKS) {
    const { config, politicas } = await olhar(SITE_DA_A, caminho);
    expect.soft(config.get(CSP), `${caminho}: CSP da configuração`).toBeUndefined();
    expect.soft(politicas.length, `${caminho}: fontes`).toBeLessThanOrEqual(1);
  }
});

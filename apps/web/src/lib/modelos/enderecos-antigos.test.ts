import assert from "node:assert/strict";
import { test } from "node:test";

import { ENDERECOS_MAX, planejarEnderecos } from "./enderecos-antigos";

const HOST = "loja-exemplo.com.br";
const planejar = (lista: string, existentes: Record<string, string> = {}, noAr: string[] = [], links: string[] = []) =>
  planejarEnderecos(lista, { hostname: HOST, existentes, noAr: new Set(noAr), links: new Set(links) });
const gravar = (...a: Parameters<typeof planejar>) => {
  const p = planejar(...a);
  assert.ok(p.ok, p.ok ? "" : p.motivo);
  return Object.fromEntries(p.gravar.map(({ de, para }) => [de, para]));
};
function recusa(re: RegExp, linha: number | null, ...a: Parameters<typeof planejar>) {
  const p = planejar(...a);
  assert.equal(p.ok, false, a[0]);
  if (p.ok) return;
  assert.match(p.motivo, re, a[0]);
  assert.equal(p.linha, linha, a[0]);
}

test("lê vírgula, ponto e vírgula, seta, tabulação de planilha e espaço; linha vazia não conta", () => {
  assert.deepEqual(gravar("/a.html, /vip\n\n/b;/vip\r\n/g -> /\n/d,x\t/vip\n/e /vip\n"), { "/a.html": "/vip", "/b": "/vip", "/g": "/", "/d,x": "/vip", "/e": "/vip" });
});

test("o antigo entra letra por letra, como o navegador pede: maiúscula fica, acento vira %C3, barra do fim sai", () => {
  assert.deepEqual(gravar("/Produtos/Grupo.ASPX, /vip\n/coleção/, /vip\n/a%c3%a7, /vip\n//duas//barras, /vip".replace("//duas", "/x//duas")), {
    "/Produtos/Grupo.ASPX": "/vip",
    "/cole%C3%A7%C3%A3o": "/vip",
    "/a%C3%A7": "/vip",
    "/x/duas/barras": "/vip",
  });
});

test("endereço inteiro vale se for do domínio da loja, com ou sem www; de fora, nunca", () => {
  assert.deepEqual(gravar(`https://www.${HOST}/velha, https://${HOST}/vip`), { "/velha": "/vip" });
  for (const fora of ["https://outra.com.br/x", "//outra.com.br/x", "/\\outra.com.br", `https://${HOST}.outra.com/x`, `https://${HOST}@outra.com/x`, `https://${HOST}:8443/x`, "javascript:alert(1)", "vip", `links.${HOST}/x`]) {
    recusa(/precisam ser do domínio/, 1, `/velha, ${fora}`);
    recusa(/precisam ser do domínio/, 1, `${fora}, /vip`);
  }
});

test("o destino é sempre o final: a lista nova e a que já existia nunca dão dois saltos", () => {
  assert.deepEqual(gravar("/a, /b\n/b, /d"), { "/a": "/d", "/b": "/d" });
  // O que já existia é corrigido junto; o que não muda não é regravado.
  assert.deepEqual(gravar("/b, /d", { "/a": "/b", "/z": "/y" }), { "/b": "/d", "/a": "/d" });
  assert.deepEqual(gravar("/novo, /a", { "/a": "/b" }), { "/novo": "/b" });
  assert.deepEqual(gravar("/a, /b", { "/a": "/b" }), {});
});

test("com página no ar no caminho, a corrente para nela", () => {
  assert.deepEqual(gravar("/velha, /vip", { "/vip": "/outra" }, ["/vip"]), { "/velha": "/vip" });
  recusa(/Já existe uma página no ar em \/vip/, 1, "/vip, /", {}, ["/vip"]);
});

test("círculo derruba a lista inteira e diz a linha", () => {
  recusa(/dá a volta/, 2, "/ok, /vip\n/a, /b\n/b, /a");
  recusa(/dá a volta/, 1, "/b, /a", { "/a": "/b" });
  assert.deepEqual(gravar("/, /\n/a, /b"), { "/a": "/b" }, "o mesmo endereço dos dois lados é só pulado");
});

test("recusa dizendo a linha: formato, ? e #, destino torto ou do sistema, repetido com outro destino, teto", () => {
  recusa(/separados por vírgula/, 2, "/a, /b\n/sozinho");
  recusa(/separados por vírgula/, 1, "/a, /b, /c");
  recusa(/depois de \?/, 1, "/index.php?id=3, /vip");
  recusa(/depois de \?/, 1, "/a, /vip#x");
  recusa(/letra minúscula/, 1, "/a, /Vip");
  recusa(/usado pelo sistema/, 1, "/a, /r/vip");
  recusa(/não dá para redirecionar/, 1, "/p/123, /vip");
  recusa(/300 caracteres/, 1, `/${"a".repeat(300)}, /vip`);
  recusa(/já está na linha 1/, 2, "/a, /b\n/a, /d");
  assert.deepEqual(gravar("/a, /b\n/a, /b"), { "/a": "/b" });
  recusa(/pelo menos um/, null, " \n");
  const cheia = Object.fromEntries(Array.from({ length: ENDERECOS_MAX }, (_, i) => [`/v${i}`, "/"]));
  recusa(/seriam 501/, null, "/a, /b", cheia);
  assert.deepEqual(gravar("/v1, /b", cheia), { "/v1": "/b" });
});

test("recusa o que nunca seria lido: arquivo do sistema, link de campanha e acento em latin-1", () => {
  for (const de of ["/sitemap.xml", "/robots.txt", "/favicon.ico", "/demo"]) recusa(/usado pelo sistema/, 1, `${de}, /vip`);
  recusa(/já é um link de campanha/, 2, "/a, /vip\n/promo, /vip", {}, [], ["promo"]);
  recusa(/não abre mais/, 1, "/produ%E7%E3o.asp, /vip");
});

test("endereço antigo encoberto por página não trava a lista: sai do banco quando a página é o destino", () => {
  const p = planejar("/velha, /promo", { "/promo": "/velha", "/outra": "/x" }, ["/promo"]);
  assert.deepEqual(p, { ok: true, gravar: [{ de: "/velha", para: "/promo" }], apagar: ["/promo"] });
});

test("endereço mantido conta como página no ar: não se redireciona, quem aponta para ele para ali, e a linha dele nunca é apagada", () => {
  const mantido = "/comprar/kit-exemplo";
  recusa(/Já existe uma página no ar em \/comprar\/kit-exemplo/, 1, `${mantido}, /vip`, {}, [mantido]);
  const p = planejar(`/velho, ${mantido}`, { "/a": "/velho" }, [mantido]);
  assert.deepEqual(p, { ok: true, gravar: [{ de: "/velho", para: mantido }, { de: "/a", para: mantido }], apagar: [] });
});

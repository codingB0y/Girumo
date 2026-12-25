import assert from "node:assert/strict";
import { test } from "node:test";

import { conferirEndereco, hostsDaLoja, ipPublico } from "./endereco";

const hosts = (...d: string[]) => [...hostsDaLoja(d)].sort();

test("o domínio da loja vale por ele, pelo de cima e pelo www do de cima", () => {
  assert.deepEqual(hosts("links.loja.com.br"), ["links.loja.com.br", "loja.com.br", "www.loja.com.br"]);
  assert.deepEqual(hosts("a.b.loja.com.br"), ["a.b.loja.com.br", "b.loja.com.br", "www.b.loja.com.br"]);
  assert.deepEqual(hosts("www.loja.com.br"), ["loja.com.br", "www.loja.com.br"]);
});

test("nunca sobe até o sufixo público", () => {
  for (const h of ["loja.com.br", "loja.ind.br", "loja.duckdns.org", "loja.github.io", "loja.myshopify.com"]) {
    assert.deepEqual(hosts(h), [h], h);
  }
});

test("do Girumo, IP, localhost, nome interno e sufixo desconhecido não entram", () => {
  for (const h of ["x.vercel.app", "links.girumo.com.br", "girumo.com.br", "127.0.0.1", "10.0.0.1", "::1", "localhost", "intranet", "loja.local", "api.loja.internal", "com.br", "duckdns.org", ""]) {
    assert.deepEqual(hosts(h), [], h);
  }
});

const daLoja = hostsDaLoja(["links.loja.com.br", "links.xn--lja-gna.com.br"]);
const conferir = (u: string) => conferirEndereco(u, daLoja);
const erro = (u: string) => {
  const r = conferir(u);
  return r.ok ? "ok" : r.erro;
};

test("endereço da loja: https, porta padrão e host exato", () => {
  for (const u of ["https://loja.com.br/a.jpg", "https://LOJA.com.BR/a.jpg", "https://www.loja.com.br:443/a.jpg?v=1", "https://lója.com.br/a.jpg"]) {
    assert.equal(erro(u), "ok", u);
  }
  const r = conferir("https://LOJA.com.br:443/a.jpg");
  assert.equal(r.ok && r.url.href, "https://loja.com.br/a.jpg");
});

test("outro esquema, porta, usuário ou endereço ilegível", () => {
  for (const u of [
    "http://loja.com.br/a.jpg", "data:image/png;base64,AAAA", "file:///etc/passwd", "ftp://loja.com.br/a.jpg", "https://loja.com.br:8443/a.jpg",
    "https://loja.com.br@evil.com/a.jpg", "https://u:s@loja.com.br/a.jpg", "https://u@loja.com.br/a.jpg", "loja.com.br/a.jpg", "/a.jpg", "",
  ]) {
    assert.equal(erro(u), "endereco", u);
  }
});

test("host que não é da loja, mesmo disfarçado", () => {
  for (const u of [
    "https://evil.com/a.jpg", "https://evil.com\\@loja.com.br/a.jpg", "https:\\\\evil.com\\a.jpg", "https://loja.com.br./a.jpg", "https://loja.com.br.evil.com/a.jpg",
    "https://cdn.loja.com.br/a.jpg", "https://2130706433/a.jpg", "https://0x7f.0.0.1/a.jpg", "https://0177.0.0.1/a.jpg", "https://[::1]/a.jpg", "https://127.0.0.1/a.jpg",
  ]) {
    assert.equal(erro(u), "host_de_fora", u);
  }
});

test("mesmo na lista, IP e host do Girumo são recusados", () => {
  const lista = new Set(["127.0.0.1", "[::1]", "links.girumo.com.br"]);
  for (const h of lista) assert.deepEqual(conferirEndereco(`https://${h}/a.jpg`, lista), { ok: false, erro: "host_de_fora" }, h);
});

test("só IP público", () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "200.160.2.3", "100.63.255.255", "100.128.0.1", "172.32.0.1", "2001:4860:4860::8888", "2804:14c::1", "2001:200::1"]) {
    assert.equal(ipPublico(ip), true, ip);
  }
  for (const ip of [
    "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.0.0.1", "192.0.2.1", "192.88.99.1", "192.168.0.1",
    "198.18.0.1", "198.19.255.255", "198.51.100.1", "203.0.113.1", "224.0.0.1", "240.0.0.1", "255.255.255.255",
    "::", "::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::808:808", "fc00::1", "fd12::1", "fe80::1", "ff02::1", "2001::1", "2001:1ff::1", "2001:db8::1", "2002:7f00:1::", "3fff::1",
    "loja.com.br", "", "999.1.1.1",
  ]) {
    assert.equal(ipPublico(ip), false, ip);
  }
});

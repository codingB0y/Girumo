import assert from "node:assert/strict";
import { test } from "node:test";

import { classificarEntrada, postadoEmGrupo } from "./entrada";
import { linkParaPostar, LUGARES } from "./link-para-postar";
import { entradaDaUrl } from "./medidor/visita";

const MEDIDOS = ["loja-exemplo.com.br", "www.loja-exemplo.com.br", "links.loja-exemplo.com.br", "www.girumo.com.br"];
const pronto = (colado: string, marca = "src=wa") => {
  const r = linkParaPostar(colado, marca, MEDIDOS);
  assert.ok("link" in r, `${colado}: ${"erro" in r ? r.erro : ""}`);
  return r.link;
};
const recusa = (colado: string) => {
  const r = linkParaPostar(colado, "src=wa", MEDIDOS);
  return "erro" in r ? r.erro : assert.fail(`${colado}: virou ${r.link}`);
};
/** Como a etiqueta e o servidor leem a visita que chega por este endereço. */
const chega = (href: string, referrer = "") => {
  const { canal, tipo } = classificarEntrada(entradaDaUrl(href, referrer, "site")!);
  return `${canal} ${tipo}`;
};

const ONDE_APARECE: Record<string, string> = {
  "WhatsApp: conversa ou status": "WhatsApp grupo",
  "WhatsApp: grupo": "WhatsApp grupo",
  "Instagram: bio, story ou direct": "Instagram organico",
  Facebook: "Facebook organico",
  TikTok: "TikTok organico",
};

test("cada lugar chega no funil com o canal do nome dele, também com o que o aplicativo põe no link", () => {
  assert.deepEqual(LUGARES.map((l) => l.nome), Object.keys(ONDE_APARECE));
  for (const { nome, marca } of LUGARES) {
    const link = pronto("https://loja-exemplo.com.br/catalogo", marca);
    for (const [href, referrer] of [
      [link, ""],
      [`${link}&fbclid=IwAR0abc`, ""],
      [`${link}&fbclid=IwAR0abc`, "https://l.instagram.com/"],
      [link, "https://l.wl.co/"],
      [link, "https://www.google.com/"],
    ]) assert.equal(chega(href, referrer), ONDE_APARECE[nome], `${nome}: ${href} de ${referrer || "lugar nenhum"}`);
    assert.ok(nome.startsWith(ONDE_APARECE[nome].split(" ")[0]), nome);
  }
  assert.equal(chega("https://loja-exemplo.com.br/catalogo"), "Direto direto");
});

test("na venda, só o link de grupo diz que a pessoa veio de um grupo", () => {
  const dizGrupo = LUGARES.filter(({ marca }) => {
    const { u } = entradaDaUrl(pronto("https://loja-exemplo.com.br/catalogo", marca), "", "site")!;
    return postadoEmGrupo(u?.s, u?.m);
  });
  assert.deepEqual(dizGrupo.map((l) => l.nome), ["WhatsApp: grupo"]);
});

test("a origem que já estava no link sai inteira: fica só a do lugar", () => {
  const deAntes = [
    "utm_source=ig", "utm_medium=paid", "utm_campaign=Natal", "utm_term=120210000000000001", "utm_content=Foto|120210000000000002", "utm_id=1",
    "src=ads-natal", "source=x", "origem=grupo", "fbclid=a", "gclid=b", "gbraid=c", "wbraid=d", "ttclid=e", "ad_id=120210000000000002", "UTM_Source=y",
    `gv=${"a".repeat(26)}.${"b".repeat(26)}.abc.def`, "ig=abcdefghij_-",
  ];
  const suja = `https://loja-exemplo.com.br/catalogo?${deAntes.join("&")}`;
  assert.equal(chega(suja), "Instagram pago");
  for (const { marca } of LUGARES) assert.equal(pronto(suja, marca), `https://loja-exemplo.com.br/catalogo?${marca}`);
  // Um de cada vez, para nenhum depender do outro.
  for (const p of deAntes) assert.equal(pronto(`https://loja-exemplo.com.br/?${p}&cor=azul`), "https://loja-exemplo.com.br/?cor=azul&src=wa", p);
  assert.equal(pronto("https://loja-exemplo.com.br/?utm%5Fsource=ig"), "https://loja-exemplo.com.br/?src=wa");
});

test("o resto do endereço fica como a loja colou", () => {
  for (const [colado, link] of [
    ["https://loja-exemplo.com.br", "https://loja-exemplo.com.br/?src=wa"],
    ["loja-exemplo.com.br/catalogo", "https://loja-exemplo.com.br/catalogo?src=wa"],
    ["  HTTP://WWW.Loja-Exemplo.com.br/Kit/  ", "https://www.loja-exemplo.com.br/Kit/?src=wa"],
    ["https://loja-exemplo.com.br/busca?q=blusa%20azul&novo&q=2&loja_origem=sul", "https://loja-exemplo.com.br/busca?q=blusa%20azul&novo&q=2&loja_origem=sul&src=wa"],
    ["https://loja-exemplo.com.br/blog/post#como-comprar", "https://loja-exemplo.com.br/blog/post?src=wa#como-comprar"],
    ["https://loja-exemplo.com.br/?gv=da-loja", "https://loja-exemplo.com.br/?gv=da-loja&src=wa"],
    ["Oi! Olha o catálogo: https://loja-exemplo.com.br/catalogo\nQualquer coisa me chama", "https://loja-exemplo.com.br/catalogo?src=wa"],
    ["Olha o catálogo (*https://loja-exemplo.com.br/catalogo*).", "https://loja-exemplo.com.br/catalogo?src=wa"],
    ["https://links.loja-exemplo.com.br/r/vip", "https://links.loja-exemplo.com.br/r/vip?src=wa"],
    ["https://www.girumo.com.br/s/loja-exemplo/vip", "https://www.girumo.com.br/s/loja-exemplo/vip?src=wa"],
  ]) assert.equal(pronto(colado), link);
  // Marcar de novo troca o lugar.
  assert.equal(pronto(pronto("loja-exemplo.com.br", LUGARES[2].marca), LUGARES[1].marca), "https://loja-exemplo.com.br/?src=grupo");
});

test("vazio, torto ou de fora: não copia nada e diz o que fazer", () => {
  assert.match(recusa("  \n "), /^Cole primeiro/);
  for (const torto of ["olha isso", "https://", "javascript:alert(1)", "loja-exemplo.com.br:porta"]) assert.match(recusa(torto), /não é um endereço/, torto);
  for (const fora of [
    "https://wa.me/5511900000000", "instagram.com/loja", "https://app.girumo.com.br/painel/pages", "seguro.loja-exemplo.com.br/r/ABC", "catalogo",
    "https://loja-exemplo.com.br.outra.com/", "https://loja-exemplo.com.br:8080/", "ftp://loja-exemplo.com.br/x", "whatsapp://send?text=oi",
    "mailto:oi@outra.com.br",
  ]) assert.match(recusa(fora), /não está entre os sites da loja.*“Sites autorizados”/, fora);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { classificarEntrada, numerosDoLink, postadoEmGrupo, type EntradaClassificada } from "./entrada";
import type { EntradaDaVisita } from "./pacote";

const entrada = (o: Partial<EntradaDaVisita> = {}): EntradaDaVisita => ({ w: "site", h: "www.lojaexemplo.com.br", p: "/", ...o });
const ler = (o: Partial<EntradaDaVisita>) => classificarEntrada(entrada(o));
const VAZIA: EntradaClassificada = {
  canal: "Direto", tipo: "direto", campanha: null, conjunto: null, anuncio: null, anuncioId: null, palavra: null,
};

test("canal e tipo dos links do dia a dia", () => {
  const fb = { fbclid: "abc" };
  const casos: [string, Partial<EntradaDaVisita>, string, string][] = [
    // Anúncio da Meta.
    ["ig pago", { u: { s: "ig", m: "paid" }, x: fb }, "Instagram", "pago"],
    ["fb pago", { u: { s: "fb", m: "paid" }, x: fb }, "Facebook", "pago"],
    ["an pago", { u: { s: "an", m: "paid" }, x: fb }, "Meta", "pago"],
    ["th pago", { u: { s: "th", m: "paid" }, x: fb }, "Threads", "pago"],
    ["anúncio de clique para WhatsApp continua pago", { u: { s: "wa", m: "paid" }, x: fb }, "WhatsApp", "pago"],
    ["meta pago com fbclid", { u: { s: "meta", m: "paid" }, x: fb }, "Meta", "pago"],
    ["meta pago sem fbclid", { u: { s: "meta", m: "paid" } }, "Meta", "pago"],
    ["meta pago refinado pelo referrer", { u: { s: "meta", m: "paid" }, x: fb, r: "l.instagram.com" }, "Instagram", "pago"],
    ["meta sem meio", { u: { s: "meta" } }, "Meta", "organico"],
    ["meta sem meio, com fbclid", { u: { s: "meta" }, x: fb }, "Meta", "indefinido"],
    ["macro da Meta sem trocar", { u: { s: "{{site_source_name}}", m: "paid" } }, "Meta", "pago"],
    ["só fbclid", { x: fb }, "Meta", "indefinido"],
    ["ig social", { u: { s: "ig", m: "social" } }, "Instagram", "organico"],
    // Google.
    ["google cpc com gclid", { u: { s: "google", m: "cpc" }, x: { gclid: "g" } }, "Google", "pago"],
    ["gclid sozinho", { x: { gclid: "g" } }, "Google", "pago"],
    ["gbraid sozinho", { x: { gbraid: "g" } }, "Google", "pago"],
    ["wbraid sozinho", { x: { wbraid: "g" } }, "Google", "pago"],
    ["busca do Google sem parâmetro", { r: "www.google.com.br" }, "Google", "organico"],
    ["google-perfil", { u: { s: "google-perfil" } }, "Google", "organico"],
    ["google-ads conhecida inteira", { u: { s: "google-ads", m: "cpc" } }, "Google", "pago"],
    ["ttclid sozinho", { x: { ttclid: "t" } }, "TikTok", "pago"],
    // Bio.
    ["bio", { u: { s: "bio" } }, "Instagram", "organico"],
    ["bio-ofertas", { u: { s: "bio-ofertas" } }, "Instagram", "organico"],
    ["bio-ofertas com fbclid e sem meio", { u: { s: "bio-ofertas" }, x: fb }, "Instagram", "organico"],
    ["bio_vip", { u: { s: "BIO_vip" }, x: fb }, "Instagram", "organico"],
    ["bio no Facebook", { u: { s: "bio" }, r: "m.facebook.com", x: fb }, "Facebook", "organico"],
    ["bio no TikTok", { u: { s: "bio-ofertas" }, r: "www.tiktok.com" }, "TikTok", "organico"],
    ["bio com referrer que não é rede", { u: { s: "bio" }, r: "blogexemplo.com.br" }, "Instagram", "organico"],
    ["bio com referrer da própria loja", { u: { s: "bio" }, r: "vip.lojaexemplo.com.br", h: "lojaexemplo.com.br" }, "Instagram", "organico"],
    ["biomassa não é bio", { u: { s: "biomassa" } }, "biomassa", "organico"],
    // Grupo e conversa.
    ["grupo", { u: { s: "grupo" } }, "WhatsApp", "grupo"],
    ["grupo-ofertas", { u: { s: "grupo-ofertas" } }, "WhatsApp", "grupo"],
    ["grupo-ofertas com fbclid", { u: { s: "grupo-ofertas" }, x: fb }, "WhatsApp", "grupo"],
    ["grupo pago", { u: { s: "grupo-ofertas", m: "paid" } }, "WhatsApp", "pago"],
    ["whatsapp com meio grupo", { u: { s: "whatsapp", m: "grupo" } }, "WhatsApp", "grupo"],
    ["whatsapp com meio privado", { u: { s: "whatsapp", m: "Privado" } }, "WhatsApp", "grupo"],
    ["só o meio grupo", { u: { m: "grupo" } }, "WhatsApp", "grupo"],
    ["meio grupo em outra rede", { u: { s: "facebook", m: "grupo" } }, "Facebook", "grupo"],
    ["wa sem meio", { u: { s: "wa" } }, "WhatsApp", "grupo"],
    ["wa sem meio, com fbclid", { u: { s: "wa" }, x: fb }, "WhatsApp", "grupo"],
    ["referrer do WhatsApp", { r: "web.whatsapp.com" }, "WhatsApp", "grupo"],
    ["link tocado no WhatsApp", { r: "l.wl.co" }, "WhatsApp", "grupo"],
    ["meio grupo com gclid", { u: { m: "grupo" }, x: { gclid: "g" } }, "Google", "pago"],
    // O próprio chat, e o resto.
    ["chat-girumo", { u: { s: "chat-girumo" } }, "Direto", "direto"],
    ["chat-girumo com referrer", { u: { s: "Chat-Girumo" }, r: "l.instagram.com", x: fb }, "Direto", "direto"],
    ["chatgpt.com", { u: { s: "chatgpt.com" } }, "ChatGPT", "organico"],
    ["link sem nada", {}, "Direto", "direto"],
    ["referrer da própria loja", { r: "lojaexemplo.com.br" }, "Direto", "direto"],
    ["outro site", { r: "blogexemplo.com.br" }, "blogexemplo.com.br", "organico"],
    // Fonte com sufixo.
    ["ig_stories", { u: { s: "ig_stories" } }, "Instagram", "organico"],
    ["ig-stories com fbclid segue indefinido", { u: { s: "ig-stories" }, x: fb }, "Instagram", "indefinido"],
    ["fb-post", { u: { s: "fb-post" } }, "Facebook", "organico"],
    ["wa-status", { u: { s: "wa-status" } }, "WhatsApp", "grupo"],
    ["instagram-reels pago", { u: { s: "instagram-reels", m: "paid" } }, "Instagram", "pago"],
    ["an-qualquer não é Meta", { u: { s: "an-qualquer" } }, "an-qualquer", "organico"],
    ["tt-exemplo não é TikTok", { u: { s: "tt-exemplo" } }, "tt-exemplo", "organico"],
    ["fonte desconhecida fica como veio", { u: { s: "Panfleto-Feira" } }, "Panfleto-Feira", "organico"],
    // Fonte que diz que é anúncio, sem o meio (J1b).
    ["ads-verao com fbclid", { u: { s: "ads-verao" }, x: fb }, "Meta", "pago"],
    ["ads-verao com fbclid e referrer", { u: { s: "ads-verao" }, x: fb, r: "l.instagram.com" }, "Instagram", "pago"],
    ["o clique vale mais que um site qualquer", { u: { s: "ads-verao" }, x: fb, r: "blogexemplo.com.br" }, "Meta", "pago"],
    ["ads-verao com gclid", { u: { s: "ads-verao" }, x: { gclid: "g" }, r: "l.instagram.com" }, "Google", "pago"],
    ["ads-verao com ttclid", { u: { s: "ads-verao" }, x: { ttclid: "t" } }, "TikTok", "pago"],
    ["ads-verao só com referrer", { u: { s: "ads-verao" }, r: "m.facebook.com" }, "Facebook", "pago"],
    ["ads-verao vindo de outro site", { u: { s: "ads-verao" }, r: "blogexemplo.com.br" }, "blogexemplo.com.br", "pago"],
    ["ads-verao sem clique nem referrer", { u: { s: "ads-verao" } }, "ads-verao", "pago"],
    ["ads-verao com referrer da própria loja", { u: { s: "ads-verao" }, r: "lojaexemplo.com.br" }, "ads-verao", "pago"],
    ["Ads sozinho", { u: { s: "Ads" } }, "Ads", "pago"],
    ["ads_01", { u: { s: "ads_01" } }, "ads_01", "pago"],
    ["ads com espaço", { u: { s: "ads vip" } }, "ads vip", "pago"],
    ["ads2", { u: { s: "ads2" } }, "ads2", "pago"],
    ["anuncio-kits", { u: { s: "anuncio-kits" } }, "anuncio-kits", "pago"],
    ["anúncio com acento", { u: { s: "Anúncio 3" } }, "Anúncio 3", "pago"],
    ["ads com outro meio", { u: { s: "ads-verao", m: "social" } }, "ads-verao", "pago"],
    ["ads com meio de grupo", { u: { s: "ads-verao", m: "grupo" } }, "ads-verao", "pago"],
    ["bads-loja não é anúncio", { u: { s: "bads-loja" } }, "bads-loja", "organico"],
    ["adsense-blog não é anúncio", { u: { s: "adsense-blog" } }, "adsense-blog", "organico"],
    ["loja-ads não é anúncio", { u: { s: "loja-ads" } }, "loja-ads", "organico"],
    ["anuncios-gratis não é anúncio", { u: { s: "anuncios-gratis" } }, "anuncios-gratis", "organico"],
    ["outra macro sem trocar é vazio", { u: { s: "{{campaign.name}}" } }, "Direto", "direto"],
    ["nome de Object.prototype", { u: { s: "constructor-x" } }, "constructor-x", "organico"],
  ];
  for (const [nome, e, canal, tipo] of casos) {
    const r = ler(e);
    assert.deepEqual([r.canal, r.tipo], [canal, tipo], nome);
  }
});

test("link sem nada devolve tudo vazio", () => {
  assert.deepEqual(ler({}), VAZIA);
  assert.deepEqual(ler({ u: { s: "", m: " ", c: "", t: "", n: "" }, x: {} }), VAZIA);
});

test("utm_term é palavra na busca e conjunto no resto", () => {
  const nomes = { c: "Verão", t: "atacado de roupa", n: "Vídeo 1" };
  assert.deepEqual(ler({ u: { s: "google", m: "cpc", ...nomes } }), {
    canal: "Google", tipo: "pago", campanha: "Verão", conjunto: null, anuncio: "Vídeo 1", anuncioId: null, palavra: "atacado de roupa",
  });
  assert.equal(ler({ u: { s: "bing", m: "cpc", ...nomes } }).palavra, "atacado de roupa");
  assert.deepEqual(ler({ u: { s: "ig", m: "paid", ...nomes }, x: { fbclid: "a" } }), {
    canal: "Instagram", tipo: "pago", campanha: "Verão", conjunto: "atacado de roupa", anuncio: "Vídeo 1", anuncioId: null, palavra: null,
  });
});

test("id do anúncio: ad_id da URL e nome|id dão o mesmo", () => {
  const id = "120210000000000001";
  const pago = { s: "ig", m: "paid" };
  const pelaUrl = ler({ u: { ...pago, n: "Vídeo 1" }, a: id });
  assert.equal(pelaUrl.anuncio, "Vídeo 1");
  assert.equal(pelaUrl.anuncioId, id);
  assert.deepEqual(ler({ u: { ...pago, n: `Vídeo 1|${id}` } }), pelaUrl);
  assert.deepEqual(ler({ u: { ...pago, n: ` Vídeo 1 | ${id} ` }, a: id }), pelaUrl);
  assert.equal(ler({ u: { ...pago, n: `Kits | Verão|${id}` } }).anuncio, "Kits | Verão");
  assert.deepEqual(ler({ u: { ...pago, n: "Kits | Verão" } }).anuncio, "Kits | Verão", "barra sem id é do nome");
  assert.equal(ler({ u: { ...pago, n: `Vídeo 1|${id}` }, a: "999999999999" }).anuncioId, "999999999999", "a URL vence");
  assert.equal(ler({ a: "12a" }).anuncioId, null);

  const soONumero = ler({ u: { ...pago, n: ` ${id} ` } });
  assert.deepEqual([soONumero.anuncio, soONumero.anuncioId], [null, id]);
  const nomeEmNumero = ler({ u: { ...pago, n: id }, a: "999999999999" });
  assert.deepEqual([nomeEmNumero.anuncio, nomeEmNumero.anuncioId], [id, "999999999999"], "a URL vence, e o número é o nome");
  const curto = ler({ u: { ...pago, n: "2026" } });
  assert.deepEqual([curto.anuncio, curto.anuncioId], ["2026", null]);
  const semPagar = ler({ u: { s: "ig", m: "social", n: id } });
  assert.deepEqual([semPagar.tipo, semPagar.anuncio, semPagar.anuncioId], ["organico", id, null]);
});

test("números do link: o anúncio antes do conjunto, e nome não é número", () => {
  const anuncio = "120210000000000031";
  const conjunto = "120210000000000021";
  const casos: [conteudo: string | null, termo: string | null, esperado: string][] = [
    [anuncio, conjunto, `${anuncio}|${conjunto}`],
    [`Vídeo | novo|${anuncio}`, ` ${conjunto} `, `${anuncio}|${conjunto}`],
    ["Vídeo 1", conjunto, conjunto],
    [anuncio, "Público frio", anuncio],
    ["Vídeo 1", "Público frio", ""],
    ["{{ad.id}}", "{{adset.id}}", ""],
    ["1".repeat(9), "2".repeat(9), ""],
    ["1".repeat(26), "2".repeat(26), ""],
    ["1".repeat(10), "2".repeat(25), `${"1".repeat(10)}|${"2".repeat(25)}`],
    ["", "", ""],
    [null, null, ""],
  ];
  for (const [conteudo, termo, esperado] of casos) assert.equal(numerosDoLink(conteudo, termo), esperado, `${conteudo} · ${termo}`);
});

test("macro que chegou sem ser trocada é vazio", () => {
  const r = ler({
    u: { s: "ig", m: "paid", c: "{{campaign.name}}", t: "{{adset.name}}", n: "{{ad.name}}|{{ad.id}}" }, a: "{{ad.id}}",
  });
  assert.deepEqual(r, { ...VAZIA, canal: "Instagram", tipo: "pago" });
  assert.equal(ler({ u: { s: "ig", m: "paid", n: "Vídeo 1|{{ad.id}}" } }).anuncio, "Vídeo 1");
  assert.equal(ler({ u: { s: "google", m: "cpc", t: "{keyword}" } }).palavra, null);
  assert.equal(ler({ u: { s: "ig", m: "{{placement}}" }, x: { fbclid: "a" } }).tipo, "indefinido");
});

const ID = "120210000000000001";
const FB = { fbclid: "abc" };

test("anúncio da Meta reconhecido pelo posicionamento ou pelos números que só a Meta preenche", () => {
  const casos: [string, Partial<EntradaDaVisita>, string][] = [
    ["posicionamento Instagram_Reels", { u: { s: "ig", m: "Instagram_Reels" } }, "Instagram"],
    ["posicionamento Facebook_Mobile_Feed", { u: { s: "fb", m: "Facebook_Mobile_Feed" }, x: FB }, "Facebook"],
    ["utm_id com fbclid", { u: { s: "ig", m: "feed", i: ID }, x: FB }, "Instagram"],
    ["utm_term com fbclid", { u: { s: "ig", m: "feed", t: ID }, x: FB }, "Instagram"],
    ["ad_id com fbclid", { u: { s: "fb", m: "feed" }, a: ID, x: FB }, "Facebook"],
    ["utm_content só o número", { u: { s: "ig", n: ID }, x: FB }, "Instagram"],
    ["utm_content nome|id", { u: { s: "ig", m: "social", n: `Vídeo 1|${ID}` }, x: FB }, "Instagram"],
    ["sem fonte: só fbclid e utm_id", { u: { i: ID }, x: FB }, "Meta"],
    ["10 dígitos bastam", { u: { s: "meta", t: "1202100000" }, x: FB }, "Meta"],
  ];
  for (const [nome, e, canal] of casos) {
    const r = ler(e);
    assert.deepEqual([r.canal, r.tipo], [canal, "pago"], nome);
  }
  const porNumero = ler({ u: { s: "ig", m: "feed", n: ID }, x: FB });
  assert.deepEqual([porNumero.anuncio, porNumero.anuncioId], [null, ID]);
});

test("bio, post e grupo continuam de graça", () => {
  const casos: [string, Partial<EntradaDaVisita>, string][] = [
    ["bio com fbclid", { u: { s: "bio" }, x: FB }, "organico"],
    ["bio do Instagram", { u: { s: "ig", m: "social", n: "link_in_bio" }, x: FB }, "organico"],
    ["bio com número", { u: { s: "bio", n: ID }, x: FB }, "organico"],
    ["grupo com fbclid", { u: { s: "grupo-ofertas" }, x: FB }, "grupo"],
    ["meio grupo com número", { u: { s: "facebook", m: "grupo", t: ID }, x: FB }, "grupo"],
    ["post social", { u: { s: "ig", m: "social" } }, "organico"],
    ["post social com fbclid", { u: { s: "ig", m: "social" }, x: FB }, "organico"],
    ["post", { u: { s: "ig", m: "post" } }, "organico"],
    ["post com fbclid", { u: { s: "ig", m: "post" }, x: FB }, "organico"],
    ["feed", { u: { s: "ig", m: "feed" } }, "organico"],
    ["feed com fbclid", { u: { s: "ig", m: "feed" }, x: FB }, "organico"],
    ["utm_id sem fbclid", { u: { s: "ig", m: "feed", i: ID } }, "organico"],
    ["utm_term sem fbclid", { u: { s: "ig", m: "feed", t: ID } }, "organico"],
    ["ad_id sem fbclid", { u: { s: "ig", m: "feed" }, a: ID }, "organico"],
    ["utm_content sem fbclid", { u: { s: "ig", m: "feed", n: `Vídeo|${ID}` } }, "organico"],
    ["números curtos", { u: { s: "ig", m: "feed", i: "123456789", t: "2026", n: "Kit|123456789" }, a: "123456789", x: FB }, "organico"],
    ["número no meio do texto", { u: { s: "ig", m: "feed", t: `publico ${ID}`, n: `${ID}|kit` }, x: FB }, "organico"],
    ["telefone escrito à mão", { u: { s: "ig", m: "feed", t: "(11) 99999-8888", n: "+5511999998888" }, x: FB }, "organico"],
    ["fonte de fora da Meta", { u: { s: "panfleto", t: ID }, x: FB }, "indefinido"],
  ];
  for (const [nome, e, tipo] of casos) assert.equal(ler(e).tipo, tipo, nome);
});

test("número no utm_term do Google ou do Bing não conta", () => {
  for (const s of ["google", "bing"]) {
    const r = ler({ u: { s, m: "organic", t: ID }, x: FB });
    assert.deepEqual([r.tipo, r.palavra], ["organico", ID], s);
  }
  assert.equal(ler({ u: { t: ID }, r: "www.google.com.br" }).tipo, "organico");
});

test("bio e grupo escritos de outro jeito também ficam de graça", () => {
  const casos: [string, Parameters<typeof ler>[0]][] = [
    ["meio bio", { u: { s: "ig", m: "bio", n: "5511900000000" }, x: FB }],
    ["fonte instagram-bio", { u: { s: "instagram-bio", n: "5511900000000" }, x: FB }],
    ["fonte facebook-grupo", { u: { s: "facebook-grupo", t: "5511900000000" }, x: FB }],
    ["meio grupos", { u: { s: "facebook", m: "grupos", t: "5511900000000" }, x: FB }],
  ];
  for (const [nome, e] of casos) assert.notEqual(ler(e).tipo, "pago", nome);
});

test("link posto em grupo: a palavra na fonte ou no meio", () => {
  const sim: [string | null, string | null][] = [
    ["grupo", null], ["GRUPO", null], [" grupo ", null], ["grupo-ofertas-2712", null], ["grupo_vip", null], ["wa-grupo-vip", null],
    ["whatsapp", "grupo"], ["whatsapp", "Grupos"], ["facebook", "grupo"], [null, "grupo"],
  ];
  // Aberto no WhatsApp, e a marca não diz que foi num grupo.
  const nao: [string | null | undefined, string | null | undefined][] = [
    ["wa", null], ["whatsapp", "privado"], ["whatsapp", "social"], ["wa-status", null], ["agrupo", null], ["grupocerto", null],
    [null, null], [undefined, undefined], ["", ""],
  ];
  for (const [fonte, meio] of sim) assert.equal(postadoEmGrupo(fonte, meio), true, `${fonte} / ${meio}`);
  for (const [fonte, meio] of nao) assert.equal(postadoEmGrupo(fonte, meio), false, `${fonte} / ${meio}`);
});

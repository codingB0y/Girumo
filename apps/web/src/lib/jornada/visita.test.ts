import assert from "node:assert/strict";
import { test } from "node:test";

import { abreVisita, chegouDeDentro, marcaDaCampanha, type Chegada, type VisitaGuardada } from "./visita";

const HOSTS = ["www.lojaexemplo.com.br", "vip.lojaexemplo.com.br", "pagamento.lojaexemplo.com.br"];
const AGORA = Date.parse("2026-12-24T12:00:00Z");
const MINUTO = 60_000;

const ANUNCIO = marcaDaCampanha({ u: { s: "ig", m: "paid", c: "Kits" }, x: { fbclid: "abc" } });
const OUTRO_ANUNCIO = marcaDaCampanha({ u: { s: "ig", m: "paid", c: "Moda" }, x: { fbclid: "def" } });
const CHAT = marcaDaCampanha({ u: { s: "chat-girumo" } });
const GRUPO = marcaDaCampanha({ u: { s: "grupo-ofertas" } });

const guardada = (o: Partial<VisitaGuardada> = {}): VisitaGuardada => ({
  chave: "8m4g3abcdefghjkmnpqrstvwx0", marca: ANUNCIO, ultima: AGORA - 5 * MINUTO, ...o,
});
const chegada = (o: Partial<Chegada> = {}): Chegada => ({
  referrer: null, marca: "", cliqueDeAnuncio: false, gv: false, toqueDeDentro: false, ...o,
});

test("marcaDaCampanha: 8 caracteres do que está na URL, vazio sem nada", () => {
  assert.match(ANUNCIO, /^[0-9a-f]{8}$/);
  assert.equal(marcaDaCampanha({}), "");
  assert.equal(marcaDaCampanha({ u: {}, x: {} }), "");
  assert.equal(marcaDaCampanha({ u: { s: "", c: "  " }, a: "", x: { gclid: "" } }), "");
  const campos = [
    { u: { s: "v" } }, { u: { m: "v" } }, { u: { c: "v" } }, { u: { t: "v" } }, { u: { n: "v" } }, { a: "v" },
    { x: { fbclid: "v" } }, { x: { gclid: "v" } }, { x: { gbraid: "v" } }, { x: { wbraid: "v" } }, { x: { ttclid: "v" } },
    { u: { s: "v", m: "v" } }, { u: { s: "vv" } },
  ];
  assert.equal(new Set(campos.map(marcaDaCampanha)).size, campos.length, "cada campo conta, no seu lugar");
  assert.equal(marcaDaCampanha({ u: { m: "paid", s: "ig" } }), marcaDaCampanha({ u: { s: "ig", m: "paid" } }));
});

test("marcaDaCampanha: os cookies fbp e fbc ficam de fora", () => {
  assert.equal(marcaDaCampanha({ x: { fbp: "fb.1.1.1", fbc: "fb.1.1.abc" } }), "");
  assert.equal(marcaDaCampanha({ u: { s: "ig", m: "paid", c: "Kits" }, x: { fbclid: "abc", fbp: "fb.1.1.1", fbc: "fb.1.1.abc" } }), ANUNCIO);
});

test("abreVisita", () => {
  const casos: [string, VisitaGuardada | null, Partial<Chegada>, boolean][] = [
    ["primeira vez", null, {}, true],
    ["link da própria loja com utm_source diferente", guardada(), { referrer: "https://www.lojaexemplo.com.br/kits", marca: CHAT }, false],
    ["o mesmo link, sem referrer, com o toque visto", guardada(), { marca: CHAT, toqueDeDentro: true }, false],
    ["anúncio novo no meio da visita", guardada(), { referrer: "https://l.instagram.com/", marca: OUTRO_ANUNCIO, cliqueDeAnuncio: true }, true],
    ["anúncio novo sem referrer, mesmo com toque de dentro", guardada(), { marca: OUTRO_ANUNCIO, cliqueDeAnuncio: true, toqueDeDentro: true }, true],
    ["recarregar a página do anúncio", guardada(), { referrer: "https://l.instagram.com/", marca: ANUNCIO, cliqueDeAnuncio: true }, false],
    ["link do grupo, sem referrer e sem toque", guardada(), { marca: GRUPO }, true],
    ["busca do Google sem campanha", guardada(), { referrer: "https://www.google.com/" }, false],
    ["volta da página de pagamento", guardada(), { referrer: "https://pagamento.lojaexemplo.com.br/" }, false],
    ["volta do pagamento com marca", guardada(), { referrer: "https://pagamento.lojaexemplo.com.br/", marca: CHAT }, false],
    ["subdomínio não autorizado é de fora", guardada(), { referrer: "https://blog.lojaexemplo.com.br/", marca: CHAT }, true],
    ["29 minutos parada", guardada({ ultima: AGORA - 29 * MINUTO }), {}, false],
    ["30 minutos parada", guardada({ ultima: AGORA - 30 * MINUTO }), {}, true],
    ["30 minutos parada, chegando de dentro", guardada({ ultima: AGORA - 30 * MINUTO }), { toqueDeDentro: true }, true],
    ["gv válido, mesmo parada e com campanha", guardada({ ultima: AGORA - 90 * MINUTO }), { gv: true, marca: OUTRO_ANUNCIO, cliqueDeAnuncio: true }, false],
    ["gv válido sem visita guardada", null, { gv: true }, false],
    ["guardada estragada", guardada({ ultima: NaN }), {}, true],
    ["guardada num futuro distante (relógio mexido)", guardada({ ultima: AGORA + 90 * MINUTO }), {}, true],
  ];
  for (const [nome, g, c, abre] of casos) assert.equal(abreVisita(g, chegada(c), HOSTS, AGORA), abre, nome);
});

test("_fbp que aparece depois não abre visita", () => {
  const marca = marcaDaCampanha({ u: { s: "ig", m: "paid", c: "Kits" }, x: { fbclid: "abc", fbp: "fb.1.1.1" } });
  assert.equal(abreVisita(guardada(), chegada({ marca, cliqueDeAnuncio: true }), HOSTS, AGORA), false);
});

test("chegouDeDentro", () => {
  const casos: [string, Partial<Chegada>, boolean][] = [
    ["sem nada", {}, false],
    ["gv", { gv: true, referrer: "https://l.instagram.com/" }, true],
    ["referrer da loja", { referrer: "https://vip.lojaexemplo.com.br/x" }, true],
    ["referrer da loja, só o host", { referrer: "VIP.lojaexemplo.com.br" }, true],
    ["referrer da loja com clique de anúncio na URL", { referrer: "https://vip.lojaexemplo.com.br/", cliqueDeAnuncio: true }, true],
    ["par com e sem www", { referrer: "https://lojaexemplo.com.br/" }, true],
    ["subdomínio não autorizado", { referrer: "https://blog.lojaexemplo.com.br/" }, false],
    ["host que só termina igual", { referrer: "https://outralojaexemplo.com.br/" }, false],
    ["host da loja no caminho de outro", { referrer: "https://golpe.com/www.lojaexemplo.com.br" }, false],
    ["referrer de fora vence o toque", { referrer: "https://l.instagram.com/", toqueDeDentro: true }, false],
    ["referrer de aplicativo", { referrer: "android-app://com.exemplo/", toqueDeDentro: true }, false],
    ["referrer vazio com toque", { referrer: "", toqueDeDentro: true }, true],
    ["toque com clique de anúncio", { toqueDeDentro: true, cliqueDeAnuncio: true }, false],
  ];
  for (const [nome, c, dentro] of casos) assert.equal(chegouDeDentro(chegada(c), HOSTS), dentro, nome);
  assert.equal(chegouDeDentro(chegada({ referrer: "torto//:" }), []), false);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { modeloPronto } from "@/lib/modelos/registro";

import { origensDasPaginas, paginaNoArUsaOChat, siteDaPagina, type DepsDaPagina } from "./pagina-do-chat";

/**
 * Duas lojas, cada uma com um chat e uma página. `paginas` é o que o banco devolve como página no ar DAQUELA loja:
 * pausada e rascunho não saem (é o `.eq` da store).
 */
const CHAT_A = "gw_aaaaaaaaaaaaaaaa";
const CHAT_B = "gw_bbbbbbbbbbbbbbbb";
const GIRUMO = "https://www.girumo.com.br";

type Pagina = { modelo: string; conteudo: Record<string, unknown>; escondidas: string[] };
const pagina = (chat: string, modelo = "atendimento"): Pagina => ({ modelo, conteudo: { chat }, escondidas: [] });

function deps(o: { paginas?: Record<string, Pagina[]>; desligadas?: string[]; links?: Record<string, string>; site?: Record<string, string> } = {}): DepsDaPagina {
  const paginas = o.paginas ?? { a: [pagina(CHAT_A)], b: [pagina(CHAT_B)] };
  return {
    ligado: async (t) => !o.desligadas?.includes(t),
    paginasNoAr: async (t, trecho) => (paginas[t] ?? []).filter((p) => JSON.stringify(p.conteudo).includes(trecho)),
    dominiosDaLoja: async (t) => [o.links?.[t], o.site?.[t]].filter((h): h is string => !!h),
    modelo: modeloPronto,
  };
}

const chat = (tenantId: string, publicId: string) => ({ tenantId, publicId });

test("só a página no ar da própria loja libera o chat dela", async () => {
  assert.equal(await paginaNoArUsaOChat("a", CHAT_A, deps()), true);
  assert.equal(await paginaNoArUsaOChat("a", CHAT_B, deps()), false);
  // A página da loja B aponta para o chat de A: não libera, porque as páginas olhadas são as de A.
  assert.equal(await paginaNoArUsaOChat("a", CHAT_A, deps({ paginas: { a: [], b: [pagina(CHAT_A)] } })), false);
});

test("página pausada ou fora do ar, loja sem páginas prontas e modelo desconhecido não liberam", async () => {
  assert.equal(await paginaNoArUsaOChat("a", CHAT_A, deps({ paginas: { a: [] } })), false);
  assert.equal(await paginaNoArUsaOChat("a", CHAT_A, deps({ desligadas: ["a"] })), false);
  assert.equal(await paginaNoArUsaOChat("a", CHAT_A, deps({ paginas: { a: [pagina(CHAT_A, "modelo-novo")] } })), false);
  // Modelo sem campo de chat: o texto do id no conteúdo não basta.
  assert.equal(await paginaNoArUsaOChat("a", CHAT_A, deps({ paginas: { a: [pagina(CHAT_A, "grupo-vip")] } })), false);
});

test("frame-ancestors: com página, a própria origem e o domínio de links; sem página, nada a mais", async () => {
  assert.deepEqual(await origensDasPaginas(chat("a", CHAT_A), deps()), ["'self'"]);
  assert.deepEqual(
    await origensDasPaginas(chat("a", CHAT_A), deps({ links: { a: "links.loja-exemplo.com.br" } })),
    ["'self'", "https://links.loja-exemplo.com.br"],
  );
  assert.deepEqual(await origensDasPaginas(chat("a", CHAT_A), deps({ paginas: { a: [] }, links: { a: "links.loja-exemplo.com.br" } })), []);
  assert.deepEqual(await origensDasPaginas(chat("a", CHAT_B), deps()), []);
});

test("o site que a conversa informa: a origem do pedido ou o domínio de links da loja, e só com a página no ar", async () => {
  const d = deps({ links: { a: "links.loja-exemplo.com.br", b: "links.outra.com.br" } });
  assert.equal(await siteDaPagina(chat("a", CHAT_A), GIRUMO, GIRUMO, d), true);
  assert.equal(await siteDaPagina(chat("a", CHAT_A), "https://links.loja-exemplo.com.br", GIRUMO, d), true);
  assert.equal(await siteDaPagina(chat("a", CHAT_A), "https://links.outra.com.br", GIRUMO, d), false);
  assert.equal(await siteDaPagina(chat("a", CHAT_A), "https://inventado.com.br", GIRUMO, d), false);
  assert.equal(await siteDaPagina(chat("a", CHAT_A), "http://links.loja-exemplo.com.br", GIRUMO, d), false);
  assert.equal(await siteDaPagina(chat("a", CHAT_A), GIRUMO, GIRUMO, deps({ paginas: { a: [] } })), false);
});

test("o domínio do site da loja vale como o de links, e o de outra loja não", async () => {
  const d = deps({ links: { a: "links.loja-exemplo.com.br" }, site: { a: "loja-exemplo.com.br", b: "outra.com.br" } });
  assert.deepEqual(await origensDasPaginas(chat("a", CHAT_A), d), ["'self'", "https://links.loja-exemplo.com.br", "https://loja-exemplo.com.br"]);
  assert.equal(await siteDaPagina(chat("a", CHAT_A), "https://loja-exemplo.com.br", GIRUMO, d), true);
  assert.equal(await siteDaPagina(chat("a", CHAT_A), "https://outra.com.br", GIRUMO, d), false);
});

test("endereço que não é o da loja nem chega a ler páginas", async () => {
  let leituras = 0;
  const d = { ...deps(), paginasNoAr: async () => { leituras++; return []; } };
  await siteDaPagina(chat("a", CHAT_A), "https://inventado.com.br", GIRUMO, d);
  assert.equal(leituras, 0);
});

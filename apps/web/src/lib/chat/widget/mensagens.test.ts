import assert from "node:assert/strict";
import { test } from "node:test";

import { ID_DO_ROTEIRO_RE, ID_PUBLICO_RE } from "@/lib/chat/schema";
import type { OrigemDaVisita } from "@/lib/chat/tipos";

import { CHAVE_RE } from "../../jornada/codigo";
import { ID_DO_CHAT_RE, ID_DO_NO_RE, LIMITES_DA_MENSAGEM, jornadaDaVisita, lerDaConversa, lerDoCarregador, origemLimpa } from "./mensagens";

const ORIGEM: OrigemDaVisita = {
  pagina: "https://loja-exemplo.com.br/kits?utm_source=meta",
  entrada: "https://loja-exemplo.com.br/",
  referrer: "https://l.instagram.com/",
  utm: { source: "meta", medium: "cpc", campaign: "Atacado dezembro", content: "Video 1", term: "Conjunto 1" },
  fbclid: "IwAR0exemplo",
  gclid: null,
  fbc: "fb.1.1765022400000.IwAR0exemplo",
  fbp: "fb.1.1765022400000.1234567890",
};
const VAZIA: OrigemDaVisita = {
  pagina: null,
  entrada: null,
  referrer: null,
  utm: { source: null, medium: null, campaign: null, content: null, term: null },
  fbclid: null,
  gclid: null,
  fbc: null,
  fbp: null,
};
const WA = "https://wa.me/5511900000000?text=Oi";
const DEEP = "whatsapp://send?phone=5511900000000&text=Oi";

test("o id do chat no navegador é o ID_PUBLICO_RE do schema", () => {
  assert.equal(ID_DO_CHAT_RE.source, ID_PUBLICO_RE.source);
  assert.equal(ID_DO_CHAT_RE.flags, ID_PUBLICO_RE.flags);
  assert.equal(ID_DO_CHAT_RE.test("gw_0123456789abcdef"), true);
  for (const ruim of ["gw_0123456789abcde", "gw_0123456789ABCDEF", "gw_0123456789abcdef/x", "../gw_0123456789abcdef"]) {
    assert.equal(ID_DO_CHAT_RE.test(ruim), false, ruim);
  }
});

test("do carregador: as quatro mensagens do contrato passam e saem só com as chaves do contrato", () => {
  const ola = { girumoChat: 1, tipo: "ola", origem: ORIGEM, celular: true, inline: false, largura: 390 };
  assert.deepEqual(lerDoCarregador({ ...ola, extra: "x" }), ola);
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "abrir", contexto: "Kit Verão" }), { girumoChat: 1, tipo: "abrir", contexto: "Kit Verão" });
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "abrir" }), { girumoChat: 1, tipo: "abrir", contexto: null });
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "fechar", lixo: 1 }), { girumoChat: 1, tipo: "fechar" });
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "pixel", lead: true }), { girumoChat: 1, tipo: "pixel", lead: true });
});

test("do carregador: sem a marca, tipo desconhecido ou campo de tipo errado é null", () => {
  const ola = { girumoChat: 1, tipo: "ola", origem: ORIGEM, celular: true, inline: false, largura: 390 };
  for (const ruim of [
    null,
    undefined,
    "ola",
    42,
    [],
    {},
    { tipo: "fechar" },
    { girumoChat: "1", tipo: "fechar" },
    { girumoChat: 2, tipo: "fechar" },
    { girumoChat: 1, tipo: "pronto" }, // é da conversa, não do carregador
    { girumoChat: 1, tipo: "roteiro" },
    { ...ola, celular: "sim" },
    { ...ola, inline: 0 },
    { ...ola, largura: "390" },
    { ...ola, largura: -1 },
    { ...ola, largura: Infinity },
    { ...ola, largura: 10_001 },
    { girumoChat: 1, tipo: "pixel" },
    { girumoChat: 1, tipo: "pixel", lead: 1 },
  ]) {
    assert.equal(lerDoCarregador(ruim), null, JSON.stringify(ruim));
  }
});

test("ola: a visita da Jornada é opcional, lida pelo nome, e torta não derruba a conversa", () => {
  const ola = { girumoChat: 1, tipo: "ola", origem: ORIGEM, celular: true, inline: false, largura: 390 };
  const g = "7k3f2abcdefghjkmnpqrstvwxy";
  const s = "8m4g3abcdefghjkmnpqrstvwxy";
  assert.ok(CHAVE_RE.test(g) && CHAVE_RE.test(s));
  assert.deepEqual(lerDoCarregador({ ...ola, jornada: { g, s, x: 1 } }), { ...ola, jornada: { g, s } });
  assert.deepEqual(lerDoCarregador({ ...ola, jornada: { g, s, c: 2 } }), { ...ola, jornada: { g, s, c: 2 } });
  for (const jornada of [null, "x", {}, { g, s, c: 1 }, { g, s, c: "2.2" }, { g, s, c: null }, { g }, { g, s: "curta" }, { g: s.toUpperCase(), s }, { g: 1, s: 2 }, { g: `${g}.${s}`, s }]) {
    assert.deepEqual(lerDoCarregador({ ...ola, jornada }), ola, JSON.stringify(jornada));
  }
  assert.deepEqual(jornadaDaVisita(`${g}.${s}`), { g, s });
  assert.deepEqual(jornadaDaVisita(`${g}.${s}.2`), { g, s, c: 2 });
  for (const v of ["", `${g}.${s}.1`, `${g}.${s}.`, `${g}.${s}.2.2`]) assert.equal(jornadaDaVisita(v), null, v);
});

test("origem: sempre com todas as chaves, texto cortado no teto, o que não é texto vira null", () => {
  assert.deepEqual(origemLimpa(ORIGEM), ORIGEM);
  for (const torta of [null, undefined, "x", 7, [], { utm: "meta" }, { pagina: 1, fbclid: {}, utm: { source: [] } }]) {
    assert.deepEqual(origemLimpa(torta), VAZIA, JSON.stringify(torta));
  }
  const longa = origemLimpa({ pagina: `https://loja-exemplo.com.br/?q=${"a".repeat(3000)}`, utm: { campaign: "c".repeat(500) }, fbclid: "f".repeat(900), extra: "x" });
  assert.equal(longa.pagina?.length, LIMITES_DA_MENSAGEM.url);
  assert.equal(longa.utm.campaign?.length, LIMITES_DA_MENSAGEM.utm);
  assert.equal(longa.fbclid?.length, LIMITES_DA_MENSAGEM.clique);
  assert.deepEqual(Object.keys(longa).sort(), Object.keys(VAZIA).sort());
  assert.equal(origemLimpa({ pagina: "" }).pagina, null);
  // O `ola` com origem torta continua valendo: a conversa abre, só sem origem.
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "ola", origem: "x", celular: false, inline: true, largura: 1280.4 }), {
    girumoChat: 1, tipo: "ola", origem: VAZIA, celular: false, inline: true, largura: 1280,
  });
  // Tudo no teto ainda cabe com folga no corpo de 8 KB das rotas (PR 3).
  const cheia = origemLimpa({
    pagina: "p".repeat(5000), entrada: "e".repeat(5000), referrer: "r".repeat(5000),
    utm: { source: "s".repeat(999), medium: "m".repeat(999), campaign: "c".repeat(999), content: "o".repeat(999), term: "t".repeat(999) },
    fbclid: "f".repeat(999), gclid: "g".repeat(999), fbc: "b".repeat(999), fbp: "p".repeat(999),
  });
  assert.ok(JSON.stringify(cheia).length < 6 * 1024, `${JSON.stringify(cheia).length} bytes`);
});

test("contexto do botão: cortado em 120; o que não é texto vira null", () => {
  assert.equal((lerDoCarregador({ girumoChat: 1, tipo: "abrir", contexto: "k".repeat(300) }) as { contexto: string }).contexto.length, 120);
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "abrir", contexto: { a: 1 } }), { girumoChat: 1, tipo: "abrir", contexto: null });
});

test("da conversa: as quatro mensagens do contrato passam", () => {
  assert.deepEqual(lerDaConversa({ girumoChat: 1, tipo: "pronto", x: 1 }), { girumoChat: 1, tipo: "pronto" });
  const tamanho = { girumoChat: 1, tipo: "tamanho", modo: "painel", largura: 380, altura: 620, lado: "direita" };
  assert.deepEqual(lerDaConversa(tamanho), tamanho);
  for (const modo of ["oculto", "balao", "painel", "tela", "inline"]) assert.ok(lerDaConversa({ ...tamanho, modo }), modo);
  const qualificado = { girumoChat: 1, tipo: "qualificado", evento: "0d6f1f0e-4a57-4c0b-9d0e-2f3a4b5c6d7e", etiqueta: "quente", codigo: "AT-Q", pixel: true };
  assert.deepEqual(lerDaConversa(qualificado), qualificado);
  assert.deepEqual(lerDaConversa({ ...qualificado, etiqueta: null, codigo: null }), { ...qualificado, etiqueta: null, codigo: null });
  const whatsapp = { girumoChat: 1, tipo: "whatsapp", https: WA, deep: DEEP, sozinho: false };
  assert.deepEqual(lerDaConversa(whatsapp), whatsapp);
  assert.deepEqual(lerDaConversa({ ...whatsapp, deep: null }), { ...whatsapp, deep: null });
  // Destino "grupo": o link /r/ da campanha, que pode estar no domínio da loja.
  assert.ok(lerDaConversa({ ...whatsapp, https: "https://links.loja-exemplo.com.br/vip?cid=1", deep: null }));
});

test("da conversa: tamanho fora da lista ou do teto, evento sem id e campo de tipo errado são null", () => {
  const tamanho = { girumoChat: 1, tipo: "tamanho", modo: "painel", largura: 380, altura: 620, lado: "direita" };
  const qualificado = { girumoChat: 1, tipo: "qualificado", evento: "e-1", etiqueta: "quente", codigo: "AT-Q", pixel: true };
  for (const ruim of [
    { girumoChat: 1, tipo: "ola" }, // é do carregador
    { ...tamanho, modo: "gigante" },
    { ...tamanho, lado: "cima" },
    { ...tamanho, largura: "100%" },
    { ...tamanho, altura: NaN },
    { ...tamanho, altura: 99_999 },
    { ...qualificado, evento: "" },
    { ...qualificado, evento: "e".repeat(65) },
    { ...qualificado, etiqueta: "e".repeat(25) },
    { ...qualificado, codigo: 7 },
    { ...qualificado, etiqueta: undefined },
    { ...qualificado, pixel: "sim" },
  ]) {
    assert.equal(lerDaConversa(ruim), null, JSON.stringify(ruim));
  }
  assert.equal(lerDaConversa({ ...tamanho, largura: 379.6 })?.tipo === "tamanho", true);
});

test("whatsapp: só https:// e whatsapp://send? chegam ao location da página do cliente", () => {
  const base = { girumoChat: 1, tipo: "whatsapp", https: WA, deep: DEEP, sozinho: true };
  for (const https of ["javascript:alert(1)", "http://wa.me/5511900000000", "//wa.me/5511900000000", " https://wa.me/5511900000000", "data:text/html,x", "", "HTTPS://wa.me/1"]) {
    assert.equal(lerDaConversa({ ...base, https }), null, https);
  }
  for (const deep of ["javascript:alert(1)", "whatsapp://call?phone=1", "intent://send?phone=1", "https://wa.me/1", "", 0, undefined]) {
    assert.equal(lerDaConversa({ ...base, deep }), null, String(deep));
  }
  assert.equal(lerDaConversa({ ...base, https: `https://wa.me/1?text=${"a".repeat(5000)}` }), null);
  assert.equal(lerDaConversa({ ...base, sozinho: "sim" }), null);
});

test("o id do nó no navegador é o ID_DO_ROTEIRO_RE do schema", () => {
  assert.equal(ID_DO_NO_RE.source, ID_DO_ROTEIRO_RE.source);
  assert.equal(ID_DO_NO_RE.flags, ID_DO_ROTEIRO_RE.flags);
});

test("da conversa: parou aceita só o id do fim e devolve objeto novo só com o contrato", () => {
  const parou = { girumoChat: 1, tipo: "parou", fim: "fim_sem_perfil" };
  assert.deepEqual(lerDaConversa({ ...parou, extra: "x", nome: "Ana" }), parou);
  assert.deepEqual(lerDaConversa({ ...parou, fim: "a".repeat(24) }), { ...parou, fim: "a".repeat(24) });
  for (const ruim of ["Fim", "fim sem", "", "a".repeat(25), "fim-x", "fim/x", "fim\n", 7, null, undefined, ["f"], { a: 1 }]) {
    assert.equal(lerDaConversa({ ...parou, fim: ruim }), null, String(ruim));
  }
  assert.equal(lerDaConversa({ girumoChat: 1, tipo: "parou" }), null);
});

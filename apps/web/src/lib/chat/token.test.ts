import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, test } from "node:test";

import { VALIDADE_DO_TOKEN_DE_TESTE_MS, VALIDADE_DO_TOKEN_MS, assinarToken, lerToken } from "./token";

const CHAT = "gw_0123456789abcdef";
const AGORA = new Date("2026-12-06T12:00:00.000Z");
const daquiA = (ms: number) => new Date(AGORA.getTime() + ms);

beforeEach(() => {
  process.env.AUTH_SECRET = "segredo-de-teste-do-chat-0123456789";
});

test("assina e lê: chat, versão e teste voltam como entraram", () => {
  const token = assinarToken({ chat: CHAT, versao: 3, teste: false, validade: daquiA(VALIDADE_DO_TOKEN_MS) });
  assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(lerToken(token, AGORA), { chat: CHAT, versao: 3, teste: false });

  const deTeste = assinarToken({ chat: CHAT, versao: 0, teste: true, validade: daquiA(VALIDADE_DO_TOKEN_DE_TESTE_MS) });
  assert.deepEqual(lerToken(deTeste, AGORA), { chat: CHAT, versao: 0, teste: true });
});

test("vale 24 h no publicado e 30 min no de teste; no instante da validade já venceu", () => {
  assert.equal(VALIDADE_DO_TOKEN_MS, 86_400_000);
  assert.equal(VALIDADE_DO_TOKEN_DE_TESTE_MS, 1_800_000);
  const token = assinarToken({ chat: CHAT, versao: 1, teste: false, validade: daquiA(VALIDADE_DO_TOKEN_MS) });
  assert.ok(lerToken(token, daquiA(VALIDADE_DO_TOKEN_MS - 1000)));
  assert.equal(lerToken(token, daquiA(VALIDADE_DO_TOKEN_MS)), null);
  assert.equal(lerToken(token, daquiA(VALIDADE_DO_TOKEN_MS + 1000)), null);
});

test("carga adulterada, assinatura trocada ou outro segredo: null", () => {
  const token = assinarToken({ chat: CHAT, versao: 1, teste: false, validade: daquiA(60_000) });
  const [carga, assinatura] = token.split(".");

  // Troca a versão e o modo teste mantendo a assinatura antiga.
  const forjada = Buffer.from(JSON.stringify({ c: CHAT, v: 2, t: 1, e: Math.floor(daquiA(60_000).getTime() / 1000) })).toString("base64url");
  assert.equal(lerToken(`${forjada}.${assinatura}`, AGORA), null);
  assert.equal(lerToken(`${carga}.${assinatura.slice(0, -2)}AA`, AGORA), null);

  process.env.AUTH_SECRET = "outro-segredo-0123456789-0123456789";
  assert.equal(lerToken(token, AGORA), null);
});

test("o domínio do token é só do chat: a mesma carga assinada sem o domínio não passa", () => {
  const carga = Buffer.from(JSON.stringify({ c: CHAT, v: 1, t: 0, e: Math.floor(daquiA(60_000).getTime() / 1000) })).toString("base64url");
  const semDominio = createHmac("sha256", process.env.AUTH_SECRET as string).update(carga).digest("base64url");
  const dePagina = createHmac("sha256", process.env.AUTH_SECRET as string).update("girumo-lp-render-context.v1").update(".").update(carga).digest("base64url");
  const certa = createHmac("sha256", process.env.AUTH_SECRET as string).update("girumo-chat-token.v1").update(".").update(carga).digest("base64url");
  assert.equal(lerToken(`${carga}.${semDominio}`, AGORA), null);
  assert.equal(lerToken(`${carga}.${dePagina}`, AGORA), null);
  assert.deepEqual(lerToken(`${carga}.${certa}`, AGORA), { chat: CHAT, versao: 1, teste: false });
});

test("lixo nunca lança: vazio, sem ponto, três partes, fora do alfabeto, grande demais, carga com chave a mais", () => {
  for (const lixo of ["", "abc", "a.b.c", "a b.c", "@@@.###", `${"A".repeat(600)}.AAAA`]) {
    assert.equal(lerToken(lixo, AGORA), null, JSON.stringify(lixo.slice(0, 20)));
  }
  assert.equal(lerToken(undefined as unknown as string, AGORA), null);

  const comChaveAMais = Buffer.from(JSON.stringify({ c: CHAT, v: 1, t: 0, e: 4_102_444_800, x: 1 })).toString("base64url");
  const assinada = createHmac("sha256", process.env.AUTH_SECRET as string).update("girumo-chat-token.v1").update(".").update(comChaveAMais).digest("base64url");
  assert.equal(lerToken(`${comChaveAMais}.${assinada}`, AGORA), null);
});

test("não assina id fora do formato nem versão negativa", () => {
  const validade = daquiA(60_000);
  assert.throws(() => assinarToken({ chat: "gw_curto", versao: 1, teste: false, validade }), /inválido/);
  assert.throws(() => assinarToken({ chat: CHAT, versao: -1, teste: false, validade }), /inválido/);
  assert.throws(() => assinarToken({ chat: CHAT, versao: 1.5, teste: false, validade }), /inválido/);
});

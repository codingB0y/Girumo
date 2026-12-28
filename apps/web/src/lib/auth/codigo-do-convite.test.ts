import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";

import { parseSession, signSession } from "@/lib/auth";
import { emitirCodigo as emitirDaTroca, lerCodigo as lerDaTroca } from "./codigo-da-troca-de-email";
import { emitirConvite, lerConvite, VALIDADE_DO_CONVITE_MS } from "./codigo-do-convite";

const SEGREDO = "segredo-do-teste";
const AGORA = Date.parse("2026-12-28T12:00:00Z");
const PESSOA = { authUserId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "pessoa@loja.test" };

test("o convite volta com a pessoa, e só confere com o e-mail de quando saiu", () => {
  const lido = lerConvite(emitirConvite(PESSOA, SEGREDO, AGORA), SEGREDO, AGORA + 1000);
  assert.deepEqual([lido?.authUserId, lido?.emitidoEm], [PESSOA.authUserId, AGORA]);
  assert.equal(lido?.saiuPara("Pessoa@Loja.test"), true);
  assert.equal(lido?.saiuPara("outra@loja.test"), false);
  assert.equal(lido?.saiuPara(undefined), false);
});

test("o e-mail não se lê no código, nem o hash simples dele", () => {
  const aberto = Buffer.from(emitirConvite(PESSOA, SEGREDO, AGORA).split(".")[0], "base64url").toString("utf8");
  assert.doesNotMatch(aberto, /pessoa|loja/);
  for (const formato of ["hex", "base64", "base64url"] as const) assert.ok(!aberto.includes(createHash("sha256").update(PESSOA.email).digest(formato)));
});

test("vale 7 dias", () => {
  const codigo = emitirConvite(PESSOA, SEGREDO, AGORA);
  assert.equal(VALIDADE_DO_CONVITE_MS, 7 * 86_400_000);
  assert.ok(lerConvite(codigo, SEGREDO, AGORA + VALIDADE_DO_CONVITE_MS - 1));
  assert.equal(lerConvite(codigo, SEGREDO, AGORA + VALIDADE_DO_CONVITE_MS), null);
});

test("adulterado, de outro segredo ou lixo: não vale", () => {
  const [corpo, sig] = emitirConvite(PESSOA, SEGREDO, AGORA).split(".");
  const dados = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as Record<string, unknown>;
  for (const mudanca of [{ sub: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }, { para: "x" }, { em: AGORA + 1000 }]) {
    const outro = Buffer.from(JSON.stringify({ ...dados, ...mudanca })).toString("base64url");
    assert.equal(lerConvite(`${outro}.${sig}`, SEGREDO, AGORA), null, JSON.stringify(mudanca));
  }
  assert.equal(lerConvite(`${corpo}.${sig}`, "outro-segredo", AGORA), null);
  for (const lixo of [null, "", ".", "a.b", corpo, `${corpo}.`, `${corpo}.${sig}.x`, `.${sig}`]) assert.equal(lerConvite(lixo, SEGREDO, AGORA), null, String(lixo));
  assert.equal(lerConvite(`${corpo}.${sig}`, "", AGORA), null);
  assert.throws(() => emitirConvite(PESSOA, "", AGORA));
});

test("o código da troca de e-mail não serve de convite, nem o contrário", () => {
  const troca = emitirDaTroca({ authUserId: PESSOA.authUserId, atual: PESSOA.email, novo: "nova@loja.test", etapa: "atual" }, SEGREDO, AGORA);
  assert.ok(lerDaTroca(troca, SEGREDO, AGORA));
  assert.equal(lerConvite(troca, SEGREDO, AGORA), null);
  assert.equal(lerDaTroca(emitirConvite(PESSOA, SEGREDO, AGORA), SEGREDO, AGORA), null);
  // Com o corpo de um e a assinatura do outro, também não.
  const [corpo] = emitirConvite(PESSOA, SEGREDO, AGORA).split(".");
  const comODaTroca = createHmac("sha256", SEGREDO).update("troca-de-email").update(".").update(corpo).digest("base64url");
  assert.equal(lerConvite(`${corpo}.${comODaTroca}`, SEGREDO, AGORA), null);
});

test("cookie de sessão não serve de convite, nem o contrário, com o mesmo segredo", async () => {
  // O segredo que `lib/auth` lê ao carregar.
  const doApp = process.env.AUTH_SECRET?.trim() || "dz-dev-secret-troque-em-producao";
  const cookie = await signSession(PESSOA.authUserId);
  assert.ok(await parseSession(cookie));
  assert.equal(lerConvite(cookie, doApp), null);
  const codigo = emitirConvite(PESSOA, doApp);
  assert.ok(lerConvite(codigo, doApp));
  assert.equal(await parseSession(codigo), null);
  const [corpo] = codigo.split(".");
  for (const formato of ["hex", "base64url"] as const) {
    assert.equal(lerConvite(`${corpo}.${createHmac("sha256", doApp).update(corpo).digest(formato)}`, doApp), null);
  }
});

import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";

import { parseSession, signSession } from "@/lib/auth";
import { emitirCodigo, lerCodigo, VALIDADE_DO_CODIGO_MS } from "./codigo-da-troca-de-email";

const SEGREDO = "segredo-do-teste";
const AGORA = Date.parse("2026-12-28T12:00:00Z");
const PEDIDO = { authUserId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", atual: "dona@loja.test", novo: "nova@loja.test", etapa: "atual" } as const;

test("o código volta com o pedido inteiro, e só confere com o endereço atual certo", () => {
  const lido = lerCodigo(emitirCodigo(PEDIDO, SEGREDO, AGORA), SEGREDO, AGORA + 1000);
  assert.deepEqual([lido?.authUserId, lido?.novo, lido?.etapa, lido?.emitidoEm], [PEDIDO.authUserId, PEDIDO.novo, "atual", AGORA]);
  assert.equal(lido?.saiDe("dona@loja.test"), true);
  assert.equal(lido?.saiDe("Dona@Loja.test"), true);
  assert.equal(lido?.saiDe("outra@loja.test"), false);
  assert.equal(lido?.saiDe(undefined), false);
});

test("quem recebe o link não lê nele o endereço atual, nem o hash simples dele", () => {
  const codigo = emitirCodigo({ ...PEDIDO, etapa: "novo" }, SEGREDO, AGORA);
  const aberto = Buffer.from(codigo.split(".")[0], "base64url").toString("utf8");
  assert.match(aberto, /nova@loja\.test/);
  assert.doesNotMatch(aberto, /dona/);
  for (const formato of ["hex", "base64", "base64url"] as const) assert.ok(!aberto.includes(createHash("sha256").update(PEDIDO.atual).digest(formato)));
  // Com outro segredo a marca é outra: sem ele, não dá para testar uma lista de e-mails.
  const marca = (segredo: string) => (JSON.parse(Buffer.from(emitirCodigo(PEDIDO, segredo, AGORA).split(".")[0], "base64url").toString("utf8")) as { de: string }).de;
  assert.notEqual(marca(SEGREDO), marca("outro-segredo"));
});

test("vale 1 hora", () => {
  const codigo = emitirCodigo(PEDIDO, SEGREDO, AGORA);
  assert.equal(VALIDADE_DO_CODIGO_MS, 3_600_000);
  assert.ok(lerCodigo(codigo, SEGREDO, AGORA + VALIDADE_DO_CODIGO_MS - 1));
  assert.equal(lerCodigo(codigo, SEGREDO, AGORA + VALIDADE_DO_CODIGO_MS), null);
});

test("a etapa trocada, o endereço trocado, outro segredo ou lixo: não vale", () => {
  const [corpo, sig] = emitirCodigo(PEDIDO, SEGREDO, AGORA).split(".");
  const dados = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as Record<string, unknown>;
  for (const mudanca of [{ etapa: "novo" }, { novo: "ladra@loja.test" }, { em: AGORA + 1000 }]) {
    const outro = Buffer.from(JSON.stringify({ ...dados, ...mudanca })).toString("base64url");
    assert.equal(lerCodigo(`${outro}.${sig}`, SEGREDO, AGORA), null, JSON.stringify(mudanca));
  }
  assert.equal(lerCodigo(`${corpo}.${sig}`, "outro-segredo", AGORA), null);
  for (const lixo of [null, "", ".", "a.b", corpo, `${corpo}.`, `${corpo}.${sig}.x`, `.${sig}`]) assert.equal(lerCodigo(lixo, SEGREDO, AGORA), null, String(lixo));
});

test("etapa que não existe não vale, mesmo assinada", () => {
  const codigo = emitirCodigo({ ...PEDIDO, etapa: "outra" as "atual" }, SEGREDO, AGORA);
  assert.equal(lerCodigo(codigo, SEGREDO, AGORA), null);
});

test("cookie de sessão não serve de código, nem o contrário, com o mesmo segredo", async () => {
  // O segredo que `lib/auth` lê ao carregar.
  const doApp = process.env.AUTH_SECRET?.trim() || "dz-dev-secret-troque-em-producao";
  const cookie = await signSession(PEDIDO.authUserId);
  assert.ok(await parseSession(cookie));
  assert.equal(lerCodigo(cookie, doApp), null);
  const codigo = emitirCodigo(PEDIDO, doApp);
  assert.ok(lerCodigo(codigo, doApp));
  assert.equal(await parseSession(codigo), null);
  // Assinado do jeito do cookie, sem o domínio: também não.
  const [corpo] = codigo.split(".");
  for (const formato of ["hex", "base64url"] as const) {
    assert.equal(lerCodigo(`${corpo}.${createHmac("sha256", doApp).update(corpo).digest(formato)}`, doApp), null);
  }
});

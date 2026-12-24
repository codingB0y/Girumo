import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// A rota não tem banco falso (token de render, página publicada e RPC): o que se trava aqui é só a ordem. O que a
// Jornada grava está em `lib/jornada/contatos.test.ts`.
const fonte = readFileSync(new URL("./route.ts", import.meta.url), "utf8");

test("Jornada: a ligação é agendada depois da captura confirmada, também quando repetida, com a loja da página", () => {
  const captura = fonte.indexOf("await confirmLpCapture(");
  const jornada = fonte.indexOf("jornadaCadastroDaPagina({");
  const fim = fonte.indexOf("return Response.json({ ok: true, redirect_url: redirectUrl");
  assert.ok(captura > 0 && jornada > captura && fim > jornada);
  assert.equal(fonte.split("jornadaCadastroDaPagina(").length, 2, "uma chamada só: isca, teto e corpo inválido não ligam ninguém");
  assert.match(fonte.slice(jornada, fim), /tenantId: page\.tenant_id,[\s\S]*cookie: req\.headers\.get\("cookie"\),[\s\S]*host: req\.headers\.get\("host"\),[\s\S]*whatsapp/);
  assert.ok(!/if \(created\)/.test(fonte.slice(captura, jornada)));
});

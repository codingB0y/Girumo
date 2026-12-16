import { test } from "node:test";
import assert from "node:assert/strict";

import { MODELOS } from "@/lib/chat/modelos";
import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";

import { lerPatchDoChat, linkDoDestino, TEXTO_DO_PATCH } from "./painel-patch";

const CAMPANHA = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
const LINK = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
const roteiro = () => JSON.parse(JSON.stringify(MODELOS[0].roteiro));

test("aceita cada pedaço e devolve só o que veio", () => {
  const r = lerPatchDoChat({ rev: 3, nome: "  Chat da Loja Exemplo  " });
  assert.deepEqual(r, { ok: true, patch: { rev: 3, nome: "Chat da Loja Exemplo" } });
  const tudo = lerPatchDoChat({
    rev: 1,
    rascunho: roteiro(),
    aparencia: APARENCIA_PADRAO,
    ajustes: AJUSTES_PADRAO,
    dominios: ["https://www.Loja-Exemplo.com.br/comprar", "loja-exemplo.com.br", "www.loja-exemplo.com.br"],
    campaignId: CAMPANHA,
    pausado: true,
  });
  assert.ok(tudo.ok);
  assert.deepEqual(tudo.patch.rascunho, roteiro());
  assert.deepEqual(tudo.patch.dominios, ["www.loja-exemplo.com.br", "loja-exemplo.com.br"]);
  assert.equal(tudo.patch.campaignId, CAMPANHA);
  assert.equal(tudo.patch.pausado, true);
});

test("aparência e ajustes parciais saem com os padrões", () => {
  const r = lerPatchDoChat({ rev: 1, aparencia: { nome: "Loja Exemplo" }, ajustes: {} });
  assert.ok(r.ok);
  assert.deepEqual(r.patch.aparencia, { ...APARENCIA_PADRAO, nome: "Loja Exemplo" });
  assert.deepEqual(r.patch.ajustes, AJUSTES_PADRAO);
});

test("envelope: rev, chave desconhecida, JSON que não é objeto e corpo sem pedaço", () => {
  assert.deepEqual(lerPatchDoChat(undefined), { ok: false, error: TEXTO_DO_PATCH.corpo, campo: "corpo" });
  assert.deepEqual(lerPatchDoChat({ nome: "x" }), { ok: false, error: TEXTO_DO_PATCH.corpo, campo: "rev" });
  assert.deepEqual(lerPatchDoChat({ rev: 0, nome: "x" }), { ok: false, error: TEXTO_DO_PATCH.corpo, campo: "rev" });
  assert.deepEqual(lerPatchDoChat({ rev: 1.5, nome: "x" }), { ok: false, error: TEXTO_DO_PATCH.corpo, campo: "rev" });
  assert.equal((lerPatchDoChat({ rev: 1, status: "published" }) as { ok: false }).ok, false);
  assert.deepEqual(lerPatchDoChat({ rev: 1 }), { ok: false, error: TEXTO_DO_PATCH.vazio, campo: "corpo" });
});

test("nome: aparado, de 1 a 80", () => {
  assert.deepEqual(lerPatchDoChat({ rev: 1, nome: "   " }), { ok: false, error: TEXTO_DO_PATCH.nome, campo: "nome" });
  assert.deepEqual(lerPatchDoChat({ rev: 1, nome: "x".repeat(81) }), { ok: false, error: TEXTO_DO_PATCH.nome, campo: "nome" });
  assert.ok(lerPatchDoChat({ rev: 1, nome: "x".repeat(80) }).ok);
});

test("rascunho fora da forma: 400 com o caminho dentro do rascunho", () => {
  const r = roteiro();
  r.nodes[1].type = "inventado";
  const lido = lerPatchDoChat({ rev: 1, rascunho: r });
  assert.equal(lido.ok, false);
  assert.match((lido as { campo: string }).campo, /^rascunho\.nodes\.1/);
  assert.equal((lerPatchDoChat({ rev: 1, rascunho: "x" }) as { campo: string }).campo, "rascunho");
});

test("aparência e ajustes fora da forma: o caminho do campo", () => {
  assert.equal((lerPatchDoChat({ rev: 1, aparencia: { cores: { topo: "azul" } } }) as { campo: string }).campo, "aparencia.cores.topo");
  assert.equal((lerPatchDoChat({ rev: 1, ajustes: { destino: { tipo: "pombo" } } }) as { campo: string }).campo, "ajustes.destino.tipo");
});

test("destino grupo: link vazio passa (rascunho); preenchido tem de ser uuid", () => {
  const grupo = (trackedLinkId: string) => ({ rev: 1, ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "grupo", trackedLinkId } } });
  const vazio = lerPatchDoChat(grupo(""));
  assert.ok(vazio.ok);
  assert.equal(linkDoDestino(vazio.patch), null);
  const certo = lerPatchDoChat(grupo(LINK));
  assert.ok(certo.ok);
  assert.equal(linkDoDestino(certo.patch), LINK);
  assert.deepEqual(lerPatchDoChat(grupo("nao-e-uuid")), { ok: false, error: TEXTO_DO_PATCH.link, campo: "ajustes.destino.trackedLinkId" });
  assert.equal(linkDoDestino({ rev: 1, ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "mensagem" } } }), null);
});

test("sites: um inválido recusa tudo; host do Girumo não entra; repetidos contam uma vez; no máximo 10", () => {
  assert.deepEqual(lerPatchDoChat({ rev: 1, dominios: ["loja-exemplo.com.br", "não é site"] }), {
    ok: false,
    error: TEXTO_DO_PATCH.dominio,
    campo: "dominios.1",
  });
  assert.equal((lerPatchDoChat({ rev: 1, dominios: ["www.girumo.com.br"] }) as { campo: string }).campo, "dominios.0");
  assert.equal((lerPatchDoChat({ rev: 1, dominios: ["loja-exemplo.vercel.app"] }) as { campo: string }).campo, "dominios.0");
  const onze = Array.from({ length: 11 }, (_, i) => `s${i}.loja-exemplo.com.br`);
  assert.deepEqual(lerPatchDoChat({ rev: 1, dominios: onze }), { ok: false, error: TEXTO_DO_PATCH.dominios, campo: "dominios" });
  const dezComRepetido = [...onze.slice(0, 10), "S0.loja-exemplo.com.br"];
  assert.equal((lerPatchDoChat({ rev: 1, dominios: dezComRepetido }) as { ok: true; patch: { dominios: string[] } }).patch.dominios.length, 10);
  assert.deepEqual((lerPatchDoChat({ rev: 1, dominios: [] }) as { ok: true; patch: { dominios: string[] } }).patch.dominios, []);
});

test("campanha: uuid ou null", () => {
  assert.deepEqual((lerPatchDoChat({ rev: 1, campaignId: null }) as { ok: true; patch: unknown }).patch, { rev: 1, campaignId: null });
  assert.deepEqual(lerPatchDoChat({ rev: 1, campaignId: "1" }), { ok: false, error: TEXTO_DO_PATCH.campanha, campo: "campaignId" });
});

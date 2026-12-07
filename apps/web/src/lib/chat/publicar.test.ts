// apps/web/src/lib/chat/publicar.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { MODELOS } from "@/lib/chat/modelos";
import { AJUSTES_PADRAO } from "@/lib/chat/schema";
import type { Ajustes, ChatFlow } from "@/lib/chat/tipos";
import { mesmoRoteiro, pendenciasDaPublicacao, pendenciasParaPublicar, revDepoisDeSalvar } from "./publicar";

/** Dados inventados (repo público). */
const roteiro = (): ChatFlow => JSON.parse(JSON.stringify(MODELOS[1].roteiro));
const comDestino = (destino: Ajustes["destino"]): Ajustes => ({ ...AJUSTES_PADRAO, destino });
const codigos = (c: { ajustes: Ajustes; dominios: string[] }) => pendenciasDaPublicacao(c).map((p) => `${p.nivel}:${p.codigo}`);

test("destino: WhatsApp sem número que dê link e grupo sem link são erro; sem site é aviso", () => {
  const site = ["loja-exemplo.com.br"];
  assert.deepEqual(codigos({ ajustes: comDestino({ tipo: "whatsapp", numero: "+5511900000000" }), dominios: site }), []);
  assert.deepEqual(codigos({ ajustes: comDestino({ tipo: "whatsapp", numero: "" }), dominios: site }), ["erro:destino-whatsapp"]);
  assert.deepEqual(codigos({ ajustes: comDestino({ tipo: "whatsapp", numero: "(11) 90000-0000" }), dominios: site }), ["erro:destino-whatsapp"]);
  assert.deepEqual(codigos({ ajustes: comDestino({ tipo: "grupo", trackedLinkId: "" }), dominios: site }), ["erro:destino-grupo"]);
  assert.deepEqual(codigos({ ajustes: comDestino({ tipo: "mensagem" }), dominios: [] }), ["aviso:sem-site"]);
});

test("pendenciasParaPublicar: as do roteiro e as dos ajustes, erros antes dos avisos", () => {
  const r = roteiro();
  r.nodes = r.nodes.map((n) => (n.id === "oi" && n.type === "mensagem" ? { ...n, text: " " } : n));
  const p = pendenciasParaPublicar({ rascunho: r, ajustes: comDestino({ tipo: "whatsapp", numero: "" }), dominios: [] });
  assert.deepEqual(p.map((x) => x.codigo), ["texto-vazio", "destino-whatsapp", "sem-site"]);
  assert.deepEqual(pendenciasParaPublicar({ rascunho: roteiro(), ajustes: AJUSTES_PADRAO, dominios: ["loja-exemplo.com.br"] }), []);
});

test("mesmoRoteiro ignora a ordem das chaves (jsonb) e vê qualquer mudança de conteúdo", () => {
  const a = roteiro();
  const b = JSON.parse(JSON.stringify(a, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v)));
  assert.notEqual(JSON.stringify(a), JSON.stringify(b));
  assert.equal(mesmoRoteiro(a, b), true);
  const c = roteiro();
  c.nodes[0] = { id: "oi", type: "mensagem", text: "Oi de novo!" };
  assert.equal(mesmoRoteiro(a, c), false);
});

test("revDepoisDeSalvar: + 1 quando havia o que salvar", () => {
  assert.equal(revDepoisDeSalvar(7, true), 8);
  assert.equal(revDepoisDeSalvar(7, false), 7);
});

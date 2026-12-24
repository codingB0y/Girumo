import assert from "node:assert/strict";
import { test } from "node:test";

import type { ConversaoDoChat } from "@/lib/chat/lead-google";
import type { LeadDoChat } from "@/lib/chat/lead-meta";

import { conversaoDoChat, leadDoChat, type CadastroDoChat, type DepsDoContatoDoChat } from "./chat";
import type { Caminho } from "./troca";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const EM = new Date("2026-12-24T12:00:00Z");
const LEAD: LeadDoChat = {
  tenantId: LOJA, sessaoId: "s", campaignId: "camp", eventId: "evento", quando: EM, whatsapp: "+5511900000001", email: null, fbc: null, fbp: null, pagina: null, ip: "203.0.113.9",
  userAgent: "Navegador", etiqueta: null,
};
const CONVERSAO: ConversaoDoChat = { tenantId: LOJA, sessaoId: "s", eventId: "evento", quando: EM, conta: "1234567890", conversao: "33", gclid: "Cj0" };
const loja = (modo: "aviso" | "sem_aviso" = "sem_aviso") => ({ aviso: { modo, versao: 1, texto: null, link: null, sem_visita: true, declarado_em: null, declarado_por: null }, telefonesDaLoja: [] });
const DESLIGADA: Caminho = { conversoes: null, loja: null };
const SO_MEDE: Caminho = { conversoes: null, loja: loja() };
const COM_AVISO: Caminho = { conversoes: null, loja: loja("aviso") };
const FILA: Caminho = { conversoes: { yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: null, google: null }, loja: loja() };

function mundo(caminho: Caminho | Error, o: { pode?: boolean | Error; podeDepois?: boolean; pixel?: boolean; soMedir?: boolean; ligou?: boolean } = {}) {
  const passos: string[] = [];
  const linhas: unknown[] = [];
  const perguntas: unknown[] = [];
  const deps: DepsDoContatoDoChat = {
    caminho: async () => { if (caminho instanceof Error) throw caminho; return caminho; },
    pode: async (_t, _c, q) => {
      perguntas.push(q.podeNaVersao);
      const jaEsperou = passos.includes("pausa");
      passos.push("pode");
      if (o.pode instanceof Error) throw o.pode;
      return jaEsperou && o.podeDepois !== undefined ? o.podeDepois : (o.pode ?? true);
    },
    pausa: async () => void passos.push("pausa"),
    pelaFila: async (_t, _c, l, h) => { passos.push("fila"); linhas.push(l[0], h); },
    campanha: async () => ({ id: "camp", name: "C", metadata: { settings: { integracoes: { meta: { pixel_id: o.pixel === false ? "" : "123456789", capi_token: "t".repeat(60), evento: "Lead" } } } } }),
    leadDeAntes: async (l) => { passos.push("antigo"); assert.equal(l, LEAD); return "enviado"; },
    conversaoDeAntes: async (l) => { passos.push("antigo"); assert.equal(l, CONVERSAO); return "enviado"; },
  };
  const cadastro: CadastroDoChat = { cadastroId: "cad", whatsapp: LEAD.whatsapp, soMedir: o.soMedir ?? false, podeNaVersao: 1,
    identificada: { then: (ok: (v: boolean) => void) => { passos.push("esperou"); ok(o.ligou ?? true); } } as never };
  return { deps, passos, linhas, perguntas, cadastro };
}

test("só a loja com conversions vai pela fila; as outras mandam pelo emissor de sempre, com o mesmo pedido", async (t) => {
  t.mock.method(console, "warn", () => {});
  const casos: [string, Caminho | Error, { pode?: boolean | Error; podeDepois?: boolean; soMedir?: boolean; ligou?: boolean }, string[]][] = [
    ["Jornada desligada", DESLIGADA, {}, ["pode", "antigo"]],
    ["só mede", SO_MEDE, {}, ["pode", "antigo"]],
    ["só mede, permissão não lida", SO_MEDE, { pode: new Error("x") }, ["pode", "pode", "pode", "antigo"]],
    ["saiu da lista", SO_MEDE, { pode: false }, ["pode"]],
    ["aviso", COM_AVISO, {}, ["esperou", "pode", "antigo"]],
    ["aviso, sem pode: pergunta de novo quando o pacote da etiqueta já chegou", COM_AVISO, { pode: false }, ["esperou", "pode", "pausa", "pode"]],
    ["aviso, o pode chegou ao banco depois", COM_AVISO, { pode: false, podeDepois: true }, ["esperou", "pode", "pausa", "pode", "antigo"]],
    ["aviso, sem pode e sem a pessoa ligada: esperar não muda nada", COM_AVISO, { pode: false, ligou: false }, ["esperou", "pode"]],
    ["aviso, só medir neste navegador", COM_AVISO, { pode: false, soMedir: true }, ["esperou", "pode"]],
    ["aviso, permissão não lida", COM_AVISO, { pode: new Error("x") }, ["esperou", "pode", "pode", "pode"]],
    ["fila", FILA, {}, ["esperou", "fila"]],
    ["fila, só medir com a pessoa ligada: a fila decide", FILA, { soMedir: true }, ["esperou", "fila"]],
    ["fila, só medir que não chegou ao banco", FILA, { soMedir: true, ligou: false }, ["esperou"]],
    ["aviso, só medir que não chegou ao banco", COM_AVISO, { soMedir: true, ligou: false }, ["esperou"]],
    ["sem saber o caminho", new Error("x"), {}, []],
  ];
  await Promise.all(casos.flatMap(([nome, caminho, o, espera]) => [
    (async () => { const m = mundo(caminho, o); await leadDoChat(LEAD, m.cadastro, m.deps); assert.deepEqual(m.passos, espera, `meta: ${nome}`); })(),
    (async () => { const m = mundo(caminho, o); await conversaoDoChat(CONVERSAO, m.cadastro, m.deps); assert.deepEqual(m.passos, espera, `google: ${nome}`); })(),
  ]));
});

test("na fila entra a chave da conversa, com o pixel da campanha do chat e a conta do chat; sem eles, nada", async () => {
  const m = mundo(FILA);
  await leadDoChat(LEAD, m.cadastro, m.deps);
  await conversaoDoChat(CONVERSAO, m.cadastro, m.deps);
  assert.deepEqual(m.linhas, [
    { evento: "contato", plataforma: "meta", chave: "evento", em: EM, destino: "123456789", cadastroId: "cad" }, { ip: "203.0.113.9", userAgent: "Navegador" },
    { evento: "contato", plataforma: "google", chave: "evento", em: EM, destino: "1234567890/33", cadastroId: "cad" }, { ip: null, userAgent: "" },
  ]);
  const n = mundo(FILA, { pixel: false });
  assert.equal(await leadDoChat(LEAD, n.cadastro, n.deps), "sem_pixel");
  assert.equal(await leadDoChat({ ...LEAD, campaignId: null }, n.cadastro, n.deps), "sem_pixel");
  assert.equal(await conversaoDoChat({ ...CONVERSAO, gclid: " " }, n.cadastro, n.deps), "sem_clique");
  assert.equal(await conversaoDoChat({ ...CONVERSAO, conta: null }, n.cadastro, n.deps), "sem_conta");
  assert.deepEqual(n.linhas, []);
});

test("a permissão recebe o 'pode' que veio no pedido, menos de quem disse só medir nele", async () => {
  for (const [soMedir, espera] of [[false, 1], [true, null]] as const) {
    const m = mundo(COM_AVISO, { soMedir });
    await leadDoChat(LEAD, m.cadastro, m.deps);
    await conversaoDoChat(CONVERSAO, m.cadastro, m.deps);
    assert.deepEqual(m.perguntas, [espera, espera]);
  }
});

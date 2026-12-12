import assert from "node:assert/strict";
import { test } from "node:test";
import { RECIPES } from "@/lib/ig/flow/recipes";
import { lojaFalou, soMandouMidia, textosDosFluxos, type MensagemDaConversa } from "./loja-falou";

const ELA = Date.parse("2026-10-06T11:59:58Z");
const msg = (direction: "incoming" | "outgoing", segundosAntes: number, extra: Partial<MensagemDaConversa> = {}): MensagemDaConversa => ({ direction, createdAt: new Date(ELA - segundosAntes * 1000).toISOString(), message: "Oi, chegou kit novo", attachments: [], ...extra });
const falou = (mensagens: MensagemDaConversa[], textos: string[] = []) => lojaFalou(mensagens, { escreveuMs: ELA, textosDoRobo: new Set(textos) });

test("mensagem da loja nas 24 h antes da dela conta; mais velha, não", () => {
  assert.equal(falou([msg("incoming", 0), msg("outgoing", 3 * 3600)]), true);
  assert.equal(falou([msg("incoming", 0), msg("outgoing", 23 * 3600)]), true);
  assert.equal(falou([msg("incoming", 0), msg("outgoing", 25 * 3600)]), false);
  assert.equal(falou([msg("incoming", 0)]), false);
  assert.equal(falou([]), false);
});

test("foto, vídeo ou áudio sem texto também é a loja falando", () => {
  assert.equal(falou([msg("outgoing", 600, { message: null, attachments: [{ type: "video" }] })]), true);
});

test("resposta automática de outra ferramenta não conta: sai depois da mensagem dela ou segundos depois de uma anterior", () => {
  assert.equal(falou([msg("incoming", 0), msg("outgoing", -2)]), false, "respondeu esta mensagem antes do robô");
  assert.equal(falou([msg("incoming", 0), msg("outgoing", 1), msg("incoming", 3)]), false, "respondeu a primeira de duas mensagens seguidas");
  assert.equal(falou([msg("incoming", 0), msg("outgoing", 60), msg("incoming", 90)]), true, "30 s depois é gente digitando");
  assert.equal(falou([msg("incoming", 0), msg("outgoing", -40)]), true, "a loja respondeu enquanto a leitura demorava");
});

test("o que o robô mandou não conta: cartão com botões e texto de bloco de fluxo no ar", () => {
  assert.equal(falou([msg("outgoing", 269, { message: null, attachments: [{ type: "template" }] })]), false);
  assert.equal(falou([msg("outgoing", 269, { message: "Quer o link? Responde SIM. " })], ["Quer o link? Responde SIM."]), false);
});

test("data que não parseia não conta", () => {
  assert.equal(falou([msg("outgoing", 60, { createdAt: "ontem" })]), false);
});

test("textosDosFluxos junta os textos de todos os blocos, sem vazio", () => {
  const def = RECIPES.dm_invite.build();
  const textos = textosDosFluxos([{ id: "f", version: 1, published: { ...def, nodes: def.nodes.map((n) => (n.type === "invite" ? { ...n, text: "  Entra no grupo  " } : n)) } }]);
  assert.equal(textos.has("Entra no grupo"), true);
  assert.equal(textos.has(""), false);
});

test("só mandou mídia: foto, vídeo ou post antes não contam; texto dela ou do robô nas 24 h, sim", () => {
  const so = (mensagens: MensagemDaConversa[], textos: string[] = []) => soMandouMidia(mensagens, { escreveuMs: ELA, textosDoRobo: new Set(textos) });
  const video = msg("incoming", 1, { message: null, attachments: [{ type: "video" }] });
  assert.equal(so([msg("incoming", 0), video, msg("incoming", 15, { message: "", attachments: [{ type: "share" }] })]), true);
  assert.equal(so([msg("incoming", 0), video, msg("incoming", 60)]), false, "ela já tinha escrito");
  assert.equal(so([msg("incoming", 0), video, msg("incoming", 25 * 3600)]), true, "texto de mais de um dia");
  assert.equal(so([msg("incoming", 0), video, msg("outgoing", 60, { message: "Responde SIM" })], ["Responde SIM"]), false, "o robô já falou");
  assert.equal(so([msg("incoming", 0), msg("outgoing", 1, { message: "Olá! Já te respondemos" }), video]), true, "resposta automática de outra ferramenta");
});

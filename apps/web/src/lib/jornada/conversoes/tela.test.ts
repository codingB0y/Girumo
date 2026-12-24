import assert from "node:assert/strict";
import { test } from "node:test";

import type { OpcoesDasConversoes } from "./painel";
import {
  AVISOS_DA_TELA, confirmacaoDoEnvio, escolhaDoFormulario, formularioDaEscolha, oQueSumiu, semDestino, umPixelSo, testePassou, valorDoAviso,
} from "./tela";

const OPCOES: OpcoesDasConversoes = {
  pixels: [{ campanhaId: "11111111-1111-4111-8111-111111111111", nome: "Campanha Exemplo", pixelId: "123456789012345", temCodigoDeTeste: false }],
  google: { situacao: "ok", conta: "1234567890", acoes: [{ id: "11", nome: "Contato" }, { id: "22", nome: "Compra" }] },
};
const PREENCHIDO = { campanha: "", google: "conta" as const, contatoBom: "11", venda: "22", yampiMeta: "sim" as const, yampiGoogle: "nao" as const };

test("o formulário vazio não tem resposta padrão para a Yampi", () => {
  const f = formularioDaEscolha(null);
  assert.deepEqual([f.yampiMeta, f.yampiGoogle, f.google, f.campanha], ["", "", "nao", ""]);
  assert.ok("falta" in escolhaDoFormulario(f, OPCOES));
});

test("o formulário vira a escolha", () => {
  assert.deepEqual(escolhaDoFormulario(PREENCHIDO, OPCOES), {
    conversoes: { yampi_ja_avisa: { meta: true, google: false }, meta_campaign_id: null, google: { account_id: "1234567890", contato_bom: "11", venda: "22" } },
  });
  const sem = escolhaDoFormulario({ ...PREENCHIDO, google: "nao" }, OPCOES);
  assert.ok("conversoes" in sem && sem.conversoes.google === null);
  assert.ok("falta" in escolhaDoFormulario({ ...PREENCHIDO, venda: "11" }, OPCOES), "as duas ações não podem ser iguais");
  const vazias = escolhaDoFormulario({ ...PREENCHIDO, contatoBom: "", venda: "" }, OPCOES);
  assert.deepEqual("conversoes" in vazias && vazias.conversoes.google, { account_id: "1234567890", contato_bom: null, venda: null });
});

test("o que está gravado volta para o formulário", () => {
  const gravado = { yampi_ja_avisa: { meta: false, google: true }, meta_campaign_id: OPCOES.pixels[0].campanhaId, google: { account_id: "1234567890", contato_bom: null, venda: "22" } };
  assert.deepEqual(formularioDaEscolha(gravado), {
    campanha: OPCOES.pixels[0].campanhaId, google: "conta", contatoBom: "", venda: "22", yampiMeta: "nao", yampiGoogle: "sim",
  });
});

test("ligar só com o teste do que está escolhido; sem pixel, a Meta não conta", () => {
  const ok = { meta: { ok: true, frase: "" }, google: { ok: true, frase: "" } };
  assert.equal(testePassou(ok, "a", "a", true), true);
  assert.equal(testePassou(ok, "a", "b", true), false);
  assert.equal(testePassou(null, "a", "a", true), false);
  const semMeta = { meta: { ok: false, frase: "" }, google: { ok: true, frase: "" } };
  assert.equal(testePassou(semMeta, "a", "a", true), false);
  assert.equal(testePassou(semMeta, "a", "a", false), true);
});

test("sem pixel e sem Google não há para onde mandar", () => {
  assert.equal(semDestino(OPCOES), false);
  assert.equal(semDestino({ pixels: [], google: { situacao: "sem_conexao", conta: null, acoes: [] } }), true);
  assert.equal(semDestino({ ...OPCOES, pixels: [] }), false);
});

test("a confirmação diz o que vai, para onde e o que muda", () => {
  const r = escolhaDoFormulario(PREENCHIDO, OPCOES);
  assert.ok("conversoes" in r);
  const frases = confirmacaoDoEnvio(r.conversoes, OPCOES).join(" ");
  for (const pedaco of ["pixel 123456789012345", "conta 1234567890", "embaralhados", "Lead do site", "Bling", "5 minutos"]) assert.match(frases, new RegExp(pedaco));
});

test("o valor de cada aviso", () => {
  assert.deepEqual(AVISOS_DA_TELA.map((a) => a.evento), ["contato", "contato_bom", "pedido", "venda"]);
  assert.equal(valorDoAviso(1234.5), "R$ 1.234,50");
  assert.equal(valorDoAviso(null), "sem valor");
});

test("id guardado que não está mais nas opções é zerado, e a tela avisa", () => {
  const gravado = {
    yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: "99999999-9999-4999-8999-999999999999",
    google: { account_id: "1234567890", contato_bom: "11", venda: "77" },
  };
  const f = formularioDaEscolha(gravado, OPCOES);
  assert.deepEqual([f.campanha, f.google, f.contatoBom, f.venda], ["", "conta", "11", ""]);
  assert.deepEqual(oQueSumiu(gravado, OPCOES), ["a campanha do pixel", "a ação da Venda paga"]);
  const outraConta = { ...gravado, meta_campaign_id: null, google: { account_id: "5555555555", contato_bom: "11", venda: "22" } };
  const g = formularioDaEscolha(outraConta, OPCOES);
  assert.deepEqual([g.google, g.contatoBom, g.venda], ["nao", "", ""]);
  assert.deepEqual(oQueSumiu(outraConta, OPCOES), ["a conta do Google Ads"]);
  // Sem leitura do Google não dá para dizer que sumiu.
  const sem = { ...OPCOES, google: { situacao: "sem_resposta" as const, conta: "1234567890", acoes: [] } };
  assert.equal(formularioDaEscolha(gravado, sem).venda, "77");
  assert.deepEqual(oQueSumiu(null, OPCOES), []);
});

test("\"a única que a loja tiver\" só com um pixel só", () => {
  const [um] = OPCOES.pixels;
  const mesma = { ...um, campanhaId: "22222222-2222-4222-8222-222222222222" };
  assert.equal(umPixelSo(OPCOES), true);
  assert.equal(umPixelSo({ ...OPCOES, pixels: [um, mesma] }), true);
  assert.equal(umPixelSo({ ...OPCOES, pixels: [um, { ...mesma, pixelId: "999" }] }), false);
});

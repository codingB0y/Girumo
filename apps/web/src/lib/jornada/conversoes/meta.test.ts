import assert from "node:assert/strict";
import { test } from "node:test";

import { eventoInitiateCheckout, eventoPurchase, type EntradaEvento } from "@/lib/bling/eventos-meta";
import { buildCapiPayload } from "@/lib/campaigns/meta-capi";
import { eventoLeadDoChat } from "@/lib/chat/lead-meta";
import { hashesDoCliente, sha256Hex } from "@/lib/meta/dados-do-cliente";

import { corpoDaMeta, lerFalhaDaMeta, type DadosParaMeta } from "./meta";

/** O corpo da fila contra o que os emissores de hoje mandam, campo a campo: é o que o C2b troca. */

const EM = new Date("2026-12-24T12:00:00.700Z");
const WHATSAPP = "+5511900000001";
const EMAIL = "cliente@loja-exemplo.com.br";
const FBC = "fb.1.1700000000000.clique";
const FBP = "fb.1.1700000000000.123";
const dados = (m: Partial<DadosParaMeta> = {}): DadosParaMeta => ({
  chave: "chave-1", em: EM, hashes: { ph: [sha256Hex("5511900000001")], external_id: sha256Hex("1100000001") }, fbc: FBC, fbp: FBP, cadastro: null, venda: null,
  campanha: { nome: "Campanha", evento: "Lead" }, daHora: null, ...m,
});

test("contato do chat: o mesmo Lead de hoje", () => {
  const pagina = "https://loja-exemplo.com.br/kit";
  const hoje = eventoLeadDoChat({
    eventId: "chave-1", quando: EM, whatsapp: WHATSAPP, email: EMAIL, fbc: FBC, fbp: FBP, pagina,
    ip: "203.0.113.9", userAgent: "Navegador", etiqueta: "Quente",
  });
  const cadastro = { porta: "chat" as const, whatsapp: WHATSAPP, emailHash: sha256Hex(EMAIL), pagina, etiqueta: "Quente", fbclid: null, campanhaId: null };
  assert.deepEqual(corpoDaMeta("contato", dados({ cadastro, daHora: { ip: "203.0.113.9", userAgent: "Navegador" } })), hoje);
  // Na segunda tentativa já não há IP nem navegador, e o resto é igual.
  const user_data = { ...hoje.user_data };
  delete user_data.client_ip_address;
  delete user_data.client_user_agent;
  assert.deepEqual(corpoDaMeta("contato", dados({ cadastro })), { ...hoje, user_data });
});

test("contato da página: o mesmo Lead de hoje, mais o telefone em hash para a tentativa sem IP", () => {
  const pagina = "https://www.girumo.com.br/s/loja-exemplo/vip";
  const [hoje] = buildCapiPayload({
    eventName: "Contact", eventId: "chave-1", eventTimeMs: EM.getTime(), sourceUrl: pagina, clientIp: "203.0.113.9", userAgent: "Navegador", fbclid: null, fbp: FBP,
    campaignName: "Campanha", groupId: null,
  }).data;
  hoje.user_data.fbc = FBC;
  const corpo = corpoDaMeta("contato", dados({
    cadastro: { porta: "pagina", whatsapp: WHATSAPP, emailHash: null, pagina, etiqueta: null, fbclid: null, campanhaId: null }, campanha: { nome: "Campanha", evento: "Contact" },
    daHora: { ip: "203.0.113.9", userAgent: "Navegador" },
  }));
  assert.deepEqual(corpo, { ...hoje, user_data: { ...hoje.user_data, ph: [sha256Hex("5511900000001")] } });
});

const contatoDoBling = hashesDoCliente({
  nome: "Cliente Exemplo", pessoaFisica: true, emails: [EMAIL], telefones: [WHATSAPP], nascimento: "1990-01-02", sexo: "F", cidade: "São Paulo", uf: "SP", cep: "01000-000", pais: null,
}, "1100000001", EM);
const entrada: EntradaEvento = {
  pedidoBlingId: 71, numero: "501", total: 149.9, quando: EM, hashes: contatoDoBling, fbc: FBC, fbp: FBP, origem: "anuncio", faixa: "alto",
};
const doBling = { bling: 71, numero: "501", valor: 149.9, origem: "anuncio", faixa: "alto" } as const;

test("pedido e venda do Bling: os mesmos InitiateCheckout e Purchase de hoje", () => {
  assert.deepEqual(corpoDaMeta("venda", dados({ chave: "bling-71", hashes: contatoDoBling, venda: doBling })), eventoPurchase(entrada));
  assert.deepEqual(corpoDaMeta("pedido", dados({ chave: "bling-ic-71", hashes: contatoDoBling, venda: doBling })), eventoInitiateCheckout(entrada));
  // A que saiu como Yampi e ganhou o Bling numa nova tentativa não troca de chave.
  assert.equal(corpoDaMeta("venda", dados({ chave: "yampi-501", hashes: contatoDoBling, venda: doBling }))?.event_id, "yampi-501");
});

test("venda só da Yampi e contato bom: valor em reais, e só o que identifica", () => {
  assert.deepEqual(corpoDaMeta("venda", dados({ chave: "yampi-501", venda: { bling: null, numero: "501", valor: 99.999, origem: "grupo", faixa: "normal" } })), {
    event_name: "Purchase", event_time: 1798113600, event_id: "yampi-501", action_source: "other",
    user_data: { ph: [sha256Hex("5511900000001")], external_id: sha256Hex("1100000001"), fbc: FBC, fbp: FBP },
    custom_data: { value: 100, currency: "BRL", order_id: "501", origem: "grupo", faixa: "normal" },
  });
  assert.deepEqual(corpoDaMeta("contato_bom", dados({ hashes: contatoDoBling, fbc: null, fbp: null })), {
    event_name: "ContatoBom", event_time: 1798113600, event_id: "chave-1", action_source: "other",
    user_data: { em: contatoDoBling.em, ph: contatoDoBling.ph, external_id: contatoDoBling.external_id }, custom_data: {},
  });
});

test("sem quem identificar, ou sem a venda e o cadastro: não há corpo", () => {
  assert.equal(corpoDaMeta("contato_bom", dados({ hashes: { country: "x" }, fbc: null, fbp: null })), null);
  assert.equal(corpoDaMeta("venda", dados()), null);
  assert.equal(corpoDaMeta("contato", dados()), null);
});

test("a recusa da Meta: código que não vale, fora do ar e evento torto, sem a mensagem", () => {
  const e = (code: number, error_subcode?: number) => lerFalhaDaMeta({ code, error_subcode });
  assert.deepEqual([e(190), e(200), e(10), e(100, 33)].map((f) => f.tipo), Array(4).fill("credencial"));
  assert.deepEqual([e(1), e(2), e(4), e(613), e(80004), lerFalhaDaMeta(undefined)].map((f) => f.tipo), Array(6).fill("espera"));
  assert.deepEqual(e(100, 2804050), { tipo: "recusa", codigo: "meta 100/2804050" });
});

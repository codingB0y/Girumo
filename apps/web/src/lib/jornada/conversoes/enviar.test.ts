import assert from "node:assert/strict";
import { test } from "node:test";

import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import type { LinhaDaFila, LinhaParaConferir, ResultadoDaLinha } from "@/lib/stores/jornada-conversoes";
import type { DadosDaLinha } from "@/lib/stores/jornada-conversoes-dados";

import type { Conversoes } from "./config";
import { conferirGoogle, enviarDividindo, esvaziarFila, pixelDaLoja, type DepsDoEnvio } from "./enviar";
import { conversaoNaHora } from "./na-hora";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGORA = new Date("2026-12-24T12:00:00Z");
const CAMPANHA = "cccccccc-0000-4000-8000-000000000001";
const TOKEN = "t".repeat(60);
const campanha = (id: string, pixel_id: string, test_code = "") => ({ id, name: "Campanha", metadata: { settings: { integracoes: { meta: { pixel_id, capi_token: TOKEN, evento: "Lead", test_code } } } } });
const LIGADA: Conversoes = { yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: CAMPANHA, google: { account_id: "1234567890", contato_bom: "11", venda: "22" } };

let serie = 0;
const linha = (m: Partial<LinhaDaFila> = {}): LinhaDaFila => ({
  id: `linha-${++serie}`, evento: "venda", plataforma: "meta", chave: `yampi-${serie}`, destino: null, pessoaId: "p", vendaId: "v", cadastroId: null,
  em: AGORA, criadaEm: AGORA, valor: 100, motivo: null, tentativas: 0, enviadaEm: null, posse: "posse", ...m,
});
const dados = (m: Partial<DadosDaLinha> = {}): DadosDaLinha => ({
  esquecida: false, venda: { cancelada: false, daYampi: true, aberta: false, semDetalhe: false, parNaFila: false }, navegadores: [], telefones: ["1190000001"], emails: [], clique: null,
  visitou: (m.navegadores ?? []).length > 0, telefonesDeQuemRepete: [],
  meta: { hashes: { ph: [sha256Hex("5511990000001")] }, fbc: null, fbp: null, cadastro: null, venda: { bling: null, numero: "501", valor: 100, origem: "anuncio", faixa: "normal" } }, ...m,
});

type Mundo = { linhas: LinhaDaFila[]; dados?: (l: LinhaDaFila) => DadosDaLinha; aviso?: object; optouts?: string[]; temYampi?: boolean; deps?: Partial<DepsDoEnvio> };
function mundo(m: Mundo) {
  const gravados: ResultadoDaLinha[] = [];
  const meta: { pixelId: string; chaves: string[]; teste?: string }[] = [];
  const google: { corpo: { destinations: { productDestinationId: string }[]; events: { transactionId: string; conversionValue?: number }[] }; token?: string }[] = [];
  const reautorizar: unknown[] = [];
  let resta = m.linhas;
  const deps: DepsDoEnvio = {
    agora: () => AGORA,
    aviso: async () => ({ aviso: { modo: "sem_aviso", versao: 1, sem_visita: true, declarado_em: null, ...m.aviso } as never, telefonesDaLoja: [] }),
    optouts: async () => new Set(m.optouts ?? []),
    campanhas: async () => [campanha(CAMPANHA, "111111")],
    credencial: async () => ({ tipo: "loja", token: "tk-google", loginConta: null, selo: "selo" }),
    marcarReautorizar: async (...a) => void reautorizar.push(a),
    dados: async (_t, linhas) => new Map(linhas.map((l) => [l.id, (m.dados ?? (() => dados()))(l)])),
    pegar: async (_t, plataformas, limite) => {
      const vez = resta.filter((l) => plataformas.includes(l.plataforma)).slice(0, limite);
      resta = resta.filter((l) => !vez.includes(l));
      return vez;
    },
    gravar: async (_t, posse, linhas) => {
      assert.equal(posse, "posse");
      gravados.push(...linhas);
      return linhas.length;
    },
    paraConferir: async () => [],
    gravarConferencia: async () => {},
    temYampi: async () => m.temYampi ?? false,
    meta: async (a) => {
      meta.push({ pixelId: a.pixelId, chaves: a.payload.data.map((e) => e.event_id), teste: a.payload.test_event_code });
      return { ok: true };
    },
    google: async (corpo, _ids, token) => {
      google.push({ corpo: corpo as never, token });
      return { ok: true, requestId: "pedido-1" };
    },
    resultado: async () => ({ ok: true, json: {} }),
    ...m.deps,
  };
  const rodar = (conversoes = LIGADA) => esvaziarFila(LOJA, { conversoes, plataformas: ["meta", "google"], acabou: () => false }, deps);
  return { deps, gravados, meta, google, reautorizar, rodar, de: (id: string) => gravados.find((g) => g.id === id) };
}

test("manda e grava: Meta num pedido só, Google com o número do pedido e o índice de cada um", async () => {
  const [a, b, c, d] = [linha(), linha(), linha({ plataforma: "google" }), linha({ plataforma: "google" })];
  const m = mundo({ linhas: [a, b, c, d] });
  const r = await m.rodar();
  assert.deepEqual(m.meta, [{ pixelId: "111111", chaves: [a.chave, b.chave], teste: undefined }]);
  assert.deepEqual(m.google.map((g) => [g.token, g.corpo.destinations[0].productDestinationId, g.corpo.events.map((e) => e.transactionId)]), [["tk-google", "22", [c.chave, d.chave]]]);
  assert.deepEqual(m.de(d.id), {
    id: d.id, status: "enviado", reason: null, attempts: 0, next_at: null, sent_at: AGORA.toISOString(), dest_ref: "1234567890/22", last_error: null, request_id: "pedido-1", request_index: 1,
  });
  assert.equal(m.de(a.id)?.dest_ref, "111111");
  assert.deepEqual([r.enviadas, r.pulados, r.falhas, [...r.usadas]], [4, 0, 0, ["meta", "google"]]);
});

test("só medir no site: a venda que chega pelo Bling não sai, e nem o hash nasce", async () => {
  const l = linha({ chave: "bling-71" });
  const m = mundo({ linhas: [l], dados: () => dados({ navegadores: [{ resposta: "pode", versao: 1 }, { resposta: "so_medir", versao: 1 }] }) });
  await m.rodar();
  assert.deepEqual(m.meta, []);
  assert.deepEqual(m.de(l.id), { id: l.id, status: "pulado", reason: "sem_permissao", attempts: 0, next_at: new Date(AGORA.getTime() + 3_600_000).toISOString() });
});

test("cada motivo de pular", async () => {
  const casos: [string, Mundo["dados"], Partial<LinhaDaFila>, Partial<Mundo>, Conversoes?][] = [
    ["descadastro", undefined, {}, { optouts: ["1190000001"] }],
    ["descadastro", () => dados({ esquecida: true }), {}, {}],
    ["sem_permissao", () => dados({ navegadores: [{ resposta: "pode", versao: 1 }] }), {}, { aviso: { modo: "aviso", versao: 2 } }],
    ["sem_permissao", undefined, {}, { aviso: { modo: "aviso", sem_visita: false } }],
    ["velho", undefined, { em: new Date(AGORA.getTime() - 8 * 86_400_000) }, {}],
    ["cancelada", () => dados({ venda: { cancelada: true, daYampi: true, aberta: false, semDetalhe: false, parNaFila: false } }), {}, {}],
    ["ja_avisado_pela_yampi", undefined, {}, {}, { ...LIGADA, yampi_ja_avisa: { meta: true, google: true } }],
    ["desligado", undefined, { plataforma: "google" }, {}, { ...LIGADA, google: null }],
    ["sem_conta", undefined, { plataforma: "google" }, {}, { ...LIGADA, google: { account_id: "1234567890", contato_bom: "11", venda: null } }],
    ["sem_conta", undefined, { plataforma: "google" }, { deps: { credencial: async () => ({ tipo: "girumo" }) } }],
    ["sem_conta", undefined, {}, { deps: { campanhas: async () => [campanha(CAMPANHA, "")] } }],
    ["sem_conta", undefined, {}, { deps: { campanhas: async () => [campanha("outra", "222222")] } }],
    ["sem_dado", () => dados({ telefones: [], meta: { ...dados().meta, hashes: {} } }), {}, {}],
  ];
  for (const [motivo, d, l, extra, c] of casos) {
    const x = linha(l);
    const m = mundo({ linhas: [x], dados: d, ...extra });
    await m.rodar(c);
    assert.deepEqual([m.de(x.id)?.status, m.de(x.id)?.reason, m.meta.length + m.google.length], ["pulado", motivo, 0], motivo);
  }
});

test("o pedido do Bling espera a venda dele chegar na Jornada, sem gastar tentativa; velho, desiste", async () => {
  const semVenda = () => dados({ venda: null });
  const [nova, velha, enviada] = [linha({ chave: "bling-71" }), linha({ chave: "bling-72", em: new Date(AGORA.getTime() - 8 * 86_400_000) }), linha({ chave: "yampi-9" })];
  const m = mundo({ linhas: [nova, velha, enviada], dados: semVenda });
  await m.rodar();
  assert.deepEqual(m.de(nova.id), { id: nova.id, status: "pendente", reason: null, attempts: 0, next_at: new Date(AGORA.getTime() + 120_000).toISOString(), last_error: null });
  assert.equal(m.de(velha.id)?.reason, "velho");
});

// Mudou no C2c: a loja com Yampi espera o número também quando a Yampi NÃO avisa a plataforma. Sem isso `yampi-<n>` e `bling-<id>`
// saíam os dois, e a mesma compra contava duas vezes. Loja sem Yampi continua mandando na hora.
test("espera também a venda que a Jornada ainda vê aberta e, na loja com Yampi, o número da loja, por até 6 h", async () => {
  const venda = (m: object) => () => dados({ venda: { cancelada: false, daYampi: false, aberta: false, semDetalhe: false, parNaFila: false, ...m } });
  const avisa: Conversoes = { ...LIGADA, yampi_ja_avisa: { meta: true, google: true } };
  const velha = { em: new Date(AGORA.getTime() - 7 * 3_600_000), criadaEm: new Date(AGORA.getTime() - 7 * 3_600_000) };
  // O Bling data de ontem ao meio-dia o pedido que só viu hoje: o que conta é há quanto tempo a linha espera.
  const deOntem = { em: new Date(AGORA.getTime() - 24 * 3_600_000) };
  for (const [nome, v, c, l, status, temYampi = false] of [
    ["aberta", { aberta: true, cancelada: true }, LIGADA, {}, "pendente"],
    ["aberta, no InitiateCheckout", { aberta: true }, LIGADA, { evento: "pedido", chave: "bling-ic-71" }, "enviado"],
    ["sem detalhe, a Yampi avisa", { semDetalhe: true }, avisa, {}, "pendente"],
    ["sem detalhe, loja sem Yampi", { semDetalhe: true }, LIGADA, {}, "enviado"],
    ["sem detalhe, a Yampi não avisa a Meta", { semDetalhe: true }, LIGADA, {}, "pendente", true],
    ["sem detalhe, a Yampi não avisa o Google", { semDetalhe: true }, LIGADA, { plataforma: "google" }, "pendente", true],
    ["com o número lido e sem par", {}, LIGADA, {}, "enviado", true],
    ["sem detalhe há 7 h, a Yampi não avisa", { semDetalhe: true }, LIGADA, velha, "enviado", true],
    ["sem detalhe, no InitiateCheckout", { semDetalhe: true }, LIGADA, { evento: "pedido", chave: "bling-ic-71" }, "enviado", true],
    ["o par apareceu, e a da Yampi ainda está na fila", { daYampi: true, parNaFila: true }, LIGADA, {}, "pendente", true],
    ["o par na fila há 7 h: a próxima colheita resolve", { daYampi: true, parNaFila: true }, LIGADA, velha, "pendente", true],
    ["pedido de ontem, visto agora", { semDetalhe: true }, LIGADA, deOntem, "pendente", true],
    ["sem detalhe há 7 h", { semDetalhe: true }, avisa, velha, "enviado"],
  ] as const) {
    const x = linha({ chave: "bling-71", ...l });
    const m = mundo({ linhas: [x], dados: venda(v), temYampi });
    await m.rodar(c);
    assert.equal(m.de(x.id)?.status, status, nome);
  }
});

test("a Yampi avisa uma plataforma e não a outra: a venda sai só na outra", async () => {
  const linhas = [linha(), linha({ plataforma: "google" })];
  const m = mundo({ linhas });
  await m.rodar({ ...LIGADA, yampi_ja_avisa: { meta: true, google: false } });
  assert.deepEqual([m.meta.length, m.google.length, m.de(linhas[0].id)?.reason], [0, 1, "ja_avisado_pela_yampi"]);
});

test("desligada: termina o que esperava e o que era do emissor antigo; o pulado que só existe na fila não volta", async () => {
  const espera = linha();
  const pulada = linha({ motivo: "sem_permissao" });
  const doBling = linha({ chave: "bling-71", motivo: "sem_permissao", destino: "111111" });
  const m = mundo({ linhas: [espera, pulada, doBling] });
  await esvaziarFila(LOJA, { conversoes: LIGADA, plataformas: ["meta", "google"], acabou: () => false, desligada: true }, m.deps);
  assert.deepEqual([espera, pulada, doBling].map((l) => [m.de(l.id)?.status, m.de(l.id)?.reason]), [["enviado", null], ["pulado", "desligado"], ["enviado", null]]);
});

test("um evento torto não derruba os outros: o lote se divide até achar, e só ele conta tentativa", async () => {
  const linhas = Array.from({ length: 7 }, () => linha());
  const torta = linhas[4];
  let pedidos = 0;
  const m = mundo({ linhas, deps: { meta: async (a) => {
    pedidos += 1;
    return a.payload.data.some((e) => e.event_id === torta.chave) ? { ok: false, error: "com +5511900000001", raw: { code: 100, error_subcode: 2804050 } } : { ok: true };
  } } });
  await m.rodar();
  assert.equal(m.gravados.filter((g) => g.status === "enviado").length, 6);
  assert.deepEqual(m.de(torta.id), { id: torta.id, status: "pendente", reason: null, attempts: 1, next_at: "2026-12-24T12:05:00.000Z", last_error: "meta 100/2804050" });
  assert.ok(pedidos <= 7, String(pedidos));
  const teimosa = linha({ tentativas: 2 });
  const n = mundo({ linhas: [teimosa], deps: { meta: async () => ({ ok: false, raw: { code: 100 } }) } });
  await n.rodar();
  assert.deepEqual([n.de(teimosa.id)?.status, n.de(teimosa.id)?.next_at], ["falhou", null]);
});

test("a Meta fora do ar: um pedido só, tudo volta à fila no mesmo destino, e o Google segue", async () => {
  const linhas = [...Array.from({ length: 60 }, () => linha()), linha({ plataforma: "google" })];
  let pedidos = 0;
  const m = mundo({ linhas, deps: { meta: async () => { pedidos += 1; return { ok: false, error: "timeout" }; } } });
  const r = await m.rodar();
  assert.equal(pedidos, 1);
  assert.deepEqual(r.paradas, { meta: { tipo: "espera" } });
  assert.equal(m.google.length, 1);
  const volta = m.de(linhas[0].id);
  assert.deepEqual([volta?.status, volta?.attempts, volta?.dest_ref, volta?.next_at], ["pendente", 1, "111111", "2026-12-24T12:05:00.000Z"]);
});

test("código recusado: para a plataforma, não gasta tentativa e não prende o destino", async () => {
  const [a, g] = [linha({ tentativas: 3 }), linha({ plataforma: "google" })];
  const m = mundo({ linhas: [a, g], deps: {
    meta: async () => ({ ok: false, raw: { code: 190 } }),
    google: async () => ({ ok: false, status: 401, erro: "sem acesso" }),
  } });
  const r = await m.rodar();
  assert.deepEqual([m.de(a.id)?.status, m.de(a.id)?.attempts, m.de(a.id)?.dest_ref], ["pendente", 3, undefined]);
  assert.deepEqual([r.paradas.meta, r.paradas.google?.tipo], [{ tipo: "credencial", selo: sha256Hex(TOKEN).slice(0, 12) }, "credencial"]);
  assert.deepEqual(m.reautorizar, [[LOJA, "api_401", "selo"]]);
});

test("cancelada depois do envio: o Google recebe zero com a mesma chave; sem permissão, nada vai e fica como estava", async () => {
  const l = linha({ plataforma: "google", motivo: "cancelada", enviadaEm: "2026-12-20T12:00:00Z", em: new Date("2026-12-10T12:00:00Z"), chave: "yampi-9" });
  const cancelada = () => dados({ venda: { cancelada: true, daYampi: true, aberta: false, semDetalhe: false, parNaFila: false } });
  const m = mundo({ linhas: [l], dados: cancelada });
  await m.rodar();
  assert.deepEqual(m.google[0].corpo.events.map((e) => [e.transactionId, e.conversionValue]), [["yampi-9", 0]]);
  assert.deepEqual([m.de(l.id)?.status, m.de(l.id)?.reason, m.de(l.id)?.value], ["enviado", "cancelada", 0]);
  const n = mundo({ linhas: [l], dados: () => ({ ...cancelada(), navegadores: [{ resposta: "so_medir", versao: 1 }] }) });
  await n.rodar();
  assert.deepEqual([n.google.length, n.de(l.id)], [0, { id: l.id, status: "enviado", reason: "cancelada", attempts: 0, next_at: null }]);
});

test("o que saiu e não foi escrito: insiste em gravar, e não manda de novo", async () => {
  let vezes = 0;
  const m = mundo({ linhas: [linha()], deps: { gravar: async () => { vezes += 1; if (vezes < 3) throw new Error("conversion_save: 57014"); return 1; } } });
  await m.rodar();
  assert.deepEqual([vezes, m.meta.length], [3, 1]);
});

test("o tempo acabou no meio: o que não foi tentado volta sem gastar tentativa", async () => {
  let acabou = false;
  const r = await enviarDividindo([1, 2, 3, 4], async () => { acabou = true; return { ok: false, tipo: "recusa", codigo: "x" }; }, () => acabou);
  assert.deepEqual(r, Array(4).fill({ ok: false, tipo: "sem_tempo" }));
});

test("o pixel: a campanha escolhida, o único da loja, e o guardado na linha; só a escolhida leva o código de teste", () => {
  const duas = [campanha("a", "111111", "TEST1"), campanha("b", "222222", "TEST2")];
  const c = (meta_campaign_id: string | null): Conversoes => ({ ...LIGADA, meta_campaign_id });
  assert.deepEqual([pixelDaLoja(duas, c("b"), null)?.pixelId, pixelDaLoja(duas, c("b"), null)?.testCode], ["222222", "TEST2"]);
  assert.equal(pixelDaLoja(duas, c(null), null), null);
  assert.equal(pixelDaLoja(duas, c("apagada"), null), null);
  assert.deepEqual([pixelDaLoja([duas[0]], c(null), null)?.pixelId, pixelDaLoja([duas[0]], c(null), null)?.testCode], ["111111", null]);
  assert.deepEqual([pixelDaLoja(duas, c("b"), "111111")?.pixelId, pixelDaLoja(duas, c("b"), "111111")?.testCode], ["111111", null]);
  assert.equal(pixelDaLoja(duas, c("b"), "333333"), null);
});

test("o resultado do Google: recusada vira falhou, repetida vale, a ação nova espera, e a cancelada repetida não zerou", async () => {
  const l = (indice: number, m: Partial<LinhaParaConferir> = {}): LinhaParaConferir => ({
    id: `c${indice}`, destino: "1234567890/22", pedido: "pedido-1", indice, motivo: null, tentativas: 0, enviadaEm: "2026-12-24T11:00:00Z", ...m,
  });
  const gravadas: unknown[][] = [];
  const m = mundo({ linhas: [], deps: {
    paraConferir: async (_t, antes) => { assert.equal(antes.toISOString(), "2026-12-24T11:30:00.000Z"); return [l(0), l(1), l(2), l(3), l(4, { motivo: "cancelada" }), l(5)]; },
    resultado: async () => ({ ok: true, json: { requestStatusPerDestination: [{ requestStatus: "PARTIAL_SUCCESS", errorInfo: { errorCounts: [
      { reason: "PROCESSING_ERROR_REASON_EVENT_TOO_OLD", recordIndices: [1] }, { reason: "PROCESSING_ERROR_REASON_DUPLICATE_TRANSACTION_ID", recordIndices: [2, 4] },
      { reason: "PROCESSING_ERROR_REASON_DESTINATION_TOO_RECENTLY_CREATED", recordIndices: [3] },
      { reason: "PROCESSING_ERROR_REASON_DESTINATION_ACCOUNT_ENHANCED_CONVERSIONS_TERMS_NOT_SIGNED", recordIndices: [5] },
    ] } }] } }),
    gravarConferencia: async (_t, pedido, ids, muda) => void gravadas.push([pedido, ids, muda && [muda.status, muda.erro, muda.proxima?.toISOString(), !!muda.naoSaiu]]),
  } });
  assert.deepEqual(await conferirGoogle(LOJA, () => false, m.deps), { recusadas: 4, daConta: true });
  assert.deepEqual(gravadas, [
    ["pedido-1", ["c1"], ["falhou", "google EVENT_TOO_OLD", undefined, false]],
    ["pedido-1", ["c3"], ["pendente", "google DESTINATION_TOO_RECENTLY_CREATED", "2026-12-24T18:00:00.000Z", true]],
    ["pedido-1", ["c4"], ["falhou", "google DUPLICATE_TRANSACTION_ID", undefined, false]],
    ["pedido-1", ["c5"], ["pulado", "google DESTINATION_ACCOUNT_ENHANCED_CONVERSIONS_TERMS_NOT_SIGNED", "2026-12-24T13:00:00.000Z", true]],
    ["pedido-1", ["c0", "c2"], null],
  ]);
});

test("na hora: loja sem conversions não colhe nem manda; erro não sobe nem conta de quem é", async (t) => {
  const log = t.mock.method(console, "warn", () => {});
  const nada = async () => assert.fail("não devia chamar");
  await conversaoNaHora(LOJA, null, { conversoes: nada, conferir: nada, colher: nada, esvaziar: nada });
  await conversaoNaHora(LOJA, "p", { conversoes: async () => null, conferir: nada, colher: nada, esvaziar: nada });
  await conversaoNaHora(LOJA, "p", { conversoes: async () => LIGADA, conferir: nada, colher: async () => [], esvaziar: nada });
  // Desligou há um minuto: o cache ainda diz que sim, e nada sai.
  await conversaoNaHora(LOJA, "p", { conversoes: async () => LIGADA, conferir: async () => null, colher: async () => ["l1"], esvaziar: nada });
  const mandou: unknown[] = [];
  await conversaoNaHora(LOJA, "p", { conversoes: async () => LIGADA, conferir: async () => LIGADA, colher: async (_t, p) => { mandou.push(p.pessoaId); return ["l1"]; }, esvaziar: async (_t, p) => { mandou.push(p.ids); throw new Error("para +5511900000001"); } });
  assert.deepEqual(mandou, ["p", ["l1"]]);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /5511900000001/);
});

test("ninguém do lote serviu: o problema é a conta, e tudo volta quando a loja corrigir", async () => {
  const linhas = [linha({ plataforma: "google" }), linha({ plataforma: "google" }), linha({ plataforma: "google" })];
  const m = mundo({ linhas, deps: { google: async () => ({ ok: false, status: 400, erro: "x" }) } });
  const r = await m.rodar();
  assert.equal(r.semDestino, true);
  for (const l of linhas) assert.deepEqual([m.de(l.id)?.status, m.de(l.id)?.reason, m.de(l.id)?.next_at, m.de(l.id)?.last_error], ["pulado", "sem_conta", "2026-12-24T13:00:00.000Z", "google 400"]);
});

test("venda que sumiu não sai pela primeira vez; a que já saiu ainda pode ir a zero", async () => {
  const [nova, saiu] = [linha({ plataforma: "google", vendaId: null }), linha({ plataforma: "google", vendaId: null, enviadaEm: "2026-12-23T12:00:00Z", motivo: "cancelada" })];
  const m = mundo({ linhas: [nova, saiu], dados: () => dados({ venda: null }) });
  await m.rodar();
  assert.deepEqual([m.de(nova.id)?.status, m.de(nova.id)?.reason], ["pulado", "sem_dado"]);
  assert.deepEqual(m.google.flatMap((g) => g.corpo.events.map((e) => [e.transactionId, e.conversionValue])), [[saiu.chave, 0]]);
});

test("sem resposta do Google e depois cancelada: vai a zero, porque pode ter chegado; recusa clara não guarda destino", async () => {
  const l = linha({ plataforma: "google" });
  const sem = mundo({ linhas: [l], deps: { google: async () => ({ ok: false, status: 0, erro: "timeout" }) } });
  await sem.rodar();
  assert.equal(sem.de(l.id)?.dest_ref, "1234567890/22");
  const fora = mundo({ linhas: [l], deps: { google: async () => ({ ok: false, status: 503, erro: "x" }) } });
  await fora.rodar();
  assert.equal(fora.de(l.id)?.dest_ref, undefined);
  const cancelada = () => dados({ venda: { cancelada: true, daYampi: true, aberta: false, semDetalhe: false, parNaFila: false } });
  const m = mundo({ linhas: [{ ...l, destino: "1234567890/22", tentativas: 1 }], dados: cancelada });
  await m.rodar();
  assert.equal(m.google[0].corpo.events[0].conversionValue, 0);
  assert.deepEqual([m.de(l.id)?.status, m.de(l.id)?.reason, m.de(l.id)?.value], ["enviado", "cancelada", 0]);
});

test("a loja trocou de conta ou de pixel: a linha presa ao antigo vai ao de agora", async () => {
  const [g, p] = [linha({ plataforma: "google", destino: "9999999999/22" }), linha({ destino: "999999" })];
  const m = mundo({ linhas: [g, p] });
  await m.rodar();
  assert.deepEqual([m.de(g.id)?.dest_ref, m.de(p.id)?.dest_ref], ["1234567890/22", "111111"]);
});

test("quem divide o telefone ou o e-mail com alguém descadastrado não sai", async () => {
  const l = linha();
  const m = mundo({ linhas: [l], optouts: ["1190000009"], dados: () => dados({ telefonesDeQuemRepete: ["1190000009"] }) });
  await m.rodar();
  assert.equal(m.de(l.id)?.reason, "descadastro");
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { brindeValendo, executarCronBrindes, lerCandidatos, type DepsDoBrinde } from "./brinde";
import type { ConexaoYampi } from "./tipos";

// 12:00 em Brasília.
const AGORA = Date.parse("2026-12-25T15:00:00Z");
const brinde = (extra: object = {}) => ({
  id: 1, active: true, store_id: 9, name: "Brinde Exemplo", start_at: "2026-12-01 00:00:00", expires_at: "2026-12-31",
  rule: "products_amount", min_quantity: 0, min_amount: 100, resource_type: "product", resource_id: 7, ...extra,
});
const ler = (...itens: object[]) => lerCandidatos({ data: itens }, AGORA);

test("brinde valendo: mínimo em reais e o último dia", () => {
  assert.deepEqual(ler(brinde()).candidatos, [{ tipo: "product", id: 7, minimo: 100, ate: "2026-12-31" }]);
});

test("sempre = qualquer pedido; quantidade mínima de 1 também", () => {
  assert.equal(ler(brinde({ rule: "always", min_amount: 0 })).candidatos[0].minimo, null);
  assert.equal(ler(brinde({ rule: "products_quantity", min_quantity: 1, min_amount: 0 })).candidatos[0].minimo, null);
  assert.equal(ler(brinde({ min_amount: "99.90" })).candidatos[0].minimo, 99.9);
});

test("o que não vale não vira brinde", () => {
  for (const extra of [
    { active: false }, { active: undefined },
    { start_at: "2026-12-26 00:00:00" }, { expires_at: "2026-12-24" }, { end_at: "2026-12-25 11:00:00", expires_at: null },
    { start_at: "amanhã" }, { expires_at: { date: "2026-12-31 00:00:00", timezone: "Europe/Lisbon" } },
    { rule: "promocode" }, { rule: "outra" }, { rule: undefined },
    { rule: "products_quantity", min_quantity: 2 }, { min_quantity: 2 },
    { resource_type: "collection" }, { resource_id: null },
    { min_amount: "muito" }, { rule: "products_amount", min_amount: -1 },
    { customer_group_id: 4 }, { payment_methods: ["pix"] },
    // Regra com limite, mas sem o limite: não se promete em todo pedido.
    { min_amount: null }, { min_amount: 0 }, { rule: "products_quantity", min_amount: 0, min_quantity: null },
    // Acaba hoje no meio do dia: ontem foi o último dia inteiro.
    { expires_at: "2026-12-25 18:00:00" },
  ]) {
    assert.deepEqual(ler(brinde(extra)).candidatos, [], JSON.stringify(extra));
  }
});

test("campo desconhecido vazio não atrapalha", () => {
  assert.equal(ler(brinde({ cluster_id: null, coupons: [], extra: { data: [] }, deleted_at: "" })).candidatos.length, 1);
});

test("datas como { date } no horário de Brasília; o último dia vale até a meia-noite", () => {
  const data = (d: string) => ({ date: `${d} 00:00:00.000000`, timezone_type: 3, timezone: "America/Sao_Paulo" });
  assert.equal(ler(brinde({ start_at: data("2026-12-25"), expires_at: "2026-12-25" })).candidatos[0].ate, "2026-12-25");
  assert.equal(ler(brinde({ expires_at: "2026-12-31 23:59:59" })).candidatos[0].ate, "2026-12-31");
  assert.equal(ler(brinde({ expires_at: "2026-12-31 11:00:00" })).candidatos[0].ate, "2026-12-30");
  // Fim à meia-noite com hora escrita: o último dia é a véspera.
  assert.equal(ler(brinde({ expires_at: "2026-12-31 00:00:00" })).candidatos[0].ate, "2026-12-30");
  assert.equal(ler(brinde({ start_at: null, expires_at: null })).candidatos[0].ate, null);
});

test("mais de um: o de menor mínimo primeiro", () => {
  const r = ler(brinde({ resource_id: 1 }), brinde({ resource_id: 2, rule: "always", min_amount: 0 }), brinde({ resource_id: 3, min_amount: 50 }));
  assert.deepEqual(r.candidatos.map((c) => c.id), [2, 3, 1]);
});

test("resposta em formato estranho é falha, não loja sem brinde", () => {
  for (const json of [null, {}, { data: {} }, "x"]) assert.throws(() => lerCandidatos(json, AGORA));
});

test("na página: só lido há pouco, dentro do prazo e da mesma conta", () => {
  const linha = {
    gift: { sku: "10", nome: "Meia Exemplo", foto: null, minimo: 100, ate: "2026-12-25", conta: "loja" },
    lidoEm: new Date(AGORA - 59 * 60_000).toISOString(), conta: "loja",
  };
  assert.deepEqual(brindeValendo(linha, AGORA), { sku: "10", nome: "Meia Exemplo", foto: null, minimo: 100 });
  assert.equal(brindeValendo({ ...linha, lidoEm: new Date(AGORA - 61 * 60_000).toISOString() }, AGORA), null);
  assert.equal(brindeValendo({ ...linha, lidoEm: null }, AGORA), null);
  assert.equal(brindeValendo({ ...linha, conta: "outra" }, AGORA), null);
  assert.equal(brindeValendo({ ...linha, gift: null }, AGORA), null);
  assert.equal(brindeValendo(linha, Date.parse("2026-12-26T03:00:00Z")), null);
});

function deps(extra: Partial<DepsDoBrinde> = {}) {
  const gravados: unknown[] = [];
  const d: DepsDoBrinde = {
    agora: () => AGORA,
    conexao: async () => ({ tenantId: "loja-a", alias: "loja" }) as ConexaoYampi,
    pegarVez: async () => true,
    buscar: async () => ({ data: [brinde({ resource_id: 1, min_amount: 50 }), brinde()] }),
    produto: async (_t, _tipo, id) => (id === 7 ? { sku: "70", nome: "Meia Exemplo", foto: null } : null),
    gravar: async (_t, g) => void gravados.push(g),
    ...extra,
  };
  return { d, gravados };
}

test("cron: pula o produto esgotado, grava o próximo e só conta", async () => {
  const { d, gravados } = deps();
  const r = await executarCronBrindes(d, ["loja-a"]);
  assert.deepEqual(gravados, [{ sku: "70", nome: "Meia Exemplo", foto: null, minimo: 100, ate: "2026-12-31", conta: "loja" }]);
  assert.deepEqual(r, { lidos: 1, comBrinde: 1, falhas: 0, ignorados: { produto: 1 } });
});

test("cron: brinde que sumiu na Yampi é apagado", async () => {
  const { d, gravados } = deps({ buscar: async () => ({ data: [] }) });
  assert.equal((await executarCronBrindes(d, ["loja-a"])).comBrinde, 0);
  assert.deepEqual(gravados, [null]);
});

test("cron: regra que a página não mostra deixa o motivo e a forma dos campos, nunca o valor", async () => {
  const estranha = brinde({
    name: "Meia Secreta", min_amount: 4321, expires_at: "31/12/2026 23:59", customer_group_id: 77,
    created_at: { date: "2026-12-01 10:00:00.000000", timezone: "America/Sao_Paulo" }, payment_methods: ["pix"],
  });
  const { d, gravados } = deps({ buscar: async () => ({ data: [estranha, brinde({ resource_id: 1 })] }) });
  const r = await executarCronBrindes(d, ["loja-a"]);
  assert.deepEqual(r, { lidos: 1, comBrinde: 0, falhas: 0, ignorados: { restricao: 1, produto: 1 } });
  assert.deepEqual(gravados, [{
    recusados: [
      {
        motivo: "restricao",
        campos: [
          "id:numero", "active:true", "store_id:numero", "start_at:9999-99-99 99:99:99", "expires_at:99/99/9999 99:99",
          "rule:products_amount", "min_amount:numero", "resource_type:product", "resource_id:numero", "customer_group_id:numero",
          "created_at:{date,timezone}", "payment_methods:lista",
        ],
      },
      { motivo: "produto", campos: ["product"] },
    ],
  }]);
  assert.doesNotMatch(JSON.stringify(gravados), /Secreta|4321|77|pix/);
  // Para a página, é loja sem brinde.
  assert.equal(brindeValendo({ gift: gravados[0], lidoEm: new Date(AGORA).toISOString(), conta: "loja" }, AGORA), null);
});

test("o texto formatado de um campo conhecido não é restrição", () => {
  assert.equal(ler(brinde({ min_amount_formated: "R$ 100,00", formated_expires_at: "31/12/2026" })).candidatos.length, 1);
  assert.equal(ler(brinde({ limit_formated: "1 por cliente" })).candidatos.length, 0);
});

test("cron: falha conta à parte, não grava e não para as outras", async () => {
  const { d, gravados } = deps({
    buscar: async (c) => {
      if (c.tenantId === "loja-a") throw new Error("403");
      return { data: [brinde()] };
    },
    conexao: async (t) => ({ tenantId: t, alias: "loja" }) as ConexaoYampi,
  });
  const r = await executarCronBrindes(d, ["loja-a", "loja-b"]);
  assert.deepEqual([r.lidos, r.falhas, gravados.length], [1, 1, 1]);
});

test("cron: perto do fim do tempo da função não começa outra loja", async () => {
  const { d } = deps({ buscar: async () => assert.fail("chamou") });
  await executarCronBrindes(d, ["loja-a"], AGORA - 1);
});

test("cron: sem conexão ou antes da hora não chama a Yampi", async () => {
  const buscar = async () => assert.fail("chamou");
  await executarCronBrindes(deps({ conexao: async () => null, buscar }).d, ["loja-a"]);
  await executarCronBrindes(deps({ pegarVez: async () => false, buscar }).d, ["loja-a"]);
});

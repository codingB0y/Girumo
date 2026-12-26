import assert from "node:assert/strict";
import { test } from "node:test";
import type Stripe from "stripe";

import { nomeDoPlanoDaAssinatura, planoDaAssinatura, type PlanoDoPreco } from "./plano-da-assinatura";

const assinatura = (metadata: Record<string, string> = {}, price: { id: string } | null = { id: "price_123" }) =>
  ({ metadata, items: { data: price ? [{ price }] : [] } }) as unknown as Stripe.Subscription;

const plano = (id: string, over: Partial<PlanoDoPreco> = {}): PlanoDoPreco => ({
  id,
  code: id.toUpperCase(),
  name: `Plano ${id}`,
  active: true,
  sort_order: 1,
  ...over,
});

const catalogo = (...plans: PlanoDoPreco[]) => async () => ({ plans, error: null });

const DO_METADATA = { plan_id: "antigo", plan_code: "ANTIGO" };

test("uma linha com o preço: vale ela, mesmo inativa e contra o metadata", async () => {
  assert.deepEqual(await planoDaAssinatura(assinatura(DO_METADATA), catalogo(plano("novo", { active: false }))), {
    planId: "novo",
    planCode: "NOVO",
    planName: "Plano novo",
    error: null,
  });
});

test("várias linhas: a do metadata.plan_id, se estiver entre elas", async () => {
  const r = await planoDaAssinatura(
    assinatura({ plan_id: "b" }),
    catalogo(plano("a", { sort_order: 1 }), plano("b", { active: false, sort_order: 9 })),
  );
  assert.equal(r.planId, "b");
});

test("várias linhas sem a do metadata: a ativa de menor sort_order", async () => {
  const r = await planoDaAssinatura(
    assinatura(DO_METADATA),
    catalogo(plano("inativa", { active: false, sort_order: 0 }), plano("tarde", { sort_order: 5 }), plano("cedo", { sort_order: 2 })),
  );
  assert.equal(r.planId, "cedo");
});

test("sort_order nulo vai para o fim, e o empate decide pelo id", async () => {
  const nula = await planoDaAssinatura(assinatura(), catalogo(plano("a", { sort_order: null }), plano("b", { sort_order: 7 })));
  assert.equal(nula.planId, "b");
  const empate = await planoDaAssinatura(assinatura(), catalogo(plano("z"), plano("m")));
  assert.equal(empate.planId, "m");
});

test("nenhuma ativa: a mesma ordem entre todas", async () => {
  const r = await planoDaAssinatura(
    assinatura(),
    catalogo(plano("a", { active: false, sort_order: 3 }), plano("b", { active: false, sort_order: 2 })),
  );
  assert.equal(r.planId, "b");
});

test("preço fora do catálogo, ou item sem preço: o que o metadata diz, sem nome", async () => {
  const esperado = { planId: "antigo", planCode: "ANTIGO", planName: null, error: null };
  assert.deepEqual(await planoDaAssinatura(assinatura(DO_METADATA), catalogo()), esperado);
  const semPreco = await planoDaAssinatura(assinatura(DO_METADATA, null), async () => assert.fail("não há o que ler"));
  assert.deepEqual(semPreco, esperado);
  assert.deepEqual(await planoDaAssinatura(assinatura(), catalogo()), {
    planId: null,
    planCode: null,
    planName: null,
    error: null,
  });
});

test("erro de leitura não vira 'não achei'", async () => {
  const r = await planoDaAssinatura(assinatura(DO_METADATA), async () => ({ plans: [], error: "fora do ar" }));
  assert.deepEqual(r, { planId: null, planCode: null, planName: null, error: "fora do ar" });
});

test("nome do plano: o do preço; sem ele, o do id do metadata", async () => {
  const porId = async () => ({ name: "Plano pelo id", error: null });
  const semLer = async () => assert.fail("o preço já deu o nome");
  assert.deepEqual(await nomeDoPlanoDaAssinatura(assinatura(DO_METADATA), catalogo(plano("novo")), semLer), {
    code: "NOVO",
    name: "Plano novo",
    error: null,
  });
  assert.deepEqual(await nomeDoPlanoDaAssinatura(assinatura(DO_METADATA), catalogo(), porId), {
    code: "ANTIGO",
    name: "Plano pelo id",
    error: null,
  });
  assert.deepEqual(await nomeDoPlanoDaAssinatura(assinatura(), catalogo(), semLer), { code: null, name: null, error: null });
});

test("nome do plano: erro em qualquer das leituras sobe", async () => {
  const falha = async () => ({ name: null, error: "por id caiu" });
  assert.equal((await nomeDoPlanoDaAssinatura(assinatura(DO_METADATA), catalogo(), falha)).error, "por id caiu");
  const r = await nomeDoPlanoDaAssinatura(assinatura(DO_METADATA), async () => ({ plans: [], error: "preço caiu" }), falha);
  assert.equal(r.error, "preço caiu");
});

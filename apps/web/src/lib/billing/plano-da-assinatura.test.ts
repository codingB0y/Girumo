import assert from "node:assert/strict";
import { test } from "node:test";
import type Stripe from "stripe";

import { nomeDoPlanoDaAssinatura, planoDaAssinatura, type LerLinhaAtual, type LinhaAtual, type PlanoDoPreco } from "./plano-da-assinatura";

const assinatura = (metadata: Record<string, string> = {}, price: { id: string } | null = { id: "price_123" }) =>
  ({ id: "sub_1", metadata, items: { data: price ? [{ price }] : [] } }) as unknown as Stripe.Subscription;

const plano = (id: string, over: Partial<PlanoDoPreco> = {}): PlanoDoPreco => ({
  id,
  code: id.toUpperCase(),
  name: `Plano ${id}`,
  active: true,
  sort_order: 1,
  ...over,
});

const catalogo = (...plans: PlanoDoPreco[]) => async () => ({ plans, error: null });

const semLinha: LerLinhaAtual = async () => ({ linha: null, error: null });
const semLerLinha: LerLinhaAtual = async () => assert.fail("a linha só é lida quando o preço não está no catálogo");

const DO_METADATA = { plan_id: "antigo", plan_code: "ANTIGO" };

test("uma linha com o preço: vale ela, mesmo inativa e contra o metadata", async () => {
  assert.deepEqual(await planoDaAssinatura(assinatura(DO_METADATA), catalogo(plano("novo", { active: false })), semLerLinha), {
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
    semLerLinha,
  );
  assert.equal(r.planId, "b");
});

test("várias linhas sem a do metadata: a ativa de menor sort_order", async () => {
  const r = await planoDaAssinatura(
    assinatura(DO_METADATA),
    catalogo(plano("inativa", { active: false, sort_order: 0 }), plano("tarde", { sort_order: 5 }), plano("cedo", { sort_order: 2 })),
    semLerLinha,
  );
  assert.equal(r.planId, "cedo");
});

test("sort_order nulo vai para o fim, e o empate decide pelo id", async () => {
  const nula = await planoDaAssinatura(assinatura(), catalogo(plano("a", { sort_order: null }), plano("b", { sort_order: 7 })), semLerLinha);
  assert.equal(nula.planId, "b");
  const empate = await planoDaAssinatura(assinatura(), catalogo(plano("z"), plano("m")), semLerLinha);
  assert.equal(empate.planId, "m");
});

test("nenhuma ativa: a mesma ordem entre todas", async () => {
  const r = await planoDaAssinatura(
    assinatura(),
    catalogo(plano("a", { active: false, sort_order: 3 }), plano("b", { active: false, sort_order: 2 })),
    semLerLinha,
  );
  assert.equal(r.planId, "b");
});

test("preço fora do catálogo, ou item sem preço: o que o metadata diz, sem nome", async () => {
  const esperado = { planId: "antigo", planCode: "ANTIGO", planName: null, error: null };
  assert.deepEqual(await planoDaAssinatura(assinatura(DO_METADATA), catalogo(), semLinha), esperado);
  const semPreco = await planoDaAssinatura(assinatura(DO_METADATA, null), async () => assert.fail("não há o que ler"), semLerLinha);
  assert.deepEqual(semPreco, esperado);
  assert.deepEqual(await planoDaAssinatura(assinatura(), catalogo(), semLinha), {
    planId: null,
    planCode: null,
    planName: null,
    error: null,
  });
});

test("erro de leitura não vira 'não achei'", async () => {
  const r = await planoDaAssinatura(assinatura(DO_METADATA), async () => ({ plans: [], error: "fora do ar" }), semLerLinha);
  assert.deepEqual(r, { planId: null, planCode: null, planName: null, error: "fora do ar" });
});

test("nome do plano: o do preço; sem ele, o do id do metadata", async () => {
  const porId = async () => ({ name: "Plano pelo id", error: null });
  const semLer = async () => assert.fail("o preço já deu o nome");
  assert.deepEqual(await nomeDoPlanoDaAssinatura(assinatura(DO_METADATA), catalogo(plano("novo")), semLerLinha, semLer), {
    name: "Plano novo",
    error: null,
  });
  assert.deepEqual(await nomeDoPlanoDaAssinatura(assinatura(DO_METADATA), catalogo(), semLinha, porId), {
    name: "Plano pelo id",
    error: null,
  });
  assert.deepEqual(await nomeDoPlanoDaAssinatura(assinatura(), catalogo(), semLinha, semLer), { name: null, error: null });
});

test("nome do plano: erro em qualquer das leituras sobe", async () => {
  const falha = async () => ({ name: null, error: "por id caiu" });
  assert.equal((await nomeDoPlanoDaAssinatura(assinatura(DO_METADATA), catalogo(), semLinha, falha)).error, "por id caiu");
  const r = await nomeDoPlanoDaAssinatura(assinatura(DO_METADATA), async () => ({ plans: [], error: "preço caiu" }), semLerLinha, falha);
  assert.equal(r.error, "preço caiu");
});

const LINHA: LinhaAtual = {
  plan_id: "maior",
  plan_code: "MAIOR",
  stripe_subscription_id: "sub_1",
  stripe_price_id: "price_123",
  metadata: { plan_code: "MAIOR" },
};
const comLinha = (over: Partial<LinhaAtual> = {}): LerLinhaAtual => async () => ({ linha: { ...LINHA, ...over }, error: null });

test("preço que saiu do catálogo: a loja fica no plano que já tem, e não no da compra", async () => {
  assert.deepEqual(await planoDaAssinatura(assinatura(DO_METADATA), catalogo(), comLinha()), {
    planId: "maior",
    planCode: "MAIOR",
    planName: null,
    error: null,
  });
});

test("a linha não vale: outra assinatura, outro preço, ou plano que o webhook não gravou", async () => {
  const naoValem: [string, Partial<LinhaAtual>][] = [
    ["outra assinatura", { stripe_subscription_id: "sub_2" }],
    ["preço novo, também fora do catálogo", { stripe_price_id: "price_outro" }],
    ["plano dado à mão por cima", { metadata: { plan_code: "ANTIGO", manual_grant: { granted_at: "2026-10-01T00:00:00Z" } } }],
    ["sem o código gravado", { metadata: null }],
    ["plano sem código", { plan_code: null }],
  ];
  for (const [caso, over] of naoValem) {
    assert.equal((await planoDaAssinatura(assinatura(DO_METADATA), catalogo(), comLinha(over))).planId, "antigo", caso);
  }
});

test("erro ao ler a linha sobe, em vez de cair no plano da compra", async () => {
  const r = await planoDaAssinatura(assinatura(DO_METADATA), catalogo(), async () => ({ linha: null, error: "linha caiu" }));
  assert.deepEqual(r, { planId: null, planCode: null, planName: null, error: "linha caiu" });
});

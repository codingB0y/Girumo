import assert from "node:assert/strict";
import { test } from "node:test";

import { IMPLANTACAO_CENTS, MENSAL_CENTS } from "@/lib/billing/instagram-preco";
import { PLAN_CATALOG, type PlanFeature } from "@/lib/billing/plan-catalog";
import { TRIAL_DAYS } from "@/lib/billing/trial";
import { ESPACO_ENTRE_POSTS_MIN, POSTS_POR_GRUPO_DIA } from "@/lib/funnels/templates";
import { MODELOS_PRONTOS } from "@/lib/modelos/registro";
import { COMPARACAO, DUVIDAS, TAMANHOS, linhasDosRecursos, reais, zap } from "./conteudo";

const [, M, G] = TAMANHOS;
const VENDIDO = [
  ...TAMANHOS.flatMap(({ nome, resumo, soma, itens }) => [nome, resumo, soma ?? "", ...itens]),
  ...COMPARACAO.map(({ item }) => item),
  ...linhasDosRecursos(PLAN_CATALOG[2].features).map(({ texto }) => texto),
].join("\n");

/** Tudo o que sai daqui, para procurar palavra. */
const TEXTO = [VENDIDO, ...DUVIDAS.flatMap(({ pergunta, resposta }) => [pergunta, resposta])].join("\n");

const respostaDe = (chave: (typeof DUVIDAS)[number]["chave"]) => DUVIDAS.find((d) => d.chave === chave)?.resposta ?? "";

test("a página vende os três tamanhos do catálogo, em reais redondos", () => {
  assert.deepEqual(TAMANHOS.map(({ letra, nome, preco }) => [letra, nome, preco]), [
    ["p", "Grupos", 197],
    ["m", "Grupos e anúncio", 297],
    ["g", "Tudo montado", 697],
  ]);
});

test("a equipe da página é a que o plano libera", () => {
  assert.deepEqual(TAMANHOS.map((t) => t.equipe), [3, 10, 50]);
  for (const { equipe: n, itens } of TAMANHOS) assert.ok(itens.includes(`${n} pessoas na equipe, contando você`));
});

test("a comparação diz que vem só o que o plano liga", () => {
  const LIGA: Readonly<Record<string, readonly PlanFeature[]>> = {
    "De onde vieram os pedidos": ["journey"],
    "Quanto o anúncio voltou": ["ads"],
    "Site em 11 modelos e chat": ["full_site", "chat"],
    "Pedido da Yampi entra sozinho": ["yampi"],
    "Instagram responde sozinho": ["instagram"],
    "Pedido do Bling entra sozinho": ["bling"],
    "Aviso da venda para a Meta": ["bling"],
    "Lista de compradoras no Google": ["audiences"],
  };
  for (const [item, recursos] of Object.entries(LIGA)) {
    const linha = COMPARACAO.find((l) => l.item === item);
    assert.ok(linha, item);
    for (const { size, features } of PLAN_CATALOG) {
      assert.equal(linha[size] === true, recursos.every((r) => features.includes(r)), `${item} no ${size}`);
    }
  }
  assert.deepEqual(new Set(Object.values(LIGA).flat()), new Set(PLAN_CATALOG[2].features));
});

test("cada recurso que muda entre P e M tem frase, e só eles", () => {
  const [doP, doM, doG] = PLAN_CATALOG.map(({ features }) => features);
  const muda = doM.filter((f) => !doP.includes(f));
  for (const recurso of muda) assert.ok(linhasDosRecursos([recurso]).length > 0, recurso);
  assert.deepEqual(linhasDosRecursos(doG.filter((f) => !muda.includes(f))), []);
  assert.deepEqual(linhasDosRecursos(["yampi"]), [{ grupo: "Vendas", texto: "Pedido da Yampi entra sozinho" }]);
});

test("as contas com o Instagram saem do preço que o checkout cobra", () => {
  assert.equal(MENSAL_CENTS % 100, 0);
  assert.equal(IMPLANTACAO_CENTS % 100, 0);
  assert.ok(G.resumo.startsWith(`O M com Instagram sai ${reais(M.preco + MENSAL_CENTS / 100)}, mais ${reais(IMPLANTACAO_CENTS / 100)}`));
  // O G só faz sentido de vender se sair menos que o M com o Instagram e a montagem no primeiro ano.
  assert.ok(G.preco * 12 <= (M.preco + MENSAL_CENTS / 100) * 12 + IMPLANTACAO_CENTS / 100 + 1000);
});

test("o teste da página é o que o checkout dá: 7 dias, cobrança no 8º", () => {
  assert.equal(TRIAL_DAYS, 7);
  assert.match(respostaDe("cancelar"), /antes do 8º dia/);
});

test("o ritmo prometido é o que o banco segura", () => {
  assert.equal(ESPACO_ENTRE_POSTS_MIN % 60, 0);
  const ritmo = `até ${POSTS_POR_GRUPO_DIA} posts por grupo por dia, ${ESPACO_ENTRE_POSTS_MIN / 60} horas entre um e outro`;
  assert.ok(respostaDe("numero-cair").includes(ritmo));
});

test("os 11 modelos são os que estão no ar", () => {
  assert.equal(Object.keys(MODELOS_PRONTOS).length, 11);
});

test("cada tamanho leva o que o de baixo leva", () => {
  const vem = (valor: boolean | string) => (valor === false ? 0 : valor === true ? 2 : 1);
  for (const { item, p, m, g } of COMPARACAO) assert.ok(vem(p) <= vem(m) && vem(m) <= vem(g), item);
});

test("o que ainda não está pronto não aparece entre o que se vende", () => {
  assert.doesNotMatch(VENDIDO, /recuperar|carrinho|pix\b|rastreio|2 celulares|frete/i);
});

test("as dúvidas têm chave própria, terminam em pergunta e respondem", () => {
  assert.equal(new Set(DUVIDAS.map(({ chave }) => chave)).size, DUVIDAS.length);
  for (const { chave, pergunta, resposta } of DUVIDAS) {
    assert.match(chave, /^[a-z0-9-]{1,40}$/);
    assert.ok(pergunta.endsWith("?"), pergunta);
    assert.ok(resposta.length > 40, pergunta);
  }
});

test("a página diz o que faz com o Google Ads de quem conecta (pedido na verificação do Google)", () => {
  for (const trecho of ["o chat faz as primeiras perguntas", "guarda o contato", "avisa a sua conta", "Não cria nem muda anúncio"]) {
    assert.ok(respostaDe("google-ads").includes(trecho), trecho);
  }
});

test("nada de promessa vazia, jargão nem reembolso, que mora só nos Termos", () => {
  assert.doesNotMatch(TEXTO, /\bguru\b|escalar|\blead\b|piloto automático|disparo em massa|\bIA\b|reembols|garantid|oferta relâmpago/i);
  assert.doesNotMatch(TEXTO, /[—•]/);
});

test("o WhatsApp de todos os botões é o mesmo, com a mensagem escapada", () => {
  assert.equal(zap("Oi! É aqui?"), "https://wa.me/5562998191314?text=Oi!%20%C3%89%20aqui%3F");
});

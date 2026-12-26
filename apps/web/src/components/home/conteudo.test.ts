import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { IMPLANTACAO_CENTS, MENSAL_CENTS } from "@/lib/billing/instagram-preco";
import { PLAN_CATALOG, type PlanFeature } from "@/lib/billing/plan-catalog";
import { TRIAL_DAYS } from "@/lib/billing/trial";
import { MODELOS_PRONTOS } from "@/lib/modelos/registro";
import {
  COMPARACAO,
  COMPARTILHAR,
  COSTURA,
  DUVIDAS,
  RECADOS,
  ROMANEIO,
  TAMANHOS,
  TOTAL_DO_ROMANEIO,
  linhasDosRecursos,
  quantosVem,
  reais,
  zap,
} from "./conteudo";
import { IMAGENS, POST_PASSOS } from "./imagens";

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../public");
const [P, M, G] = TAMANHOS;

/** Tudo o que a página escreve a partir daqui, para procurar palavra e número. */
const TEXTO = [
  ...TAMANHOS.flatMap(({ nome, resumo, soma, itens }) => [nome, resumo, soma ?? "", ...itens]),
  ...RECADOS.flatMap(({ titulo, texto }) => [titulo, texto]),
  ...COMPARACAO.map(({ item }) => item),
  ...ROMANEIO.flatMap(({ nome, itens }) => [nome, ...itens.map(({ texto }) => texto)]),
  ...DUVIDAS.flatMap(({ pergunta, resposta }) => [pergunta, resposta]),
  ...COSTURA.flatMap(({ titulo, texto }) => [titulo, texto]),
].join("\n");

test("a página vende os três tamanhos do catálogo, em reais redondos", () => {
  assert.deepEqual(TAMANHOS.map(({ letra, nome, preco }) => [letra, nome, preco]), [
    ["p", "Grupos", 197],
    ["m", "Grupos e anúncio", 297],
    ["g", "Tudo montado", 697],
  ]);
});

test("a equipe e o espaço da página são os que o plano libera", () => {
  assert.deepEqual(TAMANHOS.map((t) => t.equipe), [3, 10, 50]);
  for (const { equipe: n, itens } of TAMANHOS) assert.ok(itens.includes(`${n} pessoas na equipe, contando você`));
  assert.ok(TEXTO.includes("3 pessoas no P, 10 no M, 50 no G"));
  assert.ok(TEXTO.includes("5 GB no P, 20 GB no M, 50 GB no G"));
});

test("a comparação diz que vem só o que o plano liga", () => {
  const LIGA: Readonly<Record<string, readonly PlanFeature[]>> = {
    "De onde veio cada pedido": ["journey"],
    "Quanto cada anúncio voltou": ["ads"],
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

test("o que muda entre P e M tem frase no romaneio, e só nos tamanhos que o plano liga", () => {
  const doM = PLAN_CATALOG[1].features.filter((f) => !PLAN_CATALOG[0].features.includes(f));
  for (const recurso of doM) assert.ok(linhasDosRecursos([recurso]).length > 0, recurso);
  for (const { texto, em, recurso } of ROMANEIO.flatMap(({ itens }) => itens)) {
    // Linha do M sem recurso sumiria da lista do que para ao descer.
    if (!recurso) {
      assert.notDeepEqual(em, ["m", "g"], texto);
      continue;
    }
    assert.deepEqual(em, PLAN_CATALOG.filter(({ features }) => features.includes(recurso)).map(({ size }) => size), texto);
  }
  assert.deepEqual(linhasDosRecursos(["yampi"]), [{ grupo: "Vendas", texto: "Pedido da Yampi entra sozinho" }]);
});

test("a página diz onde se troca de tamanho", () => {
  assert.match(RECADOS[2].texto, /Entre o P e o M, você troca em Configurações, Plano/);
  assert.match(RECADOS[2].texto, /Para o G, fala com o Igor/);
});

test("as contas com o Instagram saem do preço que o checkout cobra", () => {
  assert.equal(MENSAL_CENTS % 100, 0);
  assert.equal(IMPLANTACAO_CENTS % 100, 0);
  assert.ok(RECADOS[1].texto.includes(`fica ${reais(P.preco + MENSAL_CENTS / 100)} por mês`));
  assert.ok(G.resumo.startsWith(`O M com Instagram sai ${reais(M.preco + MENSAL_CENTS / 100)}, mais ${reais(IMPLANTACAO_CENTS / 100)}`));
  // O G só faz sentido de vender se sair menos que o M com o Instagram e a montagem no primeiro ano.
  assert.ok(G.preco * 12 <= (M.preco + MENSAL_CENTS / 100) * 12 + IMPLANTACAO_CENTS / 100 + 1000);
});

test("o teste da página é o que o checkout dá: 7 dias, cobrança no 8º", () => {
  assert.equal(TRIAL_DAYS, 7);
  assert.match(DUVIDAS[0].resposta, /antes do 8º dia/);
});

test("os 11 modelos são os que estão no ar", () => {
  assert.equal(Object.keys(MODELOS_PRONTOS).length, 11);
});

test("cada tamanho leva o que o de baixo leva", () => {
  const vem = (valor: boolean | string) => (valor === false ? 0 : valor === true ? 2 : 1);
  for (const { item, p, m, g } of COMPARACAO) assert.ok(vem(p) <= vem(m) && vem(m) <= vem(g), item);
});

test("o romaneio não repete item e soma certo por tamanho", () => {
  const itens = ROMANEIO.flatMap((grupo) => grupo.itens.map(({ texto }) => texto));
  assert.equal(new Set(itens).size, itens.length);
  assert.equal(TOTAL_DO_ROMANEIO, itens.length);
  const linha = (nome: string) => quantosVem(ROMANEIO.find((grupo) => grupo.nome === nome)!);
  assert.equal(linha("Grupos"), "11 itens, iguais nos três");
  assert.equal(linha("Instagram"), "4 itens, no G ou à parte");
  assert.equal(linha("Vendas"), "2 itens no P, 7 no M, 8 no G");
  assert.equal(linha("Site"), "5 itens, no M e no G");
  assert.equal(linha("Anúncio"), "4 itens no M, 6 no G");
  assert.equal(linha("Equipe"), "3, 10 ou 50 pessoas");
});

test("o que ainda está na costura não aparece no romaneio nem nos tamanhos", () => {
  const vendido = [...TAMANHOS.flatMap(({ itens }) => itens), ...ROMANEIO.flatMap(({ itens }) => itens.map(({ texto }) => texto))].join("\n");
  assert.doesNotMatch(vendido, /recuperar|carrinho|pix\b|rastreio|2 celulares/i);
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
  const google = DUVIDAS.find(({ chave }) => chave === "google-ads")?.resposta ?? "";
  for (const trecho of ["o chat faz as primeiras perguntas", "guarda o contato", "avisa a sua conta", "Não cria nem muda anúncio"]) {
    assert.ok(google.includes(trecho), trecho);
  }
});

test("nada de promessa vazia, jargão nem reembolso, que mora só nos Termos", () => {
  assert.doesNotMatch(TEXTO, /\bguru\b|escalar|\blead\b|piloto automático|disparo em massa|\bIA\b|reembols|garantid|oferta relâmpago/i);
  assert.doesNotMatch(TEXTO, /[—•]/);
});

test("o WhatsApp de todos os botões é o mesmo, com a mensagem escapada", () => {
  assert.equal(zap("Oi, Igor. É aqui?"), "https://wa.me/5562998191314?text=Oi%2C%20Igor.%20%C3%89%20aqui%3F");
  assert.ok(decodeURIComponent(COMPARTILHAR).includes(`A partir de R$ ${P.preco} por mês`));
});

/** Largura e altura escritas no cabeçalho do WebP. */
function tamanhoDoWebp(arquivo: string): [number, number] {
  const b = readFileSync(arquivo);
  const tipo = b.toString("ascii", 12, 16);
  if (tipo === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (tipo === "VP8L") {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

test("cada imagem existe e tem o tamanho declarado", () => {
  for (const [nome, { src, width, height }] of Object.entries(IMAGENS)) {
    assert.match(src, /^\/principal\/[a-z0-9-]+\.webp$/, nome);
    assert.deepEqual(tamanhoDoWebp(path.join(PUBLIC, src)), [width, height], nome);
  }
  // Duas faixas de 720 px lado a lado e 13 estados de 100 px: as medidas de `post-saindo.tsx` dependem disto.
  assert.deepEqual(tamanhoDoWebp(path.join(PUBLIC, POST_PASSOS)), [1440, 1300]);
  assert.ok(existsSync(path.join(PUBLIC, "principal/qr.svg")));
});

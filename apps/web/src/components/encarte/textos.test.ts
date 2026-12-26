import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { reais } from "@/components/home/conteudo";
import { IMPLANTACAO_CENTS, MENSAL_CENTS } from "@/lib/billing/instagram-preco";
import { PLAN_CATALOG, type PlanFeature, type PlanSize } from "@/lib/billing/plan-catalog";
import { TRIAL_DAYS } from "@/lib/billing/trial";
import { POSTS_POR_GRUPO_DIA } from "@/lib/funnels/templates";
import { MODELOS_PRONTOS } from "@/lib/modelos/registro";
import { CONTAGEM, recadoDaContagem } from "./contagem";
import { COMPARTILHAR, IMAGENS, type Imagem } from "./imagens";
import {
  ANUNCIO_DE_EXEMPLO,
  CAPA,
  CARTAZES,
  ETIQUETAS,
  FAIXA,
  MESMO_PRECO,
  OFERTAS,
  ORIGEM,
  PRECO,
  RECADO,
  REGULAMENTO,
  SACOLAS,
  TAMANHOS_AVISO,
  TESTE,
  VALE,
  VOLTOU,
} from "./textos";

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../public");

/** Tudo o que o encarte escreve, menos as dúvidas, que `home/conteudo.test.ts` confere. */
const TEXTO = [
  ...Object.values(CARTAZES).map(({ linhas }) => linhas.map(([texto]) => texto).join(" ")),
  ...Object.values(CAPA),
  ...Object.values(FAIXA),
  ...Object.values(OFERTAS),
  ORIGEM,
  TAMANHOS_AVISO,
  ...SACOLAS.flatMap(({ nome, soma, itens }) => [nome, soma ?? "", ...itens]),
  TESTE,
  ...Object.values(VALE),
  ...Object.values(RECADO),
  recadoDaContagem(CONTAGEM.inicio),
  MESMO_PRECO,
  ...REGULAMENTO,
  ...Object.values(IMAGENS).map(({ alt }) => alt),
].join("\n");

/** O menor tamanho que liga todos estes recursos. */
const vemDesde = (recursos: readonly PlanFeature[]): PlanSize | undefined =>
  PLAN_CATALOG.find(({ features }) => recursos.every((recurso) => features.includes(recurso)))?.size;

test("os preços da etiqueta e da sacola são os do catálogo", () => {
  assert.deepEqual(PRECO, { p: 197, m: 297, g: 697 });
  assert.deepEqual(
    PLAN_CATALOG.map(({ size, name }) => [size, name]),
    SACOLAS.map(({ letra, nome }) => [letra, nome]),
  );
});

test("a etiqueta de cada oferta é a do menor tamanho que libera o recurso", () => {
  const LIGA: Readonly<Partial<Record<keyof typeof ETIQUETAS, readonly PlanFeature[]>>> = {
    anuncio: ["ads"],
    site: ["full_site", "chat"],
    caminho: ["journey"],
    instagram: ["instagram"],
    bling: ["bling"],
  };
  for (const [oferta, tamanho] of Object.entries(ETIQUETAS)) {
    assert.equal(tamanho, vemDesde(LIGA[oferta as keyof typeof ETIQUETAS] ?? []), oferta);
  }
  assert.ok(OFERTAS.bling.endsWith(`O da Yampi entra sozinho já no de ${reais(PRECO.m)}.`));
  assert.equal(vemDesde(["yampi"]), "m");
});

test("cada sacola leva o que o plano liga, e nenhum recurso fica de fora", () => {
  const LIGA: readonly [trecho: string, recursos: readonly PlanFeature[]][] = [
    ["De onde veio cada pedido", ["journey"]],
    ["Quanto cada campanha gastou", ["ads"]],
    ["Site em 11 modelos e chat", ["full_site", "chat"]],
    ["Pedido da Yampi", ["yampi"]],
    ["Instagram: comentou", ["instagram"]],
    ["Pedido do Bling", ["bling"]],
    ["Lista de compradoras", ["audiences"]],
  ];
  for (const [trecho, recursos] of LIGA) {
    const sacola = SACOLAS.find(({ itens }) => itens.some((item) => item.startsWith(trecho)));
    assert.equal(sacola?.letra, vemDesde(recursos), trecho);
  }
  assert.deepEqual(new Set(LIGA.flatMap(([, recursos]) => recursos)), new Set(PLAN_CATALOG[2].features));
  assert.deepEqual(SACOLAS.map(({ itens }) => itens.at(-1)), ["3 pessoas na equipe, contando você", "10 pessoas na equipe", "50 pessoas na equipe"]);
});

test("os 11 modelos são os que estão no ar", () => {
  assert.equal(Object.keys(MODELOS_PRONTOS).length, 11);
});

test("o teste da página é o que o checkout dá: 7 dias, cobrança no 8º", () => {
  assert.equal(TRIAL_DAYS, 7);
  assert.match(VALE.texto, /paga só no 8º\sdia/);
  assert.match(REGULAMENTO[0], /sai no 8º dia/);
});

test("o preço do Instagram à parte é o que o checkout cobra", () => {
  assert.equal(MENSAL_CENTS % 100, 0);
  assert.equal(IMPLANTACAO_CENTS % 100, 0);
  const conta = `mais ${reais(MENSAL_CENTS / 100)} por mês e ${reais(IMPLANTACAO_CENTS / 100)} para montar`;
  assert.ok(OFERTAS.instagramAParte.includes(conta));
  assert.ok(REGULAMENTO.some((regra) => regra.includes(conta)));
});

test("o ritmo prometido é o que o banco segura", () => {
  assert.ok(REGULAMENTO.at(-1)?.includes(`até ${POSTS_POR_GRUPO_DIA} posts por grupo por dia`));
});

test("o espaço para fotos e vídeos é o que cada plano libera", () => {
  const frase = `Espaço para fotos e vídeos: 5 GB no de ${reais(197)}, 20 GB no de ${reais(297)} e 50 GB no de ${reais(697)}.`;
  assert.ok(REGULAMENTO.some((regra) => regra === frase.replaceAll(" GB", "\u00a0GB")));
});

test("a conta do anúncio fecha com a tela de exemplo", () => {
  assert.equal(VOLTOU, "5,5×");
  const brl = (n: number) => `R$ ${n.toLocaleString("pt-BR")}`;
  const total = `Total: gastou ${brl(ANUNCIO_DE_EXEMPLO.gastou)}, vendeu ${brl(ANUNCIO_DE_EXEMPLO.vendeu)}, ${VOLTOU.replace("×", "")} vezes`;
  assert.ok(IMAGENS.campanhas.alt.includes(total), total);
});

test("nada de promessa vazia, jargão nem reembolso, que mora só nos Termos", () => {
  assert.doesNotMatch(TEXTO, /\bguru\b|escalar|\blead\b|piloto automático|disparo em massa|\bIA\b|reembols|garantid|relâmpago/i);
  assert.doesNotMatch(TEXTO, /recuperar|carrinho|rastreio|2 celulares/i);
  assert.doesNotMatch(TEXTO, /[—•]/);
});

test("a mensagem da contracapa leva o número uma vez só, para ele sair em negrito", () => {
  for (let n = CONTAGEM.menos; n <= CONTAGEM.mais; n++) assert.equal(recadoDaContagem(n).split(String(n)).length, 2, String(n));
  assert.equal(MESMO_PRECO, "Com 20 ou 60 grupos, o preço é o mesmo.");
});

/** Largura e altura escritas no cabeçalho do arquivo. */
function tamanhoDaImagem(src: string): [number, number] {
  const b = readFileSync(path.join(PUBLIC, src));
  if (src.endsWith(".png")) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  const tipo = b.toString("ascii", 12, 16);
  if (tipo === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (tipo === "VP8L") {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

test("cada imagem existe, tem o tamanho declarado e diz o que mostra", () => {
  for (const [nome, imagem] of Object.entries<Imagem>(IMAGENS)) {
    assert.ok(imagem.alt.length > 10, nome);
    for (const { src, width, height } of [imagem, ...(imagem.outras ?? [])]) {
      assert.match(src, /^\/(encarte|venda|principal)\/[a-z0-9-]+\.webp$/, nome);
      assert.deepEqual(tamanhoDaImagem(src), [width, height], src);
    }
  }
  assert.deepEqual(tamanhoDaImagem(COMPARTILHAR.src), [COMPARTILHAR.width, COMPARTILHAR.height]);
  assert.ok(existsSync(path.join(PUBLIC, "principal/qr.svg")));
});

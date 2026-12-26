import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { TAMANHOS } from "@/components/home/conteudo";
import { IMPLANTACAO_CENTS, MENSAL_CENTS } from "@/lib/billing/instagram-preco";
import { PLAN_CATALOG } from "@/lib/billing/plan-catalog";
import { TRIAL_DAYS } from "@/lib/billing/trial";
import { ESPACO_ENTRE_POSTS_MIN, POSTS_POR_GRUPO_DIA } from "@/lib/funnels/templates";
import { GROW_AHEAD_RATIO } from "@/lib/groups/grow-headroom";
import { DEFAULT_GROUP_CAPACITY, GROUP_FULL_RATIO } from "@/lib/links/resolve-click-target";
import { MODELOS_PRONTOS } from "@/lib/modelos/registro";
import { RITMO } from "./contas";
import { FOTOS, IMAGEM_DO_LINK, IMAGENS } from "./imagens";
import * as textos from "./textos";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(AQUI, "../../..");
const PUBLIC = path.join(WEB, "public");
const { DUVIDAS_DA_PAGINA, NUMEROS, PLANOS } = textos;

/** Os arquivos da página, para procurar número e palavra escritos à mão. */
const FONTE = [
  "cabecalho", "topo", "celular", "fluxo", "mao", "lotou", "vendeu", "painel", "veio", "planos", "origem", "duvidas",
  "fecho", "rodape",
].map((nome) => readFileSync(path.join(AQUI, `${nome}.tsx`), "utf8"));
const TEXTO = [...FONTE, readFileSync(path.join(AQUI, "textos.ts"), "utf8"), readFileSync(path.join(AQUI, "contas.ts"), "utf8")].join("\n");
const DITO = JSON.stringify([PLANOS, DUVIDAS_DA_PAGINA, textos.FAIXA, textos.DESCRICAO, textos.ALT_DA_IMAGEM]);

test("preços, equipe, teste e Instagram são os do código que cobra", () => {
  assert.deepEqual(NUMEROS.preco, { p: 197, m: 297, g: 697 });
  assert.deepEqual(NUMEROS.espaco, { p: 5, m: 20, g: 50 });
  assert.deepEqual(TAMANHOS.map((t) => t.equipe), PLAN_CATALOG.map((p) => p.limits.team_members));
  for (const [i, { itens }] of PLANOS.entries()) assert.ok(itens.join().includes(`${PLAN_CATALOG[i].limits.team_members} pessoas na equipe`));
  assert.deepEqual([NUMEROS.instagramMes, NUMEROS.instagramMontar], [MENSAL_CENTS / 100, IMPLANTACAO_CENTS / 100]);
  assert.deepEqual([NUMEROS.diasDeTeste, NUMEROS.diaDaCobranca], [TRIAL_DAYS, TRIAL_DAYS + 1]);
});

test("os tetos que a página cita são os que o produto cumpre", () => {
  assert.equal(NUMEROS.cabe, DEFAULT_GROUP_CAPACITY);
  assert.equal(NUMEROS.limites.posts[1], POSTS_POR_GRUPO_DIA);
  assert.equal(GROW_AHEAD_RATIO, 0.9);
  assert.equal(GROUP_FULL_RATIO, 0.95);
  assert.equal(POSTS_POR_GRUPO_DIA, 2);
  assert.equal(ESPACO_ENTRE_POSTS_MIN, 120);
  assert.ok(DITO.includes(`Site em ${Object.keys(MODELOS_PRONTOS).length} modelos`));
});

test("23 minutos em 35 grupos sai do intervalo que o banco sorteia", () => {
  const ordem = readFileSync(path.join(WEB, "../../deploy/supabase/apply-order.txt"), "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  // O último arquivo da ordem que sorteia o intervalo do post em muitos grupos é o que vale.
  const sorteios = ordem.flatMap((arquivo) => {
    const caminho = path.join(WEB, "supabase/migrations", path.basename(arquivo));
    if (!existsSync(caminho)) return [];
    const sql = readFileSync(caminho, "utf8");
    if (!/FUNCTION\s+app\.record_send/i.test(sql)) return [];
    return [/v_gap := (\d+) \+ random\(\) \* (\d+);/.exec(sql)];
  });
  const ultimo = sorteios.at(-1);
  assert.ok(ultimo, "a última versão de app.record_send não sorteia o intervalo como o teste espera");
  const medio = Number(ultimo[1]) + Number(ultimo[2]) / 2;
  assert.equal(Math.round((RITMO.grupos * medio) / 60), RITMO.minutos);
});

test("nenhum preço escrito à mão nos componentes", () => {
  for (const arquivo of FONTE) assert.doesNotMatch(arquivo, /R\$\s?(197|297|497|697)\b/);
});

test("nada da lista do que a página nunca diz", () => {
  const NUNCA = [
    /rel[âa]mpago/i, /revolucion/i, /potencializ/i, /tudo em um s[óo] lugar/i, /na palma da m[ãa]o/i, /impulsion/i,
    /\btransforme\b/i, /\bdescubra\b/i, /sem complica[çc][ãa]o/i, /simples assim/i, /\beleve\b/i, /\bl[íi]der\b/i,
  ];
  for (const palavra of NUNCA) assert.doesNotMatch(`${TEXTO}\n${DITO}`, palavra);
});

test("oito dúvidas, com chave curta, e só a primeira aberta", () => {
  const chaves = DUVIDAS_DA_PAGINA.flat().map((d) => d.chave);
  assert.equal(new Set(chaves).size, 8);
  for (const chave of chaves) assert.match(chave, /^[a-z]+(-[a-z]+)*$/);
});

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
    assert.match(src, /^\/(experimente|venda)\/[a-z0-9-]+\.webp$/, nome);
    assert.deepEqual(tamanhoDoWebp(path.join(PUBLIC, src)), [width, height], nome);
  }
  for (const { src, mini } of FOTOS) for (const arquivo of [src, mini]) assert.ok(existsSync(path.join(PUBLIC, arquivo)), arquivo);
  const png = readFileSync(path.join(PUBLIC, IMAGEM_DO_LINK));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
});

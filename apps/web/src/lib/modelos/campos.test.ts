import assert from "node:assert/strict";
import { test } from "node:test";

import { conteudoSeguro, esquemaDoModelo, pendencias, skusDoModelo } from "./campos";
import { modeloDeTeste as M } from "./teste/modelo-de-teste";
import type { Conteudo, Modelo } from "./tipos";

const CAMPANHA = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";
const PRONTO: Conteudo = {
  ...M.exemplo,
  foto_capa: { midia: "abc_123", foco: { x: 0.5, y: 0.2 }, alt: "Capa" },
  galeria: [],
};
const TUDO = ["beneficios.texto"];
const aceita = (c: unknown) => esquemaDoModelo(M).safeParse(c).success;

test("o exemplo do modelo passa no próprio esquema", () => {
  assert.equal(aceita(M.exemplo), true);
});

test("rascunho incompleto salva; o que falta é pendência, não erro", () => {
  assert.equal(aceita({}), true);
  assert.equal(aceita({ titulo: "", foto_capa: null, beneficios: [], video: "" }), true);
  assert.deepEqual(
    pendencias(M, {}, []).map((p) => [p.campo, p.motivo]),
    [["titulo", "falta"], ["foto_capa", "falta"], ["botao", "falta"], ["alinhamento", "falta"], ["beneficios", "poucos"]],
  );
});

test("limites e formatos: cada tipo recusa o que não é dele", () => {
  const ruins: Record<string, unknown> = {
    "texto comprido": { titulo: "x".repeat(81) },
    "texto que é número": { titulo: 3 },
    "lista acima do teto": { beneficios: Array.from({ length: 5 }, () => ({ texto: "a" })) },
    "item torto": { beneficios: ["a"] },
    "escolha fora da lista": { alinhamento: "direita" },
    "liga em texto": { mostrar_selo: "sim" },
    "vídeo de outro lugar": { video: "https://exemplo.com/pagina" },
    "vídeo javascript": { video: "javascript:alert(1)//.mp4" },
    "link javascript": { botao: { tipo: "url", url: "javascript:alert(1)" } },
    "link data": { botao: { tipo: "url", url: "data:text/html,<script>" } },
    "link http": { botao: { tipo: "url", url: "http://exemplo.com" } },
    "link com senha": { botao: { tipo: "url", url: "https://a:b@exemplo.com" } },
    "caminho para fora": { botao: { tipo: "pagina", caminho: "//exemplo.com" } },
    "caminho com barra invertida": { botao: { tipo: "pagina", caminho: "/\\exemplo.com" } },
    "campanha que não é id": { botao: { tipo: "grupo", campanha: "../x" } },
    "slug de produto torto": { botao: { tipo: "produto", slug: "../x" } },
    "foto com caminho": { foto_capa: { midia: "../segredo", alt: "" } },
    "foto de exemplo com caminho": { foto_capa: { exemplo: "../../x.webp" } },
    "foco fora da foto": { foto_capa: { midia: "abc", foco: { x: 2, y: 0 }, alt: "" } },
    "chat torto": { chat: "gw_x" },
    "bloco com html": { historia: [{ tipo: "html", html: "<b>" }] },
    "blocos demais": { historia: Array.from({ length: 6 }, () => ({ tipo: "paragrafo", texto: "a" })) },
    "produtos demais": { produtos: ["1", "2", "3", "4", "5"] },
  };
  for (const [nome, c] of Object.entries(ruins)) assert.equal(aceita(c), false, nome);
});

test("aceita cada tipo no formato certo e joga fora o que não é campo", () => {
  const c = {
    botao: { tipo: "grupo", campanha: CAMPANHA, slug: "inventado" },
    video: "youtu.be/dQw4w9WgXcQ",
    produtos: ["sku-1"],
    chat: "gw_0123456789abcdef",
    campanha: CAMPANHA,
    historia: [{ tipo: "lista", itens: ["a", "b"] }],
    custo: 10,
  };
  const lido = esquemaDoModelo(M).parse(c);
  assert.equal("custo" in lido, false);
  // O slug vem da campanha na hora de desenhar: gravado, ficaria velho.
  assert.deepEqual(lido.botao, { tipo: "grupo", campanha: CAMPANHA });
  assert.equal(lido.video, "https://youtu.be/dQw4w9WgXcQ");
});

test("texto de uma linha junta a quebra colada; o de várias linhas guarda", () => {
  const lido = esquemaDoModelo(M).parse({ titulo: "um \n dois", apoio: "um\r\ndois" });
  assert.equal(lido.titulo, "um dois");
  assert.equal(lido.apoio, "um\ndois");
});

test("texto cheio de espaço não trava o servidor: o tempo cresce com o tamanho, e não com o quadrado dele", () => {
  const titulo = `a${" ".repeat(400_000)}b`;
  const antes = performance.now();
  conteudoSeguro(M, { titulo });
  assert.equal(aceita({ titulo }), false);
  assert.ok(performance.now() - antes < 1000);
});

test("conteudoSeguro: um campo estragado some sozinho, o resto da página fica", () => {
  const c = conteudoSeguro(M, {
    titulo: "Fica",
    alinhamento: 9,
    beneficios: [{ texto: "Fica" }, "estragado", { texto: 3 }, null, { texto: "a" }, { texto: "b" }, { texto: "c" }],
    __proto__: { apoio: "herdado" },
  });
  assert.equal(c.titulo, "Fica");
  assert.equal("alinhamento" in c, false);
  assert.equal("apoio" in c, false);
  assert.deepEqual(c.beneficios, [{ texto: "Fica" }, {}, { texto: "a" }, { texto: "b" }]);
  for (const nada of [null, undefined, 3, "x", []]) assert.deepEqual(conteudoSeguro(M, nada), {});
});

test("página pronta e com a promessa confirmada não tem pendência", () => {
  assert.deepEqual(pendencias(M, PRONTO, TUDO), []);
});

test("foto de exemplo trava, inclusive em campo opcional e dentro de lista", () => {
  const p = pendencias(M, { ...PRONTO, foto_capa: M.exemplo.foto_capa, galeria: M.exemplo.galeria }, TUDO);
  assert.deepEqual(p.map((x) => [x.parte, x.campo, x.motivo]), [
    ["chamada", "foto_capa", "exemplo"],
    ["vitrine", "galeria.0.foto", "exemplo"],
  ]);
});

test("foto da loja sem texto alternativo trava", () => {
  assert.deepEqual(
    pendencias(M, { ...PRONTO, foto_capa: { midia: "abc", alt: " " } }, TUDO).map((x) => x.motivo),
    ["sem_descricao"],
  );
});

test("promessa pede confirmação uma vez por campo, e não por posição na lista", () => {
  const p = pendencias(M, PRONTO, []);
  assert.deepEqual(p, [
    { parte: "beneficios", campo: "beneficios.0.texto", nome: "Benefício", motivo: "promessa", confirmar: "beneficios.texto" },
  ]);
});

test("item inválido dentro de lista aponta o campo do item, e não a lista", () => {
  const c = { ...PRONTO, beneficios: [{ texto: "ok" }, { texto: "x".repeat(61) }] };
  assert.deepEqual(pendencias(M, c, TUDO).map((x) => [x.campo, x.motivo]), [["beneficios.1.texto", "invalido"]]);
});

test("parte escondida não trava; conteúdo que não passa no esquema trava", () => {
  assert.deepEqual(pendencias(M, { ...PRONTO, beneficios: [] }, [], ["beneficios"]), []);
  // "chamada" não pode ser escondida: pedir não adianta.
  assert.equal(pendencias(M, { ...PRONTO, titulo: "" }, TUDO, ["chamada"])[0]?.motivo, "falta");
  assert.equal(pendencias(M, { ...PRONTO, titulo: "x".repeat(81) }, TUDO)[0]?.motivo, "invalido");
});

test("os SKUs do modelo: todo campo de produtos, inclusive dentro de lista, sem repetir e na ordem", () => {
  const produtos = (id: string) => ({ id, nome: id, tipo: "produtos", min: 0, max: 4 }) as const;
  const m: Modelo = {
    ...M,
    partes: [
      { id: "a", nome: "A", campos: [{ id: "topo", nome: "T", tipo: "texto", max: 10 }, produtos("destaques")] },
      {
        id: "b", nome: "B",
        campos: [{ id: "resultados", nome: "R", tipo: "lista", min: 0, max: 3, item: [produtos("pecas")] }],
      },
    ],
  };
  const c: Conteudo = { topo: "x", destaques: ["b", "a"], resultados: [{ pecas: ["a", "c"] }, {}, { pecas: ["d", "b"] }] };
  assert.deepEqual(skusDoModelo(m, c), ["b", "a", "c", "d"]);
  assert.deepEqual(skusDoModelo(m, {}), []);
  // O campo só de dados não põe produto na página.
  const extras: Modelo = {
    ...M,
    partes: [{ id: "a", nome: "A", campos: [produtos("destaques"), { id: "extras", nome: "E", tipo: "lista", min: 0, max: 3, item: [{ ...produtos("produto"), papel: "dados" }] }] }],
  };
  const com: Conteudo = { destaques: ["a"], extras: [{ produto: ["b"] }] };
  assert.deepEqual(skusDoModelo(extras, com), ["a", "b"]);
  assert.deepEqual(skusDoModelo(extras, com, { semDados: true }), ["a"]);
});

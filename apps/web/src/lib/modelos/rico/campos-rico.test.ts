import assert from "node:assert/strict";
import { test } from "node:test";

import { camposDoModelo, conteudoSeguro, esquemaDoModelo, fotosDoConteudo, pendencias, skusDoModelo } from "../campos";
import { abrirConteudo } from "../editor";
import { lerMarca } from "../marca";
import { faltaParaPublicar } from "../publicar";
import type { BlocoRico, Campo, Modelo } from "../tipos";
import { modeloDeTeste } from "../teste/modelo-de-teste";

const corpo = (opcional?: true): Campo => ({ id: "corpo", nome: "Texto", tipo: "rico", max: 6, opcional });
const modelo = (...campos: Campo[]): Modelo => ({ ...modeloDeTeste, exemplo: {}, partes: [{ id: "artigo", nome: "Artigo", campos }] });
const M = modelo(corpo());
const EM_LISTA = modelo({ id: "secoes", nome: "Seções", tipo: "lista", min: 0, max: 2, item: [corpo()] });

const foto = (midia: string, alt = "Peças"): BlocoRico => ({ tipo: "foto", foto: { midia, alt } });
const p = (texto: string): BlocoRico => ({ tipo: "paragrafo", texto });
const resumo = (m: Modelo, blocos: BlocoRico[]) => pendencias(m, { corpo: blocos }, []).map((x) => [x.campo, x.nome, x.motivo]);

test("foto dentro do texto é foto do conteúdo, também dentro de lista", () => {
  const blocos = [p("a"), foto("de_outra_loja"), { tipo: "foto", foto: { exemplo: "a.webp" } } as BlocoRico];
  assert.deepEqual(fotosDoConteudo(camposDoModelo(M), { corpo: blocos }), [{ campo: "corpo.1.foto", midia: "de_outra_loja" }]);
  assert.deepEqual(
    fotosDoConteudo(camposDoModelo(EM_LISTA), { secoes: [{ corpo: blocos }] }),
    [{ campo: "secoes.0.corpo.1.foto", midia: "de_outra_loja" }],
  );
});

test("o que falta num bloco de foto ou de produto trava publicar", () => {
  const blocos: BlocoRico[] = [
    { tipo: "foto", foto: null }, { tipo: "foto", foto: { exemplo: "a.webp" } }, foto("abc", " "), foto("abc"),
    { tipo: "produto", sku: "" }, { tipo: "produto", sku: "kit-1" },
  ];
  const esperado = [
    ["corpo.0", "Texto", "falta"], ["corpo.1", "Texto", "exemplo"], ["corpo.2", "Texto", "sem_descricao"], ["corpo.4", "Texto", "falta"],
  ];
  assert.deepEqual(resumo(M, blocos), esperado);
  const falta = faltaParaPublicar({
    modelo: M, conteudo: { corpo: blocos }, confirmadas: [], escondidas: [], marca: lerMarca(null), grupos: {}, chats: [], mapa: { paginas: {}, redirecionamentos: {} },
  } as unknown as Parameters<typeof faltaParaPublicar>[0]);
  assert.deepEqual(falta.map((x) => [x.campo, x.nome, x.motivo]), esperado);
});

test("texto só com blocos vazios conta como não preenchido", () => {
  const vazios: BlocoRico[] = [
    p("  "), { tipo: "lista", itens: ["", " "] }, { tipo: "subtitulo", texto: "", nivel: 3 },
    { tipo: "tabela", cabecalho: [""], linhas: [[""]] }, { tipo: "caixa", estilo: "nota", titulo: "", itens: [] },
    { tipo: "pergunta", pergunta: "", resposta: "" },
  ];
  assert.deepEqual(resumo(M, vazios), [["corpo", "Texto", "falta"]]);
  assert.deepEqual(resumo(modelo(corpo(true)), vazios), []);
  assert.deepEqual(resumo(M, [p(""), { tipo: "chamada" }]), []);
});

test("os SKUs dos blocos de produto entram na lista do modelo", () => {
  const blocos: BlocoRico[] = [{ tipo: "produto", sku: "kit-2" }, { tipo: "produto", sku: "" }, { tipo: "produto", sku: "kit-2" }];
  assert.deepEqual(skusDoModelo(M, { corpo: blocos }), ["kit-2"]);
  assert.deepEqual(skusDoModelo(EM_LISTA, { secoes: [{ corpo: blocos }] }), ["kit-2"]);
});

test("na leitura cai só o bloco estragado, até o teto do campo; o esquema recusa", () => {
  const ruim = { tipo: "paragrafo", texto: "[x](javascript:x)" };
  const bruto = { corpo: [p("1"), ruim, { tipo: "html" }, null, p("2"), p("3"), p("4"), p("5"), p("6"), p("7")] };
  assert.deepEqual(conteudoSeguro(M, bruto).corpo, ["1", "2", "3", "4", "5", "6"].map(p));
  assert.equal(esquemaDoModelo(M).safeParse({ corpo: [ruim] }).success, false);
  assert.deepEqual(conteudoSeguro(M, { corpo: "x" }), {});
});

test("o editor avisa quando um bloco foi deixado de fora", () => {
  const abrir = (blocos: unknown[]) =>
    abrirConteudo({ modelo: M, passagens: {} } as unknown as Parameters<typeof abrirConteudo>[0], { corpo: blocos }, M.versao);
  assert.deepEqual(abrir([p("a"), { tipo: "html" }]), { conteudo: { corpo: [p("a")] }, invalidos: [{ campo: "corpo", nome: "Texto" }] });
  assert.deepEqual(abrir([p("a")]).invalidos, []);
});

test("campo com blocos aceitos recusa os outros e descarta os gravados", () => {
  const so: Campo = { id: "corpo", nome: "Texto", tipo: "rico", max: 6, blocos: ["paragrafo"] };
  assert.ok(!esquemaDoModelo(modelo(so)).safeParse({ corpo: [foto("abc")] }).success);
  assert.deepEqual(conteudoSeguro(modelo(so), { corpo: [foto("abc"), p("a")] }), { corpo: [p("a")] });
});

test("campo com promessa pede a confirmação dele, depois de preenchido", () => {
  const prometido: Campo = { id: "corpo", nome: "Texto", tipo: "rico", max: 6, promessa: "É isto mesmo" };
  assert.deepEqual(resumo(modelo(prometido), []), [["corpo", "Texto", "falta"]]);
  assert.deepEqual(pendencias(modelo(prometido), { corpo: [p("a")] }, []), [
    { parte: "artigo", campo: "corpo", nome: "Texto", motivo: "promessa", confirmar: "corpo", confirmacao: "É isto mesmo" },
  ]);
  assert.deepEqual(pendencias(modelo(prometido), { corpo: [p("a")] }, ["corpo"]), []);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { esquemaDoModelo } from "./campos";
import { montarContexto } from "./contexto";
import { modeloInicio } from "./inicio";
import { lerMarca } from "./marca";
import { ancora, destinoDoLink } from "./partes";
import { faltaParaPublicar } from "./publicar";
import { modeloLoja } from "./loja";
import { SECOES } from "./secoes";
import type { ValorDeLink } from "./tipos";

const c = montarContexto({
  modelo: modeloInicio, modo: "publica", conteudo: {}, marca: lerMarca({ nome: "Loja Exemplo" }),
  lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [],
});
const link = (parte?: string): ValorDeLink => ({ tipo: "pagina", caminho: "/atacado", ...(parte === undefined ? {} : { parte }) });
const botao = (parte: unknown) => esquemaDoModelo(modeloInicio).safeParse({ botao_destino: { tipo: "pagina", caminho: "/atacado", parte } });

test("o link para uma parte leva à altura dela; sem parte, o de sempre", () => {
  assert.equal(destinoDoLink(c, link()), "/s/loja-exemplo/atacado");
  assert.equal(destinoDoLink(c, link("duvidas")), "/s/loja-exemplo/atacado#duvidas");
  assert.match(ancora(c, link("p-2"), {}, "Frio"), /href="\/s\/loja-exemplo\/atacado#p-2"/);
  assert.equal(destinoDoLink(c, { tipo: "pagina", caminho: "/", parte: "videos" }), "/s/loja-exemplo#videos");
});

test("`perguntas` é o outro nome da parte das perguntas, que na página é `duvidas`", () => {
  assert.equal(destinoDoLink(c, link("perguntas")), "/s/loja-exemplo/atacado#duvidas");
});

test("parte fora do formato não entra no endereço nem no banco", () => {
  for (const ruim of ["", "Duvidas", "2", "a b", '"><x', "a".repeat(41), "constructor?"]) {
    assert.equal(destinoDoLink(c, link(ruim)), "/s/loja-exemplo/atacado", ruim);
    assert.equal(botao(ruim).success, false, ruim);
  }
  assert.equal(destinoDoLink(c, link("constructor")), "/s/loja-exemplo/atacado#constructor");
  const salvo = botao("duvidas");
  assert.ok(salvo.success);
  assert.deepEqual(salvo.data.botao_destino, { tipo: "pagina", caminho: "/atacado", parte: "duvidas" });
});

test("publicar olha a página, não a parte: parte que não existe não trava", () => {
  const faltas = (caminho: string) => faltaParaPublicar({
    modelo: modeloInicio, conteudo: { botao_destino: { tipo: "pagina", caminho, parte: "p-9" } }, confirmadas: [], escondidas: [],
    marca: c.marca, grupos: {}, chats: [], caminhos: ["/atacado"],
  }).filter((f) => f.campo === "botao_destino");
  assert.deepEqual(faltas("/atacado"), []);
  assert.equal(faltas("/sumiu")[0]?.motivo, "sem_destino");
});

test("toda parte oferecida no editor existe na página de exemplo do modelo", () => {
  const produto = (sku: string) => ({
    sku, produto: sku, nome: sku, slug: sku, preco: 10, precoPromocional: null, temEstoque: true, fotos: [], categoria: null,
    vitrine: { visivel: true, nome: null, fotos: [], noKit: [], idades: null, selo: null, resumo: null, video: null, ordem: null },
  });
  const modelos = { inicio: modeloInicio, loja: modeloLoja };
  for (const [id, modelo] of Object.entries(modelos)) {
    const lista = SECOES[id as keyof typeof modelos]!;
    assert.ok(lista.length > 0);
    for (const s of lista) assert.match(s.id, /^[a-z][a-z0-9-]{0,39}$/);
    const conteudo = {
      ...modelo.exemplo, chat: "chat_publico_1",
      destaque_produtos: ["1"], vendidos_produtos: ["1"], recebedor: "Loja Exemplo",
      videos: [{ titulo: "Como é", video: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }],
      mensagens: [{ foto: { exemplo: "print.jpg" }, nome: "Cliente" }],
      prateleiras: [1, 2, 3, 4].map((n) => ({ titulo: `Prateleira ${n}`, produtos: ["1"] })),
    };
    const html = modelo.corpo(montarContexto({
      modelo, modo: "previa", conteudo, marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001", endereco: "Rua Exemplo, 100" }),
      lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [], produtos: [produto("1")],
      artigos: [{ caminho: "/blog/um", titulo: "Um", texto: "Texto", categoria: "Dicas", autor: "Loja", data: "", capa: null, leitura: 1 }] as never,
    }));
    assert.deepEqual(lista.filter((s) => !html.includes(` id="${s.id}"`)).map((s) => s.id), [], id);
  }
});

test("`loja` e `duvidas` valem no Início e na Loja: já há rascunho gravado com eles", () => {
  for (const id of ["inicio", "loja"] as const) {
    for (const parte of ["loja", "duvidas"]) assert.ok(SECOES[id]!.some((s) => s.id === parte), `${id}#${parte}`);
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { formDaLoja } from "@/lib/modelos/dados-da-loja";
import { lerMarca } from "@/lib/modelos/marca";
import type { RespostaDoEditor } from "@/lib/modelos/painel-api";

import { TelaDosDados, type PropsDaTelaDosDados } from "./dados-da-loja";
import { formDepoisDeSalvar, nomesDosCampos } from "./dados-da-loja-form";
import { comMarcaNova } from "./use-marca-ao-vivo";

// Dados fictícios (repo público).
const VAZIO = formDaLoja(lerMarca({}), { pixel: null, ga4: null });
const noop = () => {};

function html(over: Partial<PropsDaTelaDosDados> = {}): string {
  return renderToStaticMarkup(createElement(TelaDosDados, {
    form: VAZIO, sugestoes: {}, salvando: false, conflito: false, aviso: null,
    aoMudar: noop, aoSalvar: noop, aoCarregarASalva: noop, modelos: [], enviandoLogo: false, aoEnviandoLogo: noop, ...over,
  }));
}

test("sugestão só aparece em campo vazio", () => {
  const sugestoes = { nome: "Loja Exemplo", logo: "abc_1" };
  assert.match(html({ sugestoes }), /Sugestão: Loja Exemplo/);
  assert.match(html({ sugestoes }), /o logo do link da bio/);
  assert.doesNotMatch(html({ sugestoes, form: { ...VAZIO, nome: "Outra", logo: "xyz" } }), /Sugestão/);
});

test("campo errado mostra o aviso ligado ao campo e não trava o Salvar", () => {
  const h = html({ form: { ...VAZIO, cnpj: "11.111.111/1111-11" } });
  assert.match(h, /aria-describedby="loja-cnpj-erro"/);
  assert.match(h, /CNPJ inválido\. Confira os números\./);
  assert.match(h, /<button type="submit"(?![^>]*disabled="")[^>]*>Salvar</);
});

test("conflito oferece carregar a versão salva", () => {
  assert.match(html({ conflito: true }), /Outra pessoa salvou antes[\s\S]*Carregar a versão salva/);
});

test("depois de salvar, o campo recusado mantém o que foi digitado", () => {
  const enviado = { ...VAZIO, nome: " Loja Exemplo ", cnpj: "11", cores: { ...VAZIO.cores, fundo: "#12" } };
  const gravado = { ...VAZIO, nome: "Loja Exemplo" };
  const form = formDepoisDeSalvar(gravado, enviado, ["cnpj", "cores.fundo"]);
  assert.equal(form.nome, "Loja Exemplo");
  assert.equal(form.cnpj, "11");
  assert.equal(form.cores.fundo, "#12");
  assert.deepEqual(nomesDosCampos(["cnpj", "cores.fundo", "politicas.0.url", "politicas.1.nome"]), ["CNPJ", "Cor do fundo", "Políticas"]);
});

test("dados ao vivo trocam só o que é da loja; sem mudança, o mesmo objeto", () => {
  const paginas: RespostaDoEditor["paginas"] = [{ caminho: "/contato", nome: "Contato", modelo: "oferta", situacao: "rascunho" }];
  const daLoja = { marca: lerMarca({}), endereco: null, paginas, redirecionamentos: {} };
  const atual = { pagina: { rev: 3 }, ...daLoja } as unknown as RespostaDoEditor;
  assert.equal(comMarcaNova(atual, { ...daLoja, paginas: [{ ...paginas[0] }] }), atual);
  // Publicou a outra página em outra aba: o aviso do botão some sem recarregar.
  assert.equal(comMarcaNova(atual, { ...daLoja, paginas: [{ ...paginas[0], situacao: "no_ar" }] }).paginas[0].situacao, "no_ar");
  const nova = comMarcaNova(atual, { ...daLoja, marca: lerMarca({ nome: "Loja Exemplo" }), endereco: "loja-exemplo" });
  assert.equal(nova.marca.nome, "Loja Exemplo");
  assert.equal(nova.endereco, "loja-exemplo");
  assert.equal(nova.pagina, atual.pagina);
});

test("Salvar espera o logo terminar de subir", () => {
  assert.match(html({ enviandoLogo: true }), /<button type="submit"[^>]*disabled=""/);
});

test("aviso de cor segue os modelos da loja; sem nenhum, todos os do registro", () => {
  const form = { ...VAZIO, cores: { ...VAZIO.cores, texto: "#EEEEEE" } };
  assert.match(html({ form, modelos: ["quiz"] }), /No modelo [^,]+, o texto aparece nesta cor/);
  assert.match(html({ form }), /Nos modelos |No modelo [\s\S]*No modelo /);
  assert.doesNotMatch(html(), /o texto aparece/);
});

test("o logo para fundo escuro é um campo à parte, com a miniatura em fundo escuro", () => {
  const h = html({ form: { ...VAZIO, logoClaro: "claro_1" } });
  assert.match(h, /Logo para fundo escuro/);
  assert.match(h, /bg-volt-950[^>]*><img src="[^"]*claro_1/);
  assert.match(h, /aria-label="Trocar o logo para fundo escuro"/);
  assert.deepEqual(nomesDosCampos(["logoClaro"]), ["Logo para fundo escuro"]);
});

test("o ícone do site é um campo à parte, com a miniatura quadrada em fundo claro", () => {
  const h = html({ form: { ...VAZIO, icone: "icone_1" } });
  assert.match(h, /Ícone do site/);
  assert.match(h, /w-14 border[^>]*bg-canvas-100[^>]*><img src="[^"]*icone_1/);
  assert.match(h, /aria-label="Trocar o ícone do site"/);
  assert.match(html(), /Escolher ícone/);
  assert.deepEqual(nomesDosCampos(["icone"]), ["Ícone do site"]);
});

test("o endereço é um campo de várias linhas, e o que está gravado em linhas aparece em linhas", () => {
  const h = html({ form: { ...VAZIO, endereco: "Rua Exemplo, 100\nCentro" } });
  assert.match(h, /<textarea id="loja-endereco"[^>]*aria-describedby="loja-endereco-ajuda"[^>]*>Rua Exemplo, 100\nCentro<\/textarea>/);
});

test("as políticas dizem que dá para criar a página com o modelo Página de texto", () => {
  assert.match(html(), /criar em Páginas, com o modelo Página de texto/);
});

test("retirada na loja: um grupo com os dois campos, a ajuda e o nome do grupo quando não salva", () => {
  const h = html({ form: { ...VAZIO, retirada: { nome: "Retirar na loja", prazo: "Pronto em 1 dia útil" } } });
  assert.match(h, /Retirada na loja/);
  assert.match(h, /Aparece de graça no cálculo do frete das suas páginas\. Vazio, não aparece\. Ligue a retirada também na Yampi/);
  assert.match(h, /id="loja-retirada-nome"[^>]*value="Retirar na loja"/);
  assert.match(h, /id="loja-retirada-prazo"[^>]*value="Pronto em 1 dia útil"/);
  assert.match(h, /Como a opção aparece/);
  assert.match(h, /Quando fica pronto/);
  assert.deepEqual(nomesDosCampos(["retirada.nome", "retirada.prazo"]), ["Retirada na loja"]);
});

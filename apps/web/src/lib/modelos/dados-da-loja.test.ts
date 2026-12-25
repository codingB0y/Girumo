import assert from "node:assert/strict";
import { test } from "node:test";

import { documentoPadrao, type DocumentoBio } from "@/lib/bio/documento";

import { coresQueVaoAparecer, errosDaLoja, formDaLoja, paraGravar, sugestoesDaLoja, type FormDaLoja } from "./dados-da-loja";
import { lerMarca, variaveisDaMarca } from "./marca";

const SEM_RASTREIO = { pixel: null, ga4: null };
const vazio = () => formDaLoja(lerMarca({}), SEM_RASTREIO);
const com = (parte: Partial<FormDaLoja>): FormDaLoja => ({ ...vazio(), ...parte });
const erro = (parte: Partial<FormDaLoja>, campo: string) => errosDaLoja(com(parte)).get(campo);

test("formDaLoja mascara o CNPJ e mostra o WhatsApp com DDD, sem o 55", () => {
  const f = formDaLoja(lerMarca({ cnpj: "00000000000191", whatsapp: "5511900000001" }), { pixel: "123456", ga4: null });
  assert.equal(f.cnpj, "00.000.000/0001-91");
  assert.equal(f.whatsapp, "11900000001");
  assert.equal(f.pixel, "123456");
  assert.equal(f.ga4, "");
  assert.equal(f.logo, null);
  assert.equal(formDaLoja(lerMarca({ whatsapp: "+351 900 000 001" }), SEM_RASTREIO).whatsapp, "+351900000001");
});

test("vazio nunca é erro", () => {
  assert.equal(errosDaLoja(vazio()).size, 0);
  assert.equal(errosDaLoja(com({ politicas: [{ nome: " ", url: "" }] })).size, 0);
});

test("WhatsApp: o que passa e o que avisa", () => {
  for (const bom of ["11900000001", "(11) 90000-0001", "1130000001", "5511900000001", "+55 11 90000-0001", "+351 900 000 001"]) {
    assert.equal(erro({ whatsapp: bom }, "whatsapp"), undefined, bom);
  }
  for (const ruim of ["01900000001", "10900000001", "11800000001", "abc11900000001", "351900000001", "+55 11 9000", "123", "+1 415 555 0100"]) {
    assert.ok(erro({ whatsapp: ruim }, "whatsapp"), ruim);
  }
  assert.equal(erro({ whatsapp: "900000001" }, "whatsapp"), "Informe o DDD junto com o número.");
});

test("os outros campos avisam o que está errado", () => {
  assert.ok(erro({ nome: "a".repeat(81) }, "nome"));
  assert.ok(erro({ endereco: "a".repeat(201) }, "endereco"));
  assert.ok(erro({ cnpj: "00.000.000/0001-92" }, "cnpj"));
  assert.equal(erro({ cnpj: "00.000.000/0001-91" }, "cnpj"), undefined);
  assert.ok(erro({ instagram: "loja exemplo" }, "instagram"));
  assert.ok(erro({ instagram: "a".repeat(31) }, "instagram"));
  assert.equal(erro({ instagram: "https://www.instagram.com/loja.exemplo/?hl=pt" }, "instagram"), undefined);
  assert.ok(erro({ pixel: "12a45" }, "pixel"));
  assert.ok(erro({ ga4: "UA-1234" }, "ga4"));
  assert.equal(erro({ ga4: "g-abcd1" }, "ga4"), undefined);
  assert.ok(erro({ logo: "../x" }, "logo"));
  assert.ok(erro({ cores: { principal: "red", destaque: "", fundo: "", texto: "" } }, "cores.principal"));
});

test("políticas: nome e endereço juntos, no máximo 8", () => {
  assert.ok(erro({ politicas: [{ nome: "Trocas", url: "" }] }, "politicas.0.url"));
  assert.ok(erro({ politicas: [{ nome: "", url: "/trocas" }] }, "politicas.0.nome"));
  assert.ok(erro({ politicas: [{ nome: "Trocas", url: "http://loja-exemplo.com.br" }] }, "politicas.0.url"));
  const nove = Array.from({ length: 9 }, (_, i) => ({ nome: `P${i}`, url: "/trocas" }));
  assert.ok(erro({ politicas: nove }, "politicas.8.nome"));
});

test("paraGravar normaliza, e o resultado é igual ao que lerMarca devolve", () => {
  const { marca, rastreio, naoSalvos } = paraGravar(
    com({
      nome: " Loja Exemplo ", logo: "abc_1", cores: { principal: "#aa0000", destaque: "", fundo: "", texto: "" },
      cnpj: "00.000.000/0001-91", endereco: " Rua Exemplo, 1 ", whatsapp: "(11) 90000-0001", instagram: "@Loja.Exemplo",
      politicas: [{ nome: " Trocas ", url: " https://loja-exemplo.com.br/trocas " }, { nome: "", url: "" }],
      pixel: " 123456 ", ga4: "g-abcd1",
    }),
    { marca: lerMarca({}), rastreio: SEM_RASTREIO },
  );
  assert.deepEqual(naoSalvos, []);
  assert.deepEqual(lerMarca(marca), marca);
  assert.equal(marca.whatsapp, "5511900000001");
  assert.equal(marca.instagram, "loja.exemplo");
  assert.equal(marca.cores.principal, "#AA0000");
  assert.deepEqual(marca.politicas, [{ nome: "Trocas", url: "https://loja-exemplo.com.br/trocas" }]);
  assert.deepEqual(rastreio, { pixel: "123456", ga4: "G-ABCD1" });
});

test("campo com erro mantém o que está gravado e não trava o resto", () => {
  const atual = {
    marca: lerMarca({ cnpj: "00000000000191", politicas: [{ nome: "Trocas", url: "/trocas" }] }),
    rastreio: { pixel: "999999", ga4: null },
  };
  const r = paraGravar(com({ nome: "Loja Exemplo", cnpj: "1", pixel: "x", politicas: [{ nome: "Nova", url: "" }] }), atual);
  assert.equal(r.marca.nome, "Loja Exemplo");
  assert.equal(r.marca.cnpj, "00000000000191");
  assert.equal(r.rastreio.pixel, "999999");
  assert.deepEqual(r.marca.politicas, atual.marca.politicas);
  assert.deepEqual(r.naoSalvos.sort(), ["cnpj", "pixel", "politicas.0.url"]);
  assert.equal(paraGravar(vazio(), atual).marca.cnpj, null);
});

const CSS_CLARO = ":root{--marca-principal:#2349D7;--marca-destaque:#FBBB2D;--marca-fundo:#FFFFFF;--marca-texto:#121F4F}";
const CSS_COM_PRINCIPAL_NO_FUNDO = `${CSS_CLARO.slice(0, -1)};--marca-principal-no-fundo:#2349D7}`;
const CSS_ESCURO = ":root{--marca-principal:#2349D7;--marca-fundo:#000000;--marca-texto:#EEEEEE}";

test("cores que vão aparecer diferentes: a conta é a da página, modelo a modelo", () => {
  const cores = { principal: "", destaque: "", fundo: "", texto: "" };
  const claro = { nome: "Claro", css: CSS_CLARO };
  const faixa = { nome: "Faixa", css: CSS_COM_PRINCIPAL_NO_FUNDO };
  const escuro = { nome: "Escuro", css: CSS_ESCURO };
  const ler = (c: typeof cores, modelos = [claro, faixa, escuro]) => coresQueVaoAparecer(c, modelos);

  assert.deepEqual(ler(cores), []);
  // Sem principal-no-fundo o modelo não escreve com a cor principal: nada a avisar.
  assert.deepEqual(ler({ ...cores, principal: "#FFEE00" }, [claro]), []);
  const [principal, ...resto] = ler({ ...cores, principal: "#FFEE00" }, [claro, faixa]);
  assert.equal(resto.length, 0);
  assert.equal(principal.campo, "principal");
  assert.match(principal.cor, /^#[0-9A-F]{6}$/);
  assert.notEqual(principal.cor, "#FFEE00");
  assert.match(principal.motivo, /^No modelo Faixa, /);

  // Só o fundo escolhido: o texto de cada modelo é o do CSS dele, não preto.
  const fundoPreto = ler({ ...cores, fundo: "#000000" }, [claro, escuro]).filter((a) => a.campo === "texto");
  assert.deepEqual(fundoPreto.map((a) => a.motivo), ["No modelo Claro, o texto aparece nesta cor, para dar para ler sobre o fundo."]);
  assert.ok(variaveisDaMarca(lerMarca({ cores: { fundo: "#000000" } }), CSS_CLARO).includes(`--marca-texto:${fundoPreto[0].cor}`));

  const iguais = ler({ ...cores, texto: "#EEEEEE" }, [claro, { nome: "Outro", css: CSS_CLARO }]);
  assert.equal(iguais.length, 1);
  assert.match(iguais[0].motivo, /^Nos modelos Claro e Outro, /);
});

test("sugestões só para o que está vazio, e só o que é válido", () => {
  const base = documentoPadrao({ nome: "Loja Exemplo", campanhaId: null });
  const item = { sub: "", titulo: "x", icone: "link" as const, ativo: true };
  const bio: DocumentoBio = {
    ...base,
    perfil: { ...base.perfil, instagram: "loja.exemplo", logoClara: { id: "clara1", foco: null } },
    confere: { ...base.confere, cnpj: "00000000000191" },
    rastreio: { metaPixelId: "123456", ga4Id: "" },
    links: [
      { ...item, id: "a", tipo: "whatsapp", ativo: false, destaque: false, numero: "5511900000002", mensagem: "" },
      { ...item, id: "b", tipo: "whatsapp", destaque: false, numero: "5511900000001", mensagem: "" },
      { ...item, id: "c", tipo: "endereco", endereco: "Rua Exemplo, 1", horario: "", foto: null },
    ],
  };
  assert.deepEqual(sugestoesDaLoja(vazio(), { nomeDaOrganizacao: "Outra", bio }), {
    nome: "Loja Exemplo", logo: "clara1", cnpj: "00.000.000/0001-91", endereco: "Rua Exemplo, 1",
    whatsapp: "11900000001", instagram: "loja.exemplo", pixel: "123456",
  });
  assert.deepEqual(sugestoesDaLoja(com({ nome: "Já tem" }), { nomeDaOrganizacao: "Outra", bio: null }), {});
  assert.deepEqual(sugestoesDaLoja(vazio(), { nomeDaOrganizacao: "Outra", bio: null }), { nome: "Outra" });
});

for (const campo of ["logoClaro", "icone"] as const) {
  test(`${campo}: grava, remove com vazio e fica como está quando o formulário não o manda`, () => {
    const atual = { marca: lerMarca({ logo: "abc_1", [campo]: "gravado_1" }), rastreio: { pixel: null, ga4: null } };
    const form = formDaLoja(atual.marca, atual.rastreio);
    assert.equal(form[campo], "gravado_1");
    const grava = (f: FormDaLoja) => paraGravar(f, atual).marca[campo];
    assert.equal(grava({ ...form, [campo]: "novo_2" }), "novo_2");
    assert.equal(grava({ ...form, [campo]: null }), null);
    assert.equal(grava({ ...form, [campo]: "" }), null);
    // Aba aberta antes da publicação: o formulário não tem a chave.
    const antigo = { ...form };
    delete antigo[campo];
    assert.equal(grava(antigo), "gravado_1");
    assert.equal(lerMarca({ [campo]: "../x" })[campo], null);
    const errado = paraGravar({ ...form, [campo]: "../x" }, atual);
    assert.deepEqual(errado.naoSalvos, [campo]);
    assert.equal(errado.marca[campo], "gravado_1");
  });
}

test("retirada na loja: grava, limpa, avisa o que falta e fica como está quando o formulário não a manda", () => {
  const gravada = { nome: "Retirar na loja", prazo: "Pronto em 1 dia útil" };
  const atual = { marca: lerMarca({ retirada: gravada }), rastreio: { pixel: null, ga4: null } };
  const form = formDaLoja(atual.marca, atual.rastreio);
  assert.deepEqual(form.retirada, gravada);
  assert.deepEqual(vazio().retirada, { nome: "", prazo: "" });
  const grava = (f: FormDaLoja) => paraGravar(f, atual).marca.retirada;
  assert.deepEqual(grava({ ...form, retirada: { nome: " Balcão ", prazo: "" } }), { nome: "Balcão", prazo: "" });
  assert.equal(grava({ ...form, retirada: { nome: "", prazo: " " } }), null);
  // Tela aberta antes de o campo existir.
  const { retirada, ...antigo } = form;
  assert.deepEqual(retirada, gravada);
  assert.deepEqual(grava(antigo), gravada);
  for (const [ruim, campo] of [
    [{ nome: "", prazo: "amanhã" }, "retirada.nome"],
    [{ nome: "n".repeat(61), prazo: "" }, "retirada.nome"],
    [{ nome: "Retirar", prazo: "p".repeat(61) }, "retirada.prazo"],
  ] as const) {
    const r = paraGravar({ ...form, retirada: ruim }, atual);
    assert.deepEqual(r.naoSalvos, [campo]);
    assert.deepEqual(r.marca.retirada, gravada);
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { enderecoPostal } from "./dados-da-busca";
import { lerMarca } from "./marca";

const separado = (endereco: string, complemento = "") => enderecoPostal(lerMarca({ endereco }), complemento) as Record<string, string> | null;
const partes = (endereco: string, complemento = "") => {
  const { "@type": tipo, ...resto } = separado(endereco, complemento)!;
  assert.equal(tipo, "PostalAddress");
  return resto;
};

test("endereço separado em rua, cidade, estado e CEP, do jeito que a pessoa escrever", () => {
  const casos: [string, string, Record<string, string>][] = [
    ["Galeria Modelo, Rua 10B, nº 60\nSetor Exemplo, Região do Centro, Goiânia (GO)", "CEP 74000-320",
      { streetAddress: "Galeria Modelo, Rua 10B, nº 60, Setor Exemplo, Região do Centro", addressLocality: "Goiânia", addressRegion: "GO", postalCode: "74000-320" }],
    ["Rua A, 10 - Centro - São Paulo - SP, 01000-000", "",
      { streetAddress: "Rua A, 10 - Centro", addressLocality: "São Paulo", addressRegion: "SP", postalCode: "01000-000" }],
    ["Rua A, 10, CEP: 01.000-000, São Paulo – SP", "",
      { streetAddress: "Rua A, 10", addressLocality: "São Paulo", addressRegion: "SP", postalCode: "01000-000" }],
    ["Avenida B, 200 · Centro · Não-Me-Toque/RS", "", { streetAddress: "Avenida B, 200 · Centro", addressLocality: "Não-Me-Toque", addressRegion: "RS" }],
    ["Rua C, 5\nMogi das Cruzes, SP.", "Estacionamento na porta", { streetAddress: "Rua C, 5", addressLocality: "Mogi das Cruzes", addressRegion: "SP" }],
    ["Rua D, 7, Santa Bárbara d'Oeste - SP", "cep 13450000", { streetAddress: "Rua D, 7", addressLocality: "Santa Bárbara d'Oeste", addressRegion: "SP", postalCode: "13450-000" }],
  ];
  for (const [endereco, complemento, esperado] of casos) assert.deepEqual(partes(endereco, complemento), { ...esperado, addressCountry: "BR" }, endereco);
});

test("sem cidade e estado no fim, o endereço vai inteiro na rua, como a loja escreveu", () => {
  for (const [endereco, inteiro] of [
    ["Rua de Exemplo, 1\nBairro Modelo", "Rua de Exemplo, 1, Bairro Modelo"],
    ["Rua E, 9, Fortaleza", "Rua E, 9, Fortaleza"],
    ["Rua F, 10, Edifício TO", "Rua F, 10, Edifício TO"],
    ["Rua G, 11, Lisboa (PT)", "Rua G, 11, Lisboa (PT)"],
    ["São Paulo - SP", "São Paulo - SP"],
    ["Rua H, 12, 01000-000", "Rua H, 12, 01000-000"],
  ] as const) assert.deepEqual(partes(endereco, "CEP 74000-320"), { streetAddress: inteiro }, endereco);
});

test("loja sem endereço não anuncia endereço", () => {
  assert.equal(separado("", "CEP 74000-320"), null);
  assert.equal(separado(" \n "), null);
});

test("telefone ou CNPJ depois do endereço não passa por CEP", () => {
  for (const complemento of ["(11) 90000-0001", "11 900000001", "CNPJ 00.000.000/0001-91", "Sala 740003201"]) {
    assert.equal(partes("Rua A, 10, São Paulo - SP", complemento).postalCode, undefined, complemento);
  }
});

test("os 27 estados", () => {
  const ufs = "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");
  assert.equal(ufs.length, 27);
  for (const uf of ufs) for (const fim of [` (${uf})`, ` - ${uf}`, `/${uf}`]) {
    assert.deepEqual(partes(`Rua A, 10, Cidade Exemplo${fim}`), { streetAddress: "Rua A, 10", addressLocality: "Cidade Exemplo", addressRegion: uf, addressCountry: "BR" });
  }
});

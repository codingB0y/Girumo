import assert from "node:assert/strict";
import { test } from "node:test";

import { nomeDoServico } from "./nome-do-servico";

test("serviço do Melhor Envio já visto: a transportadora e o serviço", () => {
  const casos = {
    ME_PAC_1: "Correios PAC",
    ME_SEDEX_2: "Correios SEDEX",
    ME_PACKAGE_3: "Jadlog .Package",
    ME_COM_4: "Jadlog .Com",
    "ME_ÉFÁCIL_12": "LATAM Cargo éFácil",
    ME_EXPRESSO_15: "Azul Cargo Expresso",
    "ME_E-COMMERCE_16": "Azul Cargo e-commerce",
    ME_EXPRESS_31: "Loggi Express",
    // O mesmo nome em duas transportadoras: quem separa é o número.
    ME_STANDARD_33: "J&T Express Standard",
    ME_STANDARD_35: "Total Express Standard",
  };
  for (const [codigo, nome] of Object.entries(casos)) assert.equal(nomeDoServico(codigo), nome);
});

test("o acento separado da letra é o mesmo código", () => {
  assert.equal(nomeDoServico("ME_ÉFÁCIL_12".normalize("NFD")), "LATAM Cargo éFácil");
});

test("código que ainda não vimos: sem prefixo nem número, sem gritar", () => {
  const casos = {
    "ME_MINI ENVIOS_17": "Mini Envios",
    "ME_RODOVIÁRIO_22": "Rodoviário",
    "ME_E-COMMERCE_99": "E-commerce",
    ME_PACKAGE_CENTRALIZADO_27: "Package Centralizado",
    // O exemplo da documentação da Yampi, de loja com contrato próprio.
    CORREIOS_PAC: "Correios PAC",
    CORREIOS_SEDEX: "Correios SEDEX",
  };
  for (const [codigo, nome] of Object.entries(casos)) assert.equal(nomeDoServico(codigo), nome);
});

test("nome que a loja escreveu sai como veio", () => {
  for (const nome of ["PAC", "RETIRADA NA LOJA", "Entrega econômica", "Correios · SEDEX", "Motoboy_centro", "J&T", ""]) {
    assert.equal(nomeDoServico(nome), nome);
  }
});

test("código sem nome dentro não vira vazio", () => {
  for (const codigo of ["ME__35", "___", "ME_"]) assert.equal(nomeDoServico(codigo), codigo);
});

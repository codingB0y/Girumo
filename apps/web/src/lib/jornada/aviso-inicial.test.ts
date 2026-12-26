import assert from "node:assert/strict";
import { test } from "node:test";

import { TEXTO_PADRAO } from "./aviso";
import { avisoDeLojaNova, politicaDaMarca } from "./aviso-inicial";

const noSite = (caminho: string) => `https://loja-exemplo.com.br${caminho}`;

test("a loja nova nasce com o aviso ligado, o texto gravado e o resto como o padrão do banco", () => {
  assert.deepEqual(avisoDeLojaNova(null), {
    modo: "aviso", versao: 1, texto: TEXTO_PADRAO, link: null, sem_visita: true, declarado_em: null, declarado_por: null,
  });
  assert.equal(avisoDeLojaNova("https://loja-exemplo.com.br/privacidade").link, "https://loja-exemplo.com.br/privacidade");
});

test("o link vem da política com 'privacidade' no nome; endereço da loja vira o do site; só https", () => {
  const de = (politicas: { nome: string; url: string }[]) => politicaDaMarca({ politicas }, noSite);
  assert.equal(de([{ nome: "Trocas", url: "/trocas" }, { nome: "Política de Privacidade", url: "/privacidade" }]), "https://loja-exemplo.com.br/privacidade");
  assert.equal(de([{ nome: "privacidade", url: "https://outra.com.br/p" }]), "https://outra.com.br/p");
  assert.equal(de([{ nome: "Privacidade", url: "http://loja-exemplo.com.br/p" }]), null);
  assert.equal(de([{ nome: "Trocas", url: "/trocas" }]), null);
  assert.equal(politicaDaMarca(undefined, noSite), null);
  assert.equal(politicaDaMarca({ politicas: [{ nome: "Privacidade", url: "/privacidade" }] }, () => "http://localhost:3000/s/loja/privacidade"), null);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { MODELOS_PRONTOS } from "../registro";
import type { Modelo } from "../tipos";
import { modeloPronto } from "../registro";
import { camposDoTeste, lerVariacoes } from "./campos";

const modelo = {
  id: "grupo-vip",
  partes: [
    {
      id: "chamada", nome: "Chamada",
      campos: [
        { id: "titulo", nome: "Título", tipo: "texto", max: 20 },
        { id: "titulo_destaque", nome: "Destaque do título", tipo: "texto", max: 80, promessa: true },
        { id: "titulo_longo", nome: "Título longo", tipo: "texto", max: 80, linhas: 2 },
        { id: "botao", nome: "Texto do botão", tipo: "texto", max: 30 },
        { id: "fecho_zap", nome: "Segundo botão do WhatsApp", tipo: "texto", max: 40 },
        { id: "fecho_zap_mensagem", nome: "Segundo botão: mensagem pronta", tipo: "texto", max: 200 },
        { id: "botao_link", nome: "Botão", tipo: "link" },
        { id: "loja_endereco", nome: "Endereço", tipo: "texto", max: 100 },
        { id: "cartoes", nome: "Cartões", tipo: "lista", min: 0, max: 3, item: [{ id: "titulo", nome: "Título", tipo: "texto", max: 9 }] },
      ],
    },
    { id: "loja", nome: "Loja", podeEsconder: true, campos: [{ id: "loja_titulo", nome: "Título", tipo: "texto", max: 60 }] },
  ],
} as unknown as Modelo;

const ids = (m: Modelo, escondidas: string[] = []): string[] => {
  const r = camposDoTeste(m, escondidas);
  return r.ok ? r.campos.map((c) => c.campo) : [];
};

test("só título e texto de botão, de uma linha, sem promessa, mensagem ou lista", () => {
  assert.deepEqual(ids(modelo), ["titulo", "botao", "fecho_zap", "loja_titulo"]);
});

test("parte escondida não entra", () => {
  assert.deepEqual(ids(modelo, ["loja"]), ["titulo", "botao", "fecho_zap"]);
});

test("cada campo diz a parte e o teto", () => {
  const r = camposDoTeste(modelo, []);
  assert.ok(r.ok);
  assert.deepEqual(r.campos[0], { campo: "titulo", nome: "Título", parte: "chamada", nomeDaParte: "Chamada", max: 20 });
});

test("modelo com páginas de baixo não tem teste, com o motivo", () => {
  const r = camposDoTeste({ ...modelo, filhos: "categoria" }, []);
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.motivo.length > 10);
});

test("nenhum campo de promessa, endereço, preço ou mensagem nos modelos de verdade", () => {
  for (const { modelo: m } of Object.values(MODELOS_PRONTOS)) {
    const r = camposDoTeste(m, []);
    if (!r.ok) continue;
    for (const c of r.campos) {
      assert.doesNotMatch(c.campo, /mensagem|endereco|preco/, `${m.id}.${c.campo}`);
      const campo = m.partes.flatMap((p) => p.campos).find((x) => x.id === c.campo);
      assert.ok(campo?.tipo === "texto" && !campo.promessa && !campo.linhas, `${m.id}.${c.campo}`);
    }
  }
});

test("variações: a publicada primeiro, aparadas", () => {
  assert.deepEqual(lerVariacoes("Entrar", [" Quero entrar ", "Ver grupo"], 30), {
    ok: true, opcoes: ["Entrar", "Quero entrar", "Ver grupo"],
  });
});

test("variações recusadas: nenhuma, três, vazia, duas linhas, grande, repetida, não texto", () => {
  for (const ruim of [[], ["a", "b", "c"], ["  "], ["a\nb"], ["a\u2028b"], ["x".repeat(31)], ["Entrar"], ["a", " a "], [1], "a", null]) {
    const r = lerVariacoes("Entrar", ruim, 30);
    assert.equal(r.ok, false, JSON.stringify(ruim));
  }
  assert.equal(lerVariacoes("", ["a"], 30).ok, false);
  assert.equal(lerVariacoes("   ", ["a"], 30).ok, false);
});

test("no quiz, só o que vem antes do contato: depois dele a conversão já aconteceu", () => {
  const quiz = modeloPronto("quiz")!.modelo;
  const r = camposDoTeste(quiz, []);
  assert.ok(r.ok);
  assert.deepEqual([...new Set(r.campos.map((c) => c.parte))].sort(), ["abertura", "captura"]);
});

/** O exemplo de todo modelo é publicável: trocadas as fotos e confirmadas as promessas, nada mais falta. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { lerMarca } from "./marca";
import { faltaParaPublicar } from "./publicar";
import { MODELOS_PRONTOS } from "./registro";
import type { Campo, Conteudo, ItemDeLista, Modelo, ValorDeCampo } from "./tipos";

const MARCA = lerMarca({
  nome: "Loja Exemplo", whatsapp: "11999990000", logo: "logo_1", cnpj: "11222333000181", endereco: "Rua Inventada, 10",
});

/** O que só a loja tem e o exemplo deixa em branco, pelo tipo do campo. */
const DO_TIPO: Partial<Record<Campo["tipo"], ValorDeCampo>> = {
  campanha: "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d",
  chat: "gw_0123456789abcdef",
  produtos: ["101"],
  video: "https://youtu.be/dQw4w9WgXcQ",
};

/** Dados da loja que o texto do exemplo cita por marca (`{razao}`, `{contato}`). */
const DA_LOJA: Readonly<Record<string, Conteudo>> = {
  texto: { razao_social: "Loja Exemplo LTDA", contato: "contato@exemplo.com.br" },
};

function preencher(campos: readonly Campo[], c: Conteudo | ItemDeLista): Conteudo {
  const novo: Conteudo = { ...c };
  for (const campo of campos) {
    const v = novo[campo.id];
    if (campo.tipo === "lista") {
      if (Array.isArray(v)) novo[campo.id] = (v as ItemDeLista[]).map((i) => preencher(campo.item, i));
    } else if (!campo.opcional && (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length))) {
      const dado = DO_TIPO[campo.tipo];
      if (dado !== undefined) novo[campo.id] = dado;
    }
  }
  return novo;
}

/** O exemplo com as coisas da loja: as fotos dela no lugar das de exemplo, e a campanha, o chat e as páginas citados. */
function daLoja(id: string, modelo: Modelo) {
  const campanhas = new Set<string>();
  const chats = new Set<string>();
  const caminhos = new Set<string>();
  const cheio = preencher(modelo.partes.flatMap((p) => p.campos), { ...modelo.exemplo, ...DA_LOJA[id] });
  const conteudo = JSON.parse(JSON.stringify(cheio), (chave, v) => {
    if (chave === "chat" && typeof v === "string" && v) chats.add(v);
    if (chave === "campanha" && typeof v === "string" && v) campanhas.add(v);
    if (typeof v !== "object" || v === null) return v;
    // A loja descreve a foto que envia.
    if ("exemplo" in v) return { midia: "foto_1", alt: v.alt || "Foto da loja" };
    if (v.tipo === "pagina") caminhos.add(v.caminho);
    return v;
  }) as Conteudo;
  return { conteudo, grupos: Object.fromEntries([...campanhas].map((c) => [c, "vip"])), chats: [...chats], caminhos: [...caminhos] };
}

for (const [id, { modelo }] of Object.entries(MODELOS_PRONTOS)) {
  test(`${id}: o exemplo, com fotos da loja e promessas confirmadas, não tem nada faltando`, () => {
    const entrada = { modelo, marca: MARCA, escondidas: [], ...daLoja(id, modelo) };
    const confirmadas = faltaParaPublicar({ ...entrada, confirmadas: [] }).flatMap((f) => (f.confirmar ? [f.confirmar] : []));
    assert.deepEqual(faltaParaPublicar({ ...entrada, confirmadas }), []);
  });
}

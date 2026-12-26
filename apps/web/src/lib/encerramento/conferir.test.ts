import assert from "node:assert/strict";
import { test } from "node:test";

import type { ExclusaoRegistrada } from "@/lib/stores/encerramentos";
import type { ConteudoDaLoja } from "@/lib/stores/exclusao-de-loja";

import { conferirExclusoes, type DEPS } from "./conferir";

const AGORA = new Date("2026-12-25T12:37:00.000Z");
const exclusao = (loja: string): ExclusaoRegistrada => ({
  id: `registro-${loja}`, loja, automatica: false, comecou: AGORA, terminou: AGORA, linhas: {}, arquivos: 0, bytes: 0, logins: 0, acessos: 0,
});

function bancada({ terminadas = [] as string[], paradas = {} as Record<string, string | null>, sobra = {} as Record<string, Partial<ConteudoDaLoja>> } = {}) {
  const reabertas: string[] = [];
  const contadas: string[][] = [];
  const deps: typeof DEPS = {
    terminadas: async () => terminadas.map(exclusao),
    paradas: async () => Object.entries(paradas).map(([loja, nome]) => ({ ...exclusao(loja), nome })),
    conteudo: async (ids) => {
      contadas.push(ids);
      return new Map(ids.map((id) => [id, { linhas: {}, arquivos: 0, bytes: 0, logins: 0, ...sobra[id] }]));
    },
    reabrir: async (id) => void reabertas.push(id),
  };
  return { reabertas, contadas, conferir: () => conferirExclusoes(deps) };
}

test("nenhuma loja apagada ainda: não conta nada", async () => {
  const b = bancada();
  await b.conferir();
  assert.deepEqual([b.contadas, b.reabertas], [[], []]);
});

test("dado que chegou depois de a loja sair reabre a exclusão dela, e só a dela; o que fica por lei não conta", async () => {
  const b = bancada({
    terminadas: ["limpa", "com-linha", "com-arquivo", "com-o-que-fica", "restaurada"],
    sobra: {
      limpa: { linhas: { leads: 0 } }, "com-linha": { linhas: { group_participants: 2 } }, "com-arquivo": { arquivos: 1 },
      "com-o-que-fica": { linhas: { access_records: 5, store_deletions: 1 } },
      // Voltou de um backup, à mão. Reabrir impediria a loja de voltar ao ar.
      restaurada: { linhas: { organizations: 1, leads: 30 }, arquivos: 2 },
    },
  });
  await b.conferir();
  assert.deepEqual(b.reabertas, ["registro-com-linha", "registro-com-arquivo"]);
});

test("a que já está aberta não é contada nem reaberta de novo", async () => {
  const b = bancada({ terminadas: ["parou"], paradas: { parou: "Loja Exemplo" } });
  await b.conferir();
  assert.deepEqual([b.contadas, b.reabertas], [[], []]);
});

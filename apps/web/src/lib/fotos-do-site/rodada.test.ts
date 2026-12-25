import assert from "node:assert/strict";
import { test } from "node:test";

import type { FotoDaFila } from "@/lib/stores/site-photo-imports";

import { trazerFotos, type DepsDaRodada } from "./rodada";

const AGORA = Date.parse("2026-12-25T12:00:00Z");
const em = (min: number) => new Date(AGORA + min * 60_000).toISOString();

let n = 0;
const linha = (troca: Partial<FotoDaFila> = {}): FotoDaFila => {
  n++;
  return { id: `id-${n}`, tenant_id: "loja-a", url: `https://loja-exemplo.com.br/${n}.jpg`, kind: "lp-media", file_id: `arq-${n}`, ext: "jpg", tries: 1, ...troca };
};

type Fechada = [string, Record<string, unknown>];
/** Uma fila de mentira: cada chamada de `pegarLote` entrega o próximo lote. */
function montar(lotes: FotoDaFila[][], troca: Partial<DepsDaRodada> = {}) {
  const fechadas: Fechada[] = [];
  const buscadas: string[] = [];
  const pedidos: number[] = [];
  const guardadas: string[] = [];
  const deps: DepsDaRodada = {
    agora: () => AGORA,
    pegarLote: async (limite) => {
      pedidos.push(limite);
      return lotes.shift() ?? [];
    },
    dominios: async (t) => (t === "loja-a" ? ["links.loja-exemplo.com.br"] : ["links.outra-exemplo.com.br"]),
    buscar: async (url) => {
      buscadas.push(url.href);
      return { ok: true, bytes: Buffer.from("x") };
    },
    conferir: async () => ({ ok: true, mime: "image/jpeg" }),
    jaGuardada: async () => "nao",
    guardar: async (f) => {
      guardadas.push(f.fileId);
      return "guardada";
    },
    limite: async () => {},
    fechar: async (l, patch) => {
      fechadas.push([l.id, patch]);
    },
    ...troca,
  };
  return { deps, fechadas, buscadas, pedidos, guardadas };
}
const rodar = async (linhas: FotoDaFila[], troca: Partial<DepsDaRodada> = {}) => {
  const m = montar([linhas], troca);
  return { ...m, resumo: await trazerFotos(m.deps) };
};
const resumo = (r: Partial<Record<"prontas" | "recusadas" | "adiadas" | "erros", number>>) => ({ prontas: 0, recusadas: 0, adiadas: 0, erros: 0, ...r });

test("fila vazia: uma leitura e fim", async () => {
  const m = montar([]);
  assert.deepEqual(await trazerFotos(m.deps), resumo({}));
  assert.deepEqual(m.pedidos, [8]);
});

test("foto boa fica pronta, com o teto do upload comum, e a fila é lida até esvaziar", async () => {
  const tetos: number[] = [];
  const m = montar([[linha()], [linha({ kind: "lp-logo", ext: "png" })]], {
    buscar: async (_u, o) => {
      tetos.push(o.tetoBytes);
      return { ok: true, bytes: Buffer.from("x") };
    },
  });
  assert.deepEqual(await trazerFotos(m.deps), resumo({ prontas: 2 }));
  assert.deepEqual(tetos, [10_000_000, 5_000_000]);
  assert.deepEqual(m.pedidos, [8, 8, 8]);
  assert.deepEqual(m.fechadas[0][1], { status: "pronta", done_at: em(0), error: null });
});

test("já guardada: pronta sem buscar; id ocupado por outro uso: recusada", async () => {
  const ja = await rodar([linha()], { jaGuardada: async () => "ja_estava" });
  assert.deepEqual([ja.resumo, ja.buscadas], [resumo({ prontas: 1 }), []]);
  const outro = await rodar([linha()], { jaGuardada: async () => "id_em_uso" });
  assert.deepEqual([outro.resumo, outro.buscadas, outro.fechadas[0][1].error], [resumo({ recusadas: 1 }), [], "id_em_uso"]);
  const corrida = await rodar([linha()], { guardar: async () => "id_em_uso" });
  assert.equal(corrida.fechadas[0][1].error, "id_em_uso");
});

test("o domínio de uma loja não serve a outra, e endereço ruim nem é buscado", async () => {
  const m = await rodar([linha({ tenant_id: "loja-b" }), linha({ url: "https://loja-exemplo.com.br:8443/a.jpg" })]);
  assert.deepEqual(m.resumo, resumo({ recusadas: 2 }));
  assert.deepEqual(m.fechadas.map(([, p]) => p.error).sort(), ["endereco", "host_de_fora"]);
  assert.deepEqual(m.buscadas, []);
});

test("os domínios são lidos uma vez por loja em cada lote", async () => {
  const lidas: string[] = [];
  const dominios = async (t: string) => {
    lidas.push(t);
    return ["links.loja-exemplo.com.br"];
  };
  const m = montar([[linha(), linha(), linha({ tenant_id: "loja-b" })], [linha()]], { dominios });
  await trazerFotos(m.deps);
  assert.deepEqual(lidas, ["loja-a", "loja-b", "loja-a"]);
});

test("falha que passa: fica na fila e espera 5, 15, 60 e 240 minutos; na quinta é recusada", async () => {
  const buscar = async () => ({ ok: false as const, erro: "demora", repetir: true });
  const m = await rodar([1, 2, 3, 4, 5].map((tries) => linha({ tries })), { buscar });
  assert.deepEqual(m.resumo, resumo({ adiadas: 4, recusadas: 1 }));
  const porTentativa = m.fechadas.sort(([a], [b]) => Number(a.slice(3)) - Number(b.slice(3))).map(([, p]) => p);
  assert.deepEqual(porTentativa, [
    ...[5, 15, 60, 240].map((min) => ({ error: "demora", next_try_at: em(min) })),
    { status: "recusada", error: "demora", done_at: em(0) },
  ]);
});

test("falha definitiva da busca e da conferência: recusada na primeira", async () => {
  const busca = await rodar([linha()], { buscar: async () => ({ ok: false, erro: "http_404", repetir: false }) });
  assert.deepEqual([busca.resumo, busca.fechadas[0][1].error], [resumo({ recusadas: 1 }), "http_404"]);
  const foto = await rodar([linha()], { conferir: async () => ({ ok: false, erro: "formato" }) });
  assert.deepEqual([foto.resumo, foto.fechadas[0][1].error, foto.guardadas], [resumo({ recusadas: 1 }), "formato", []]);
});

test("plano cheio recusa; outra falha do teto ou da gravação tenta de novo", async () => {
  const cheio = await rodar([linha()], { limite: async () => Promise.reject(new Response(null, { status: 402 })) });
  assert.deepEqual([cheio.resumo, cheio.fechadas[0][1].error, cheio.guardadas], [resumo({ recusadas: 1 }), "limite_do_plano", []]);
  for (const troca of [
    { limite: async () => Promise.reject(new Response(null, { status: 500 })) },
    { guardar: async () => Promise.reject(new Error("storage")) },
  ]) {
    const m = await rodar([linha()], troca);
    assert.deepEqual([m.resumo, m.fechadas[0][1].error], [resumo({ adiadas: 1 }), "gravar"]);
  }
});

test("teto e gravação são de um em um; as buscas, no máximo quatro", async () => {
  let buscando = 0, gravando = 0, picoBusca = 0, picoGrava = 0;
  const esperar = () => new Promise((ok) => setTimeout(ok, 5));
  const m = await rodar(Array.from({ length: 8 }, () => linha()), {
    buscar: async () => {
      picoBusca = Math.max(picoBusca, ++buscando);
      await esperar();
      buscando--;
      return { ok: true, bytes: Buffer.from("x") };
    },
    limite: async () => {
      picoGrava = Math.max(picoGrava, ++gravando);
      await esperar();
    },
    guardar: async () => {
      await esperar();
      gravando--;
      return "guardada";
    },
  });
  assert.deepEqual([m.resumo.prontas, picoBusca, picoGrava], [8, 4, 1]);
});

test("uma linha que estoura não para as outras; fechar que falha conta como erro", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  let vez = 0;
  const m = await rodar([linha(), linha(), linha()], {
    jaGuardada: async () => {
      if (++vez === 1) throw new Error("https://loja-exemplo.com.br/segredo");
      return "nao";
    },
  });
  assert.deepEqual(m.resumo, resumo({ prontas: 2, adiadas: 1 }));
  assert.equal(m.fechadas.find(([, p]) => p.error)?.[1].error, "interno");
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /segredo|loja-a/);
  const fechar = await rodar([linha(), linha()], {
    fechar: async (l) => {
      if (l.id === `id-${n}`) throw new Error("banco");
    },
  });
  assert.deepEqual(fechar.resumo, resumo({ prontas: 1, erros: 1 }));
});

test("passados 120 s: nada começa, o que foi reservado é devolvido e não há lote novo", async () => {
  let relogio = AGORA;
  const linhas = Array.from({ length: 6 }, () => linha({ tries: 2 }));
  const m = montar([linhas, [linha()]], {
    agora: () => relogio,
    buscar: async () => {
      await new Promise((ok) => setTimeout(ok, 5));
      relogio = AGORA + 120_000;
      return { ok: true, bytes: Buffer.from("x") };
    },
  });
  assert.deepEqual(await trazerFotos(m.deps), resumo({ prontas: 4, adiadas: 2 }));
  assert.deepEqual(m.pedidos, [8]);
  assert.deepEqual(m.fechadas.filter(([, p]) => p.tries !== undefined).map(([, p]) => p), Array(2).fill({ tries: 1, next_try_at: em(2) }));
});

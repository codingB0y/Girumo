import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { ZernioError } from "@/lib/ig/transport/types";
import type { NumeroLigado } from "@/lib/stores/jornada-whatsapp";

import { garantirEnderecoDeAviso, nomeDoAviso } from "./acertar";
import { desligarWhatsapp } from "./desligar";
import { conferirWhatsapps, type DepsDaConferencia } from "./tarefa";
import { EVENTOS_DO_AVISO, type EnderecoDeAviso, type SaudeDaConta } from "./zernio";

const AGORA = new Date("2026-12-24T12:00:00Z");
const URL_DO_AVISO = "https://app.test/api/whatsapp/aviso";
const SEGREDO = "a".repeat(64);
mock.method(console, "error", () => {});
mock.method(console, "warn", () => {});

const numero = (extra: Partial<NumeroLigado> = {}): NumeroLigado => ({
  tenantId: "loja-1", id: "n1", chave: "1100000009", perfil: "p1", conta: "c1", situacao: "ativa", situacaoEm: "2026-12-20T12:00:00Z",
  ligadoEm: "2026-12-20T12:00:00Z", ultimoSinal: null, motivo: null, historicoApagadoEm: null, ...extra,
});
const endereco = (extra: Partial<EnderecoDeAviso> = {}): EnderecoDeAviso => ({
  id: "w1", nome: nomeDoAviso(SEGREDO), url: URL_DO_AVISO, ativo: true, eventos: [...EVENTOS_DO_AVISO], perfis: ["p1"], ...extra,
});
const SAUDAVEL: SaudeDaConta = { conexao: "ligada", semAviso: false, outroProvedor: false, historicoVeio: false };

type Mundo = { numeros: NumeroLigado[]; contas: { id: string; sadia: boolean; chave: string | null }[]; saude: SaudeDaConta; liberada: boolean; enderecos: EnderecoDeAviso[]; agoraNoBanco: Partial<NumeroLigado> };

async function rodar(m: Partial<Mundo>) {
  const mundo: Mundo = { numeros: [numero()], contas: [{ id: "c1", sadia: true, chave: "1100000009" }], saude: SAUDAVEL, liberada: true, enderecos: [endereco()], agoraNoBanco: {}, ...m };
  const feito: unknown[][] = [];
  const anotar = (nome: string, volta: unknown = undefined) => async (...a: unknown[]) => {
    feito.push([nome, ...a]);
    return volta as never;
  };
  const deps: DepsDaConferencia = {
    cliente: () => ({
      contas: async () => mundo.contas, saude: async () => mundo.saude, enderecosDeAviso: async () => mundo.enderecos,
      apagarConta: anotar("apagarConta"), apagarHistorico: anotar("apagarHistorico"), desligar: anotar("desligarPerfil"), perfilExiste: async () => true,
      criarEnderecoDeAviso: anotar("criarEndereco"), acertarEnderecoDeAviso: anotar("acertarEndereco"),
    }),
    numeros: async () => mundo.numeros,
    chaves: async () => ({ jornada: true, whatsapp: mundo.liberada }),
    desligar: anotar("desligar", true), numero: async () => ({ ...mundo.numeros[0], ...mundo.agoraNoBanco }), cancelar: anotar("cancelar"), apagarCancelada: anotar("apagarCancelada"), queda: anotar("queda", true), volta: anotar("volta", true),
    historicoApagado: anotar("historicoApagado"),
    url: () => URL_DO_AVISO, segredo: () => SEGREDO, agora: () => AGORA,
  };
  return { resumo: await conferirWhatsapps(() => false, deps), feito };
}

test("tudo no lugar: confere e não mexe em nada", async () => {
  const { resumo, feito } = await rodar({});
  assert.deepEqual([resumo, feito], [{ lojas: 1, feitas: { whatsapp: 1 }, limpos: null, erros: 0 }, []]);
});

test("nenhum número: nada além da leitura da lista", async () => {
  const { resumo, feito } = await rodar({ numeros: [] });
  assert.deepEqual([resumo.lojas, feito], [0, []]);
});

test("caiu: cada motivo com o seu nome, na hora de antes da pergunta", async () => {
  const casos: [Partial<Mundo>, string][] = [
    [{ contas: [] }, "removida"],
    [{ contas: [{ id: "c1", sadia: false, chave: null }] }, "desconectou"],
    [{ saude: { ...SAUDAVEL, conexao: "desligada" } }, "app_desconectado"],
    [{ saude: { ...SAUDAVEL, outroProvedor: true } }, "outro_provedor"],
    [{ saude: { ...SAUDAVEL, semAviso: true } }, "sem_aviso"],
  ];
  for (const [m, motivo] of casos) assert.deepEqual((await rodar(m)).feito, [["queda", "loja-1", "n1", motivo, AGORA]], motivo);
});

test("a Meta não respondeu: não derruba quem está de pé nem levanta quem caiu", async () => {
  const saude = { ...SAUDAVEL, conexao: null };
  assert.deepEqual((await rodar({ saude })).feito, []);
  assert.deepEqual((await rodar({ saude, numeros: [numero({ situacao: "caiu" })] })).feito, []);
  assert.deepEqual((await rodar({ numeros: [numero({ situacao: "caiu" })] })).feito, [["volta", "loja-1", "n1", AGORA]]);
});

test("histórico que veio é apagado uma vez por conexão", async () => {
  const saude = { ...SAUDAVEL, historicoVeio: true };
  assert.deepEqual((await rodar({ saude })).feito.map((f) => f.slice(0, 2)), [["apagarHistorico", "c1"], ["historicoApagado", "loja-1"]]);
  assert.deepEqual((await rodar({ saude, numeros: [numero({ historicoApagadoEm: "2026-12-21T00:00:00Z" })] })).feito, []);
});

test("pendente: o cron não liga ninguém; passou a hora da página, cancela e limpa a Zernio", async () => {
  const pendente = (situacaoEm: string) => [numero({ situacao: "pendente", conta: null, situacaoEm })];
  assert.deepEqual((await rodar({ numeros: pendente("2026-12-24T11:00:00Z") })).feito, []);
  assert.deepEqual((await rodar({ numeros: pendente("2026-12-24T09:00:00Z") })).feito, [["cancelar", "loja-1", "n1"], ["desligarPerfil", "p1"]]);
  // A loja tentou de novo depois de a rodada ler a lista.
  assert.deepEqual((await rodar({ numeros: pendente("2026-12-24T09:00:00Z"), agoraNoBanco: { situacaoEm: "2026-12-24T11:59:00Z" } })).feito, []);
});

test("cancelada: repete o desligar por um dia, com ou sem liberação, e só depois solta a linha", async () => {
  const cancelada = (situacaoEm: string) => [numero({ situacao: "cancelada", conta: null, situacaoEm })];
  for (const liberada of [true, false]) {
    const nova = await rodar({ liberada, numeros: cancelada("2026-12-24T09:00:00Z") });
    assert.deepEqual([nova.feito, nova.resumo.erros], [[["desligarPerfil", "p1"]], 0]);
  }
  const velha = "2026-12-23T09:00:00Z";
  assert.deepEqual((await rodar({ numeros: cancelada(velha) })).feito, [["desligarPerfil", "p1"], ["apagarCancelada", "loja-1", "n1", velha]]);
  // Conectou de novo no meio da rodada: o perfil é o mesmo, e a conta nova não pode cair.
  assert.deepEqual((await rodar({ numeros: cancelada(velha), agoraNoBanco: { situacao: "pendente", situacaoEm: "2026-12-24T11:59:00Z" } })).feito, []);
});

test("loja sem a liberação: desliga, e mais nada", async () => {
  assert.deepEqual((await rodar({ liberada: false })).feito, [["desligar", "loja-1"]]);
});

test("endereço de aviso: cria, acerta o que saiu do lugar e guarda os perfis das outras lojas", async () => {
  assert.deepEqual((await rodar({ enderecos: [endereco({ url: "https://app.test/api/ig/webhook" })] })).feito.map((f) => f[0]), ["criarEndereco"]);
  const tortos: Partial<EnderecoDeAviso>[] = [{ ativo: false }, { perfis: ["p9"] }, { perfis: [] }, { eventos: ["message.received"] }, { nome: "Girumo WhatsApp 00000000" }];
  for (const torto of tortos) {
    const { feito } = await rodar({ enderecos: [endereco(torto)] });
    assert.deepEqual(feito.map((f) => f.slice(0, 2)), [["acertarEndereco", "w1"]], JSON.stringify(torto));
    const pedido = feito[0][2] as { perfis: string[]; segredo: string };
    assert.deepEqual(pedido.perfis, [...new Set([...(torto.perfis ?? ["p1"]), "p1"])]);
    assert.equal(pedido.segredo, SEGREDO);
  }
  assert.deepEqual((await rodar({ enderecos: [endereco({ perfis: ["p9", "p1"] })] })).feito, []);
});

test("perfil velho que não existe mais não trava o endereço", async () => {
  const pedidos: string[][] = [];
  // O morto pode estar na lista de lá ou na de hoje: a linha da loja dele continua na tabela.
  await garantirEnderecoDeAviso(["p1", "morto"], { url: URL_DO_AVISO, segredo: SEGREDO }, {
    enderecosDeAviso: async () => [endereco({ perfis: ["morto"] })],
    perfilExiste: async (q) => q !== "morto",
    criarEnderecoDeAviso: async () => {},
    acertarEnderecoDeAviso: async (_id, p) => {
      pedidos.push(p.perfis);
      if (p.perfis.includes("morto")) throw new ZernioError(404, "api_error", "profile_not_found", null, "x");
    },
  });
  assert.deepEqual(pedidos, [["morto", "p1"], ["p1"]]);
});

test("desligar a loja: para de contar antes da Zernio, e um número que falha não segura os outros", async () => {
  const feito: string[] = [];
  const deps = {
    numeros: async () => [numero(), numero({ id: "n2", perfil: "p2" })],
    cancelar: async (_t: string, id: string) => { feito.push(`cancelar ${id}`); },
    cliente: () => ({
      desligar: async (p: string) => {
        feito.push(`desligar ${p}`);
        if (p === "p1") throw new ZernioError(500, "x", "http_500", null, "x");
      },
    }),
  };
  assert.equal(await desligarWhatsapp("loja-1", deps), false);
  assert.deepEqual(feito, ["cancelar n1", "cancelar n2", "desligar p1", "desligar p2"]);
  assert.equal(await desligarWhatsapp("loja-1", { ...deps, cliente: () => null }), false);
  assert.equal(await desligarWhatsapp("loja-1", { ...deps, numeros: async () => [], cliente: () => null }), true);
});

import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { ZernioError } from "@/lib/ig/transport/types";
import type { NumeroLigado } from "@/lib/stores/jornada-whatsapp";

import { garantirEnderecoDeAviso } from "./acertar";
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
  id: "w1", url: URL_DO_AVISO, ativo: true, eventos: [...EVENTOS_DO_AVISO], perfis: ["p1"], segredo: null, ...extra,
});
const SAUDAVEL: SaudeDaConta = { conexao: "ligada", semAviso: false, outroProvedor: false, historicoVeio: false };

type Mundo = { numeros: NumeroLigado[]; contas: { id: string; sadia: boolean; chave: string | null }[]; saude: SaudeDaConta; liberada: boolean; enderecos: EnderecoDeAviso[]; ligar: boolean };

async function rodar(m: Partial<Mundo>) {
  const mundo: Mundo = { numeros: [numero()], contas: [{ id: "c1", sadia: true, chave: "1100000009" }], saude: SAUDAVEL, liberada: true, enderecos: [endereco()], ligar: true, ...m };
  const feito: unknown[][] = [];
  const anotar = (nome: string, volta: unknown = undefined) => async (...a: unknown[]) => {
    feito.push([nome, ...a]);
    return volta as never;
  };
  const deps: DepsDaConferencia = {
    cliente: () => ({
      contas: async () => mundo.contas, saude: async () => mundo.saude, enderecosDeAviso: async () => mundo.enderecos,
      apagarConta: anotar("apagarConta"), apagarHistorico: anotar("apagarHistorico"), desligar: anotar("desligarPerfil"),
      criarEnderecoDeAviso: anotar("criarEndereco"), acertarEnderecoDeAviso: anotar("acertarEndereco"),
    }),
    numeros: async () => mundo.numeros,
    chaves: async () => ({ jornada: true, whatsapp: mundo.liberada }),
    desligar: anotar("desligar", true), ligar: anotar("ligar", mundo.ligar), apagar: anotar("apagar"), queda: anotar("queda", true), volta: anotar("volta", true),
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

test("pendente: liga se a conta apareceu; sem conta, some depois de um dia", async () => {
  const pendente = (situacaoEm: string) => [numero({ situacao: "pendente", conta: null, situacaoEm })];
  assert.deepEqual((await rodar({ numeros: pendente("2026-12-24T11:00:00Z") })).feito, [["ligar", "loja-1", "n1", "c1"]]);
  assert.deepEqual((await rodar({ numeros: pendente("2026-12-24T11:00:00Z"), contas: [] })).feito, []);
  assert.deepEqual((await rodar({ numeros: pendente("2026-12-23T11:00:00Z"), contas: [] })).feito, [["apagar", "loja-1", "n1"]]);
  // Entrou outro número no perfil: sai de lá.
  assert.deepEqual((await rodar({ numeros: pendente("2026-12-24T11:00:00Z"), contas: [{ id: "c7", sadia: true, chave: "1100000007" }] })).feito, [["apagarConta", "c7"]]);
  // Já é de outra loja.
  assert.deepEqual((await rodar({ numeros: pendente("2026-12-24T11:00:00Z"), ligar: false })).feito.map((f) => f[0]), ["ligar", "apagarConta", "apagar"]);
});

test("conectou de novo com outro id: segue o novo", async () => {
  assert.deepEqual((await rodar({ contas: [{ id: "c2", sadia: true, chave: "1100000009" }] })).feito, [["ligar", "loja-1", "n1", "c2"]]);
});

test("loja sem a liberação: desliga, e mais nada", async () => {
  assert.deepEqual((await rodar({ liberada: false })).feito, [["desligar", "loja-1"]]);
});

test("endereço de aviso: cria, acerta o que saiu do lugar e guarda os perfis das outras lojas", async () => {
  assert.deepEqual((await rodar({ enderecos: [endereco({ url: "https://app.test/api/ig/webhook" })] })).feito.map((f) => f[0]), ["criarEndereco"]);
  const tortos: Partial<EnderecoDeAviso>[] = [{ ativo: false }, { perfis: ["p9"] }, { perfis: [] }, { eventos: ["message.received"] }, { segredo: "b".repeat(64) }];
  for (const torto of tortos) {
    const { feito } = await rodar({ enderecos: [endereco(torto)] });
    assert.deepEqual(feito.map((f) => f.slice(0, 2)), [["acertarEndereco", "w1"]], JSON.stringify(torto));
    const pedido = feito[0][2] as { perfis: string[]; segredo: string };
    assert.deepEqual(pedido.perfis, [...new Set([...(torto.perfis ?? ["p1"]), "p1"])]);
    assert.equal(pedido.segredo, SEGREDO);
  }
  for (const certo of [{ segredo: SEGREDO }, { segredo: "whsec_••••" }, { perfis: ["p9", "p1"] }]) assert.deepEqual((await rodar({ enderecos: [endereco(certo)] })).feito, []);
});

test("perfil velho que não existe mais não trava o endereço", async () => {
  const pedidos: string[][] = [];
  await garantirEnderecoDeAviso(["p1"], { url: URL_DO_AVISO, segredo: SEGREDO }, {
    enderecosDeAviso: async () => [endereco({ perfis: ["morto"] })],
    criarEnderecoDeAviso: async () => {},
    acertarEnderecoDeAviso: async (_id, p) => {
      pedidos.push(p.perfis);
      if (p.perfis.includes("morto")) throw new ZernioError(404, "api_error", "profile_not_found", null, "x");
    },
  });
  assert.deepEqual(pedidos, [["morto", "p1"], ["p1"]]);
});

test("desligar a loja: um número que falha não segura os outros, e continua na lista", async () => {
  const apagados: string[] = [];
  const deps = {
    numeros: async () => [numero(), numero({ id: "n2", perfil: "p2" })],
    apagar: async (_t: string, id: string) => { apagados.push(id); },
    cliente: () => ({ desligar: async (p: string) => { if (p === "p1") throw new ZernioError(500, "x", "http_500", null, "x"); } }),
  };
  assert.equal(await desligarWhatsapp("loja-1", deps), false);
  assert.deepEqual(apagados, ["n2"]);
  assert.equal(await desligarWhatsapp("loja-1", { ...deps, cliente: () => null }), false);
  assert.equal(await desligarWhatsapp("loja-1", { ...deps, numeros: async () => [], cliente: () => null }), true);
});

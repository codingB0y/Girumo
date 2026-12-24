import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import type { SituacaoDaLoja } from "@/lib/stores/jornada-sites";
import type { DadosDaLinha } from "@/lib/stores/jornada-conversoes-dados";

import { caminhoDaLoja, podeMandar, type Caminho, type DepsDaPermissao, type QuemSeria } from "./troca";

/** `podeMandar` sem banco: o que cada emissor direto pergunta antes de mandar. */

const TELEFONE = "+5511900000001";
const CHAVE = "1100000001";
const CADASTRO = "cccccccc-0000-4000-8000-000000000001";
const loja = (modo: "aviso" | "sem_aviso") => ({ aviso: { modo, versao: 2, texto: null, link: null, sem_visita: true, declarado_em: null, declarado_por: null }, telefonesDaLoja: [] });
const DESLIGADA: Caminho = { conversoes: null, loja: null };
const SEM_AVISO: Caminho = { conversoes: null, loja: loja("sem_aviso") };
/** Desligou a Jornada, e tinha o aviso ligado. */
const GUARDADO: Caminho = { conversoes: null, loja: null, guardado: loja("sem_aviso") };
const COM_AVISO: Caminho = { conversoes: null, loja: loja("aviso") };

type Mundo = { navegadores?: DadosDaLinha["navegadores"]; esquecida?: boolean; saiu?: boolean; pessoa?: string | null; quebra?: number };
function mundo(o: Mundo = {}) {
  let leituras = 0;
  const contagem = new Map<string, number>();
  const deps: DepsDaPermissao = {
    dados: async (_t, linhas) => {
      leituras += 1;
      if (leituras <= (o.quebra ?? 0)) throw new Error("journey_sales: 500");
      return new Map(linhas.map((l) => [l.id, {
        esquecida: o.esquecida ?? false, venda: null, navegadores: o.navegadores ?? [], visitou: true, telefonesDeQuemRepete: [], telefones: [CHAVE], emails: [], clique: null,
        meta: { hashes: {}, fbc: null, fbp: null, cadastro: null, venda: null },
      }]));
    },
    optouts: async () => new Set(o.saiu ? [CHAVE] : []),
    esquecimentos: async () => ({ pedidos: new Set(), orders: new Set(), contatos: new Map() }) as never,
    navegador: async (_t, chave) => (o.pessoa === null ? null : { resposta: "sem_resposta", versao: null, pessoaId: o.pessoa ?? `pessoa-de-${chave}` }),
    venda: async () => null,
    limitar: async (id, max) => {
      const n = (contagem.get(id) ?? 0) + 1;
      contagem.set(id, n);
      return n > max;
    },
  };
  return { deps, leituras: () => leituras };
}
const DO_CADASTRO: QuemSeria = { evento: "contato", plataforma: "meta", em: new Date("2026-12-24T12:00:00Z"), telefone: TELEFONE, cadastroId: CADASTRO };
const DO_LINK: QuemSeria = { evento: "contato", plataforma: "meta", em: new Date("2026-12-24T12:00:00Z"), navegador: null, cadastroId: CADASTRO };

test("aviso ligado: o 'pode' que veio neste pedido vale antes de chegar ao banco, e nada do que barra deixa de barrar", async () => {
  const casos: [string, Mundo, number | null, boolean][] = [
    ["pode no cookie, banco ainda sem resposta", {}, 2, true],
    ["ninguém disse nada", {}, null, false],
    ["pode a um texto antigo", {}, 1, false],
    ["só medir noutro aparelho", { navegadores: [{ resposta: "so_medir", versao: null }] }, 2, false],
    ["saiu da lista", { saiu: true }, 2, false],
    ["esquecida", { esquecida: true }, 2, false],
    ["pode já no banco", { navegadores: [{ resposta: "pode", versao: 2 }] }, null, true],
  ];
  for (const [nome, o, podeNaVersao, sai] of casos) {
    assert.equal(await podeMandar(randomUUID(), COM_AVISO, { ...DO_CADASTRO, podeNaVersao }, mundo(o).deps), sai, nome);
  }
});

test("quem saiu da lista não sai com a Jornada desligada nem com ela só medindo, no cadastro e no link", async () => {
  for (const [nome, caminho] of [["desligada", DESLIGADA], ["só mede", SEM_AVISO]] as const) {
    for (const [de, quem] of [["cadastro", DO_CADASTRO], ["link", DO_LINK]] as const) {
      assert.equal(await podeMandar(randomUUID(), caminho, quem, mundo({ saiu: true }).deps), false, `${nome}, ${de}`);
      assert.equal(await podeMandar(randomUUID(), caminho, quem, mundo().deps), true, `${nome}, ${de}, fora da lista`);
    }
  }
  // Clique de quem não se sabe quem é: nada a perguntar.
  const m = mundo({ saiu: true, pessoa: null });
  assert.equal(await podeMandar(randomUUID(), DESLIGADA, { ...DO_LINK, cadastroId: null }, m.deps), true);
  assert.equal(m.leituras(), 0);
});

test("link: do 21º clique por minuto em diante a resposta é a mesma, e o banco é lido uma vez", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-24T12:00:00Z") });
  for (const [saiu, sai] of [[false, true], [true, false]] as const) {
    const tenant = randomUUID();
    const m = mundo({ saiu });
    for (let i = 1; i <= 60; i++) assert.equal(await podeMandar(tenant, SEM_AVISO, DO_LINK, m.deps), sai, `clique ${i}`);
    assert.equal(m.leituras(), 1);
    t.mock.timers.tick(60_001);
    await podeMandar(tenant, SEM_AVISO, DO_LINK, m.deps);
    assert.equal(m.leituras(), 2, "um minuto depois, pergunta de novo");
  }
});

test("link: a resposta guardada é de uma pessoa, um cadastro e um aviso; leitura que falhou não fica guardada", async () => {
  const tenant = randomUUID();
  const m = mundo();
  await podeMandar(tenant, COM_AVISO, { ...DO_LINK, navegador: "a" }, m.deps);
  await podeMandar(tenant, COM_AVISO, { ...DO_LINK, navegador: "b" }, m.deps);
  await podeMandar(tenant, SEM_AVISO, { ...DO_LINK, navegador: "b" }, m.deps);
  await podeMandar(randomUUID(), COM_AVISO, { ...DO_LINK, navegador: "b" }, m.deps);
  assert.equal(m.leituras(), 4);
  const quebrado = mundo({ quebra: 1 });
  const outra = randomUUID();
  await assert.rejects(podeMandar(outra, SEM_AVISO, DO_LINK, quebrado.deps));
  assert.equal(await podeMandar(outra, SEM_AVISO, DO_LINK, quebrado.deps), true);
});

const DO_BLING: QuemSeria = { evento: "venda", plataforma: "meta", em: new Date("2026-12-24T12:00:00Z"), bling: { pedidoId: 7, orderId: null, contato: null } };

test("caminho: o estado da loja e o que ela guardou, sem criar linha e sem deixar um erro mudar o que sai", async () => {
  const semLinha = async () => { throw new Error("criou a linha"); };
  const deps = (ligada: boolean, situacao: SituacaoDaLoja | Error) => ({
    ligada: async () => ligada, conversoes: async () => null, site: (ligada ? async () => loja("aviso") : semLinha) as never,
    situacao: async () => { if (situacao instanceof Error) throw situacao; return situacao; },
  });
  const guardou = (modo: "aviso" | "sem_aviso") => loja(modo);
  assert.deepEqual(await caminhoDaLoja("l", deps(false, { encerrada: false, site: null })), DESLIGADA);
  assert.deepEqual(await caminhoDaLoja("l", deps(false, { encerrada: false, site: guardou("sem_aviso") })), DESLIGADA);
  assert.deepEqual(await caminhoDaLoja("l", deps(false, new Error("fora"))), DESLIGADA);
  assert.deepEqual(await caminhoDaLoja("l", deps(false, { encerrada: false, site: guardou("aviso") })), GUARDADO);
  assert.deepEqual(await caminhoDaLoja("l", deps(true, { encerrada: false, site: guardou("aviso") })), COM_AVISO);
  assert.deepEqual(await caminhoDaLoja("l", deps(true, new Error("fora"))), COM_AVISO);
  for (const ligada of [true, false]) assert.deepEqual(await caminhoDaLoja("l", deps(ligada, { encerrada: true, site: guardou("aviso") })), { conversoes: null, loja: null, encerrada: true });
});

test("loja encerrada: nenhum emissor manda, e nada é lido", async () => {
  const m = mundo();
  for (const quem of [DO_CADASTRO, DO_LINK, DO_BLING]) assert.equal(await podeMandar(randomUUID(), { conversoes: null, loja: null, encerrada: true }, quem, m.deps), false);
  assert.equal(m.leituras(), 0);
});

test("desligou a Jornada e tinha o aviso: 'só medir', esquecida e saiu da lista barram nos três; quem não respondeu sai como sempre", async () => {
  for (const [de, quem] of [["cadastro", DO_CADASTRO], ["link", DO_LINK], ["Bling", DO_BLING]] as const) {
    for (const [nome, o, sai] of [
      ["não respondeu", {}, true], ["pode", { navegadores: [{ resposta: "pode", versao: 1 }] }, true], ["só medir", { navegadores: [{ resposta: "so_medir", versao: null }] }, false],
      ["esquecida", { esquecida: true }, false], ["saiu da lista", { saiu: true }, false],
    ] as [string, Mundo, boolean][]) assert.equal(await podeMandar(randomUUID(), GUARDADO, quem, mundo(o).deps), sai, `${de}: ${nome}`);
  }
  // Loja que nunca teve aviso: o Bling não lê nada, como hoje.
  const m = mundo({ navegadores: [{ resposta: "so_medir", versao: null }] });
  assert.equal(await podeMandar(randomUUID(), DESLIGADA, DO_BLING, m.deps), true);
  assert.equal(m.leituras(), 0);
});

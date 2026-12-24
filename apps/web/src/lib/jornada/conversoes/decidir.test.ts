import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { podeAnuncio } from "../aviso";
import { podeIrAoMeta } from "../ir-ao-meta";
import {
  CORRECAO_MS, decidirLinha, MAX_TENTATIVAS, podeSair, proximaTentativa, proximoOlhar, respostaDaPessoa, VELHO_MS, type FatosDaLinha, type PedidoDePermissao,
} from "./decidir";

const AGORA = new Date("2026-12-24T12:00:00Z");
const SIM = { envia: true };
const nao = (motivo: string) => ({ envia: false, motivo });
const base: PedidoDePermissao = {
  uso: "conversao", aviso: "aviso", resposta: "sem_resposta", visitou: true, semVisita: true, declarado: true, descadastrada: false,
};

/** A tabela do contrato, linha a linha: [pessoa, o que muda, conversão, público]. */
const TABELA: [string, Partial<PedidoDePermissao>, object, object][] = [
  ["pediu descadastro", { descadastrada: true, resposta: "pode" }, nao("descadastro"), nao("descadastro")],
  ["só medir, com aviso", { resposta: "so_medir" }, nao("sem_permissao"), nao("sem_permissao")],
  ["só medir, em loja sem aviso", { aviso: "sem_aviso", resposta: "so_medir" }, nao("sem_permissao"), nao("sem_permissao")],
  ["loja sem aviso", { aviso: "sem_aviso", declarado: false }, SIM, nao("sem_permissao")],
  ["loja sem aviso que declarou a lista", { aviso: "sem_aviso" }, SIM, SIM],
  ["com aviso, pode", { resposta: "pode", semVisita: false, declarado: false }, SIM, SIM],
  ["com aviso, visitou e não respondeu", {}, nao("sem_permissao"), nao("sem_permissao")],
  ["com aviso, nunca visitou, interruptor ligado e sem declaração", { visitou: false, declarado: false }, SIM, nao("sem_permissao")],
  ["com aviso, nunca visitou, interruptor ligado e declaração", { visitou: false }, SIM, SIM],
  ["com aviso, nunca visitou, interruptor desligado", { visitou: false, semVisita: false }, nao("sem_permissao"), nao("sem_permissao")],
];
for (const [pessoa, muda, conversao, publico] of TABELA) {
  test(`podeSair: ${pessoa}`, () => {
    assert.deepEqual(podeSair({ ...base, ...muda, uso: "conversao" }), conversao);
    assert.deepEqual(podeSair({ ...base, ...muda, uso: "publico" }), publico);
  });
}

test("podeSair, todas as combinações: descadastro e só medir nunca saem, e público nunca é mais frouxo que conversão", () => {
  const sn = [true, false];
  for (const aviso of ["sem_aviso", "aviso"] as const) for (const resposta of ["sem_resposta", "pode", "so_medir"] as const)
    for (const visitou of sn) for (const semVisita of sn) for (const declarado of sn) for (const descadastrada of sn) {
      const p = { aviso, resposta, visitou, semVisita, declarado, descadastrada };
      const [conversao, publico] = [podeSair({ uso: "conversao", ...p }).envia, podeSair({ uso: "publico", ...p }).envia];
      if (descadastrada || resposta === "so_medir") assert.ok(!conversao && !publico, JSON.stringify(p));
      if (publico) assert.ok(conversao, JSON.stringify(p));
    }
});

test("a resposta é da pessoa: só medir num aparelho vale em todos, e o pode só na versão atual", () => {
  const n = (resposta: "pode" | "so_medir" | "sem_resposta", versao: number | null = 3) => ({ resposta, versao });
  assert.equal(respostaDaPessoa([n("pode"), n("so_medir", 1)], 3), "so_medir");
  assert.equal(respostaDaPessoa([n("sem_resposta", null), n("pode")], 3), "pode");
  assert.equal(respostaDaPessoa([n("pode", 2)], 3), "sem_resposta");
  assert.equal(respostaDaPessoa([n("pode", null)], 3), "sem_resposta");
  assert.equal(respostaDaPessoa([], 3), "sem_resposta");
});

test("as duas regras antigas são casos dela, com o mesmo resultado de antes", () => {
  for (const [dita, versao, pode] of [["1.3", 3, true], ["1.3.abc", 3, true], ["1.2", 3, false], ["2.3", 3, false], [null, 3, false], ["1.3x", 3, false]] as const) {
    assert.equal(podeAnuncio(dita, versao), pode, String(dita));
  }
  for (const modo of ["sem_aviso", "aviso"] as const) for (const soMedir of [true, false]) for (const pode of [true, false]) {
    assert.equal(podeIrAoMeta(modo, { soMedir, pode }), !soMedir && (modo !== "aviso" || pode));
  }
});

const fatos: FatosDaLinha = {
  em: AGORA, correcao: false, ligada: true, esquecida: false, venda: null, yampiJaAvisa: false,
  permissao: { aviso: "sem_aviso", resposta: "sem_resposta", visitou: false, semVisita: true, declarado: false, descadastrada: false },
  temConta: true, temDado: true,
};
const ha = (ms: number) => new Date(AGORA.getTime() - ms);
test("a decisão da linha, motivo a motivo", () => {
  const casos: [Partial<FatosDaLinha>, object][] = [
    [{}, SIM],
    [{ esquecida: true, em: ha(VELHO_MS * 2) }, nao("descadastro")],
    [{ em: ha(VELHO_MS) }, SIM],
    [{ em: ha(VELHO_MS + 1) }, nao("velho")],
    [{ em: ha(VELHO_MS + 1), correcao: true }, SIM],
    [{ em: ha(CORRECAO_MS + 1), correcao: true }, nao("velho")],
    [{ venda: { cancelada: true, daYampi: false } }, nao("cancelada")],
    [{ venda: { cancelada: true, daYampi: false }, correcao: true }, SIM],
    [{ ligada: false }, nao("desligado")],
    [{ yampiJaAvisa: true, venda: { cancelada: false, daYampi: true } }, nao("ja_avisado_pela_yampi")],
    [{ yampiJaAvisa: true, venda: { cancelada: false, daYampi: false } }, SIM],
    [{ yampiJaAvisa: false, venda: { cancelada: false, daYampi: true } }, SIM],
    [{ permissao: { ...fatos.permissao, resposta: "so_medir" }, temConta: false }, nao("sem_permissao")],
    [{ temConta: false, temDado: false }, nao("sem_conta")],
    [{ temDado: false }, nao("sem_dado")],
  ];
  for (const [muda, espera] of casos) assert.deepEqual(decidirLinha({ ...fatos, ...muda }, AGORA), espera, JSON.stringify(muda));
});

test("o que volta, volta em uma hora e só até 7 dias do acontecido", () => {
  for (const m of ["sem_permissao", "desligado", "sem_dado", "sem_conta"]) {
    assert.equal(proximoOlhar(m, AGORA, AGORA)?.getTime(), AGORA.getTime() + 3_600_000);
    assert.equal(proximoOlhar(m, ha(VELHO_MS - 60_000), AGORA), null);
  }
  for (const m of ["velho", "ja_avisado_pela_yampi", "descadastro", "cancelada"]) assert.equal(proximoOlhar(m, AGORA, AGORA), null, m);
});

test("a espera cresce, tem teto, e aguenta a plataforma fora do ar por uma hora e por um dia", () => {
  const minutos = Array.from({ length: MAX_TENTATIVAS - 1 }, (_, i) => (proximaTentativa(i + 1, AGORA).getTime() - AGORA.getTime()) / 60_000);
  assert.deepEqual(minutos.slice(0, 4), [5, 10, 20, 40]);
  assert.equal(Math.max(...minutos), 720);
  assert.ok(minutos.reduce((a, b) => a + b) > 24 * 60);
});

/**
 * Quem fala com a Meta (`/events`) ou com o Google (Data Manager): a fila e o link, em `jornada/conversoes/`; o caminho antigo,
 * que sai quando todas as lojas trocarem; e os testes de conexão. Arquivo novo aqui precisa perguntar a `podeSair` antes de
 * mandar: não basta pôr o nome dele na lista.
 */
const DE_ANTES_DA_FILA = ["lib/chat/lead-meta.ts", "lib/chat/lead-google.ts", "lib/bling/deps.ts", "lib/modelos/cadastro.ts"];
/** Só a pedido da loja: evento de mentira, ou `validateOnly`. */
const TESTE_DE_CONEXAO = ["lib/chat/google-ads-teste.ts", "app/api/campanhas/[slug]/integracoes/teste/route.ts", "lib/jornada/conversoes/testar.ts"];
const PELA_REGRA: Record<string, RegExp> = {
  "lib/jornada/conversoes/enviar.ts": /\bdecidirLinha\(/,
  "lib/jornada/conversoes/link.ts": /\bdeps\.pode\(/,
  // Os destinos de público só aceitam `Liberada`, e só `liberar` (que chama `podeSair`) cria uma.
  "lib/jornada/publicos/google.ts": /\bLiberada\b/,
  "lib/jornada/publicos/meta.ts": /incluir\(a, lista, pessoas: readonly Liberada\[\]\)/,
  "lib/jornada/publicos/regra.ts": /\bpodeSair\(/,
};
/** Quem chama o caminho antigo, e a pergunta que faz antes. */
const PORTAS_DO_ANTIGO = { "lib/jornada/conversoes/chat.ts": /enviarLeadDoChat|enviarConversaoDoChat/, "lib/bling/processar-meta.ts": /deps\.meta\.enviar/, "lib/modelos/cadastro.ts": /enviarCapi/ };
/** O remetente de cada plataforma, e quem só monta o evento. */
const SAO_O_CAMINHO = ["lib/bling/eventos-meta.ts", "lib/campaigns/meta-capi.ts", "lib/google/data-manager.ts", "lib/jornada/publicos/meta-zernio.ts"];
/** Usa o cliente dos públicos só para conectar. */
const SO_CONECTA = ["lib/jornada/gasto/meta-rotas.ts"];

test("nenhum outro caminho para fora sem passar por podeSair", () => {
  const raiz = path.join(process.cwd(), "src");
  const achados = readdirSync(raiz, { recursive: true, encoding: "utf8" })
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.startsWith("test/"))
    .filter((f) => /\b(sendCapiEvent|enviarConversao|enviarCorpo|pedirDePublico|as unknown as Liberada|capiEndpoint|clienteDePublicos)\b|v1\/ads\/audiences|datamanager\.googleapis\.com|graph\.facebook\.com[^"'`]*\/events/.test(readFileSync(path.join(raiz, f), "utf8")));
  assert.deepEqual(achados.filter((f) => ![...DE_ANTES_DA_FILA, ...TESTE_DE_CONEXAO, ...Object.keys(PELA_REGRA), ...SAO_O_CAMINHO, ...SO_CONECTA].includes(f)), []);
  const ler = (f: string) => readFileSync(path.join(raiz, f), "utf8");
  for (const [f, regra] of Object.entries(PELA_REGRA)) assert.match(ler(f), regra, f);
  for (const f of SO_CONECTA) assert.doesNotMatch(ler(f), /\.(incluir|criar|tirar)\(/, f);
  for (const [f, envio] of Object.entries(PORTAS_DO_ANTIGO)) {
    assert.match(ler(f), envio, f);
    assert.match(ler(f), /\.pode\(/, f);
  }
  // Ninguém mais chama os emissores do chat.
  const chamam = readdirSync(raiz, { recursive: true, encoding: "utf8" }).map((f) => f.split(path.sep).join("/"))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && /\b(enviarLeadDoChat|enviarConversaoDoChat)\b/.test(ler(f)));
  assert.deepEqual(chamam.sort(), ["lib/chat/lead-google.ts", "lib/chat/lead-meta.ts", "lib/jornada/conversoes/chat.ts"]);
});

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, test, type TestContext } from "node:test";

import { recusaDaMeta, zernioFalsa, type ZernioFalsa } from "@/test/zernio-publicos-falsa";

import { abrirContato, selarContato } from "./contato-selado";
import { tirarDaMetaComContato, type DEPS as DepsDeEsquecer } from "./esquecer";
import { destinoMeta, lerFalha, lerMedida, type AcessoAMeta, type DepsDaMeta } from "./meta";
import { FORMA, hashesParaMeta, linhasDaZernio, numerosPorHash } from "./meta-forma";
import { clienteDePublicos } from "./meta-zernio";
import { liberar, type Liberada } from "./regra";

/** O destino da Meta contra uma Zernio de mentira. Telefones inventados. */

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const FONE = "1112340001";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const EMAIL = sha("cliente@exemplo.com.br");
const pessoa = (telefones: string[], emails: string[] = []): Liberada =>
  liberar({ m: "x", d: true, t: telefones, e: emails }, { modo: "sem_aviso", versao: 1, semVisita: true, declarado: true })!;

let avisos: string[] = [];
beforeEach((t) => {
  avisos = [];
  const { mock } = t as TestContext;
  for (const m of ["warn", "error", "log"] as const) mock.method(console, m, (...a: unknown[]) => void avisos.push(a.join(" ")));
});

function mundo(z: ZernioFalsa = zernioFalsa(), muda: Partial<DepsDaMeta> = {}) {
  const soLeitura: string[] = [];
  const freio = { parado: false };
  const deps: DepsDaMeta = {
    conexao: async () => ({ perfil: "perfil1", status: "ativa", escreve: true, contaDosPublicos: "act_1" }),
    cliente: () => clienteDePublicos({ apiKey: "chave-de-teste", fetchImpl: z.fetchImpl }),
    soLeitura: async (t) => void soLeitura.push(t),
    telefones: async () => ({}),
    abrirContato: () => [],
    forma: "hash",
    ...muda,
  };
  const d = destinoMeta(freio, deps);
  const abrir = async (): Promise<AcessoAMeta> => { const a = await d.abrir(LOJA); assert.ok(a.ok); return a; };
  return { z, d, abrir, soLeitura, freio };
}
const LISTA = { nome: "Já está no grupo", chave: "0123abcd-4567-4890-abcd-ef0123456789" };

test("forma: sobe em hash, sem o +, e em texto só o telefone muda", () => {
  assert.equal(FORMA, "hash");
  const { vao } = hashesParaMeta({ telefones: [FONE], emails: [EMAIL, EMAIL] });
  assert.deepEqual(vao, [`ph:${sha("551112340001")}`, `ph:${sha("5511912340001")}`, `em:${EMAIL}`]);
  const numeros = numerosPorHash([FONE]);
  assert.deepEqual(linhasDaZernio(vao, numeros, "hash"), [{ phone: sha("551112340001") }, { phone: sha("5511912340001") }, { email: EMAIL }]);
  assert.deepEqual(linhasDaZernio(vao, numeros, "texto"), [{ phone: "+551112340001" }, { phone: "+5511912340001" }, { email: EMAIL }]);
  // Sem o número, em texto, vai o hash: nunca nada inventado.
  assert.deepEqual(linhasDaZernio(vao, new Map(), "texto"), linhasDaZernio(vao, numeros, "hash"));
  assert.equal(hashesParaMeta({ telefones: ["1112340001", "1112340002", "1112340003", "1112340004", "1112340005", "1112340006"], emails: [EMAIL] }).vao.length, 10);
});

test("abrir: só com escrita e conta escolhida, na conexão que alcança a conta", async () => {
  const como = async (c: Partial<Awaited<ReturnType<DepsDaMeta["conexao"]>>> | null) => {
    const r = await mundo(undefined, { conexao: async () => (c ? { perfil: "p", status: "ativa", escreve: true, contaDosPublicos: "act_1", ...c } : null) }).d.abrir(LOJA);
    return r.ok ? r.conta : [r.tipo, r.codigo];
  };
  assert.equal(await como({}), "act_1");
  assert.deepEqual(await como(null), ["conexao", "meta sem conexao"]);
  assert.deepEqual(await como({ status: "pendente" }), ["conexao", "meta sem conexao"]);
  assert.deepEqual(await como({ escreve: false }), ["conexao", "meta so_leitura"]);
  assert.deepEqual(await como({ contaDosPublicos: null }), ["conexao", "meta sem conta"]);
  assert.deepEqual(await como({ contaDosPublicos: "act_9" }), ["conexao", "meta sem conta"]);
  const caida = zernioFalsa();
  caida.conexoes[0].sadia = false;
  assert.deepEqual(await mundo(caida).d.abrir(LOJA), { ok: false, tipo: "conexao", codigo: "meta sem conexao" });
  caida.cai = true;
  assert.deepEqual(await mundo(caida).d.abrir(LOJA), { ok: false, tipo: "espera", codigo: "meta sem resposta" });
});

test("criar: a resposta que se perde não vira duas listas, e sem poder procurar não cria", async () => {
  const { z, d, abrir } = mundo();
  z.perde = /^POST v1\/ads\/audiences$/;
  assert.deepEqual(await d.criar(await abrir(), LISTA), { ok: false, tipo: "espera", codigo: "meta sem resposta" });
  assert.deepEqual(await d.criar(await abrir(), LISTA), { ok: true, lista: "zer1" });
  assert.deepEqual([z.listas.length, z.listas[0].nome], [1, "Girumo · Já está no grupo (0123abcd4567)"]);
  assert.deepEqual(z.pedidos.find((p) => p.method === "POST")?.corpo, {
    accountId: "con1", adAccountId: "act_1", name: "Girumo · Já está no grupo (0123abcd4567)", description: "Mantida pela Girumo. Atualizada todo dia.", type: "customer_list", customerFileSource: "USER_PROVIDED_ONLY",
  });
  // A lista está lá, sem id na Zernio: não se cria outra por cima.
  z.listas[0].id = null;
  assert.deepEqual(await d.criar(await abrir(), LISTA), { ok: false, tipo: "recusa", codigo: "meta sem id" });
  z.recusa = { em: /^GET v1\/ads\/audiences$/, r: { status: 503, corpo: {} } };
  const outra = { ...LISTA, chave: "ffffffff-ffff-4fff-8fff-ffffffffffff" };
  assert.deepEqual(await d.criar(await abrir(), outra), { ok: false, tipo: "espera", codigo: "meta sem resposta" });
  // Mais de mil públicos: a busca não vê todos, e não dá para dizer que esta não nasceu.
  z.recusa = { em: /^GET v1\/ads\/audiences$/, r: { status: 200, corpo: { audiences: [], truncated: true } } };
  assert.deepEqual(await d.criar(await abrir(), outra), { ok: false, tipo: "recusa", codigo: "meta listas demais" });
  assert.equal(z.listas.length, 1);
});

test("incluir e tirar: as mesmas linhas, nunca mais de 10 mil, e nada além do hash em hash", async () => {
  const { z, d, abrir } = mundo();
  const a = await abrir();
  const criada = await d.criar(a, LISTA);
  assert.ok(criada.ok);
  const p = pessoa([FONE], [EMAIL]);
  const foi = await d.incluir(a, criada.lista, [p]);
  assert.ok(foi.ok);
  assert.match(foi.pedido, /^meta\/zer1\/[0-9a-f-]{36}$/);
  z.processar();
  assert.equal(z.listas[0].dentro.size, 3);
  assert.ok((await d.tirar(a, criada.lista, [d.hashes(p).vao])).ok);
  z.processar();
  assert.equal(z.listas[0].dentro.size, 0);
  assert.deepEqual(z.pedidos.at(-1)?.corpo, z.pedidos.at(-2)?.corpo);
  assert.doesNotMatch(JSON.stringify(z.pedidos), /12340001|exemplo\.com/);
  // O pior caso cabe: mil pessoas com dez contatos.
  const mil = Array.from({ length: d.lote }, () => pessoa(["1112340001", "1112340002", "1112340003", "1112340004", "1112340005"]));
  assert.ok((await d.incluir(a, criada.lista, mil)).ok);
  assert.equal(z.escritas().at(-1), "+10000");
});

test("em texto: o telefone vai aberto na entrada e na saída, e a saída acha quem ainda está na loja e quem foi esquecida", async () => {
  const vistos: unknown[] = [];
  const OUTRO = "1112340002";
  const { z, d, abrir } = mundo(undefined, {
    forma: "texto",
    telefones: async (t, hashes) => { vistos.push([t, hashes.length]); return Object.fromEntries([...numerosPorHash([FONE]).keys()].filter((h) => hashes.includes(h)).map((h) => [h, FONE])); },
    abrirContato: (t, s) => (assert.deepEqual([t, s], [LOJA, "selado"]), [OUTRO]),
  });
  const a = await abrir();
  const criada = await d.criar(a, LISTA);
  assert.ok(criada.ok);
  const [p1, p2] = [pessoa([FONE], [EMAIL]), pessoa([OUTRO])];
  await d.incluir(a, criada.lista, [p1, p2]);
  assert.deepEqual((z.pedidos.at(-1)?.corpo as { users: unknown[] }).users, [{ phone: "+551112340001" }, { phone: "+5511912340001" }, { email: EMAIL }, { phone: "+551112340002" }, { phone: "+5511912340002" }]);
  z.processar();
  await d.tirar(a, criada.lista, [d.hashes(p1).vao, d.hashes(p2).vao], [null, "selado"]);
  assert.deepEqual(z.pedidos.at(-1)?.corpo, z.pedidos.at(-2)?.corpo);
  z.processar();
  assert.deepEqual([z.listas[0].dentro.size, vistos], [0, [[LOJA, 4]]]);
  assert.doesNotMatch(avisos.join("\n"), /12340001|12340002/);
});

test("conferir: espera a Meta terminar; lista que sumiu manda tudo de novo; sem resposta, não decide", async () => {
  const { z, d, abrir } = mundo();
  const criada = await d.criar(await abrir(), LISTA);
  assert.ok(criada.ok);
  const foi = await d.incluir(await abrir(), criada.lista, [pessoa([FONE])]);
  assert.ok(foi.ok);
  const conferir = async () => { const r = await d.conferir(await abrir(), foi.pedido); assert.ok(r.ok); return r; };
  assert.equal((await conferir()).pronto, false);
  z.processar();
  z.listas[0].reconhecidas = 4200;
  assert.deepEqual(await conferir(), { ok: true, pronto: true, valeu: true, recusados: [], motivo: null, faixa: null, medida: { enchendo: false, pequena: false, reconhecidas: 4200 } });
  // Uma leitura por lista em cada rodada, seja quantos pedidos forem.
  const a = await abrir();
  const antes = z.pedidos.length;
  await Promise.all([d.conferir(a, foi.pedido), d.conferir(a, foi.pedido), d.existe(a, criada.lista)]);
  assert.equal(z.pedidos.length, antes + 1);
  z.recusa = { em: /^GET v1\/ads\/audiences\/zer1$/, r: { status: 502, corpo: {} } };
  // Fora do ar ou no limite: para a loja nesta rodada, como no Google, e a lista continua existindo.
  assert.deepEqual(await d.conferir(await abrir(), foi.pedido), { ok: false, tipo: "espera", codigo: "meta sem resposta" });
  assert.equal(await d.existe(await abrir(), criada.lista), true);
  // "Não existe ou sem acesso", ou um 404, com a lista ainda na conta: não é apagada.
  for (const r of [recusaDaMeta(100, 33), recusaDaMeta(803), { status: 404, corpo: { code: "audience_not_found" } }, { status: 404, corpo: { code: "account_not_found" } }]) {
    z.recusa = { em: /^GET v1\/ads\/audiences\/zer1$/, r };
    assert.equal(await d.existe(await abrir(), criada.lista), true, JSON.stringify(r));
  }
  // A Zernio perdeu o id, e a lista continua na Meta.
  z.recusa = { em: /^GET v1\/ads\/audiences\/zer1$/, r: { status: 404, corpo: { code: "audience_not_found" } } };
  z.listas[0].id = null;
  assert.equal(await d.existe(await abrir(), criada.lista), true);
  z.listas[0].id = "zer1";
  z.recusa = null;
  z.listas[0].apagada = true;
  const r = await conferir();
  assert.ok(r.pronto && !r.valeu);
  assert.equal(await d.existe(await abrir(), criada.lista), false);
  // A Meta não respondeu por ela, e a busca também não: continua existindo.
  z.recusa = { em: /^GET v1\/ads\/audiences$/, r: { status: 500, corpo: {} } };
  assert.equal(await d.existe(await abrir(), criada.lista), true);
});

test("lerMedida: o piso, e nunca um número que a Meta arredondou para cima", () => {
  const m = (platformData: unknown, audience: unknown = {}) => lerMedida({ audience, platformData });
  assert.deepEqual(m({ approximate_count_lower_bound: 1000 }), { enchendo: false, pequena: false, reconhecidas: null });
  assert.deepEqual(m({ approximate_count_lower_bound: 20 }), { enchendo: false, pequena: true, reconhecidas: null });
  assert.deepEqual(m({ approximate_count_lower_bound: -1, delivery_status: { code: 300 } }), { enchendo: false, pequena: true, reconhecidas: null });
  assert.deepEqual(m({ operation_status: { code: 441 }, approximate_count_lower_bound: 0 }), { enchendo: true, pequena: false, reconhecidas: null });
  assert.deepEqual(m({}, { size: 5300 }), { enchendo: false, pequena: false, reconhecidas: 5300 });
  assert.deepEqual(lerMedida(null), { enchendo: false, pequena: false, reconhecidas: null });
});

test("o que cada recusa quer dizer", () => {
  const f = (status: number, codigo: string, meta: [number, number?] | null = null) => {
    const r = lerFalha({ ok: false, status, codigo, meta: meta && { codigo: meta[0], sub: meta[1] ?? null } });
    return `${r.tipo}: ${r.codigo}`;
  };
  for (const [veio, espera] of [
    [f(400, "custom_audience_terms_not_accepted"), "recusa: meta termos"],
    [f(400, "platform_api_error", [200, 1870090]), "recusa: meta termos"],
    [f(400, "platform_api_error", [200, 1870034]), "recusa: meta termos"],
    [f(400, "platform_api_error", [2663]), "recusa: meta termos"],
    [f(400, "platform_api_error", [200, 1870050]), "recusa: meta sem_gerenciador"],
    [f(403, "ads_connection_read_only"), "conexao: meta so_leitura"],
    [f(403, "insufficient_permissions"), "recusa: meta sem_permissao"],
    [f(400, "platform_api_error", [80003]), "espera: meta limite"],
    [f(400, "platform_api_error", [17]), "espera: meta limite"],
    [f(429, "rate_limited"), "espera: meta limite"],
    [f(400, "platform_api_error", [2650, 1870145]), "espera: meta limite"],
    [f(403, "reconnect_required"), "conexao: meta sem conexao"],
    [f(400, "platform_api_error", [190, 460]), "conexao: meta sem conexao"],
    [f(401, "invalid_credentials"), "espera: meta sem resposta"],
    [f(402, "PAYMENT_REQUIRED"), "espera: meta sem resposta"],
    [f(0, "network_error"), "espera: meta sem resposta"],
    [f(422, "feature_not_available"), "recusa: meta feature_not_available"],
    [f(400, "platform_api_error", [100, 33]), "recusa: meta sem_permissao"],
    [f(404, "audience_not_found"), "recusa: meta sem id"],
    [f(400, "platform_api_error", [100, 1234]), "recusa: meta 100/1234"],
  ]) assert.equal(veio, espera);
});

test("conexão que só lê: marca para a loja conectar de novo; a cota da Zernio para todas, a da Meta só esta", async () => {
  const { z, d, abrir, soLeitura, freio } = mundo();
  const a = await abrir();
  z.recusa = { em: /^POST/, r: { status: 403, corpo: { error: "x", code: "ads_connection_read_only" } } };
  assert.equal((await d.criar(a, LISTA) as { codigo: string }).codigo, "meta so_leitura");
  assert.deepEqual(soLeitura, [LOJA]);
  z.recusa = { em: /^POST/, r: recusaDaMeta(80003, 2446079, 429) };
  assert.equal((await d.criar(a, LISTA) as { tipo: string }).tipo, "espera");
  assert.equal(freio.parado, false);
  z.recusa = { em: /^POST/, r: { status: 429, corpo: { error: "x", code: "rate_limited" } } };
  await d.criar(a, LISTA);
  const n = z.pedidos.length;
  assert.deepEqual(await d.abrir("outra-loja"), { ok: false, tipo: "espera", codigo: "meta limite" });
  assert.deepEqual([freio.parado, z.pedidos.length], [true, n]);
  // Nenhum log repete o que o provedor disse.
  assert.ok(avisos.length > 0);
  assert.doesNotMatch(avisos.join("\n"), /mensagem-do-provedor|12340001/);
});

test("linha que a Meta não leu: na entrada passa; na saída, ou se forem todas, vai de novo", async () => {
  const { z, d, abrir } = mundo();
  const a = await abrir();
  const criada = await d.criar(a, LISTA);
  assert.ok(criada.ok);
  z.invalidas = 1;
  const p = pessoa([FONE]);
  assert.ok((await d.incluir(a, criada.lista, [p])).ok);
  const saiu = await d.tirar(a, criada.lista, [d.hashes(p).vao]);
  assert.ok(saiu.ok);
  // Conta como tentativa, e volta para a fila sem perguntar nada à Meta.
  const n = z.pedidos.length;
  assert.deepEqual(await d.conferir(a, saiu.pedido), { ok: true, pronto: true, valeu: false, recusados: [], motivo: "meta linhas", faixa: null });
  assert.equal(z.pedidos.length, n);
  z.invalidas = 2;
  assert.deepEqual(await d.incluir(a, criada.lista, [p]), { ok: false, tipo: "recusa", codigo: "meta linhas" });
});

test("conectar com escrita: só as permissões de anúncio; no conflito, as de anúncio que o acesso já tem", async () => {
  const vistos: Record<string, string>[] = [];
  const api = (respostas: Response[]) => clienteDePublicos({ apiKey: "k", fetchImpl: (async (u: URL) => { vistos.push(Object.fromEntries(new URL(u).searchParams)); return respostas.shift()!; }) as unknown as typeof fetch });
  assert.deepEqual(await api([Response.json({ authUrl: "https://exemplo.test/oauth" })]).urlDeConexao("perfil1", "https://app.test/volta"), { authUrl: "https://exemplo.test/oauth" });
  assert.deepEqual(vistos[0], { profileId: "perfil1", redirect_url: "https://app.test/volta", welcome: "true", brandName: "Girumo", scopes: "ads_only", force: "true" });
  assert.deepEqual(await api([Response.json({ code: "INVALID_RESOURCE_STATE" }, { status: 409 }), Response.json({ alreadyConnected: true })]).urlDeConexao("p", "u"), { jaConectada: true });
  assert.deepEqual([vistos[2].scopes, vistos[2].force], ["ads", undefined]);
  await assert.rejects(api([Response.json({ authUrl: "javascript:alert(1)" })]).urlDeConexao("p", "u"));
  await assert.rejects(api([Response.json({}, { status: 500 })]).urlDeConexao("p", "u"));
});

test("contato selado: só abre na loja dele, e o que não abre vale como nenhum", () => {
  const antes = process.env.INTEGRATIONS_ENCRYPTION_KEY;
  process.env.INTEGRATIONS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    const selado = selarContato(LOJA, [FONE]);
    // A forma que o CHECK do banco aceita.
    assert.match(selado, /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$/);
    assert.doesNotMatch(selado, /12340001/);
    assert.deepEqual(abrirContato(LOJA, selado), [FONE]);
    assert.deepEqual([abrirContato("outra", selado), abrirContato(LOJA, `${selado}x`)], [[], []]);
    process.env.INTEGRATIONS_ENCRYPTION_KEY = "";
    assert.throws(() => selarContato(LOJA, [FONE]), /sem chave/);
  } finally {
    process.env.INTEGRATIONS_ENCRYPTION_KEY = antes ?? "";
    if (antes === undefined) delete process.env.INTEGRATIONS_ENCRYPTION_KEY;
  }
});

test("esquecer: em hash nada é selado; em texto o contato vai para a fila antes, e só o de quem está na Meta", async () => {
  const feito: unknown[] = [];
  const deps = (forma: "hash" | "texto", fones: string[]): typeof DepsDeEsquecer => ({
    forma, contato: async () => fones, selar: (t, f) => `selado ${t} ${f.length}`, sair: async (...a) => (feito.push(a), 1),
  });
  await tirarDaMetaComContato(LOJA, "p1", deps("hash", [FONE]));
  await tirarDaMetaComContato(LOJA, "p1", deps("texto", []));
  assert.deepEqual(feito, []);
  await tirarDaMetaComContato(LOJA, "p1", deps("texto", [FONE]));
  assert.deepEqual(feito, [[LOJA, "p1", [FONE], `selado ${LOJA} 1`]]);
});

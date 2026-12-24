import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { ZernioError } from "@/lib/ig/transport/types";
import type { NumeroLigado } from "@/lib/stores/jornada-whatsapp";

import { lerRecusa } from "./contrato";
import { emitirEstado } from "./estado";
import { conectar, desligar, liberarWhatsapp, volta, type DepsDasRotas } from "./rotas";
import type { ClienteDoWhatsapp } from "./zernio";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const NUMERO = "aaaaaaaa-0000-4000-8000-000000000009";
const EU = "pessoa-1";
const SEGREDO = "segredo-de-teste-com-24-caracteres";
const AGORA = Date.parse("2026-12-24T12:00:00Z");
const CHAVE = "1100000009";
const avisos = mock.method(console, "error", () => {});
const recados = mock.method(console, "warn", () => {});

const numero = (extra: Partial<NumeroLigado> = {}): NumeroLigado => ({
  tenantId: LOJA, id: NUMERO, chave: CHAVE, perfil: "p1", conta: null, situacao: "pendente", situacaoEm: "2026-12-24T12:00:00Z", ligadoEm: null,
  ultimoSinal: null, motivo: null, historicoApagadoEm: null, ...extra,
});

function mundo(extra: Partial<DepsDasRotas> = {}, api: Partial<ClienteDoWhatsapp> = {}) {
  const feito: string[] = [];
  const cliente = {
    perfil: async () => "p1",
    urlDeConexao: async (_p: string, v: string, _c: string, loja: string) => { feito.push(`url ${v}`, `marca ${loja}`); return { authUrl: "https://exemplo.test/pagina" }; },
    contas: async () => [{ id: "c1", sadia: true, chave: CHAVE }],
    apagarConta: async (c: string) => { feito.push(`apagarConta ${c}`); },
    saude: async () => ({ conexao: "ligada", semAviso: false, outroProvedor: false, historicoVeio: false }),
    perfilExiste: async () => true,
    apagarHistorico: async () => { feito.push("apagarHistorico"); },
    desligar: async (p: string) => { feito.push(`desligar ${p}`); },
    enderecosDeAviso: async () => [],
    criarEnderecoDeAviso: async (p: { perfis: string[] }) => { feito.push(`endereco ${p.perfis}`); },
    acertarEnderecoDeAviso: async () => {},
    ...api,
  } as ClienteDoWhatsapp;
  const deps: DepsDasRotas = {
    limite: async () => null,
    chaves: async () => ({ jornada: true, whatsapp: true }),
    numeros: async () => [],
    numero: async (t, id) => (t === LOJA && id === NUMERO ? numero() : null),
    todos: async () => [numero()],
    conversas: async () => new Map(),
    daLoja: async () => [CHAVE],
    deOutra: async () => false,
    salvarPendente: async (_t, chave, perfil, quem) => { feito.push(`pendente ${chave} ${perfil} ${quem}`); return numero(); },
    ligar: async (_t, _id, conta) => { feito.push(`ligar ${conta}`); return "ligou"; },
    cancelar: async (_t, id) => { feito.push(`cancelar ${id}`); },
    queda: async (_t, _id, motivo) => { feito.push(`queda ${motivo}`); return true; },
    nome: async () => "Loja Exemplo",
    historicoApagado: async () => { feito.push("historicoApagado"); },
    contexto: async () => ({ tenantId: LOJA, autor: EU }),
    cliente: () => cliente,
    segredo: () => SEGREDO,
    urlDoApp: () => "https://app.test",
    agora: () => AGORA,
    ...extra,
  };
  return { deps, feito };
}

const pedir = (corpo: unknown = { chave: CHAVE, entendiAsListas: true }) => new Request("https://app.test/api/jornada/whatsapp/conectar", { method: "POST", body: JSON.stringify(corpo) });
const naVolta = (query = "", quem = { tenantId: LOJA, userId: EU, numeroId: NUMERO }, em = AGORA) =>
  new Request(`https://app.test/api/jornada/whatsapp/volta?state=${encodeURIComponent(emitirEstado(quem, SEGREDO, em))}${query}`);
const OK = "&connected=whatsapp&accountId=c1";
const retorno = (r: Response) => new URL(r.headers.get("location") ?? "").searchParams.get("whatsapp");

test("conectar: guarda quem entendeu, põe o aviso de pé e só então manda para a página", async () => {
  const { deps, feito } = mundo();
  const r = await conectar(pedir(), deps);
  assert.deepEqual([r.status, await r.json()], [200, { authUrl: "https://exemplo.test/pagina" }]);
  assert.deepEqual(feito.map((f) => f.split("?")[0]), [`pendente ${CHAVE} p1 ${EU}`, "desligar p1", "endereco p1", "url https://app.test/api/jornada/whatsapp/volta", "marca Loja Exemplo"]);
  assert.doesNotMatch(Buffer.from(decodeURIComponent(feito[3].split("state=")[1]).split(".")[0], "base64url").toString(), new RegExp(CHAVE));
});

test("conectar é recusado, e nada nasce na Zernio", async () => {
  const casos: [string, number, Partial<DepsDasRotas>, unknown?][] = [
    ["sem a liberação", 403, { chaves: async () => ({ jornada: true, whatsapp: false }) }],
    ["sem permissão", 403, { contexto: async () => new Response(null, { status: 403 }) }],
    ["sem a caixa das listas", 400, {}, { chave: CHAVE, entendiAsListas: false }],
    ["sem dizer da caixa", 400, {}, { chave: CHAVE }],
    ["campo a mais", 400, {}, { chave: CHAVE, entendiAsListas: true, tenantId: "outra" }],
    ["telefone que não é da loja", 400, { daLoja: async () => ["1100000007"] }],
    ["ligado em outra loja", 409, { deOutra: async () => true }],
    ["já ligado aqui", 409, { numeros: async () => [numero({ situacao: "ativa", conta: "c1" })] }],
    ["sem chave da Zernio", 503, { cliente: () => null }],
    ["acima do teto", 429, { limite: async () => new Response(null, { status: 429 }) }],
  ];
  for (const [nome, status, extra, corpo] of casos) {
    const { deps, feito } = mundo(extra);
    assert.equal((await conectar(pedir(corpo), deps)).status, status, nome);
    assert.deepEqual(feito, [], nome);
  }
});

test("a Zernio não aceitou guardar só identificadores: a conexão não segue, e o log diz o que ela respondeu", async () => {
  avisos.mock.resetCalls();
  const { deps, feito } = mundo({}, { perfil: async () => { throw new ZernioError(403, "x", "insufficient_permissions", null, "detalhe do provedor"); } });
  const r = await conectar(pedir(), deps);
  assert.equal(r.status, 502);
  assert.doesNotMatch(await r.text(), /provedor|insufficient/);
  assert.deepEqual(feito, []);
  assert.match(String(avisos.mock.calls[0].arguments[0]), /403 insufficient_permissions$/);
});

test("volta: liga a conta que a Zernio lista, e só se for a desta volta", async () => {
  const { deps, feito } = mundo();
  const r = await volta(naVolta("&connected=whatsapp&accountId=c1&profileId=p666"), deps);
  assert.deepEqual([r.status, retorno(r)], [303, "conectado"]);
  assert.deepEqual(feito, ["ligar c1", "endereco p1"]);
  // Quem não terminou o cadastro não tem o id: abrir a própria volta não fica com o número de outra pessoa.
  for (const q of ["", "&accountId=c666"]) {
    const sem = mundo();
    assert.notEqual(retorno(await volta(naVolta(q), sem.deps)), "conectado");
    assert.deepEqual(sem.feito, ["apagarConta c1"]);
  }
});

test("volta em outra sessão, sem sessão, ou de conexão cancelada: larga o que nasceu; número de pé não cai", async () => {
  const largou = ["cancelar " + NUMERO, "desligar p1"];
  for (const contexto of [async () => ({ tenantId: LOJA, autor: "pessoa-2" }), async () => new Response(null, { status: 401 }), async () => new Response(null, { status: 403 })]) {
    const m = mundo({ contexto });
    await volta(naVolta(OK), m.deps);
    assert.deepEqual(m.feito, largou);
    const dePe = mundo({ contexto, numero: async () => numero({ situacao: "ativa", conta: "c1" }) });
    await volta(naVolta(OK), dePe.deps);
    assert.deepEqual(dePe.feito, []);
  }
  const cancelada = mundo({ numero: async () => numero({ situacao: "cancelada" }) });
  assert.equal(retorno(await volta(naVolta(OK), cancelada.deps)), "erro_estado");
  assert.deepEqual(cancelada.feito, largou);
  // A Zernio fora não vira tela quebrada: a conferência repete.
  const fora = mundo({ numero: async () => numero({ situacao: "cancelada" }) }, { desligar: async () => { throw new ZernioError(500, "x", "http_500", null, "x"); } });
  assert.equal((await volta(naVolta(OK), fora.deps)).status, 303);
});

test("cancelou enquanto ligava: a conta que nasceu é apagada", async () => {
  const m = mundo({ ligar: async () => "sumiu" });
  assert.equal(retorno(await volta(naVolta(OK), m.deps)), "erro_estado");
  assert.deepEqual(m.feito, ["apagarConta c1"]);
});

test("entrou, mas as mensagens não chegam: não diz que está pronto", async () => {
  const m = mundo({}, { saude: async () => ({ conexao: "ligada", semAviso: true, outroProvedor: false, historicoVeio: false }) });
  assert.equal(retorno(await volta(naVolta(OK), m.deps)), "erro_sem_mensagens");
  assert.equal(m.feito.at(-1), "queda sem_aviso");
});

test("volta com `state` vencido, mexido, de outra pessoa, de outra loja ou de número que saiu: nada liga", async () => {
  const eu = { tenantId: LOJA, userId: EU, numeroId: NUMERO };
  const casos: Request[] = [
    naVolta("", eu, AGORA - 91 * 60_000),
    new Request("https://app.test/volta?state=x.y"),
    new Request("https://app.test/volta"),
    naVolta("", { ...eu, tenantId: "outra-loja" }),
    naVolta("", { ...eu, numeroId: "outro" }),
  ];
  for (const [i, req] of casos.entries()) {
    const { deps, feito } = mundo();
    assert.equal(retorno(await volta(req, deps)), "erro_estado", String(i));
    assert.deepEqual(feito, []);
  }
  const semSessao = await volta(naVolta(OK), mundo({ contexto: async () => new Response(null, { status: 401 }) }).deps);
  assert.equal(semSessao.headers.get("location"), "https://app.test/login");
  assert.equal(retorno(await volta(naVolta(), mundo({ contexto: async () => new Response(null, { status: 403 }) }).deps)), "erro_sessao");
});

test("volta confere a sessão na loja do `state`, e não na que o navegador traz", async () => {
  let vista: string | null = null;
  const { deps } = mundo({ contexto: async (req) => { vista = req.headers.get("x-tenant-id"); return { tenantId: LOJA, autor: EU }; } });
  await volta(new Request(naVolta().url, { headers: { "x-tenant-id": "outra" } }), deps);
  assert.equal(vista, LOJA);
});

test("entrou outro número, nenhum, ou um que já é de outra loja: o que nasceu lá é apagado", async () => {
  const outro = mundo({}, { contas: async () => [{ id: "c7", sadia: true, chave: "1100000007" }] });
  assert.equal(retorno(await volta(naVolta("&accountId=c7"), outro.deps)), "erro_outro_numero");
  assert.deepEqual(outro.feito, ["apagarConta c7"]);
  assert.equal(retorno(await volta(naVolta(), mundo({}, { contas: async () => [] }).deps)), "erro_conta");
  const deOutra = mundo({ ligar: async () => "outra_loja" });
  assert.equal(retorno(await volta(naVolta(OK), deOutra.deps)), "erro_outra_loja");
  assert.deepEqual(deOutra.feito, ["apagarConta c1", `cancelar ${NUMERO}`]);
});

test("a liberação saiu no meio: desliga o que acabou de nascer", async () => {
  const { deps, feito } = mundo({ chaves: async () => ({ jornada: true, whatsapp: false }) });
  assert.equal(retorno(await volta(naVolta(OK), deps)), "erro_liberacao");
  assert.deepEqual(feito, [`cancelar ${NUMERO}`, "desligar p1"]);
});

test("o histórico que vier mesmo assim é apagado; falha depois de ligar não desfaz a ligação", async () => {
  const veio = mundo({}, { saude: async () => ({ conexao: "ligada", semAviso: false, outroProvedor: false, historicoVeio: true }) });
  assert.equal(retorno(await volta(naVolta(OK), veio.deps)), "conectado");
  assert.deepEqual(veio.feito.slice(-2), ["apagarHistorico", "historicoApagado"]);
  const falha = mundo({}, { saude: async () => { throw new ZernioError(500, "x", "http_500", null, "x"); } });
  assert.equal(retorno(await volta(naVolta(OK), falha.deps)), "conectado");
});

test("recusas da Meta e da Zernio viram frase com o que fazer, e o log não leva a mensagem", async () => {
  const de = (q: string) => lerRecusa(new URLSearchParams(q));
  assert.equal(de("connected=whatsapp"), null);
  const casos: [string, string][] = [
    ["error=whatsapp_error&error_message=(%233441077) sem uso", "erro_pouco_uso"], ["error=whatsapp_error&platform_error_code=3441045", "erro_pouco_uso"],
    ["error=whatsapp_error&error_message=code 3441049", "erro_espere_minutos"], ["error=whatsapp_error&reason=3441093", "erro_espere_um_dia"],
    ["error=NUMBER_MISMATCH", "erro_outro_numero"], ["error=one_whatsapp_per_profile&is_user_fixable=true", "erro_outra_loja"],
    ["error=whatsapp_number_already_connected", "erro_outra_loja"], ["error=connection_cancelled", "erro_cancelado"], ["error=session_expired", "erro_prazo"],
    ["error=whatsapp_coexistence_not_registered", "erro_aplicativo"], ["error=payment_required", "erro_servico"], ["error=toString", "erro_servico"],
  ];
  for (const [q, esperado] of casos) assert.equal(de(q), esperado, q);
  recados.mock.resetCalls();
  const { deps, feito } = mundo();
  assert.equal(retorno(await volta(naVolta("&error=whatsapp_error&error_message=numero%20%2B5511900000009%20recusado"), deps)), "erro_servico");
  assert.deepEqual(feito, []);
  assert.doesNotMatch(String(recados.mock.calls[0].arguments[0]), /5511|recusado$/);
});

test("desligar: para de contar aqui e sai da Zernio; se ela falhar, a conferência repete; número de outra loja é 404", async () => {
  const pedido = (id: unknown) => new Request("https://app.test/x", { method: "DELETE", body: JSON.stringify({ id }) });
  const { deps, feito } = mundo();
  assert.equal((await desligar(pedido(NUMERO), deps)).status, 200);
  assert.deepEqual(feito, [`cancelar ${NUMERO}`, "desligar p1"]);
  for (const id of ["aaaaaaaa-0000-4000-8000-000000000008", "x", null]) assert.equal((await desligar(pedido(id), deps)).status, 404);
  const fora = mundo({}, { desligar: async () => { throw new ZernioError(500, "x", "http_500", null, "x"); } });
  assert.equal((await desligar(pedido(NUMERO), fora.deps)).status, 200);
  assert.deepEqual(fora.feito, [`cancelar ${NUMERO}`]);
});

test("admin: tirar a liberação desliga; dar não mexe em número nenhum", async () => {
  const feito: string[] = [];
  const gravar = async (_t: string, v: boolean) => { feito.push(`gravar ${v}`); };
  const todos = async () => { feito.push("desligar"); return false; };
  assert.deepEqual(await liberarWhatsapp(LOJA, true, gravar, todos), { enabled: true, desligou: true });
  assert.deepEqual(await liberarWhatsapp(LOJA, false, gravar, todos), { enabled: false, desligou: false });
  assert.deepEqual(feito, ["gravar true", "gravar false", "desligar"]);
});

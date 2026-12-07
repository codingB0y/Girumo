import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import type { OrigemDaVisita } from "@/lib/chat/tipos";

import { ErroDeConclusao, abrirSessao, concluirSessao, lerSessao, marcarEvento, registrarPasso } from "./chat-sessions";

/** O cliente real do Supabase contra um PostgREST de mentira (molde de `rastreio-pedidos.test.ts`). */

type Chamada = { metodo: string; url: URL; corpo: unknown };
type Resposta = { status: number; corpo?: unknown };

const chamadas: Chamada[] = [];
let responder: (c: Chamada) => Resposta = () => ({ status: 500, corpo: { message: "sem resposta" } });

const postgrest = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const chamada: Chamada = {
      metodo: req.method ?? "",
      url: new URL(req.url ?? "/", "http://postgrest.falso"),
      corpo: bruto ? JSON.parse(bruto) : undefined,
    };
    chamadas.push(chamada);
    const { status, corpo } = responder(chamada);
    if (corpo !== undefined) res.setHeader("Content-Type", "application/json");
    res.statusCode = status;
    res.end(corpo === undefined ? undefined : JSON.stringify(corpo));
  });
});

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  const { port } = postgrest.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => {
  postgrest.close();
});
beforeEach(() => {
  chamadas.length = 0;
});

const filtros = (url: URL) => Object.fromEntries([...url.searchParams].filter(([chave]) => chave !== "select"));
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SESSAO = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";

const ORIGEM: OrigemDaVisita = {
  pagina: "https://loja-exemplo.com.br/atendimento",
  entrada: "https://loja-exemplo.com.br/?utm_source=ig",
  referrer: "https://l.instagram.com/",
  utm: { source: "ig", medium: "paid", campaign: "C1", content: "A1", term: "S1" },
  fbclid: "IwAR0exemplo",
  gclid: null,
  fbc: "fb.1.1765022400000.IwAR0exemplo",
  fbp: "fb.1.1765022400000.1234567890",
};
const LINHA = {
  id: SESSAO,
  tenant_id: "loja-a",
  flow_id: "chat-1",
  flow_version: 3,
  status: "aberta",
  event_id: "ev-1",
  context: "Kit Verão",
  page_url: ORIGEM.pagina,
  entry_url: ORIGEM.entrada,
  referrer: ORIGEM.referrer,
  utm_source: "ig",
  utm_medium: "paid",
  utm_campaign: "C1",
  utm_content: "A1",
  utm_term: "S1",
  fbclid: ORIGEM.fbclid,
  gclid: null,
  fbc: ORIGEM.fbc,
  fbp: ORIGEM.fbp,
};

const EVENTO = "5f0c1e2d-3b4a-4c5d-8e6f-7a8b9c0d1e2f";

test("abrirSessao grava a loja, a versão e a origem, e lê de volta o event_id que o banco gerou; nenhum valor de campo", async () => {
  responder = () => ({ status: 201, corpo: { id: SESSAO, event_id: EVENTO } });

  const aberta = await abrirSessao({
    tenantId: "loja-a",
    flowId: "chat-1",
    versao: 3,
    estado: "aberta",
    escolhas: { p1: "loja" },
    preenchidos: ["n1"],
    ultimoNo: "p2",
    fim: null,
    motivo: null,
    contexto: "Kit Verão",
    origem: ORIGEM,
    site: "https://loja-exemplo.com.br",
  });

  assert.deepEqual(aberta, { id: SESSAO, eventId: EVENTO });
  const [{ metodo, url, corpo }] = chamadas;
  assert.deepEqual([metodo, url.pathname], ["POST", "/rest/v1/chat_sessions"]);
  assert.equal(url.searchParams.get("select"), "id,event_id");
  // Sem `event_id` no corpo: quem gera é o default da coluna.
  assert.deepEqual(corpo, {
    tenant_id: "loja-a",
    flow_id: "chat-1",
    flow_version: 3,
    status: "aberta",
    answers: { p1: "loja" },
    filled: ["n1"],
    last_node: "p2",
    end_node: null,
    reason: null,
    context: "Kit Verão",
    page_url: ORIGEM.pagina,
    entry_url: ORIGEM.entrada,
    referrer: ORIGEM.referrer,
    utm_source: "ig",
    utm_medium: "paid",
    utm_campaign: "C1",
    utm_content: "A1",
    utm_term: "S1",
    fbclid: ORIGEM.fbclid,
    gclid: null,
    fbc: ORIGEM.fbc,
    fbp: ORIGEM.fbp,
    embed_origin: "https://loja-exemplo.com.br",
    ended_at: null,
  });
});

test("abrirSessao já desqualificada fecha a conversa com o motivo", async () => {
  responder = () => ({ status: 201, corpo: { id: SESSAO, event_id: EVENTO } });
  await abrirSessao({
    tenantId: "loja-a", flowId: "chat-1", versao: 3, estado: "desqualificado", escolhas: { p1: "casa" }, preenchidos: [],
    ultimoNo: "f2", fim: "f2", motivo: "Só pra família", contexto: null, origem: ORIGEM, site: null,
  });
  const gravado = chamadas[0].corpo as Record<string, unknown>;
  assert.deepEqual([gravado.status, gravado.end_node, gravado.reason], ["desqualificado", "f2", "Só pra família"]);
  assert.match(String(gravado.ended_at), ISO);
});

test("lerSessao entra só pelo id e devolve a loja e a origem; id que não é uuid nem consulta", async () => {
  responder = () => ({ status: 200, corpo: [LINHA] });
  assert.deepEqual(await lerSessao(SESSAO), {
    id: SESSAO, tenantId: "loja-a", flowId: "chat-1", versao: 3, estado: "aberta", eventId: "ev-1", contexto: "Kit Verão", origem: ORIGEM,
  });
  assert.deepEqual(filtros(chamadas[0].url), { id: `eq.${SESSAO}` });

  responder = () => ({ status: 200, corpo: [] });
  assert.equal(await lerSessao(SESSAO), null);

  chamadas.length = 0;
  assert.equal(await lerSessao("teste"), null);
  assert.equal(await lerSessao(`${SESSAO}' or 1=1`), null);
  assert.equal(chamadas.length, 0);
});

test("registrarPasso: com a loja, só em sessão aberta, e diz se gravou", async () => {
  responder = () => ({ status: 200, corpo: [{ id: SESSAO }] });
  const passo = { estado: "aberta" as const, escolhas: { p1: "loja", p2: "sim" }, preenchidos: ["n1"], ultimoNo: "p3", fim: null, motivo: null };
  assert.equal(await registrarPasso("loja-a", SESSAO, passo), true);
  const [{ metodo, url, corpo }] = chamadas;
  assert.equal(metodo, "PATCH");
  assert.deepEqual(filtros(url), { tenant_id: "eq.loja-a", id: `eq.${SESSAO}`, status: "eq.aberta" });
  const gravado = corpo as Record<string, unknown>;
  assert.deepEqual(Object.keys(gravado).sort(), ["answers", "end_node", "filled", "last_node", "reason", "status", "updated_at"]);
  assert.match(String(gravado.updated_at), ISO);

  responder = () => ({ status: 200, corpo: [] });
  assert.equal(await registrarPasso("loja-b", SESSAO, passo), false, "sessão de outra loja ou já fechada: nada gravado");
});

test("registrarPasso desqualificado grava o fim, o motivo e a hora", async () => {
  responder = () => ({ status: 200, corpo: [{ id: SESSAO }] });
  await registrarPasso("loja-a", SESSAO, { estado: "desqualificado", escolhas: { p1: "casa" }, preenchidos: [], ultimoNo: "f2", fim: "f2", motivo: "Só pra família" });
  const gravado = chamadas[0].corpo as Record<string, unknown>;
  assert.deepEqual([gravado.status, gravado.end_node, gravado.reason], ["desqualificado", "f2", "Só pra família"]);
  assert.match(String(gravado.ended_at), ISO);
});

test("marcarEvento: uma coluna por evento, só se ainda nula, só em sessão qualificada, sempre com a loja", async () => {
  responder = () => ({ status: 204 });
  const colunas = { whatsapp: "whatsapp_clicked_at", pixel: "pixel_fired_at", capi: "lead_capi_at" } as const;
  for (const evento of ["whatsapp", "pixel", "capi"] as const) {
    chamadas.length = 0;
    await marcarEvento("loja-a", SESSAO, evento);
    const [{ metodo, url, corpo }] = chamadas;
    assert.equal(metodo, "PATCH");
    assert.deepEqual(filtros(url), { tenant_id: "eq.loja-a", id: `eq.${SESSAO}`, status: "eq.qualificado", [colunas[evento]]: "is.null" });
    // Sem trigger no banco: o carimbo leva `updated_at` junto, e mais nada.
    assert.deepEqual(Object.keys(corpo as object).sort(), [colunas[evento], "updated_at"].sort());
    assert.equal((corpo as Record<string, string>)[colunas[evento]], (corpo as Record<string, string>).updated_at);
  }
});

const CONCLUSAO = {
  whatsapp: "+5511900000000",
  emailHash: "a".repeat(64),
  campos: { nome: "Ana", textos: { t1: "Quero o kit de verão" }, email: true as const },
  escolhas: { p1: "loja" },
  preenchidos: ["n1", "w1"],
  fim: "f1",
  etiqueta: "quente",
  codigo: "AT-Q",
  trackedLinkId: null,
};

test("concluirSessao chama a RPC com a loja e devolve o cadastro (linha única de `returns table`)", async () => {
  responder = () => ({ status: 200, corpo: [{ capture_id: "cad-1", novo: true }] });
  assert.deepEqual(await concluirSessao("loja-a", SESSAO, CONCLUSAO), { captureId: "cad-1", novo: true });
  const [{ metodo, url, corpo }] = chamadas;
  assert.deepEqual([metodo, url.pathname], ["POST", "/rest/v1/rpc/chat_concluir"]);
  assert.deepEqual(corpo, {
    p_tenant: "loja-a",
    p_sessao: SESSAO,
    p_whatsapp: "+5511900000000",
    p_email_hash: "a".repeat(64),
    p_campos: { nome: "Ana", textos: { t1: "Quero o kit de verão" }, email: true },
    p_respostas: { p1: "loja" },
    p_preenchidos: ["n1", "w1"],
    p_fim: "f1",
    p_etiqueta: "quente",
    p_codigo: "AT-Q",
    p_tracked_link: null,
  });

  responder = () => ({ status: 200, corpo: [{ capture_id: "cad-1", novo: false }] });
  assert.deepEqual(await concluirSessao("loja-a", SESSAO, CONCLUSAO), { captureId: "cad-1", novo: false });

  // Cadastro apagado depois da conclusão (FK `on delete set null`): a RPC devolve nulo e não recria.
  responder = () => ({ status: 200, corpo: [{ capture_id: null, novo: false }] });
  assert.deepEqual(await concluirSessao("loja-a", SESSAO, CONCLUSAO), { captureId: null, novo: false });
});

test("concluirSessao: as recusas da RPC viram ErroDeConclusao; o resto sobe como erro comum", async () => {
  const erro = (message: string) => () => ({ status: 400, corpo: { code: "P0001", message, details: null, hint: null } });

  responder = erro("sessao_desqualificada");
  await assert.rejects(() => concluirSessao("loja-a", SESSAO, CONCLUSAO), (e: unknown) => e instanceof ErroDeConclusao && e.motivo === "sessao_desqualificada");

  responder = erro("sessao_nao_encontrada");
  await assert.rejects(() => concluirSessao("loja-b", SESSAO, CONCLUSAO), (e: unknown) => e instanceof ErroDeConclusao && e.motivo === "sessao_nao_encontrada");

  responder = erro("whatsapp_invalido");
  await assert.rejects(() => concluirSessao("loja-a", SESSAO, CONCLUSAO), (e: unknown) => e instanceof ErroDeConclusao && e.motivo === "whatsapp_invalido");

  responder = erro("deadlock detected");
  await assert.rejects(() => concluirSessao("loja-a", SESSAO, CONCLUSAO), (e: unknown) => !(e instanceof ErroDeConclusao) && /deadlock/.test((e as Error).message));

  responder = () => ({ status: 200, corpo: [] });
  await assert.rejects(() => concluirSessao("loja-a", SESSAO, CONCLUSAO), /não devolveu linha/);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import type { EstadoDoGoogleAds } from "./contrato";
import { apagarConexaoDaRota, estadoDaRota, iniciarDaRota, lojaDoGoogleAdsNoPainel, retornoDaRota, type DepsRotas } from "./rotas";

const FLOW = "11111111-1111-4111-8111-111111111111";
const APP = "https://app.girumo.com.br";

type Espiao = { iniciados: unknown[]; desconectados: string[]; retornos: Array<{ url: string; cookie: string | null }> };

function montar(sobre: Partial<DepsRotas> = {}): { deps: DepsRotas; e: Espiao } {
  const e: Espiao = { iniciados: [], desconectados: [], retornos: [] };
  const deps: DepsRotas = {
    contexto: async () => ({ tenantId: "loja-a", actor: "user", role: "owner", authUserId: "usuario-1", actorUserId: "usuario-1", modules: [] }),
    lojaDoChat: async () => ({ tenantId: "loja-a", userId: "usuario-1" }),
    iniciar: async (ctx) => (e.iniciados.push(ctx), { status: 200, corpo: { url: "https://accounts.google.com/x" }, cookie: "googleads_oauth_state=abc; Path=/api/integracoes/google-ads" }),
    concluir: async (url, cookie) => (e.retornos.push({ url: url.toString(), cookie }), { motivo: "conectado", flowId: FLOW }),
    desconectar: async (t) => void e.desconectados.push(t),
    estado: async (): Promise<EstadoDoGoogleAds> => ({ disponivel: true, conexao: null }),
    appUrl: () => APP,
    ...sobre,
  };
  return { deps, e };
}

const post = (corpo?: string) =>
  new Request(`${APP}/api/integracoes/google-ads/conectar`, { method: "POST", body: corpo, headers: { "content-type": "application/json" } });
const get = (u = "/api/integracoes/google-ads") => new Request(`${APP}${u}`);
const naoAutenticado = async () => {
  throw new Response("Não autenticado.", { status: 401 });
};

test("conectar: sem login 401, papel sem permissão 403, sem usuário 403", async () => {
  assert.equal((await iniciarDaRota(post(), montar({ contexto: naoAutenticado }).deps)).status, 401);
  for (const role of ["operator", "seller", null] as const) {
    const m = montar({ contexto: async () => ({ tenantId: "loja-a", actor: "user", role, authUserId: "u", actorUserId: "u", modules: [] }) });
    assert.equal((await iniciarDaRota(post(), m.deps)).status, 403, String(role));
    assert.equal(m.e.iniciados.length, 0);
  }
  const m = montar({ contexto: async () => ({ tenantId: "loja-a", actor: "user", role: "owner", authUserId: null, actorUserId: null, modules: [] }) });
  assert.equal((await iniciarDaRota(post(), m.deps)).status, 403);
});

test("conectar: devolve url + cookie, no-store, e repassa o chat", async () => {
  const m = montar();
  const r = await iniciarDaRota(post(JSON.stringify({ chat: FLOW })), m.deps);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { url: "https://accounts.google.com/x" });
  assert.match(r.headers.get("set-cookie")!, /^googleads_oauth_state=/);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(m.e.iniciados, [{ tenantId: "loja-a", userId: "usuario-1", flowId: FLOW }]);
});

test("conectar: corpo vazio vale (sem chat); corpo malformado ou chat que não é texto é 400", async () => {
  let m = montar();
  assert.equal((await iniciarDaRota(post(""), m.deps)).status, 200);
  assert.deepEqual(m.e.iniciados, [{ tenantId: "loja-a", userId: "usuario-1", flowId: null }]);
  m = montar();
  assert.equal((await iniciarDaRota(post("{nao json"), m.deps)).status, 400);
  assert.equal((await iniciarDaRota(post(JSON.stringify({ chat: 5 })), m.deps)).status, 400);
  assert.equal(m.e.iniciados.length, 0);
});

test("conectar: o status da regra passa adiante (403 loja sem chat, 404 chat de outra loja, 503)", async () => {
  for (const status of [403, 404, 429, 503]) {
    const m = montar({ iniciar: async () => ({ status, corpo: { error: "x" } }) });
    const r = await iniciarDaRota(post(), m.deps);
    assert.equal(r.status, status);
    assert.equal(r.headers.get("set-cookie"), null);
  }
});

test("conectar: erro inesperado é 500 com mensagem fixa", async () => {
  const m = montar({
    iniciar: async () => {
      throw new Error("segredo-vazado");
    },
  });
  const antes = console.error;
  const logs: string[] = [];
  console.error = (...a: unknown[]) => void logs.push(a.join(" "));
  try {
    const r = await iniciarDaRota(post(), m.deps);
    assert.equal(r.status, 500);
    assert.ok(!JSON.stringify(await r.json()).includes("segredo-vazado"));
  } finally {
    console.error = antes;
  }
  assert.ok(!logs.join(" ").includes("segredo-vazado"));
});

test("retorno: sempre 302, apaga o cookie; com chat vai para o chat, sem chat para as configurações", async () => {
  let m = montar();
  let r = await retornoDaRota(get("/api/integracoes/google-ads/retorno?code=c&state=s"), m.deps);
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), `${APP}/painel/chat-do-site/${FLOW}?aba=instalar&googleads=conectado`);
  assert.match(r.headers.get("set-cookie")!, /^googleads_oauth_state=; Path=\/api\/integracoes\/google-ads; .*Max-Age=0$/);
  assert.equal(r.headers.get("cache-control"), "no-store");

  m = montar({ concluir: async () => ({ motivo: "recusado", flowId: null }) });
  r = await retornoDaRota(get("/api/integracoes/google-ads/retorno?error=access_denied"), m.deps);
  assert.equal(r.headers.get("location"), `${APP}/painel/configuracoes?secao=integracoes&googleads=recusado`);
});

test("retorno: o cookie do state é lido do header e nada da query vira destino", async () => {
  const m = montar();
  const req = new Request(`${APP}/api/integracoes/google-ads/retorno?code=c&state=s&next=https://evil.example&redirect=//evil.example&flow=x`, {
    headers: { cookie: "outro=1; googleads_oauth_state=valor-do-state" },
  });
  const r = await retornoDaRota(req, m.deps);
  assert.equal(m.e.retornos[0].cookie, "valor-do-state");
  const loc = r.headers.get("location")!;
  assert.ok(loc.startsWith(`${APP}/painel/`));
  assert.ok(!loc.includes("evil"));
});

test("retorno: flowId que não é uuid cai no caminho fixo; erro inesperado vira motivo erro", async () => {
  let m = montar({ concluir: async () => ({ motivo: "conectado", flowId: "../../admin" }) });
  let r = await retornoDaRota(get("/api/integracoes/google-ads/retorno"), m.deps);
  assert.equal(r.headers.get("location"), `${APP}/painel/configuracoes?secao=integracoes&googleads=conectado`);

  m = montar({
    concluir: async () => {
      throw new Error("code-secreto");
    },
  });
  const antes = console.error;
  const logs: string[] = [];
  console.error = (...a: unknown[]) => void logs.push(a.join(" "));
  try {
    r = await retornoDaRota(get("/api/integracoes/google-ads/retorno?code=code-secreto"), m.deps);
  } finally {
    console.error = antes;
  }
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), `${APP}/painel/configuracoes?secao=integracoes&googleads=erro`);
  assert.ok(!logs.join(" ").includes("code-secreto"));
});

test("estado: sem login, papel sem acesso ao chat e loja sem chat vêm da guarda do painel; resposta nunca traz token", async () => {
  const recusa = new Response("{}", { status: 403 });
  let r = await estadoDaRota(get(), montar({ lojaDoChat: async () => recusa }).deps);
  assert.equal(r.status, 403);

  const conexao = { status: "ativa" as const, email: "pessoa@exemplo.com.br", conta: null, conectadaPorMim: true, leGasto: true, contasComListas: [] };
  const m = montar({ estado: async () => ({ disponivel: true, conexao }) });
  r = await estadoDaRota(get(), m.deps);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { disponivel: true, conexao });
});

test("estado: abre para quem edita, com o chat ou a Jornada; loja sem nenhum dos dois leva 403 chat_disabled", async () => {
  const loja = { tenantId: "loja-a", userId: "usuario-1" };
  const abrir = (liberado: boolean) =>
    estadoDaRota(get(), montar({ lojaDoChat: (req) => lojaDoGoogleAdsNoPainel(req, { loja: async () => loja, liberado: async (t) => t === "loja-a" && liberado }) }).deps);
  assert.equal((await abrir(true)).status, 200);
  const fechada = await abrir(false);
  assert.equal(fechada.status, 403);
  assert.equal(((await fechada.json()) as { code: string }).code, "chat_disabled");

  // O papel recusado sai como veio, sem olhar a liberação.
  const recusa = new Response("Sem permissão para esta ação.", { status: 403 });
  assert.equal(await lojaDoGoogleAdsNoPainel(get(), { loja: async () => recusa, liberado: async () => assert.fail("não era para olhar") }), recusa);
});

test("desconectar: sem login 401, sem permissão 403, ok apaga só a loja do contexto (sem guarda de chat)", async () => {
  assert.equal((await apagarConexaoDaRota(get(), montar({ contexto: naoAutenticado }).deps)).status, 401);
  let m = montar({ contexto: async () => ({ tenantId: "loja-a", actor: "user", role: "operator", authUserId: "u", actorUserId: "u", modules: [] }) });
  assert.equal((await apagarConexaoDaRota(get(), m.deps)).status, 403);
  assert.equal(m.e.desconectados.length, 0);

  m = montar();
  const r = await apagarConexaoDaRota(get(), m.deps);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.deepEqual(m.e.desconectados, ["loja-a"]);
});

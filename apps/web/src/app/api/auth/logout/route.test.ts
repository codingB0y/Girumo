import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test, type TestContext } from "node:test";

import { noPedido } from "@/test/pedido-do-next";
import { filtrar, type Linha } from "@/test/postgrest-filtrante";

/** Quem cai quando alguém toca em "Sair", com e sem a troca do admin, contra um Supabase de mentira que guarda os cortes. */

const DONA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const LOJA = "11111111-1111-4111-8111-111111111111";
const memberships = [{ tenant_id: LOJA, user_id: DONA, role: "owner", modules: [], accepted_at: "2026-10-01T00:00:00Z", created_at: "2026-10-01T00:00:00Z" }];
const LOJA_DA_PLATAFORMA = "00000000-0000-0000-0000-000000000001";
let cortes: Linha[] = [];
/** O que `logs` aceitou, na ordem. */
let logs: Linha[] = [];
/** O erro com que o banco recusa a escrita nesta tabela, ou `null`. Vale até o fim do teste. */
let recusar: (tabela: string, linha: Linha) => { code: string; message: string } | null = () => null;

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const responder = (status: number, corpo: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(corpo));
    };
    if (url.pathname === "/rest/v1/session_revocations") {
      if (req.method === "GET") return responder(200, filtrar(cortes, url));
      const linha = JSON.parse(bruto) as Linha;
      const recusa = recusar("session_revocations", linha);
      if (recusa) return responder(400, recusa);
      cortes = [...cortes.filter((c) => c.auth_user_id !== linha.auth_user_id), linha];
      return responder(201, [linha]);
    }
    if (url.pathname === "/rest/v1/logs" && req.method === "POST") {
      const linha = JSON.parse(bruto) as Linha;
      const recusa = recusar("logs", linha);
      if (recusa) return responder(400, recusa);
      logs.push(linha);
      return responder(201, null);
    }
    if (url.pathname === "/rest/v1/memberships") return responder(200, filtrar(memberships, url));
    if (url.pathname === "/rest/v1/platform_admins") return responder(200, filtrar([{ auth_user_id: ADMIN }], url));
    if (url.pathname === "/rest/v1/rpc/record_access") return responder(200, null);
    if (url.pathname.startsWith("/auth/v1/admin/users/")) return responder(200, { id: DONA, email: "dona@loja.test" });
    responder(500, { message: `inesperado: ${url.pathname}` });
  });
});

let auth: typeof import("@/lib/auth");
let sair: () => Promise<Response>;

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  process.env.AUTH_SECRET ??= "segredo-do-teste";
  auth = await import("@/lib/auth");
  sair = (await import("./route")).POST;
});
after(() => {
  supabase.closeAllConnections();
  supabase.close();
});
beforeEach(() => {
  cortes = [];
  logs = [];
  recusar = () => null;
});

/** Toca em "Sair" com estes cookies e devolve os que sobraram no navegador. */
async function tocarEmSair(cookie: string): Promise<string[]> {
  const { cookies } = await import("next/headers");
  const { r } = await noPedido(new Headers({ cookie }), async () => {
    assert.equal((await sair()).status, 200);
    return (await cookies()).getAll().map((c) => c.name);
  });
  return r;
}

/** O que os dois resolvedores respondem a este cookie: a loja (ou a recusa) e a pessoa. */
async function usar(sessao: string): Promise<[string | number, string | null]> {
  const { getTenantContext } = await import("@/lib/supabase/tenant-context");
  const { claimsFromSessionToken } = await import("@/lib/session");
  const headers = new Headers({ cookie: `dz_session=${sessao}` });
  const { r } = await noPedido(headers, () =>
    getTenantContext(new Request("http://girumo.test/api/groups", { headers })).then((c) => c.tenantId, (e: Response) => e.status),
  );
  return [r, (await claimsFromSessionToken(sessao))?.authUserId ?? null];
}

/** Os cookies de um minuto atrás: o corte tem 1 s de folga, e o teste não espera. */
async function deUmMinutoAtras<T>(assinar: () => Promise<T>): Promise<T> {
  const agora = Date.now;
  Date.now = () => agora() - 60_000;
  try {
    return await assinar();
  } finally {
    Date.now = agora;
  }
}
const sessaoDe = (quem: string, impersonatedBy: string | null = null) => deUmMinutoAtras(() => auth.signSession(quem, impersonatedBy ? { impersonatedBy, tenantId: LOJA } : null));

test("sair no lugar da dona derruba a troca e o admin, e ela continua dentro no aparelho dela", async () => {
  const [troca, daDona, doAdmin] = [await sessaoDe(DONA, ADMIN), await sessaoDe(DONA), await sessaoDe(ADMIN)];
  assert.deepEqual(await usar(troca), [LOJA, DONA]);

  assert.deepEqual(await tocarEmSair(`dz_session=${troca}; dz_impersonate=qualquer; outro=fica`), ["outro"]);

  assert.deepEqual(cortes.map((c) => c.auth_user_id), [ADMIN]);
  assert.deepEqual(await usar(daDona), [LOJA, DONA]);
  assert.deepEqual(await usar(troca), [401, null]);
  assert.deepEqual(await usar(doAdmin), [401, null]);
});

test("a troca também cai quando a dona encerra as sessões dela", async () => {
  const [troca, daDona] = [await sessaoDe(DONA, ADMIN), await sessaoDe(DONA)];
  assert.deepEqual(await tocarEmSair(`dz_session=${daDona}`), []);
  assert.deepEqual(cortes.map((c) => c.auth_user_id), [DONA]);
  assert.deepEqual(await usar(daDona), [401, null]);
  assert.deepEqual(await usar(troca), [401, null]);
});

test("sair sem sessão válida apaga os dois cookies e não encerra a sessão de ninguém", async () => {
  for (const sessao of ["", "dz_session=conteudo.adulterado; "]) {
    assert.deepEqual(await tocarEmSair(`${sessao}dz_impersonate=qualquer`), []);
  }
  assert.deepEqual(cortes, []);
});

test("sair com um cookie já encerrado não derruba quem entrou de novo depois", async () => {
  for (const [velho, dono] of [[await sessaoDe(DONA), DONA], [await sessaoDe(DONA, ADMIN), ADMIN]] as const) {
    const corte = { auth_user_id: dono, revoked_before: new Date(Date.now() - 30_000).toISOString() };
    cortes = [corte];
    assert.deepEqual(await tocarEmSair(`dz_session=${velho}`), []);
    assert.deepEqual(cortes, [corte]);
  }
});

test("a dona trocou a senha no meio da troca: o sair do admin ainda encerra as sessões dele", async () => {
  const troca = await sessaoDe(DONA, ADMIN);
  cortes = [{ auth_user_id: DONA, revoked_before: new Date().toISOString() }];
  await tocarEmSair(`dz_session=${troca}`);
  assert.deepEqual(cortes.map((c) => c.auth_user_id), [DONA, ADMIN]);
});

test("a troca encerrada em outro aparelho some inteira deste navegador na próxima chamada", async () => {
  const { cookies } = await import("next/headers");
  const { getTenantContext } = await import("@/lib/supabase/tenant-context");
  const headers = new Headers({ cookie: `dz_session=${await sessaoDe(DONA, ADMIN)}; dz_impersonate=qualquer` });
  cortes = [{ auth_user_id: ADMIN, revoked_before: new Date().toISOString() }];
  const { r } = await noPedido(headers, async () => {
    await assert.rejects(getTenantContext(new Request("http://girumo.test/api/groups", { headers })));
    return (await cookies()).getAll();
  });
  assert.deepEqual(r, []);
});

const FIM = {
  tenant_id: LOJA,
  actor_user_id: ADMIN,
  level: "info",
  event: "admin.impersonate.end",
  message: "Admin saiu da conta no lugar da loja",
  metadata: { admin_user_id: ADMIN, via: "sair" },
};
const foraDoAr = { code: "57014", message: "canceling statement due to statement timeout" };

test("sair no lugar da loja grava o fim na loja da troca, em nome do admin, uma vez só", async () => {
  const troca = await sessaoDe(DONA, ADMIN);
  await tocarEmSair(`dz_session=${troca}; dz_impersonate=qualquer`);
  assert.deepEqual(logs, [FIM]);
  // O mesmo cookie de novo: a troca já acabou.
  await tocarEmSair(`dz_session=${troca}; dz_impersonate=qualquer`);
  assert.deepEqual(logs, [FIM]);
});

test("fora da troca, ou com um cookie sem assinatura válida, sair não grava nada em logs", async () => {
  const [corpo] = (await sessaoDe(DONA, ADMIN)).split(".");
  for (const sessao of [await sessaoDe(DONA), await sessaoDe(ADMIN), `${corpo}.adulterado`, ""]) {
    await tocarEmSair(`dz_session=${sessao}; dz_impersonate=qualquer`);
  }
  assert.deepEqual(logs, []);
});

test("a pessoa encerrou as sessões dela no meio: o sair do admin ainda grava o fim", async () => {
  const troca = await sessaoDe(DONA, ADMIN);
  cortes = [{ auth_user_id: DONA, revoked_before: new Date().toISOString() }];
  await tocarEmSair(`dz_session=${troca}`);
  assert.deepEqual(logs, [FIM]);
});

test("o fim que não grava não prende o admin: os cookies saem e o motivo fica no log do servidor", async (t: TestContext) => {
  const avisos = t.mock.method(console, "error", () => {});
  recusar = (tabela) => (tabela === "logs" ? foraDoAr : null);
  assert.deepEqual(await tocarEmSair(`dz_session=${await sessaoDe(DONA, ADMIN)}; dz_impersonate=qualquer`), []);
  assert.deepEqual(cortes.map((c) => c.auth_user_id), [ADMIN]);
  assert.equal(avisos.mock.callCount(), 1);
  assert.match(avisos.mock.calls[0].arguments.join(" "), /admin\.impersonate\.end sem registro: canceling statement/);
});

test("o cliente do banco lança em vez de devolver o erro: sair ainda responde 200 e apaga os cookies", async (t: TestContext) => {
  const avisos = t.mock.method(console, "error", () => {});
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  t.mock.method(getSupabaseAdmin(), "from", () => {
    throw new Error("sem banco");
  });
  assert.deepEqual(await tocarEmSair(`dz_session=${await sessaoDe(DONA, ADMIN)}; dz_impersonate=qualquer`), []);
  assert.match(String(avisos.mock.calls.at(-1)?.arguments.join(" ")), /admin\.impersonate\.end sem registro: .*sem banco/);
});

test("encerrar as sessões falhou: o fim é gravado do mesmo jeito", async (t: TestContext) => {
  t.mock.method(console, "error", () => {});
  recusar = (tabela) => (tabela === "session_revocations" ? foraDoAr : null);
  assert.deepEqual(await tocarEmSair(`dz_session=${await sessaoDe(DONA, ADMIN)}; dz_impersonate=qualquer`), []);
  assert.deepEqual(cortes, []);
  assert.deepEqual(logs, [FIM]);
});

test("a loja apagada no meio da troca: o fim vai para a loja da plataforma", async () => {
  recusar = (tabela, linha) =>
    tabela === "logs" && linha.tenant_id === LOJA
      ? { code: "23503", message: 'insert or update on table "logs" violates foreign key constraint "logs_tenant_id_fkey"' }
      : null;
  await tocarEmSair(`dz_session=${await sessaoDe(DONA, ADMIN)}`);
  assert.deepEqual(logs, [{ ...FIM, tenant_id: LOJA_DA_PLATAFORMA, metadata: { ...FIM.metadata, tenant_id: LOJA } }]);
});

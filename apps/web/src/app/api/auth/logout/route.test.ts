import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { noPedido } from "@/test/pedido-do-next";
import { filtrar, type Linha } from "@/test/postgrest-filtrante";

/** Quem cai quando alguém toca em "Sair", com e sem a troca do admin, contra um Supabase de mentira que guarda os cortes. */

const DONA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const LOJA = "11111111-1111-4111-8111-111111111111";
const memberships = [{ tenant_id: LOJA, user_id: DONA, role: "owner", modules: [], accepted_at: "2026-10-01T00:00:00Z", created_at: "2026-10-01T00:00:00Z" }];
let cortes: Linha[] = [];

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
      cortes = [...cortes.filter((c) => c.auth_user_id !== linha.auth_user_id), linha];
      return responder(201, [linha]);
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

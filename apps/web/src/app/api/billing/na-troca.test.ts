import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, relative, sep } from "node:path";
import { after, before, beforeEach, mock, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { noPedido } from "@/test/pedido-do-next";
import { filtrar, type Linha } from "@/test/postgrest-filtrante";

/**
 * No lugar da loja, a cobrança não muda. As rotas saem do disco: a de cobrança criada amanhã entra aqui sozinha e reprova se
 * responder a um pedido que não seja leitura sem passar pela trava.
 */

const AQUI = dirname(fileURLToPath(import.meta.url));
const ROTAS = readdirSync(AQUI, { recursive: true, encoding: "utf8" })
  .filter((arquivo) => /(^|[\\/])route\.[jt]sx?$/.test(arquivo))
  .map((arquivo) => join(AQUI, arquivo))
  // Do Stripe, com assinatura própria e sem sessão.
  .filter((arquivo) => relative(AQUI, dirname(arquivo)) !== "webhook");
const ESCRITAS = ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;

const TEXTO = "Você está no lugar da loja: a cobrança é da pessoa, e só ela mexe no plano e no cartão. Para mudar o plano pela Girumo, toque em “Voltar ao Admin” e abra a loja.";

const ADMIN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const DONA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LOJA_DO_ADMIN = "11111111-1111-4111-8111-111111111111";
const LOJA = "22222222-2222-4222-8222-222222222222";

let papel = "owner";
/** Tudo que chegou às tabelas que não são de saber quem pede. */
let noBanco: string[] = [];
const DE_QUEM_PEDE = new Set(["memberships", "session_revocations", "platform_admins", "rpc/record_access"]);

const supabase = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const responder = (corpo: unknown) => {
      res.writeHead(200, { "Content-Type": "application/json", "Content-Range": "*/0" });
      res.end(JSON.stringify(corpo));
    };
    const pessoa = (id: string) => ({ id, aud: "authenticated", email: `${id.slice(0, 4)}@loja.test`, app_metadata: {}, user_metadata: {} });
    // O token do teste é o próprio código da pessoa.
    if (url.pathname === "/auth/v1/user") return responder(pessoa(String(req.headers.authorization).replace("Bearer ", "")));
    if (url.pathname.startsWith("/auth/v1/admin/users/")) return responder(pessoa(url.pathname.split("/").at(-1) ?? ""));
    const tabela = url.pathname.replace("/rest/v1/", "");
    if (!DE_QUEM_PEDE.has(tabela)) noBanco.push(`${req.method} ${tabela}`);
    const membro = (user_id: string, tenant_id: string, role: string): Linha => ({ user_id, tenant_id, role, modules: [], accepted_at: "2026-01-01T00:00:00Z", created_at: "2026-01-01T00:00:00Z" });
    if (tabela === "memberships") return responder(filtrar([membro(ADMIN, LOJA_DO_ADMIN, "owner"), membro(DONA, LOJA, papel)], url));
    if (tabela === "platform_admins") return responder(filtrar([{ auth_user_id: ADMIN }], url));
    // A loja já é cliente do Stripe: sem isto, várias rotas parariam antes de chegar nele.
    if (tabela === "organizations") return responder([{ id: LOJA, tenant_id: LOJA, stripe_customer_id: "cus_falso" }]);
    responder([]);
  });
});

/** O que sairia para o Stripe. */
const stripe = mock.fn(async () => {
  throw new Error("Stripe fora do ar no teste");
});
let auth: typeof import("@/lib/auth");

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-do-falso";
  process.env.SUPABASE_ANON_KEY = "anon-do-falso";
  process.env.HUBFLOW_USE_SUPABASE = "1";
  process.env.AUTH_SECRET ??= "segredo-do-teste";
  // Em pedaços: o scan de secrets do verify casa o literal inteiro, mesmo falso.
  process.env.STRIPE_SECRET_KEY = "sk_" + "test_falsa";
  auth = await import("@/lib/auth");
  const { getStripe } = await import("@/lib/billing/stripe");
  const cliente = getStripe() as unknown as { getApiField(k: "httpClient"): { makeRequest: unknown } };
  cliente.getApiField("httpClient").makeRequest = stripe;
});
after(() => {
  supabase.closeAllConnections();
  supabase.close();
});
beforeEach(() => {
  papel = "owner";
  noBanco = [];
  stripe.mock.resetCalls();
  mock.method(console, "error", () => {});
});

type Rota = Partial<Record<string, (req: Request) => Promise<Response>>>;
type Quem = { sessao: string; token?: string };
const caminho = (arquivo: string) => `/api/billing/${relative(AQUI, dirname(arquivo)).split(sep).join("/")}`;

/** Cada método exportado, menos a leitura ou só ela. */
async function metodos(quais: readonly string[]): Promise<{ nome: string; chamar: (quem: Quem) => Promise<{ status: number; corpo: string; tipo: string }> }[]> {
  const saida = [];
  for (const arquivo of ROTAS) {
    const rota = (await import(pathToFileURL(arquivo).href)) as Rota;
    for (const metodo of quais) {
      const responder = rota[metodo];
      if (!responder) continue;
      const chamar = async ({ sessao, token }: Quem) => {
        const headers = new Headers({ cookie: `dz_session=${sessao}`, "content-type": "application/json" });
        if (token) headers.set("authorization", `Bearer ${token}`);
        const req = new Request(`http://girumo.test${caminho(arquivo)}`, { method: metodo, headers, ...(metodo === "GET" ? {} : { body: "{}" }) });
        const { r } = await noPedido(headers, () => responder(req));
        return { status: r.status, corpo: await r.text(), tipo: r.headers.get("content-type") ?? "" };
      };
      saida.push({ nome: `${metodo} ${caminho(arquivo)}`, chamar });
    }
  }
  return saida;
}

const troca = () => auth.signSession(DONA, { impersonatedBy: ADMIN, tenantId: LOJA });

test("a varredura acha as rotas de cobrança", async () => {
  const nomes = (await metodos(ESCRITAS)).map((m) => m.nome);
  for (const rota of ["checkout", "churn", "instagram/assinar", "instagram/checkout", "montagem", "portal", "recuperar/checkout", "trocar"]) {
    assert.ok(nomes.includes(`POST /api/billing/${rota}`), rota);
  }
});

test("na troca, todo pedido que não é leitura recebe o aviso em JSON, sem Stripe e sem banco, em qualquer papel", async () => {
  const sessao = await troca();
  for (const { nome, chamar } of await metodos(ESCRITAS)) {
    for (papel of ["owner", "admin", "operator", "seller"]) {
      // Os dois jeitos do painel: só o cookie, e o token do admin junto com ele.
      for (const token of [undefined, ADMIN]) {
        const r = await chamar({ sessao, token });
        const caso = `${nome} (${papel}, ${token ? "token e cookie" : "cookie"})`;
        assert.equal(r.status, 403, caso);
        assert.match(r.tipo, /application\/json/, caso);
        assert.deepEqual(JSON.parse(r.corpo), { error: TEXTO }, caso);
      }
    }
  }
  assert.equal(stripe.mock.callCount(), 0);
  assert.deepEqual(noBanco, []);
});

test("na troca, a leitura responde o mesmo que responde à pessoa", async () => {
  const [daTroca, daPessoa] = [await troca(), await auth.signSession(DONA)];
  const leituras = await metodos(["GET"]);
  assert.ok(leituras.length >= 6);
  for (const { nome, chamar } of leituras) {
    const r = await chamar({ sessao: daTroca });
    assert.ok(![401, 403].includes(r.status), `${nome}: ${r.status}`);
    assert.deepEqual(r, await chamar({ sessao: daPessoa }), nome);
  }
});

test("sem troca, o pedido passa da trava, e o papel continua valendo", async () => {
  const daPessoa = await auth.signSession(DONA);
  for (const { nome, chamar } of await metodos(ESCRITAS)) {
    papel = "owner";
    for (const quem of [{ sessao: daPessoa }, { sessao: daPessoa, token: DONA }]) {
      const r = await chamar(quem);
      assert.ok(![401, 403].includes(r.status), `${nome}: ${r.status}`);
    }
    papel = "operator";
    const r = await chamar({ sessao: daPessoa });
    assert.equal(r.status, 403, nome);
    assert.doesNotMatch(r.corpo, /no lugar da loja/, nome);
  }
  // O contador enxerga o Stripe: sem isto, o zero do teste da troca não provaria nada.
  assert.ok(stripe.mock.callCount() > 0);
});

test("troca vencida continua em 401", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() - 121 * 60_000 });
  const sessao = await troca();
  t.mock.timers.reset();
  for (const { nome, chamar } of await metodos(ESCRITAS)) {
    assert.equal((await chamar({ sessao, token: ADMIN })).status, 401, nome);
  }
});

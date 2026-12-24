import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";
import dns from "node:dns/promises";

import { DELETE, POST } from "./route";
import { POST as VERIFICAR } from "./verificar/route";

/**
 * As rotas de domínio contra um Supabase e uma Vercel de mentira, para o caso em que o cadastro muda enquanto uma
 * chamada ainda está no ar. O banco obedece aos filtros `eq` e a um domínio por conta. Nada sai da máquina.
 */

type Linha = Record<string, unknown> & { id: string; tenant_id: string; hostname: string; status: string };

const ANTIGO = "links.loja-exemplo.com.br";
const NOVO = "links.outra-exemplo.com.br";

let linhas: Linha[] = [];
let criadas = 0;
let aoRemoverDaVercel: (() => Promise<void>) | null = null;

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (p: Buffer) => (bruto += p));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const responder = (status: number, corpo: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(corpo));
    };
    if (url.pathname === "/auth/v1/user") return responder(200, { id: "usuario-1", email: "dono@loja.test" });
    if (url.pathname === "/rest/v1/memberships") return responder(200, [{ tenant_id: "loja-a", role: "owner" }]);
    if (url.pathname !== "/rest/v1/custom_domains") return responder(500, { message: `inesperado: ${url.pathname}` });

    const objeto = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
    if (req.method === "POST") {
      const nova = { id: `id-${++criadas}`, last_error: null, checked_at: null, verified_at: null, ...JSON.parse(bruto) } as Linha;
      if (linhas.some((l) => l.tenant_id === nova.tenant_id)) {
        return responder(409, { code: "23505", message: "duplicate key", details: null, hint: null });
      }
      linhas.push(nova);
      return responder(201, objeto ? nova : [nova]);
    }
    const achadas = linhas.filter((l) =>
      [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(l[k]) === v.slice(3)),
    );
    if (req.method === "PATCH") for (const l of achadas) Object.assign(l, JSON.parse(bruto));
    if (req.method === "DELETE") linhas = linhas.filter((l) => !achadas.includes(l));
    return responder(200, achadas);
  });
});

const fetchDeVerdade = globalThis.fetch;
/** Só a Vercel é trocada; o Supabase falso passa pelo fetch de verdade, em 127.0.0.1. */
async function fetchFalso(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "127.0.0.1") return fetchDeVerdade(input, init);
  assert.equal(url.hostname, "api.vercel.com");
  if (init?.method === "DELETE") await aoRemoverDaVercel?.();
  if (url.pathname.endsWith("/config")) return Response.json({ misconfigured: false });
  return Response.json({ name: ANTIGO, verified: true });
}

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-falsa";
  process.env.SUPABASE_ANON_KEY = "chave-anon-falsa";
  process.env.HUBFLOW_USE_SUPABASE = "1";
  process.env.VERCEL_API_TOKEN = "token-de-teste";
  process.env.VERCEL_PROJECT_ID = "projeto-de-teste";
  globalThis.fetch = fetchFalso as typeof fetch;
});
after(() => {
  globalThis.fetch = fetchDeVerdade;
  supabase.close();
});
beforeEach(() => {
  linhas = [
    { id: "id-antigo", tenant_id: "loja-a", hostname: ANTIGO, verification_token: "tok", status: "pending", last_error: null, checked_at: null, verified_at: null },
  ];
  aoRemoverDaVercel = null;
});

function pedir(metodo: string, caminho: string, corpo?: unknown): Request {
  return new Request(`http://girumo.test/api/dominio${caminho}`, {
    method: metodo,
    headers: { authorization: "Bearer token-falso", "x-tenant-id": "loja-a", "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
}

async function trocarCadastro() {
  linhas = [];
  assert.equal((await POST(pedir("POST", "", { hostname: NOVO }))).status, 201);
}

/** Verifica o cadastro antigo, trocando-o enquanto o DNS "demora". */
async function verificarComTroca(txt: string) {
  const consulta = mock.method(dns, "resolveTxt", async () => {
    await trocarCadastro();
    return [[txt]];
  });
  try {
    return await VERIFICAR(pedir("POST", "/verificar"));
  } finally {
    consulta.mock.restore();
  }
}

for (const [caso, txt] of [["com o TXT certo", "girumo-verify=tok"], ["sem o TXT", "outro"]]) {
  test(`a verificação grava na linha que conferiu (${caso}): o cadastro novo segue pendente`, async () => {
    const resposta = await verificarComTroca(txt);

    assert.deepEqual(linhas.map((l) => [l.hostname, l.status, l.last_error]), [[NOVO, "pending", null]]);
    // A resposta é o estado atual, não o resultado do endereço antigo.
    assert.equal(resposta.status, 200);
    const corpo = await resposta.json();
    assert.equal(corpo.dominio.hostname, NOVO);
    assert.equal(corpo.dominio.status, "pending");
    assert.deepEqual(corpo.desafios, []);
  });
}

test("remover apaga a linha que leu: o cadastro que entrou no meio fica", async () => {
  Object.assign(linhas[0], { status: "active" });
  aoRemoverDaVercel = trocarCadastro;

  assert.equal((await DELETE(pedir("DELETE", ""))).status, 204);

  assert.deepEqual(linhas.map((l) => l.hostname), [NOVO]);
});

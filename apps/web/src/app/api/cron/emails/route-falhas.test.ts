import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";

import type { GET as RotaGet } from "./route";

/**
 * O aviso de post que falhou (Job 5) ao longo de dois dias, contra um Supabase e um Resend de mentira no mesmo
 * servidor local. O servidor guarda os avisos gravados e obedece aos filtros da consulta, como o banco faria.
 */

const CRON_SECRET = "segredo-do-cron-falso-com-24-caracteres";
const LOJA = "00000000-0000-4000-8000-000000000010";
const DONA = "00000000-0000-4000-8000-000000000001";

type Post = { tenant_id: string; name: string; error: string | null; updated_at: string };
type Aviso = { tenant_id: string; type: string; title: string; created_at: string };

let posts: Post[] = [];
let avisos: Aviso[] = [];
let assuntos: string[] = [];
let erroNosAvisos = false;
/** O que acontece enquanto o e-mail está saindo. */
let durante: () => void = () => undefined;

const servidor = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://falso");
    const corpo = bruto ? JSON.parse(bruto) : undefined;
    const filtro = (coluna: string) => url.searchParams.get(coluna)?.replace(/^(eq|gte)\./, "");
    const desde = (coluna: string, valor: string) => Date.parse(valor) >= Date.parse(filtro(coluna) ?? "1970-01-01");
    const responder = (dados: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(dados === undefined ? undefined : JSON.stringify(dados));
    };
    const tabela = url.pathname.replace("/rest/v1/", "");

    if (url.pathname === "/emails") {
      assuntos.push((corpo as { subject: string }).subject);
      durante();
      return responder({ id: `email-${assuntos.length}` });
    }
    if (url.pathname.startsWith("/auth/v1/admin/users/")) return responder({ id: DONA, email: "dona@loja-exemplo.com.br", user_metadata: { name: "Ana" } });
    if (tabela === "broadcasts") return responder(posts.filter((p) => desde("updated_at", p.updated_at)));
    if (tabela === "memberships") return responder([{ user_id: DONA }]);
    if (tabela === "notifications" && req.method === "POST") {
      avisos.push({ created_at: new Date().toISOString(), ...(corpo as Omit<Aviso, "created_at">) });
      return responder(undefined, 201);
    }
    if (tabela === "notifications") {
      if (erroNosAvisos) return responder({ message: "timeout" }, 500);
      return responder(
        avisos
          .filter((a) => a.tenant_id === filtro("tenant_id") && a.type === filtro("type") && desde("created_at", a.created_at))
          .sort((a, b) => (filtro("order") === "created_at.desc" ? Date.parse(b.created_at) - Date.parse(a.created_at) : 0))
          .slice(0, Number(url.searchParams.get("limit") ?? 1000)),
      );
    }
    if (tabela === "logs") return responder(undefined, 201);
    return responder([]);
  });
});

let GET: typeof RotaGet;

before(async () => {
  await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_URL = base;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.CRON_SECRET = CRON_SECRET;
  // O Resend lê o endereço ao carregar: os dois antes de qualquer import.
  process.env.RESEND_BASE_URL = base;
  process.env.RESEND_API_KEY = "re_chave_falsa";
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-28T11:07:30Z") });
  ({ GET } = await import("./route"));
});

after(() => {
  mock.timers.reset();
  servidor.close();
});

beforeEach(() => {
  posts = [];
  avisos = [];
  assuntos = [];
  erroNosAvisos = false;
  durante = () => undefined;
});

const falhou = (name: string, updated_at: string) => posts.push({ tenant_id: LOJA, name, error: null, updated_at });

/** Uma rodada do cron na hora dada; devolve quantos erros ela contou. */
async function rodar(hora: string): Promise<number> {
  mock.timers.setTime(Date.parse(hora));
  const resposta = await GET(new Request("http://girumo.test/api/cron/emails", { headers: { authorization: `Bearer ${CRON_SECRET}` } }));
  assert.equal(resposta.status, 200);
  return ((await resposta.json()) as { errors: number }).errors;
}

test("post já avisado ontem não volta no e-mail da manhã seguinte", async () => {
  falhou("Manhã", "2026-12-28T13:51:55Z");
  assert.equal(await rodar("2026-12-28T14:07:30Z"), 0);
  await rodar("2026-12-28T15:07:30Z");
  assert.deepEqual(assuntos, ["Sua mensagem não chegou nos grupos"]);

  await rodar("2026-12-29T11:07:30Z");
  assert.equal(assuntos.length, 1);
});

test("o que falhou depois do aviso de ontem entra no de hoje, sem o que já foi contado", async () => {
  falhou("Manhã A", "2026-12-28T13:51:55Z");
  falhou("Manhã B", "2026-12-28T13:53:35Z");
  await rodar("2026-12-28T14:07:30Z");
  falhou("Tarde", "2026-12-28T18:20:00Z");
  await rodar("2026-12-28T19:07:30Z");
  assert.deepEqual(avisos.map((a) => a.title), ["2 mensagens não saíram"]);

  await rodar("2026-12-29T11:07:30Z");
  await rodar("2026-12-29T12:07:30Z");
  assert.deepEqual(avisos.map((a) => a.title), ["2 mensagens não saíram", "Uma mensagem não saiu"]);
});

test("o que falha enquanto o e-mail sai entra no aviso seguinte", async () => {
  falhou("Manhã", "2026-12-28T13:51:55Z");
  durante = () => {
    mock.timers.setTime(Date.parse("2026-12-28T14:07:33Z"));
    falhou("Na hora do envio", "2026-12-28T14:07:32Z");
    durante = () => undefined;
  };
  await rodar("2026-12-28T14:07:30Z");
  await rodar("2026-12-29T11:07:30Z");
  assert.equal(assuntos.length, 2);
});

test("sem conseguir ler os avisos, não manda e conta o erro", async () => {
  falhou("Manhã", "2026-12-28T13:51:55Z");
  erroNosAvisos = true;
  assert.equal(await rodar("2026-12-28T14:07:30Z"), 1);
  assert.deepEqual(assuntos, []);
});

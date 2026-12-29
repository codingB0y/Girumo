/**
 * Um admin da plataforma logado (cookie de sessão de verdade) contra um Supabase de mentira, para rota e tela de `/admin`.
 * A leitura sai de `tabelas`, com os filtros do PostgREST; a escrita volta como foi mandada. Tabela ausente responde 500,
 * para o teste ver o que pediram sem querer.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach } from "node:test";

import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import type { WorkUnitStore } from "next/dist/server/app-render/work-unit-async-storage.external";

import { filtrar, type Linha } from "./postgrest-filtrante";

// O Next lê este global uma vez, quando carrega: rota, tela e `next/server` entram no teste por `import()`.
(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;

export const ADMIN = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "quem-administra@girumo.test" };

/** `comum` saiu de `platform_admins`; `apagada` saiu também do Auth, e a FK de `logs.actor_user_id` recusa o id dela. */
export type Conta = "admin" | "comum" | "apagada";

export type Login = { id: string; email: string; created_at?: string; last_sign_in_at?: string; user_metadata?: Record<string, unknown> };

export function servirAdmin(tabelas: Record<string, Linha[]>) {
  const mundo = {
    conta: "admin" as Conta,
    /** O que `logs` aceitou, na ordem. */
    logs: [] as Linha[],
    /** O que mandaram gravar em `subscriptions`, na ordem: insert, upsert e update. */
    assinaturas: [] as Linha[],
    /** Toda escrita em tabela, na ordem. */
    escritas: [] as { metodo: string; tabela: string; corpo: unknown }[],
    /** A resposta de cada função do banco, pelo nome. Função ausente responde 500, como a tabela. */
    funcoes: {} as Record<string, (corpo: unknown) => unknown>,
    /** O erro com que o banco recusa este pedido (um trigger, por exemplo). Vale até o fim do teste. */
    recusar: null as ((pedido: { metodo: string; tabela: string; url: URL }) => { code: string; message: string } | false) | null,
    /** Os outros logins do Auth, na ordem em que a lista sai. */
    logins: [] as Login[],
    /** O erro com que o Auth recusa este pedido. Sem devolver nada, o pedido segue: serve para mudar o mundo no meio. Vale até o fim do teste. */
    noAuth: null as ((chave: string) => { code: string; status: number } | void) | null,
    /** Quantos logins cabem numa página da lista. O Auth de verdade segue o `per_page`. */
    porPagina: 1000,
    comoAdmin: null as unknown as <T>(fn: () => Promise<T>) => Promise<T>,
  };

  function responder(metodo: string, url: URL, corpo: unknown): { status: number; corpo: unknown } {
    const chave = `${metodo} ${url.pathname}`;
    const recusaDoAuth = url.pathname.startsWith("/auth/v1/") && mundo.noAuth?.(chave);
    if (recusaDoAuth) return { status: recusaDoAuth.status, corpo: { code: recusaDoAuth.status, error_code: recusaDoAuth.code, msg: "recusado" } };
    if (chave === "GET /auth/v1/admin/users") {
      const inicio = (Number(url.searchParams.get("page") ?? 1) - 1) * mundo.porPagina;
      return { status: 200, corpo: { users: [ADMIN, ...mundo.logins].slice(inicio, inicio + mundo.porPagina) } };
    }
    if (chave === "POST /auth/v1/admin/users") {
      const novo = { id: randomUUID(), ...(corpo as Omit<Login, "id">) };
      if (mundo.logins.some((l) => l.email === novo.email)) return { status: 422, corpo: { code: 422, error_code: "email_exists", msg: "já existe" } };
      mundo.logins.push(novo);
      return { status: 200, corpo: novo };
    }
    const apagado = metodo === "DELETE" ? mundo.logins.findIndex((l) => url.pathname === `/auth/v1/admin/users/${l.id}`) : -1;
    if (apagado >= 0) return { status: 200, corpo: mundo.logins.splice(apagado, 1)[0] };
    const login = metodo === "GET" && mundo.logins.find((l) => url.pathname === `/auth/v1/admin/users/${l.id}`);
    if (login) return { status: 200, corpo: login };
    if (chave === `GET /auth/v1/admin/users/${ADMIN.id}`) return { status: 200, corpo: ADMIN };
    const banco: Record<string, Linha[]> = {
      session_revocations: [],
      platform_admins: mundo.conta === "admin" ? [{ auth_user_id: ADMIN.id, email: ADMIN.email, created_at: "2026-10-01T00:00:00Z" }] : [],
      ...tabelas,
    };
    const tabela = url.pathname.replace("/rest/v1/", "");
    const funcao = mundo.funcoes[tabela.replace("rpc/", "")];
    if (tabela.startsWith("rpc/") && funcao) return { status: 200, corpo: funcao(corpo) };
    if (!(tabela in banco)) return { status: 500, corpo: { message: `inesperado: ${chave}` } };
    const recusa = mundo.recusar?.({ metodo, tabela, url });
    if (recusa) return { status: 400, corpo: recusa };
    if (metodo !== "GET" && metodo !== "HEAD") mundo.escritas.push({ metodo, tabela, corpo });
    const novas = [corpo].flat() as Linha[];
    if (tabela === "subscriptions" && corpo) mundo.assinaturas.push(...novas);
    if (metodo !== "POST") return { status: 200, corpo: filtrar(banco[tabela], url) };
    if (tabela === "logs") {
      if (mundo.conta === "apagada" && novas.some((l) => l.actor_user_id === ADMIN.id)) {
        return { status: 409, corpo: { code: "23503", message: "logs_actor_user_id_fkey" } };
      }
      mundo.logs.push(...novas);
    }
    return { status: 201, corpo: novas };
  }

  const supabase = createServer((req, res) => {
    let bruto = "";
    req.on("data", (parte: Buffer) => (bruto += parte));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://supabase.falso");
      const { status, corpo } = responder(req.method ?? "", url, bruto ? JSON.parse(bruto) : undefined);
      const umSo = Array.isArray(corpo) && String(req.headers.accept).includes("vnd.pgrst.object");
      if (Array.isArray(corpo)) res.setHeader("Content-Range", `0-${corpo.length}/${corpo.length}`);
      res.setHeader("Content-Type", "application/json");
      res.statusCode = status;
      res.end(JSON.stringify(umSo ? corpo[0] : corpo));
    });
  });

  before(async () => {
    await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
    const { port } = supabase.address() as AddressInfo;
    process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
    process.env.AUTH_SECRET ??= "segredo-do-teste";

    const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
    const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
    const { RequestCookies } = await import("next/dist/server/web/spec-extension/cookies");
    const { signSession, SESSION_COOKIE } = await import("@/lib/auth");
    const cookies = new RequestCookies(new Headers({ cookie: `${SESSION_COOKIE}=${await signSession(ADMIN.id)}` }));
    const trabalho = { route: "/admin", incrementalCache: {} } as unknown as WorkStore;
    // `action` é a fase de uma rota de verdade: em `render` o `revalidateTag` lança.
    const requisicao = { type: "request", phase: "action", headers: new Headers(), cookies, userspaceMutableCookies: cookies } as unknown as WorkUnitStore;
    mundo.comoAdmin = (fn) => workAsyncStorage.run(trabalho, () => workUnitAsyncStorage.run(requisicao, fn));
  });
  after(() => {
    supabase.close();
  });
  beforeEach(() => {
    mundo.conta = "admin";
    mundo.logs.length = 0;
    mundo.assinaturas.length = 0;
    mundo.escritas.length = 0;
    mundo.recusar = null;
    mundo.noAuth = null;
    mundo.logins.length = 0;
    mundo.porPagina = 1000;
  });
  return mundo;
}

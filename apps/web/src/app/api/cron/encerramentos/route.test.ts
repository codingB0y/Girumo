import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

/** Rota de ponta a ponta com um PostgREST e um Resend de mentira: o que ela lê, o que grava, o que manda e o que nunca faz. */

const LOJA = "11111111-1111-4111-8111-111111111111";
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DIA = 86_400_000;
const SEM_MONTAGEM = { avisadas: 0, encerradas: 0, erros: 0 };
const CRON_SECRET = "segredo-do-cron-com-mais-de-24-caracteres";

type Chamada = { metodo: string; tabela: string; url: URL; corpo: unknown; prefere: string };
const chamadas: Chamada[] = [];
const sino = new Set<string>();
const haDias = (dias: number) => new Date(Date.now() - dias * DIA).toISOString();
let encerradaEm = haDias(91);
let admins: unknown[] = [];
let falhaEm = "";
let chave: unknown[] = [];
let paradas: unknown[] = [];
let terminadas: unknown[] = [];
let acessosVencidos = 0;
let montagens: unknown[] = [];
let GET: typeof import("./route").GET;

const servidor = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const tabela = url.pathname.replace("/rest/v1/", "");
    const corpo = bruto ? JSON.parse(bruto) : undefined;
    chamadas.push({ metodo: req.method ?? "", tabela, url, corpo, prefere: String(req.headers.prefer ?? "") });
    res.setHeader("Content-Type", "application/json");
    if (falhaEm === tabela || falhaEm === `${req.method} ${tabela}`) {
      res.statusCode = 500;
      res.end(JSON.stringify({ code: "XX000", message: "senha do banco errada", details: null, hint: null }));
      return;
    }
    if (tabela === "access_records") {
      res.setHeader("Content-Range", `*/${acessosVencidos}`);
      if (req.method === "DELETE") acessosVencidos = 0;
      res.end("[]");
      return;
    }
    if (tabela === "organizations") {
      const ate = url.searchParams.get("closed_at")?.replace("lte.", "") ?? "";
      res.end(JSON.stringify(encerradaEm <= ate ? [{ id: LOJA, name: "Loja Exemplo", status: "canceled", closed_at: encerradaEm }] : []));
      return;
    }
    if (tabela === "admin_alerts") {
      // Como o banco com ignore-duplicates: só volta o que era novo.
      const novos = (corpo as { id: string }[]).filter(({ id }) => !sino.has(id));
      for (const { id } of novos) sino.add(id);
      res.end(JSON.stringify(novos.map(({ id }) => ({ id }))));
      return;
    }
    if (tabela === `/auth/v1/admin/users/${ADMIN}`) {
      res.end(JSON.stringify({ id: ADMIN, email: "quem-administra@girumo.test" }));
      return;
    }
    if (tabela === "/emails") {
      res.end(JSON.stringify({ id: "e1" }));
      return;
    }
    const registro = url.searchParams.get("finished_at") === "is.null" ? paradas : terminadas;
    res.end(JSON.stringify(({ platform_admins: admins, store_deletion_settings: chave, store_deletions: registro, setup_orders: montagens } as Record<string, unknown[]>)[tabela] ?? []));
  });
});

before(async () => {
  await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_URL = base;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  // O Resend lê a base ao carregar o módulo: env antes do import.
  process.env.RESEND_BASE_URL = base;
  process.env.RESEND_API_KEY = "re_falso";
  ({ GET } = await import("./route"));
});
beforeEach(() => {
  process.env.CRON_SECRET = CRON_SECRET;
  chamadas.length = 0;
  sino.clear();
  encerradaEm = haDias(91);
  admins = [{ auth_user_id: ADMIN, email: "rotulo@girumo.test", note: null }];
  falhaEm = "";
  chave = [];
  paradas = [];
  terminadas = [];
  acessosVencidos = 0;
  montagens = [];
});
/** A exclusão de uma loja que já saiu do banco. */
const exclusao = (loja: string, terminou: string | null) => ({
  id: `registro-${loja}`, tenant_id: loja, automatic: false, started_at: haDias(1), finished_at: terminou, row_counts: {}, file_count: 0, file_bytes: 0, login_count: 0, access_record_count: 0,
});
after(() => {
  servidor.close();
});

/** Os avisos que foram para o sino, na ordem. */
const titulos = () => chamadas.filter((c) => c.tabela === "admin_alerts").flatMap((c) => (c.corpo as { title: string }[]).map((a) => a.title));
const chamar = (autorizacao: string | null = `Bearer ${CRON_SECRET}`) =>
  GET(new Request("http://girumo.test/api/cron/encerramentos", { headers: autorizacao === null ? {} : { authorization: autorizacao } }));
/** Fora a limpeza dos registros de acesso, que sai em toda rodada e tem o teste dela. */
const escritas = () => chamadas.filter((c) => c.metodo !== "GET" && c.metodo !== "HEAD" && c.tabela !== "access_records").map((c) => `${c.metodo} ${c.tabela}`);
const LIMPOU = { acessosApagados: 0, paradas: 0, acessosVencidos: 0, montagens: SEM_MONTAGEM };

test("sem o secret certo: 401 e o banco nem é tocado", async () => {
  for (const autorizacao of [null, "Bearer outro-segredo-qualquer-com-24-chars", CRON_SECRET]) {
    assert.equal((await chamar(autorizacao)).status, 401, String(autorizacao));
  }
  delete process.env.CRON_SECRET;
  assert.equal((await chamar("Bearer ")).status, 401);
  assert.equal(chamadas.length, 0);
});

test("loja vencida: grava o aviso, manda o e-mail ao login do admin, e não apaga nem altera nada", async () => {
  const r = await chamar();
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, vencidas: 1, aVencer: 0, comPlano: 0, avisosNovos: 1, email: true, semToque: null, ...LIMPOU });

  const [aviso] = chamadas.filter((c) => c.tabela === "admin_alerts");
  assert.equal((aviso.corpo as { tenant_id: string }[])[0].tenant_id, LOJA);
  assert.equal(aviso.url.searchParams.get("on_conflict"), "id");
  assert.match(aviso.prefere, /resolution=ignore-duplicates/);
  const email = chamadas.find((c) => c.tabela === "/emails")!.corpo as { to: string[]; subject: string; html: string };
  assert.deepEqual([email.to, email.subject], [["quem-administra@girumo.test"], "Dados de loja encerrada passaram do prazo"]);
  assert.doesNotMatch(email.html, /Loja Exemplo/);
  assert.deepEqual(escritas(), ["POST admin_alerts", "POST /emails"]);
});

test("de novo no mesmo dia: o aviso não é novo, e o e-mail não sai", async () => {
  await chamar();
  chamadas.length = 0;
  assert.deepEqual(await (await chamar()).json(), { ok: true, vencidas: 1, aVencer: 0, comPlano: 0, avisosNovos: 0, email: false, semToque: null, ...LIMPOU });
  assert.deepEqual(escritas(), ["POST admin_alerts"]);
});

test("sem administrador para receber: o sino guarda o aviso, e o log diz por que o e-mail não saiu", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  admins = [];
  assert.deepEqual(await (await chamar()).json(), { ok: true, vencidas: 1, aVencer: 0, comPlano: 0, avisosNovos: 1, email: false, semToque: null, ...LIMPOU });
  assert.match(String(erros.mock.calls[0].arguments[0]), /e-mail ao admin não saiu: nenhum administrador/);
});

test("o Resend recusou: o sino guarda o aviso, e o log diz", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  falhaEm = "/emails";
  assert.equal(((await (await chamar()).json()) as { email: boolean }).email, false);
  assert.equal(erros.mock.callCount(), 1);
});

test("ninguém na janela: só lê", async () => {
  encerradaEm = haDias(20);
  assert.deepEqual(await (await chamar()).json(), { ok: true, vencidas: 0, aVencer: 0, comPlano: 0, avisosNovos: 0, email: false, semToque: null, ...LIMPOU });
  assert.deepEqual(escritas(), []);
});

test("o registro de acesso com mais de 6 meses sai toda manhã, de todas as lojas: não espera a chave nem o resto da rotina", async (t) => {
  t.mock.method(console, "error", () => {});
  encerradaEm = haDias(20);
  // A chave está desligada. Nas outras rodadas ela não dá para ler, ou a leitura das lojas caiu.
  for (const [falha, status] of [["", 200], ["store_deletion_settings", 500], ["organizations", 500]] as const) {
    chamadas.length = 0;
    acessosVencidos = 4;
    falhaEm = falha;
    const r = await chamar();
    assert.equal(r.status, status, falha);
    if (!falha) assert.equal(((await r.json()) as { acessosApagados: number }).acessosApagados, 4);
    const [saida, ...outras] = chamadas.filter((c) => c.metodo === "DELETE");
    assert.deepEqual([saida.tabela, [...saida.url.searchParams.keys()], outras], ["access_records", ["accessed_at"], []], falha);
    const corte = Date.parse(saida.url.searchParams.get("accessed_at")!.replace("lt.", ""));
    assert.ok(Math.abs(Date.now() - 184 * DIA - corte) < 60_000, "só o que passou de 6 meses");
  }
});

test("os registros de acesso não saíram: o cron acusa, o sino toca, e o aviso da loja vencida sai do mesmo jeito", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  acessosVencidos = 4;
  falhaEm = "DELETE access_records";
  assert.equal((await chamar()).status, 500);
  assert.match(String(erros.mock.calls[0].arguments[0]), /access_records/);
  assert.deepEqual(titulos(), ["Loja encerrada: passou do prazo de apagar os dados", "Há registros de acesso com mais de 6 meses"]);
});

test("com a chave ligada, depois de avisar a rotina apaga; o e-mail diz que ela está ligada", async () => {
  chave = [{ automatic: true, changed_by: ADMIN, changed_at: haDias(1) }];
  encerradaEm = haDias(80);
  const r = (await (await chamar()).json()) as { avisosNovos: number; semToque: unknown };
  assert.deepEqual([r.avisosNovos, r.semToque], [1, { lojas: 0, ficaram: 0 }]);
  assert.deepEqual(escritas(), ["POST admin_alerts", "POST /emails"]);
  assert.match((chamadas.find((c) => c.tabela === "/emails")!.corpo as { html: string }).html, /está ligada/);
});

test("com a chave ligada, se o aviso ou a conferência falhou, a rotina nem procura loja para apagar", async (t) => {
  t.mock.method(console, "error", () => {});
  chave = [{ automatic: true, changed_by: ADMIN, changed_at: haDias(1) }];
  // As do aviso são as que vencem em 30 dias; as de apagar, as que estão a 3 dias do prazo.
  const paraApagar = () => chamadas.filter((c) => c.tabela === "organizations" && c.url.searchParams.get("closed_at")! < `lte.${haDias(80)}`).length;
  assert.equal((await chamar()).status, 200);
  assert.equal(paraApagar(), 1);
  for (falhaEm of ["admin_alerts", "store_deletions"]) {
    chamadas.length = 0;
    assert.equal((await chamar()).status, 500, falhaEm);
    assert.equal(paraApagar(), 0, falhaEm);
  }
});

test("com a chave ligada, o que a rotina não conseguiu apagar vai para o sino: ninguém está olhando a tela", async (t) => {
  for (const nivel of ["error", "warn"] as const) t.mock.method(console, nivel, () => {});
  chave = [{ automatic: true, changed_by: ADMIN, changed_at: haDias(1) }];
  encerradaEm = haDias(20);
  // `store_contents` não existe neste banco: a exclusão desta loja falha.
  paradas = [exclusao(LOJA, null)];
  assert.deepEqual(await (await chamar()).json(), {
    ok: true, vencidas: 0, aVencer: 0, comPlano: 0, avisosNovos: 0, email: false, semToque: { lojas: 0, ficaram: 1 }, ...LIMPOU, paradas: 1,
  });
  assert.deepEqual(titulos(), ["A rotina não conseguiu apagar uma loja", "Há exclusão de loja para terminar"]);

  // O motivo não chegou ao sino: o cron acusa, e o texto está no log.
  falhaEm = "admin_alerts";
  assert.equal((await chamar()).status, 500);
});

test("com a chave desligada, exclusão que não terminou conta na resposta e vai para o sino", async () => {
  encerradaEm = haDias(20);
  paradas = [exclusao(LOJA, null)];
  assert.equal(((await (await chamar()).json()) as { paradas: number }).paradas, 1);
  assert.deepEqual(escritas(), ["POST admin_alerts"]);
});

test("a conferência das já apagadas falhou: nenhuma loja sai, e o sino do que ficou por terminar toca do mesmo jeito", async (t) => {
  t.mock.method(console, "error", () => {});
  chave = [{ automatic: true, changed_by: ADMIN, changed_at: haDias(1) }];
  encerradaEm = haDias(20);
  paradas = [exclusao(LOJA, null)];
  terminadas = [exclusao(ADMIN, haDias(1))];
  falhaEm = "rpc/store_contents";
  assert.equal((await chamar()).status, 500);
  assert.deepEqual(escritas(), ["POST rpc/store_contents", "POST admin_alerts"]);
});

test("a chave não dá para ler: o aviso e o e-mail saem sem falar dela, nenhuma loja é apagada, e o cron acusa", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  chave = [{ automatic: true, changed_by: ADMIN, changed_at: haDias(1) }];
  falhaEm = "store_deletion_settings";
  assert.equal((await chamar()).status, 500);
  assert.deepEqual(escritas(), ["POST admin_alerts", "POST /emails"]);
  assert.match(String(erros.mock.calls[0].arguments[0]), /store_deletion_settings/);
  assert.doesNotMatch((chamadas.find((c) => c.tabela === "/emails")!.corpo as { html: string }).html, /sozinh|chave/);
});

test("banco fora: 500 sem vazar a mensagem, o log diz tudo o que falhou, e as montagens são lidas do mesmo jeito", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  for (falhaEm of ["organizations", "subscriptions", "admin_alerts", "store_deletions", "access_records", "setup_orders"]) {
    chamadas.length = 0;
    const r = await chamar();
    assert.equal(r.status, 500, falhaEm);
    assert.deepEqual(await r.json(), { error: "falhou" });
    assert.ok(chamadas.some((c) => c.tabela === "setup_orders"), falhaEm);
  }
  // Cada uma para só a sua parte; `store_deletions` para a rotina e o fim, e `access_records`, a limpeza e o fim.
  assert.equal(erros.mock.callCount(), 8);
});

test("a leitura das montagens caiu: os avisos das lojas encerradas saem, e o registro de acesso vencido também", async (t) => {
  t.mock.method(console, "error", () => {});
  acessosVencidos = 4;
  falhaEm = "setup_orders";
  assert.equal((await chamar()).status, 500);
  assert.deepEqual(escritas(), ["POST admin_alerts", "POST /emails"]);
  assert.equal(acessosVencidos, 0);
});

test("uma montagem não encerrou: o cron acusa, e o aviso da loja vencida sai do mesmo jeito", async (t) => {
  t.mock.method(console, "error", () => {});
  montagens = [{ id: "montagem-1", tenant_id: ADMIN, expires_at: haDias(1), closed_at: haDias(1), closed_reason: "cancelada", settled_at: null }];
  falhaEm = "tenant_settings";
  const r = await chamar();
  const corpo = (await r.json()) as { avisosNovos: number; montagens: { erros: number } };
  assert.equal(r.status, 500);
  assert.equal(corpo.avisosNovos, 1);
  assert.ok(corpo.montagens.erros > 0);
});

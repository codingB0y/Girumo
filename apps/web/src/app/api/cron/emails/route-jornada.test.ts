import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";

import type { GET as RotaGet } from "./route";

/**
 * O resumo de segunda (Jornada X1) no cron, contra um Supabase e um Resend de mentira no mesmo servidor local: os
 * e-mails ficam em `enviados` e nada sai da máquina.
 */

const CRON_SECRET = "segredo-do-cron-falso-com-24-caracteres";
const APP_URL = "https://loja-exemplo.com.br";
/** Segunda, 09:07 em São Paulo. A semana fechada é 14 a 20 de dezembro. */
const SEGUNDA = new Date("2026-12-21T12:07:00Z");

type Email = { to: string; subject: string; html: string };
type Loja = { jornada?: boolean; semOptIn?: boolean; relatorio?: "erro" | "lento"; papel?: string; anuncios?: object };

let lojas: Record<string, Loja> = {};
const enviados: (Email & { loja: string })[] = [];
const rpcs: { funcao: string; corpo: Record<string, unknown> }[] = [];
const avisados = new Set<string>();
let donoDaVez = "";

const RELATORIO = {
  vendido: 1234, pagos: 12, abertos: 2, gasto: 200,
  anterior: { vendido: 1000, pagos: 10 },
  certeza: { confirmada: 1234, telefone: 0, declarada: 0, nenhuma: 0 },
  tipos: [{ tipo: "pago", valor: 640, pedidos: 6 }, { tipo: "organico", valor: 594, pedidos: 8 }],
  dias: [],
  funis: [{ chave: "todos", nome: null, vendido: 1234 }],
  doFunil: { vendido: 1234, pedidos: 14, gasto: 200 },
  faixas: [200, 90, 40, 14, 12],
  fora: { pedidos: 0, valor: 0 },
};
const linhaDoCorte = (nome: string, vendido: number) => ({
  chave: nome, nome, detalhe: null, tipo: "organico", estimado: false,
  visitas: 50, contatos: 10, pedidos: 4, vendido, viram: null, naSacola: null, gasto: null, retorno: null,
});
const CORTES = { linhas: [linhaDoCorte("Instagram <script>x</script>", 594)], total: 1 };

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const filtro = (url: URL, coluna: string) => url.searchParams.get(coluna)?.replace(/^eq\./, "") ?? "";

const servidor = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://falso");
    const corpo = bruto ? JSON.parse(bruto) : undefined;
    const responder = (dados: unknown, status = 200, cabecalhos: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...cabecalhos });
      res.end(dados === undefined ? undefined : JSON.stringify(dados));
    };
    const tabela = url.pathname.replace("/rest/v1/", "");
    const loja = lojas[filtro(url, "tenant_id")];

    if (url.pathname === "/emails") {
      enviados.push({ loja: donoDaVez, ...(corpo as Email), to: String((corpo as Email).to) });
      return responder({ id: `email-${enviados.length}` });
    }
    if (url.pathname.startsWith("/auth/v1/admin/users/")) {
      const id = url.pathname.split("/").pop() ?? "";
      return responder({ id, email: "dona@loja-exemplo.com.br", user_metadata: { name: "Ana Exemplo" } });
    }
    if (tabela.startsWith("rpc/journey_")) {
      const funcao = tabela.slice(4);
      const pedido = corpo as Record<string, unknown>;
      rpcs.push({ funcao, corpo: pedido });
      const caso = lojas[pedido.p_tenant as string]?.relatorio;
      if (caso === "erro") return responder({ code: "57014", message: "canceling statement" }, 500);
      const dados = funcao === "journey_report" ? { ...RELATORIO, anuncios: lojas[pedido.p_tenant as string]?.anuncios } : CORTES;
      if (caso === "lento") return void setTimeout(() => responder(dados), 400);
      return responder(dados);
    }
    if (tabela === "organizations") {
      return responder(url.searchParams.get("select") === "id" ? Object.keys(lojas).map((id) => ({ id })) : []);
    }
    if (tabela === "subscriptions") return responder([{ status: "active", metadata: {}, current_period_end: null }]);
    if (tabela === "tenant_settings") {
      return responder([{ weekly_report_enabled: !loja?.semOptIn, journey_enabled: loja?.jornada === true }]);
    }
    if (tabela === "notifications") {
      if (req.method === "POST") {
        avisados.add((corpo as { tenant_id: string }).tenant_id);
        return responder(undefined, 201);
      }
      return responder(avisados.has(filtro(url, "tenant_id")) ? [{ id: "n1" }] : []);
    }
    if (tabela === "memberships") {
      donoDaVez = filtro(url, "tenant_id");
      return responder([{ user_id: uuid(1), role: loja?.papel ?? "owner" }]);
    }
    if (tabela === "leads") {
      if (req.method === "HEAD") return responder(undefined, 200, { "content-range": "0-0/1" });
      const desde = Number(url.searchParams.get("offset") ?? 0);
      return responder(desde === 0 ? [{ source_group_name: "Grupo Exemplo" }, { source_group_name: "Grupo Exemplo" }] : []);
    }
    if (tabela === "orders") {
      const atual = url.searchParams.getAll("created_at").some((v) => v.startsWith("gte.2026-12-14"));
      return responder(atual ? [{ value: 100 }, { value: 50 }] : [{ value: 100 }]);
    }
    if (tabela === "tracked_links") return responder([{ clicks: 7 }]);
    if (tabela === "logs") return responder(undefined, 201);
    return responder([]);
  });
});

let GET: typeof RotaGet;
let modelos: typeof import("../../../../lib/email/templates");
let orcamento: typeof import("../../../../lib/email/cron-resumo-jornada");

before(async () => {
  await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_URL = base;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.CRON_SECRET = CRON_SECRET;
  process.env.NEXT_PUBLIC_APP_URL = APP_URL;
  // O Resend lê o endereço ao carregar: os dois antes de qualquer import.
  process.env.RESEND_BASE_URL = base;
  process.env.RESEND_API_KEY = "re_chave_falsa";
  mock.timers.enable({ apis: ["Date"], now: SEGUNDA });
  ({ GET } = await import("./route"));
  modelos = await import("../../../../lib/email/templates");
  orcamento = await import("../../../../lib/email/cron-resumo-jornada");
});

after(() => {
  mock.timers.reset();
  servidor.close();
});

beforeEach(() => {
  lojas = {};
  enviados.length = 0;
  rpcs.length = 0;
  avisados.clear();
});

async function rodar(): Promise<Record<string, number>> {
  const resposta = await GET(new Request("http://girumo.test/api/cron/emails", { headers: { authorization: `Bearer ${CRON_SECRET}` } }));
  assert.equal(resposta.status, 200);
  return (await resposta.json()) as Record<string, number>;
}

const de = (loja: string) => enviados.filter((e) => e.loja === loja);
const limpo = (s: string) => s.replace(/\u00a0/g, " ");

/** O e-mail que o cron manda hoje para os números do mundo de mentira. */
const deHoje = () =>
  modelos.weeklyReportEmail("Ana Exemplo", APP_URL, {
    weekLabel: "14 a 20 de dezembro",
    newContacts: 2, newContactsChangePct: 100,
    ordersCount: 2, ordersChangePct: 100,
    revenue: 150, revenueChangePct: 50,
    clicksTotal: 7,
    topGroup: { name: "Grupo Exemplo", count: 2 },
  });

const soEmailDeHoje = (loja: string) => {
  const [email, ...resto] = de(loja);
  assert.equal(resto.length, 0);
  assert.equal(email.subject, deHoje().subject);
  assert.equal(email.html, deHoje().html);
};

test("loja sem a Jornada recebe o e-mail de hoje, byte a byte, sem consultar o relatório", async () => {
  lojas = { [uuid(10)]: {} };
  await rodar();
  soEmailDeHoje(uuid(10));
  assert.equal(rpcs.length, 0);
});

test("loja com a Jornada recebe o resumo da semana fechada, com os números do relatório", async () => {
  lojas = { [uuid(20)]: { jornada: true } };
  const r = await rodar();
  assert.equal(r.weekly_sent, 1);
  const [email] = de(uuid(20));
  assert.equal(limpo(email.subject), "R$ 1.234 vendidos de 14 a 20 de dezembro");
  const html = limpo(email.html);
  assert.match(html, /23% a mais que na semana anterior\./);
  assert.match(html, /De 40 pessoas que deixaram contato, 26 não fizeram pedido na semana\./);
  assert.match(html, /Gasto em anúncio: R\$ 200\. Vendas que vieram de anúncio: R\$ 640\. Voltou 3,2 vezes\./);
  assert.match(html, /Instagram &lt;script&gt;x&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script/);
  assert.deepEqual(rpcs.map((c) => c.funcao).sort(), ["journey_breakdown", "journey_report"]);
  for (const { corpo } of rpcs) {
    assert.equal(corpo.p_tenant, uuid(20));
    assert.equal(corpo.p_de, "2026-12-14");
    assert.equal(corpo.p_ate, "2026-12-20");
    assert.equal(corpo.p_funil, "todos");
    assert.equal(corpo.p_credito, "ultimo");
    assert.equal(corpo.p_compras, "todas");
  }
});

/** Conta do Google em dia, e a Meta vendendo sem conta. */
const SO_O_GOOGLE = {
  google: { conta: true, gasto: 200, vendido: 90, pedidos: 1, visitas: 9 },
  meta: { conta: null, gasto: 0, vendido: 550, pedidos: 5, visitas: 80 },
  outra: { conta: null, gasto: 0, vendido: 0, pedidos: 0, visitas: 0 },
};

test("rede sem conta: o e-mail não divide a venda dela pelo gasto da outra", async () => {
  lojas = { [uuid(22)]: { jornada: true, anuncios: SO_O_GOOGLE } };
  await rodar();
  const html = limpo(de(uuid(22))[0].html);
  assert.match(html, /Gasto em anúncio no Google: R\$ 200\. Vendas que vieram de anúncio do Google: R\$ 90\. A conta da Meta não está conectada\.</);
  assert.doesNotMatch(html, /Voltou/);
});

test("destinatário sem ads:manage não recebe gasto", async () => {
  lojas = { [uuid(21)]: { jornada: true, papel: "operator", anuncios: SO_O_GOOGLE } };
  await rodar();
  const [email] = de(uuid(21));
  assert.match(email.subject, /vendidos/);
  assert.doesNotMatch(email.html, /Gasto|Voltou|conectada/);
});

test("relatório que falha manda o e-mail de hoje, e as outras lojas seguem", async () => {
  lojas = { [uuid(30)]: { jornada: true, relatorio: "erro" }, [uuid(31)]: { jornada: true } };
  const r = await rodar();
  assert.equal(r.weekly_sent, 2);
  soEmailDeHoje(uuid(30));
  assert.match(de(uuid(31))[0].subject, /vendidos de/);
});

test("quem desligou o resumo continua fora, com ou sem Jornada", async () => {
  lojas = { [uuid(40)]: { semOptIn: true }, [uuid(41)]: { jornada: true, semOptIn: true } };
  await rodar();
  assert.equal(enviados.length, 0);
  assert.equal(rpcs.length, 0);
});

test("duas rodadas no mesmo dia mandam um e-mail só", async () => {
  lojas = { [uuid(50)]: { jornada: true } };
  await rodar();
  await rodar();
  assert.equal(enviados.length, 1);
});

test("relatório além do teto da loja: desiste, e o teto da rodada vale para as seguintes", async () => {
  const semana = { de: "2026-12-14", ate: "2026-12-20" };
  lojas = { [uuid(60)]: { jornada: true, relatorio: "lento" }, [uuid(61)]: { jornada: true } };

  const porLoja = orcamento.orcamentoDoResumo({ porLojaMs: 50, totalMs: 10_000 });
  assert.equal(await porLoja(uuid(60), semana, true), null);
  assert.equal((await porLoja(uuid(61), semana, true))?.vendido, 1234);

  // Uma espera que estoura gasta o teto inteiro dela: aqui, todo o total da rodada.
  const curto = orcamento.orcamentoDoResumo({ porLojaMs: 50, totalMs: 50 });
  assert.equal(await curto(uuid(60), semana, true), null);
  rpcs.length = 0;
  assert.equal(await curto(uuid(61), semana, true), null);
  assert.equal(rpcs.length, 0);
});

test("sem ads:manage o resumo sai sem o gasto", async () => {
  lojas = { [uuid(70)]: { jornada: true } };
  const resumo = await orcamento.orcamentoDoResumo()(uuid(70), { de: "2026-12-14", ate: "2026-12-20" }, false);
  assert.equal(resumo?.anuncios, null);
  assert.equal(resumo?.vendido, 1234);
});

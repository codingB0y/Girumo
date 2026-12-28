import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { getPublicSiteUrl } from "@/lib/brand";
import type { AjustesDaJornada } from "@/lib/jornada/ajustes";
import { TEXTO_PADRAO } from "@/lib/jornada/aviso";
import { esquecerJornada } from "@/lib/stores/jornada-sites";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET, PATCH } from "./route";

/** Domínios, pagamento, telefones da loja e funis próprios, contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const { doBanco, escritas } = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const MINHA = "loja-b";
const site = (muda: Record<string, unknown> = {}) => ({
  tenant_id: MINHA, site_key: "gs_exemplo000000000", allowed_domains: [], checkout_hosts: [], consent: {}, own_keys: ["1100000000"],
  window_days: 90, custom_funnels: [], muted_alerts: {}, ...muda,
});

/** Linhas de outras lojas, para o teste do domínio que já é de alguém. */
let alheios: { sites: string[]; chats: string[]; proprios: string[] };

const lista = (url: URL) => (url.searchParams.get("allowed_domains") ?? "").replace(/^ov\.\{|\}$/g, "").split(",");
const deOutra = (c: Chamada) => c.url.searchParams.get("tenant_id") === `neq.${MINHA}`;

// O teto do PATCH é por minuto e por loja: cada teste cai numa janela própria.
const relogio = Date.now;
let janela = 0;
const outraJanela = () => {
  const salto = ++janela * 61_000;
  Date.now = () => relogio() + salto;
};
beforeEach(() => {
  outraJanela();
  chamadas.length = 0;
  papel = "owner";
  alheios = { sites: [], chats: [], proprios: [] };
  let atual = site();
  const respostaDe = (corpo: unknown) => ({ status: 200, corpo });
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ journey_enabled: true }],
    "GET /rest/v1/journey_sites": (c: Chamada) =>
      respostaDe(deOutra(c) ? alheios.sites.filter((d) => lista(c.url).includes(d)).map(() => ({ tenant_id: "outra" })) : [atual]),
    "PATCH /rest/v1/journey_sites": (c: Chamada) => {
      atual = { ...atual, ...(c.corpo as object) };
      return respostaDe(atual);
    },
    "GET /rest/v1/chat_flows": (c: Chamada) =>
      respostaDe(
        deOutra(c)
          ? alheios.chats.filter((d) => lista(c.url).includes(d)).map(() => ({ tenant_id: "outra" }))
          : [{ id: "fluxo-1", settings: { destino: { tipo: "whatsapp", numero: "+5511911112222" } } }],
      ),
    "POST /rest/v1/journey_sources": [],
    "GET /rest/v1/chat_sessions": [{ id: "s" }],
    "GET /rest/v1/custom_domains": (c: Chamada) => {
      const filtro = c.url.searchParams.get("or") ?? "";
      const exatos = /hostname\.in\.\(([^)]*)\)/.exec(filtro)?.[1].split(",") ?? [];
      const sufixo = /hostname\.like\.\*([a-z0-9.-]+)/.exec(filtro)?.[1];
      return respostaDe(
        alheios.proprios.filter((h) => exatos.includes(h) || (sufixo && h.endsWith(sufixo))).map(() => ({ tenant_id: "outra" })),
      );
    },
    "GET /rest/v1/instances": [{ phone: "5511933334444" }, { phone: null }, { phone: "5511900000000" }],
  };
});

const pedir = (corpo?: unknown) =>
  new Request("http://painel.test/api/jornada/ajustes", {
    method: corpo === undefined ? "GET" : "PATCH",
    headers: { authorization: "Bearer sessao", "content-type": "application/json" },
    body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });

test("GET: o salvo, o proposto e a linha de instalação; operador vê e não muda", async () => {
  papel = "operator";
  const r = await GET(pedir());
  assert.equal(r.status, 200);
  const a = (await r.json()) as AjustesDaJornada;
  assert.equal(a.podeMudar, false);
  assert.deepEqual(a.telefones.salvos, [{ chave: "1100000000", texto: "(11) 0000-0000" }]);
  assert.deepEqual(a.telefones.propostos, [
    { chave: "1133334444", texto: "(11) 3333-4444", de: "numero_da_loja" },
    { chave: "1111112222", texto: "(11) 1111-2222", de: "chat" },
  ]);
  assert.equal(a.instalacao.temChat, true);
  assert.match(a.instalacao.linha, /\/j\/t\.js" data-girumo="gs_exemplo000000000"><\/script>$/);
  for (const c of doBanco()) assert.equal(c.url.searchParams.get("tenant_id"), `eq.${MINHA}`, c.url.pathname);
});

test("GET: os endereços em que a visita é contada, que são mais que os autorizados", async () => {
  esquecerJornada(MINHA);
  const proprio = (purpose: string, hostname: string, alias_hostname: string | null = null) =>
    ({ id: purpose, tenant_id: MINHA, purpose, hostname, alias_hostname, status: "active" });
  tabelas = {
    ...tabelas,
    "GET /rest/v1/journey_sites": [site({ allowed_domains: ["loja-exemplo.com.br"] })],
    "GET /rest/v1/chat_flows": [{ id: "fluxo-1", settings: {}, allowed_domains: ["blog-exemplo.com.br"] }],
    "GET /rest/v1/custom_domains": [proprio("links", "links.loja-exemplo.com.br"), proprio("site", "loja-nova.com.br", "www.loja-nova.com.br")],
  };
  const a = (await (await GET(pedir())).json()) as AjustesDaJornada;
  assert.deepEqual(a.dominios, ["loja-exemplo.com.br"]);
  assert.deepEqual(a.medidos, [
    "loja-exemplo.com.br", "www.loja-exemplo.com.br", "blog-exemplo.com.br", "www.blog-exemplo.com.br",
    "links.loja-exemplo.com.br", "loja-nova.com.br", "www.loja-nova.com.br", new URL(getPublicSiteUrl()).hostname,
  ]);
  for (const c of doBanco()) assert.equal(c.url.searchParams.get("tenant_id"), `eq.${MINHA}`, c.url.pathname);
});

test("PATCH: o site incluído já entra nos endereços contados, sem esperar o que estava guardado", async () => {
  esquecerJornada(MINHA);
  const medidos = async (r: Promise<Response>) => ((await (await r).json()) as AjustesDaJornada).medidos;
  assert.equal((await medidos(GET(pedir()))).includes("loja-nova.com.br"), false);
  assert.equal((await medidos(PATCH(pedir({ dominios: ["loja-nova.com.br"] })))).includes("loja-nova.com.br"), true);
});

test("PATCH: domínio colado vira host, telefone vira chave, tudo na loja da sessão", async () => {
  const r = await PATCH(
    pedir({
      dominios: ["https://WWW.Loja-Exemplo.com.br/x", "loja-exemplo.com.br"],
      checkout: ["https://seguro.loja-exemplo.com.br/"],
      telefones: ["(11) 90000-0000", "11 3333-4444"],
      funis: [{ chave: "f_natal", nome: "Natal", paginas: ["loja-exemplo.com.br/natal"] }],
    }),
  );
  assert.equal(r.status, 200);
  const [gravado] = escritas();
  const corpo = gravado.corpo as Record<string, unknown>;
  assert.deepEqual(corpo.allowed_domains, ["www.loja-exemplo.com.br", "loja-exemplo.com.br"]);
  assert.deepEqual(corpo.checkout_hosts, ["seguro.loja-exemplo.com.br"]);
  assert.deepEqual(corpo.own_keys, ["1100000000", "1133334444"]);
  assert.equal(gravado.url.searchParams.get("tenant_id"), `eq.${MINHA}`);
  assert.equal(((await r.json()) as AjustesDaJornada).podeMudar, true);
});

test("PATCH: Girumo, IP, localhost e domínio de outra loja não entram, e a recusa diz qual", async () => {
  for (const [muda, dominio] of [
    [{}, "girumo.com.br"], [{}, "192.168.0.1"], [{}, "localhost"],
    [{ sites: ["www.outra-exemplo.com.br"] }, "outra-exemplo.com.br"],
    [{ chats: ["outra-exemplo.com.br"] }, "www.outra-exemplo.com.br"],
    [{ proprios: ["links.outra-exemplo.com.br"] }, "outra-exemplo.com.br"],
    [{ proprios: ["outra-exemplo.com.br"] }, "seguro.outra-exemplo.com.br"],
  ] as const) {
    outraJanela();
    alheios = { sites: [], chats: [], proprios: [], ...(muda as object) };
    for (const campo of ["dominios", "checkout"]) {
      const r = await PATCH(pedir({ [campo]: ["loja-exemplo.com.br", dominio] }));
      assert.equal(r.status, 400, `${campo} ${dominio}`);
      assert.match(((await r.json()) as { error: string }).error, /2º/);
    }
  }
  assert.deepEqual(escritas(), []);
});

test("PATCH: operador 403, campo a mais 400, telefone torto não volta na mensagem", async () => {
  papel = "operator";
  assert.equal((await PATCH(pedir({ dominios: [] }))).status, 403);
  papel = "owner";
  for (const corpo of [{ dominios: [], tenant_id: "x" }, { site_key: "gs_x" }, {}, "["]) {
    assert.equal((await PATCH(pedir(corpo))).status, 400, JSON.stringify(corpo));
  }
  const r = await PATCH(pedir({ telefones: ["98765432"] }));
  assert.equal(r.status, 400);
  assert.ok(!(await r.text()).includes("98765432"));
  assert.deepEqual(escritas(), []);
});

test("PATCH: entrada torta não chega ao banco, e o 11º no minuto leva 429", async () => {
  const r = await PATCH(pedir({ dominios: ["loja-exemplo.com.br"], checkout: ["localhost"] }));
  assert.equal(r.status, 400);
  assert.ok(!doBanco().some((c) => c.url.searchParams.get("tenant_id")?.startsWith("neq.")));
  for (let i = 0; i < 9; i++) assert.equal((await PATCH(pedir({}))).status, 400);
  assert.equal((await PATCH(pedir({ dominios: [] }))).status, 429);
  assert.deepEqual(escritas(), []);
});

test("erro do banco não sai no corpo", async () => {
  tabelas["GET /rest/v1/instances"] = () => ({ status: 500, corpo: { message: "Failing row contains (segredo)" } });
  const r = await GET(pedir());
  assert.equal(r.status, 500);
  assert.ok(!(await r.text()).includes("segredo"));
});

const AVISO = "11111111-1111-4111-8111-111111111111";
const HREF = "/painel/resultados?periodo=7d&por=campanha&aviso=gasto_sem_venda&obj=meta-1,meta-2";

function comAviso(aviso: { type: string; href: string } | null, muda: Record<string, unknown> = {}) {
  tabelas["GET /rest/v1/notifications"] = aviso ? [aviso] : [];
  tabelas["DELETE /rest/v1/notifications"] = [];
  let atual = site(muda);
  tabelas["GET /rest/v1/journey_sites"] = () => ({ status: 200, corpo: [atual] });
  tabelas["PATCH /rest/v1/journey_sites"] = (c: Chamada) => {
    atual = { ...atual, ...(c.corpo as object) };
    return { status: 200, corpo: atual };
  };
}

test("PATCH calar: os objetos do aviso ficam 7 dias calados, a chave vencida sai e a linha é apagada", async (t) => {
  // Parado na hora corrente: uma data fixa à frente prenderia a janela do limite dos testes seguintes.
  const agora = Date.now();
  t.mock.timers.enable({ apis: ["Date"], now: agora });
  comAviso({ type: "warning", href: HREF }, {
    muted_alerts: { "frete:loja": "2026-01-01T00:00:00.000Z", "sem_estoque:9": "2999-01-01T00:00:00.000Z" },
  });
  const r = await PATCH(pedir({ calar: AVISO }));
  assert.equal(r.status, 200);
  const [gravado, apagado] = escritas();
  const calados = (gravado.corpo as { muted_alerts: Record<string, string> }).muted_alerts;
  assert.deepEqual(Object.keys(calados).sort(), ["gasto_sem_venda:meta-1", "gasto_sem_venda:meta-2", "sem_estoque:9"]);
  assert.equal(calados["gasto_sem_venda:meta-1"], new Date(agora + 7 * 86_400_000).toISOString());
  assert.equal(gravado.url.searchParams.get("tenant_id"), `eq.${MINHA}`);
  const lido = doBanco().find((c) => c.url.pathname === "/rest/v1/notifications")!;
  assert.deepEqual([lido.url.searchParams.get("type"), lido.url.searchParams.get("id")], ["eq.warning", `eq.${AVISO}`]);
  assert.equal(apagado.metodo, "DELETE");
  assert.equal(apagado.url.searchParams.get("tenant_id"), `eq.${MINHA}`);
  assert.equal(apagado.url.searchParams.get("id"), `in.(${AVISO})`);
  for (const c of doBanco()) {
    assert.ok(c.metodo === "POST" || c.url.searchParams.get("tenant_id") === `eq.${MINHA}`, c.url.pathname);
  }
});

test("PATCH calar: aviso de outra loja, de outro tipo ou de outra coisa não grava nada", async () => {
  for (const aviso of [null, { type: "warning", href: "/painel/grupos" }]) {
    outraJanela();
    chamadas.length = 0;
    comAviso(aviso);
    assert.equal((await PATCH(pedir({ calar: AVISO }))).status, 404);
    assert.deepEqual(escritas(), []);
  }
});

test("PATCH calar: operador 403; id torto ou junto com outra mudança 400", async () => {
  comAviso({ type: "warning", href: HREF });
  papel = "operator";
  assert.equal((await PATCH(pedir({ calar: AVISO }))).status, 403);
  papel = "owner";
  for (const corpo of [{ calar: "1" }, { calar: AVISO, funis: [] }]) assert.equal((await PATCH(pedir(corpo))).status, 400);
  assert.deepEqual(escritas(), []);
});

// --- O aviso de cookies -------------------------------------------------------------------------

const LINK = "https://loja-exemplo.com.br/privacidade";

/** O que foi gravado em `consent`, o último primeiro. */
const consentGravado = () => (escritas().at(-1)?.corpo as { consent: Record<string, unknown> }).consent;
const avisoDe = async (r: Response) => {
  assert.equal(r.status, 200);
  return ((await r.json()) as AjustesDaJornada).aviso;
};

test("GET: aviso desligado, com o texto padrão e sem contar respostas", async () => {
  assert.deepEqual(await avisoDe(await GET(pedir())), {
    ligado: false, texto: TEXTO_PADRAO, link: null, paginaDaPolitica: null, vendaSemVisita: false, listaDeclaradaEm: null, termosDoGoogleEm: null, termosDaMetaEm: null, respostas: null,
  });
});

test("PATCH: ligar pede a declaração e o link, e conta as respostas só da loja da sessão", async () => {
  tabelas["HEAD /rest/v1/journey_visitors"] = (c: Chamada) => ({
    status: 200,
    contentRange: `*/${{ "eq.pode": 5, "eq.so_medir": 3, "eq.sem_resposta": 2 }[c.url.searchParams.get("consent")!]}`,
  });
  for (const aviso of [{ ligado: true, link: LINK }, { ligado: true, politica: true }]) {
    assert.equal((await PATCH(pedir({ aviso }))).status, 400, JSON.stringify(aviso));
  }
  assert.deepEqual(escritas(), []);
  const a = await avisoDe(await PATCH(pedir({ aviso: { ligado: true, politica: true, link: LINK } })));
  assert.deepEqual(consentGravado(), {
    modo: "aviso", versao: 1, texto: TEXTO_PADRAO, link: LINK, sem_visita: false, declarado_em: null, declarado_por: null,
  });
  assert.deepEqual(a.respostas, { pode: 5, soMedir: 3, semResposta: 2 });
  const contagens = doBanco().filter((c) => c.url.pathname === "/rest/v1/journey_visitors");
  assert.equal(contagens.length, 3);
  for (const c of contagens) {
    assert.equal(c.url.searchParams.get("tenant_id"), `eq.${MINHA}`);
    assert.match(c.url.searchParams.get("last_seen_at") ?? "", /^gte\./);
  }
  assert.equal(escritas()[0].url.searchParams.get("tenant_id"), `eq.${MINHA}`);

  assert.equal((await avisoDe(await PATCH(pedir({ aviso: { texto: "Podemos anotar?" } })))).texto, "Podemos anotar?");
  assert.equal(consentGravado().versao, 2);
  await PATCH(pedir({ aviso: { link: `${LINK}-nova` } }));
  assert.equal(consentGravado().versao, 2);
  assert.equal((await PATCH(pedir({ aviso: { link: "" } }))).status, 400);
});

test("GET: com o aviso ligado e sem link, oferece a página de privacidade que a loja publicou", async () => {
  const atual = { ...site(), consent: { modo: "aviso", versao: 1, texto: "t", link: null, sem_visita: true, declarado_em: null, declarado_por: null } };
  tabelas["GET /rest/v1/journey_sites"] = [atual];
  tabelas["HEAD /rest/v1/journey_visitors"] = () => ({ status: 200, contentRange: "*/0" });
  tabelas["GET /rest/v1/tenant_settings"] = [{ journey_enabled: true, site_enabled: true }];
  tabelas["GET /rest/v1/site_settings"] = [{ tenant_id: MINHA, slug: "loja-exemplo", brand: {}, menu: [], tracking: {} }];
  const pagina = (path: string, model: string, status: string) => ({ id: path, path, name: path, model, status, rev: 1 });
  tabelas["GET /rest/v1/site_pages"] = [pagina("/trocas", "texto", "no_ar"), pagina("/privacidade", "texto", "no_ar")];
  assert.match((await avisoDe(await GET(pedir()))).paginaDaPolitica ?? "", /\/s\/loja-exemplo\/privacidade$/);
  tabelas["GET /rest/v1/site_pages"] = [pagina("/trocas", "texto", "no_ar"), pagina("/privacidade", "texto", "rascunho")];
  assert.equal((await avisoDe(await GET(pedir()))).paginaDaPolitica, null);
});

test("PATCH: link só https, e a recusa não repete o digitado", async () => {
  for (const link of ["http://loja-exemplo.com.br/segredo", "javascript:segredo", "https://segredo@loja-exemplo.com.br"]) {
    const r = await PATCH(pedir({ aviso: { link } }));
    assert.equal(r.status, 400, link);
    assert.ok(!(await r.text()).includes("segredo"));
  }
  assert.deepEqual(escritas(), []);
});

test("PATCH: quem declarou a lista é a sessão; corpo com campo a mais ou de operador não grava", async () => {
  for (const corpo of [{ aviso: {} }, { aviso: { lista: true, declarado_por: "x" } }, { aviso: { versao: 9 } }]) {
    assert.equal((await PATCH(pedir(corpo))).status, 400, JSON.stringify(corpo));
  }
  papel = "operator";
  assert.equal((await PATCH(pedir({ aviso: { lista: true } }))).status, 403);
  assert.deepEqual(escritas(), []);
  papel = "owner";
  const a = await avisoDe(await PATCH(pedir({ aviso: { lista: true, vendaSemVisita: true } })));
  assert.equal(consentGravado().declarado_por, "usuario-1");
  assert.equal(a.listaDeclaradaEm, consentGravado().declarado_em);
  assert.equal(a.vendaSemVisita, true);
});

// --- O envio de conversões ----------------------------------------------------------------------

const CAMPANHA = "cccccccc-0000-4000-8000-000000000001";
const envio = (muda: Record<string, unknown> = {}) => ({ conversoes: { yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: CAMPANHA, google: null, ...muda } });
const comPixel = (id: string, capi_token = "t".repeat(60)) => [{ id, name: "Campanha", metadata: { settings: { integracoes: { meta: { pixel_id: "111111", capi_token, evento: "Lead" } } } } }];

test("PATCH conversoes: grava o que a loja conectou, desliga com null, e o GET devolve sem o código do pixel", async () => {
  assert.equal(((await (await GET(pedir())).json()) as AjustesDaJornada).conversoes, null);
  tabelas["GET /rest/v1/campaign_groups"] = comPixel(CAMPANHA);
  const r = await PATCH(pedir(envio()));
  assert.equal(r.status, 200);
  const texto = await r.text();
  assert.deepEqual((JSON.parse(texto) as AjustesDaJornada).conversoes, envio().conversoes);
  assert.ok(!texto.includes("tttttttttt"));
  assert.equal(escritas().at(-1)?.url.searchParams.get("tenant_id"), `eq.${MINHA}`);
  assert.equal(((await (await PATCH(pedir({ conversoes: null }))).json()) as AjustesDaJornada).conversoes, null);
  // A escolha fica guardada antes de ligar, e desligar não a apaga (C2c).
  const guardadas = doBanco().filter((c) => c.url.pathname.endsWith("journey_sources"));
  assert.deepEqual(guardadas.map((c) => { const { tenant_id, source, state } = c.corpo as { tenant_id: string; source: string; state: { conversoes: unknown } }; return [tenant_id, source, state.conversoes]; }),
    [[MINHA, "conversoes_escolha", envio().conversoes]]);
  assert.ok(doBanco().indexOf(guardadas[0]) < doBanco().findIndex((c) => c.metodo === "PATCH" && c.corpo && "conversions" in (c.corpo as object)));
  for (const c of doBanco()) if (!guardadas.includes(c)) assert.equal(c.url.searchParams.get("tenant_id"), `eq.${MINHA}`, c.url.pathname);
});

test("PATCH conversoes: a forma antiga de yampi_ja_avisa ainda entra, vale para as duas, e grava-se a nova", async () => {
  tabelas["GET /rest/v1/campaign_groups"] = comPixel(CAMPANHA);
  const r = await PATCH(pedir(envio({ yampi_ja_avisa: true })));
  assert.equal(r.status, 200);
  const gravado = escritas().at(-1)?.corpo as { conversions: { yampi_ja_avisa: unknown } };
  assert.deepEqual(gravado.conversions.yampi_ja_avisa, { meta: true, google: true });
  assert.equal((await PATCH(pedir(envio({ yampi_ja_avisa: { meta: true } })))).status, 400);
});

test("PATCH conversoes: campanha de fora ou sem código, conta não conectada, operador e corpo torto não gravam", async () => {
  tabelas["GET /rest/v1/googleads_connections"] = [];
  for (const [campanhas, corpo] of [
    [comPixel("cccccccc-0000-4000-8000-000000000002"), envio()],
    [comPixel(CAMPANHA, ""), envio()],
    [comPixel(CAMPANHA), envio({ google: { account_id: "1234567890", contato_bom: null, venda: "22" } })],
    [comPixel(CAMPANHA), envio({ google: { account_id: "123 OR 1=1", contato_bom: null, venda: "22" } })],
    [comPixel(CAMPANHA), envio({ google: { account_id: "1234567890", contato_bom: "22", venda: "22" } })],
    [comPixel(CAMPANHA), envio({ outro: 1 })],
  ] as const) {
    tabelas["GET /rest/v1/campaign_groups"] = campanhas;
    const r = await PATCH(pedir(corpo));
    assert.equal(r.status, 400, JSON.stringify(corpo));
    assert.doesNotMatch(await r.text(), /1234567890/);
  }
  papel = "operator";
  assert.equal((await PATCH(pedir(envio()))).status, 403);
  assert.deepEqual(escritas(), []);
});

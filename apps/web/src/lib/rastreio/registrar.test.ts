import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { avisarEtapaNova, avisarLojaDoProblema, registrarPedidoDaYampi, type DepsRegistrar } from "@/lib/rastreio/registrar";
import { MATRIZ_PADRAO, type PedidoGravado, type RastreioConfig } from "@/lib/rastreio/tipos";
import { pedidoYampi } from "@/test/rastreio-dados-falsos";

const CONFIG: RastreioConfig = {
  tenantId: "loja-a", publicSlug: "loja-teste", matrix: MATRIZ_PADRAO, notifyStoreOnProblem: true,
  vipLinkId: "link-vip", storeWhatsapp: "5511900000000", importedAt: null, sweepCursor: null,
};
const GRAVADO: PedidoGravado = {
  id: "ped-1", etapa: "enviado", etapaAnterior: "separando", mudou: true, linkToken: "0".repeat(32),
  paradoEm: null, temTelefone: true, temEmail: true,
};

function montar(extra: Partial<DepsRegistrar> = {}) {
  const log = { gravar: 0, config: 0, criar: [] as unknown[], loja: [] as unknown[], emails: [] as unknown[] };
  const deps: DepsRegistrar = {
    pepper: () => "p".repeat(32),
    gravarPedido: async () => { log.gravar++; return GRAVADO; },
    lerConfig: async () => { log.config++; return CONFIG; },
    planoAtivo: async () => true,
    criarAvisos: async (t, o, e, canais) => { log.criar.push([t, o, e, canais]); return canais.map((canal, i) => ({ id: `av-${i}`, canal })); },
    avisarLoja: async (t, p) => { log.loja.push([t, p]); return true; },
    enviarEmail: async (t, id) => { log.emails.push([t, id]); return true; },
    agora: () => new Date("2026-10-29T15:00:00Z"),
    ...extra,
  };
  return { deps, log };
}

test("etapa nova e recente vira aviso nos canais da matriz", async () => {
  const { deps, log } = montar();
  const r = await registrarPedidoDaYampi("loja-a", pedidoYampi(), "aviso", deps);
  assert.deepEqual(log.criar, [["loja-a", "ped-1", "enviado", ["whatsapp", "email"]]]);
  assert.deepEqual(r?.avisos, [{ id: "av-0", canal: "whatsapp" }, { id: "av-1", canal: "email" }]);
});

test("o aviso de e-mail criado sai na hora, o de WhatsApp não", async () => {
  const { deps, log } = montar();
  await registrarPedidoDaYampi("loja-a", pedidoYampi(), "aviso", deps);
  assert.deepEqual(log.emails, [["loja-a", "av-1"]]);
});

test("na varredura o aviso nasce mas o e-mail fica para o passo do cron, que tem teto", async () => {
  const { deps, log } = montar();
  await registrarPedidoDaYampi("loja-a", pedidoYampi(), "varredura", deps);
  assert.equal(log.criar.length, 1);
  assert.deepEqual(log.emails, []);
});

test("sem aviso criado, sem envio", async () => {
  const casos: Array<[string, Partial<DepsRegistrar>, "aviso" | "importacao"]> = [
    ["importação", {}, "importacao"],
    ["etapa que não mudou", { gravarPedido: async () => ({ ...GRAVADO, mudou: false }) }, "aviso"],
    ["loja sem plano", { planoAtivo: async () => false }, "aviso"],
    ["aviso que já existia", { criarAvisos: async () => [] }, "aviso"],
  ];
  for (const [nome, extra, origem] of casos) {
    const { deps, log } = montar(extra);
    await registrarPedidoDaYampi("loja-a", pedidoYampi(), origem, deps);
    assert.deepEqual(log.emails, [], nome);
  }
});

test("sem RASTREIO_DOC_PEPPER lança antes de gravar", async () => {
  const { deps, log } = montar({ pepper: () => { throw new Error("RASTREIO_DOC_PEPPER ausente ou com menos de 32 caracteres"); } });
  await assert.rejects(registrarPedidoDaYampi("loja-a", pedidoYampi(), "aviso", deps), /RASTREIO_DOC_PEPPER/);
  assert.equal(log.gravar, 0);
});

test("loja sem plano: grava o pedido e não cria aviso nem sininho", async () => {
  const { deps, log } = montar({ planoAtivo: async () => false });
  const gravar = deps.gravarPedido;
  deps.gravarPedido = async (...a) => ({ ...(await gravar(...a)), etapa: "problema" });
  assert.deepEqual((await registrarPedidoDaYampi("loja-a", pedidoYampi(), "aviso", deps))?.avisos, []);
  assert.deepEqual([log.gravar, log.criar, log.loja], [1, [], []]);
});

test("importação e etapa que não mudou não leem config", async () => {
  const a = montar();
  await registrarPedidoDaYampi("loja-a", pedidoYampi(), "importacao", a.deps);
  assert.equal(a.log.config, 0);
  assert.deepEqual(a.log.criar, []);
  const b = montar({ gravarPedido: async () => ({ ...GRAVADO, mudou: false }) });
  await registrarPedidoDaYampi("loja-a", pedidoYampi(), "aviso", b.deps);
  assert.equal(b.log.config, 0);
  assert.deepEqual(b.log.criar, []);
});

test("contato e 'parar avisos' vêm do gravado, não do payload", async () => {
  const canais = async (g: PedidoGravado) => {
    const { deps, log } = montar({ gravarPedido: async () => g });
    await registrarPedidoDaYampi("loja-a", pedidoYampi({ customer: undefined }), "aviso", deps);
    return (log.criar[0] as unknown[] | undefined)?.[3];
  };
  assert.deepEqual(await canais(GRAVADO), ["whatsapp", "email"]);
  assert.deepEqual(await canais({ ...GRAVADO, temEmail: false }), ["whatsapp"]);
  assert.equal(await canais({ ...GRAVADO, paradoEm: "2026-10-29T14:00:00Z" }), undefined);
});

test("problema sempre avisa a loja no sininho", async () => {
  const a = montar({ gravarPedido: async () => ({ ...GRAVADO, etapa: "problema" }) });
  await registrarPedidoDaYampi("loja-a", pedidoYampi(), "aviso", a.deps);
  assert.deepEqual(a.log.loja, [["loja-a", { id: "ped-1", numero: "1042" }]]);
  const b = montar({ gravarPedido: async () => ({ ...GRAVADO, etapa: "problema" }), lerConfig: async () => ({ ...CONFIG, notifyStoreOnProblem: false }) });
  await registrarPedidoDaYampi("loja-a", pedidoYampi(), "aviso", b.deps);
  assert.deepEqual(b.log.loja, [["loja-a", { id: "ped-1", numero: "1042" }]]);
});

test("problema sem mudança (retentativa) ainda recria o sininho, sem avisos", async () => {
  const PROBLEMA_REPETIDO = { ...GRAVADO, etapa: "problema" as const, mudou: false };
  const a = montar({ gravarPedido: async () => PROBLEMA_REPETIDO });
  await registrarPedidoDaYampi("loja-a", pedidoYampi(), "aviso", a.deps);
  assert.deepEqual([a.log.loja, a.log.criar], [[["loja-a", { id: "ped-1", numero: "1042" }]], []]);
  const b = montar({ gravarPedido: async () => PROBLEMA_REPETIDO });
  await registrarPedidoDaYampi("loja-a", pedidoYampi(), "importacao", b.deps);
  assert.deepEqual([b.log.loja, b.log.config], [[], 0]);
  const c = montar({ gravarPedido: async () => PROBLEMA_REPETIDO, agora: () => new Date("2026-11-02T15:00:00Z") });
  await registrarPedidoDaYampi("loja-a", pedidoYampi(), "aviso", c.deps); // updated_at de 4 dias atrás
  assert.deepEqual([c.log.loja, c.log.config], [[], 0]);
});

test("o sininho vem antes dos avisos: falha nos avisos não o perde", async () => {
  const ordem: string[] = [];
  const { deps } = montar({
    gravarPedido: async () => ({ ...GRAVADO, etapa: "problema" }),
    avisarLoja: async () => { ordem.push("loja"); return true; },
    criarAvisos: async () => { ordem.push("avisos"); throw new Error("banco fora"); },
  });
  await assert.rejects(registrarPedidoDaYampi("loja-a", pedidoYampi(), "aviso", deps), /banco fora/);
  assert.deepEqual(ordem, ["loja", "avisos"]);
});

test("payload fora do formato: null e nada gravado", async () => {
  const { deps, log } = montar();
  assert.equal(await registrarPedidoDaYampi("loja-a", {}, "aviso", deps), null);
  assert.equal(log.gravar, 0);
});

// --- avisarEtapaNova: o mesmo passo, chamado pelo marco do Melhor Envio ---
const MARCO_ENTREGUE: PedidoGravado = { ...GRAVADO, etapa: "entregue", etapaAnterior: "enviado" };
const DO_MARCO = { origem: "varredura" as const, atualizadoEm: "2026-10-29T10:00:00Z", numero: "1042" };

test("marco recente vira aviso pela matriz", async () => {
  const { deps, log } = montar();
  const avisos = await avisarEtapaNova("loja-a", MARCO_ENTREGUE, DO_MARCO, deps);
  assert.deepEqual(log.criar, [["loja-a", "ped-1", "entregue", ["whatsapp"]]]); // matriz padrão: entregue só WhatsApp
  assert.deepEqual(avisos, [{ id: "av-0", canal: "whatsapp" }]);
});

test("primeira passada do Melhor Envio não avisa", async () => {
  const { deps, log } = montar();
  assert.deepEqual(await avisarEtapaNova("loja-a", MARCO_ENTREGUE, { ...DO_MARCO, origem: "importacao" }, deps), []);
  assert.deepEqual([log.config, log.criar, log.loja], [0, [], []]);
});

test("marco velho não avisa", async () => {
  const { deps, log } = montar();
  assert.deepEqual(await avisarEtapaNova("loja-a", MARCO_ENTREGUE, { ...DO_MARCO, atualizadoEm: "2026-10-25T14:00:00Z" }, deps), []);
  assert.deepEqual(log.criar, []);
});

test("problema do Melhor Envio avisa a loja com o número certo", async () => {
  const { deps, log } = montar();
  await avisarEtapaNova("loja-a", { ...MARCO_ENTREGUE, etapa: "problema" }, { ...DO_MARCO, numero: "2077" }, deps);
  assert.deepEqual(log.loja, [["loja-a", { id: "ped-1", numero: "2077" }]]);
});

// --- sininho, com PostgREST falso ---
type Chamada = { metodo: string; url: URL; corpo: unknown };
const chamadas: Chamada[] = [];
/** A busca responde por `jaTem`; o insert imita o índice único (tenant_id, href) de `rastreio_problema`. */
let jaTem = false;
const gravados = new Set<string>();
const postgrest = createServer((req, res) => {
  let texto = "";
  req.on("data", (c) => (texto += c));
  req.on("end", () => {
    const corpo = texto ? JSON.parse(texto) : null;
    chamadas.push({ metodo: req.method ?? "", url: new URL(req.url ?? "/", "http://postgrest.falso"), corpo });
    res.setHeader("Content-Type", "application/json");
    if (req.method === "POST") {
      const chave = `${corpo.tenant_id}|${corpo.href}`;
      if (gravados.has(chave)) {
        res.statusCode = 409;
        res.end(JSON.stringify({ code: "23505", message: "duplicate key value violates unique constraint", details: null, hint: null }));
        return;
      }
      gravados.add(chave);
      res.statusCode = 201; res.end(); return;
    }
    res.end(JSON.stringify(jaTem ? [{ id: "n1" }] : []));
  });
});
before(async () => {
  await new Promise<void>((ok) => postgrest.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => { postgrest.close(); });

test("o sininho do problema nasce uma vez por pedido, apontando para Entregas; o e-mail à loja sai depois dele", async () => {
  const emails: Array<{ args: unknown[]; chamadasAntes: number }> = [];
  const espiao = async (...args: [string, { id: string; numero: string }]) => { emails.push({ args, chamadasAntes: chamadas.length }); };
  gravados.clear(); jaTem = false;
  assert.equal(await avisarLojaDoProblema("loja-a", { id: "ped-1", numero: "1042" }, { emailDoProblema: espiao }), true);
  assert.deepEqual(emails, [{ args: ["loja-a", { id: "ped-1", numero: "1042" }], chamadasAntes: 2 }]); // depois da busca e do insert
  const [busca, insert] = chamadas;
  assert.deepEqual(Object.fromEntries(busca.url.searchParams), { select: "id", tenant_id: "eq.loja-a", type: "eq.rastreio_problema", href: "eq./painel/vendas/entregas?pedido=ped-1", limit: "1" });
  assert.deepEqual(insert.corpo, { tenant_id: "loja-a", type: "rastreio_problema", title: "Problema na entrega do pedido nº 1042", body: "A transportadora não conseguiu entregar. Fale com a compradora.", href: "/painel/vendas/entregas?pedido=ped-1" });
  chamadas.length = 0; jaTem = true;
  assert.equal(await avisarLojaDoProblema("loja-a", { id: "ped-1", numero: "1042" }, { emailDoProblema: espiao }), false);
  assert.equal(chamadas.filter((c) => c.metodo === "POST").length, 0);
  assert.equal(emails.length, 1);
});

test("Yampi e Melhor Envio juntos no mesmo pedido: as duas buscas voltam vazias, o índice deixa um sininho e um e-mail", async () => {
  const emails: unknown[] = [];
  const espiao = async (...args: [string, { id: string; numero: string }]) => { emails.push(args); };
  chamadas.length = 0; gravados.clear(); jaTem = false;
  const r = await Promise.all([
    avisarLojaDoProblema("loja-a", { id: "ped-2", numero: "1043" }, { emailDoProblema: espiao }),
    avisarLojaDoProblema("loja-a", { id: "ped-2", numero: "1043" }, { emailDoProblema: espiao }),
  ]);
  assert.deepEqual([...r].sort(), [false, true]);
  assert.equal(chamadas.filter((c) => c.metodo === "POST").length, 2);
  assert.deepEqual([...gravados], ["loja-a|/painel/vendas/entregas?pedido=ped-2"]);
  assert.equal(emails.length, 1);
});

test("problemas de pedidos diferentes, ao mesmo tempo, viram um sininho cada", async () => {
  const emails: unknown[] = [];
  const espiao = async (...args: [string, { id: string; numero: string }]) => { emails.push(args); };
  gravados.clear(); jaTem = false;
  const r = await Promise.all([
    avisarLojaDoProblema("loja-a", { id: "ped-3", numero: "1044" }, { emailDoProblema: espiao }),
    avisarLojaDoProblema("loja-a", { id: "ped-4", numero: "1045" }, { emailDoProblema: espiao }),
    avisarLojaDoProblema("loja-b", { id: "ped-3", numero: "1044" }, { emailDoProblema: espiao }),
  ]);
  assert.deepEqual(r, [true, true, true]);
  assert.equal(gravados.size, 3);
  assert.equal(emails.length, 3);
});

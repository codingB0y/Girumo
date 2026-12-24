import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import { abrirFonte, avancarFonte, fecharFonte } from "@/lib/stores/jornada-fontes";
import { colher } from "@/lib/stores/jornada-conversoes";
import { lojasComReprocessoPendente } from "@/lib/stores/jornada-reprocessar";
import { gravarVenda } from "@/lib/stores/jornada-vendas";
import { esquecer, identificar } from "@/lib/stores/jornada-visitas";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { criarTarefaReprocesso } from "./noventa-dias";
import { DEPS_DO_REPROCESSO, reprocessar, type DepsDoReprocesso } from "./reprocessar";
import { executarRodada, TAREFAS, type Tarefa } from "./rodada";

/**
 * Os 90 dias que entram sozinhos, contra o banco de verdade, em lojas descartáveis criadas aqui e apagadas no fim. Só a
 * lista de lojas é trocada. O caso de volume (5.000 cadastros, uns 2 min) só existe com `VOLUME=1`: fora disso não é
 * registrado, porque `infra/e2e/integracao.sh` reprova teste pulado.
 */

const LIGADO = Boolean(process.env.E2E_TENANT_ID);
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const RUN = randomUUID().slice(0, 8);
const DIA = 24 * 3_600_000;
const HA_DIAS = (n: number) => new Date(Date.now() - n * DIA).toISOString();
const criadas: string[] = [];

function pular(): boolean {
  if (LIGADO && !EM_PRODUCAO) return false;
  console.log(EM_PRODUCAO ? "SUPABASE_URL é de produção — teste de integração pulado" : "E2E_TENANT_ID ausente — teste de integração pulado");
  return true;
}

const db = () => getSupabaseAdmin();
async function certo<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}
async function novaLoja(): Promise<string> {
  const id = randomUUID();
  await certo(db().from("organizations").insert({ id, tenant_id: id, name: "Loja Exemplo", slug: `jornada-90-${RUN}-${id.slice(0, 8)}` }));
  criadas.push(id);
  await certo(db().from("tenant_settings").upsert({ tenant_id: id, journey_enabled: true }, { onConflict: "tenant_id" }));
  return id;
}
after(async () => {
  for (const id of criadas) await db().from("organizations").delete().eq("id", id);
});

const ANA = "+5511900000001";
const DORA = "+5511900000002";
const CHAVE_DE = (telefone: string) => telefone.slice(3, 5) + telefone.slice(-8);
const FBP = "fb.1.1.ana";

const doSite = (loja: string, telefone: string, muda: Record<string, unknown> = {}) =>
  certo(db().from("site_captures").insert({ tenant_id: loja, event_id: randomUUID(), whatsapp: telefone, utm_source: "ig", utm_campaign: "verao", created_at: HA_DIAS(10), ...muda }).select("id")) as unknown as Promise<{ id: string }[]>;

/** Ana e Dora com um cadastro em cada porta, e a conversa que não virou cadastro, no navegador de cada uma. */
async function duasClientes(loja: string): Promise<void> {
  const [modelo] = (await certo(db().from("landing_page_templates").select("id").limit(1))) as { id: string }[];
  const [pagina] = (await certo(db().from("landing_pages").insert({ tenant_id: loja, template_id: modelo.id, slug: `p-${loja.slice(0, 13)}` }).select("id"))) as { id: string }[];
  const [chat] = (await certo(db().from("chat_flows").insert({ tenant_id: loja, name: "Chat", public_id: `gw_${loja.replaceAll("-", "").slice(0, 16)}`, draft: {} }).select("id"))) as { id: string }[];
  const conversa = (muda: Record<string, unknown>) =>
    certo(db().from("chat_sessions").insert({ tenant_id: loja, flow_id: chat.id, flow_version: 1, event_id: randomUUID(), utm_source: "ig", created_at: HA_DIAS(9), ...muda }));
  for (const [telefone, fbp] of [[ANA, FBP], [DORA, "fb.1.1.dora"]]) {
    await doSite(loja, telefone, { fbp });
    const [contato] = (await certo(db().from("lp_contacts").insert({ tenant_id: loja, whatsapp: telefone }).select("id"))) as { id: string }[];
    await certo(db().from("lp_captures").insert({ tenant_id: loja, landing_page_id: pagina.id, contact_id: contato.id, notice_version: "1", notice_text: "aviso", idem_key: randomUUID(), utm_source: "ig", created_at: HA_DIAS(8) }));
    const [doChat] = await doSite(loja, telefone, { source: "chat", created_at: HA_DIAS(9) });
    await conversa({ status: "qualificado", capture_id: doChat.id, ended_at: HA_DIAS(9) });
    await conversa({ status: "aberta", fbp });
  }
}

type Visita = { surface: string; person_id: string | null; fbp: string | null };
const visitas = (loja: string) =>
  certo(db().from("journey_visits").select("surface, person_id, fbp").eq("tenant_id", loja).eq("origin", "retroativo")) as Promise<Visita[]>;
const telefones = async (loja: string) =>
  ((await certo(db().from("journey_keys").select("value").eq("tenant_id", loja).eq("kind", "telefone").order("value"))) as { value: string }[]).map((k) => k.value);
const semTrava = () => false;

for (const etapa of ["site", "pagina", "chat"] as const) {
  test(`esquecer entre a leitura e a gravação (${etapa}): nada dela fica, e o da outra fica`, { skip: pular() }, async () => {
    const loja = await novaLoja();
    await duasClientes(loja);
    const ana = await identificar(loja, { visitante: null, visita: null, chaves: [{ tipo: "telefone", valor: CHAVE_DE(ANA) }], via: "bling", leadId: null, quando: new Date() });
    assert.ok(ana);
    let esqueceu = false;
    const deps: DepsDoReprocesso = {
      ...DEPS_DO_REPROCESSO,
      ler: {
        ...DEPS_DO_REPROCESSO.ler,
        [etapa]: async (...a: Parameters<DepsDoReprocesso["ler"]["site"]>) => {
          const linhas = await DEPS_DO_REPROCESSO.ler[etapa](...a);
          if (!esqueceu && linhas.length > 0) {
            esqueceu = true;
            assert.equal(await esquecer(loja, ana), true);
          }
          return linhas;
        },
      },
    };
    const r = await reprocessar(loja, 90, { agora: () => Date.now(), acabou: semTrava }, deps);
    assert.ok("terminou" in r && r.terminou && esqueceu);

    assert.deepEqual(await telefones(loja), [CHAVE_DE(DORA)]);
    const pessoas = (await certo(db().from("journey_people").select("id").eq("tenant_id", loja))) as { id: string }[];
    assert.equal(pessoas.length, 1, "só a Dora");
    const todas = await visitas(loja);
    assert.ok(todas.every((v) => v.person_id === null || v.person_id === pessoas[0].id));
    assert.ok(todas.every((v) => v.fbp !== FBP), JSON.stringify(todas));
    // Da Dora ficam as quatro (três com pessoa e a conversa sem cadastro). Da Ana sobra, no máximo, o que `journey_forget`
    // anonimiza.
    assert.equal(todas.filter((v) => v.person_id === pessoas[0].id).length, 3);
    assert.equal(todas.filter((v) => v.person_id === null && v.fbp === "fb.1.1.dora").length, 1);
    // Repetir a volta não a traz de volta.
    await certo(db().from("journey_sources").delete().eq("tenant_id", loja).eq("source", "reprocessar"));
    await reprocessar(loja, 90, { agora: () => Date.now(), acabou: semTrava });
    assert.deepEqual(await telefones(loja), [CHAVE_DE(DORA)]);
    assert.ok((await visitas(loja)).every((v) => v.fbp !== FBP));
  });
}

const rodada = (loja: string, tarefa: Tarefa = TAREFAS.find((t) => t.fonte === "reprocessar")!) =>
  executarRodada({
    agora: () => Date.now(), lojas: async () => [loja], abrir: (t, f) => abrirFonte(t, f), avancar: avancarFonte,
    fechar: (f, fim) => fecharFonte(f, fim), limpar: async () => ({}),
  }, [tarefa], null);
const fonte = async (loja: string) =>
  ((await certo(db().from("journey_sources").select("*").eq("tenant_id", loja).eq("source", "reprocessar"))) as Record<string, unknown>[])[0];

test("a rodada do cron leva até o fim, o botão no meio dela está ocupado, e a seguinte não grava nada", { skip: pular() }, async () => {
  const loja = await novaLoja();
  await doSite(loja, ANA);
  assert.deepEqual(await lojasComReprocessoPendente([loja]), [loja]);
  let botao: unknown;
  const comBotao = criarTarefaReprocesso({
    pendentes: lojasComReprocessoPendente,
    agora: () => Date.now(),
    reprocesso: {
      ...DEPS_DO_REPROCESSO,
      esquecidos: async (t) => {
        botao ??= await reprocessar(loja, 90, { agora: () => Date.now(), acabou: semTrava });
        return DEPS_DO_REPROCESSO.esquecidos(t);
      },
    },
  });
  const r = await rodada(loja, comBotao);
  assert.deepEqual([r.erros, r.feitas, botao], [0, { reprocessar: 1 }, { ocupado: true }]);
  const linha = await fonte(loja);
  const estado = linha.state as Record<string, unknown>;
  assert.deepEqual([estado.etapa, estado.visitas, estado.rodadas, linha.last_error], ["fim", 1, 1, null]);
  assert.deepEqual(await lojasComReprocessoPendente([loja]), []);
  assert.deepEqual([(await rodada(loja)).feitas, await fonte(loja)], [{}, linha]);
});

test("depois do reprocessamento, a fila de conversões não ganha o que já saiu nem o que é de antes da chave", { skip: pular() }, async () => {
  const loja = await novaLoja();
  const ligadaEm = new Date(Date.now() - DIA);
  await doSite(loja, ANA, { created_at: HA_DIAS(10) });
  const venda = async (n: number, dias: number) => {
    await gravarVenda(loja, { fonte: { blingOrderId: n }, situacao: "paga", em: new Date(HA_DIAS(dias)), valor: n, telefone: ANA });
    const [v] = (await certo(db().from("journey_sales").select("id").eq("tenant_id", loja).eq("bling_order_id", n))) as { id: string }[];
    return v.id;
  };
  const enviada = await venda(501, 0.1);
  await venda(502, 5);
  const controle = await venda(503, 0.1);
  await certo(db().from("conversion_outbox").insert({
    tenant_id: loja, event: "venda", platform: "google", event_key: "bling-501", sale_id: enviada, occurred_at: HA_DIAS(0.1), value: 501, status: "enviado", sent_at: HA_DIAS(0.05), next_at: null,
  }));
  assert.equal((await rodada(loja)).erros, 0);
  assert.equal(((await fonte(loja)).state as { etapa: string }).etapa, "fim");
  await colher(loja, { desde: ligadaEm, plataformas: ["google", "meta"], semBling: true, pessoaId: null, limite: 500 });
  const fila = (await certo(db().from("conversion_outbox").select("sale_id, event, status").eq("tenant_id", loja).order("status"))) as { sale_id: string; event: string; status: string }[];
  // A terceira venda é o controle: paga depois da chave e nunca enviada, entra.
  assert.deepEqual(fila, [{ sale_id: enviada, event: "venda", status: "enviado" }, { sale_id: controle, event: "venda", status: "pendente" }]);
});

const CADASTROS = 5_000;
if (process.env.VOLUME) test(`volume: ${CADASTROS} cadastros entram em rodadas do cron`, { skip: pular() }, async () => {
  const loja = await novaLoja();
  for (let i = 0; i < CADASTROS; i += 1000) {
    await certo(db().from("site_captures").insert(Array.from({ length: 1000 }, (_, j) => ({
      tenant_id: loja, event_id: `v${i + j}`, whatsapp: `+55119${String(10_000_000 + i + j)}`, utm_source: "ig", utm_campaign: "verao",
      created_at: new Date(Date.now() - 10 * DIA + (i + j) * 1000).toISOString(),
    }))));
  }
  const inicio = Date.now();
  let rodadas = 0;
  let estado: Record<string, unknown> = {};
  while (estado.etapa !== "fim") {
    assert.ok(rodadas < 40, "não terminou");
    const de = Date.now();
    assert.equal((await rodada(loja)).erros, 0);
    rodadas += 1;
    estado = (await fonte(loja)).state as Record<string, unknown>;
    console.log(`rodada ${rodadas}: ${Date.now() - de} ms, visitas ${estado.visitas}`);
  }
  console.log(`volume: ${CADASTROS} cadastros em ${rodadas} rodadas, ${Date.now() - inicio} ms, ${((Date.now() - inicio) / CADASTROS).toFixed(1)} ms por cadastro (andamento: ${estado.ms} ms)`);
  assert.equal(estado.visitas, CADASTROS);
});

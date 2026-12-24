import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { after, before, mock, test } from "node:test";

import { segredoDoAviso } from "@/lib/jornada/conversa/estado";
import { DEPS_DO_AVISO, receberAviso } from "@/lib/jornada/conversa/receber";
import { connectStateSecret } from "@/lib/ig/segredos";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { conta as avisoDaConta, mensagem } from "@/test/aviso-whatsapp";

import {
  apagarCancelada, cancelarNumero, chavesDaLoja, conversasPorNumero, ligadoEmOutraLoja, ligarNumero, marcarQueda, marcarVolta, numeroPelaConta, numeroPeloId,
  numerosDaLoja, salvarPendente,
} from "./jornada-whatsapp";

/**
 * O WhatsApp do atendimento no banco de verdade: a rota do aviso, `journey_talk_hit` com avisos repetidos, fora de ordem e
 * ao mesmo tempo, junção, esquecimento e faxina. Duas lojas criadas aqui e apagadas no fim. Dados inventados.
 */

const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const PULAR = EM_PRODUCAO || !process.env.E2E_TENANT_ID;
const RUN = randomUUID().replaceAll("-", "").slice(0, 10);
const lojaA = randomUUID();
const lojaB = randomUUID();
const quem = randomUUID();
const contaA = `conta-a-${RUN}`;
/** Sorteado: a loja de outra rodada que morreu no meio não segura o número. */
const chaveA = `11${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const TEXTO = `abacaxi-roxo-${RUN}`;

/** O que a rota deixa para depois da resposta: aqui não há pedido do Next, e cada teste roda a lista. */
const depois: (() => Promise<void>)[] = [];
const POST = (req: Request) => receberAviso(req, { ...DEPS_DO_AVISO, depois: (t) => void depois.push(t) });

const MIN = 60_000;
const DIA = 24 * 60 * MIN;
const agora = Math.floor(Date.now() / 1000) * 1000;
const banco = () => getSupabaseAdmin();
const loja = async (tabela: string, linhas: object) => {
  const { error } = await banco().from(tabela).insert(linhas);
  if (error) throw new Error(`${tabela}: ${error.message}`);
};

type Conversa = {
  id: string; contact_ref: string; phone_key: string; started_at: string; last_in_at: string | null; last_out_at: string | null; first_reply_seconds: number | null;
  person_id: string | null; visit_id: string | null;
};
async function conversas(contato: string, tenantId = lojaA): Promise<Conversa[]> {
  const { data, error } = await banco().from("journey_talks").select("*").eq("tenant_id", tenantId).eq("contact_ref", contato).order("started_at");
  if (error) throw new Error(error.message);
  return data as Conversa[];
}
type Dita = { saiu: boolean; em: number };
async function bater(contato: string, m: Dita, conta = contaA, tenantId = lojaA): Promise<boolean> {
  const { data, error } = await banco().rpc("journey_talk_hit", {
    p_tenant: tenantId, p_conta: conta, p_contato: contato, p_direcao: m.saiu ? "saiu" : "chegou", p_em: new Date(m.em).toISOString(),
  });
  if (error) throw new Error(error.message);
  return data as boolean;
}
const iso = (t: number | string | null) => (t === null ? null : new Date(t).toISOString());
const resumo = (c: Conversa) => ({
  comeco: iso(c.started_at), entrou: iso(c.last_in_at), saiu: iso(c.last_out_at), resposta: c.first_reply_seconds,
});

/** A mesma regra, escrita de outro jeito: a partir da lista inteira de mensagens, em ordem. Em menos de 10 s é a automática. */
function esperado(ditas: Dita[]) {
  const grupos: Dita[][] = [];
  for (const m of [...ditas].sort((a, b) => a.em - b.em)) {
    const ultimo = grupos.at(-1);
    if (ultimo && m.em - ultimo.at(-1)!.em <= 7 * DIA) ultimo.push(m);
    else grupos.push([m]);
  }
  return grupos.map((g) => {
    const entradas = g.filter((m) => !m.saiu);
    const saidas = g.filter((m) => m.saiu);
    const resposta = entradas.length ? saidas.find((m) => m.em >= entradas[0].em + 10_000) : undefined;
    return {
      comeco: iso(g[0].em), entrou: iso(entradas.at(-1)?.em ?? null), saiu: iso(saidas.at(-1)?.em ?? null),
      resposta: resposta ? (resposta.em - entradas[0].em) / 1000 : null,
    };
  });
}

before(async () => {
  if (PULAR) return;
  await loja("organizations", [
    { id: lojaA, name: `whats ${RUN}`, slug: `whats-a-${RUN}` }, { id: lojaB, name: `whats ${RUN}`, slug: `whats-b-${RUN}` },
  ]);
  await loja("tenant_settings", [lojaA, lojaB].map((tenant_id) => ({ tenant_id, journey_enabled: true, whatsapp_api_enabled: true })));
  const n = await salvarPendente(lojaA, chaveA, `perfil-a-${RUN}`, quem);
  assert.equal(await ligarNumero(lojaA, n.id, contaA), "ligou");
  await banco().from("journey_whatsapp").update({ connected_at: iso(agora - 100 * DIA) }).eq("tenant_id", lojaA);
});
after(async () => {
  if (PULAR) return;
  await banco().from("organizations").delete().in("id", [lojaA, lojaB]);
});

test("vinte conversas sorteadas, embaralhadas e com aviso repetido: sempre o mesmo que em ordem", { skip: PULAR }, async () => {
  await Promise.all(
    Array.from({ length: 20 }, async (_, i) => {
      const contato = `sorteio-${i}`;
      const ditas: Dita[] = Array.from({ length: 12 }, () => ({
        saiu: Math.random() < 0.5,
        // Metade perto uma da outra, metade espalhada, para cair dos dois lados dos 7 dias.
        em: agora - Math.floor(Math.random() < 0.5 ? Math.random() * 60 : Math.random() * 40 * 24 * 60) * MIN,
      }));
      const avisos = [...ditas, ...ditas.slice(0, 6)].map((m) => ({ m, o: Math.random() })).sort((a, b) => a.o - b.o).map((x) => x.m);
      for (const m of avisos) assert.equal(await bater(contato, m), true);
      assert.deepEqual((await conversas(contato)).map(resumo), esperado(ditas), JSON.stringify(avisos));
    }),
  );
});

test("dois avisos iguais ao mesmo tempo, e doze juntos: uma conversa só", { skip: PULAR }, async () => {
  const m = { saiu: false, em: agora - 10 * MIN };
  await Promise.all([bater("dobro", m), bater("dobro", m)]);
  assert.deepEqual((await conversas("dobro")).map(resumo), esperado([m]));
  const muitos = Array.from({ length: 12 }, (_, i) => ({ saiu: i % 3 === 0, em: agora - i * MIN }));
  await Promise.all(muitos.map((x) => bater("muitos", x)));
  assert.deepEqual((await conversas("muitos")).map(resumo), esperado(muitos));
});

test("a resposta que chega antes da pergunta; e 7 dias de silêncio começam outra conversa", { skip: PULAR }, async () => {
  await bater("antes", { saiu: true, em: agora - 5 * MIN });
  assert.equal((await conversas("antes"))[0].first_reply_seconds, null);
  await bater("antes", { saiu: false, em: agora - 8 * MIN });
  assert.equal((await conversas("antes"))[0].first_reply_seconds, 180);

  const velha = agora - 20 * DIA;
  await bater("silencio", { saiu: false, em: velha });
  await bater("silencio", { saiu: false, em: velha + 7 * DIA });
  assert.equal((await conversas("silencio")).length, 1);
  await bater("silencio", { saiu: false, em: velha + 14 * DIA + 1000 });
  assert.equal((await conversas("silencio")).length, 2);
});

test("antes de ligar, do futuro, conta de outra loja, loja desligada ou sem liberação: não conta", { skip: PULAR }, async () => {
  const agoraMesmo = { saiu: false, em: agora };
  assert.equal(await bater("fora", { saiu: false, em: agora - 101 * DIA }), false);
  assert.equal(await bater("fora", { saiu: false, em: agora + 10 * MIN }), false);
  assert.equal(await bater("fora", agoraMesmo, contaA, lojaB), false);
  assert.equal(await bater("fora", agoraMesmo, "conta-que-nao-existe"), false);
  for (const coluna of ["journey_enabled", "whatsapp_api_enabled"]) {
    await banco().from("tenant_settings").update({ [coluna]: false }).eq("tenant_id", lojaA);
    assert.equal(await bater("fora", agoraMesmo), false, coluna);
    assert.equal((await chavesDaLoja(lojaA)).whatsapp, false);
    await banco().from("tenant_settings").update({ [coluna]: true }).eq("tenant_id", lojaA);
  }
  assert.deepEqual([...(await conversas("fora")), ...(await conversas("fora", lojaB))], []);
  assert.equal(await bater("dentro", { saiu: false, em: Date.now() + 2 * MIN }), true);
});

test("a mensagem pela rota: conta, e o texto dela não está em tabela, log nem chamada de saída", { skip: PULAR }, async () => {
  const escrito: string[] = [];
  const saidas: string[] = [];
  const niveis = (["log", "info", "warn", "error", "debug"] as const).map((n) => mock.method(console, n, (...a: unknown[]) => { escrito.push(a.map(String).join(" ")); }));
  const deVerdade = globalThis.fetch;
  const rede = mock.method(globalThis, "fetch", (async (alvo: RequestInfo | URL, init?: RequestInit) => {
    saidas.push(`${alvo instanceof Request ? alvo.url : alvo} ${String(init?.body ?? "")}`);
    return deVerdade(alvo, init);
  }) as typeof fetch);
  const mandar = (corpo: string) =>
    POST(new Request("https://app.girumo.test/api/whatsapp/aviso", {
      method: "POST", body: corpo, headers: { "x-zernio-signature": createHmac("sha256", segredoDoAviso(connectStateSecret())).update(corpo).digest("hex") },
    }));
  const daConta = { conta: { accountId: contaA, id: contaA }, conversa: { id: `rota-${RUN}` } };
  const pergunta = JSON.stringify(mensagem("message.received", `${TEXTO} (CAT·7K3F2)`, iso(agora - 3 * MIN)!, daConta));
  try {
    for (const corpo of [pergunta, pergunta, JSON.stringify(mensagem("message.sent", `${TEXTO} resposta`, iso(agora - 2 * MIN)!, daConta)), pergunta.slice(0, 250)]) {
      assert.equal((await mandar(corpo)).status, 202);
    }
    // Ligar a conversa também não leva o texto a lugar nenhum. O código, sim: é por ele que a visita é procurada.
    assert.equal(depois.length, 2, "só mensagem recebida liga alguém");
    for (const t of depois.splice(0)) await t();
    // O banco fora: o caminho do erro também não escreve nada da mensagem, e responde antes dos 5 s da Zernio.
    const recusa = mensagem("message.received", TEXTO, iso(agora)!, { ...daConta, conversa: { id: `rota-${RUN}` } });
    rede.mock.mockImplementation((async () => { throw new Error(`rede caiu com ${TEXTO}`); }) as typeof fetch);
    const antes = Date.now();
    assert.equal((await mandar(JSON.stringify(recusa))).status, 500);
    assert.ok(Date.now() - antes < 4500, `levou ${Date.now() - antes} ms`);
  } finally {
    rede.mock.restore();
    for (const n of niveis) n.mock.restore();
  }
  const achadas = await conversas(`rota-${RUN}`);
  assert.deepEqual(achadas.map((c) => [c.first_reply_seconds, c.phone_key, c.person_id, c.visit_id]), [[60, chaveA, null, null]]);

  assert.ok(saidas.length >= 6 && escrito.length === 1, `${saidas.length} saídas e ${escrito.length} linhas de log`);
  assert.match(saidas.join("\n"), /7K3F2/);
  assert.doesNotMatch(saidas.join("\n"), /abacaxi|5511900000001|Cliente Exemplo/);
  assert.doesNotMatch(escrito.join("\n"), /abacaxi|7K3F2|5511900000001|Cliente Exemplo/);

  // Todas as tabelas que a API do banco mostra, e em cada uma as linhas da loja (ou as mais recentes, sem loja).
  const base = process.env.SUPABASE_URL!.replace(/\/$/, "");
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const cabecalhos = { apikey: chave, authorization: `Bearer ${chave}` };
  const { definitions } = (await (await fetch(`${base}/rest/v1/`, { headers: cabecalhos })).json()) as { definitions: Record<string, { properties: Record<string, unknown> }> };
  const tabelas = Object.entries(definitions);
  assert.ok(tabelas.length > 80 && tabelas.some(([t]) => t === "journey_talks"), `${tabelas.length} tabelas`);
  let lidas = 0;
  for (const [tabela, { properties }] of tabelas) {
    const filtro = "tenant_id" in properties ? `&tenant_id=eq.${lojaA}` : "";
    const r = await fetch(`${base}/rest/v1/${tabela}?select=*${filtro}&limit=1000`, { headers: cabecalhos });
    const texto = await r.text();
    if (!r.ok) continue;
    lidas += 1;
    assert.ok(!texto.includes(TEXTO) && !(filtro && /7K3F2|5511900000001/.test(texto)), `a mensagem está em ${tabela}`);
  }
  assert.ok(lidas > 80, `só ${lidas} tabelas lidas`);
});

test("contagem de hoje e de 7 dias: só conversa em que a cliente escreveu, por número e por loja", { skip: PULAR }, async () => {
  const outra = `11${String(Number(chaveA.slice(2)) ^ 1).padStart(8, "0")}`;
  const conta = `conta-a2-${RUN}`;
  const n = await salvarPendente(lojaA, outra, `perfil-a2-${RUN}`, quem);
  await ligarNumero(lojaA, n.id, conta);
  await banco().from("journey_whatsapp").update({ connected_at: iso(agora - 100 * DIA) }).eq("id", n.id);
  await bater("c-hoje", { saiu: false, em: agora }, conta);
  await bater("c-ontem", { saiu: false, em: agora - 2 * DIA }, conta);
  await bater("c-velha", { saiu: false, em: agora - 9 * DIA }, conta);
  await bater("c-so-loja", { saiu: true, em: agora }, conta);
  assert.deepEqual((await conversasPorNumero(lojaA)).get(outra), { hoje: 1, sete: 2 });
  assert.equal((await conversasPorNumero(lojaB)).size, 0);
  await cancelarNumero(lojaA, n.id);
  assert.equal(await bater("c-hoje", { saiu: false, em: agora + 1000 }, conta), false, "desligado não conta mais");
  assert.equal((await conversas("c-hoje")).length, 1, "desligar não apaga o que já contou");
});

test("um número só entra numa loja; a tentativa de outra não o segura", { skip: PULAR }, async () => {
  const daB = await salvarPendente(lojaB, chaveA, `perfil-b-${RUN}`, quem);
  assert.equal(await ligadoEmOutraLoja(lojaB, chaveA), true);
  assert.equal(await ligadoEmOutraLoja(lojaA, chaveA), false);
  assert.equal(await ligarNumero(lojaB, daB.id, `conta-b-${RUN}`), "outra_loja");
  assert.equal((await numeroPeloId(lojaB, daB.id))?.situacao, "pendente");
  assert.equal(await numeroPeloId(lojaA, daB.id), null);
  assert.equal((await numeroPelaConta(contaA))?.tenantId, lojaA);
  // Conectar de novo não rebaixa a ligada.
  assert.equal((await salvarPendente(lojaA, chaveA, `perfil-a-${RUN}`, quem)).situacao, "ativa");
  // Ligar de novo a mesma conta não refaz a hora: a mensagem que vem chegando continua valendo.
  const antes = (await numerosDaLoja(lojaA)).find((x) => x.chave === chaveA)!;
  assert.equal(await ligarNumero(lojaA, antes.id, contaA), "ligou");
  assert.equal((await numeroPeloId(lojaA, antes.id))?.ligadoEm, antes.ligadoEm);
  // Cancelada: não liga, a tentativa nova a reabre, e a limpeza com a hora velha não a apaga.
  await cancelarNumero(lojaB, daB.id);
  assert.equal(await ligarNumero(lojaB, daB.id, `conta-b-${RUN}`), "sumiu");
  const velha = (await numeroPeloId(lojaB, daB.id))!;
  assert.equal((await salvarPendente(lojaB, chaveA, `perfil-b-${RUN}`, quem)).situacao, "pendente");
  await apagarCancelada(lojaB, daB.id, velha.situacaoEm);
  assert.equal((await numeroPeloId(lojaB, daB.id))?.situacao, "pendente");
  await cancelarNumero(lojaB, daB.id);
  await apagarCancelada(lojaB, daB.id, (await numeroPeloId(lojaB, daB.id))!.situacaoEm);
  assert.equal(await numeroPeloId(lojaB, daB.id), null);
});

test("queda e volta: um aviso no sino por queda, e fato velho não muda nada", { skip: PULAR }, async () => {
  const sino = async () => ((await banco().from("notifications").select("title, body, href").eq("tenant_id", lojaA).eq("type", "whatsapp_api")).data ?? []) as { body: string }[];
  const { id } = (await numerosDaLoja(lojaA)).find((x) => x.chave === chaveA)!;
  const t = (s: number) => new Date(Date.now() + s * 1000);
  assert.equal(await marcarQueda(lojaA, id, "desconectou", t(-3600)), false, "queda de antes de ligar");
  assert.equal(await marcarQueda(lojaB, id, "desconectou", t(10)), false, "de outra loja");
  const quedas = await Promise.all([marcarQueda(lojaA, id, "desconectou", t(10)), marcarQueda(lojaA, id, "app_desconectado", t(10))]);
  assert.equal(quedas.filter(Boolean).length, 1);
  assert.equal((await sino()).length, 1);
  assert.ok(!(await sino())[0].body.includes(chaveA) && (await sino())[0].body.includes(`final ${chaveA.slice(-4)}`));
  assert.equal(await marcarVolta(lojaA, id, t(5)), false, "volta de antes da queda");
  assert.equal(await marcarVolta(lojaA, id, t(20)), true);
  assert.equal(await marcarQueda(lojaA, id, "desconectou", t(15)), false, "queda atrasada, de antes da volta");
  assert.deepEqual([(await numeroPeloId(lojaA, id))?.situacao, (await sino()).length], ["ativa", 0]);

  // Pela rota, com a queda de propósito ignorada.
  const corpo = JSON.stringify(avisoDaConta("account.disconnected", t(30).toISOString(), { accountId: contaA, disconnectionType: "intentional" }));
  await POST(new Request("https://x.test", { method: "POST", body: corpo, headers: { "x-zernio-signature": createHmac("sha256", segredoDoAviso(connectStateSecret())).update(corpo).digest("hex") } }));
  assert.equal((await numeroPeloId(lojaA, id))?.situacao, "ativa");
});

test("juntar leva as conversas, esquecer apaga, e a faxina tira as de 400 dias", { skip: PULAR }, async () => {
  const [fica, sai, outra] = [randomUUID(), randomUUID(), randomUUID()];
  await loja("journey_people", [fica, sai, outra].map((id) => ({ id, tenant_id: lojaA })));
  const navegador = randomUUID();
  const visita = randomUUID();
  await loja("journey_visitors", { id: navegador, tenant_id: lojaA, visitor_key: `w${RUN}`.padEnd(26, "0").replace(/[ilou]/g, "0"), person_id: sai });
  await loja("journey_visits", {
    id: visita, tenant_id: lojaA, visitor_id: navegador, visit_key: `v${RUN}`.padEnd(26, "0").replace(/[ilou]/g, "0"), person_id: sai, person_via: "cadastro",
    surface: "site", kind: "direto", channel: "Direto", origin: "etiqueta", started_at: iso(agora), last_at: iso(agora),
  });
  const base = { tenant_id: lojaA, phone_key: chaveA, started_at: iso(agora), last_at: iso(agora), last_in_at: iso(agora) };
  const dias = (d: number) => ({ started_at: iso(agora - d * DIA), last_at: iso(agora - d * DIA), last_in_at: iso(agora - d * DIA) });
  await loja("journey_talks", [
    { ...base, contact_ref: "dela", person_id: sai, visit_id: visita }, { ...base, contact_ref: "so-visita", person_id: null, visit_id: visita },
    { ...base, contact_ref: "de-outra", person_id: outra, visit_id: visita }, { ...base, ...dias(401), contact_ref: "vencida", person_id: null, visit_id: null },
    { ...base, ...dias(399), contact_ref: "quase", person_id: null, visit_id: null },
  ]);
  const rpc = async (nome: string, p: object) => {
    const { data, error } = await banco().rpc(nome, p);
    if (error) throw new Error(`${nome}: ${error.message}`);
    return data as unknown;
  };
  await rpc("journey_merge", { p_tenant: lojaA, p_fica: fica, p_sai: sai });
  assert.equal((await conversas("dela"))[0].person_id, fica);
  await rpc("journey_forget", { p_tenant: lojaA, p_pessoa: fica });
  assert.deepEqual([(await conversas("dela")).length, (await conversas("so-visita")).length], [0, 0]);
  const [resto] = await conversas("de-outra");
  assert.deepEqual([resto.person_id, resto.visit_id], [outra, null]);
  const limpo = (await rpc("journey_clean", { p_dias_evento: 90, p_dias_visita: 400, p_limite: 5000 })) as { conversas: number };
  assert.ok(limpo.conversas >= 1);
  assert.deepEqual([(await conversas("vencida")).length, (await conversas("quase")).length], [0, 1]);
});

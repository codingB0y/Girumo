import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, test, type TestContext } from "node:test";

import { contextoDaLoja, processarPedido } from "@/lib/bling/processar-pedido";
import { buildCapiPayload, sendCapiEvent } from "@/lib/campaigns/meta-capi";
import { enviarConversaoDoChat } from "@/lib/chat/lead-google";
import { enviarLeadDoChat } from "@/lib/chat/lead-meta";
import { depsComToken, enviarConversao } from "@/lib/google/data-manager";
import { cadastrar, type DepsDoCadastro, type PedidoDeCadastro } from "@/lib/modelos/cadastro";
import { leadDoLink } from "./link";
import { podeMandar } from "./troca";
import { AGORA as AGORA_DO_BLING, avisar, campanha, CHAVE_DA_MARIA, criarBlingFalso, HORA, iso, linhaPendente, LOJA, pedidoDoBling } from "@/test/bling-falso";

/**
 * O que cada emissor manda pela rede, campo a campo, gravado em `corpos-de-hoje.json` ANTES de a fila existir para eles
 * (24/12/2026). Loja sem `conversions` tem de continuar mandando exatamente isto. Regravar (`GRAVAR_CORPOS=1`) é mudar o que
 * a loja no ar manda à Meta e ao Google.
 */

const ARQUIVO = path.join(process.cwd(), "src/lib/jornada/conversoes/corpos-de-hoje.json");
const PEDIDO = { ip: "203.0.113.9", userAgent: "Navegador" };
const CAMPANHA = "cccccccc-0000-4000-8000-000000000001";
const AGORA = new Date("2026-12-24T12:00:00.700Z");
const FBC = "fb.1.1700000000000.clique";
const FBP = "fb.1.1700000000000.123";

type Enviado = { url: string; corpo: unknown };
let enviados: Enviado[] = [];
const fetchDeVerdade = globalThis.fetch;
beforeEach(() => {
  enviados = [];
  globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
    enviados.push({ url: String(entrada), corpo: JSON.parse(String(init?.body)) });
    return Response.json({ events_received: 1, requestId: "pedido-1" });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = fetchDeVerdade;
});

function conferir(nome: string): void {
  const guardados = JSON.parse(readFileSync(ARQUIVO, "utf8")) as Record<string, Enviado[]>;
  if (process.env.GRAVAR_CORPOS) {
    writeFileSync(ARQUIVO, `${JSON.stringify({ ...guardados, [nome]: enviados }, null, 1)}\n`);
    return;
  }
  assert.ok(guardados[nome]?.length > 0, `${nome}: sem corpo gravado`);
  assert.deepEqual(enviados, guardados[nome]);
}

test("chat: Lead na Meta", async () => {
  const r = await enviarLeadDoChat(
    {
      tenantId: LOJA, sessaoId: "sessao", campaignId: CAMPANHA, eventId: "evento-do-chat", quando: AGORA, whatsapp: "+5511900000001",
      email: "cliente@loja-exemplo.com.br", fbc: FBC, fbp: FBP, pagina: "https://loja-exemplo.com.br/kit", ...PEDIDO, etiqueta: "Quente",
    },
    { campanha: async () => campanha(CAMPANHA, "123456789", "TEST1"), enviar: sendCapiEvent, marcar: async () => {} },
  );
  assert.equal(r, "enviado");
  conferir("chat-meta");
});

test("chat: conversão no Google", async () => {
  const r = await enviarConversaoDoChat(
    { tenantId: LOJA, sessaoId: "sessao", eventId: "evento-do-chat", quando: AGORA, conta: "1234567890", conversao: "33", gclid: "Cj0daVisita" },
    {
      temCredencial: () => true, credencial: async () => ({ tipo: "loja", token: "tk", loginConta: "9876543210", selo: "s" }), marcarReautorizar: async () => {}, marcar: async () => {},
      enviar: (c, validar, token) => enviarConversao(c, validar, depsComToken(token ?? "")),
    },
  );
  assert.equal(r, "enviado");
  conferir("chat-google");
});

async function processar(situacaoId: number): Promise<void> {
  const f = criarBlingFalso();
  f.deps.meta.enviar = sendCapiEvent;
  f.campanhas = [campanha("camp-1", "123456789", "TEST1")];
  f.conexao = f.conexao && { ...f.conexao, metaCampaignId: "camp-1" };
  f.cadastros.push({ phoneKey: CHAVE_DA_MARIA, criadoEm: AGORA_DO_BLING - 5 * HORA, utmCampaign: "promo", utmContent: "video", fbc: FBC, fbp: FBP });
  avisar(f, 71);
  const linha = linhaPendente(71, { snapshot: pedidoDoBling(71, { situacaoId, total: 612.345 }), firstSeenAt: iso(AGORA_DO_BLING - HORA) });
  f.pedidos.set(71, linha);
  if (!f.conexao) throw new Error("sem conexão");
  await processarPedido(contextoDaLoja(LOJA, f.conexao, f.cliente(), f.deps), linha);
}

test("Bling: pedido em aberto e venda", async () => {
  await processar(6);
  await processar(9);
  conferir("bling");
});

test("página pronta: Lead do cadastro", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date"], now: AGORA });
  const depois: (() => Promise<unknown>)[] = [];
  const deps = {
    linkPeloSlug: async () => ({ id: "link", tenant_id: LOJA, slug: "grupo", metadata: {} }),
    campanha: async () => campanha(CAMPANHA, "123456789", "TEST1"),
    gravar: async (_t: string, _l: string | null, c: { eventId: string }) => ({ id: "cadastro", novo: true, eventId: c.eventId }),
    jornadaLigada: async () => false,
    limitar: async () => false,
    // Loja sem `conversions`: o caminho antigo.
    caminho: async () => ({ conversoes: null, loja: null }), pode: async () => true, pelaFila: async () => {}, naLista: async () => false,
    enviarCapi: sendCapiEvent,
    depois: (tarefa: () => Promise<unknown>) => void depois.push(tarefa),
    prazoMs: 600,
  } as unknown as DepsDoCadastro;
  const p: PedidoDeCadastro = {
    tenantId: LOJA, campanha: { id: CAMPANHA, grupoSlug: "grupo" }, naPagina: null, pagina: new URL("https://www.girumo.com.br/s/loja-exemplo/vip?utm_campaign=promo&fbclid=clique"),
    referrer: null, whatsapp: "+5511900000001", eventId: "evento-da-pagina", cookie: `_fbp=${FBP}; _fbc=${FBC}`, gpc: false, ...PEDIDO, host: "www.girumo.com.br",
  };
  await cadastrar(p, deps);
  await Promise.all(depois.map((d) => d()));
  conferir("pagina");
});

// Gravado com o código de antes do C2c.
test("link: Lead do clique, com a Jornada desligada", async () => {
  await leadDoLink(
    {
      tenantId: LOJA, slug: "vip", pixelId: "123456789", token: "t".repeat(60), navegador: null, podeNoCookie: () => false, noCookie: { chave: null, soMedir: false }, cadastroId: null,
      payload: buildCapiPayload({
        eventName: "Lead", eventId: "clique-1", eventTimeMs: AGORA.getTime(), sourceUrl: "https://www.girumo.com.br/r/vip", clientIp: PEDIDO.ip, userAgent: PEDIDO.userAgent,
        fbclid: null, fbp: FBP, campaignName: "Campanha", groupId: null, testCode: undefined,
      }),
    },
    { caminho: async () => ({ conversoes: null, loja: null }), pode: podeMandar, enviar: sendCapiEvent },
  );
  conferir("link");
});

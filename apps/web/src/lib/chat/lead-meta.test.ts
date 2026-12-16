import assert from "node:assert/strict";
import { mock, test } from "node:test";

import type { CampanhaComMetadata } from "@/lib/bling/eventos-meta";
import type { CapiPayload } from "@/lib/campaigns/meta-capi";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";

import { enviarLeadDoChat, eventoLeadDoChat, type DepsDoLead, type LeadDoChat } from "./lead-meta";

const TOKEN = "T".repeat(60);
const LEAD: LeadDoChat = {
  tenantId: "loja-a",
  sessaoId: "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d",
  campaignId: "camp-1",
  eventId: "3f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b",
  quando: new Date("2026-12-06T12:00:00.500Z"),
  whatsapp: "+5511900000000",
  email: "ana@loja-exemplo.com.br",
  fbc: "fb.1.1765022400000.IwAR0exemplo",
  fbp: "fb.1.1765022400000.1234567890",
  pagina: "https://loja-exemplo.com.br/atendimento",
  ip: "203.0.113.7",
  userAgent: "Mozilla/5.0 (iPhone)",
  etiqueta: "quente",
};

function campanha(meta: Record<string, unknown>): CampanhaComMetadata {
  return { id: "camp-1", name: "Atacado", metadata: { settings: { integracoes: { meta } } } };
}
const COM_PIXEL = campanha({ pixel_id: "000000000000000", evento: "Lead", capi_token: TOKEN, test_code: "" });

type Envio = { pixelId: string; token: string; payload: CapiPayload };

function cenario(o: { campanha?: CampanhaComMetadata | null | Error; resposta?: { ok: boolean; error?: string } | Error; marcar?: Error } = {}) {
  const envios: Envio[] = [];
  const marcados: [string, string, string][] = [];
  const buscas: [string, string][] = [];
  const deps: DepsDoLead = {
    campanha: async (tenantId, id) => {
      buscas.push([tenantId, id]);
      if (o.campanha instanceof Error) throw o.campanha;
      return o.campanha === undefined ? COM_PIXEL : o.campanha;
    },
    enviar: async (a) => {
      envios.push(a);
      if (o.resposta instanceof Error) throw o.resposta;
      return o.resposta ?? { ok: true, eventsReceived: 1 };
    },
    marcar: async (tenantId, id, evento) => {
      marcados.push([tenantId, id, evento]);
      if (o.marcar) throw o.marcar;
    },
  };
  return { deps, envios, marcados, buscas };
}

test("evento: Lead de site com o event_id da sessão, telefone e e-mail só em hash, fbc/fbp, IP e user-agent", () => {
  const evento = eventoLeadDoChat(LEAD);
  assert.deepEqual(evento, {
    event_name: "Lead",
    event_time: 1_796_558_400,
    event_id: LEAD.eventId,
    action_source: "website",
    event_source_url: "https://loja-exemplo.com.br/atendimento",
    user_data: {
      client_ip_address: "203.0.113.7",
      client_user_agent: "Mozilla/5.0 (iPhone)",
      fbc: LEAD.fbc,
      fbp: LEAD.fbp,
      // Com e sem o nono dígito: não dá para saber qual dos dois o Meta tem.
      ph: [sha256Hex("5511900000000"), sha256Hex("551100000000")],
      em: [sha256Hex("ana@loja-exemplo.com.br")],
    },
    custom_data: { content_name: "quente" },
  });
  const texto = JSON.stringify(evento);
  assert.ok(!texto.includes("11900000000"), "o telefone não vai em texto");
  assert.ok(!texto.includes("ana@"), "o e-mail não vai em texto");
});

test("evento: sem e-mail, sem cookies, sem página e sem etiqueta, os campos nem aparecem", () => {
  const evento = eventoLeadDoChat({ ...LEAD, email: null, fbc: null, fbp: null, pagina: null, ip: null, etiqueta: null });
  assert.deepEqual(Object.keys(evento.user_data).sort(), ["client_user_agent", "ph"]);
  assert.deepEqual(evento.custom_data, {});
  assert.equal("event_source_url" in evento, false);
});

test("envia com o pixel e o token da campanha do chat e carimba a sessão", async () => {
  const { deps, envios, marcados, buscas } = cenario();
  assert.equal(await enviarLeadDoChat(LEAD, deps), "enviado");
  assert.deepEqual(buscas, [["loja-a", "camp-1"]]);
  assert.equal(envios.length, 1);
  assert.equal(envios[0].pixelId, "000000000000000");
  assert.equal(envios[0].token, TOKEN);
  assert.deepEqual(envios[0].payload, { data: [eventoLeadDoChat(LEAD)] });
  assert.deepEqual(marcados, [["loja-a", LEAD.sessaoId, "capi"]]);
});

test("campanha em modo de teste manda o test_event_code", async () => {
  const { deps, envios } = cenario({ campanha: campanha({ pixel_id: "000000000000000", evento: "Lead", capi_token: TOKEN, test_code: "TEST123" }) });
  await enviarLeadDoChat(LEAD, deps);
  assert.equal(envios[0].payload.test_event_code, "TEST123");
});

test("chat sem campanha, campanha apagada, sem pixel ou sem token: nada é enviado nem carimbado", async () => {
  const semCampanha = cenario();
  assert.equal(await enviarLeadDoChat({ ...LEAD, campaignId: null }, semCampanha.deps), "sem_pixel");
  assert.equal(semCampanha.buscas.length, 0);

  for (const c of [null, campanha({ pixel_id: "", capi_token: TOKEN }), campanha({ pixel_id: "000000000000000", capi_token: "" })]) {
    const { deps, envios, marcados } = cenario({ campanha: c });
    assert.equal(await enviarLeadDoChat(LEAD, deps), "sem_pixel");
    assert.deepEqual([envios.length, marcados.length], [0, 0]);
  }
});

test("Meta recusou, rede caiu ou o banco falhou: nunca lança, não carimba, e o log não leva telefone nem e-mail", async () => {
  const avisos: string[] = [];
  const calado = mock.method(console, "warn", (...partes: unknown[]) => void avisos.push(partes.join(" ")));
  try {
    const recusado = cenario({ resposta: { ok: false, error: "Invalid parameter (código 100)" } });
    assert.equal(await enviarLeadDoChat(LEAD, recusado.deps), "falhou");
    assert.equal(recusado.marcados.length, 0);

    const semRede = cenario({ resposta: new Error("fetch failed") });
    assert.equal(await enviarLeadDoChat(LEAD, semRede.deps), "falhou");
    assert.equal(semRede.marcados.length, 0);

    const semBanco = cenario({ campanha: new Error("banco fora") });
    assert.equal(await enviarLeadDoChat(LEAD, semBanco.deps), "falhou");
    assert.equal(semBanco.envios.length, 0);

    const semCarimbo = cenario({ marcar: new Error("banco fora") });
    assert.equal(await enviarLeadDoChat(LEAD, semCarimbo.deps), "enviado", "o Meta já recebeu");
  } finally {
    calado.mock.restore();
  }
  assert.equal(avisos.length, 4);
  for (const aviso of avisos) {
    assert.match(aviso, /^\[chat\/capi\] loja-a: /);
    assert.ok(!/11900000000|ana@|203\.0\.113\.7|iPhone/.test(aviso), aviso);
  }
});

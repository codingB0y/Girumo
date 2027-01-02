import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";

import { servirBanco } from "@/test/banco-em-memoria";
import { noPedido } from "@/test/pedido-do-next";

/**
 * Post com arquivo que não está mais guardado é recusado na hora, em todo caminho que cria ou agenda. Aceito, ele só falharia
 * na hora de sair: foi assim que um modelo da Biblioteca, com o vídeo apagado pela limpeza, virou uma manhã de posts perdidos.
 */

const LOJA = "11111111-1111-4111-8111-111111111111";
const OUTRA_LOJA = "22222222-2222-4222-8222-222222222222";
const DONO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DISPARO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const GRUPO = "120363001@g.us";
const ANTES = "2026-10-01T00:00:00Z";

const caminho = (loja: string, arquivo: string) => `${loja}/media/${arquivo}`;
const idDe = (onde: string) => Buffer.from(onde, "utf8").toString("base64url");
const guardado = caminho(LOJA, "cccccccc-cccc-4ccc-8ccc-cccccccccccc.mp4");
const daOutra = caminho(OUTRA_LOJA, "dddddddd-dddd-4ddd-8ddd-dddddddddddd.mp4");
const SEM_ARQUIVO = {
  apagado: idDe(caminho(LOJA, "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.mp4")),
  "de outra loja": idDe(daOutra),
  "fora do formato": "isto-nao-e-um-arquivo",
};

const banco = servirBanco();
let cookie = "";
let frase = "";

before(async () => {
  process.env.AUTH_SECRET ??= "segredo-do-teste";
  process.env.HUBFLOW_USE_SUPABASE = "1";
  const { SESSION_COOKIE, signSession } = await import("@/lib/auth");
  cookie = `${SESSION_COOKIE}=${await signSession(DONO)}`;
  frase = (await import("@/lib/media-store")).ARQUIVO_NAO_EXISTE;
});

beforeEach(() => {
  const agora = new Date().toISOString();
  banco.falhar = null;
  banco.escritas = [];
  banco.tabelas = {
    "auth.users": [{ id: DONO, email: "dono@loja.test" }],
    memberships: [{ user_id: DONO, tenant_id: LOJA, role: "owner", modules: [], accepted_at: ANTES, created_at: ANTES }],
    session_revocations: [],
    subscriptions: [{ tenant_id: LOJA, status: "active", metadata: {}, current_period_end: null, created_at: ANTES, plans: { limits: {} } }],
    campaign_groups: [{ id: "campanha-1", tenant_id: LOJA, name: "Loja Exemplo", slug: "exemplo", group_ids: [GRUPO], whatsapp_community_jid: null }],
    instances: [{ id: "numero-1", tenant_id: LOJA, purpose: "grupos", phone: "5511999990000", status: "connected", connected_at: agora, last_seen_at: agora, metadata: {}, updated_at: agora }],
    uploads: [LOJA, OUTRA_LOJA].map((tenant_id, i) => ({ id: `arquivo-${i}`, tenant_id, kind: "media", bucket: "uploads", path: `uploads/${[guardado, daOutra][i]}` })),
    broadcasts: [],
    schedules: [],
    funnel_events: [],
    "rpc/enqueue_broadcast": [],
    "rpc/record_access": [],
  };
});

const amanha = () => new Date(Date.now() + 86_400_000).toISOString();
/** O que ficou gravado de post, agendamento ou fila. */
const gravado = () => banco.escritas.map((e) => e.tabela).filter((t) => ["broadcasts", "schedules", "rpc/enqueue_broadcast"].includes(t));

async function pedir(rota: (req: Request) => Promise<Response>, corpo: unknown): Promise<Response> {
  const headers = new Headers({ cookie, "content-type": "application/json" });
  const req = new Request("http://girumo.test/api/campanhas/exemplo/messages", { method: "POST", headers, body: JSON.stringify(corpo) });
  return (await noPedido(headers, () => rota(req))).r;
}

const pelaCampanha = async (corpo: Record<string, unknown>) => {
  const { POST } = await import("./campanhas/[slug]/messages/route");
  return pedir((req) => POST(req, { params: Promise.resolve({ slug: "exemplo" }) }), { body: "Oferta", groupIds: [GRUPO], ...corpo });
};

/** Cada caminho recebe o arquivo do post; `undefined` é o post só de texto. */
const CAMINHOS: Record<string, { mandar: (mediaId?: string) => Promise<Response>; grava: string[] }> = {
  "postar agora pela campanha": {
    mandar: (mediaId) => pelaCampanha({ mediaId, mediaType: mediaId && "video" }),
    grava: ["broadcasts", "rpc/enqueue_broadcast"],
  },
  "agendar pela campanha": {
    mandar: (mediaId) => pelaCampanha({ mediaId, mediaType: mediaId && "video", scheduledAt: amanha() }),
    grava: ["broadcasts", "schedules"],
  },
  "criar pela rota de disparos": {
    mandar: async (mediaId) => pedir((await import("./broadcasts/route")).POST, { name: "Oferta", message: "Oferta", groupIds: [GRUPO], mediaId, mediaType: "video" }),
    grava: ["broadcasts"],
  },
  "agendar um post que já existe": {
    mandar: async (mediaId) => {
      banco.tabelas.broadcasts = [{ id: DISPARO, tenant_id: LOJA, status: "sent", media_id: mediaId ?? null }];
      return pedir((await import("./schedules/route")).POST, { campaignName: "Oferta", campaignId: DISPARO, scheduledAt: amanha() });
    },
    grava: ["schedules"],
  },
};

for (const [nome, { mandar, grava }] of Object.entries(CAMINHOS)) {
  test(`${nome}: sem o arquivo, recusa com a frase e não grava nada`, async () => {
    for (const [qual, mediaId] of Object.entries(SEM_ARQUIVO)) {
      const res = await mandar(mediaId);
      assert.equal(res.status, 400, qual);
      assert.deepEqual(await res.json(), { error: frase }, qual);
      assert.deepEqual(gravado(), [], qual);
    }
  });

  test(`${nome}: com o arquivo guardado, segue`, async () => {
    const res = await mandar(idDe(guardado));
    assert.equal(res.status, 201);
    assert.deepEqual(gravado(), grava);
    assert.equal(banco.tabelas.broadcasts[0].media_id, idDe(guardado));
  });

  test(`${nome}: post só de texto não pergunta por arquivo`, async () => {
    banco.falhar = (_metodo, tabela) => tabela === "uploads";
    const res = await mandar();
    assert.equal(res.status, 201);
    assert.deepEqual(gravado(), grava);
  });
}

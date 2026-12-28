import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";

import { createEvolutionSender, EvolutionSendError, SEND_TIMEOUT_MS } from "./evolution-sender.js";

type Captured = { url: string; init: RequestInit };

function fakeFetch(response: Response, captured?: Captured[]) {
  return async (url: string, init: RequestInit): Promise<Response> => {
    captured?.push({ url, init });
    return response;
  };
}

function ok(): Response {
  return new Response(JSON.stringify({ key: { id: "abc" } }), { status: 201 });
}

test("sendText: POST /message/sendText/{instance} com { number, text } e apikey", async () => {
  const captured: Captured[] = [];
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com/",
    apiKey: "secret-key",
    fetchImpl: fakeFetch(ok(), captured),
  });

  await sender.sendText("gr_abc", "5511999990002", "olá");

  assert.equal(captured.length, 1);
  assert.equal(captured[0].url, "https://wa.example.com/message/sendText/gr_abc");
  assert.equal(captured[0].init.method, "POST");
  const headers = captured[0].init.headers as Record<string, string>;
  assert.equal(headers.apikey, "secret-key");
  assert.deepEqual(JSON.parse(captured[0].init.body as string), { number: "5511999990002", text: "olá" });
});

test("sendText: baseUrl sem barra final também funciona (encodeURIComponent no instanceName)", async () => {
  const captured: Captured[] = [];
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: fakeFetch(ok(), captured),
  });
  await sender.sendText("gr a/b", "551199", "x");
  assert.equal(captured[0].url, "https://wa.example.com/message/sendText/gr%20a%2Fb");
});

test("sendText: HTTP não-ok vira EvolutionSendError com o status", async () => {
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: fakeFetch(new Response("bad number", { status: 400 })),
  });
  await assert.rejects(
    () => sender.sendText("gr_abc", "x", "y"),
    (err: unknown) => err instanceof EvolutionSendError && err.status === 400,
  );
});

test("sendText: erro de rede vira EvolutionSendError status 0", async () => {
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: async () => {
      throw new Error("boom");
    },
  });
  await assert.rejects(
    () => sender.sendText("gr_abc", "x", "y"),
    (err: unknown) => err instanceof EvolutionSendError && err.status === 0,
  );
});

test("sendMedia: documento leva fileName e mimetype pra Evolution", async () => {
  const captured: Captured[] = [];
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: fakeFetch(ok(), captured),
  });

  await sender.sendMedia("gr_abc", "12036@g.us", {
    media: "https://signed.example/c.pdf",
    mediatype: "document",
    caption: "Catálogo",
    fileName: "Catalogo.pdf",
    mimetype: "application/pdf",
  });

  assert.equal(captured[0].url, "https://wa.example.com/message/sendMedia/gr_abc");
  assert.deepEqual(JSON.parse(captured[0].init.body as string), {
    number: "12036@g.us",
    mediatype: "document",
    media: "https://signed.example/c.pdf",
    caption: "Catálogo",
    fileName: "Catalogo.pdf",
    mimetype: "application/pdf",
  });
});

test("sendAudio: POST /message/sendWhatsAppAudio/{instance} com encoding pra sair como nota de voz", async () => {
  const captured: Captured[] = [];
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: fakeFetch(ok(), captured),
  });

  await sender.sendAudio("gr_abc", "12036@g.us", { audio: "https://signed.example/a.mp3" });

  assert.equal(captured[0].url, "https://wa.example.com/message/sendWhatsAppAudio/gr_abc");
  assert.deepEqual(JSON.parse(captured[0].init.body as string), {
    number: "12036@g.us",
    audio: "https://signed.example/a.mp3",
    encoding: true,
  });
});

// --- saiu ou não saiu? (só quem tem certeza de que não saiu pode tentar de novo) ---

/** Servidor local de verdade: o nome do erro de uma conexão que cai é o do Node, não um inventado aqui. */
async function withServer(
  handler: http.RequestListener,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

async function sendErrorOf(config: Partial<Parameters<typeof createEvolutionSender>[0]>): Promise<EvolutionSendError> {
  const sender = createEvolutionSender({ baseUrl: "http://127.0.0.1:1", apiKey: "k", ...config });
  try {
    await sender.sendMedia("gr_abc", "12036@g.us", { media: "https://signed.example/v.mp4", mediatype: "video" });
  } catch (err) {
    assert.ok(err instanceof EvolutionSendError);
    return err;
  }
  throw new Error("o envio deveria ter falhado");
}

test("a Evolution não respondeu no prazo: sem confirmação, pode ter saído", async () => {
  await withServer(
    () => {}, // recebe o pedido e nunca responde
    async (baseUrl) => {
      const err = await sendErrorOf({ baseUrl, timeoutMs: 50 });
      assert.equal(err.status, 0);
      assert.equal(err.unconfirmed, true);
      assert.match(err.message, /TimeoutError/);
    },
  );
});

test("a conexão caiu depois de a Evolution receber o pedido: sem confirmação", async () => {
  await withServer(
    (req) => req.resume().on("end", () => req.socket.destroy()),
    async (baseUrl) => {
      const err = await sendErrorOf({ baseUrl });
      assert.equal(err.status, 0);
      assert.equal(err.unconfirmed, true);
    },
  );
});

test("a Evolution nem estava no ar (porta fechada, nome que não resolve): não saiu, dá para tentar de novo", async () => {
  let closedUrl = "";
  await withServer(() => {}, async (baseUrl) => {
    closedUrl = baseUrl;
  });
  const refused = await sendErrorOf({ baseUrl: closedUrl });
  assert.equal(refused.unconfirmed, false);
  assert.match(refused.message, /ECONNREFUSED/);

  const noDns = await sendErrorOf({ baseUrl: "http://evolution.invalid" });
  assert.equal(noDns.unconfirmed, false);
});

/** Resposta de erro que chega depois de `ms` (relógio falso: o teste não espera de verdade). */
function respondsAfter(t: TestContext, ms: number, status: number): () => Promise<Response> {
  return async () => {
    t.mock.timers.setTime(Date.now() + ms);
    return new Response("boom", { status });
  };
}

test("a Evolution respondeu com erro, na hora ou depois de um minuto: não saiu, dá para tentar de novo", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  for (const status of [400, 429, 500]) {
    for (const ms of [40, 60_000]) {
      const err = await sendErrorOf({ fetchImpl: respondsAfter(t, ms, status) });
      assert.equal(err.status, status);
      assert.equal(err.unconfirmed, false, `${status} depois de ${ms} ms`);
    }
  }
});

test("a Evolution mandou e não conseguiu gravar no banco dela: pode ter saído; banco fora antes de mandar, não", async () => {
  // Os dois corpos são da v2.3.7 com o banco derrubado de propósito, depois e antes de o post sair.
  const depois =
    '{"status":400,"error":"Bad Request","response":{"message":["PrismaClientKnownRequestError: \\nInvalid `this.prismaRepository.contact.findMany()` invocation in"]}}';
  const antes =
    '{"status":500,"error":"Internal Server Error","response":{"message":"\\nInvalid `this.prismaRepository.contact.findMany()` invocation in"}}';
  assert.equal((await sendErrorOf({ fetchImpl: fakeFetch(new Response(depois, { status: 400 })) })).unconfirmed, true);
  assert.equal((await sendErrorOf({ fetchImpl: fakeFetch(new Response(antes, { status: 500 })) })).unconfirmed, false);
});

test("502/504 do gateway: na hora é a Evolution reiniciando (tenta de novo); depois de segundos, ela caiu no meio", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  for (const status of [502, 504]) {
    assert.equal((await sendErrorOf({ fetchImpl: respondsAfter(t, 40, status) })).unconfirmed, false, `${status} na hora`);
    assert.equal((await sendErrorOf({ fetchImpl: respondsAfter(t, 9_300, status) })).unconfirmed, true, `${status} tarde`);
  }
});

test("o prazo padrão do envio passa dos 60 s do Baileys e cabe nos 2 min do lease, com folga para gravar o desfecho", async (t) => {
  assert.ok(SEND_TIMEOUT_MS > 60_000);
  assert.ok(SEND_TIMEOUT_MS <= 100_000);
  const prazo = t.mock.method(AbortSignal, "timeout");
  await sendErrorOf({ fetchImpl: fakeFetch(new Response("boom", { status: 500 })) });
  assert.deepEqual(prazo.mock.calls.map((c) => c.arguments), [[SEND_TIMEOUT_MS]]);
});

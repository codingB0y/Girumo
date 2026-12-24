import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { test } from "node:test";

import { contaDeServico, criarTokenDeAcesso, ESCOPO_BUSCA, tokenDaBusca, tokenDeAcesso as tokenPadrao, VARIAVEL_DA_CONTA } from "./conta-de-servico";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const EMAIL = "girumo-exemplo@projeto-exemplo.iam.gserviceaccount.com";
const JSON_CRU = JSON.stringify({ type: "service_account", client_email: EMAIL, private_key: PEM });

const b64 = (s: string) => Buffer.from(s, "base64url").toString("utf8");

test("credencial: JSON cru, base64, ausente e torto", () => {
  assert.equal(VARIAVEL_DA_CONTA, "GOOGLE_ADS_SERVICE_ACCOUNT_JSON");
  assert.deepEqual(contaDeServico({ [VARIAVEL_DA_CONTA]: JSON_CRU }), { email: EMAIL, chavePrivada: PEM });
  assert.deepEqual(contaDeServico({ [VARIAVEL_DA_CONTA]: Buffer.from(JSON_CRU).toString("base64") }), { email: EMAIL, chavePrivada: PEM });
  assert.equal(contaDeServico({}), null);
  assert.equal(contaDeServico({ [VARIAVEL_DA_CONTA]: "   " }), null);
  assert.equal(contaDeServico({ [VARIAVEL_DA_CONTA]: "{torto" }), null);
  assert.equal(contaDeServico({ [VARIAVEL_DA_CONTA]: JSON.stringify({ client_email: EMAIL }) }), null);
  assert.equal(contaDeServico({ [VARIAVEL_DA_CONTA]: JSON.stringify({ client_email: EMAIL, private_key: "nao-e-pem" }) }), null);
});

function cenario(opc: { resposta?: () => Response | Promise<Response>; t0?: number } = {}) {
  const pedidos: { url: string; init: RequestInit }[] = [];
  let t = opc.t0 ?? 1_800_000_000_000;
  let n = 0;
  const deps = {
    fetch: (async (url: string, init: RequestInit) => {
      pedidos.push({ url, init });
      n++;
      return opc.resposta ? opc.resposta() : new Response(JSON.stringify({ access_token: `tok-${n}`, expires_in: 3600 }), { status: 200 });
    }) as unknown as typeof fetch,
    agora: () => t,
    conta: { email: EMAIL, chavePrivada: PEM },
  };
  return { deps, pedidos, avancar: (ms: number) => (t += ms) };
}

test("token: JWT RS256 com os claims certos, assinatura verificável, troca no endpoint do Google", async () => {
  const c = cenario();
  const tokenDeAcesso = criarTokenDeAcesso();
  assert.equal(await tokenDeAcesso(c.deps), "tok-1");
  assert.equal(c.pedidos.length, 1);
  assert.equal(c.pedidos[0].url, "https://oauth2.googleapis.com/token");
  assert.equal(c.pedidos[0].init.method, "POST");
  assert.ok(c.pedidos[0].init.signal, "tem tempo limite");
  const corpo = new URLSearchParams(String(c.pedidos[0].init.body));
  assert.equal(corpo.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
  const jwt = corpo.get("assertion") ?? "";
  const [h, p, assinatura] = jwt.split(".");
  assert.deepEqual(JSON.parse(b64(h)), { alg: "RS256", typ: "JWT" });
  const iat = Math.floor(1_800_000_000_000 / 1000);
  assert.deepEqual(JSON.parse(b64(p)), {
    iss: EMAIL,
    scope: "https://www.googleapis.com/auth/datamanager",
    aud: "https://oauth2.googleapis.com/token",
    iat,
    exp: iat + 3600,
  });
  const v = createVerify("RSA-SHA256");
  v.update(`${h}.${p}`);
  assert.equal(v.verify(publicKey, Buffer.from(assinatura, "base64url")), true);
});

test("token: reusa em memória até 60 s antes de vencer e renova depois", async () => {
  const c = cenario();
  const tokenDeAcesso = criarTokenDeAcesso();
  assert.equal(await tokenDeAcesso(c.deps), "tok-1");
  c.avancar(3_500_000);
  assert.equal(await tokenDeAcesso(c.deps), "tok-1");
  assert.equal(c.pedidos.length, 1);
  c.avancar(60_000); // 3.560 s: dentro da folga de 60 s
  assert.equal(await tokenDeAcesso(c.deps), "tok-2");
  assert.equal(c.pedidos.length, 2);
});

test("token: erro do endpoint não lança e não vaza a chave nem a resposta", async () => {
  for (const resposta of [
    () => new Response(JSON.stringify({ error: "invalid_grant", error_description: PEM }), { status: 400 }),
    () => {
      throw new Error(`falha de rede ${PEM}`);
    },
    () => new Response("lixo", { status: 200 }),
  ]) {
    const c = cenario({ resposta });
    const r = await criarTokenDeAcesso()(c.deps);
    assert.equal(r, null);
  }
});

test("token da busca: escopo só de leitura do Search Console e cache separado do de envio", async () => {
  assert.equal(ESCOPO_BUSCA, "https://www.googleapis.com/auth/webmasters.readonly");
  const c = cenario();
  assert.equal(await tokenDaBusca(c.deps), "tok-1");
  const jwt = new URLSearchParams(String(c.pedidos[0].init.body)).get("assertion") ?? "";
  assert.equal(JSON.parse(b64(jwt.split(".")[1])).scope, ESCOPO_BUSCA);
  assert.equal(await tokenPadrao(c.deps), "tok-2");
  assert.equal(await tokenDaBusca(c.deps), "tok-1");
});

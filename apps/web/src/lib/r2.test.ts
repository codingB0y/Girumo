import assert from "node:assert/strict";
import test from "node:test";

import { getAssinado, presignS3, r2Alcancavel, r2Config, r2Listar, r2Url } from "./r2";

test("presignS3 bate com o exemplo da documentação da AWS (URL pré-assinada de GET)", () => {
  const url = presignS3({
    method: "GET",
    host: "examplebucket.s3.amazonaws.com",
    path: "/test.txt",
    region: "us-east-1",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    expiresIn: 86400,
    now: new Date("2013-05-24T00:00:00Z"),
  });
  assert.equal(
    url,
    "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
      "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" +
      "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host" +
      "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
  );
});

test("getAssinado bate com o exemplo da documentação da AWS (listar o bucket, assinatura no cabeçalho)", () => {
  const { url, headers } = getAssinado({
    host: "examplebucket.s3.amazonaws.com",
    path: "/",
    region: "us-east-1",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    query: { prefix: "J", "max-keys": "2" },
    now: new Date("2013-05-24T00:00:00Z"),
  });
  assert.equal(url, "https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J");
  assert.deepEqual(headers, {
    "x-amz-content-sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "x-amz-date": "20130524T000000Z",
    authorization:
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;x-amz-content-sha256;x-amz-date" +
      ",Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7",
  });
});

test("cabeçalho assinado entra na lista e muda a assinatura", () => {
  const base = {
    method: "PUT" as const,
    host: "h",
    path: "/b/k",
    region: "auto",
    accessKeyId: "a",
    secretAccessKey: "s",
    expiresIn: 60,
    now: new Date("2026-12-25T00:00:00Z"),
  };
  const sem = presignS3(base);
  const com = presignS3({ ...base, headers: { "Content-Type": "video/mp4" } });
  assert.match(com, /X-Amz-SignedHeaders=content-type%3Bhost/);
  assert.notEqual(sem.split("X-Amz-Signature=")[1], com.split("X-Amz-Signature=")[1]);
});

test("r2Config: desligado sem MEDIA_STORAGE=r2, erro se ligado e incompleto", () => {
  assert.equal(r2Config({}), null);
  assert.equal(r2Config({ MEDIA_STORAGE: "supabase", R2_ACCOUNT_ID: "x" }), null);
  assert.throws(() => r2Config({ MEDIA_STORAGE: "r2", R2_ACCOUNT_ID: "x" }));
  assert.deepEqual(
    r2Config({ MEDIA_STORAGE: "R2", R2_ACCOUNT_ID: "acc", R2_BUCKET: "b", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s" }),
    { accountId: "acc", bucket: "b", accessKeyId: "k", secretAccessKey: "s" },
  );
});

test("r2Url aponta para o endpoint da conta, com bucket e caminho codificados", () => {
  const url = r2Url(
    { accountId: "acc", bucket: "girumo-media", accessKeyId: "k", secretAccessKey: "s" },
    "GET",
    "11111111-1111-4111-8111-111111111111/media/a b.jpg",
    60,
  );
  assert.ok(url.startsWith("https://acc.r2.cloudflarestorage.com/girumo-media/11111111-1111-4111-8111-111111111111/media/a%20b.jpg?"));
});

const R2 = { accountId: "acc", bucket: "girumo-media", accessKeyId: "k", secretAccessKey: "s" };

test("r2Alcancavel: as credenciais valem mesmo com MEDIA_STORAGE desligado, e pela metade é erro, nunca 'não há R2'", () => {
  const env = { R2_ACCOUNT_ID: "acc", R2_BUCKET: "girumo-media", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s" };
  assert.deepEqual(r2Alcancavel(env), R2);
  assert.deepEqual([r2Alcancavel({}), r2Alcancavel({ MEDIA_STORAGE: "supabase" })], [null, null]);
  for (const nome of Object.keys(env)) {
    assert.throws(() => r2Alcancavel({ ...env, [nome]: " " }), /O R2 exige/, `sem ${nome}`);
    assert.throws(() => r2Alcancavel({ [nome]: "x" }), /O R2 exige/, `só ${nome}`);
  }
  assert.throws(() => r2Alcancavel({ MEDIA_STORAGE: "r2" }), /O R2 exige/);
});

test("r2Listar: junta as páginas, desfaz a chave codificada e assina no cabeçalho, porque o R2 só promete URL pré-assinada de arquivo", async (t) => {
  const pedidos: URL[] = [];
  const assinaturas: string[] = [];
  const pagina = (itens: string, fim: string) => new Response(`<?xml version="1.0"?><ListBucketResult><Name>girumo-media</Name>${itens}${fim}</ListBucketResult>`);
  t.mock.method(globalThis, "fetch", async (alvo: string, init: { headers: Record<string, string> }) => {
    const url = new URL(alvo);
    pedidos.push(url);
    assinaturas.push(init.headers.authorization);
    return url.searchParams.get("continuation-token") === "1/x+y="
      ? pagina("<Contents><Key>loja%2Fmedia%2Fb.jpg</Key><Size>7</Size></Contents>", "<IsTruncated>false</IsTruncated>")
      : pagina("<Contents><Key>loja%2Fmedia%2Fa+b%2B%C3%A9.jpg</Key><Size>5</Size></Contents>", "<IsTruncated>true</IsTruncated><NextContinuationToken>1/x+y=</NextContinuationToken>");
  });
  assert.deepEqual(await r2Listar(R2, "loja/"), [{ chave: "loja/media/a b+é.jpg", bytes: 5 }, { chave: "loja/media/b.jpg", bytes: 7 }]);
  assert.deepEqual(pedidos.map((u) => [u.host, u.pathname, u.searchParams.get("list-type"), u.searchParams.get("prefix")]), Array(2).fill(["acc.r2.cloudflarestorage.com", "/girumo-media", "2", "loja/"]));
  assert.ok(assinaturas.every((a) => /^AWS4-HMAC-SHA256 Credential=k\/\d{8}\/auto\/s3\/aws4_request,.*,Signature=[0-9a-f]{64}$/.test(a)), assinaturas.join());
  assert.ok(pedidos.every((u) => ![...u.searchParams.keys()].some((k) => k.startsWith("X-Amz-"))));
});

test("r2Listar: arquivo de fora do prefixo é erro, porque quem lista vai apagar", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("<ListBucketResult><Contents><Key>loja%2Fa.jpg</Key><Size>1</Size></Contents><Contents><Key>outra%2Fb.jpg</Key><Size>1</Size></Contents><IsTruncated>false</IsTruncated></ListBucketResult>"));
  await assert.rejects(r2Listar(R2, "loja/"), /fora do prefixo/);
});

test("r2Listar: erro, ou resposta que não é a listagem, nunca vira 'nenhum arquivo', e o pedido tem prazo", async (t) => {
  let resposta = new Response("", { status: 403 });
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.ok(init.signal instanceof AbortSignal, "sem prazo, um R2 mudo prende a função até ela ser cortada");
    return resposta;
  });
  await assert.rejects(r2Listar(R2, "loja/"), /R2 LIST respondeu 403/);
  resposta = new Response("<html>manutenção</html>");
  await assert.rejects(r2Listar(R2, "loja/"), /devolveu outra coisa/);
});

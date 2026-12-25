import assert from "node:assert/strict";
import test from "node:test";

import { presignS3, r2Config, r2Url } from "./r2.js";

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

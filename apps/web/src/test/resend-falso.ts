/** Um Resend de mentira para o teste inteiro: guarda o que sairia, e recusa quando `recusa` está ligado. */
import { after, before, beforeEach } from "node:test";

export function servirResend() {
  const resend = { emails: [] as { to: string; subject: string; html: string }[], recusa: false };
  const original = globalThis.fetch;
  before(() => {
    process.env.RESEND_API_KEY = "re_chave_falsa";
    process.env.NEXT_PUBLIC_APP_URL = "https://app.exemplo.test";
    globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = entrada instanceof Request ? entrada.url : String(entrada);
      if (!url.startsWith("https://api.resend.com/")) return original(entrada, init);
      if (resend.recusa) return new Response(JSON.stringify({ name: "validation_error", message: "recusado" }), { status: 422 });
      resend.emails.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: "e-1" }), { status: 200 });
    }) as typeof fetch;
  });
  after(() => {
    globalThis.fetch = original;
  });
  beforeEach(() => {
    resend.emails.length = 0;
    resend.recusa = false;
  });
  return resend;
}

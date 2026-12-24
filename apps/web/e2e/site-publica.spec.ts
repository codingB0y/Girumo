import { expect, test, type APIResponse } from "@playwright/test";

/**
 * Páginas-modelo da loja (`/s/…`, Jornada M2), sem sessão. A página de verdade ganha e2e com o primeiro modelo (M3); aqui
 * se prova que a rota não cai no login, sai com uma CSP só e não diz nada de loja que não existe. CSP em dobro só a
 * Vercel mostra (o `next start` junta dois headers iguais): conferir no preview.
 */
test.use({ storageState: { cookies: [], origins: [] } });

function csps(res: APIResponse): string[] {
  return res.headersArray().filter((h) => h.name.toLowerCase() === "content-security-policy").map((h) => h.value);
}

for (const metodo of ["get", "head"] as const) {
  test(`${metodo.toUpperCase()} de loja que não existe: 404 seco, noindex, uma CSP com nonce`, async ({ request }) => {
    const res = await request[metodo]("/s/loja-que-nao-existe/vip", { maxRedirects: 0 });
    expect(res.status()).toBe(404);
    expect(res.headers()["x-robots-tag"]).toBe("noindex");
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(csps(res)).toHaveLength(1);
    expect(csps(res)[0]).toMatch(/^default-src 'none'; script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    if (metodo === "get") expect(await res.text()).toBe("Página não encontrada.");
  });
}

test("caminho interno do domínio de lojista não existe no host da Girumo", async ({ request }) => {
  const res = await request.get("/s/_dominio/vip", { maxRedirects: 0 });
  expect(res.status()).toBe(404);
  expect(await res.text()).toBe("Página não encontrada.");
});

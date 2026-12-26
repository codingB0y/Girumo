import { expect, test } from "@playwright/test";

/** As páginas antigas saíram do ar: o endereço salvo num anúncio velho cai na home com os utm_*. */
for (const rota of ["/lp", "/lp2", "/lp3", "/lp4", "/page2", "/home-v2", "/home-nova"]) {
  test(`${rota} redireciona para a home guardando a query`, async ({ request }) => {
    const resposta = await request.get(`${rota}?utm_source=anuncio&utm_campaign=antiga`, { maxRedirects: 0 });
    expect(resposta.status()).toBe(308);
    const destino = new URL(resposta.headers()["location"], "http://base.invalid");
    expect(destino.pathname).toBe("/");
    expect(destino.search).toBe("?utm_source=anuncio&utm_campaign=antiga");
  });
}

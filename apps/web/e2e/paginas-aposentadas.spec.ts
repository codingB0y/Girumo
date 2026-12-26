import { expect, test } from "@playwright/test";

/** Endereços antigos: o que ficou salvo num anúncio velho cai na página que está no ar, com os utm_*. */
const DESTINOS = {
  "/lp": "/",
  "/lp3": "/",
  "/lp4": "/",
  "/page2": "/",
  "/home-v2": "/",
  "/home-nova": "/lp2",
} as const;

for (const [rota, destino] of Object.entries(DESTINOS)) {
  test(`${rota} redireciona para ${destino} guardando a query`, async ({ request }) => {
    const resposta = await request.get(`${rota}?utm_source=anuncio&utm_campaign=antiga`, { maxRedirects: 0 });
    expect(resposta.status()).toBe(308);
    const chegada = new URL(resposta.headers()["location"], "http://base.invalid");
    expect(chegada.pathname).toBe(destino);
    expect(chegada.search).toBe("?utm_source=anuncio&utm_campaign=antiga");
  });
}

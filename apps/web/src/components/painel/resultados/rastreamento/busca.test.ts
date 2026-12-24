import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { RespostaDaBusca } from "@/lib/jornada/busca/testar";

import { CartaoDaBusca } from "./busca";

const EMAIL = "girumo-exemplo@projeto-exemplo.iam.gserviceaccount.com";
const SEM_LIGAR: RespostaDaBusca = { disponivel: true, email: EMAIL, podeMudar: true, sites: ["loja-exemplo.com.br"], conexao: null };
const LIGADA = { endereco: "loja-exemplo.com.br", tipo: "dominio" as const, status: "ativa" as const, lidaEm: "2026-12-24T09:00:00Z", aviso: null };

const desenhar = (dados: RespostaDaBusca, recado: { erro: boolean; texto: string } | null = null) =>
  renderToStaticMarkup(
    createElement(CartaoDaBusca, { dados, agora: new Date("2026-12-24T12:00:00Z"), recado, testando: false, aoTestar: () => {} }),
  );
const temTestar = (html: string) => />Testar</.test(html);

test("para ligar: os passos abertos, o e-mail para copiar e o Testar", () => {
  const html = desenhar(SEM_LIGAR);
  assert.match(html, /Busca de graça no Google/);
  assert.match(html, /<details open=""/);
  assert.match(html, /<ol/);
  assert.match(html, /href="https:\/\/search\.google\.com\/search-console" target="_blank" rel="noreferrer"/);
  assert.ok(html.includes(EMAIL));
  assert.match(html, /aria-label="Copiar o e-mail da Girumo"/);
  assert.match(html, /Restrito/);
  assert.ok(temTestar(html));
});

test("ligada: diz o endereço e quando leu, com os passos fechados; com problema, abertos e com o aviso", () => {
  const ok = desenhar({ ...SEM_LIGAR, conexao: LIGADA });
  assert.match(ok, /Ligada: loja-exemplo\.com\.br/);
  assert.match(ok, /lida há 3 horas/);
  assert.match(ok, /<details class/);
  assert.ok(temTestar(ok));
  const ruim = desenhar({ ...SEM_LIGAR, conexao: { ...LIGADA, status: "reautorizar", lidaEm: null, aviso: "A Girumo perdeu o acesso." } });
  assert.match(ruim, /aguardando a primeira leitura/);
  assert.match(ruim, /A Girumo perdeu o acesso\./);
  assert.match(ruim, /<details open=""/);
});

test("quem não pode, sem site e indisponível", () => {
  const outro = desenhar({ ...SEM_LIGAR, podeMudar: false, email: null });
  assert.match(outro, /Só o dono ou a administração da loja pode ligar\./);
  assert.ok(!temTestar(outro) && !outro.includes("<ol"));
  const semSite = desenhar({ ...SEM_LIGAR, sites: [] });
  assert.match(semSite, /Endereços/);
  assert.ok(!temTestar(semSite));
  const fora = desenhar({ ...SEM_LIGAR, disponivel: false, email: null });
  assert.match(fora, /Ainda não disponível\./);
  assert.ok(!temTestar(fora) && !fora.includes("<ol"));
});

test("o resultado do teste é anunciado", () => {
  assert.match(desenhar(SEM_LIGAR, { erro: true, texto: "Ainda não há acesso." }), /role="alert"[^>]*>Ainda não há acesso\./);
  assert.match(desenhar(SEM_LIGAR, { erro: false, texto: "Pronto." }), /role="status"[^>]*>Pronto\./);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { PagesVitrine } from "@/components/painel/pages/vitrine/pages-vitrine";
import { MODELOS_PRONTOS } from "@/lib/modelos/registro";
import { modeloDeTeste } from "@/lib/modelos/teste/modelo-de-teste";
import type { LandingPage } from "@/lib/pages/schema";

import { PaginaDoSite } from "./pagina-do-site";
import { grupoDosFunis, lerRespostaDoSite, nomeDoFunil, organizarPaginas, resumoDosArtigos, type Prontas } from "./prontas";

const MODELOS = [
  { id: "grupo-vip", nome: "Grupo VIP", descricao: "Leva para o grupo", funil: "vip" },
  { id: "catalogo", nome: "Catálogo", descricao: "Mostra os produtos", funil: "catalogo" },
] as const;
const PAGINA = { id: "s1", caminho: "/grupo-vip", nome: "Página de Natal", modelo: "grupo-vip", situacao: "rascunho", atualizadaEm: "2026-12-01T12:00:00Z" } as const;
const ANTIGA = {
  id: "p1", slug: "oferta", status: "published", leads_count: 3, views_count: 10,
  content: { schema_version: 2, store_name: "Loja Antiga", headline: "Oferta", hero: { url: "https://loja-exemplo.com.br/a.jpg", alt: "a" } },
} as unknown as LandingPage;

const MARCA = { nome: "Loja Exemplo", logo: null, logoClaro: null, icone: null, cores: { principal: "", destaque: "", fundo: "", texto: "" }, cnpj: null, endereco: null, whatsapp: null, instagram: null, politicas: [], retirada: null };

const OK = (over: Partial<Extract<Prontas, { tipo: "ok" }>> = {}): Prontas => ({
  tipo: "ok", modelos: [...MODELOS], paginas: [PAGINA], marca: MARCA, criando: null, erro: null, aoUsar: () => {}, ...over,
});

// Só o modelo de teste no registro: o card de id desconhecido fica sem prévia, e modelo novo não muda o que se confere aqui.
const registro = MODELOS_PRONTOS as Record<string, unknown>;
for (const id of Object.keys(registro)) delete registro[id];
registro["grupo-vip"] = { modelo: modeloDeTeste };

function html(prontas: Prontas | undefined, over: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(createElement(PagesVitrine, {
    paginas: [], carga: "ok", origin: "", avisoDeDuplicacao: null, duplicando: null,
    aoDuplicar: () => {}, aoTentarDeNovo: () => {}, prontas, ...over,
  }));
}

test("resposta do GET /api/site: só 200 mostra; falha só aparece com `ligado`", () => {
  const corpo = { modelos: [...MODELOS], paginas: [PAGINA], marca: MARCA };
  assert.deepEqual(lerRespostaDoSite(200, corpo), { tipo: "ok", ...corpo });
  assert.deepEqual(lerRespostaDoSite(500, { error: "x", ligado: true }), { tipo: "falhou" });
  for (const [status, c] of [[404, { error: "Não encontrado." }], [401, null], [500, { error: "x" }], [200, "<html>"], [200, {}]] as const) {
    assert.equal(lerRespostaDoSite(status, c), null, `${status}`);
  }
});

test("sem a prop, a tela não ganha nada", () => {
  const h = html(undefined, { paginas: [ANTIGA] });
  assert.doesNotMatch(h, /Modelos|Suas páginas|Usar este modelo/);
  assert.match(html(undefined), /Nenhuma página ainda\./);
});

test("com a prop: modelos com prévia parada, funil e botão", () => {
  const h = html(OK());
  assert.match(h, />Modelos</);
  assert.match(h, /Leva para o grupo/);
  assert.match(h, /Conta no funil Grupo VIP/);
  assert.match(h, /Conta no funil Catálogo/);
  assert.equal(h.match(/>Usar este modelo</g)?.length, 2);
  assert.match(h, /<iframe[^>]*srcDoc="&lt;!doctype html[^>]*sandbox=""/);
  assert.equal(h.match(/<iframe/g)?.length, 1);
  assert.doesNotMatch(h, /allow-scripts|allow-same-origin/);
  assert.match(h, /href="\/painel\/pages\/site\/dados"[^>]*>Dados da loja</);
});

test("a miniatura usa a marca da loja; resposta sem marca abre com ela vazia", () => {
  const comCor = { ...MARCA, cores: { ...MARCA.cores, principal: "#AA0000" } };
  assert.notEqual(html(OK({ marca: comCor })), html(OK()));
  const lida = lerRespostaDoSite(200, { modelos: [], paginas: [] });
  assert.equal(lida?.tipo === "ok" && lida.marca.nome, "");
});

test("filtro por funil só com mais de um funil", () => {
  assert.deepEqual(grupoDosFunis([...MODELOS]), ["vip", "catalogo"]);
  assert.equal(nomeDoFunil("x1"), "WhatsApp 1 a 1");
  assert.match(html(OK()), /aria-label="Filtrar os modelos por funil"/);
  assert.doesNotMatch(html(OK({ modelos: [MODELOS[0]] })), /Filtrar os modelos por funil/);
});

test("páginas prontas entram em Suas páginas, junto das antigas", () => {
  const h = html(OK(), { paginas: [ANTIGA] });
  assert.match(h, />Suas páginas</);
  assert.match(h, /href="\/painel\/pages\/site\/s1"/);
  assert.match(h, /Página de Natal/);
  assert.match(h, /\/grupo-vip/);
  assert.match(h, />Rascunho</);
  assert.match(h, /href="\/painel\/pages\/p1"/);
  assert.match(h, /Nova página/);
});

test("\"Nenhuma página ainda\" some quando há página pronta", () => {
  assert.doesNotMatch(html(OK()), /Nenhuma página ainda/);
  assert.match(html(OK({ paginas: [] })), /Nenhuma página ainda/);
});

test("modelo que o painel não conhece na página aparece pelo id, sem quebrar", () => {
  const h = html(OK({ modelos: [], paginas: [{ ...PAGINA, modelo: "sumiu", situacao: "no_ar" }] }));
  assert.match(h, /sumiu/);
  assert.match(h, /No ar/);
});

test("falha com a liberação ligada: aviso com Tentar de novo, e o resto como antes", () => {
  const h = html({ tipo: "falhou", aoTentarDeNovo: () => {} });
  assert.match(h, /Não deu para carregar os modelos de página\./);
  assert.match(h, /Tentar de novo/);
  assert.match(h, /Nenhuma página ainda/);
  assert.doesNotMatch(h, /Suas páginas/);
});

test("erro ao criar aparece como alerta e os botões travam enquanto cria", () => {
  assert.match(html(OK({ erro: "Limite de páginas." })), /role="alert"[^>]*>Limite de páginas\./);
  assert.match(html(OK({ criando: "grupo-vip" })), /<button[^>]*disabled=""[^>]*><svg[\s\S]*?<\/svg>Criando…/);
});

test("lista: a linha diz quando a página está fora do Google", () => {
  const linha = (foraDoGoogle?: true) => renderToStaticMarkup(createElement(PaginaDoSite, { pagina: { ...PAGINA, foraDoGoogle }, modelo: "Grupo VIP" }));
  assert.match(linha(true), />Fora do Google</);
  assert.doesNotMatch(linha(), /Fora do Google/);
});

const artigo = (n: number, situacao: "rascunho" | "no_ar" = "rascunho") => ({
  ...PAGINA, id: `a${n}`, caminho: `/blog/artigo-${n}`, nome: `Artigo ${n}`, modelo: "artigo" as const, situacao,
});

test("páginas: o Início primeiro, o resto pelo endereço; artigos à parte, na ordem da API", () => {
  const com = (id: string, caminho: string) => ({ ...PAGINA, id, caminho });
  const lidas = [com("t", "/trocas"), artigo(2), com("i", "/"), com("c", "/catalogo"), artigo(1)];
  const { paginas, artigos } = organizarPaginas(lidas);
  assert.deepEqual(paginas.map((p) => p.caminho), ["/", "/catalogo", "/trocas"]);
  assert.deepEqual(artigos.map((p) => p.id), ["a2", "a1"]);
});

test("resumo dos artigos conta os que estão no ar", () => {
  assert.equal(resumoDosArtigos([artigo(1)]), "1 artigo, nenhum no ar");
  assert.equal(resumoDosArtigos([artigo(1, "no_ar"), artigo(2, "no_ar"), artigo(3)]), "3 artigos, 2 no ar");
});

test("as páginas vêm em linhas de um cartão só, com o modelo e o endereço juntos", () => {
  const h = html(OK({ paginas: [PAGINA, { ...PAGINA, id: "s2", caminho: "/", nome: "Início da loja" }] }));
  assert.equal(h.match(/<ul class="[^"]*divide-y/g)?.length, 1);
  assert.match(h, />Grupo VIP · \/grupo-vip</);
  assert.ok(h.indexOf("Início da loja") < h.indexOf("Página de Natal"));
  assert.doesNotMatch(h, /Artigos do blog/);
});

test("artigos num grupo que abre sozinho só até três", () => {
  const com = (n: number) => html(OK({ paginas: Array.from({ length: n }, (_, i) => artigo(i + 1)) }));
  assert.match(com(3), /<details[^>]* open=""/);
  assert.match(com(3), /Artigos do blog/);
  assert.doesNotMatch(com(4), /<details[^>]* open=""/);
  assert.match(com(4), />4 artigos, nenhum no ar</);
});

const aparece = (h: string, antes: string, depois: string) => {
  const [a, d] = [h.indexOf(antes), h.indexOf(depois)];
  assert.ok(a >= 0 && d > a, `${antes} antes de ${depois}`);
};

test("loja com alguma página (pronta ou antiga) vê as dela antes dos modelos", () => {
  aparece(html(OK()), ">Suas páginas<", ">Modelos<");
  aparece(html(OK({ paginas: [] }), { paginas: [ANTIGA] }), ">Suas páginas<", ">Modelos<");
  aparece(html(OK({ paginas: [] })), ">Modelos<", ">Suas páginas<");
});

test("com modelos, Nova página leva até eles e o formulário antigo fica no fim da seção", () => {
  const h = html(OK());
  assert.match(h, /<a[^>]*href="#paginas-modelos"[^>]*><svg[\s\S]*?<\/svg> Nova página<\/a>/);
  assert.match(h, /<h2 id="paginas-modelos" tabindex="-1"/);
  assert.match(h, /<a[^>]*href="\/painel\/pages\/nova"[^>]*>Só quer uma página simples de captação\? Criar uma<\/a>/);
  assert.match(h, /As páginas da sua loja e os modelos para criar outras\./);
  assert.ok(h.indexOf("Só quer uma página simples") > h.lastIndexOf("Usar este modelo"));
});

test("sem modelos, o botão e o texto são os de sempre", () => {
  for (const prontas of [undefined, OK({ modelos: [] }), { tipo: "falhou", aoTentarDeNovo: () => {} } as const]) {
    const h = html(prontas);
    assert.match(h, /<a[^>]*href="\/painel\/pages\/nova"[^>]*><svg[\s\S]*?<\/svg> Nova página<\/a>/);
    assert.match(h, /Landing pages de captação/);
    assert.doesNotMatch(h, /paginas-modelos|Só quer uma página simples/);
  }
});

test("galeria travada: aviso uma vez, \"Vem no M\" no lugar do botão, e o pedido só para quem pode", () => {
  const travados = OK({ modelos: [MODELOS[0], { ...MODELOS[1], foraDoPlano: "m" }] });
  const h = html(travados, { podePedir: true });
  assert.equal(h.match(/data-testid="fora-do-plano"/g)?.length, 1);
  assert.ok(h.indexOf('data-testid="fora-do-plano"') < h.indexOf(">Usar este modelo<"));
  assert.equal(h.match(/>Usar este modelo</g)?.length, 1);
  assert.match(h, />Vem no M</);
  assert.equal(h.match(/>Quero o M</g)?.length, 2);
  assert.doesNotMatch(html(travados), /Quero o M|wa\.me/);
  assert.doesNotMatch(html(OK(), { podePedir: true }), /Vem no|Quero o|fora-do-plano/);
});

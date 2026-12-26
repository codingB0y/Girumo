import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  AUTH_PAGES,
  isAuthPage,
  isPublicPage,
  isVisitorPage,
  LEGAL_PAGES,
  PUBLIC_PAGES,
  publicPageCaseAlias,
} from "./public-pages";

const LANDINGS_DE_ANUNCIO = ["/automatico", "/44eBras"];

test("os documentos legais abrem sem sessao", () => {
  // O estado ate 26/08: GET /termos e GET /privacidade respondiam 307 para o
  // login em producao, porque nao estavam na allowlist do middleware.
  assert.ok(isPublicPage("/termos"), "/termos precisa ser publica");
  assert.ok(isPublicPage("/privacidade"), "/privacidade precisa ser publica");
});

test("a home continua publica", () => {
  assert.ok(isPublicPage("/"));
  assert.ok(isPublicPage("/home-v2"));
  // A segunda direção da home (V3) fica em /page2: sem a lista, 307 pro login.
  assert.ok(isPublicPage("/page2"));
  readFileSync(path.join(process.cwd(), "src", "app", "page2", "page.tsx"), "utf8"); // estoura se a pasta mudar de nome
  // A home nova em conferência: sai junto com a pasta, no PR que a puser em "/".
  assert.ok(isPublicPage("/home-nova"));
  readFileSync(path.join(process.cwd(), "src", "app", "home-nova", "page.tsx"), "utf8");
});

test("o manual do app no Bling abre sem sessao (o revisor da homologacao nao tem conta)", () => {
  assert.ok(isPublicPage("/integracoes/bling"));
  // So o manual: o resto de /integracoes nao vira publico por prefixo.
  assert.equal(isPublicPage("/integracoes"), false);
  assert.equal(isPublicPage("/integracoes/bling/admin"), false);
  readFileSync(path.join(process.cwd(), "src", "app", "integracoes", "bling", "page.tsx"), "utf8"); // estoura se a pasta mudar
});

test("o painel NAO vaza pela allowlist", () => {
  for (const rota of ["/painel", "/painel/campanhas", "/admin", "/admin/quadro"]) {
    assert.equal(isPublicPage(rota), false, `${rota} nao pode ser publica`);
  }
});

test("casa caminho exato, nao prefixo", () => {
  // Prefixo abriria uma familia inteira de rotas por acidente. Numa lista de
  // bypass de autenticacao, essa diferenca e o bug.
  assert.equal(isPublicPage("/termos-internos"), false);
  assert.equal(isPublicPage("/termos/admin"), false);
  assert.equal(isPublicPage("/privacidade-teste"), false);
});

test("os caminhos legais batem com as paginas que existem no disco", () => {
  // Renomear a pasta e esquecer da constante daria 404 numa rota que o rodape e
  // o aceite do cadastro continuam apontando.
  const appRoot = process.cwd();
  for (const rota of Object.values(LEGAL_PAGES)) {
    const arquivo = path.join(appRoot, "src", "app", rota.replace(/^\//, ""), "page.tsx");
    readFileSync(arquivo, "utf8"); // estoura se nao existir
    assert.ok(PUBLIC_PAGES.includes(rota), `${rota} existe no disco mas nao esta na allowlist`);
  }
});

test("o middleware usa a lista em vez de repetir os caminhos", () => {
  // Se alguem voltar a escrever `pathname === "/termos"` no middleware, a lista
  // deixa de ser a fonte unica e este modulo passa a testar algo que nao vale.
  const fonte = readFileSync(path.join(process.cwd(), "src", "middleware.ts"), "utf8");
  assert.match(fonte, /isPublicPage/, "middleware precisa consultar isPublicPage");
  assert.match(fonte, /publicPageCaseAlias/, "middleware precisa consultar publicPageCaseAlias");
});

test("as landings de anuncio abrem sem sessao", () => {
  // Quem chega pelo anuncio nunca teve conta: fora da lista, o gate responde
  // 307 para o login e o clique pago morre ali.
  for (const rota of LANDINGS_DE_ANUNCIO) {
    assert.ok(isPublicPage(rota), `${rota} precisa ser publica`);
  }
});

test("as landings de anuncio existem no disco com a grafia exata da rota", () => {
  // readdirSync, e nao so readFileSync: o disco do Windows nao diferencia
  // maiuscula, entao uma pasta "44ebras" passaria aqui e daria 404 na Vercel.
  const appDir = path.join(process.cwd(), "src", "app");
  const pastas = readdirSync(appDir);
  for (const rota of LANDINGS_DE_ANUNCIO) {
    const pasta = rota.replace(/^\//, "");
    assert.ok(pastas.includes(pasta), `src/app/${pasta} nao existe com essa grafia`);
    readFileSync(path.join(appDir, pasta, "page.tsx"), "utf8"); // estoura se nao existir
  }
});

test("quem digita a rota com outra caixa vai para a pagina, nao para o login", () => {
  // O caso que motivou: "/44eBras" tem maiuscula no meio e quase ninguem digita assim.
  assert.equal(publicPageCaseAlias("/44ebras"), "/44eBras");
  assert.equal(publicPageCaseAlias("/44EBRAS"), "/44eBras");
  assert.equal(publicPageCaseAlias("/Automatico"), "/automatico");
});

test("quem digita a rota com acento tambem vai para a pagina", () => {
  // O nextUrl.pathname chega codificado: "/automático" vira "/autom%C3%A1tico".
  assert.equal(publicPageCaseAlias("/autom%C3%A1tico"), "/automatico");
  assert.equal(publicPageCaseAlias("/Autom%C3%81tico"), "/automatico");
  assert.equal(publicPageCaseAlias("/44eBr%C3%A1s"), "/44eBras");
  // Acento decomposto (a + acento agudo combinante), como alguns teclados mandam.
  assert.equal(publicPageCaseAlias("/automa%CC%81tico"), "/automatico");
  // Se algum dia chegar já decodificado, funciona igual.
  assert.equal(publicPageCaseAlias("/automático"), "/automatico");
});

test("porcentagem malformada nao derruba o middleware", () => {
  // decodeURIComponent lança URIError com isso; o alias responde null e o gate segue.
  assert.equal(publicPageCaseAlias("/%E0%A4%A"), null);
  assert.equal(publicPageCaseAlias("/44eBras%"), null);
  assert.equal(publicPageCaseAlias("/44eBras%2Fx"), null);
});

test("o alias nao redireciona a propria pagina nem rota que nao e publica", () => {
  // A grafia certa devolver null e o que impede o redirect em loop.
  for (const rota of ["/44eBras", "/automatico", "/", "/termos"]) {
    assert.equal(publicPageCaseAlias(rota), null, `${rota} ja e a grafia certa`);
  }
  for (const rota of ["/painel", "/Painel", "/44ebras/x", "/44ebras-teste", "/login"]) {
    assert.equal(publicPageCaseAlias(rota), null, `${rota} nao e pagina publica`);
  }
});

test("as telas de autenticacao sao reconhecidas", () => {
  for (const rota of ["/login", "/signup", "/forgot-password", "/reset-password", "/auth/callback"]) {
    assert.ok(isAuthPage(rota), `${rota} precisa ser tela de autenticacao`);
  }
});

test("painel e admin NAO sao telas de autenticacao", () => {
  // O custo do falso positivo aqui e telemetria desligada em silencio na tela
  // onde o lojista passa o dia: erro acontece, relatorio nunca sai, e a
  // ausencia de alerta e lida como "nao ha erros".
  for (const rota of ["/painel", "/painel/campanhas", "/admin", "/admin/quadro", "/"]) {
    assert.equal(isAuthPage(rota), false, `${rota} nao pode contar como tela de autenticacao`);
  }
});

test("isAuthPage casa caminho exato, nao prefixo", () => {
  assert.equal(isAuthPage("/login-interno"), false);
  assert.equal(isAuthPage("/painel/login"), false);
  assert.equal(isAuthPage("/signup-admin"), false);
});

test("as duas listas nao se sobrepoem", () => {
  // Sao conceitos diferentes: PUBLIC_PAGES libera no middleware, AUTH_PAGES so
  // informa o browser. Uma rota nas duas seria sinal de que alguem confundiu.
  for (const rota of AUTH_PAGES) {
    assert.equal(PUBLIC_PAGES.includes(rota), false, `${rota} esta nas duas listas`);
  }
});

test("as telas de autenticacao existem no disco", () => {
  // Renomear a pasta e esquecer da constante deixaria o Sentry carregando numa
  // rota que a lista jura que e leve — e some da rota que passou a existir.
  for (const rota of AUTH_PAGES) {
    const arquivo = path.join(process.cwd(), "src", "app", rota.replace(/^\//, ""), "page.tsx");
    readFileSync(arquivo, "utf8"); // estoura se nao existir
  }
});

test("pagina de visitante: as publicas, as de acesso e a de captacao da loja", () => {
  for (const rota of ["/", "/termos", "/automatico", "/login", "/signup", "/p/promo-de-verao"]) {
    assert.equal(isVisitorPage(rota), true, `${rota} abre para quem nao tem sessao`);
  }
  // Aqui o erro custa telemetria: o painel precisa do coletor desde a abertura.
  for (const rota of ["/painel", "/painel/paginas", "/admin", "/editor-preview", "/p", "/posts"]) {
    assert.equal(isVisitorPage(rota), false, `${rota} nao e pagina de visitante`);
  }
});

test("o coletor de erros e a barra do admin consultam a lista em vez de repetir os caminhos", () => {
  // Se alguem voltar a escrever `pathname === "/login"` num dos dois, a
  // lista deixa de ser fonte unica e estes testes passam a nao valer nada.
  for (const arquivo of ["src/instrumentation-client.ts", "src/components/impersonate-banner.tsx"]) {
    const fonte = readFileSync(path.join(process.cwd(), arquivo), "utf8");
    assert.match(fonte, /isVisitorPage\(/, `${arquivo} precisa consultar isVisitorPage`);
  }
});

test("o documento do chat do site abre sem sessao; o resto de /chat continua no gate", () => {
  // Fora daqui o iframe no site do cliente receberia um 307 para o login.
  for (const rota of ["/chat/gw_0123456789abcdef", "/chat/id-que-nao-existe"]) {
    assert.equal(isPublicPage(rota), true, `${rota} precisa abrir sem sessao (o handler responde 404 se nao existir)`);
  }
  // Um segmento so: nada de liberar uma familia de rotas por prefixo.
  for (const rota of ["/chat", "/chat/", "/chat/gw_0123456789abcdef/extra", "/chats/gw_0123456789abcdef", "/painel/chat/gw_0123456789abcdef", "/Chat/gw_0123456789abcdef"]) {
    assert.equal(isPublicPage(rota), false, `${rota} nao pode ser publica`);
  }
  // E nao entra no 308 de grafia: esse so conhece as paginas de PUBLIC_PAGES.
  assert.equal(publicPageCaseAlias("/chat/gw_0123456789abcdef"), null);
  assert.equal(publicPageCaseAlias("/Chat/gw_0123456789abcdef"), null);
});

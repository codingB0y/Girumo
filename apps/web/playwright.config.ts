import { resolve as resolvePath } from "node:path";

import { config as carregaEnv } from "dotenv";
import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, ESTADO_ADMIN, ESTADO_LOGADO } from "./e2e/caminhos";

/**
 * Credenciais do usuario de QA vivem em `.env.local` (fora do git). O processo
 * do Playwright nao e o do Next, entao nao herda esse arquivo sozinho.
 * `override: false` mantem o CI mandando: la os E2E_* vem do ambiente do job (e2e/README.md).
 */
carregaEnv({ path: resolvePath(__dirname, ".env.local"), override: false });

/**
 * Smoke E2E do painel.
 *
 * Existe por causa de 19/08/2026: dois bugs serios passaram por CI, teste
 * unitario e revisao, e so apareceram no uso real. Um deles (#114) era um
 * componente que nenhuma pagina importava — a feature nao estava na tela.
 *
 * O alvo padrao e o dev server local, que desde 11/08 aponta para o Supabase de
 * dev (`HUBFLOW_USE_SUPABASE=1`). Rodar contra preview da Vercel nao funciona:
 * preview nao recebe env de Supabase, entao login nao existe la.
 *
 * O relatorio HTML e a prova exigida pelo quadro para mover card para
 * `no_ar_verificado` — ele carrega screenshot de cada rota conferida.
 */
const baseURL = BASE_URL;
const usaServidorExterno = Boolean(process.env.E2E_BASE_URL);

/**
 * No CI o alvo e `next start` sobre um build, nao `next dev`.
 *
 * O dev server compila cada rota no primeiro acesso: as 24 rotas do painel
 * viravam 24 compilacoes em serie dentro do timeout de 45s por teste, e o
 * resultado media a velocidade do compilador, nao a saude da rota. Localmente o
 * default segue sendo `npm run dev`, que e o que ja esta rodando na maquina.
 */
const comandoDoServidor = process.env.E2E_WEB_COMMAND ?? "npm run dev";

/** Os specs das telas de /admin, que precisam da sessao do admin de plataforma. */
const COM_O_ADMIN = /admin-(rotas|encerramentos|convite)\.spec\.ts/;

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e-results",
  // Login em serie: os testes compartilham o mesmo tenant de dev, e convite
  // criado por um teste apareceria na lista do outro.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [
    ["list"],
    ["html", { outputFolder: "e2e-report", open: "never" }],
  ],
  use: {
    baseURL,
    // Trace e dump da sessao (cookie, localStorage com refresh_token, header
    // Authorization) e o relatorio do CI sobe como artefato publico. No CI fica
    // o screenshot e o error-context; trace so local.
    trace: process.env.CI ? "off" : "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    // Só no job `e2e`: o Supabase local atende o navegador com um certificado gerado na hora.
    // Aceita ESTE certificado (pela impressão digital), não certificado inválido em geral.
    launchOptions: {
      ...(process.env.E2E_CERTIFICADO_LOCAL
        ? { args: [`--ignore-certificate-errors-spki-list=${process.env.E2E_CERTIFICADO_LOCAL}`] }
        : {}),
      // Sessão na nuvem: o Chromium já instalado, em vez do que esta versão do Playwright baixaria.
      ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    },
  },
  projects: [
    // Loga uma vez e grava o estado; os specs autenticados dependem deste passo.
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], storageState: ESTADO_LOGADO },
      dependencies: ["setup"],
      // Estes rodam com a OUTRA sessao. Sem este ignore eles rodariam aqui
      // tambem, com o lojista — e falhariam em toda rota por redirect ao login,
      // que e o comportamento CORRETO que admin-gate.spec.ts ja cobra.
      testIgnore: COM_O_ADMIN,
    },
    // Segundo usuario: o admin de plataforma (D.2). Ver e2e/caminhos.ts para por
    // que os dois papeis nao cabem numa conta so.
    { name: "setup-admin", testMatch: /auth-admin\.setup\.ts/ },
    {
      name: "chromium-admin",
      use: { ...devices["Desktop Chrome"], storageState: ESTADO_ADMIN },
      dependencies: ["setup-admin"],
      testMatch: COM_O_ADMIN,
    },
    // Safari: só a etiqueta da Jornada, que roda no site do cliente e depende de como cada navegador trata cookie,
    // clique e saída da página. Não usa sessão nem banco. O resto da suíte segue só em Chromium.
    // `launchOptions` vazio: opção de linha de comando do Chromium não serve para o WebKit.
    { name: "webkit-etiqueta", use: { ...devices["Desktop Safari"], launchOptions: {} }, testMatch: /jornada-etiqueta\.spec\.ts/ },
  ],
  webServer: usaServidorExterno
    ? undefined
    : {
        command: comandoDoServidor,
        url: baseURL,
        // Reusar servidor no CI esconderia um build velho de outro job; local,
        // reusar e o ponto (o dev server ja esta aberto na outra aba).
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});

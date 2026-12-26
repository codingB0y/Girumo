import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";
import {
  CONTEUDO_ESPERADO_ADMIN,
  TEM_ACESSO_AO_BANCO,
  contarNoBanco,
  type ContagemEsperada,
} from "./conteudo-esperado-admin";
import { ROTAS_DO_ADMIN } from "./rotas";
import { coletarFalhasDeApi, exigeCredenciaisAdmin, semErroDeRuntime } from "./sessao-helpers";

/**
 * Cobertura de RENDERIZACAO das telas de /admin. D.2 da auditoria de 22/08/2026.
 *
 * Ate aqui as 13 telas de plataforma tinham so cobertura de gate
 * (admin-gate.spec.ts prova que lojista logado nao entra). Ninguem nunca abriu
 * nenhuma delas logado como admin dentro do CI — e foi por isso que o B.1
 * passou: `/admin/billing` mostrando MRR R$ 0,00 e `/admin/instancias` dizendo
 * "nao ha nenhuma" com 6 instancias no banco, sem erro, com a suite verde.
 *
 * Roda num projeto proprio do Playwright, com o storageState do segundo usuario.
 * Ver caminhos.ts para por que sao dois usuarios e nao um.
 */
test.describe("telas de /admin renderizam o dado", () => {
  exigeCredenciaisAdmin();

  /**
   * Guarda de completude, igual a de painel-rotas.spec.ts.
   *
   * `ROTAS_DO_ADMIN` sai do filesystem: tela nova de plataforma aparece sozinha
   * e, sem esta guarda, seria exercitada so pelo gate — nascendo com o mesmo
   * buraco que este arquivo fecha. Aqui ela quebra a suite e cobra a declaracao.
   */
  test("toda rota de /admin declara o conteudo esperado", () => {
    const semDeclaracao = ROTAS_DO_ADMIN.filter((rota) => !CONTEUDO_ESPERADO_ADMIN[rota]);
    expect(
      semDeclaracao,
      `rota sem entrada em conteudo-esperado-admin.ts: ${semDeclaracao.join(", ")}. ` +
        "Declare a ancora e, se a tela tiver lista, a tabela que a alimenta — sem isso " +
        "a tela nasce coberta so por assercoes que passam com ela quebrada.",
    ).toEqual([]);
  });

  for (const rota of ROTAS_DO_ADMIN) {
    test(`${rota} renderiza`, async ({ page }) => {
      const esperado = CONTEUDO_ESPERADO_ADMIN[rota];
      test.skip(!esperado, `${rota} nao tem conteudo declarado; a guarda acima ja cobra.`);

      const falhasDeApi = coletarFalhasDeApi(page);

      const resposta = await page.goto(rota, { waitUntil: "load" });
      expect(resposta?.status(), `${rota} respondeu ${resposta?.status()}`).toBeLessThan(400);

      // Redirect para /login aqui e permissao, nao rota ausente: significa que o
      // usuario saiu de platform_admins ou que a sessao morreu.
      await expect(
        page,
        `${rota} devolveu ao login — o usuario de E2E ainda esta em platform_admins do banco de teste?`,
      ).not.toHaveURL(/\/login/);

      await expect(
        page.locator(".admin-root"),
        `${rota} nao montou o shell de plataforma`,
      ).toBeVisible();
      await semErroDeRuntime(page);

      // ---- ancora: a rota renderizou, nao so o shell -------------------------
      await expect(
        page.getByText(esperado.ancora).first(),
        `${rota} montou o shell mas a propria tela nao renderizou ` +
          `(nada casou ${esperado.ancora})`,
      ).toBeVisible();

      // ---- contraste banco x tela --------------------------------------------
      if (esperado.contagem) await provarQueMostraODado(page, rota, esperado.contagem);

      expect(falhasDeApi, `${rota} teve resposta 5xx: ${falhasDeApi.join(", ")}`).toEqual([]);
    });
  }
});

/**
 * A assercao que o B.1 teria reprovado.
 *
 * Nao ha numero cravado: a expectativa e derivada do banco no momento do teste.
 * Numero fixo aqui viraria armadilha permanente — foi o que aconteceu com a meta
 * do cartao compartilhavel, que quebrou o CI quando o tenant de QA cresceu.
 */
async function provarQueMostraODado(
  page: import("@playwright/test").Page,
  rota: string,
  contagem: ContagemEsperada,
): Promise<void> {
  test.skip(
    !TEM_ACESSO_AO_BANCO,
    "Sem SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY nao da para derivar a expectativa do banco.",
  );

  const linhas = await contarNoBanco(contagem.tabela);
  const estadoVazio = page.getByText(contagem.vazio).first();

  if (linhas === 0) {
    // Banco vazio e resultado legitimo: o que se cobra e que a tela DECIDA
    // "vazio", em vez de ficar eternamente no skeleton.
    await expect(
      estadoVazio,
      `${rota}: ${contagem.tabela} esta vazia no banco, entao a tela devia mostrar o estado-vazio`,
    ).toBeVisible();
    return;
  }

  await expect(
    estadoVazio,
    `${rota}: o banco tem ${linhas} linha(s) em ${contagem.tabela}, mas a tela mostrou o ` +
      "estado-vazio. E exatamente o defeito do B.1 — a tela renderizou sem o dado, sem erro nenhum.",
  ).toBeHidden();
}

/** A tela das páginas de venda soma o que está no banco, uma página de cada vez. Só grava em banco de teste. */
test.describe("/admin/pagina mostra o que cada página mediu", () => {
  exigeCredenciaisAdmin();

  test("visitas e toques aparecem na página certa, nos dois períodos", async ({ page }) => {
    const url = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
    const chave = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    test.skip(!chave || !ehBancoDeTeste(url), "Precisa da service role do banco de teste, dev ou local.");

    const marca = Date.now();
    const naPrincipal = `e2e-raiz-${marca}`;
    const naLp2 = `e2e-lp2-${marca}`;
    const naLp3 = `e2e-lp3-${marca}`;
    const visita = { source_path: "/", visit_id: `e2e-visita-${marca}` };
    const banco = createClient(url, chave, { auth: { autoRefreshToken: false, persistSession: false } });
    const { error } = await banco.from("acquisition_events").insert([
      { ...visita, event_name: "page_view", placement: null },
      { ...visita, event_name: "whatsapp_click", placement: naPrincipal },
      { ...visita, event_name: "whatsapp_click", placement: naPrincipal },
      { ...visita, source_path: "/lp2", event_name: "whatsapp_click", placement: naLp2 },
      { ...visita, source_path: "/lp3", event_name: "whatsapp_click", placement: naLp3 },
    ]);
    expect(error).toBeNull();

    try {
      await page.goto("/admin/pagina");
      const paginas = [
        { nome: "Página principal", tem: naPrincipal, toques: 2, naoTem: naLp2 },
        { nome: "Página em /lp2", tem: naLp2, toques: 1, naoTem: naPrincipal },
        { nome: "Página em /lp3", tem: naLp3, toques: 1, naoTem: naLp2 },
      ];
      for (const { nome, tem, toques, naoTem } of paginas) {
        for (const dias of [7, 30]) {
          const periodo = page.getByRole("region", { name: nome }).getByRole("region", { name: `Últimos ${dias} dias` });
          await expect(periodo.getByRole("listitem").filter({ hasText: tem })).toHaveText(`${tem}${toques}`);
          await expect(periodo.getByRole("listitem").filter({ hasText: naoTem })).toHaveCount(0);
          await expect(periodo.getByText("Chegaram ao preço")).toBeVisible();
        }
      }
    } finally {
      // O relatório lista só os dez botões mais tocados: sobra de outras rodadas empurraria este para fora.
      await banco.from("acquisition_events").delete().eq("visit_id", visita.visit_id);
    }
  });
});

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Estrutural 1 do acesso da vendedora (spec §1): tenant de sessão só nasce nos
 * dois resolvedores guardados (`getTenantContext` e `lib/session-tenant.ts`).
 * Quem lê `memberships` por conta própria fura o guard de módulo — a vendedora
 * alcançaria a rota mesmo fora do mapa de `lib/auth/modulos.ts`.
 *
 * Entrada terminada em "/" vale para a pasta inteira. Entrada que não cobre
 * nenhuma leitura também falha: lista que só cresce vira porta aberta.
 */
const PERMITIDOS: ReadonlyArray<{ caminho: string; motivo: string }> = [
  { caminho: "lib/supabase/tenant-context.ts", motivo: "resolvedor guardado: getTenantContext" },
  { caminho: "lib/session-tenant.ts", motivo: "resolvedor guardado: findMembershipTenantId" },
  { caminho: "app/api/members/", motivo: "gestão da equipe (lista, convida, remove, aceita convite)" },
  { caminho: "lib/auth/accept-pending-invite.ts", motivo: "aceite de convite no cadastro, antes de existir tenant" },
  { caminho: "app/api/auth/login/", motivo: "login: devolve loja e papel antes de existir sessão" },
  { caminho: "app/api/auth/account/", motivo: "conta apagada pelo dono (loja e papel já vêm de getTenantContext): sobrou outro dono na loja?" },
  { caminho: "app/api/auth/signup/", motivo: "cadastro: cria a membership de dono" },
  { caminho: "lib/auth/link-de-recuperacao.ts", motivo: "esqueci a senha e troca de e-mail, sem sessão: a loja que leva o registro do e-mail" },
  { caminho: "lib/auth/convite-da-loja.ts", motivo: "convite de quem ganhou a loja pelo admin, sem sessão: as lojas da pessoa e o dono da loja" },
  { caminho: "lib/auth/troca-de-email.ts", motivo: "troca de e-mail, sem sessão: só escreve o endereço novo nas adesões da pessoa do código" },
  { caminho: "lib/billing/email-da-cobranca.ts", motivo: "troca de e-mail, sem sessão: as lojas da pessoa do código, para o e-mail da cobrança" },
  { caminho: "app/api/auth/oauth-complete/", motivo: "login Google: acha ou cria a membership" },
  { caminho: "app/api/cron/emails/", motivo: "cron (CRON_SECRET): acha o dono de cada loja, sem sessão" },
  { caminho: "lib/email/cron-link-parado.ts", motivo: "Job 8 do cron de e-mails (CRON_SECRET, sem sessão): acha o dono da loja do link parado" },
  { caminho: "lib/email/cron-convite-quebrado.ts", motivo: "Job 9 do cron de e-mails (CRON_SECRET, sem sessão): acha o dono da loja do convite quebrado" },
  { caminho: "app/api/notifications/alerts/", motivo: "cron (CRON_SECRET): enumera as lojas, sem sessão" },
  { caminho: "app/api/integracoes/bling/retorno/", motivo: "retorno do OAuth do Bling, sem sessão: confere que o usuário do state ainda é dono/admin da loja do state" },
  { caminho: "lib/melhor-envio/conexao.ts", motivo: "retorno do OAuth do Melhor Envio, sem sessão: confere que o usuário do state ainda pode conectar na loja do state" },
  { caminho: "lib/google-ads/conexao.ts", motivo: "retorno do OAuth do Google Ads, sem sessão: confere que o usuário do state ainda pode conectar na loja do state" },
  { caminho: "lib/bling/avisar-reconectar.ts", motivo: "motor do Bling (aviso/cron, sem sessão): acha os donos da loja para o e-mail de reconectar" },
  { caminho: "lib/montagem/lista.ts", motivo: "lista da montagem do G (loja já resolvida por quem chama): tem mais alguém na equipe?" },
  { caminho: "lib/montagem/prazos.ts", motivo: "cron das montagens do G (CRON_SECRET, sem sessão): acha a dona para os dois e-mails" },
  { caminho: "app/api/admin/", motivo: "admin da plataforma (getAdminContext)" },
  { caminho: "app/admin/", motivo: "páginas do admin da plataforma" },
];

/** apps/web/src — este arquivo mora em src/lib/auth. */
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LEITURA = /\.from\(\s*["'`]memberships["'`]\s*\)/;

function cobre(caminho: string, arquivo: string): boolean {
  return caminho.endsWith("/") ? arquivo.startsWith(caminho) : arquivo === caminho;
}

const leitores = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((relativo) => relativo.split(sep).join("/"))
  .filter((arquivo) => /\.tsx?$/.test(arquivo) && !/\.test\.tsx?$/.test(arquivo))
  .filter((arquivo) => LEITURA.test(readFileSync(join(SRC, arquivo), "utf8")))
  .sort();

test("memberships só é lida onde a lista diz por quê", () => {
  const fora = leitores.filter((arquivo) => !PERMITIDOS.some((p) => cobre(p.caminho, arquivo)));
  assert.deepEqual(
    fora,
    [],
    "resolva o tenant por getTenantContext/getRouteTenantContext ou lib/session-tenant.ts — leitura direta fura o guard da vendedora",
  );
});

test("toda entrada da lista ainda cobre uma leitura", () => {
  const mortas = PERMITIDOS.filter((p) => !leitores.some((arquivo) => cobre(p.caminho, arquivo))).map(
    (p) => `${p.caminho} — ${p.motivo}`,
  );
  assert.deepEqual(mortas, [], "entrada sem leitura: apague da lista");
});

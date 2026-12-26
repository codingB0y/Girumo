/**
 * Semeia o Supabase LOCAL do job `e2e` com a loja de teste que os specs esperam achar.
 *
 * Só escreve em http://127.0.0.1 (`readLocalQaConfig`). Todo dado é inventado.
 *
 * Por que existe: vários specs procuram um registro que já exista na loja de QA e se marcam
 * skip, ou afirmam só o estado-vazio, quando não acham. Em banco novo a suíte ficaria verde
 * provando menos. Spec novo que dependa de dado pré-existente cobra a linha AQUI.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { RECIPES } from "../src/lib/ig/flow/recipes";
import { prepareLocalQaState, readLocalQaConfig } from "./prepare-girumo-qa-state";

function exigir(nome: string): string {
  const valor = process.env[nome]?.trim();
  if (!valor) throw new Error(`Variável ausente: ${nome}.`);
  return valor;
}

const atras = (minutos: number) => new Date(Date.now() - minutos * 60_000).toISOString();
const convite = (n: number) => `https://chat.whatsapp.com/E2ELojaExemplo${String(n).padStart(4, "0")}`;

/** Dona da loja de `painel-jornada-conversas.spec.ts`; a senha é a `E2E_PASSWORD`. */
const EMAIL_DAS_CONVERSAS = "qa-conversas@girumo.test";

/**
 * Uma loja à parte com a Jornada ligada (a de QA segue sem ela, e os specs contam com isso) e gasto da Meta com
 * conversas: uma campanha que só abre conversa e outra que traz cadastro e venda.
 */
async function semearLojaDasConversas(
  banco: SupabaseClient,
  inserir: (tabela: string, linhas: Record<string, unknown>[]) => Promise<unknown>,
  donaId: string,
): Promise<void> {
  const loja = crypto.randomUUID();
  const conta = "act_100000000000002";
  await inserir("organizations", [
    { id: loja, tenant_id: loja, name: "Loja Exemplo Conversas", slug: "loja-exemplo-conversas", status: "active" },
  ]);
  await inserir("memberships", [
    { tenant_id: loja, user_id: donaId, role: "owner", invited_email: EMAIL_DAS_CONVERSAS, accepted_at: new Date().toISOString() },
  ]);
  await inserir("users", [
    { tenant_id: loja, auth_user_id: donaId, email: EMAIL_DAS_CONVERSAS, name: "Loja Exemplo", metadata: { fixture: true } },
  ]);
  await inserir("tenant_settings", [{ tenant_id: loja, journey_enabled: true }]);
  await inserir("ad_accounts", [{
    tenant_id: loja, platform: "meta", account_id: conta, account_name: "Conta Exemplo", currency: "BRL",
    timezone: "America/Sao_Paulo", last_sync_at: new Date().toISOString(),
  }]);

  const dia = (diasAtras: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() - diasAtras * 86_400_000));
  const gasto = (id: string, nome: string, dias: number, custo: number, conversas: number) =>
    Array.from({ length: dias }, (_, i) => ({
      dia: dia(i + 1), custo, conversas, campanha: { id, nome, situacao: "ACTIVE" }, conjunto: null, anuncio: null,
    }));
  const vendas = "Coleção Exemplo no Site";
  const { error } = await banco.rpc("journey_spend_save", {
    p_tenant: loja, p_platform: "meta", p_account: conta, p_de: dia(10), p_ate: dia(1),
    p_linhas: [
      ...gasto("300001", "Chama no WhatsApp Exemplo", 10, 67.2, 32),
      ...gasto("300002", vendas, 5, 76, 4),
    ],
  });
  if (error) throw new Error(`journey_spend_save: ${error.message}`);

  const telefone = (i: number) => `+55629000000${String(i).padStart(2, "0")}`;
  await inserir("site_captures", Array.from({ length: 41 }, (_, i) => ({
    tenant_id: loja, whatsapp: telefone(i), event_id: `semente-conversas-${i}`, utm_source: "ig", utm_campaign: vendas,
    utm_term: "Lojistas", utm_content: "Vídeo", page_url: "https://loja-exemplo.com.br/vip", created_at: atras(60 * 24 * 6),
  })));
  await inserir("orders", [0, 1, 2].map((i) => ({
    tenant_id: loja, phone: telefone(i), value: 640, created_by: donaId, created_at: atras(60 * 24 * 2),
  })));
}

/** Dona da loja de `painel-fora-do-plano.spec.ts`, no P: a lista do plano está preenchida, e vazia. */
const EMAIL_DOS_PLANOS = "qa-planos@girumo.test";

/** Uma loja à parte: a de QA segue com a lista nula, como toda loja de antes dos planos P, M e G. */
async function semearLojaDosPlanos(
  inserir: (tabela: string, linhas: Record<string, unknown>[]) => Promise<unknown>,
  donaId: string,
): Promise<void> {
  const loja = crypto.randomUUID();
  await inserir("organizations", [
    { id: loja, tenant_id: loja, name: "Loja Exemplo Planos", slug: "loja-exemplo-planos", status: "active" },
  ]);
  await inserir("memberships", [
    { tenant_id: loja, user_id: donaId, role: "owner", invited_email: EMAIL_DOS_PLANOS, accepted_at: new Date().toISOString() },
  ]);
  await inserir("users", [
    { tenant_id: loja, auth_user_id: donaId, email: EMAIL_DOS_PLANOS, name: "Loja Exemplo", metadata: { fixture: true } },
  ]);
  await inserir("tenant_settings", [{ tenant_id: loja, site_enabled: true, plan_features: [] }]);
}

async function semear(): Promise<void> {
  const env = {
    ...process.env,
    SUPABASE_URL: exigir("E2E_SUPABASE_URL"),
    GIRUMO_QA_USER_EMAIL: exigir("E2E_EMAIL"),
    GIRUMO_QA_USER_PASSWORD: exigir("E2E_PASSWORD"),
    // A segunda pessoa da loja. Nenhum spec entra com ela: conta como membro da equipe.
    GIRUMO_QA_ADMIN_EMAIL: "qa-admin@girumo.test",
    GIRUMO_QA_ADMIN_PASSWORD: exigir("E2E_PASSWORD"),
  };
  const config = readLocalQaConfig(env);
  const { tenantId, userId } = await prepareLocalQaState(env);

  const banco = createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  async function inserir(tabela: string, linhas: Record<string, unknown>[]): Promise<{ id: string }[]> {
    const { data, error } = await banco.from(tabela).insert(linhas).select("*");
    if (error) throw new Error(`semente de ${tabela}: ${error.message}`);
    return data as { id: string }[];
  }
  async function criarUsuario(email: string, password: string): Promise<string> {
    const { data, error } = await banco.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw new Error(`usuário ${email}: ${error.message}`);
    return data.user.id;
  }

  // Admin de plataforma (admin-rotas.spec.ts): sem loja nenhuma, só em `platform_admins`.
  const adminEmail = exigir("E2E_ADMIN_EMAIL");
  await inserir("platform_admins", [
    { auth_user_id: await criarUsuario(adminEmail, exigir("E2E_ADMIN_PASSWORD")), email: adminEmail },
  ]);

  // Usuário só do sessao.spec.ts: o logout revoga a pessoa inteira.
  const sessaoEmail = exigir("E2E_SESSAO_EMAIL");
  const sessaoId = await criarUsuario(sessaoEmail, exigir("E2E_SESSAO_PASSWORD"));
  await inserir("memberships", [
    { tenant_id: tenantId, user_id: sessaoId, role: "operator", accepted_at: new Date().toISOString() },
  ]);
  await inserir("users", [
    { tenant_id: tenantId, auth_user_id: sessaoId, email: sessaoEmail, name: "Sessão Girumo QA", metadata: { fixture: true } },
  ]);

  // Liberações da loja de QA: Instagram e páginas-modelo ligados (os specs de rota dinâmica precisam abrir os dois);
  // rastreio e chat, não.
  const { error: erroAjustes } = await banco
    .from("tenant_settings")
    .upsert({ tenant_id: tenantId, instagram_enabled: true, site_enabled: true, segment: "moda_atacado" }, { onConflict: "tenant_id" });
  if (erroAjustes) throw new Error(`semente de tenant_settings: ${erroAjustes.message}`);

  // Um grupo em cada estado (lotado, enchendo, fila, vazio), com e sem admin, aberto e
  // fechado. Os três últimos ficam fora de campanha: painel-campanha-padronizar precisa deles.
  const grupos = [
    { nome: "Loja Exemplo Ouro", members: 1024, lotado: true, is_admin: true, send_state: "closed" },
    { nome: "Loja Exemplo Prata", members: 412, is_admin: true, send_state: "open" },
    { nome: "Loja Exemplo Bronze", members: 57, is_admin: true, send_state: "open" },
    { nome: "Loja Exemplo Cobre", members: 0, is_admin: true, send_state: null },
    { nome: "Loja Exemplo Parceiros", members: 230, is_admin: false, send_state: "open" },
    { nome: "Atacado Exemplo Norte", members: 88, is_admin: true, send_state: "open" },
    { nome: "Atacado Exemplo Sul", members: 73, is_admin: true, send_state: "open" },
    { nome: "Atacado Exemplo Leste", members: 21, is_admin: false, send_state: null },
  ].map(({ nome, lotado, ...g }, i) => ({
    ...g,
    tenant_id: tenantId,
    name: nome,
    whatsapp_group_id: `1203630000000000${String(i + 1).padStart(2, "0")}@g.us`,
    capacity: 1024,
    invite_url: convite(i + 1),
    lotado_em: lotado ? atras(60 * 24) : null,
    lotado_por: lotado ? "auto" : null,
  }));
  await inserir("groups", grupos);
  // A comemoração do grupo lotado já foi vista, como em dev. Sem isto o modal dela abre por
  // cima do /painel em todo teste (e no lugar do da meta, em painel-cartao-compartilhavel).
  await inserir("celebrations", [{ tenant_id: tenantId, marker_key: `group_full:${grupos[0].whatsapp_group_id}` }]);
  const daCampanha = grupos.slice(0, 5).map((g) => g.whatsapp_group_id);

  // A API lista da mais nova para a mais velha, e o Postar abre na primeira: a mais nova não
  // tem grupo de propósito (painel-vitrine-disparos afirma sobre campanha sem grupos).
  const [comGrupos, semGrupos] = await inserir("campaign_groups", [
    { tenant_id: tenantId, name: "Grade de Verão Exemplo", slug: "grade-verao-exemplo", group_ids: daCampanha, created_at: atras(60 * 48) },
    { tenant_id: tenantId, name: "Pré-lançamento Exemplo", slug: "pre-lancamento-exemplo", group_ids: [], created_at: atras(60 * 24) },
  ]);
  await inserir("tracked_links", [
    { tenant_id: tenantId, campaign_group_id: comGrupos.id, slug: "grade-verao-exemplo", target_url: convite(2) },
    { tenant_id: tenantId, campaign_group_id: semGrupos.id, slug: "pre-lancamento-exemplo", target_url: convite(6) },
  ]);

  // Contatos: com nome e sem nome (quem entra no grupo chega sem), todos com telefone. Passam
  // de uma página de /painel/contatos (50): os specs de busca e de contagem provam que a
  // resposta vem do banco, e com a lista inteira na tela provariam nada. O mais antigo tem nome.
  const leads = await inserir(
    "leads",
    Array.from({ length: 61 }, (_, i) => ({
      tenant_id: tenantId,
      name: i % 3 === 2 ? null : `Cliente Exemplo ${String.fromCharCode(65 + (i % 26))}${i}`,
      phone: `55119000000${String(i).padStart(2, "0")}`,
      source_group_id: daCampanha[1],
      source_group_name: "Loja Exemplo Prata",
      status: i === 0 ? "comprou" : "novo",
      entered_at: atras(30 + i * 90),
    })),
  );
  await inserir("orders", [
    { tenant_id: tenantId, lead_id: leads[0].id, phone: "5511900000000", group_name: "Loja Exemplo Prata", value: 349.9, created_by: userId },
  ]);

  // Uma linha em cada lista do painel que só afirma "está vazio" quando não acha nada
  // (painel-rotas.spec.ts). Ficam de fora as conversas do Instagram, que exigem conta conectada.
  await inserir("broadcasts", [
    {
      tenant_id: tenantId,
      campaign_group_id: comGrupos.id,
      name: "Grade do dia Exemplo",
      message: "Chegou a grade do dia, dado de exemplo",
      group_ids: daCampanha.slice(1, 3),
      status: "sent",
      sent: 2,
      total: 2,
      // Sempre em ontem ou antes: com "5 horas atrás" o post era de ontem até as 5h de Brasília e de hoje depois, e a
      // Início mostrava outra coisa conforme a hora do CI.
      dispatched_at: atras(60 * 26),
      funnel_template_id: "grade-do-dia",
      funnel_run_id: crypto.randomUUID(),
    },
  ]);
  const receita = RECIPES.comment_invite;
  await inserir("ig_flows", [
    { tenant_id: tenantId, name: "Fluxo Exemplo", recipe: receita.id, draft: receita.build() },
  ]);
  await inserir("ig_contacts", [{ tenant_id: tenantId, ig_user_id: "e2e-pessoa-exemplo", username: "cliente.exemplo" }]);

  // Uma segunda loja, para as listas do /admin terem o que mostrar. O número fica nela e não
  // na loja de QA: a de dev não tem número conectado, e os specs contam com isso.
  const outra = crypto.randomUUID();
  await inserir("organizations", [
    { id: outra, tenant_id: outra, name: "Loja Exemplo", slug: "loja-exemplo", status: "active" },
  ]);
  await inserir("instances", [{ tenant_id: outra, name: "Loja Exemplo", phone: "5511900000000", status: "pending" }]);
  await inserir("admin_alerts", [{ type: "info", severity: "info", title: "Alerta de exemplo", tenant_id: outra }]);
  await inserir("logs", [{ tenant_id: outra, event: "e2e.semente", message: "Registro de exemplo" }]);

  await semearLojaDasConversas(banco, inserir, await criarUsuario(EMAIL_DAS_CONVERSAS, exigir("E2E_PASSWORD")));
  await semearLojaDosPlanos(inserir, await criarUsuario(EMAIL_DOS_PLANOS, exigir("E2E_PASSWORD")));

  // Prova que a semente cobre os quatro estados: a regra é do banco e pode mudar sem avisar.
  const { data: estados, error } = await banco.rpc("campaign_group_states", { p_tenant: tenantId, p_campaign: comGrupos.id });
  if (error) throw new Error(`campaign_group_states: ${error.message}`);
  const vistos = new Set((estados as { estado: string }[]).map((g) => g.estado));
  for (const estado of ["lotado", "enchendo", "fila", "vazio"]) {
    if (!vistos.has(estado)) throw new Error(`a semente não tem grupo no estado "${estado}" (tem: ${[...vistos].join(", ")})`);
  }

  console.log("Loja de teste semeada no Supabase local.");
}

semear().catch((erro: unknown) => {
  console.error(erro instanceof Error ? erro.message : erro);
  process.exitCode = 1;
});

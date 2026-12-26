/**
 * O que acontece com cada tabela que tem `tenant_id` quando a loja é apagada. Tabela nova entra numa destas listas: sem
 * destino, o botão de apagar recusa e o apagar-loja.banco-local.test.ts reprova.
 * Spec: docs/superpowers/specs/2026-12-25-exclusao-de-loja-encerrada-design.md.
 */

/** Na ordem de apagar: quem aponta para outra tabela vem antes dela, e a loja por último. */
export const APAGAR: readonly string[] = [
  // Públicos e avisos de conversão
  "conversion_outbox", "audience_members", "audience_removals", "audience_syncs", "audience_blocks", "audiences",
  // Jornada
  "journey_sale_credits", "journey_sales", "journey_talks", "journey_talk_blocks", "journey_events", "journey_visits",
  "journey_visitors", "journey_keys", "journey_people", "journey_ad_codes", "journey_pages", "journey_sources", "journey_sites",
  "journey_whatsapp_full", "journey_whatsapp",
  // Chat, cadastros e cliques
  "link_click_events", "site_captures", "chat_sessions", "googleads_oauth_states", "chat_flow_versions", "chat_flows",
  // Anúncios e Google
  "ad_entities", "ad_spend_daily", "ad_keywords_daily", "ad_spend", "ad_accounts", "search_terms_daily", "google_click_keywords",
  "organic_queries_daily", "organic_properties", "organic_host_owners", "googleads_connections", "meta_ads_connections",
  // Site
  "site_integrations", "site_page_versions", "site_tests", "site_pages", "site_photo_imports", "site_redirects", "site_settings",
  "store_products", "store_product_sync", "custom_domains",
  // Recuperar e Rastreio
  "tracking_notices", "tracking_orders", "tracking_settings", "engine_commands", "private_messages", "recovery_cases",
  "recovery_scripts", "recovery_settings", "recovery_testimonials", "private_conversations", "private_number_state",
  "private_optouts", "private_signals", "yampi_events", "yampi_connections",
  // Pedidos, Bling e Melhor Envio
  "bling_orders", "bling_contacts", "bling_oauth_states", "bling_connections", "order_items", "orders",
  "melhorenvio_oauth_states", "melhorenvio_connections",
  // Grupos e mensagens
  "schedules", "broadcasts", "tracked_links", "campaign_messages", "group_bulk_jobs", "group_grow_jobs", "group_member_events",
  "group_participants", "groups", "campaign_groups", "messages", "campaigns", "funnel_events", "funnels", "contacts",
  "automation_runs", "automations", "templates", "template_folders", "optouts", "leads",
  // Instagram
  "ig_run_steps", "ig_runs", "ig_conversation_events", "ig_conversations", "ig_contacts", "ig_contact_tombstones",
  "ig_canned_replies", "ig_flows", "ig_accounts", "instagram_invites",
  // Link da bio e páginas antigas
  "bio_contagens", "bio_pages", "lp_captures", "lp_contacts", "lp_leads", "lp_tracking_events", "landing_pages",
  // Números do WhatsApp
  "engine_events", "instance_send_state", "logs", "instances",
  // A conta
  "admin_alerts", "agent_configs", "celebrations", "notifications", "playbook_progress", "testimonials", "uploads", "setup_orders",
  "tenant_settings", "subscriptions", "memberships", "users", "organizations",
];

/** Vão embora sem ninguém mandar. */
export const SOZINHAS: Readonly<Record<string, string>> = {
  "app.convalescenca": "o esquema app não passa pela API: cai com a loja",
  "app.exit_breaker": "o esquema app não passa pela API: cai com a loja",
  legal_acceptances: "é do login: sai com ele, e o de quem fica em outra loja perde a ligação com esta",
};

/** Ficam, porque a lei manda ou porque são a prova. */
export const GUARDAR: Readonly<Record<string, string>> = {
  access_records: "registro de acesso: 6 meses (Marco Civil, art. 15)",
  store_deletions: "prova da exclusão: código da loja, datas e quantidades",
};

/** Enquanto houver linha aqui, a loja não pode ser apagada. */
export const IMPEDE: Readonly<Record<string, string>> = {
  plans: "é a loja dona dos planos da plataforma: eles cairiam com ela",
};

/** As tabelas do banco que ninguém disse o que fazer. */
export function semDestino(tabelas: string[]): string[] {
  return tabelas.filter((t) => !APAGAR.includes(t) && !(t in SOZINHAS) && !(t in GUARDAR) && !(t in IMPEDE));
}

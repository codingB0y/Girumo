import "server-only";

/**
 * Os números do WhatsApp do atendimento de cada loja e a conta das conversas. Service-role passa por cima do RLS (as
 * tabelas não têm policy): o `tenant_id` de toda consulta é a proteção real. A exceção é `numeroPelaConta`, a porta do
 * aviso: a conta é única no banco, e a loja que ela diz vale dali em diante. Erro do banco sobe só com o código.
 */
import type { AvisoDeConversa } from "@/lib/jornada/conversa/tipos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const TABELA = "journey_whatsapp";
const COLUNAS = "tenant_id, phone_key, id, profile_ref, account_ref, status, status_at, connected_at, last_signal_at, last_error, history_purged_at";
const PAGINA = 1000;
const UNIQUE_VIOLATION = "23505";
const COLUNA_AUSENTE = "42703";
/** A Zernio espera o nosso 2xx em 5 s: as duas consultas do aviso cabem, com folga. */
const PRAZO_DO_AVISO_MS = 2_000;

export type SituacaoDoNumero = "pendente" | "ativa" | "caiu";
export type MotivoDaQueda = "desconectou" | "app_desconectado" | "outro_provedor" | "sem_aviso" | "removida";
export type NumeroLigado = {
  tenantId: string;
  id: string;
  /** DDD + 8 finais. */
  chave: string;
  perfil: string;
  conta: string | null;
  situacao: SituacaoDoNumero;
  situacaoEm: string;
  ligadoEm: string | null;
  ultimoSinal: string | null;
  motivo: MotivoDaQueda | null;
  historicoApagadoEm: string | null;
};
type Linha = {
  tenant_id: string; phone_key: string; id: string; profile_ref: string; account_ref: string | null; status: SituacaoDoNumero;
  status_at: string; connected_at: string | null; last_signal_at: string | null; last_error: MotivoDaQueda | null; history_purged_at: string | null;
};

const paraNumero = (l: Linha): NumeroLigado => ({
  tenantId: l.tenant_id, id: l.id, chave: l.phone_key, perfil: l.profile_ref, conta: l.account_ref, situacao: l.status, situacaoEm: l.status_at,
  ligadoEm: l.connected_at, ultimoSinal: l.last_signal_at, motivo: l.last_error, historicoApagadoEm: l.history_purged_at,
});

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}
const banco = () => getSupabaseAdmin();

// --- Liberação ----------------------------------------------------------------------------------

/** As duas chaves numa consulta só: a Jornada da loja e o WhatsApp dentro dela. */
export async function chavesDaLoja(tenantId: string): Promise<{ jornada: boolean; whatsapp: boolean }> {
  const ler = (colunas: string) => banco().from("tenant_settings").select(colunas).eq("tenant_id", tenantId).maybeSingle();
  let { data, error } = await ler("journey_enabled, whatsapp_api_enabled");
  // O deploy pode chegar minutos antes da migração: a tela de Resultados não cai por isso.
  if (error?.code === COLUNA_AUSENTE) ({ data, error } = await ler("journey_enabled"));
  if (error) throw falha("tenant_settings", error);
  const l = data as { journey_enabled?: boolean; whatsapp_api_enabled?: boolean } | null;
  const jornada = l?.journey_enabled === true;
  return { jornada, whatsapp: jornada && l?.whatsapp_api_enabled === true };
}

/** Só o servidor chama (a rota do admin): o gatilho `tenant_settings_guard_whatsapp_api_flag` barra `authenticated`. */
export async function gravarLiberacao(tenantId: string, enabled: boolean): Promise<void> {
  const { error } = await banco()
    .from("tenant_settings")
    .upsert({ tenant_id: tenantId, whatsapp_api_enabled: enabled, updated_at: new Date().toISOString() }, { onConflict: "tenant_id" });
  if (error) throw falha("tenant_settings", error);
}

/** Para o cartão do admin. */
export async function lerLiberacao(tenantId: string): Promise<boolean> {
  const { data, error } = await banco().from("tenant_settings").select("whatsapp_api_enabled").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw falha("tenant_settings", error);
  return (data as { whatsapp_api_enabled?: boolean } | null)?.whatsapp_api_enabled === true;
}

// --- Leitura ------------------------------------------------------------------------------------

export async function numerosDaLoja(tenantId: string): Promise<NumeroLigado[]> {
  const { data, error } = await banco().from(TABELA).select(COLUNAS).eq("tenant_id", tenantId).order("created_at").order("id").limit(PAGINA);
  if (error) throw falha(TABELA, error);
  return ((data ?? []) as Linha[]).map(paraNumero);
}

export async function numeroPeloId(tenantId: string, id: string): Promise<NumeroLigado | null> {
  const { data, error } = await banco().from(TABELA).select(COLUNAS).eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  if (error) throw falha(TABELA, error);
  return data ? paraNumero(data as Linha) : null;
}

/** De que loja é a conta que mandou o aviso. */
export async function numeroPelaConta(conta: string): Promise<{ tenantId: string; id: string } | null> {
  const { data, error } = await banco()
    .from(TABELA)
    .select("tenant_id, id")
    .eq("account_ref", conta)
    .neq("status", "pendente")
    .limit(1)
    .abortSignal(AbortSignal.timeout(PRAZO_DO_AVISO_MS));
  if (error) throw falha(TABELA, error);
  const l = (data as { tenant_id: string; id: string }[] | null)?.[0];
  return l ? { tenantId: l.tenant_id, id: l.id } : null;
}

/** O número já está ligado em outra loja? A pendente não conta: ali ninguém provou que é dono. */
export async function ligadoEmOutraLoja(tenantId: string, chave: string): Promise<boolean> {
  const { data, error } = await banco().from(TABELA).select("id").eq("phone_key", chave).neq("tenant_id", tenantId).neq("status", "pendente").limit(1);
  if (error) throw falha(TABELA, error);
  return (data ?? []).length > 0;
}

/** Todas as linhas, de todas as lojas: a conferência do cron e a lista de perfis do endereço de aviso. */
export async function todosOsNumeros(): Promise<NumeroLigado[]> {
  const todos: NumeroLigado[] = [];
  for (;;) {
    const { data, error } = await banco()
      .from(TABELA)
      .select(COLUNAS)
      .order("tenant_id")
      .order("phone_key")
      .range(todos.length, todos.length + PAGINA - 1);
    if (error) throw falha(TABELA, error);
    const linhas = ((data ?? []) as Linha[]).map(paraNumero);
    todos.push(...linhas);
    if (linhas.length < PAGINA) return todos;
  }
}

// --- Situação -----------------------------------------------------------------------------------

/**
 * Antes de mandar a loja para a Zernio: a conta pode nascer lá sem a volta chegar, e é por esta linha que ela é achada (e
 * apagada) depois. Guarda quem marcou que entendeu das listas, e quando. A linha ativa ou caída não é rebaixada.
 */
export async function salvarPendente(tenantId: string, chave: string, perfil: string, quem: string): Promise<NumeroLigado> {
  const agora = new Date().toISOString();
  const nova = await banco()
    .from(TABELA)
    .upsert({ tenant_id: tenantId, phone_key: chave, profile_ref: perfil, connected_by: quem }, { onConflict: "tenant_id,phone_key", ignoreDuplicates: true });
  if (nova.error) throw falha(TABELA, nova.error);
  const { data, error } = await banco()
    .from(TABELA)
    .update({ lists_ack_by: quem, lists_ack_at: agora, profile_ref: perfil })
    .eq("tenant_id", tenantId)
    .eq("phone_key", chave)
    .select(COLUNAS)
    .single();
  if (error) throw falha(TABELA, error);
  const numero = paraNumero(data as Linha);
  if (numero.situacao !== "pendente") return numero;
  // A tentativa nova adia a limpeza da pendente.
  const { error: hora } = await banco().from(TABELA).update({ status_at: agora }).eq("tenant_id", tenantId).eq("id", numero.id).eq("status", "pendente");
  if (hora) throw falha(TABELA, hora);
  return { ...numero, situacaoEm: agora };
}

/** Ligou, ou ligou de novo. Falso: o número (ou a conta) já é de outra loja. */
export async function ligarNumero(tenantId: string, id: string, conta: string): Promise<boolean> {
  const agora = new Date().toISOString();
  const { data, error } = await banco()
    .from(TABELA)
    .update({ account_ref: conta, status: "ativa", status_at: agora, connected_at: agora, last_error: null, history_purged_at: null })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select("id");
  if (error?.code === UNIQUE_VIOLATION) return false;
  if (error) throw falha(TABELA, error);
  if ((data ?? []).length === 0) throw falha(TABELA, { code: "PGRST116" });
  await apagarAviso(tenantId, id);
  return true;
}

const AVISO = "whatsapp_api";
/** O sino abre a tela já no cartão; o id separa um número do outro. */
const hrefDoNumero = (id: string) => `/painel/resultados/rastreamento?numero=${id}#whatsapp-do-atendimento`;

async function apagarAviso(tenantId: string, id: string): Promise<void> {
  const { error } = await banco().from("notifications").delete().eq("tenant_id", tenantId).eq("type", AVISO).eq("href", hrefDoNumero(id));
  if (error) throw falha("notifications", error);
}

/**
 * Só vira quem está na situação de partida e com um fato mais velho que `em`: aviso repetido, atrasado ou duas rodadas
 * juntas não viram de novo, e a queda de antes da reconexão não derruba o número.
 */
async function virar(tenantId: string, id: string, de: SituacaoDoNumero, em: Date, muda: { status: SituacaoDoNumero; last_error: MotivoDaQueda | null }): Promise<string | null> {
  const { data, error } = await banco()
    .from(TABELA)
    .update({ ...muda, status_at: em.toISOString() })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", de)
    .lte("status_at", em.toISOString())
    .select("phone_key");
  if (error) throw falha(TABELA, error);
  return ((data ?? []) as { phone_key: string }[])[0]?.phone_key ?? null;
}

export async function marcarQueda(tenantId: string, id: string, motivo: MotivoDaQueda, em: Date): Promise<boolean> {
  const chave = await virar(tenantId, id, "ativa", em, { status: "caiu", last_error: motivo });
  if (!chave) return false;
  const { error } = await banco().from("notifications").insert({
    tenant_id: tenantId,
    type: AVISO,
    title: "Um WhatsApp do atendimento caiu",
    body: `O número com final ${chave.slice(-4)} parou de avisar a Girumo, e as conversas novas não contam. Abra o WhatsApp Business no celular e conecte de novo em Resultados, Rastreamento.`,
    href: hrefDoNumero(id),
  });
  if (error) throw falha("notifications", error);
  return true;
}

export async function marcarVolta(tenantId: string, id: string, em: Date): Promise<boolean> {
  if (!(await virar(tenantId, id, "caiu", em, { status: "ativa", last_error: null }))) return false;
  await apagarAviso(tenantId, id);
  return true;
}

export async function marcarHistoricoApagado(tenantId: string, id: string): Promise<void> {
  const { error } = await banco().from(TABELA).update({ history_purged_at: new Date().toISOString() }).eq("tenant_id", tenantId).eq("id", id);
  if (error) throw falha(TABELA, error);
}

/** A linha e o aviso dela. As conversas contadas ficam. */
export async function apagarNumero(tenantId: string, id: string): Promise<void> {
  const { error } = await banco().from(TABELA).delete().eq("tenant_id", tenantId).eq("id", id);
  if (error) throw falha(TABELA, error);
  await apagarAviso(tenantId, id);
}

// --- Conversas ----------------------------------------------------------------------------------

/** Só a direção e a hora vão ao banco: nem telefone, nem código, nem anúncio (isso é o W2). */
export async function contarMensagem(conta: string, a: AvisoDeConversa): Promise<boolean> {
  const { data, error } = await banco()
    .rpc("journey_talk_hit", { p_tenant: a.tenantId, p_conta: conta, p_contato: a.contato, p_direcao: a.direcao, p_em: a.em.toISOString() })
    .abortSignal(AbortSignal.timeout(PRAZO_DO_AVISO_MS));
  if (error) throw falha("journey_talk_hit", error);
  return data === true;
}

/** Conversas com mensagem da cliente hoje e em 7 dias, pela chave do número. */
export async function conversasPorNumero(tenantId: string): Promise<Map<string, { hoje: number; sete: number }>> {
  const { data, error } = await banco().rpc("journey_talk_counts", { p_tenant: tenantId });
  if (error) throw falha("journey_talk_counts", error);
  const linhas = (data ?? []) as { phone_key: string; hoje: number | string; sete: number | string }[];
  return new Map(linhas.map((l) => [l.phone_key, { hoje: Number(l.hoje), sete: Number(l.sete) }]));
}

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
const LIGADAS = ["ativa", "caiu"];
const UNIQUE_VIOLATION = "23505";
const COLUNA_AUSENTE = "42703";
/** A Zernio espera o nosso 2xx em 5 s: as duas consultas do aviso cabem, com folga. */
const PRAZO_DO_AVISO_MS = 2_000;
/** Já depois da resposta: ninguém espera. */
const PRAZO_DE_LIGAR_MS = 5_000;

export type SituacaoDoNumero = "pendente" | "ativa" | "caiu" | "cancelada";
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

/** A loja foi encerrada: a liberação sai, para ninguém ligar de novo. Só escreve em quem tinha. */
export async function tirarLiberacao(tenantId: string): Promise<void> {
  const { error } = await banco().from("tenant_settings").update({ whatsapp_api_enabled: false }).eq("tenant_id", tenantId).eq("whatsapp_api_enabled", true);
  if (error) throw falha("tenant_settings", error);
}

/** O nome que a página da Meta mostra: quem conecta tem de ver a que loja está dando o número. */
export async function nomeDaLoja(tenantId: string): Promise<string> {
  const { data, error } = await banco().from("organizations").select("name").eq("id", tenantId).maybeSingle();
  if (error) throw falha("organizations", error);
  return (data as { name?: string | null } | null)?.name?.trim() ?? "";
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
    .in("status", LIGADAS)
    .limit(1)
    .abortSignal(AbortSignal.timeout(PRAZO_DO_AVISO_MS));
  if (error) throw falha(TABELA, error);
  const l = (data as { tenant_id: string; id: string }[] | null)?.[0];
  return l ? { tenantId: l.tenant_id, id: l.id } : null;
}

/** O número já está ligado em outra loja? A pendente não conta: ali ninguém provou que é dono. */
export async function ligadoEmOutraLoja(tenantId: string, chave: string): Promise<boolean> {
  const { data, error } = await banco().from(TABELA).select("id").eq("phone_key", chave).neq("tenant_id", tenantId).in("status", LIGADAS).limit(1);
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
  if (numero.situacao === "ativa" || numero.situacao === "caiu") return numero;
  // A tentativa nova adia a limpeza da pendente e reabre a cancelada.
  const { error: hora } = await banco()
    .from(TABELA)
    .update({ status: "pendente", status_at: agora, connected_by: quem })
    .eq("tenant_id", tenantId)
    .eq("id", numero.id)
    .in("status", ["pendente", "cancelada"]);
  if (hora) throw falha(TABELA, hora);
  return { ...numero, situacao: "pendente", situacaoEm: agora };
}

export type Ligacao = "ligou" | "outra_loja" | "sumiu";

/**
 * Ligou, ou ligou de novo. Quem já está ligado nesta conta fica como está: refazer a hora jogaria fora mensagem que vem
 * chegando. `sumiu`: a loja cancelou no meio, e quem chama apaga a conta que nasceu.
 */
export async function ligarNumero(tenantId: string, id: string, conta: string): Promise<Ligacao> {
  const agora = new Date().toISOString();
  const atual = await numeroPeloId(tenantId, id);
  if (!atual || atual.situacao === "cancelada") return "sumiu";
  if (atual.situacao === "ativa" && atual.conta === conta) return "ligou";
  const { data, error } = await banco()
    .from(TABELA)
    .update({ account_ref: conta, status: "ativa", status_at: agora, connected_at: agora, last_error: null, history_purged_at: null })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", atual.situacao)
    .select("id");
  if (error?.code === UNIQUE_VIOLATION) return "outra_loja";
  if (error) throw falha(TABELA, error);
  if ((data ?? []).length === 0) {
    // Mudou entre a leitura e a escrita: ou a outra volta ligou esta mesma conta, ou a loja cancelou.
    const depois = await numeroPeloId(tenantId, id);
    return depois?.situacao === "ativa" && depois.conta === conta ? "ligou" : "sumiu";
  }
  await apagarAviso(tenantId, id);
  return "ligou";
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
 * juntas não viram de novo, e a queda de antes da reconexão não derruba o número. O sino vai na mesma transação.
 */
async function virar(tenantId: string, id: string, motivo: MotivoDaQueda | null, em: Date): Promise<boolean> {
  const { data, error } = await banco().rpc("journey_whatsapp_turn", {
    p_tenant: tenantId,
    p_id: id,
    p_caiu: motivo !== null,
    p_motivo: motivo,
    p_em: em.toISOString(),
    p_titulo: "Um WhatsApp do atendimento caiu",
    p_corpo: "O número com final {final} parou de avisar a Girumo, e as conversas novas não contam. Abra o WhatsApp Business no celular e conecte de novo em Resultados, Rastreamento.",
    p_href: hrefDoNumero(id),
  });
  if (error) throw falha("journey_whatsapp_turn", error);
  return data === true;
}

export const marcarQueda = (tenantId: string, id: string, motivo: MotivoDaQueda, em: Date): Promise<boolean> => virar(tenantId, id, motivo, em);
export const marcarVolta = (tenantId: string, id: string, em: Date): Promise<boolean> => virar(tenantId, id, null, em);

/**
 * Desligada ou desistida. A linha fica por um dia: a página da Meta pode estar aberta, e a Zernio termina o cadastro mesmo
 * com o navegador fechado. É por ela que a conferência acha e apaga o que nascer. Já para de contar aqui, e solta o número.
 */
export async function cancelarNumero(tenantId: string, id: string): Promise<void> {
  const { error } = await banco()
    .from(TABELA)
    .update({ status: "cancelada", status_at: new Date().toISOString(), account_ref: null, connected_at: null, last_error: null })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .neq("status", "cancelada");
  if (error) throw falha(TABELA, error);
  await apagarAviso(tenantId, id);
}

/** A cancelada que já não tem nada na Zernio. Se a loja voltou a conectar nesse meio, a linha não é mais esta, e fica. */
export async function apagarCancelada(tenantId: string, id: string, situacaoEm: string): Promise<void> {
  const { error } = await banco().from(TABELA).delete().eq("tenant_id", tenantId).eq("id", id).eq("status", "cancelada").eq("status_at", situacaoEm);
  if (error) throw falha(TABELA, error);
}

export async function marcarHistoricoApagado(tenantId: string, id: string): Promise<void> {
  const { error } = await banco().from(TABELA).update({ history_purged_at: new Date().toISOString() }).eq("tenant_id", tenantId).eq("id", id);
  if (error) throw falha(TABELA, error);
}

// --- Conversas ----------------------------------------------------------------------------------

/** Só a direção e a hora vão ao banco. O que a mensagem diz de quem é vai depois da resposta, em `ligarMensagem`. */
export async function contarMensagem(conta: string, a: AvisoDeConversa): Promise<boolean> {
  const { data, error } = await banco()
    .rpc("journey_talk_hit", { p_tenant: a.tenantId, p_conta: conta, p_contato: a.contato, p_direcao: a.direcao, p_em: a.em.toISOString() })
    .abortSignal(AbortSignal.timeout(PRAZO_DO_AVISO_MS));
  if (error) throw falha("journey_talk_hit", error);
  return data === true;
}

export type AnuncioDaConversa = {
  canal: string; campanha: string | null; conjunto: string | null; anuncio: string | null; anuncioId: string | null;
};
export type MensagemParaLigar = {
  contato: string;
  em: Date;
  /** Já é a chave (DDD + 8 finais); `null` para quem usa nome de usuário. */
  telefone: string | null;
  anuncio: AnuncioDaConversa | null;
  clique: string | null;
  /** As chaves do navegador e da visita do código. */
  visitante: { visitante: string; visita: string } | null;
};
export type ComoLigou = "sem_conversa" | "da_loja" | "desconhecida" | "telefone" | "codigo" | "anuncio" | "codigo_e_anuncio";

/** Liga a mensagem já contada à pessoa, à visita e ao anúncio, numa transação só. Repetir dá no mesmo. */
export async function ligarMensagem(tenantId: string, m: MensagemParaLigar): Promise<ComoLigou> {
  const { data, error } = await banco()
    .rpc("journey_talk_link", {
      p_tenant: tenantId,
      p_contato: m.contato,
      p_em: m.em.toISOString(),
      p_telefone: m.telefone,
      p_anuncio: m.anuncio && {
        channel: m.anuncio.canal, campaign: m.anuncio.campanha, adset: m.anuncio.conjunto, ad: m.anuncio.anuncio, ad_id: m.anuncio.anuncioId,
      },
      p_clique: m.clique,
      p_visitante: m.visitante?.visitante ?? null,
      p_visita: m.visitante?.visita ?? null,
    })
    .abortSignal(AbortSignal.timeout(PRAZO_DE_LIGAR_MS));
  if (error) throw falha("journey_talk_link", error);
  return data as ComoLigou;
}

/** Conversas com mensagem da cliente hoje e em 7 dias, pela chave do número. */
export async function conversasPorNumero(tenantId: string): Promise<Map<string, { hoje: number; sete: number }>> {
  const { data, error } = await banco().rpc("journey_talk_counts", { p_tenant: tenantId });
  if (error) throw falha("journey_talk_counts", error);
  const linhas = (data ?? []) as { phone_key: string; hoje: number | string; sete: number | string }[];
  return new Map(linhas.map((l) => [l.phone_key, { hoje: Number(l.hoje), sete: Number(l.sete) }]));
}

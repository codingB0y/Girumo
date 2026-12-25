import "server-only";

import type { Plataforma } from "@/lib/jornada/conversoes/decidir";
import type { MudancaDoPublico, NovoPublico } from "@/lib/jornada/publicos/montar";
import type { LinhaDaPagina, PublicoPronto, Regra, UsoDoPublico } from "@/lib/jornada/publicos/regra";
import { ConsultaDemorada } from "@/lib/stores/jornada-relatorio";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * As listas da loja (`audiences`), o que foi mandado a cada plataforma e o que falta sair. Service-role passa por cima do
 * RLS: o `tenant_id` de cada consulta é a proteção real. Erro do banco sobe só com o código: a mensagem pode trazer a linha.
 */

const LISTAS = "audiences";
const ENVIOS = "audience_syncs";
const SAIDAS = "audience_removals";
/** O PostgREST corta em 1.000. */
const PAGINA = 1000;
/** Loja nenhuma chega perto: são oito prontas e as que ela montar. */
const MAX_LISTAS = 200;
/** Saída que a plataforma já recusou estas vezes é tentada uma vez por dia. Nunca é abandonada. */
const TENTATIVAS_SEGUIDAS = 5;
const DIA_MS = 24 * 3_600_000;

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}
async function chamar<T>(funcao: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseAdmin().rpc(funcao, args);
  if (error) throw falha(funcao, error);
  return data as T;
}

export type Envio = {
  plataforma: Plataforma;
  ligado: boolean;
  /** O id da lista na plataforma. */
  lista: string | null;
  conta: string | null;
  chave: string;
  situacao: "pequena" | "enviando" | "pronta" | "erro" | null;
  uso: "so_excluir" | "completo" | null;
  /** O piso da faixa que a plataforma informou, em %. */
  casados: number | null;
  passadoEm: string | null;
  ultimoEnvio: string | null;
  erro: string | null;
};
export type Publico = {
  id: string;
  pronta: string | null;
  nome: string;
  regra: Regra;
  uso: UsoDoPublico;
  ativa: boolean;
  /** Quem cumpre a regra. */
  achadas: number | null;
  /** Quem, além disso, pode sair e tem telefone ou e-mail. */
  liberadas: number | null;
  contadaEm: string | null;
  envios: Envio[];
};
type LinhaDaLista = {
  id: string; preset: string | null; name: string; rule: Regra; use: UsoDoPublico; active: boolean; people_count: number | null; allowed_count: number | null; counted_at: string | null;
};
type LinhaDoEnvio = {
  audience_id: string; platform: Plataforma; enabled: boolean; external_id: string | null; account_ref: string | null; list_key: string; status: Envio["situacao"];
  usage: Envio["uso"]; matched_pct: number | null; synced_at: string | null; last_ok_at: string | null; last_error: string | null;
};

export async function listarPublicos(tenantId: string): Promise<Publico[]> {
  const db = getSupabaseAdmin();
  const [listas, envios] = await Promise.all([
    db.from(LISTAS).select("id, preset, name, rule, use, active, people_count, allowed_count, counted_at").eq("tenant_id", tenantId).order("created_at").order("id").limit(MAX_LISTAS),
    db.from(ENVIOS)
      .select("audience_id, platform, enabled, external_id, account_ref, list_key, status, usage, matched_pct, synced_at, last_ok_at, last_error")
      .eq("tenant_id", tenantId).order("audience_id").order("platform").limit(PAGINA),
  ]);
  if (listas.error) throw falha(LISTAS, listas.error);
  if (envios.error) throw falha(ENVIOS, envios.error);
  const porLista = Map.groupBy(envios.data as unknown as LinhaDoEnvio[], (e) => e.audience_id);
  return (listas.data as unknown as LinhaDaLista[]).map((l) => ({
    id: l.id, pronta: l.preset, nome: l.name, regra: l.rule, uso: l.use, ativa: l.active, achadas: l.people_count, liberadas: l.allowed_count, contadaEm: l.counted_at,
    envios: (porLista.get(l.id) ?? []).map((e) => ({
      plataforma: e.platform, ligado: e.enabled, lista: e.external_id, conta: e.account_ref, chave: e.list_key, situacao: e.status, uso: e.usage, casados: e.matched_pct,
      passadoEm: e.synced_at, ultimoEnvio: e.last_ok_at, erro: e.last_error,
    })),
  }));
}

/** As prontas que a loja ainda não tem. Duas chamadas juntas não duplicam. */
export async function semear(tenantId: string, prontos: readonly PublicoPronto[]): Promise<void> {
  const { error } = await getSupabaseAdmin().from(LISTAS).upsert(
    prontos.map((p) => ({ tenant_id: tenantId, preset: p.chave, name: p.nome, rule: p.regra, use: p.uso })),
    { onConflict: "tenant_id,preset", ignoreDuplicates: true },
  );
  if (error) throw falha(LISTAS, error);
}

/** `false` = a lista não é desta loja. Ligar faz a próxima rodada passar por ela. */
export async function ligarPublico(tenantId: string, publicoId: string, plataforma: Plataforma, ligado: boolean, quem: string | null): Promise<boolean> {
  const db = getSupabaseAdmin();
  const { data, error } = await db.from(LISTAS).select("id").eq("tenant_id", tenantId).eq("id", publicoId).limit(1);
  if (error) throw falha(LISTAS, error);
  if ((data ?? []).length === 0) return false;
  const agora = new Date().toISOString();
  const { error: erro } = await db.from(ENVIOS).upsert(
    { tenant_id: tenantId, audience_id: publicoId, platform: plataforma, enabled: ligado, updated_at: agora, ...(ligado ? { enabled_at: agora, enabled_by: quem, synced_at: null, recreated_at: null } : {}) },
    { onConflict: "audience_id,platform" },
  );
  if (erro) throw falha(ENVIOS, erro);
  return true;
}

/** As contas da plataforma em que a loja já tem lista, ligada ou não. */
export async function contasComLista(tenantId: string, plataforma: Plataforma): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().from(ENVIOS).select("account_ref").eq("tenant_id", tenantId).eq("platform", plataforma).not("external_id", "is", null).limit(PAGINA);
  if (error) throw falha(ENVIOS, error);
  return [...new Set((data as { account_ref: string | null }[]).flatMap((l) => l.account_ref ?? []))];
}

/** A loja perdeu a Meta (Jornada desligada, loja encerrada): nenhuma lista dela põe mais gente lá. */
export async function pararPublicosDaMeta(tenantId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(ENVIOS).update({ enabled: false, updated_at: new Date().toISOString() }).eq("tenant_id", tenantId).eq("platform", "meta").eq("enabled", true);
  if (error) throw falha(ENVIOS, error);
}

// --- As montadas pela loja ----------------------------------------------------------------------

export type ListaDaLoja = { id: string; pronta: string | null; nome: string; regra: Regra; ativa: boolean };

/** Todas, para conferir o nome, o teto e se é pronta. */
export async function nomesDasListas(tenantId: string): Promise<ListaDaLoja[]> {
  const { data, error } = await getSupabaseAdmin().from(LISTAS).select("id, preset, name, rule, active").eq("tenant_id", tenantId).order("id").limit(MAX_LISTAS);
  if (error) throw falha(LISTAS, error);
  return (data as unknown as Pick<LinhaDaLista, "id" | "preset" | "name" | "rule" | "active">[]).map((l) => ({
    id: l.id, pronta: l.preset, nome: l.name, regra: l.rule, ativa: l.active,
  }));
}

export async function criarPublico(tenantId: string, p: NovoPublico): Promise<void> {
  const { error } = await getSupabaseAdmin().from(LISTAS).insert({ tenant_id: tenantId, name: p.nome, rule: p.regra, use: p.uso });
  if (error) throw falha(LISTAS, error);
}

/** `regraMudou`: zera a contagem e faz a próxima rodada passar pela lista em cada plataforma. */
export async function mudarPublico(tenantId: string, publicoId: string, m: MudancaDoPublico, regraMudou: boolean): Promise<void> {
  const db = getSupabaseAdmin();
  const agora = new Date().toISOString();
  // Os envios primeiro: se a lista não gravar, passar de novo por eles não faz mal.
  if (regraMudou) {
    const { error } = await db.from(ENVIOS).update({ synced_at: null, updated_at: agora }).eq("tenant_id", tenantId).eq("audience_id", publicoId);
    if (error) throw falha(ENVIOS, error);
  }
  const { error } = await db.from(LISTAS)
    .update({
      updated_at: agora,
      ...(m.nome !== undefined ? { name: m.nome } : {}), ...(m.uso !== undefined ? { use: m.uso } : {}), ...(m.ativa !== undefined ? { active: m.ativa } : {}),
      ...(regraMudou ? { rule: m.regra, counted_at: null, people_count: null, allowed_count: null } : {}),
    })
    .eq("tenant_id", tenantId).eq("id", publicoId);
  if (error) throw falha(LISTAS, error);
}

const CHAVE_ESTRANGEIRA = "23503";

/** `usada`: a lista já foi a uma plataforma, ou o banco não deixa. `ligada`: ligada, e nunca mandada. */
export async function apagarPublico(tenantId: string, publicoId: string): Promise<"apagada" | "usada" | "ligada"> {
  const db = getSupabaseAdmin();
  const { data, error } = await db.from(ENVIOS).select("enabled, external_id").eq("tenant_id", tenantId).eq("audience_id", publicoId).limit(PAGINA);
  if (error) throw falha(ENVIOS, error);
  const envios = (data ?? []) as { enabled: boolean; external_id: string | null }[];
  if (envios.some((e) => e.external_id !== null)) return "usada";
  if (envios.some((e) => e.enabled)) return "ligada";
  if (envios.length > 0) {
    // Os mesmos filtros de novo: a rodada pode ter criado a lista lá fora no meio.
    const { error: erro } = await db.from(ENVIOS).delete().eq("tenant_id", tenantId).eq("audience_id", publicoId).eq("enabled", false).is("external_id", null);
    if (erro) throw falha(ENVIOS, erro);
  }
  const { error: erro } = await db.from(LISTAS).delete().eq("tenant_id", tenantId).eq("id", publicoId).is("preset", null);
  if (erro?.code === CHAVE_ESTRANGEIRA) return "usada";
  if (erro) throw falha(LISTAS, erro);
  return "apagada";
}

/** Só o número. `person_id` e uma linha: nenhum telefone chega aqui. */
export async function contarPessoas(tenantId: string, regraDaLista: Regra): Promise<number> {
  const { count, error } = await getSupabaseAdmin()
    .rpc("audience_people", { p_tenant: tenantId, p_regra: regraDaLista }, { count: "exact" })
    .select("person_id")
    .limit(1);
  if (error?.code === "57014") throw new ConsultaDemorada("audience_people");
  if (error) throw falha("audience_people", error);
  return count ?? 0;
}

// --- A rodada -----------------------------------------------------------------------------------

/** As lojas com lista numa plataforma ou saída por fazer, mesmo com a Jornada desligada. */
export const lojasComSaida = async (): Promise<string[]> => (await chamar<string[] | null>("audience_stores", {})) ?? [];

/** Vai em ordem de membro; menos que `limite` = acabou. Traz telefone (só a chave): não sai do servidor. */
export const pagina = (tenantId: string, publicoId: string, plataforma: Plataforma | null, depois: string | null, limite: number): Promise<LinhaDaPagina[]> =>
  chamar("audience_page", { p_tenant: tenantId, p_audience: publicoId, p_platform: plataforma, p_depois: depois, p_limite: limite });

/** Grava antes do envio quem entra e quem sai. Devolve quem pode ser mandado agora. */
export const aplicar = (
  tenantId: string, publicoId: string, plataforma: Plataforma, lista: string, entram: readonly { m: string; h: readonly string[] }[], saem: readonly string[],
): Promise<string[]> =>
  chamar("audience_apply", { p_tenant: tenantId, p_audience: publicoId, p_platform: plataforma, p_lista: lista, p_entram: entram, p_saem: saem });

export const marcarMandados = (tenantId: string, publicoId: string, plataforma: Plataforma, membros: readonly string[], pedido: string): Promise<number> =>
  chamar("audience_sent", { p_tenant: tenantId, p_audience: publicoId, p_platform: plataforma, p_members: membros, p_pedido: pedido });

export type Saida = { id: string; publicoId: string; hashes: string[]; /** Cifrado, só de quem foi esquecida (`publicos/contato-selado.ts`). */ contato: string | null };

/** As que podem ir agora: sem pedido no ar e sem uma entrada por confirmar antes. `menos`: listas que já falharam nesta rodada. */
export async function saidasAbertas(tenantId: string, plataforma: Plataforma, agora: Date, menos: readonly string[]): Promise<Saida[]> {
  const q = getSupabaseAdmin()
    .from(SAIDAS)
    .select("id, audience_id, hashes, contact_sealed")
    .eq("tenant_id", tenantId)
    .eq("platform", plataforma)
    .is("done_at", null)
    .is("request_id", null)
    .is("wait_request", null)
    .or(`attempts.lt.${TENTATIVAS_SEGUIDAS},sent_at.lt.${new Date(agora.getTime() - DIA_MS).toISOString()}`);
  const { data, error } = await (menos.length > 0 ? q.not("audience_id", "in", `(${menos.join(",")})`) : q).order("asked_at").order("id").limit(PAGINA);
  if (error) throw falha(SAIDAS, error);
  return ((data ?? []) as { id: string; audience_id: string; hashes: string[]; contact_sealed?: string | null }[]).map((l) => ({ id: l.id, publicoId: l.audience_id, hashes: l.hashes, contato: l.contact_sealed ?? null }));
}
export const PAGINA_DAS_SAIDAS = PAGINA;

/** Há pedido por conferir ou gente por tirar? */
export async function temPendencia(tenantId: string, plataforma: Plataforma): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from(SAIDAS).select("id").eq("tenant_id", tenantId).eq("platform", plataforma).is("done_at", null).limit(1);
  if (error) throw falha(SAIDAS, error);
  return (data ?? []).length > 0 || (await pedidosNoAr(tenantId, plataforma)).length > 0;
}

export const marcarSaidas = (tenantId: string, ids: readonly string[], pedido: string): Promise<number> =>
  chamar("audience_removals_sent", { p_tenant: tenantId, p_ids: ids, p_pedido: pedido });

/** O pedido foi, ou ia, e a rodada morreu antes de gravar o id dele. */
export const INDO = "indo";
export type PedidoNoAr = { publicoId: string; pedido: string; entrada: boolean; em: Date };
export async function pedidosNoAr(tenantId: string, plataforma: Plataforma): Promise<PedidoNoAr[]> {
  const linhas = await chamar<{ audience_id: string; request_id: string; entrada: boolean; sent_at: string }[] | null>("audience_requests", { p_tenant: tenantId, p_platform: plataforma });
  return (linhas ?? []).map((l) => ({ publicoId: l.audience_id, pedido: l.request_id, entrada: l.entrada, em: new Date(l.sent_at) }));
}

export const resolverPedido = (tenantId: string, plataforma: Plataforma, p: { pedido: string; entrada: boolean }, r: { valeu: boolean; recusados: readonly number[]; motivo: string | null }): Promise<void> =>
  chamar("audience_settle", { p_tenant: tenantId, p_platform: plataforma, p_pedido: p.pedido, p_entrada: p.entrada, p_valeu: r.valeu, p_recusados: r.recusados, p_erro: r.motivo });

export const recomecar = (tenantId: string, publicoId: string, plataforma: Plataforma, motivo: "conta_trocada" | "lista_apagada"): Promise<void> =>
  chamar("audience_reset", { p_tenant: tenantId, p_audience: publicoId, p_platform: plataforma, p_motivo: motivo });

export const limparSaidas = (tenantId: string): Promise<number> => chamar("audience_clean", { p_tenant: tenantId, p_limite: 5000 });

/** O contato selado que espera há mais de 7 dias some; a saída continua, só com o hash. */
export const vencerContatos = (tenantId: string): Promise<number> => chamar("audience_seal_expire", { p_tenant: tenantId });

/** `{ "ph:<hash>": phone_key }`, entre os telefones que a loja ainda tem. Não sai do servidor. */
export const telefonesDosHashes = async (tenantId: string, hashes: readonly string[]): Promise<Record<string, string>> =>
  hashes.length === 0 ? {} : ((await chamar<Record<string, string> | null>("audience_phones", { p_tenant: tenantId, p_hashes: hashes })) ?? {});

/** Os telefones de quem vai ser esquecida e tem saída por fazer na Meta; vazio = nada a selar. */
export const contatoParaSair = async (tenantId: string, pessoaId: string): Promise<string[]> =>
  (await chamar<string[] | null>("audience_contact", { p_tenant: tenantId, p_pessoa: pessoaId })) ?? [];
/** Tira a pessoa dos públicos da Meta com o contato selado na fila. Antes de `journey_forget`. */
export const sairComContato = (tenantId: string, pessoaId: string, telefones: readonly string[], selado: string): Promise<number> =>
  chamar("audience_leave", { p_tenant: tenantId, p_pessoa: pessoaId, p_fones: telefones, p_selado: selado });

export async function gravarContagem(tenantId: string, publicoId: string, achadas: number, liberadas: number, em: Date): Promise<void> {
  const { error } = await getSupabaseAdmin().from(LISTAS)
    .update({ people_count: achadas, allowed_count: liberadas, counted_at: em.toISOString(), updated_at: em.toISOString() }).eq("tenant_id", tenantId).eq("id", publicoId);
  if (error) throw falha(LISTAS, error);
}

export type MudancaDoEnvio = Partial<Pick<Envio, "lista" | "conta" | "situacao" | "uso" | "casados" | "erro">> & { passadoEm?: Date | null; ultimoEnvio?: Date };
export async function gravarEnvio(tenantId: string, publicoId: string, plataforma: Plataforma, m: MudancaDoEnvio): Promise<void> {
  const { error } = await getSupabaseAdmin().from(ENVIOS)
    .update({
      updated_at: new Date().toISOString(),
      ...(m.lista !== undefined ? { external_id: m.lista } : {}), ...(m.conta !== undefined ? { account_ref: m.conta } : {}), ...(m.situacao !== undefined ? { status: m.situacao } : {}),
      ...(m.uso !== undefined ? { usage: m.uso } : {}), ...(m.casados !== undefined ? { matched_pct: m.casados } : {}), ...(m.erro !== undefined ? { last_error: m.erro } : {}),
      ...(m.passadoEm !== undefined ? { synced_at: m.passadoEm?.toISOString() ?? null } : {}), ...(m.ultimoEnvio ? { last_ok_at: m.ultimoEnvio.toISOString() } : {}),
    })
    .eq("tenant_id", tenantId).eq("audience_id", publicoId).eq("platform", plataforma);
  if (error) throw falha(ENVIOS, error);
}

// --- O sino -------------------------------------------------------------------------------------

const NOME_DA_PLATAFORMA: Record<Plataforma, string> = { meta: "Meta", google: "Google" };
/** Apagada direto na plataforma: na primeira vez ela nasce de novo; na segunda, a loja quis assim, e ela é desligada. */
export async function listaApagadaLa(tenantId: string, publicoId: string, plataforma: Plataforma, agora: Date): Promise<void> {
  const db = getSupabaseAdmin();
  const envio = () => db.from(ENVIOS);
  const { data, error } = await envio().select("recreated_at, enabled").eq("tenant_id", tenantId).eq("audience_id", publicoId).eq("platform", plataforma).limit(1);
  if (error) throw falha(ENVIOS, error);
  const e = (data as { recreated_at: string | null; enabled: boolean }[] | null)?.[0];
  // Desligada, não nasce outra.
  if (!e?.enabled) return;
  const deNovo = e.recreated_at !== null;
  const { error: erro } = await envio()
    .update({ updated_at: agora.toISOString(), ...(deNovo ? { enabled: false, status: "erro", last_error: `${plataforma} apagada de novo` } : { recreated_at: agora.toISOString() }) })
    .eq("tenant_id", tenantId).eq("audience_id", publicoId).eq("platform", plataforma);
  if (erro) throw falha(ENVIOS, erro);
  const { data: lista, error: semNome } = await db.from(LISTAS).select("name").eq("tenant_id", tenantId).eq("id", publicoId).limit(1);
  if (semNome) throw falha(LISTAS, semNome);
  const nome = (lista as { name: string }[] | null)?.[0]?.name ?? "";
  const onde = NOME_DA_PLATAFORMA[plataforma];
  const { error: semAviso } = await db.from("notifications").insert({
    tenant_id: tenantId, type: "warning", title: `Um público foi apagado na ${onde}`,
    body: deNovo
      ? `"${nome}" foi apagado de novo, e o desligamos. Para voltar, ligue em Públicos.`
      : `"${nome}" foi apagado, e vamos criar outro com as mesmas pessoas. Campanha que usava o antigo precisa ser ligada ao novo.`,
    href: `/painel/resultados/publicos?publico=${publicoId}#publicos-${plataforma}`,
  });
  if (semAviso) throw falha("notifications", semAviso);
}

const AVISO: Record<Plataforma, { title: string; body: string; href: string }> = {
  meta: {
    title: "A Meta precisa ser conectada de novo",
    body: "Os públicos da loja pararam de ser atualizados. Conecte de novo em Públicos e confira a conta de anúncios: o que falta sai sozinho.",
    href: "/painel/resultados/publicos#publicos-meta",
  },
  google: {
    title: "O Google precisa ser conectado de novo",
    body: "Os públicos da loja pararam de ser atualizados. Conecte o Google Ads e escolha a conta em Chat do site: o que falta sai sozinho.",
    href: "/painel/chat-do-site#publicos-google",
  },
};

/** Aberto, não se repete. */
export async function avisarConexao(tenantId: string, plataforma: Plataforma): Promise<void> {
  const aviso = AVISO[plataforma];
  const db = getSupabaseAdmin();
  const { data, error } = await db.from("notifications").select("id").eq("tenant_id", tenantId).eq("href", aviso.href).limit(1);
  if (error) throw falha("notifications", error);
  if ((data ?? []).length > 0) return;
  const { error: erro } = await db.from("notifications").insert({ tenant_id: tenantId, type: "warning", ...aviso });
  if (erro) throw falha("notifications", erro);
}
export async function apagarAvisoDaConexao(tenantId: string, plataforma: Plataforma): Promise<void> {
  const { error } = await getSupabaseAdmin().from("notifications").delete().eq("tenant_id", tenantId).eq("href", AVISO[plataforma].href);
  if (error) throw falha("notifications", error);
}

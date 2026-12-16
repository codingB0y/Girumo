// apps/web/src/lib/chat/conversas.ts
import type { ChatFlow } from "@/lib/chat/tipos";
import { dayBR, dayBRAgo, dayBROf, diaMesBR, horaBR } from "@/lib/date-br";
import {
  cadastroCreditado,
  JANELA_VENDA_MS,
  type CadastroDaChave,
  type LeadLido,
  type PedidoLido,
} from "@/lib/integracoes/situacao-do-cadastro";
import { classificarOrigem, type TipoDeOrigem } from "@/lib/origem/classificar";
import { chaveDoTelefone, telefoneMascarado } from "@/lib/pages/phone";
import { meiaNoiteBR } from "@/lib/painel/atividade";
import { dinheiro } from "@/lib/resultados/anuncios-tela";
import { SEM_ANUNCIO, SEM_CAMPANHA, SEM_CONJUNTO } from "@/lib/resultados/pessoas-do-anuncio";

/**
 * Regras puras da aba Conversas do Chat do site (PR 10). Sem `server-only`: a tela importa daqui os tipos e
 * os formatos. Nome e número só saem de sessão `qualificado`, e só por `linhaDaConversa` e `detalheDaConversa`
 * (Review Focus 3 do índice): o banco já recusa `fields` e `capture_id` fora desse estado (PR 1), e aqui a
 * regra é escrita de novo para a tela não depender disso.
 */

/** Sessão `aberta` sem mudança há mais disto: "largou no meio". Antes disso está em andamento. */
export const LARGOU_APOS_MS = 30 * 60_000;
export const POR_PAGINA = 50;
/** Com o filtro "Pedido no Bling", lotes de `POR_PAGINA` lidos para montar uma página. */
export const LOTES_POR_PAGINA = 4;
export const CORPO_DAS_CONVERSAS_MAX = 4096;

export const PERIODOS_DAS_CONVERSAS = ["hoje", "7d", "30d", "90d"] as const;
export type PeriodoDasConversas = (typeof PERIODOS_DAS_CONVERSAS)[number];
export const ROTULO_DO_PERIODO: Record<PeriodoDasConversas, string> = {
  hoje: "Hoje",
  "7d": "Últimos 7 dias",
  "30d": "Últimos 30 dias",
  "90d": "Últimos 90 dias",
};
const DIAS_DO_PERIODO: Record<PeriodoDasConversas, number> = { hoje: 1, "7d": 7, "30d": 30, "90d": 90 };

export const SEM_ANUNCIO_NO_CHAT = "Sem anúncio";
export const AVISO_SEM_CONTATO =
  "Em “Desqualificados” e “Largaram no meio” não há nome nem número: só as respostas e a origem, para você ver qual anúncio traz gente fora do perfil.";
export const TEXTO_DA_LINHA_DO_TEMPO = {
  comecou: "Começou a conversa",
  qualificada: "Terminou qualificada",
  desqualificada: "Terminou desqualificada",
  largou: "Parou de responder",
  pixel: "Lead no pixel do site",
  capi: "Lead pelo servidor",
  whatsapp: "Abriu o WhatsApp da vendedora",
} as const;

export type SituacaoDaConversa = "qualificado" | "desqualificado" | "largou" | "andamento";
/** Os três contadores, que também são o filtro de situação da lista. */
export type SituacaoDoFiltro = Exclude<SituacaoDaConversa, "andamento">;
export const SITUACOES_DO_FILTRO: readonly SituacaoDoFiltro[] = ["qualificado", "desqualificado", "largou"];
export type FiltroDePedido = "todos" | "com" | "sem";
const PEDIDOS: readonly FiltroDePedido[] = ["todos", "com", "sem"];

/** UTMs como estão na sessão (`utm_campaign` › `utm_term` › `utm_content`, a ordem do funil). */
export type AnuncioDaVisita = { campanha: string | null; conjunto: string | null; anuncio: string | null };
/** Última linha lida: a próxima página começa depois dela (ordem `created_at desc, id desc`). */
export type CursorDasConversas = { em: string; id: string };

export type FiltroDasConversas = {
  periodo: PeriodoDasConversas;
  situacao: SituacaoDoFiltro;
  /** Só vale com `situacao = "qualificado"`. */
  etiqueta: string | null;
  /** `null` = todos; `{ null, null, null }` = sem anúncio. */
  anuncio: AnuncioDaVisita | null;
  /** Só vale com `situacao = "qualificado"`. */
  pedido: FiltroDePedido;
  cursor: CursorDasConversas | null;
};

export const FILTRO_PADRAO: FiltroDasConversas = {
  periodo: "7d",
  situacao: "qualificado",
  etiqueta: null,
  anuncio: null,
  pedido: "todos",
  cursor: null,
};

/** Linha de `chat_sessions` como a store lê (nomes do banco). */
export type SessaoLida = {
  id: string;
  flow_version: number;
  status: "aberta" | "qualificado" | "desqualificado";
  answers: Record<string, string> | null;
  filled: string[] | null;
  label: string | null;
  reason: string | null;
  fields: { nome?: string; textos?: Record<string, string>; email?: true } | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  entry_url: string | null;
  page_url: string | null;
  referrer: string | null;
  fbclid: string | null;
  gclid: string | null;
  fbc: string | null;
  capture_id: string | null;
  created_at: string;
  updated_at: string;
  ended_at: string | null;
  pixel_fired_at: string | null;
  lead_capi_at: string | null;
  whatsapp_clicked_at: string | null;
  /** Quando o Google Ads aceitou a conversão enviada pelo servidor. */
  gads_sent_at: string | null;
};

/** O cadastro da conversa qualificada (`site_captures` pelo `capture_id`). */
export type CadastroDaConversa = { id: string; whatsapp: string; phone_key: string | null; created_at: string };

/** Pedidos do Bling creditados ao cadastro (a regra de `cadastroCreditado`, 90 dias, chave de telefone). */
export type PedidoDoLead = { valor: number; pedidos: number; primeiroEm: string; cadastroEm: string };
export type HistoricoDosLeads = { daChave: CadastroDaChave[]; leads: LeadLido[]; pedidos: PedidoLido[] };

/** O que a store devolve por conversa. `cadastro` e `pedido` só existem na qualificada. */
export type ConversaLida = { sessao: SessaoLida; cadastro: CadastroDaConversa | null; pedido: PedidoDoLead | null };

export type TextoDoPedido = { valor: string; quando: string };

/** Uma linha da tabela. `lead` só na qualificada: nome curto e telefone mascarado. */
export type LinhaDaConversa = {
  id: string;
  quando: string;
  situacao: SituacaoDaConversa;
  lead: { nome: string; telefone: string } | null;
  etiqueta: string | null;
  motivo: string | null;
  /** "Google (pago)", "Instagram (orgânico)", "Direto"… */
  origem: string;
  /** `null` quando a sessão não tem campanha, conjunto nem anúncio. */
  anuncio: { titulo: string; detalhe: string | null } | null;
  /** `null` na qualificada = "ainda não"; nas outras não aparece. */
  pedido: TextoDoPedido | null;
};

export type RespostaDaConversa = { rotulo: string; valor: string };
export type EventoDaConversa = { em: string; texto: string };

/** O painel de detalhe. `lead` e `email` só na qualificada. */
export type DetalheDaConversa = {
  id: string;
  situacao: SituacaoDaConversa;
  comecouEm: string;
  lead: { nome: string | null; whatsapp: string | null; mascarado: string; chamar: string | null } | null;
  etiqueta: string | null;
  motivo: string | null;
  /** "deu" / "pulou" quando o roteiro pede e-mail; o texto do e-mail não existe no banco. */
  email: "deu" | "pulou" | null;
  respostas: RespostaDaConversa[];
  origem: {
    campanha: string | null;
    conjunto: string | null;
    anuncio: string | null;
    pagina: string | null;
    rotulo: string;
    tipo: TipoDeOrigem;
    site: string | null;
    cliqueDoMeta: boolean;
    cliqueDoGoogle: boolean;
    /** Quando a conversão foi enviada ao Google Ads (`gads_sent_at`); `null` = não enviada. */
    conversaoGoogleEm: string | null;
  };
  linhaDoTempo: EventoDaConversa[];
  pedido: TextoDoPedido | null;
};

export type ContadoresDasConversas = { qualificados: number; desqualificados: number; largaram: number };
export type OpcoesDasConversas = { etiquetas: string[]; anuncios: AnuncioDaVisita[] };

/** Corpo de `POST /api/chat-do-site/[id]/conversas`. Contadores e opções só vêm na primeira página. */
export type RespostaDasConversas = {
  contadores: ContadoresDasConversas | null;
  opcoes: OpcoesDasConversas | null;
  linhas: LinhaDaConversa[];
  cursor: CursorDasConversas | null;
  atualizadoEm: string;
};
export type RespostaDoDetalheDaConversa = { conversa: DetalheDaConversa };

const DIA_MS = 86_400_000;
const DIAS_DA_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const CHAVES_DO_FILTRO = new Set(["periodo", "situacao", "etiqueta", "anuncio", "pedido", "cursor"]);
const ETIQUETA_MAX = 24;
const UTM_MAX = 500;

const limpo = (v: string | null | undefined): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Início do período (meia-noite de Brasília), contando hoje: "7d" = hoje e os 6 dias antes. */
export function desdeDoPeriodo(p: PeriodoDasConversas, agora: Date): string {
  return meiaNoiteBR(dayBRAgo(DIAS_DO_PERIODO[p] - 1, agora)).toISOString();
}

/** `updated_at` antes disto, com a sessão `aberta`, é "largou". */
export function limiteDeLargou(agora: Date): string {
  return new Date(agora.getTime() - LARGOU_APOS_MS).toISOString();
}

export function situacaoDaSessao(s: Pick<SessaoLida, "status" | "updated_at">, agora: Date): SituacaoDaConversa {
  if (s.status !== "aberta") return s.status;
  return Date.parse(s.updated_at) < agora.getTime() - LARGOU_APOS_MS ? "largou" : "andamento";
}

export function anuncioDaSessao(s: Pick<SessaoLida, "utm_campaign" | "utm_term" | "utm_content">): AnuncioDaVisita {
  return { campanha: s.utm_campaign, conjunto: s.utm_term, anuncio: s.utm_content };
}

/** "Campanha › Conjunto" e o anúncio embaixo, com os nomes da aba Anúncios para o que falta. */
export function rotuloDoAnuncio(a: AnuncioDaVisita): { titulo: string; detalhe: string | null } {
  const campanha = limpo(a.campanha);
  const conjunto = limpo(a.conjunto);
  const anuncio = limpo(a.anuncio);
  if (!campanha && !conjunto && !anuncio) return { titulo: SEM_ANUNCIO_NO_CHAT, detalhe: null };
  return { titulo: `${campanha ?? SEM_CAMPANHA} › ${conjunto ?? SEM_CONJUNTO}`, detalhe: anuncio ?? SEM_ANUNCIO };
}

const temAnuncio = (s: Pick<SessaoLida, "utm_campaign" | "utm_term" | "utm_content">) =>
  Boolean(limpo(s.utm_campaign) || limpo(s.utm_term) || limpo(s.utm_content));

/** "Ana Exemplo" → "Ana E."; um nome só fica como está. */
export function nomeCurto(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "";
  if (partes.length === 1) return partes[0];
  const inicial = Array.from(partes[partes.length - 1])[0].toLocaleUpperCase("pt-BR");
  return `${partes[0]} ${inicial}.`;
}

/**
 * Pedidos creditados a este cadastro: a mesma conta de `situacao-do-cadastro.ts` (o pedido vai para o último
 * cadastro da chave nos 90 dias antes dele; telefone do pedido ou, sem ele, o do lead). `null` = nenhum.
 */
export function pedidoDoCadastro(c: CadastroDaChave, h: HistoricoDosLeads): PedidoDoLead | null {
  const chave = c.phone_key;
  if (!chave) return null;
  const telefoneDoLead = new Map(h.leads.map((l) => [l.id, l.phone]));
  const disputa = h.daChave.some((d) => d.id === c.id) ? h.daChave : [...h.daChave, c];
  let valor = 0;
  let pedidos = 0;
  let primeiroEm: string | null = null;
  for (const p of h.pedidos) {
    const telefone = p.phone?.trim() || (p.lead_id ? telefoneDoLead.get(p.lead_id) : null);
    if (chaveDoTelefone(telefone) !== chave) continue;
    if (cadastroCreditado(chave, p.created_at, JANELA_VENDA_MS, disputa) !== c.id) continue;
    valor += Number(p.value) || 0;
    pedidos++;
    if (primeiroEm === null || Date.parse(p.created_at) < Date.parse(primeiroEm)) primeiroEm = p.created_at;
  }
  return primeiroEm === null ? null : { valor, pedidos, primeiroEm, cadastroEm: c.created_at };
}

/** Dias de calendário de Brasília entre o cadastro e o pedido. */
export function diasAtePedido(cadastroEm: string, pedidoEm: string): number {
  const de = dayBROf(cadastroEm);
  const ate = dayBROf(pedidoEm);
  if (!de || !ate) return 0;
  return Math.max(0, Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / DIA_MS));
}

/** "R$ 2.310" e "pedido no dia seguinte" / "pedido 3 dias depois" / "2 pedidos, o primeiro no mesmo dia". */
export function textoDoPedido(p: PedidoDoLead | null): TextoDoPedido | null {
  if (!p) return null;
  const dias = diasAtePedido(p.cadastroEm, p.primeiroEm);
  const quando = dias === 0 ? "no mesmo dia" : dias === 1 ? "no dia seguinte" : `${dias} dias depois`;
  return { valor: dinheiro(p.valor), quando: p.pedidos > 1 ? `${p.pedidos} pedidos, o primeiro ${quando}` : `pedido ${quando}` };
}

/** "hoje 14:02", "ontem 09:10", "qua 16:20" (até 6 dias), "03/12 16:20". */
export function quandoDaConversa(iso: string, agora: Date): string {
  const dia = dayBROf(iso);
  if (!dia) return "—";
  const hora = horaBR(iso);
  const hoje = dayBR(agora);
  if (dia === hoje) return `hoje ${hora}`;
  if (dia === dayBRAgo(1, agora)) return `ontem ${hora}`;
  const dias = Math.round((Date.parse(`${hoje}T12:00:00Z`) - Date.parse(`${dia}T12:00:00Z`)) / DIA_MS);
  if (dias > 1 && dias < 7) return `${DIAS_DA_SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()]} ${hora}`;
  return `${diaMesBR(iso)} ${hora}`;
}

/** Hora do evento na linha do tempo: só a hora no dia em que a conversa começou, senão dia e hora. */
export function horaDoEvento(iso: string, comecouEm: string): string {
  return dayBROf(iso) === dayBROf(comecouEm) ? horaBR(iso) : `${diaMesBR(iso)} ${horaBR(iso)}`;
}

export function linhaDaConversa(c: ConversaLida, agora: Date): LinhaDaConversa {
  const s = c.sessao;
  const qualificado = s.status === "qualificado";
  const nome = qualificado ? limpo(s.fields?.nome) : null;
  return {
    id: s.id,
    quando: s.created_at,
    situacao: situacaoDaSessao(s, agora),
    lead: qualificado ? { nome: nome ? nomeCurto(nome) : "Sem nome", telefone: telefoneMascarado(c.cadastro?.whatsapp) } : null,
    etiqueta: qualificado ? limpo(s.label) : null,
    motivo: s.status === "desqualificado" ? limpo(s.reason) : null,
    origem: origemDaSessao(s).rotulo,
    anuncio: temAnuncio(s) ? rotuloDoAnuncio(anuncioDaSessao(s)) : null,
    pedido: qualificado ? textoDoPedido(c.pedido) : null,
  };
}

/**
 * Respostas pelo `label` de cada pergunta e o texto da opção, na ordem do roteiro DA VERSÃO da sessão. Texto
 * livre só na qualificada. Resposta a nó que o roteiro não tem mais sai com os ids, para não sumir.
 */
export function respostasDaSessao(s: SessaoLida, roteiro: ChatFlow | null): RespostaDaConversa[] {
  const escolhas = s.answers ?? {};
  const qualificado = s.status === "qualificado";
  const vistos = new Set<string>();
  const respostas: RespostaDaConversa[] = [];
  for (const no of roteiro?.nodes ?? []) {
    if (no.type === "pergunta" && typeof escolhas[no.id] === "string") {
      const opcao = no.options.find((o) => o.id === escolhas[no.id]);
      respostas.push({ rotulo: limpo(no.label) ?? no.text, valor: opcao ? opcao.text : escolhas[no.id] });
      vistos.add(no.id);
    } else if (no.type === "campo" && no.field === "texto" && qualificado) {
      const valor = limpo(s.fields?.textos?.[no.id]);
      if (valor) respostas.push({ rotulo: limpo(no.label) ?? no.text, valor });
    }
  }
  for (const [id, opcao] of Object.entries(escolhas)) {
    if (!vistos.has(id)) respostas.push({ rotulo: id, valor: String(opcao) });
  }
  return respostas;
}

/** Na qualificada com campo de e-mail no roteiro: deu ou pulou. Fora disso, `null` (a linha não aparece). */
export function emailDaSessao(s: SessaoLida, roteiro: ChatFlow | null): "deu" | "pulou" | null {
  if (s.status !== "qualificado") return null;
  if (!(roteiro?.nodes ?? []).some((n) => n.type === "campo" && n.field === "email")) return null;
  return s.fields?.email === true ? "deu" : "pulou";
}

/** A origem única da sessão (ver `lib/origem/classificar.ts`). */
export function origemDaSessao(
  s: Pick<SessaoLida, "utm_source" | "utm_medium" | "fbclid" | "gclid" | "referrer" | "entry_url" | "page_url">,
) {
  return classificarOrigem({
    fonte: s.utm_source,
    meio: s.utm_medium,
    fbclid: Boolean(limpo(s.fbclid)),
    gclid: Boolean(limpo(s.gclid)),
    referrer: s.referrer,
    pagina: s.entry_url ?? s.page_url,
  });
}

/** Só o caminho da página de entrada: a query pode ter dado da pessoa. */
export function caminhoDaPagina(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).pathname || "/";
  } catch {
    return null;
  }
}

/** `https://wa.me/<dígitos>` para "Chamar no WhatsApp". */
export function linkParaChamar(whatsapp: string | null | undefined): string | null {
  const digitos = (whatsapp ?? "").replace(/\D/g, "");
  return digitos.length >= 10 && digitos.length <= 15 ? `https://wa.me/${digitos}` : null;
}

export function linhaDoTempo(s: SessaoLida, agora: Date): EventoDaConversa[] {
  const t = TEXTO_DA_LINHA_DO_TEMPO;
  const eventos: EventoDaConversa[] = [{ em: s.created_at, texto: t.comecou }];
  if (s.status === "qualificado") eventos.push({ em: s.ended_at ?? s.updated_at, texto: t.qualificada });
  if (s.status === "desqualificado") {
    const motivo = limpo(s.reason);
    eventos.push({ em: s.ended_at ?? s.updated_at, texto: motivo ? `${t.desqualificada}: ${motivo}` : t.desqualificada });
  }
  if (situacaoDaSessao(s, agora) === "largou") eventos.push({ em: s.updated_at, texto: t.largou });
  if (s.pixel_fired_at) eventos.push({ em: s.pixel_fired_at, texto: t.pixel });
  if (s.lead_capi_at) eventos.push({ em: s.lead_capi_at, texto: t.capi });
  if (s.whatsapp_clicked_at) eventos.push({ em: s.whatsapp_clicked_at, texto: t.whatsapp });
  // `sort` é estável: no mesmo instante vale a ordem acima (terminou antes do Lead).
  return eventos.sort((a, b) => Date.parse(a.em) - Date.parse(b.em));
}

export function detalheDaConversa(c: ConversaLida, roteiro: ChatFlow | null, agora: Date): DetalheDaConversa {
  const s = c.sessao;
  const qualificado = s.status === "qualificado";
  const whatsapp = qualificado ? (c.cadastro?.whatsapp ?? null) : null;
  const origem = origemDaSessao(s);
  return {
    id: s.id,
    situacao: situacaoDaSessao(s, agora),
    comecouEm: s.created_at,
    lead: qualificado
      ? { nome: limpo(s.fields?.nome), whatsapp, mascarado: telefoneMascarado(whatsapp), chamar: linkParaChamar(whatsapp) }
      : null,
    etiqueta: qualificado ? limpo(s.label) : null,
    motivo: s.status === "desqualificado" ? limpo(s.reason) : null,
    email: emailDaSessao(s, roteiro),
    respostas: respostasDaSessao(s, roteiro),
    origem: {
      campanha: limpo(s.utm_campaign),
      conjunto: limpo(s.utm_term),
      anuncio: limpo(s.utm_content),
      pagina: caminhoDaPagina(s.entry_url ?? s.page_url),
      rotulo: origem.rotulo,
      tipo: origem.tipo,
      site: origem.site,
      cliqueDoMeta: Boolean(limpo(s.fbclid) || limpo(s.fbc)),
      cliqueDoGoogle: Boolean(limpo(s.gclid)),
      conversaoGoogleEm: s.gads_sent_at ?? null,
    },
    linhaDoTempo: linhaDoTempo(s, agora),
    pedido: qualificado ? textoDoPedido(c.pedido) : null,
  };
}

function textoOuNulo(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null) return null;
  return typeof v === "string" && v.length >= 1 && v.length <= max ? v : undefined;
}

function lerAnuncio(v: unknown): AnuncioDaVisita | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const chaves = Object.keys(o);
  if (chaves.length !== 3 || !["campanha", "conjunto", "anuncio"].every((k) => k in o)) return undefined;
  const campanha = textoOuNulo(o.campanha, UTM_MAX);
  const conjunto = textoOuNulo(o.conjunto, UTM_MAX);
  const anuncio = textoOuNulo(o.anuncio, UTM_MAX);
  if (campanha === undefined || conjunto === undefined || anuncio === undefined) return undefined;
  return { campanha, conjunto, anuncio };
}

function lerCursor(v: unknown): CursorDasConversas | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).length !== 2 || typeof o.em !== "string" || typeof o.id !== "string") return undefined;
  return INSTANTE.test(o.em) && UUID.test(o.id) ? { em: o.em, id: o.id } : undefined;
}

/** Corpo do `POST` das conversas e da planilha. Chave a mais ou valor fora do formato → `null` (400). */
export function lerFiltroDasConversas(bruto: unknown): FiltroDasConversas | null {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  const o = bruto as Record<string, unknown>;
  if (Object.keys(o).some((k) => !CHAVES_DO_FILTRO.has(k))) return null;
  const periodo = o.periodo ?? FILTRO_PADRAO.periodo;
  const situacao = o.situacao ?? FILTRO_PADRAO.situacao;
  const pedido = o.pedido ?? FILTRO_PADRAO.pedido;
  if (!(PERIODOS_DAS_CONVERSAS as readonly unknown[]).includes(periodo)) return null;
  if (!(SITUACOES_DO_FILTRO as readonly unknown[]).includes(situacao)) return null;
  if (!(PEDIDOS as readonly unknown[]).includes(pedido)) return null;
  const etiqueta = textoOuNulo(o.etiqueta, ETIQUETA_MAX);
  const anuncio = lerAnuncio(o.anuncio);
  const cursor = lerCursor(o.cursor);
  if (etiqueta === undefined || anuncio === undefined || cursor === undefined) return null;
  return {
    periodo: periodo as PeriodoDasConversas,
    situacao: situacao as SituacaoDoFiltro,
    etiqueta,
    anuncio,
    pedido: pedido as FiltroDePedido,
    cursor,
  };
}

/** Lê o corpo até `max` bytes; passou disso, cancela a leitura e devolve `null`. */
async function textoAteBytes(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await leitor.cancel().catch(() => undefined);
      return null;
    }
    partes.push(value);
  }
  return Buffer.concat(partes).toString("utf8");
}

/** Lê o corpo do `POST` (até `CORPO_DAS_CONVERSAS_MAX` bytes, sem ler o resto). Vazio = filtro padrão; o resto, `null` (400). */
export async function lerCorpoDasConversas(req: Request): Promise<FiltroDasConversas | null> {
  const declarado = Number(req.headers.get("content-length") ?? "0");
  if (!Number.isFinite(declarado) || declarado > CORPO_DAS_CONVERSAS_MAX) return null;
  const bruto = await textoAteBytes(req, CORPO_DAS_CONVERSAS_MAX).catch(() => null);
  if (bruto === null) return null;
  if (bruto.trim() === "") return FILTRO_PADRAO;
  try {
    return lerFiltroDasConversas(JSON.parse(bruto));
  } catch {
    return null;
  }
}

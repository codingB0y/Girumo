import "server-only";

import { opcoesDePixel, type CampanhaComMetadata } from "@/lib/bling/eventos-meta";
import { sendCapiEvent, type CapiEvent, type CapiPayload, type CapiUserData } from "@/lib/campaigns/meta-capi";
import { hashesDoCliente } from "@/lib/meta/dados-do-cliente";
import { getCampaignGroupById } from "@/lib/stores/campaign-groups";
import { marcarEvento } from "@/lib/stores/chat-sessions";

/**
 * Lead do chat do site pela API de Conversões (índice, "API pública"): sai só do `concluir` que criou o
 * cadastro, com o `event_id` da sessão, o mesmo que o carregador manda no `fbq` do site. É por ele que o
 * Meta junta navegador e servidor num Lead só.
 *
 * Pixel e token são os da campanha que o chat aponta (`chat_flows.campaign_id`), lidos como o Bling lê
 * (`opcoesDePixel`). Telefone e e-mail vão em hash (`hashesDoCliente`: com e sem o nono dígito). IP e
 * user-agent são os do pedido, usados aqui e nunca gravados.
 */

export type LeadDoChat = {
  tenantId: string;
  sessaoId: string;
  campaignId: string | null;
  eventId: string;
  quando: Date;
  /** E.164, já validado. */
  whatsapp: string;
  /** Minúsculo, já validado. Só em memória: o banco guarda o hash. */
  email: string | null;
  fbc: string | null;
  fbp: string | null;
  /** Página do site da loja onde a conversa aconteceu. */
  pagina: string | null;
  ip: string | null;
  userAgent: string;
  etiqueta: string | null;
};

export type ResultadoDoLead = "enviado" | "sem_pixel" | "falhou";

const DEPS = {
  campanha: async (tenantId: string, id: string): Promise<CampanhaComMetadata | null> => {
    const c = await getCampaignGroupById(tenantId, id);
    return c ? { id: c.id, name: c.name, metadata: c.metadata } : null;
  },
  enviar: sendCapiEvent,
  marcar: marcarEvento,
};
export type DepsDoLead = typeof DEPS;

/** Puro: o evento como o Meta recebe. */
export function eventoLeadDoChat(l: LeadDoChat): CapiEvent {
  const { em, ph } = hashesDoCliente(
    {
      nome: null,
      pessoaFisica: false,
      emails: l.email ? [l.email] : [],
      telefones: [l.whatsapp],
      nascimento: null,
      sexo: null,
      cidade: null,
      uf: null,
      cep: null,
      pais: null,
    },
    null,
  );
  const user_data: CapiUserData = {};
  if (l.ip) user_data.client_ip_address = l.ip;
  if (l.userAgent) user_data.client_user_agent = l.userAgent;
  if (l.fbc) user_data.fbc = l.fbc;
  if (l.fbp) user_data.fbp = l.fbp;
  if (ph) user_data.ph = ph;
  if (em) user_data.em = em;

  const evento: CapiEvent = {
    event_name: "Lead",
    event_time: Math.floor(l.quando.getTime() / 1000), // a Meta quer SEGUNDOS
    event_id: l.eventId,
    action_source: "website",
    user_data,
    custom_data: l.etiqueta ? { content_name: l.etiqueta } : {},
  };
  if (l.pagina) evento.event_source_url = l.pagina;
  return evento;
}

/**
 * Envia e NUNCA lança: roda no `after()` do `concluir`, depois da resposta. O log leva a loja e o erro
 * do Meta, nunca o telefone. Só carimba `lead_capi_at` quando o Meta aceitou.
 */
export async function enviarLeadDoChat(l: LeadDoChat, deps: DepsDoLead = DEPS): Promise<ResultadoDoLead> {
  try {
    if (!l.campaignId) return "sem_pixel";
    const campanha = await deps.campanha(l.tenantId, l.campaignId);
    // Campanha sem pixel ou sem token não entra em `opcoesDePixel`.
    const pixel = campanha ? opcoesDePixel([campanha])[0] : undefined;
    if (!pixel) return "sem_pixel";

    const payload: CapiPayload = { data: [eventoLeadDoChat(l)] };
    if (pixel.testCode) payload.test_event_code = pixel.testCode;
    const r = await deps.enviar({ pixelId: pixel.pixelId, token: pixel.token, payload });
    if (!r.ok) {
      console.warn(`[chat/capi] ${l.tenantId}: Lead recusado: ${r.error ?? "sem detalhe"}`);
      return "falhou";
    }
  } catch (e) {
    console.warn(`[chat/capi] ${l.tenantId}: Lead não saiu: ${e instanceof Error ? e.message : String(e)}`);
    return "falhou";
  }
  try {
    await deps.marcar(l.tenantId, l.sessaoId, "capi");
  } catch (e) {
    // O Meta já recebeu: a falha é só do carimbo.
    console.warn(`[chat/capi] ${l.tenantId}: Lead enviado, carimbo não gravado: ${e instanceof Error ? e.message : String(e)}`);
  }
  return "enviado";
}

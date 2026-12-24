import type { CapiEvent, CapiUserData } from "@/lib/campaigns/meta-capi";
import type { LeadDoChat } from "@/lib/chat/lead-meta";
import { hashesDoCliente } from "@/lib/meta/dados-do-cliente";

/** O que o evento usa do Lead: a loja, a sessão e a campanha só importam a quem envia. */
export type DadosDoLead = Omit<LeadDoChat, "tenantId" | "sessaoId" | "campaignId">;

/** Puro: o evento como o Meta recebe. */
export function eventoLeadDoChat(l: DadosDoLead): CapiEvent {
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

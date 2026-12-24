import { eventoInitiateCheckout, eventoPurchase, type EntradaEvento } from "@/lib/bling/eventos-meta";
import { buildCapiPayload, temSinalDeCasamento, type CapiEvent, type CapiUserData } from "@/lib/campaigns/meta-capi";
import { eventoLeadDoChat } from "@/lib/chat/evento-lead";
import type { HashesMeta } from "@/lib/meta/dados-do-cliente";

/**
 * O corpo de cada evento da fila para a Meta. Puro. O do chat e o do Bling saem dos mesmos construtores dos emissores de
 * hoje; `meta.test.ts` compara campo a campo.
 */

/** O que só existe no pedido de quem agiu: vive na memória da primeira tentativa e nunca é gravado. */
export type DaHora = {
  ip: string | null;
  userAgent: string;
  /** A página do formulário, como o navegador a tinha: a do cadastro pode ser a da entrada, de outra página. */
  pagina?: string;
};

export type CadastroParaMeta = {
  porta: "chat" | "pagina";
  whatsapp: string;
  emailHash: string | null;
  pagina: string | null;
  etiqueta: string | null;
  fbclid: string | null;
  /** A campanha do chat ou do link: é dela o nome, o evento, o código de acesso e o de teste, como sempre foi. */
  campanhaId: string | null;
};
export type DadosParaMeta = {
  chave: string;
  em: Date;
  hashes: HashesMeta;
  fbc: string | null;
  fbp: string | null;
  cadastro: CadastroParaMeta | null;
  /** `bling` = o pedido do Bling; sem ele, a venda é só da Yampi ou lançada à mão. */
  venda: { bling: number | null; numero: string | null; valor: number; origem: EntradaEvento["origem"]; faixa: EntradaEvento["faixa"] } | null;
  campanha: { nome: string; evento: string };
  daHora: DaHora | null;
};

/** Só o que identifica: nome, cidade e o resto só vão com o contato do Bling, como hoje. */
function daPessoa(d: DadosParaMeta): CapiUserData {
  const { em, ph, external_id } = d.hashes;
  return {
    ...(em?.length ? { em } : {}), ...(ph?.length ? { ph } : {}), ...(external_id ? { external_id } : {}),
    ...(d.fbc ? { fbc: d.fbc } : {}), ...(d.fbp ? { fbp: d.fbp } : {}),
  };
}

function doCadastro(d: DadosParaMeta, c: CadastroParaMeta): CapiEvent {
  const ip = d.daHora?.ip ?? null;
  const userAgent = d.daHora?.userAgent ?? "";
  if (c.porta === "chat") {
    const evento = eventoLeadDoChat({
      eventId: d.chave, quando: d.em, whatsapp: c.whatsapp, email: null, fbc: d.fbc, fbp: d.fbp, pagina: c.pagina, ip, userAgent, etiqueta: c.etiqueta,
    });
    // O e-mail do cadastro já mora em hash, o mesmo que o emissor de hoje calcula na hora.
    if (c.emailHash) evento.user_data.em = [c.emailHash];
    return evento;
  }
  const pagina = d.daHora?.pagina ?? c.pagina;
  const [evento] = buildCapiPayload({
    eventName: d.campanha.evento, eventId: d.chave, eventTimeMs: d.em.getTime(), sourceUrl: pagina ?? "", clientIp: ip, userAgent,
    fbclid: c.fbclid, fbp: d.fbp, campaignName: d.campanha.nome, groupId: null,
  }).data;
  if (!pagina) delete evento.event_source_url;
  if (d.fbc) evento.user_data.fbc = d.fbc;
  // Numa tentativa seguinte já não há IP: é o telefone que diz quem é.
  return { ...evento, user_data: { ...evento.user_data, ...(d.hashes.ph?.length ? { ph: d.hashes.ph } : {}), ...(c.emailHash ? { em: [c.emailHash] } : {}) } };
}

export type EventoDaFila = "contato" | "contato_bom" | "pedido" | "venda";

/** `null` = falta o que o evento conta (o cadastro ou a venda), ou nada diz quem é a pessoa. */
export function corpoDaMeta(evento: EventoDaFila, d: DadosParaMeta): CapiEvent | null {
  const corpo = montar(evento, d);
  return corpo && temSinalDeCasamento(corpo.user_data) ? corpo : null;
}

function montar(evento: EventoDaFila, d: DadosParaMeta): CapiEvent | null {
  if (evento === "contato") return d.cadastro && doCadastro(d, d.cadastro);
  const event_time = Math.floor(d.em.getTime() / 1000);
  if (evento === "contato_bom") {
    // "website" exigiria o navegador da pessoa, que a fila não guarda.
    return { event_name: "ContatoBom", event_time, event_id: d.chave, action_source: "other", user_data: daPessoa(d), custom_data: {} };
  }
  const v = d.venda;
  if (!v) return null;
  if (v.bling !== null) {
    const entrada: EntradaEvento = {
      pedidoBlingId: v.bling, numero: v.numero, total: v.valor, quando: d.em, hashes: d.hashes, fbc: d.fbc, fbp: d.fbp, origem: v.origem, faixa: v.faixa,
    };
    // A chave é a da fila: a venda que saiu pela Yampi e depois ganhou o Bling continua com a dela.
    return { ...(evento === "pedido" ? eventoInitiateCheckout : eventoPurchase)(entrada), event_id: d.chave };
  }
  return {
    event_name: evento === "pedido" ? "InitiateCheckout" : "Purchase", event_time, event_id: d.chave, action_source: "other", user_data: daPessoa(d),
    custom_data: {
      value: Math.round(v.valor * 100) / 100, currency: "BRL", ...(v.numero ? { order_id: v.numero } : {}),
      ...(evento === "venda" ? { origem: v.origem, faixa: v.faixa } : {}),
    },
  };
}

/**
 * O que fazer com a recusa. `credencial`: o código de acesso não vale mais, e nada desta loja sai até ela trocar. `espera`:
 * a Meta está fora do ar ou pediu calma. `recusa`: o problema é do que foi mandado.
 */
export type Falha = "credencial" | "espera" | "recusa";
export function lerFalhaDaMeta(e: { code?: number; error_subcode?: number } | undefined): { tipo: Falha; codigo: string } {
  const code = e?.code;
  if (typeof code !== "number") return { tipo: "espera", codigo: "meta sem resposta" };
  const codigo = `meta ${code}${typeof e?.error_subcode === "number" ? `/${e.error_subcode}` : ""}`;
  if (code === 190 || code === 102 || code === 10 || (code >= 200 && code <= 299) || (code === 100 && e?.error_subcode === 33)) return { tipo: "credencial", codigo };
  if ([1, 2, 4, 17, 32, 341, 368, 613].includes(code) || code >= 80_000) return { tipo: "espera", codigo };
  return { tipo: "recusa", codigo };
}

import "server-only";

import { opcoesDePixel } from "@/lib/bling/eventos-meta";
import { enviarConversaoDoChat, type ConversaoDoChat, type ResultadoDaConversao } from "@/lib/chat/lead-google";
import { enviarLeadDoChat, type LeadDoChat, type ResultadoDoLead } from "@/lib/chat/lead-meta";
import { getCampaignGroupById } from "@/lib/stores/campaign-groups";

import { destinoDoGoogle, lerDestinoDoGoogle } from "./config";
import { caminhoSeguro, insistir, mandarPelaFila, motivoSemDado, obedeceAoAviso, podeMandar, type Caminho } from "./troca";

/**
 * O Lead (Meta) e a conversão (Google) do chat do site: pela fila na loja que trocou, pelo emissor de sempre nas outras. Roda
 * no `after()` do `concluir` e nunca lança.
 */

const DEPS = {
  caminho: (tenantId: string): Promise<Caminho> => caminhoSeguro(tenantId),
  pode: podeMandar,
  pausa: (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms)),
  pelaFila: mandarPelaFila,
  campanha: async (tenantId: string, id: string) => {
    const c = await getCampaignGroupById(tenantId, id);
    return c ? { id: c.id, name: c.name, metadata: c.metadata } : null;
  },
  leadDeAntes: enviarLeadDoChat,
  conversaoDeAntes: enviarConversaoDoChat,
};
export type DepsDoContatoDoChat = typeof DEPS;

export type CadastroDoChat = {
  /** `null` = apagado antes da resposta. */
  cadastroId: string | null;
  whatsapp: string;
  /** Resolve quando a Jornada ligou o navegador à pessoa: é nele que está a resposta ao aviso. `false` = não ligou. Nunca rejeita. */
  identificada: Promise<boolean>;
  /** O navegador disse "só medir" neste pedido. */
  soMedir: boolean;
  /** O "pode" no cookie deste pedido: só a conversa aberta numa página da Girumo o traz. */
  podeNaVersao: number | null;
};

/** O que segura a espera: a tarefa da Jornada que nunca volta não prende o Lead. */
const ESPERA_MS = 10_000;
function ate(promessa: Promise<boolean>): Promise<boolean> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const teto = new Promise<boolean>((ok) => {
    relogio = setTimeout(() => ok(false), ESPERA_MS);
  });
  return Promise.race([promessa, teto]).finally(() => clearTimeout(relogio));
}

/** A etiqueta manda a resposta ao aviso em até 5 s: quem tocou em "Pode" e terminou em seguida ainda não a tem no banco. */
const ESPERA_DA_RESPOSTA_MS = 7_000;

/** `null` = não pode sair. */
async function caminhoDoContato(plataforma: "meta" | "google", l: { tenantId: string; quando: Date }, c: CadastroDoChat, deps: DepsDoContatoDoChat): Promise<Caminho | null> {
  const caminho = await deps.caminho(l.tenantId);
  const obedece = obedeceAoAviso(caminho);
  const ligada = obedece && (await ate(c.identificada));
  // A recusa deste navegador só chega à regra pela pessoa: sem ela ligada, um "pode" antigo valeria no lugar.
  if (obedece && c.soMedir && !ligada) return null;
  if (caminho.conversoes) return caminho;
  try {
    const quem = { evento: "contato" as const, plataforma, em: l.quando, telefone: c.whatsapp, cadastroId: c.cadastroId, podeNaVersao: c.soMedir ? null : c.podeNaVersao };
    const perguntar = () => insistir(() => deps.pode(l.tenantId, caminho, quem));
    if (await perguntar()) return caminho;
    // Sem a pessoa ligada ao navegador, a resposta dele não chega a ela, e esperar não muda nada.
    if (!ligada || c.soMedir) return null;
    await deps.pausa(ESPERA_DA_RESPOSTA_MS);
    return (await perguntar()) ? caminho : null;
  } catch (e) {
    console.warn(`[jornada/conversoes] loja ${l.tenantId}: permissão do contato não lida: ${motivoSemDado(e)}`);
    // Sem aviso, não saber não muda o que sempre saiu.
    return obedece ? null : caminho;
  }
}

const falhou = (tenantId: string, e: unknown): void => console.warn(`[jornada/conversoes] loja ${tenantId}: contato do chat não saiu: ${motivoSemDado(e)}`);

export async function leadDoChat(l: LeadDoChat, c: CadastroDoChat, deps: DepsDoContatoDoChat = DEPS): Promise<ResultadoDoLead | "sem_permissao" | "na_fila"> {
  try {
    const caminho = await caminhoDoContato("meta", l, c, deps);
    if (!caminho) return "sem_permissao";
    const { conversoes } = caminho;
    if (!conversoes) return await deps.leadDeAntes(l);
    // Chat sem campanha, ou campanha sem código de acesso: como sempre, não há Lead. O pixel de outra não serve.
    const { campaignId } = l;
    const campanha = campaignId && c.cadastroId ? await insistir(() => deps.campanha(l.tenantId, campaignId)) : null;
    const pixel = campanha ? opcoesDePixel([campanha])[0] : undefined;
    if (!pixel) return "sem_pixel";
    await deps.pelaFila(
      l.tenantId, conversoes, [{ evento: "contato", plataforma: "meta", chave: l.eventId, em: l.quando, destino: pixel.pixelId, cadastroId: c.cadastroId }],
      { ip: l.ip, userAgent: l.userAgent },
    );
    return "na_fila";
  } catch (e) {
    falhou(l.tenantId, e);
    return "falhou";
  }
}

export async function conversaoDoChat(l: ConversaoDoChat, c: CadastroDoChat, deps: DepsDoContatoDoChat = DEPS): Promise<ResultadoDaConversao | "sem_permissao" | "na_fila"> {
  try {
    const caminho = await caminhoDoContato("google", l, c, deps);
    if (!caminho) return "sem_permissao";
    const { conversoes } = caminho;
    if (!conversoes) return await deps.conversaoDeAntes(l);
    const destino = l.conta && l.conversao ? destinoDoGoogle(l.conta, l.conversao) : null;
    if (!lerDestinoDoGoogle(destino) || !c.cadastroId) return "sem_conta";
    if (!l.gclid?.trim()) return "sem_clique";
    await deps.pelaFila(
      l.tenantId, conversoes, [{ evento: "contato", plataforma: "google", chave: l.eventId, em: l.quando, destino, cadastroId: c.cadastroId }], { ip: null, userAgent: "" },
    );
    return "na_fila";
  } catch (e) {
    falhou(l.tenantId, e);
    return "falhou";
  }
}

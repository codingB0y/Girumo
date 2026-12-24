import "server-only";

import type { CampanhaComMetadata } from "@/lib/bling/eventos-meta";
import { sendCapiEvent, type CapiEvent } from "@/lib/campaigns/meta-capi";
import { tokenDaLoja } from "@/lib/google-ads/token";
import { depsComToken, enviarCorpo } from "@/lib/google/data-manager";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { listCampaignGroups } from "@/lib/stores/campaign-groups";

import { conferirConversoes } from "./conferir";
import type { Conversoes } from "./config";
import { pixelDaLoja } from "./enviar";
import { corpoDoLote, eventoDoGoogle, idsDoLote } from "./google";
import { lerFalhaDaMeta } from "./meta";
import { CODIGO_DE_TESTE, type PedidoDeTeste, type RespostaDeUmTeste, type ResultadoDoTeste } from "./painel";

/**
 * Testar a escolha antes de ligar, com dado inventado. Nada conta: o Google vai sempre em `validateOnly`, e a Meta só com
 * um código de teste, que leva o evento para "Eventos de teste". Sem o código, ela não é chamada.
 */

const EMAIL_INVENTADO = "teste@example.com";

export const DEPS_DO_TESTE = {
  agora: (): Date => new Date(),
  conferir: (tenantId: string, c: Conversoes) => conferirConversoes(tenantId, c),
  campanhas: async (tenantId: string): Promise<CampanhaComMetadata[]> =>
    (await listCampaignGroups(tenantId)).map(({ id, name, metadata }) => ({ id, name, metadata })),
  token: (tenantId: string) => tokenDaLoja(tenantId),
  meta: sendCapiEvent,
  google: (corpo: object, ids: readonly string[], token: string) => enviarCorpo(corpo, ids, depsComToken(token)),
};
export type DepsDoTeste = typeof DEPS_DO_TESTE;

async function testarGoogle(tenantId: string, c: Conversoes, deps: DepsDoTeste): Promise<RespostaDeUmTeste> {
  const g = c.google;
  const acoes = g ? [{ id: g.contato_bom, valor: null }, { id: g.venda, valor: 1 }].filter((a): a is { id: string; valor: number | null } => a.id !== null) : [];
  if (!g || acoes.length === 0) return { ok: true, frase: "Nada a testar no Google." };
  const t = await deps.token(tenantId);
  if (!t.ok) return { ok: false, frase: "O Google Ads não está conectado. Conecte em Integrações e tente de novo." };
  const agora = deps.agora();
  for (const acao of acoes) {
    const evento = eventoDoGoogle({
      chave: `girumo-teste-${agora.getTime()}`, em: agora, clique: null, telefones: [], emails: [sha256Hex(EMAIL_INVENTADO)], valor: acao.valor, consentiu: false,
    });
    if (!evento) continue;
    const alvo = { conta: g.account_id, conversao: acao.id, loginConta: t.conexao.loginCustomerId };
    const r = await deps.google(corpoDoLote(alvo, [evento], true), idsDoLote(alvo, [evento]), t.token);
    if (!r.ok) {
      return { ok: false, frase: r.status === 0 ? "O Google não respondeu. Tente de novo em alguns minutos." : `O Google recusou o teste (${r.razao ?? `HTTP ${r.status}`}).` };
    }
  }
  return { ok: true, frase: "O Google aceitou o teste. Nada foi contado." };
}

async function testarMeta(tenantId: string, c: Conversoes, codigoDigitado: string | undefined, deps: DepsDoTeste): Promise<RespostaDeUmTeste> {
  const pixel = pixelDaLoja(await deps.campanhas(tenantId), c, null);
  if (!pixel) return { ok: false, frase: "A loja não tem pixel com código de acesso: a Meta não recebe nada." };
  const codigo = codigoDigitado ?? pixel.testCode;
  // Sem código de teste o evento contaria de verdade.
  if (!codigo || !CODIGO_DE_TESTE.test(codigo)) return { ok: false, frase: "Cole o código TEST… do Gerenciador de Eventos." };
  const agora = deps.agora();
  const evento: CapiEvent = {
    event_name: "ContatoBom", event_time: Math.floor(agora.getTime() / 1000), event_id: `girumo-teste-${agora.getTime()}`, action_source: "other",
    user_data: { em: [sha256Hex(EMAIL_INVENTADO)] }, custom_data: {},
  };
  const r = await deps.meta({ pixelId: pixel.pixelId, token: pixel.token, payload: { data: [evento], test_event_code: codigo }, timeoutMs: 10_000 });
  if (r.ok) return { ok: true, frase: "A Meta recebeu o teste. Confira em Eventos de teste." };
  return { ok: false, frase: r.raw ? `A Meta recusou o teste (${lerFalhaDaMeta(r.raw).codigo}).` : "A Meta não respondeu. Tente de novo em alguns minutos." };
}

/** `recusa`: a escolha não é da loja, e nada saiu. */
export async function testarConversoes(tenantId: string, p: PedidoDeTeste, deps: DepsDoTeste = DEPS_DO_TESTE): Promise<ResultadoDoTeste | { recusa: string }> {
  const recusa = await deps.conferir(tenantId, p.conversoes);
  if (recusa) return { recusa };
  const [meta, google] = await Promise.all([testarMeta(tenantId, p.conversoes, p.codigoDeTeste, deps), testarGoogle(tenantId, p.conversoes, deps)]);
  return { meta, google };
}

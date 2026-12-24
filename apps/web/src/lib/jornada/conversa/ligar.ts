import "server-only";

/**
 * De quem é a mensagem que chegou, e de onde ela veio. Roda depois da resposta ao provedor, com a mensagem já contada:
 * falhar aqui não perde a conversa, e o aviso repetido liga o que faltou. As regras de dono moram em `journey_talk_link`,
 * numa transação; aqui só se descobre o que cada código é.
 */
import { CANAL_DA_PLATAFORMA } from "@/lib/jornada/anuncio-codigo";
import { telefoneDePessoa } from "@/lib/jornada/vendas/bling";
import { anuncioDaMeta, anunciosDosCodigos } from "@/lib/stores/jornada-anuncios-codigos";
import { visitantePeloCodigo } from "@/lib/stores/jornada-visitas";
import { ligarMensagem, type AnuncioDaConversa, type ComoLigou } from "@/lib/stores/jornada-whatsapp";

import type { AvisoDeConversa } from "./tipos";

/** Banco engasgado ou duas ligações da mesma pessoa que se travaram: repetir dá no mesmo. */
const ESPERAS_MS = [500, 2_000];
const VISITANTES_POR_MENSAGEM = 4;
const NENHUM = new Set<string>();
/** Só número do Brasil: a chave (DDD + 8 finais) de um de fora seria a de outra pessoa. Quem é de fora fica com a do WhatsApp. */
const chaveDaCliente = (telefone: string | null) => (telefone && /^\+55\d{10,11}$/.test(telefone) ? telefoneDePessoa(telefone, NENHUM) : null);

export const DEPS_DE_LIGAR = {
  anuncios: anunciosDosCodigos,
  nomes: anuncioDaMeta,
  visitante: visitantePeloCodigo,
  ligar: ligarMensagem,
  esperar: (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)),
};
export type DepsDeLigar = typeof DEPS_DE_LIGAR;

/**
 * O código de anúncio vem antes do de visita, e nunca é procurado como visitante: ele é público, e o da visita sai da chave
 * que o navegador manda, então uma visita forjada com o mesmo código levaria a venda.
 */
async function acharOrigem(a: AvisoDeConversa, deps: DepsDeLigar) {
  const anuncios = await deps.anuncios(a.tenantId, a.codigos);
  const codigo = a.codigos.map((c) => anuncios.get(c)).find((c) => c !== undefined);
  const adId = a.anuncio?.adId ?? null;
  let anuncio: AnuncioDaConversa | null = null;
  if (codigo) {
    // O mesmo anúncio dito das duas formas é um só: o código traz os nomes, e o número da Meta completa o que faltar.
    anuncio = {
      canal: CANAL_DA_PLATAFORMA[codigo.platform], campanha: codigo.campaign, conjunto: codigo.adset, anuncio: codigo.ad,
      anuncioId: codigo.ad_id ?? (codigo.platform === "meta" ? adId : null),
    };
  } else if (adId) {
    const nomes = await deps.nomes(a.tenantId, adId);
    anuncio = { canal: CANAL_DA_PLATAFORMA.meta, campanha: null, conjunto: null, anuncio: null, ...nomes, anuncioId: adId };
  }
  // Os que vêm entre parênteses são os primeiros da lista. O teto é para mensagem cheia de códigos, que custaria dezenas de consultas.
  for (const c of a.codigos.filter((x) => !anuncios.has(x)).slice(0, VISITANTES_POR_MENSAGEM)) {
    const visitante = await deps.visitante(a.tenantId, c, a.em);
    if (visitante) return { anuncio, visitante: { visitante: visitante.visitante, visita: visitante.visita } };
  }
  return { anuncio, visitante: null };
}

export async function ligarConversa(a: AvisoDeConversa, deps: DepsDeLigar = DEPS_DE_LIGAR): Promise<ComoLigou | null> {
  // Código em mensagem da loja não prova nada.
  if (a.direcao !== "chegou") return null;
  for (let volta = 0; ; volta += 1) {
    try {
      const { anuncio, visitante } = await acharOrigem(a, deps);
      return await deps.ligar(a.tenantId, {
        contato: a.contato, em: a.em, telefone: chaveDaCliente(a.telefone), anuncio, clique: a.anuncio?.clique ?? null, visitante,
      });
    } catch (e) {
      if (volta >= ESPERAS_MS.length) throw e;
      await deps.esperar(ESPERAS_MS[volta]);
    }
  }
}

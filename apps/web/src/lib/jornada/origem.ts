import "server-only";

import { situacoesOuPadrao } from "@/lib/bling/classificar";
import { CANAL_DA_PLATAFORMA } from "@/lib/jornada/anuncio-codigo";
import { CANAL_JA_ERA_CLIENTE, pedidoFeitoAte } from "@/lib/jornada/credito";
import { postadoEmGrupo } from "@/lib/jornada/entrada";
import { aparelhosDivididos, navegadorEsquecido } from "@/lib/jornada/quem-montar";
import { abrirLote, DEPS_DO_BLING, gravarPedidoDoBling, telefoneDePessoa } from "@/lib/jornada/vendas/bling";
import { semContato } from "@/lib/jornada/sem-contato";
import { gravarManual, type DepsDasVendas } from "@/lib/jornada/vendas/manuais";
import { deOndeVeio } from "@/lib/painel/origem-da-venda";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { codigoDoAnuncio } from "@/lib/stores/jornada-anuncios-codigos";
import * as origem from "@/lib/stores/jornada-origem";
import type { EstadoDaOrigem, PedidoDaVenda, VisitaDoVisitante } from "@/lib/stores/jornada-origem";
import { provasNosNavegadores } from "@/lib/stores/jornada-quem";
import { pedidosDoBlingPorId } from "@/lib/stores/jornada-pedidos";
import { creditarVendas, vendasSemLinha } from "@/lib/stores/jornada-vendas";
import { visitantePeloCodigo } from "@/lib/stores/jornada-visitas";
import { getJourneyEnabled } from "@/lib/stores/tenant-settings";
import type { AnuncioDoCodigo, CodigoAchado, OrigemDeclarada, RastroDaVenda, VisitaDoCodigo } from "@/lib/vendas/tipos";

/**
 * A origem de uma venda marcada por quem vende: o código que veio na conversa ou o que a cliente contou. Quem confere
 * a permissão (loja ligada, autora, prazo) é a rota.
 */

const BUSCAS_POR_PESSOA = 20;
const BUSCAS_POR_LOJA = 60;
const ITENS_DA_PREVIA = 10;
const ACOES = new Set(["produto", "video", "sacola", "frete", "checkout", "whatsapp", "chat", "form", "grupo"]);

export type DepsDaOrigem = {
  vendas: DepsDasVendas;
  visitante: typeof visitantePeloCodigo;
  anuncio: typeof codigoDoAnuncio;
  pessoaDoVisitante: typeof origem.pessoaDoVisitante;
  visitas: typeof origem.visitasDoVisitante;
  provas: typeof provasNosNavegadores;
  linha: typeof origem.linhaDaVenda;
  blingDoPedido: typeof origem.blingDoPedido;
  marcar: typeof origem.marcarOrigem;
  creditar: typeof creditarVendas;
};

export const DEPS_DA_ORIGEM: DepsDaOrigem = {
  vendas: { ...DEPS_DO_BLING, semLinha: vendasSemLinha, pedidosPorId: pedidosDoBlingPorId },
  visitante: visitantePeloCodigo,
  anuncio: codigoDoAnuncio,
  pessoaDoVisitante: origem.pessoaDoVisitante,
  visitas: origem.visitasDoVisitante,
  provas: provasNosNavegadores,
  linha: origem.linhaDaVenda,
  blingDoPedido: origem.blingDoPedido,
  marcar: origem.marcarOrigem,
  creditar: creditarVendas,
};

/** A loja tem a Jornada? Sem cache: desligar vale na hora. Leitura que falha vale como desligada: a tela de vendas segue como antes. */
export async function comJornada(tenantId: string): Promise<boolean> {
  try {
    return await getJourneyEnabled(tenantId);
  } catch (e) {
    console.error("[vendas] liberação da Jornada ilegível:", e instanceof Error ? e.message : "falha");
    return false;
  }
}

/** O código é curto: sem teto, dá para varrer. Quem estourou o próprio balde não gasta o da loja. */
export async function buscasDemais(tenantId: string, userId: string): Promise<boolean> {
  return (
    (await checkRateLimit(`jornada-codigo:pessoa:${userId}`, BUSCAS_POR_PESSOA, 60_000, { maxSeFalhar: 5 })) ||
    (await checkRateLimit(`jornada-codigo:loja:${tenantId}`, BUSCAS_POR_LOJA, 60_000, { maxSeFalhar: 15 }))
  );
}

/** A linha da venda na Jornada, criada se o cron ainda não passou. `null` = a cliente pediu para ser esquecida. */
export async function garantirLinha(
  tenantId: string,
  pedido: PedidoDaVenda,
  deps: DepsDaOrigem = DEPS_DA_ORIGEM,
): Promise<{ id: string; personId: string | null } | null> {
  const pronta = (l: Awaited<ReturnType<DepsDaOrigem["linha"]>>) =>
    l && (l.forgotten_at ? null : { id: l.id, personId: l.person_id });
  let linha = await deps.linha(tenantId, pedido.id);
  if (linha) return pronta(linha);

  const { vendas } = deps;
  const blingId = await deps.blingDoPedido(tenantId, pedido.id);
  // A linha esquecida pode só ter o id do Bling: conferir antes de gravar qualquer coisa.
  const apagadas = await vendas.esquecimentos(tenantId);
  if (apagadas.orders.has(pedido.id) || (blingId !== null && apagadas.pedidos.has(blingId))) return null;
  const comum = {
    agora: new Date(),
    situacoes: situacoesOuPadrao((await vendas.conexao(tenantId))?.situations ?? []),
    telefonesDaLoja: new Set(await vendas.telefonesDaLoja(tenantId)),
  };
  if (blingId !== null) {
    const doBling = await vendas.pedidosPorId(tenantId, [blingId]);
    if (doBling.length > 0) {
      await gravarPedidoDoBling(vendas, tenantId, doBling[0], await abrirLote(vendas, tenantId, doBling, comum));
      linha = await deps.linha(tenantId, pedido.id);
      if (linha) return pronta(linha);
    }
  }
  await gravarManual(vendas, tenantId, {
    orderId: pedido.id, blingOrderId: blingId, telefone: pedido.phone, leadId: pedido.lead_id,
    valor: Number(pedido.value), em: new Date(pedido.created_at), origem: pedido.source,
  }, comum.telefonesDaLoja);
  linha = await deps.linha(tenantId, pedido.id);
  if (!linha) throw new Error("jornada: a venda não ganhou linha");
  return pronta(linha);
}

/** O crédito na hora é só para a tela: se falhar, a venda ficou na fila e o cron calcula. */
async function creditarJa(deps: DepsDaOrigem, tenantId: string, saleId: string): Promise<void> {
  try {
    await deps.creditar(tenantId, [saleId]);
  } catch (e) {
    console.error("[vendas] crédito adiado:", e instanceof Error ? e.message : "falha");
  }
}

/**
 * O código de um anúncio ou o de uma visita que começou até a hora do pedido. O anúncio vem antes: o código da visita
 * sai da chave que o navegador manda, e o do anúncio é público, então quem o copiasse tomaria a venda. A visita só
 * identifica navegador que ainda não é de ninguém.
 */
export async function ligarCodigo(
  tenantId: string,
  userId: string,
  pedido: PedidoDaVenda,
  codigo: string,
  deps: DepsDaOrigem = DEPS_DA_ORIGEM,
): Promise<"ligado" | "nao_achei" | "depois_da_venda" | "outra_pessoa" | "esquecida"> {
  if (await deps.anuncio(tenantId, codigo)) return ligarAnuncio(tenantId, userId, pedido, codigo, deps);
  const em = new Date(pedido.created_at);
  // Só a Yampi diz quando a venda foi paga. Enquanto a linha dela não se junta com a deste pedido, vale só a hora dele.
  const pagaEm = (await deps.linha(tenantId, pedido.id))?.paid_at;
  const achado = await deps.visitante(tenantId, codigo, pedidoFeitoAte(em, pagaEm ? new Date(pagaEm) : null));
  // A prévia busca até agora: um código que ela mostrou não pode "não existir" só porque a visita é posterior.
  if (!achado) return (await deps.visitante(tenantId, codigo, new Date())) ? "depois_da_venda" : "nao_achei";
  const linha = await garantirLinha(tenantId, pedido, deps);
  if (!linha) return "esquecida";
  // Visita de um cadastro e venda de outro: o crédito a ignoraria, então não se diz "ligada".
  if (achado.pessoaId && linha.personId && achado.pessoaId !== linha.personId) return "outra_pessoa";

  let pessoaId: string | null = null;
  const anonimo = achado.pessoaId === null && (await deps.pessoaDoVisitante(tenantId, achado.visitanteId)) === null;
  // Do Bling sem pessoa, quem diz quem é são o contato e o cron: ele pode ter pedido para ser esquecido.
  const chave =
    anonimo && (pedido.source !== "bling" || linha.personId)
      ? telefoneDePessoa(pedido.phone, new Set(await deps.vendas.telefonesDaLoja(tenantId)))
      : null;
  if (chave) {
    pessoaId = await deps.vendas.identificar(tenantId, {
      visitante: achado.visitante, visita: achado.visita, chaves: [{ tipo: "telefone", valor: chave }],
      via: "codigo", leadId: pedido.lead_id, quando: em,
    });
  }
  await deps.vendas.gravarVenda(tenantId, {
    fonte: { orderId: pedido.id },
    visitante: { id: achado.visitanteId, via: "codigo" },
    pessoaId: linha.personId ? undefined : pessoaId,
  });
  // Quem liga à mão corrige: a visita toma o lugar do código de anúncio que a venda tinha.
  await deps.marcar(tenantId, linha.id, userId, undefined, true);
  await creditarJa(deps, tenantId, linha.id);
  return "ligado";
}

/** O código fixo do anúncio: vai para a venda, e o navegador que ela já tinha fica. */
async function ligarAnuncio(
  tenantId: string,
  userId: string,
  pedido: PedidoDaVenda,
  codigo: string,
  deps: DepsDaOrigem,
): Promise<"ligado" | "esquecida"> {
  const linha = await garantirLinha(tenantId, pedido, deps);
  if (!linha) return "esquecida";
  await deps.vendas.gravarVenda(tenantId, { fonte: { orderId: pedido.id }, codigoDeAnuncio: codigo });
  await deps.marcar(tenantId, linha.id, userId);
  await creditarJa(deps, tenantId, linha.id);
  return "ligado";
}

export async function declararOrigem(
  tenantId: string,
  userId: string,
  pedido: PedidoDaVenda,
  declarada: OrigemDeclarada,
  deps: DepsDaOrigem = DEPS_DA_ORIGEM,
): Promise<"marcada" | "esquecida"> {
  const linha = await garantirLinha(tenantId, pedido, deps);
  if (!linha) return "esquecida";
  await deps.marcar(tenantId, linha.id, userId, declarada);
  await creditarJa(deps, tenantId, linha.id);
  return "marcada";
}

/** A visita como a tela de quem vende a vê: texto de fora limpo, ações conhecidas. */
export function daVisita(v: VisitaDoVisitante): VisitaDoCodigo {
  return {
    quando: v.started_at,
    pagina: semContato(v.landing_host === null ? null : v.landing_host + (v.landing_path ?? "/")),
    tipo: v.kind ?? "direto",
    canal: v.kind === null ? "Direto" : semContato(v.channel ?? "Direto"),
    anuncio: semContato(v.ad),
    produtos: (v.products ?? []).slice(0, ITENS_DA_PREVIA).map(semContato),
    acoes: (v.did ?? []).filter((acao) => ACOES.has(acao)),
    deGrupo: v.kind === "grupo" && postadoEmGrupo(v.utm_source, v.utm_medium),
  };
}

/** O anúncio de um código fixo, como a tela de quem vende o vê: texto de fora limpo. */
export async function anuncioDaPrevia(tenantId: string, codigo: string, deps: DepsDaOrigem = DEPS_DA_ORIGEM): Promise<AnuncioDoCodigo | null> {
  const a = await deps.anuncio(tenantId, codigo);
  if (!a) return null;
  return { canal: CANAL_DA_PLATAFORMA[a.platform], campanha: semContato(a.campaign) ?? "", nome: semContato(a.ad) };
}

/** A prévia antes de ligar: de onde veio e o que fez, sem dizer quem é. */
export async function verCodigo(tenantId: string, codigo: string, deps: DepsDaOrigem = DEPS_DA_ORIGEM): Promise<CodigoAchado | null> {
  const anuncio = await anuncioDaPrevia(tenantId, codigo, deps);
  if (anuncio) return { anuncio };
  const achado = await deps.visitante(tenantId, codigo, new Date());
  // Quem pediu para ser esquecida não volta pela prévia, como no "Quem é?".
  if (!achado || navegadorEsquecido(achado.visitante)) return null;
  const doNavegador = await deps.pessoaDoVisitante(tenantId, achado.visitanteId);
  // A regra da tela Clientes: em aparelho de mais de uma pessoa, só o que não é de ninguém.
  const provas = await deps.provas(tenantId, [achado.visitanteId]);
  const dividido = aparelhosDivididos(provas, [{ id: achado.visitanteId, person_id: doNavegador }]).size > 0;
  const pessoaId = dividido ? null : (doNavegador ?? achado.pessoaId);
  const [ultima, antes] = (await deps.visitas(tenantId, achado.visitanteId, pessoaId)).map(daVisita);
  if (!ultima) return dividido ? { aparelhoDividido: true } : null;
  return { ultima, antes: antes ? { quando: antes.quando, canal: antes.canal, tipo: antes.tipo, deGrupo: antes.deGrupo } : null };
}

function textoCru(estado: EstadoDaOrigem | undefined): string | null {
  const c = estado?.esquecida ? null : estado?.credito;
  if (!c || c.via === "nenhuma") return null;
  if (c.via === "declarada") return `Contada pela cliente: ${c.channel}`;
  const deOnde = c.channel === null || c.channel === "Direto" ? "direto" : deOndeVeio({ canal: c.channel, deGrupo: c.deGrupo });
  if (c.via === "recompra") return c.channel === CANAL_JA_ERA_CLIENTE ? "Recompra: já era cliente" : `Recompra: veio ${deOnde}`;
  // Pelo código do anúncio a campanha é sempre sabida; o nome do anúncio, nem sempre.
  const anuncio = c.kind === "grupo" ? null : (c.ad ?? (c.via === "anuncio" ? c.campaign : null));
  if (anuncio) return `Veio do anúncio “${anuncio}” (${c.channel})`;
  return `Veio ${deOnde}`;
}

const texto = (estado: EstadoDaOrigem | undefined): string | null => {
  const cru = textoCru(estado);
  // O prefixo é nosso; canal e anúncio vieram do site. O corte é maior: a frase inteira cabe.
  const c = estado?.credito;
  if (!cru || !c) return cru;
  const nome = c.ad ?? c.campaign ?? null;
  return cru.replace(nome ?? "\0", () => semContato(nome) ?? "").replace(c.channel ?? "\0", () => semContato(c.channel) ?? "");
};

/** O rastro de cada venda, pelo id do pedido. `podeMarcar` é a permissão de quem pergunta. */
export async function rastrosDasVendas(
  tenantId: string,
  vendas: { id: string; podeMarcar: boolean }[],
): Promise<Map<string, RastroDaVenda>> {
  const estados = await origem.estadoDaOrigem(tenantId, vendas.map((v) => v.id));
  return new Map(
    vendas.map(({ id, podeMarcar }) => {
      const estado = estados.get(id);
      const esquecida = estado?.esquecida === true;
      return [id, { texto: texto(estado), declarada: esquecida ? null : (estado?.declarada ?? null), podeMarcar: podeMarcar && !esquecida }];
    }),
  );
}

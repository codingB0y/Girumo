import "server-only";

import { faixaDoValor, type EntradaEvento } from "@/lib/bling/eventos-meta";
import type { CliqueDoGoogle } from "@/lib/jornada/conversoes/google";
import type { DadosParaMeta } from "@/lib/jornada/conversoes/meta";
import { numerosDaChave } from "@/lib/jornada/conversoes/telefone";
import type { Consentimento } from "@/lib/jornada/tipos";
import { sha256Hex, type HashesMeta } from "@/lib/meta/dados-do-cliente";
import { lerConexao } from "@/lib/stores/bling-conexoes";
import { lerContato, type ContatoGuardado } from "@/lib/stores/bling-contatos";
import type { LinhaDaFila } from "@/lib/stores/jornada-conversoes";
import { lerEsquecimentos, pedidoEsquecido } from "@/lib/stores/jornada-pedidos";
import { ultimoCadastroDaPessoa } from "@/lib/stores/site-captures";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * O que cada linha da fila precisa para sair, lido de onde já mora na hora do envio: nada daqui é gravado. Só leitura.
 * Service-role passa por cima do RLS: o `tenant_id` de cada consulta é a proteção real. Erro do banco sobe só com o código.
 *
 * Cadastro, conversa e venda de quem pediu para ser esquecida (`forgotten_at`) não emprestam nada a ninguém.
 */

/** 100 UUIDs numa URL dão ~4 KB; o servidor aceita ~8 KB. */
const LOTE = 100;
const PAGINA = 1000;
const DIA_MS = 24 * 3_600_000;
/** A janela do clique: a mesma de `ultimoCadastroDaPessoa`. */
const JANELA_MS = 90 * DIA_MS;
/** O relógio do navegador pode estar até 5 min adiantado. */
const FOLGA_MS = 5 * 60_000;

function falha(onde: string, e: { code?: string }): Error {
  return new Error(`${onde}: ${e.code || "sem código"}`);
}
/** As stores que não são da Jornada repetem a mensagem do banco, que pode trazer a linha inteira. */
const semMensagem = <T>(onde: string, p: Promise<T>): Promise<T> =>
  p.catch(() => {
    throw falha(onde, {});
  });

type Valor = string | number;

async function buscar<T>(tenantId: string, tabela: string, colunas: string, coluna: string, valores: readonly (Valor | null | undefined)[], ordem: readonly string[]): Promise<T[]> {
  const unicos = [...new Set(valores.filter((v): v is Valor => v !== null && v !== undefined))];
  const linhas: T[] = [];
  for (let i = 0; i < unicos.length; i += LOTE) {
    for (let de = 0; ; de += PAGINA) {
      let q = getSupabaseAdmin().from(tabela).select(colunas).eq("tenant_id", tenantId).in(coluna, unicos.slice(i, i + LOTE));
      for (const o of ordem) q = q.order(o, { ascending: true });
      const { data, error } = await q.range(de, de + PAGINA - 1);
      if (error) throw falha(tabela, error);
      const pagina = (data ?? []) as unknown as T[];
      linhas.push(...pagina);
      if (pagina.length < PAGINA) break;
    }
  }
  return linhas;
}

type Venda = {
  id: string; person_id: string | null; phone_key: string | null; status: string; forgotten_at: string | null; bling_order_id: Valor | null;
  detail_pending: boolean; order_id: string | null; yampi_order_id: string | null; yampi_number: string | null; visitor_id: string | null; value: Valor;
};
type Cadastro = {
  id: string; whatsapp: string; phone_key: string | null; email_hash: string | null; fbclid: string | null; fbc: string | null; fbp: string | null;
  page_url: string | null; source: string; chat_session_id: string | null; tracked_link_id: string | null; forgotten_at: string | null;
};
type Sessao = { id: string; flow_id: string; label: string | null; page_url: string | null; gclid: string | null; forgotten_at: string | null };
type Chave = { kind: string; value: string; person_id: string; shared: boolean };
type Navegador = { id: string; person_id: string | null; consent: Consentimento; consent_version: number | null };
type Visita = {
  id: string; person_id: string | null; visitor_id: string; started_at: string; gclid: string | null; gbraid: string | null; wbraid: string | null;
  fbc: string | null; fbp: string | null; consent: Consentimento; surface: string;
};
type PedidoDoBling = { bling_order_id: Valor; numero: string | null; bling_contact_id: Valor | null; origem: EntradaEvento["origem"] | null };

export type DadosDaLinha = {
  esquecida: boolean;
  venda: {
    cancelada: boolean;
    daYampi: boolean;
    /** Ainda não está paga na Jornada, e não foi cancelada. */
    aberta: boolean;
    /** O número da loja no pedido do Bling ainda não foi lido: pode aparecer o par da Yampi. */
    semDetalhe: boolean;
    /** Linha do Bling: a conversão da Yampi deste mesmo pedido também está na fila, e ainda conta (na Meta, cancelada continua contando). Só uma das duas pode ficar. */
    parNaFila: boolean;
  } | null;
  /** Os de hoje e os de todas as visitas dela. Navegador que hoje é de outra pessoa só conta para o "só medir". */
  navegadores: { resposta: Consentimento; versao: number | null }[];
  visitou: boolean;
  /** Os telefones de quem divide com ela um telefone ou e-mail que vai sair: o descadastro de qualquer uma vale. */
  telefonesDeQuemRepete: string[];
  /** As chaves de telefone dela, sem as da própria loja. */
  telefones: string[];
  emails: string[];
  clique: CliqueDoGoogle | null;
  meta: Pick<DadosParaMeta, "hashes" | "fbc" | "fbp" | "cadastro" | "venda">;
};

/** O caminho de quem foi juntada até quem ficou. */
async function raizes(tenantId: string, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const raiz = new Map<string, string>();
  let abertas = [...new Set(ids.filter((i): i is string => i !== null))].map((i) => [i, i] as const);
  for (let passo = 0; abertas.length > 0 && passo < 10; passo++) {
    const linhas = await buscar<{ id: string; merged_into: string | null }>(tenantId, "journey_people", "id, merged_into", "id", abertas.map(([, atual]) => atual), ["id"]);
    const para = new Map(linhas.map((l) => [l.id, l.merged_into]));
    const seguem: (readonly [string, string])[] = [];
    for (const [de, atual] of abertas) {
      const proxima = para.get(atual);
      if (proxima) seguem.push([de, proxima]);
      else if (proxima === null) raiz.set(de, atual);
    }
    abertas = seguem;
  }
  return raiz;
}

/** A venda lançada à mão que a loja apagou. */
const semIds = (v: Venda): boolean => v.order_id === null && v.bling_order_id === null && v.yampi_order_id === null;

const ultima = <T extends { started_at: string }>(visitas: readonly T[], serve: (v: T) => boolean): T | null =>
  visitas.reduce<T | null>((a, v) => (serve(v) && (!a || v.started_at > a.started_at) ? v : a), null);

/** `contatosPorLinha`: o contato do Bling que quem chama já tem na mão, de um pedido que a Jornada ainda não gravou. */
export async function lerDadosDaFila(
  tenantId: string, linhas: readonly LinhaDaFila[], telefonesDaLoja: readonly string[], contatosPorLinha?: ReadonlyMap<string, ContatoGuardado>,
): Promise<Map<string, DadosDaLinha>> {
  const [vendas, cadastros] = await Promise.all([
    buscar<Venda>(tenantId, "journey_sales", "id, person_id, phone_key, status, detail_pending, forgotten_at, order_id, bling_order_id, yampi_order_id, yampi_number, visitor_id, value", "id",
      linhas.map((l) => l.vendaId), ["id"]),
    buscar<Cadastro>(tenantId, "site_captures", "id, whatsapp, phone_key, email_hash, fbclid, fbc, fbp, page_url, source, chat_session_id, tracked_link_id, forgotten_at", "id",
      linhas.map((l) => l.cadastroId), ["id"]),
  ]);
  const [sessoes, links, pedidos, creditos] = await Promise.all([
    buscar<Sessao>(tenantId, "chat_sessions", "id, flow_id, label, page_url, gclid, forgotten_at", "id", cadastros.map((c) => c.chat_session_id), ["id"]),
    buscar<{ id: string; campaign_group_id: string | null }>(tenantId, "tracked_links", "id, campaign_group_id", "id",
      cadastros.filter((c) => c.source === "pagina").map((c) => c.tracked_link_id), ["id"]),
    buscar<PedidoDoBling>(tenantId, "bling_orders", "bling_order_id, numero, bling_contact_id, origem", "bling_order_id", vendas.map((v) => v.bling_order_id), ["bling_order_id"]),
    buscar<{ sale_id: string; model: string; kind: string | null }>(tenantId, "journey_sale_credits", "sale_id, model, kind", "sale_id", vendas.map((v) => v.id), ["sale_id", "model"]),
  ]);
  const chats = await buscar<{ id: string; campaign_id: string | null }>(tenantId, "chat_flows", "id, campaign_id", "id", sessoes.map((s) => s.flow_id), ["id"]);
  const doPar = (v: Venda) => (v.yampi_order_id === null ? [] : [v.yampi_number, v.yampi_order_id].filter((n) => n !== null).map((n) => `yampi-${n}`));
  const comPar = new Set(linhas.filter((l) => l.evento === "venda" && l.chave.startsWith("bling-")).map((l) => l.vendaId));
  const pares = new Set((await buscar<{ platform: string; event: string; event_key: string; status: string; reason: string | null }>(tenantId, "conversion_outbox", "platform, event, event_key, status, reason", "event_key",
    vendas.filter((v) => comPar.has(v.id)).flatMap(doPar), ["event_key", "platform"])).filter((o) => o.event === "venda" && o.status !== "falhou" && !(o.reason === "cancelada" && (o.platform === "google" || o.status !== "enviado"))).map((o) => `${o.platform} ${o.event_key}`));
  const esquecimentos = pedidos.length > 0 ? await lerEsquecimentos(tenantId) : null;
  const contatos = new Map<number, ContatoGuardado>();
  for (const id of new Set(pedidos.flatMap((p) => (p.bling_contact_id === null ? [] : [Number(p.bling_contact_id)])))) {
    const contato = await semMensagem("bling_contacts", lerContato(tenantId, id));
    if (contato) contatos.set(id, contato);
  }
  const conexao = pedidos.length > 0 ? await semMensagem("bling_connections", lerConexao(tenantId)) : null;

  const [vendaPorId, cadastroPorId, sessaoPorId] = [vendas, cadastros, sessoes].map((l) => new Map((l as { id: string }[]).map((x) => [x.id, x]))) as [
    Map<string, Venda>, Map<string, Cadastro>, Map<string, Sessao>,
  ];
  const pedidoPorId = new Map(pedidos.map((p) => [Number(p.bling_order_id), p]));
  const daLoja = new Set(telefonesDaLoja);
  const fatos = linhas.map((linha) => {
    const venda = linha.vendaId ? (vendaPorId.get(linha.vendaId) ?? null) : null;
    const cadastro = linha.cadastroId ? (cadastroPorId.get(linha.cadastroId) ?? null) : null;
    const pedido = venda?.bling_order_id ? (pedidoPorId.get(Number(venda.bling_order_id)) ?? null) : null;
    const guardado = contatosPorLinha?.get(linha.id) ?? (pedido?.bling_contact_id ? (contatos.get(Number(pedido.bling_contact_id)) ?? null) : null);
    // Contato com o telefone da própria loja é venda de balcão: o e-mail que houver nele não diz quem comprou.
    const contato = guardado?.phoneKey && daLoja.has(guardado.phoneKey) ? null : guardado;
    const telefones = [venda?.phone_key, cadastro?.phone_key, contato?.phoneKey].filter((t): t is string => !!t && !daLoja.has(t));
    return { linha, venda, cadastro, sessao: cadastro?.chat_session_id ? (sessaoPorId.get(cadastro.chat_session_id) ?? null) : null, pedido, contato, telefones };
  });

  // Sem pessoa na linha, a dona do telefone: é ela que pode ter dito "só medir" no site.
  const emailsDe = (f: (typeof fatos)[number]) => [...(f.cadastro?.email_hash ? [f.cadastro.email_hash] : []), ...(f.contato?.metaHashes.em ?? [])];
  const donas = await buscar<Chave>(tenantId, "journey_keys", "kind, value, person_id, shared", "value", fatos.flatMap((f) => [...f.telefones, ...emailsDe(f)]), ["kind", "value"]);
  const donaDe = new Map(donas.filter((k) => k.kind === "telefone" && !k.shared).map((k) => [k.value, k.person_id]));
  const raiz = await raizes(tenantId, fatos.flatMap((f) => [f.linha.pessoaId, f.venda?.person_id ?? null, ...f.telefones.map((t) => donaDe.get(t) ?? null)]).concat(donas.map((k) => k.person_id)));
  const pessoasDe = (f: (typeof fatos)[number]): string[] => [
    ...new Set([f.linha.pessoaId, f.venda?.person_id, ...f.telefones.map((t) => donaDe.get(t))].flatMap((p) => (p && raiz.get(p) ? [raiz.get(p) as string] : []))),
  ];
  /** Donas de um telefone ou e-mail que vai sair, repartido ou não: não emprestam nada, mas a recusa delas vale. */
  const repetemDe = (f: (typeof fatos)[number]): string[] => {
    const valores = new Set([...f.telefones, ...emailsDe(f)]);
    return donas.flatMap((k) => (valores.has(k.value) && raiz.get(k.person_id) ? [raiz.get(k.person_id) as string] : []));
  };
  const pessoas = [...new Set(fatos.flatMap((f) => [...pessoasDe(f), ...repetemDe(f)]))];
  const daVenda = vendas.map((v) => v.visitor_id);
  const VISITA = "id, person_id, visitor_id, started_at, gclid, gbraid, wbraid, fbc, fbp, consent, surface";
  const NAVEGADOR = "id, person_id, consent, consent_version";
  const [chaves, navA, navB, visA, visB] = await Promise.all([
    buscar<Chave>(tenantId, "journey_keys", "kind, value, person_id, shared", "person_id", pessoas, ["kind", "value"]),
    buscar<Navegador>(tenantId, "journey_visitors", NAVEGADOR, "person_id", pessoas, ["id"]),
    buscar<Navegador>(tenantId, "journey_visitors", NAVEGADOR, "id", daVenda, ["id"]),
    buscar<Visita>(tenantId, "journey_visits", VISITA, "person_id", pessoas, ["started_at", "id"]),
    buscar<Visita>(tenantId, "journey_visits", VISITA, "visitor_id", daVenda, ["started_at", "id"]),
  ]);
  const visitas = [...new Map([...visA, ...visB].map((v) => [v.id, v])).values()];
  // O navegador passa para a última pessoa que se identificou nele; a visita da anterior continua com ela.
  const conhecidos = new Set([...navA, ...navB].map((n) => n.id));
  const navC = await buscar<Navegador>(tenantId, "journey_visitors", NAVEGADOR, "id", visA.map((v) => v.visitor_id).filter((id) => !conhecidos.has(id)), ["id"]);
  const navegadores = [...new Map([...navA, ...navB, ...navC].map((n) => [n.id, n])).values()];

  const prontas = await Promise.all(fatos.map(async (f): Promise<[string, DadosDaLinha]> => {
    const { linha, venda, cadastro, sessao, pedido, contato } = f;
    const dela = new Set(pessoasDe(f));
    const recusam = new Set([...dela, ...repetemDe(f)]);
    const visitasDela = visitas.filter((v) => v.person_id !== null && recusam.has(v.person_id));
    const ondeEsteve = new Set(visitasDela.map((v) => v.visitor_id));
    const meus = navegadores.filter((n) => (n.person_id !== null && dela.has(n.person_id)) || (n.id === venda?.visitor_id && n.person_id === null));
    const outros = navegadores.filter((n) => !meus.includes(n) && ((n.person_id !== null && recusam.has(n.person_id)) || ondeEsteve.has(n.id) || n.id === venda?.visitor_id));
    const minhas = chaves.filter((k) => dela.has(k.person_id) && !k.shared);
    const telefones = [...new Set([...f.telefones, ...minhas.filter((k) => k.kind === "telefone").map((k) => k.value)])].filter((t) => !daLoja.has(t));
    const emails = [...new Set([...(cadastro?.email_hash ? [cadastro.email_hash] : []), ...(contato?.metaHashes.em ?? []), ...minhas.filter((k) => k.kind === "email").map((k) => k.value)])];
    const ate = new Date(linha.em.getTime() + FOLGA_MS).toISOString();
    const limite = Date.parse(ate);
    const antes = visitas.filter((v) => Date.parse(v.started_at) <= limite && Date.parse(v.started_at) >= limite - JANELA_MS
      && ((v.person_id !== null && dela.has(v.person_id)) || (v.person_id === null && venda !== null && v.visitor_id === venda.visitor_id)));

    const hashes: HashesMeta = contato ? contato.metaHashes : {
      ...(telefones.length > 0 ? { ph: telefones.flatMap(numerosDaChave).map(sha256Hex), external_id: sha256Hex(telefones[0]) } : {}),
      ...(emails.length > 0 ? { em: emails } : {}),
    };
    let { fbc, fbp } = cadastro ?? { fbc: null, fbp: null };
    if (linha.plataforma === "meta" && linha.evento !== "contato") {
      const pessoa = { phoneKey: contato?.phoneKey ?? telefones[0] ?? null, emailHashes: emails };
      const ultimo = pessoa.phoneKey || emails.length > 0 ? await semMensagem("site_captures", ultimoCadastroDaPessoa(tenantId, pessoa, linha.em)) : null;
      fbc = ultimo?.fbc ?? ultima(antes, (v) => v.fbc !== null)?.fbc ?? null;
      fbp = ultimo?.fbp ?? ultima(antes, (v) => v.fbp !== null)?.fbp ?? null;
    }
    const visita = ultima(antes, (v) => !!(v.gclid || v.gbraid || v.wbraid));
    const clique = linha.evento === "contato"
      ? { gclid: sessao ? sessao.gclid : (visita?.gclid ?? null), gbraid: null, wbraid: null }
      : visita && { gclid: visita.gclid, gbraid: visita.gbraid, wbraid: visita.wbraid };
    const tipo = creditos.find((c) => c.sale_id === venda?.id && c.model === "ultimo")?.kind;
    const valor = linha.valor ?? Number(venda?.value ?? 0);
    return [linha.id, {
      esquecida: !!(venda?.forgotten_at || cadastro?.forgotten_at || sessao?.forgotten_at)
        || (pedido !== null && esquecimentos !== null && pedidoEsquecido({
          id: Number(pedido.bling_order_id), orderId: venda?.order_id ?? null, contatoId: pedido.bling_contact_id === null ? null : Number(pedido.bling_contact_id),
        }, linha.em, esquecimentos)),
      venda: venda && { cancelada: semIds(venda) || (linha.evento === "venda" ? venda.status !== "paga" : venda.status === "cancelada"), daYampi: venda.yampi_order_id !== null,
        aberta: venda.status === "aberta" && !semIds(venda), semDetalhe: venda.detail_pending,
        parNaFila: linha.evento === "venda" && linha.chave.startsWith("bling-") && doPar(venda).some((k) => pares.has(`${linha.plataforma} ${k}`)) },
      navegadores: [
        ...meus.map((n) => ({ resposta: n.consent, versao: n.consent_version })),
        ...[...outros, ...visitasDela].filter((x) => x.consent === "so_medir").map(() => ({ resposta: "so_medir" as const, versao: null })),
      ],
      // Conversa que nasceu de anúncio não é visita ao site: a venda dela segue a escolha da loja, como antes de ligar o número.
      // Terminou o chat, o quiz, pôs na sacola: esteve no site, mesmo que o navegador dela não tenha ficado conhecido.
      visitou: meus.length > 0 || venda?.visitor_id != null || visitas.some((v) => v.surface !== "whatsapp" && v.person_id !== null && dela.has(v.person_id)) || linha.evento === "contato" || linha.evento === "contato_bom",
      telefonesDeQuemRepete: chaves.filter((k) => k.kind === "telefone" && recusam.has(k.person_id)).map((k) => k.value),
      telefones, emails, clique,
      meta: {
        hashes, fbc, fbp,
        cadastro: cadastro && {
          porta: cadastro.source === "pagina" ? "pagina" : "chat", whatsapp: cadastro.whatsapp, emailHash: cadastro.email_hash,
          pagina: sessao?.page_url ?? cadastro.page_url, etiqueta: sessao?.label ?? null, fbclid: cadastro.fbclid,
          campanhaId: (sessao ? chats.find((c) => c.id === sessao.flow_id)?.campaign_id : links.find((l) => l.id === cadastro.tracked_link_id)?.campaign_group_id) ?? null,
        },
        venda: venda && {
          bling: venda.bling_order_id === null ? null : Number(venda.bling_order_id), numero: pedido ? pedido.numero : venda.yampi_number, valor,
          origem: pedido?.origem ?? (tipo === "pago" ? "anuncio" : tipo === "grupo" ? "grupo" : "sem_origem"), faixa: faixaDoValor(valor, conexao?.highValue ?? null),
        },
      },
    }];
  }));
  return new Map(prontas);
}

import "server-only";

import { getPublicSiteUrl } from "@/lib/brand";
import { caminhoLimpo } from "@/lib/jornada/caminho";
import { novaChave } from "@/lib/jornada/codigo";
import { classificarEntrada } from "@/lib/jornada/entrada";
import { situacaoDaYampi } from "@/lib/jornada/situacao";
import type { ChaveDePessoa } from "@/lib/jornada/tipos";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { chaveDoTelefone } from "@/lib/pages/phone";
import * as avisos from "@/lib/stores/jornada-avisos";
import type { AvisoGuardado, EsquecidosDaYampi, PontoDoAviso } from "@/lib/stores/jornada-avisos";
import { enderecosDaLoja, lerSite } from "@/lib/stores/jornada-sites";
import { gravarVenda, type VendaParaGravar } from "@/lib/stores/jornada-vendas";
import { gravarPacote, identificar, type CorpoDaIngestao } from "@/lib/stores/jornada-visitas";
import { lerConexaoYampi } from "@/lib/stores/yampi-conexoes";
import type { StatusYampi } from "@/lib/yampi/tipos";

import { lerAvisoDaYampi, type CarrinhoDaYampi, type Contato, type LidoDaYampi, type OrigemDoAviso, type PedidoDaYampi } from "./aviso-yampi";
import { dadoRecusado, telefoneDePessoa } from "./bling";
import type { Tarefa } from "./rodada";

/**
 * Tarefa `yampi`: os avisos que a Girumo já guardou em `yampi_events` viram contato, sacola e venda. Lê por cursor, e não
 * como consumidor do aviso: erro daqui faria o Rastreio rodar de novo. Cursor: `<received_at>|<id do aviso>`.
 *
 * Os avisos se repetem e chegam fora de ordem: toda data gravada é a do carrinho ou do pedido, e toda chave sai deles.
 */

const LOTE = 50;
/** `received_at` é a hora em que a gravação começou: a linha mais nova que isto ainda pode ter vizinha a caminho. */
const ASSENTAR_MS = 2 * 60_000;
const MAX_NA_SACOLA = 10;
/** Situação que a Girumo não conhece fica à vista da loja por uma semana, e não só até a rodada seguinte. */
const LEMBRAR_MS = 7 * 24 * 3_600_000;
const MAX_DESCONHECIDAS = 10;

export type DepsDaYampi = {
  conexao: (tenantId: string) => Promise<{ status: StatusYampi } | null>;
  loja: (tenantId: string) => Promise<{ dominios: string[]; telefones: string[] }>;
  avisosDepois: typeof avisos.avisosDepois;
  esquecidos: typeof avisos.esquecidosDaYampi;
  visitanteDoLink: typeof avisos.visitanteDoLink;
  hostDaPagina: typeof avisos.hostDaPagina;
  gravarPacote: typeof gravarPacote;
  identificar: typeof identificar;
  gravarVenda: typeof gravarVenda;
};

export const DEPS_DA_YAMPI: DepsDaYampi = {
  conexao: lerConexaoYampi,
  loja: async (tenantId) => {
    const site = await lerSite(tenantId);
    return { dominios: (await enderecosDaLoja(site)).dominios, telefones: site.telefonesDaLoja };
  },
  avisosDepois: avisos.avisosDepois,
  esquecidos: avisos.esquecidosDaYampi,
  visitanteDoLink: avisos.visitanteDoLink,
  hostDaPagina: avisos.hostDaPagina,
  gravarPacote,
  identificar,
  gravarVenda,
};

type Loja = { tenantId: string; dominios: string[]; telefones: ReadonlySet<string> };
type Endereco = { host: string | null; caminho: string | null };
type Ligacao = { pessoaId: string | null; visitante: VendaParaGravar["visitante"] };

/** Sempre a mesma para a mesma compra: o carrinho e cada aviso do pedido caem na mesma visita. */
function chaveDaCompra(papel: "visitante" | "visita", tenantId: string, compra: string): string {
  let volta = 0;
  return novaChave(() => Buffer.from(sha256Hex(`jornada:yampi:${papel}:${tenantId}:${compra}:${volta++}`), "hex"));
}

/** De "kit-azul", "/kit-azul" ou uma URL da loja ao endereço que a etiqueta mede. Sem saber o host, só a campanha vale. */
async function enderecoDaPagina(deps: DepsDaYampi, loja: Loja, pagina: string | null): Promise<Endereco> {
  if (!pagina) return { host: null, caminho: null };
  const url = /^https?:\/\//i.test(pagina);
  const limpo = caminhoLimpo(url ? pagina : `https://loja.invalid/${pagina.replace(/^\/+/, "")}`);
  if (!limpo || (url && !loja.dominios.includes(limpo.host))) return { host: null, caminho: null };
  if (url) return limpo;
  const daGirumo = new URL(getPublicSiteUrl()).hostname;
  const host = (await deps.hostDaPagina(loja.tenantId, limpo.caminho)) ?? loja.dominios.find((d) => d !== daGirumo) ?? null;
  return { host, caminho: host ? limpo.caminho : null };
}

function entrada(o: OrigemDoAviso, { host, caminho }: Endereco): CorpoDaIngestao["entry"] {
  const { u = {}, x = {} } = o;
  const c = classificarEntrada({ w: "site", h: host ?? "loja.invalid", p: caminho ?? "/", u, a: o.a, x });
  return {
    landing_host: host, landing_path: caminho, referrer_host: null,
    utm_source: u.s ?? null, utm_medium: u.m ?? null, utm_campaign: u.c ?? null, utm_term: u.t ?? null, utm_content: u.n ?? null,
    channel: c.canal, kind: c.tipo, campaign: c.campanha, adset: c.conjunto, ad: c.anuncio, ad_id: c.anuncioId, keyword: c.palavra,
    fbclid: x.fbclid ?? null, gclid: x.gclid ?? null, gbraid: x.gbraid ?? null, wbraid: x.wbraid ?? null, ttclid: x.ttclid ?? null,
    fbc: null, fbp: null,
  };
}

/** Uma por produto. O endereço é o da entrada; sem ele, o da sacola no pagamento. */
function sacola(c: CarrinhoDaYampi, { host, caminho }: Endereco): CorpoDaIngestao["events"] {
  const onde = host && caminho ? { host, caminho } : c.checkout;
  if (!onde) return [];
  const produtos = new Map(c.itens.map((i) => [i.sku ?? i.nome, i]));
  return (produtos.size > 0 ? [...produtos] : [[null, null] as const]).slice(0, MAX_NA_SACOLA).map(([produto, i]) => ({
    event_key: sha256Hex(`yampi:sacola:${c.id}:${produto ?? ""}`).slice(0, 16),
    kind: "sacola" as const, at: c.em.toISOString(), host: onde.host, path: onde.caminho, label: null,
    product: produto, value: i && i.preco !== null ? Math.round(i.preco * (i.quantidade ?? 1) * 100) / 100 : null,
  }));
}

function pacote(a: LidoDaYampi, visitante: string, visita: string, muda: Pick<CorpoDaIngestao, "origin" | "entry" | "events">): CorpoDaIngestao {
  return {
    visitor_key: visitante, visit_key: visita, at: a.em.toISOString(), device: null, consent: "sem_resposta", consent_version: null,
    surface: "site", city: null, region: null,
    // O nome da página vem do link, que qualquer um edita: não cria página na lista da loja.
    pages: [], ...muda,
  };
}

function chavesDaPessoa({ telefone, chaves }: Contato, telefonesDaLoja: ReadonlySet<string>): ChaveDePessoa[] {
  const daLoja = chaveDoTelefone(telefone);
  // Com o telefone da própria loja é venda de balcão: o id dela na Yampi juntaria todo mundo.
  if (daLoja && telefonesDaLoja.has(daLoja)) return [];
  const servem = telefoneDePessoa(telefone, telefonesDaLoja) ? chaves : chaves.filter((c) => c.tipo !== "telefone");
  return servem.some((c) => c.tipo !== "yampi") ? servem : [];
}

/** O pedido dela, ou o que ela fez antes de pedir para sumir e só chegou agora. Compra feita depois é outra história. */
function foiEsquecida(a: LidoDaYampi, e: EsquecidosDaYampi): boolean {
  const cliente = a.contato.chaves.find((c) => c.tipo === "yampi")?.valor;
  const em = cliente ? e.clientes.get(cliente) : undefined;
  return (a.tipo === "pedido" && e.pedidos.has(a.id)) || (em !== undefined && a.em.getTime() <= Date.parse(em));
}

async function ligar(deps: DepsDaYampi, loja: Loja, a: LidoDaYampi): Promise<Ligacao> {
  const { tenantId } = loja;
  const chaves = chavesDaPessoa(a.contato, loja.telefones);
  const pessoa = async (via: "yampi" | "retroativo", visitante: string | null, visita: string | null) =>
    chaves.length === 0 ? null : deps.identificar(tenantId, { visitante, visita, chaves, via, leadId: null, quando: a.em });

  const doLink = a.gj ? await deps.visitanteDoLink(tenantId, a.gj, a.em) : null;
  if (a.gj && doLink) {
    const { visita } = doLink;
    if (a.tipo === "carrinho" && visita) {
      const events = sacola(a, visita);
      if (events.length > 0) await deps.gravarPacote(tenantId, pacote(a, a.gj, visita.chave, { origin: "servidor", entry: null, events }));
    }
    return { pessoaId: await pessoa("yampi", a.gj, visita?.chave ?? null), visitante: { id: doLink.visitanteId, via: "yampi" } };
  }
  if (a.tipo !== "recusa" && a.origem) {
    const [visitante, visita] = [chaveDaCompra("visitante", tenantId, a.compra), chaveDaCompra("visita", tenantId, a.compra)];
    const endereco = await enderecoDaPagina(deps, loja, a.origem.pagina);
    const gravada = await deps.gravarPacote(tenantId, pacote(a, visitante, visita, {
      origin: "retroativo", entry: entrada(a.origem, endereco), events: a.tipo === "carrinho" ? sacola(a, endereco) : [],
    }));
    if (gravada.visitanteId) return { pessoaId: await pessoa("retroativo", visitante, visita), visitante: { id: gravada.visitanteId, via: "retroativo" } };
    // A visita desta compra trocou de visitante: a cliente pediu para ser esquecida. O mesmo carrinho não a traz de volta.
    if (a.tipo === "carrinho") return { pessoaId: null, visitante: null };
  }
  return { pessoaId: await pessoa("yampi", null, null), visitante: null };
}

async function gravarPedido(deps: DepsDaYampi, loja: Loja, p: PedidoDaYampi, esquecido: boolean): Promise<void> {
  const fonte = { yampiOrderId: p.id, numero: p.numero, em: p.mudouEm };
  const { situacao } = situacaoDaYampi(p.alias);
  // Sem valor não é venda: só a linha que já houver muda de situação.
  if (p.valor === null || !(p.valor > 0)) {
    await deps.gravarVenda(loja.tenantId, { fonte, situacao });
    return;
  }
  const { pessoaId, visitante } = esquecido ? { pessoaId: null, visitante: null } : await ligar(deps, loja, p);
  await deps.gravarVenda(loja.tenantId, {
    fonte, situacao, em: p.em, pagaEm: p.pagoEm, valor: p.valor, pessoaId, visitante,
    telefone: !esquecido && telefoneDePessoa(p.contato.telefone, loja.telefones) ? p.contato.telefone : null,
    itens: p.itens.length > 0 ? p.itens : null,
  });
}

const recusado = (e: unknown): boolean => dadoRecusado(e) || (e instanceof Error && e.message === "journey_ingest: P0001");

const paraCursor = (a: AvisoGuardado): string => `${a.chegouEm}|${a.id}`;
function lerCursor(cursor: string | null): PontoDoAviso | null {
  const m = /^(\d{4}-\d{2}-\d{2}T[\d:.+Z-]+)\|([0-9a-f-]{36})$/.exec(cursor ?? "");
  return m ? { em: m[1], id: m[2] } : null;
}

/** alias → a última vez que apareceu. */
type Desconhecidas = Record<string, string>;
function lerDesconhecidas(v: unknown, agora: Date): Desconhecidas {
  const pares = Object.entries(v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  return Object.fromEntries(pares.filter((p): p is [string, string] => typeof p[1] === "string" && agora.getTime() - Date.parse(p[1]) < LEMBRAR_MS));
}
/** O alias vai para um texto que a loja lê: só o que tem cara de alias. */
const nomeDoAlias = (alias: string | null): string => (alias && /^[a-z_]{1,40}$/.test(alias) ? alias : "sem nome");

const AVISO_DA_CONEXAO: Partial<Record<StatusYampi, string>> = {
  credencial_invalida: "A Yampi precisa ser conectada de novo.",
  aviso_desativado: "A Yampi parou de avisar a Girumo dos pedidos.",
};

export function criarTarefaYampi(deps: DepsDaYampi = DEPS_DA_YAMPI): Tarefa {
  return {
    fonte: "yampi",
    prazoMs: 40_000,
    async rodar(c) {
      const conexao = await deps.conexao(c.tenantId);
      if (!conexao) return { feitas: 0, aviso: null };
      const ate = new Date(c.agora.getTime() - ASSENTAR_MS);
      const desconhecidas = lerDesconhecidas(c.estado.desconhecidas, c.agora);
      let loja: Loja | null = null;
      let ponto = lerCursor(c.cursor);
      let feitas = 0;
      let recusados = 0;
      while (!c.acabou()) {
        const lidos = await deps.avisosDepois(c.tenantId, ponto, ate, LOTE);
        if (lidos.length === 0) break;
        if (!loja) {
          const { dominios, telefones } = await deps.loja(c.tenantId);
          loja = { tenantId: c.tenantId, dominios, telefones: new Set(telefones) };
        }
        const lote = lidos.map((guardado) => ({ guardado, aviso: lerAvisoDaYampi(guardado.evento, guardado.payload) }));
        const esquecidos = await deps.esquecidos(c.tenantId);
        let ultimo: AvisoGuardado | null = null;
        try {
          for (const { guardado, aviso } of lote) {
            if (c.acabou()) break;
            try {
              const esquecida = aviso !== null && foiEsquecida(aviso, esquecidos);
              if (aviso?.tipo === "pedido") {
                await gravarPedido(deps, loja, aviso, esquecida);
                if (!situacaoDaYampi(aviso.alias).conhecida) desconhecidas[nomeDoAlias(aviso.alias)] = c.agora.toISOString();
              } else if (aviso && !esquecida) await ligar(deps, loja, aviso);
              if (aviso) feitas += 1;
              else recusados += 1;
            } catch (e) {
              if (!recusado(e)) throw e;
              // O id do aviso basta para achar o que o banco recusou, e não diz nada de ninguém.
              console.warn(`[jornada/cron] yampi loja ${c.tenantId}: aviso ${guardado.id} recusado`);
              recusados += 1;
            }
            ultimo = guardado;
          }
        } finally {
          if (ultimo) await c.avancar(paraCursor(ultimo), { ...c.estado, desconhecidas: Object.fromEntries(Object.entries(desconhecidas).slice(-MAX_DESCONHECIDAS)) });
        }
        if (ultimo) ponto = { em: ultimo.chegouEm, id: ultimo.id };
        if (lidos.length < LOTE) break;
      }
      const nomes = Object.keys(desconhecidas);
      const textos = [
        AVISO_DA_CONEXAO[conexao.status] ?? null,
        nomes.length > 0 ? `Situação de pedido da Yampi que a Girumo não conhece: ${nomes.slice(-MAX_DESCONHECIDAS).join(", ")}.` : null,
        recusados > 0 ? (recusados === 1 ? "1 aviso da Yampi não pôde ser lido." : `${recusados} avisos da Yampi não puderam ser lidos.`) : null,
      ].filter(Boolean);
      return { feitas, aviso: textos.length > 0 ? textos.join(" ") : null };
    },
  };
}

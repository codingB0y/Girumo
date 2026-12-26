import "server-only";

import { tenantHasFeature } from "@/lib/billing/tenant-features";
import type { Plataforma } from "@/lib/jornada/conversoes/decidir";
import type { ContextoDaTarefa, Tarefa } from "@/lib/jornada/vendas/rodada";
import { lerSite } from "@/lib/stores/jornada-sites";
import * as store from "@/lib/stores/jornada-publicos";
import type { Envio, Publico } from "@/lib/stores/jornada-publicos";
import { getJourneyEnabled, getMetaAdsEnabled } from "@/lib/stores/tenant-settings";

import { FALTA_DA_LOJA, type Acesso, type Destino, type FalhaDoDestino, type Medida } from "./destino";
import { decidirMembro, liberar, PRONTOS, type Liberada, type PermissaoDaLoja } from "./regra";

/**
 * Tarefa `publicos`, de hora em hora: tira quem tem de sair, conta cada lista uma vez por dia e manda a diferença das
 * ligadas. Sem `enabled`, conta e mais nada. Tudo o que vai para fora já está escrito no banco antes de ir, então a rodada
 * que morre no meio recomeça sem perder saída nem dobrar entrada.
 */

const HORA_MS = 3_600_000;
/** Um dia, com folga: a rodada das 9h não pode achar que a de ontem às 9h ainda vale. */
const DE_NOVO_MS = 20 * HORA_MS;
/** Faltou alguém, ou a plataforma recusou: volta antes do dia seguinte. */
const VOLTA_EM_MS = 2 * HORA_MS;
/** A plataforma termina de processar uns 30 min depois de aceitar. */
const ESPERA_DO_RESULTADO_MS = 30 * 60_000;
/** Sem resultado até aqui, deixa de perguntar: a entrada vale, e a saída vai de novo. */
const DESISTE_DO_RESULTADO_MS = 48 * HORA_MS;
/** Contagem que parou no meio há mais que isto recomeça. */
const RETOMA_MS = 3 * HORA_MS;
const PAGINA = 5000;

export const DEPS_DOS_PUBLICOS = {
  ligada: getJourneyEnabled,
  /**
   * Tirada a liberação, a conexão pode sobrar na Zernio: ninguém mais entra, e quem tem de sair ainda sai. O mesmo vale,
   * nas duas plataformas, para o plano sem a lista de compradoras.
   */
  liberada: async (tenantId: string, p: Plataforma): Promise<boolean> =>
    (p !== "meta" || (await getMetaAdsEnabled(tenantId))) && (await tenantHasFeature(tenantId, "audiences")),
  loja: async (tenantId: string): Promise<{ permissao: PermissaoDaLoja; termos: Partial<Record<Plataforma, boolean>> }> => {
    const { aviso } = await lerSite(tenantId);
    return {
      permissao: { modo: aviso.modo === "aviso" ? "aviso" : "sem_aviso", versao: aviso.versao, semVisita: aviso.sem_visita === true, declarado: !!aviso.declarado_em },
      termos: { google: !!aviso.termos_google_em, meta: !!aviso.termos_meta_em },
    };
  },
  listas: store.listarPublicos,
  semear: store.semear,
  pagina: store.pagina,
  aplicar: store.aplicar,
  marcarMandados: store.marcarMandados,
  saidas: store.saidasAbertas,
  marcarSaidas: store.marcarSaidas,
  temPendencia: store.temPendencia,
  pedidos: store.pedidosNoAr,
  resolver: store.resolverPedido,
  recomecar: store.recomecar,
  limpar: store.limparSaidas,
  vencerContatos: store.vencerContatos,
  sumiuDeLa: store.listaApagadaLa,
  gravarContagem: store.gravarContagem,
  gravarEnvio: store.gravarEnvio,
  avisar: store.avisarConexao,
  apagarAviso: store.apagarAvisoDaConexao,
};
export type DepsDosPublicos = typeof DEPS_DOS_PUBLICOS;

/** `chave` diz de que passagem é: a lista, para onde e se podia entrar gente. Mudou alguma, começa do início. */
type Passo = { publico: string; chave: string; depois: string | null; achadas: number; liberadas: number; presas: number; /** O último avanço. */ em: string; falha?: { tipo: "espera" | "recusa"; codigo: string } };
type Estado = { avisadas?: Partial<Record<Plataforma, true>>; passo?: Passo };
type Loja = Awaited<ReturnType<DepsDosPublicos["loja"]>>;
/** A plataforma aberta nesta rodada, nesta loja. */
type Aberto = { destino: Destino; acesso: Acesso; /** Falso: só saídas. */ liberada: boolean; /** Parou: nada mais vai a ela nesta rodada. */ parou: boolean };

const AVISO_DA_CONEXAO: Record<Plataforma, string> = {
  meta: "A Meta precisa ser conectada de novo para atualizar os públicos.",
  google: "O Google precisa ser conectado de novo para atualizar os públicos.",
};
const vencido = (em: string | null, agora: Date) => em === null || agora.getTime() - Date.parse(em) > DE_NOVO_MS;

/**
 * A loja que abre a rodada muda a cada hora. `executarRodada` já gira uma a cada 5 min, 12 por hora: com 2, 3, 4, 6 ou 12
 * lojas a primeira seria sempre a mesma. Aqui se desconta o giro dele.
 */
export function deHoraEmHora(lojas: readonly string[], agora: number): string[] {
  const n = lojas.length;
  if (n === 0) return [];
  const i = (((Math.floor(agora / HORA_MS) - Math.floor(agora / (5 * 60_000))) % n) + n) % n;
  return [...lojas.slice(i), ...lojas.slice(0, i)];
}

export function criarTarefaPublicos(destinos: readonly Destino[], deps: DepsDosPublicos = DEPS_DOS_PUBLICOS, porPagina = PAGINA): Tarefa {
  return {
    fonte: "publicos",
    prazoMs: 235_000,
    repartir: true,
    async rodar(c) {
      const estado: Estado = { ...(c.estado as Estado) };
      const r = new Rodada(c, estado, deps, porPagina);
      // Antes de tudo: o prazo do contato selado vale mesmo com a plataforma fora do ar.
      await deps.vencerContatos(c.tenantId);
      const ligada = await deps.ligada(c.tenantId);
      let listas = await deps.listas(c.tenantId);
      if (ligada) {
        const faltam = PRONTOS.filter((p) => !listas.some((l) => l.pronta === p.chave));
        if (faltam.length > 0) {
          await deps.semear(c.tenantId, faltam);
          listas = await deps.listas(c.tenantId);
        }
      }
      const loja = await deps.loja(c.tenantId);
      const abertos = new Map<Plataforma, Aberto>();
      const conexoesCaidas: Plataforma[] = [];

      for (const destino of destinos) {
        const p = destino.plataforma;
        const meus = listas.filter((l) => envioDe(l, p));
        if (meus.length === 0) continue;
        const devida = meus.some((l) => precisaPassar(l, p, c.agora, ligada));
        if (!devida && !(await deps.temPendencia(c.tenantId, p))) {
          // Desligou tudo e não falta tirar ninguém: a conexão caída já não importa.
          if (estado.avisadas?.[p] && !meus.some((l) => envioDe(l, p)?.ligado)) await r.apagarAviso(p);
          continue;
        }
        const a = await destino.abrir(c.tenantId);
        if (!a.ok) {
          // Desligou tudo e não falta tirar ninguém: quem desconectou de propósito não é chamada de volta.
          const importa = meus.some((l) => envioDe(l, p)?.ligado) || (await deps.temPendencia(c.tenantId, p));
          if (!importa && estado.avisadas?.[p]) await r.apagarAviso(p);
          if (a.tipo === "conexao" && importa) {
            conexoesCaidas.push(p);
            if (!estado.avisadas?.[p]) await deps.avisar(c.tenantId, p);
            estado.avisadas = { ...estado.avisadas, [p]: true };
          }
          for (const l of meus) if (envioDe(l, p)?.ligado) await deps.gravarEnvio(c.tenantId, l.id, p, { erro: a.codigo });
          continue;
        }
        if (estado.avisadas?.[p]) await r.apagarAviso(p);
        // Conta trocada: a lista da antiga não recebe mais nada, e a nova nasce do zero.
        const trocadas = meus.filter((l) => envioDe(l, p)?.lista && envioDe(l, p)?.conta !== a.conta);
        for (const l of trocadas) await deps.recomecar(c.tenantId, l.id, p, "conta_trocada");
        if (trocadas.length > 0) listas = await deps.listas(c.tenantId);
        const aberto: Aberto = { destino, acesso: a, liberada: await deps.liberada(c.tenantId, p), parou: false };
        abertos.set(p, aberto);
        await r.conferir(aberto, listas);
        await r.tirar(aberto, listas);
        // Voltou: o motivo passageiro sai da tela. O da recusa fica até a lista passar.
        if (!aberto.parou) {
          for (const l of listas) {
            const e = envioDe(l, p);
            if (e?.erro && e.situacao !== "erro" && !FALTA_DA_LOJA.has(e.erro)) await deps.gravarEnvio(c.tenantId, l.id, p, { erro: null });
          }
        }
      }
      await c.avancar(c.cursor, estado);
      // Uma lista pode ter sumido lá e recomeçado aqui.
      if (abertos.size > 0) listas = await deps.listas(c.tenantId);

      await r.passarPorTodas(listas, loja, abertos, destinos, ligada);
      // Quem saiu das regras agora há pouco vai na mesma rodada.
      for (const aberto of abertos.values()) if (r.novasSaidas.has(aberto.destino.plataforma)) await r.tirar(aberto, await deps.listas(c.tenantId));
      await deps.limpar(c.tenantId);
      return { feitas: r.feitas, aviso: conexoesCaidas.length > 0 ? conexoesCaidas.map((p) => AVISO_DA_CONEXAO[p]).join(" ") : null };
    },
  };
}

/** O piso de reconhecidos, em %: sem o número dela ou o nosso, não se inventa. */
const casadosDe = (m: Medida | undefined, l: Publico | undefined): { casados?: number | null } =>
  !m || m.enchendo ? {} : { casados: m.reconhecidas !== null && l?.liberadas ? Math.min(100, Math.floor((m.reconhecidas / l.liberadas) * 100)) : null };
const envioDe = (l: Publico, p: Plataforma): Envio | undefined => l.envios.find((e) => e.plataforma === p);
/** Ligada, ou com lista lá fora: desligada (a lista ou a Jornada), quem deixou de cumprir a regra ou de permitir ainda sai. */
const precisaPassar = (l: Publico, p: Plataforma, agora: Date, jornada: boolean): boolean => {
  const e = envioDe(l, p);
  return !!e && ((e.ligado && jornada) || e.lista !== null) && vencido(e.passadoEm, agora);
};

class Rodada {
  feitas = 0;
  readonly novasSaidas = new Set<Plataforma>();

  constructor(private readonly c: ContextoDaTarefa, private readonly estado: Estado, private readonly deps: DepsDosPublicos, private readonly porPagina: number) {}

  async apagarAviso(p: Plataforma): Promise<void> {
    await this.deps.apagarAviso(this.c.tenantId, p);
    if (this.estado.avisadas) delete this.estado.avisadas[p];
  }

  /**
   * Uma falha de rede ou de conexão para a plataforma nesta rodada; a recusa é da lista, e ela pode ter sido apagada lá.
   * `adia`: a passagem espera duas horas. Só para a falha de entrada: a de uma saída não pode segurar as outras.
   */
  private async falhou(a: Aberto, publicoId: string, lista: string | null, f: FalhaDoDestino, adia: boolean): Promise<"segue" | "sumiu"> {
    const { deps, c } = this;
    const p = a.destino.plataforma;
    if (f.tipo !== "recusa") {
      a.parou = true;
      await deps.gravarEnvio(c.tenantId, publicoId, p, { erro: f.codigo });
      return "segue";
    }
    if (lista !== null && !(await a.destino.existe(a.acesso, lista))) {
      await this.sumiu(a, publicoId);
      return "sumiu";
    }
    if (FALTA_DA_LOJA.has(f.codigo)) {
      // Lista que nem nasceu não tem situação nenhuma.
      await deps.gravarEnvio(c.tenantId, publicoId, p, { erro: f.codigo, ...(lista === null ? { situacao: null } : {}), ...(adia ? { passadoEm: this.voltaLogo() } : {}) });
      return "segue";
    }
    await deps.gravarEnvio(c.tenantId, publicoId, p, { situacao: "erro", erro: f.codigo, ...(adia ? { passadoEm: this.voltaLogo() } : {}) });
    return "segue";
  }

  /** Apagada lá: a próxima nasce do zero. */
  private async sumiu(a: Aberto, publicoId: string): Promise<void> {
    const { plataforma, recriaUmaVez } = a.destino;
    await this.deps.recomecar(this.c.tenantId, publicoId, plataforma, "lista_apagada");
    if (recriaUmaVez) await this.deps.sumiuDeLa(this.c.tenantId, publicoId, plataforma, this.c.agora);
  }

  private voltaLogo = (): Date => new Date(this.c.agora.getTime() - DE_NOVO_MS + VOLTA_EM_MS);

  /** "Aceito" não é "processado": pergunta o resultado do que foi mandado. */
  async conferir(a: Aberto, listas: readonly Publico[]): Promise<void> {
    const { deps, c } = this;
    const p = a.destino.plataforma;
    for (const pedido of await deps.pedidos(c.tenantId, p)) {
      // Desta rodada ainda não foi nada: é de uma que morreu, há uma hora ou mais. Solta quem esperava, e a entrada vai de novo.
      if (pedido.pedido === store.INDO) {
        await deps.resolver(c.tenantId, p, pedido, { valeu: true, recusados: [], motivo: null });
        continue;
      }
      const idade = c.agora.getTime() - pedido.em.getTime();
      if (idade < ESPERA_DO_RESULTADO_MS) continue;
      if (c.acabou() || a.parou) return;
      const r = await a.destino.conferir(a.acesso, pedido.pedido);
      if (!r.ok) {
        a.parou = true;
        return;
      }
      if (!r.pronto) {
        if (idade > DESISTE_DO_RESULTADO_MS) await deps.resolver(c.tenantId, p, pedido, { valeu: pedido.entrada, recusados: [], motivo: `${p} sem resultado` });
        continue;
      }
      // Recusou parte das saídas e não disse quais: vão todas de novo.
      const semDizerQuais = !pedido.entrada && r.motivo !== null && r.recusados.length === 0;
      await deps.resolver(c.tenantId, p, pedido, { valeu: r.valeu && !semDizerQuais, recusados: r.recusados, motivo: r.motivo });
      if (pedido.entrada) {
        const dono = listas.find((l) => l.id === pedido.publicoId);
        const antes = dono && envioDe(dono, p);
        // Outro lote parou no que só a loja resolve: a instrução fica.
        const falta = r.valeu && antes?.erro && FALTA_DA_LOJA.has(antes.erro) ? antes.erro : null;
        await deps.gravarEnvio(c.tenantId, pedido.publicoId, p, {
          ...(!r.valeu ? { situacao: "erro", passadoEm: this.voltaLogo() } : {
            ultimoEnvio: c.agora, ...(r.medida?.pequena ? { situacao: "pequena" } : antes?.situacao === "pequena" || falta ? {} : { situacao: "pronta" }),
          }), erro: r.motivo ?? falta, ...(r.faixa !== null ? { casados: r.faixa } : casadosDe(r.medida, dono)),
        });
      }
    }
  }

  /** Quem tem de sair, mesmo com a lista ou a Jornada desligadas. */
  async tirar(a: Aberto, listas: readonly Publico[]): Promise<void> {
    const { deps, c } = this;
    const p = a.destino.plataforma;
    const falharam: string[] = [];
    while (!c.acabou() && !a.parou) {
      const saidas = await deps.saidas(c.tenantId, p, c.agora, falharam);
      if (saidas.length === 0) return;
      for (const [publicoId, delas] of Map.groupBy(saidas, (s) => s.publicoId)) {
        const dono = listas.find((l) => l.id === publicoId);
        const lista = (dono && envioDe(dono, p)?.lista) ?? null;
        if (a.parou || c.acabou()) return;
        const r = lista === null ? null : await a.destino.tirar(a.acesso, lista, delas.map((s) => s.hashes), delas.map((s) => s.contato));
        if (r?.ok) {
          await deps.marcarSaidas(c.tenantId, delas.map((s) => s.id), r.pedido);
          this.feitas += delas.length;
          continue;
        }
        falharam.push(publicoId);
        if (r) await this.falhou(a, publicoId, lista, r, false);
      }
    }
  }

  /** Cada lista: as plataformas em que ela está ligada ou ainda tem gente, ou só a contagem do dia. */
  async passarPorTodas(listas: readonly Publico[], loja: Loja, abertos: ReadonlyMap<Plataforma, Aberto>, destinos: readonly Destino[], jornada: boolean): Promise<void> {
    const { c, estado, deps } = this;
    // A que parou no meio primeiro; depois, a contada há mais tempo.
    const vez = (l: Publico) => (estado.passo?.publico === l.id ? "" : l.contadaEm ?? "0");
    const usos = new Map<Plataforma, Awaited<ReturnType<Destino["uso"]>>>();
    for (const l of [...listas].sort((x, y) => vez(x).localeCompare(vez(y)))) {
      if (c.acabou()) return;
      let contada = !jornada || !l.ativa || !vencido(l.contadaEm, c.agora);
      for (const { plataforma: p } of destinos) {
        const a = abertos.get(p);
        if (!a || a.parou || c.acabou() || !precisaPassar(l, p, c.agora, jornada)) continue;
        const e = envioDe(l, p) as Envio;
        const quer = e.ligado && l.ativa && jornada && a.liberada;
        const podeEntrar = quer && loja.termos[p] === true;
        let { lista } = e;
        if (lista === null) {
          if (!podeEntrar) {
            if (quer) await deps.gravarEnvio(c.tenantId, l.id, p, { erro: "sem_termos", passadoEm: this.voltaLogo() });
            continue;
          }
          // Só nasce quando já tem o bastante para a plataforma usar: antes disso ninguém é mandado à toa.
          const n = await this.passar(l, loja, null);
          if (!n) return;
          contada = true;
          if (n.liberadas < a.destino.minimo) {
            await deps.gravarEnvio(c.tenantId, l.id, p, { situacao: "pequena", erro: null, passadoEm: c.agora });
            continue;
          }
          const criada = await a.destino.criar(a.acesso, { nome: l.nome, chave: e.chave });
          if (!criada.ok) {
            await this.falhou(a, l.id, null, criada, true);
            continue;
          }
          lista = criada.lista;
          await deps.gravarEnvio(c.tenantId, l.id, p, { lista, conta: a.acesso.conta, situacao: "enviando", erro: null });
        }
        const n = await this.passar(l, loja, { a, lista, podeEntrar });
        if (!n) {
          // Acabou o prazo, ou a lista sumiu lá: começa outra na próxima rodada.
          if (c.acabou()) return;
          continue;
        }
        contada = true;
        // O que a falha deixou para trás já está anotado: a rodada seguinte (ou a de daqui a duas horas) passa de novo.
        if (n.falha) continue;
        if (!usos.has(p)) usos.set(p, await a.destino.uso(a.acesso));
        const uso = usos.get(p) ?? null;
        // Mandou agora: o que ela diria é de antes.
        const leitura = n.mandadas > 0 ? null : ((await a.destino.medir?.(a.acesso, lista)) ?? null);
        if (leitura === "sumiu") {
          await this.sumiu(a, l.id);
          continue;
        }
        if (leitura && "tipo" in leitura) a.parou = true;
        const medida = leitura && !("tipo" in leitura) ? leitura : undefined;
        await deps.gravarEnvio(c.tenantId, l.id, p, {
          passadoEm: n.presas > 0 ? this.voltaLogo() : c.agora, ...(uso ? { uso } : {}), erro: quer && !podeEntrar ? "sem_termos" : null,
          ...casadosDe(medida, { ...l, liberadas: n.liberadas }),
          ...(n.liberadas < a.destino.minimo ? { situacao: "pequena" }
            : n.mandadas > 0 ? { situacao: "enviando" }
            : medida?.pequena && !medida.enchendo ? { situacao: "pequena" }
            : (e.situacao === "enviando" || (e.situacao === "pequena" && a.destino.medir)) && (!medida || medida.enchendo) ? {}
            : { situacao: "pronta" }),
        });
      }
      if (!contada && !c.acabou()) await this.passar(l, loja, null);
    }
  }

  /** A lista inteira, de página em página. `null` = não chegou ao fim: o que faltou fica para a próxima rodada, de onde parou. */
  private async passar(
    l: Publico, loja: Loja, envio: { a: Aberto; lista: string; podeEntrar: boolean } | null,
  ): Promise<{ liberadas: number; presas: number; mandadas: number; falha: boolean } | null> {
    const { c, deps, estado } = this;
    const plataforma = envio?.a.destino.plataforma ?? null;
    const chave = envio ? `${plataforma}/${envio.lista}/${envio.podeEntrar}` : "contagem";
    const guardado = estado.passo;
    const retoma = guardado?.publico === l.id && guardado.chave === chave && c.agora.getTime() - Date.parse(guardado.em) < RETOMA_MS;
    const passo: Passo = retoma ? { ...guardado } : { publico: l.id, chave, depois: null, achadas: 0, liberadas: 0, presas: 0, em: c.agora.toISOString() };
    let mandadas = 0;
    for (;;) {
      if (c.acabou()) return null;
      const linhas = await deps.pagina(c.tenantId, l.id, plataforma, passo.depois, this.porPagina);
      const pessoas = linhas.map((x) => liberar(x, loja.permissao));
      if (envio) {
        // Falhou uma entrada: ninguém mais entra, e as saídas das outras páginas ainda vão para a fila.
        const r = await this.mandarPagina(l, linhas, pessoas, { ...envio, podeEntrar: envio.podeEntrar && !envio.a.parou && passo.falha?.tipo !== "recusa" });
        if (r === "sumiu") {
          delete estado.passo;
          return null;
        }
        // O prazo acabou entre dois lotes: a página inteira volta na próxima rodada, e quem já foi não vai de novo.
        if (r === "prazo") return null;
        if (r.falha) passo.falha = r.falha;
        passo.presas += r.presas;
        mandadas += r.mandadas;
      }
      passo.achadas += linhas.filter((x) => x.d).length;
      passo.liberadas += pessoas.filter((x) => x !== null).length;
      passo.depois = linhas.at(-1)?.m ?? passo.depois;
      passo.em = new Date(Math.max(c.agora.getTime(), Date.parse(passo.em))).toISOString();
      const fim = linhas.length < this.porPagina;
      if (fim) delete estado.passo;
      else estado.passo = passo;
      await c.avancar(c.cursor, estado);
      if (fim) break;
    }
    await deps.gravarContagem(c.tenantId, l.id, passo.achadas, passo.liberadas, c.agora);
    return { liberadas: passo.liberadas, presas: passo.presas, mandadas, falha: passo.falha !== undefined };
  }

  private async mandarPagina(
    l: Publico, linhas: Awaited<ReturnType<DepsDosPublicos["pagina"]>>, pessoas: readonly (Liberada | null)[], envio: { a: Aberto; lista: string; podeEntrar: boolean },
  ): Promise<{ presas: number; mandadas: number; falha?: Passo["falha"] } | "sumiu" | "prazo"> {
    const { c, deps } = this;
    const { a, lista, podeEntrar } = envio;
    const { destino } = a;
    const p = destino.plataforma;
    const renovarAntesDe = new Date(c.agora.getTime() - destino.renovarDepoisDeMs);
    const entram: { m: string; h: string[] }[] = [];
    const saem: string[] = [];
    const porMembro = new Map<string, Liberada>();
    linhas.forEach((linha, i) => {
      const pessoa = pessoas[i];
      const { vao, dela } = pessoa ? destino.hashes(pessoa) : { vao: [], dela: [] };
      const que = decidirMembro(linha, { vao, dela, podeEntrar, renovarAntesDe });
      if (que === "sai") saem.push(linha.m);
      if (que !== "entra" || !pessoa) return;
      porMembro.set(linha.m, pessoa);
      // O que já foi mandado continua anotado: é o que permite tirar tudo depois.
      entram.push({ m: linha.m, h: [...new Set([...(linha.h ?? []), ...vao])] });
    });
    if (entram.length + saem.length === 0) return { presas: 0, mandadas: 0 };
    if (saem.length > 0) this.novasSaidas.add(p);
    const vao = await deps.aplicar(c.tenantId, l.id, p, lista, entram, saem);
    const prontas = vao.flatMap((m) => porMembro.get(m) ?? []);
    for (let i = 0; i < prontas.length; i += destino.lote) {
      if (i > 0 && c.acabou()) return "prazo";
      const lote = prontas.slice(i, i + destino.lote);
      const r = await destino.incluir(a.acesso, lista, lote);
      if (!r.ok) {
        if ((await this.falhou(a, l.id, lista, r, true)) === "sumiu") return "sumiu";
        return { presas: 0, mandadas: i, falha: { tipo: r.tipo === "recusa" ? "recusa" : "espera", codigo: r.codigo } };
      }
      await deps.marcarMandados(c.tenantId, l.id, p, lote.map((x) => x.membro), r.pedido);
      this.feitas += lote.length;
    }
    return { presas: entram.length - prontas.length, mandadas: prontas.length };
  }
}

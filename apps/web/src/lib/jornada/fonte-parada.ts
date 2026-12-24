/**
 * Quando uma fonte parada vira aviso no sino. PURO: a store (`jornada-alertas.ts`) traz os fatos.
 *
 * `voltou` apaga o aviso aberto; `sem_alarme` não mexe em nada, para o aviso de uma queda longa não sumir só porque a
 * semana anterior também ficou muda.
 */

export type FonteComAviso = "site" | "bling" | "yampi";

export type Avaliacao = { estado: "parou"; desde: string } | { estado: "voltou" } | { estado: "sem_alarme" };

export const SEM_SINAL_MS = 24 * 3_600_000;
/** Dos 7 dias antes da última visita, quantos precisam ter tido visita: loja que abre de segunda a sexta passa. */
export const DIAS_PARA_ALARME = 5;

export type FatosDaEtiqueta = {
  /** A visita mais nova da etiqueta no site; `null` se não há nenhuma nos últimos dias. */
  ultima: string | null;
  /** Um por dia (24h), do mais novo ao mais velho, terminando na última visita. */
  diasComVisita: boolean[];
  /** Houve visita nas mesmas 24h da semana passada? É o que deixa o domingo parado em paz. */
  mesmoDia: boolean;
};

export function avaliarEtiqueta(f: FatosDaEtiqueta, agora: Date): Avaliacao {
  if (!f.ultima) return { estado: "sem_alarme" };
  if (agora.getTime() - Date.parse(f.ultima) < SEM_SINAL_MS) return { estado: "voltou" };
  if (f.diasComVisita.filter(Boolean).length < DIAS_PARA_ALARME || !f.mesmoDia) return { estado: "sem_alarme" };
  return { estado: "parou", desde: f.ultima };
}

export type FatosDasVendas = {
  /** O status da conexão; `null` = a loja nunca conectou. */
  conexao: string | null;
  /** A última leitura que deu certo (`journey_sources.last_ok_at`). */
  lidoEm: string | null;
  /** Houve venda dessa fonte nos 30 dias antes de parar. */
  temVenda: boolean;
};

export function avaliarVendas(f: FatosDasVendas, agora: Date): Avaliacao {
  if (!f.conexao || f.conexao === "desconectada") return { estado: "voltou" };
  if (!f.lidoEm) return { estado: "sem_alarme" };
  if (agora.getTime() - Date.parse(f.lidoEm) < SEM_SINAL_MS) return { estado: "voltou" };
  // Credencial recusada já tem o próprio aviso no sino ("A Yampi recusou o acesso").
  if (f.conexao === "credencial_invalida" || !f.temVenda) return { estado: "sem_alarme" };
  return { estado: "parou", desde: f.lidoEm };
}

export const HREF_DA_FONTE: Record<FonteComAviso, string> = {
  site: "/painel/resultados/rastreamento#fonte-site",
  bling: "/painel/resultados/rastreamento#fonte-bling",
  yampi: "/painel/resultados/rastreamento#fonte-yampi",
};

export function quandoFoi(iso: string): string {
  const p = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(iso));
  const v = (t: string) => p.find((x) => x.type === t)!.value;
  return `${v("day")}/${v("month")} às ${v("hour")}:${v("minute")}`;
}

export function avisoDaFonte(fonte: FonteComAviso, desde: string): { title: string; body: string; href: string } {
  const quando = quandoFoi(desde);
  if (fonte === "site") {
    return {
      title: "A etiqueta do site parou de mandar visitas",
      body: `Sem visita desde ${quando}. Confira se ela continua instalada no site.`,
      href: HREF_DA_FONTE.site,
    };
  }
  const nome = fonte === "bling" ? "Bling" : "Yampi";
  const artigo = fonte === "bling" ? "O" : "A";
  return {
    title: `${artigo} ${nome} parou de ser ${fonte === "bling" ? "lido" : "lida"}`,
    body: `Sem leitura desde ${quando}. As vendas novas não entram no funil até voltar.`,
    href: HREF_DA_FONTE[fonte],
  };
}

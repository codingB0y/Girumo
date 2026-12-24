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

/** Quantos sinais as mesmas 24h da semana passada precisam ter: com um ou dois por dia, silêncio não diz nada. */
export const SINAIS_NO_MESMO_DIA = 5;

export type FatosDaEtiqueta = {
  /** A visita mais nova da etiqueta no site; `null` se não há nenhuma nos últimos dias. */
  ultima: string | null;
  /** Um por dia (24h), do mais novo ao mais velho, terminando na última visita. */
  diasComVisita: boolean[];
  /** As mesmas 24h da semana passada tiveram movimento? É o que deixa o domingo parado em paz. */
  mesmoDia: boolean;
};

const calado = (desde: string, agora: Date) => agora.getTime() - Date.parse(desde) >= SEM_SINAL_MS;
const todoDia = (dias: boolean[], mesmoDia: boolean) => mesmoDia && dias.filter(Boolean).length >= DIAS_PARA_ALARME;

export function avaliarEtiqueta(f: FatosDaEtiqueta, agora: Date): Avaliacao {
  if (!f.ultima) return { estado: "sem_alarme" };
  if (!calado(f.ultima, agora)) return { estado: "voltou" };
  if (!todoDia(f.diasComVisita, f.mesmoDia)) return { estado: "sem_alarme" };
  return { estado: "parou", desde: f.ultima };
}

export type FatosDoBling = {
  /** O status da conexão; `null` = a loja nunca conectou. */
  conexao: string | null;
  /** A última varredura que avançou no Bling (`bling_connections.last_scan_at`). */
  lidoEm: string | null;
  /** Houve venda do Bling nos 30 dias antes de parar. */
  temVenda: boolean;
};

export function avaliarBling(f: FatosDoBling, agora: Date): Avaliacao {
  if (!f.conexao || f.conexao === "desconectada") return { estado: "voltou" };
  if (!f.lidoEm) return { estado: "sem_alarme" };
  if (!calado(f.lidoEm, agora)) return { estado: "voltou" };
  return f.temVenda ? { estado: "parou", desde: f.lidoEm } : { estado: "sem_alarme" };
}

export type FatosDaYampi = {
  conexao: string | null;
  /** O último aviso que a Yampi mandou (`yampi_connections.last_event_at`): a venda só chega por ele. */
  ultima: string | null;
  diasComAviso: boolean[];
  mesmoDia: boolean;
  temVenda: boolean;
};

export function avaliarYampi(f: FatosDaYampi, agora: Date): Avaliacao {
  if (!f.conexao || f.conexao === "desconectada") return { estado: "voltou" };
  if (!f.ultima) return { estado: "sem_alarme" };
  if (!calado(f.ultima, agora)) return { estado: "voltou" };
  // Credencial recusada já tem o próprio aviso no sino ("A Yampi recusou o acesso").
  if (f.conexao === "credencial_invalida" || !f.temVenda) return { estado: "sem_alarme" };
  // Aviso desligado é queda certa. Ligado, o silêncio só conta numa loja com movimento todo dia.
  if (f.conexao !== "aviso_desativado" && !todoDia(f.diasComAviso, f.mesmoDia)) return { estado: "sem_alarme" };
  return { estado: "parou", desde: f.ultima };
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
  if (fonte === "bling") {
    return {
      title: "O Bling parou de ser lido",
      body: `Sem leitura desde ${quando}. As vendas novas não entram no funil até voltar.`,
      href: HREF_DA_FONTE.bling,
    };
  }
  return {
    title: "A Yampi parou de avisar a Girumo",
    body: `Sem aviso desde ${quando}. Se houve venda depois disso, ela não entrou no funil.`,
    href: HREF_DA_FONTE.yampi,
  };
}
